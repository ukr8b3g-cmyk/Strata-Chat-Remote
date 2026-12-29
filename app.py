"""Single-user Windows client for Strata and LM Studio."""
import base64
import hashlib
import io
import errno
import uuid
import ctypes as ct
from contextlib import contextmanager, closing
import http.client
import json
import os
from pathlib import Path
import secrets
import socket
import sqlite3
import subprocess
import threading
import time
import webbrowser
import switch_client
import local_strata
import desktop
import media
import web_lookup
import agent_loop
import sys
import recall
from sqlite_reads import reader, read_session
import memory_task
import eco
import art_engine
import art_storage
import vision_detail
import local_tts
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = Path(__file__).resolve().parent
DATA = Path(os.environ["LOCALAPPDATA"]) / "StrataChatRemote"
import network, components
HOST = "127.0.0.1"
session_pair = None
PORT = 49373
LOCK = threading.Lock()
active = {}
model_lock = threading.Lock()
managed = set()
last_seen = time.monotonic()
window = None
WINDOW_TITLE = "Strata Chat " + secrets.token_hex(8)
SESSION = secrets.token_hex(24)
import voice_bank
voice_bank.configure(DATA)


class Blob(ct.Structure):
    _fields_ = [("size", ct.c_uint32), ("ptr", ct.c_void_p)]


def protect(value, decrypt=False):
    raw = base64.b64decode(value) if decrypt else value.encode()
    buf = ct.create_string_buffer(raw)
    src, dest = Blob(len(raw), ct.addressof(buf)), Blob()
    crypt = ct.windll.crypt32
    call = crypt.CryptUnprotectData if decrypt else crypt.CryptProtectData
    if not call(ct.byref(src), None, None, None, None, 1, ct.byref(dest)):
        raise ValueError("Windowsでキーを処理できません。もう一度入力してください。")
    try:
        data = ct.string_at(dest.ptr, dest.size)
        return data.decode() if decrypt else base64.b64encode(data).decode()
    finally:
        ct.windll.kernel32.LocalFree(ct.c_void_p(dest.ptr))


@contextmanager
def db():
    with closing(sqlite3.connect(DATA / "chat.sqlite3", timeout=10)) as conn, conn:
        yield conn


def previous_host():
    p=DATA/'previous-host.txt'
    return network.address(p.read_text('utf-8-sig').strip()) if p.is_file() else ''

def init():
    voice_bank.configure(DATA)
    DATA.mkdir(parents=True, exist_ok=True)
    with db() as c:
        art_storage.init(c)
        c.execute("CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY, updated INTEGER, data TEXT)")
        c.execute("CREATE TABLE IF NOT EXISTS pictures(digest TEXT PRIMARY KEY, url TEXT NOT NULL)")
        c.execute("CREATE TABLE IF NOT EXISTS config(id INTEGER PRIMARY KEY, port INTEGER, secret TEXT, host TEXT, pair TEXT)")
        if 'host' not in {r[1] for r in c.execute('PRAGMA table_info(config)')}:
            c.execute("ALTER TABLE config ADD COLUMN host TEXT DEFAULT ''")
            c.execute("ALTER TABLE config ADD COLUMN pair TEXT DEFAULT ''")
            c.execute("UPDATE config SET host=?", (previous_host(),))
        c.execute("INSERT OR IGNORE INTO config VALUES(1,47831,'','127.0.0.1','')")
        c.execute("CREATE TABLE IF NOT EXISTS lm_endpoints(name TEXT PRIMARY KEY, host TEXT, port INTEGER, secret TEXT)")
        if 'host' not in {r[1] for r in c.execute('PRAGMA table_info(lm_endpoints)')}:
            c.execute("ALTER TABLE lm_endpoints ADD COLUMN host TEXT DEFAULT ''")
            c.execute("UPDATE lm_endpoints SET host=CASE WHEN name='lm-local' THEN '127.0.0.1' ELSE ? END",(previous_host(),))
        c.execute("CREATE TABLE IF NOT EXISTS connection_choice(id INTEGER PRIMARY KEY, name TEXT)")
        c.execute("INSERT OR IGNORE INTO connection_choice VALUES(1,'strata')")


def config():
    with reader(DATA/'chat.sqlite3') as c:
        port,secret,host,pair=c.execute("SELECT port,secret,host,pair FROM config WHERE id=1").fetchone()
        temp=session_pair
        if temp and temp[:3]==(DATA,host,port):
            pair=temp[3]
        return port,secret,host,pair


def error_status(status):
    return {401: "APIキーを確認してください。", 403: "Strataでアクセスが拒否されました。", 
            404: "モデルとLAN用ポートを確認してください。", 429: "サーバーが混み合っています。",
            503: "Strataでモデルの準備が完了しているか確認してください。"}.get(
                status, "Strataがリクエストを処理できませんでした。生成設定や会話の長さを確認してください。") + f" (HTTP {status})"


def connect(host, port, key, timeout):
    if not key or not key.isascii() or not key.isprintable():
        raise ValueError("StrataのAPIキーを入力してください。")
    if not isinstance(port, int) or not 1 <= port <= 65535:
        raise ValueError("ポート番号を確認してください。")
    client = http.client.HTTPConnection(network.address(host), port, timeout=timeout)
    client.connect()
    return client, {"Authorization": "Bearer " + key, "Content-Type": "application/json"}


def loaded_models(rows):
    models = []
    for row in rows:
        status = row.get("status")
        if isinstance(status, dict):
            status = status.get("value")
        if status not in (None, "loaded", "ready", "running"):
            continue
        arch = row.get("architecture") or {}
        if isinstance(arch, dict) and "text" not in (arch.get("output_modalities") or ["text"]):
            continue
        model = row.get("id")
        if isinstance(model, str) and model.strip() and model not in models:
            models.append(model)
    if not models:
        raise ValueError("認証できました。Strataでチャット用モデルの読み込みが完了してから再接続してください。")
    return models


def active_endpoint():
    with reader(DATA/'chat.sqlite3') as c:
        return c.execute("SELECT name FROM connection_choice WHERE id=1").fetchone()[0]


STRATA_ENDPOINTS = ("strata", "strata-local")


def endpoint(name):
    if name == "strata":
        port, secret, host, _ = config()
        return host, port, secret
    if name not in ("lm-local", "lm-lan", "strata-local"):
        raise ValueError("接続先を選んでください。")
    with reader(DATA/'chat.sqlite3') as c:
        row = c.execute("SELECT host,port,secret FROM lm_endpoints WHERE name=?", (name,)).fetchone()
    if name == "strata-local":
        return ("127.0.0.1", row[1], row[2]) if row else ("127.0.0.1", 47831, "")
    return row or ("127.0.0.1" if name == "lm-local" else "", 1234, "")


def profiles():
    result = {}
    for name in (*STRATA_ENDPOINTS, "lm-local", "lm-lan"):
        host, port, secret = endpoint(name)
        result[name] = dict(host=host, port=port, hasKey=bool(secret))
    return result


def lm_connect(host, port, key):
    if type(port) is not int or not 1 <= port <= 65535:
        raise ValueError("ポート番号を確認してください。")
    headers = {"Content-Type": "application/json"}
    if key:
        if not key.isascii() or not key.isprintable():
            raise ValueError("LM StudioのAPIトークンを確認してください。")
        headers["Authorization"] = "Bearer " + key
    return http.client.HTTPConnection(host, port, timeout=6), headers


def lm_error(status):
    return {401:"LM StudioのAPIトークンを確認してください。", 403:"LM StudioのAPIアクセス権を確認してください。",
            404:"LM StudioのAPIポートとモデル名を確認してください。",
            400:"LM Studioでモデルを読み込めません。モデルの自動読み込み設定や会話の長さを確認してください。",
            503:"LM Studioのモデル読み込み状態と空きメモリを確認してください。"}.get(
            status, "LM Studioのサーバーログとモデルの状態を確認してください。") + f" (HTTP {status})"


def lm_hint(name):
    where = "このPCのLM Studioでサーバーを起動し、ポートを確認してください。" if name == "lm-local" else (
        "セカンドPCのLM Studioでサーバーを起動し、Serve on Local Network とポートを確認してください。")
    return "LM Studioと通信できません。" + where


class NoPeerInventory(ValueError):
    """No listening API or no chat models. Still an error on the selected server."""


def inventory_error(exc, connected, hint):
    # A firewall can silently drop SYN packets instead of refusing the port.
    # A timeout *after* connecting may mean a busy server. Keep that interlock.
    if isinstance(exc, ConnectionError) or (not connected and (
            isinstance(exc, TimeoutError) or getattr(exc, "errno", None) in
            (errno.ENETUNREACH, errno.EHOSTUNREACH, errno.ENETDOWN, errno.EHOSTDOWN))):
        return NoPeerInventory(hint)
    return ValueError(hint)


def lm_verify(name, args, strict=False):
    if name not in ("lm-local","lm-lan"):
        raise ValueError("LM Studio の接続先を選んでください。")
    old_host, old, secret = endpoint(name)
    host, port = network.endpoint(args.get("host",old_host),args.get("port",old))
    if name == "lm-local" and host != "127.0.0.1":
        raise ValueError("別のPCを使う場合は LM Studio（セカンドPC）を選んでください。")
    if name == "lm-lan" and host.startswith("127."):
        raise ValueError("LM Studioを動かす別のPCのLANアドレスを入力してください。")
    key = args.get("key", "").strip()
    if not key and secret and (host, port) == (old_host, old):
        key = protect(secret, True)
    client, headers = lm_connect(host, port, key)
    connected = False
    try:
        client.connect()
        connected = True
        client.request("GET", "/api/v1/models", headers=headers)
        response = client.getresponse()
        if response.status != 200:
            raise ValueError(lm_error(response.status))
        rows = json.loads(response.read(4000000))["models"]
        if not isinstance(rows, list):
            raise TypeError
        models, contexts, live, reasoning = [], {}, [], {}
        running, maximum = {}, {}
        for row in rows:
            mid = row.get("key")
            if row.get("type") != "llm" or not isinstance(mid, str) or not mid or mid in models:
                continue
            models.append(mid)
            caps = row.get("capabilities") or {}
            reasoning[mid] = (caps.get("reasoning") or {}).get("allowed_options", [])
            instances = row.get("loaded_instances") or []
            maximum[mid] = row.get("max_context_length")
            for instance in instances:
                iid = instance["id"]
                if not isinstance(iid, str) or not iid or iid in running:
                    raise ValueError("LM Studio のインスタンスを識別できません。")
                running[iid] = mid
            if instances:
                live.append(mid)
                inst = next((i for i in instances if i["id"] == mid), instances[0])
                size = inst.get("config", {}).get("context_length")
                if type(size) is int and size > 0:
                    contexts[mid] = size
    except (OSError, http.client.HTTPException) as exc:
        raise inventory_error(exc, connected, lm_hint(name)) from exc
    except (TypeError, AttributeError, KeyError, json.JSONDecodeError) as exc:
        raise ValueError("LM Studioのモデル一覧を取得できません。API v1対応のサーバーを確認してください。") from exc
    finally:
        client.close()
    if not models:
        raise NoPeerInventory("LM Studioに会話用のモデルがありません。")
    preferred = args.get("model")
    if strict and preferred and preferred not in models:
        raise ValueError("選択したモデルがLM Studioにありません。一覧を更新してください。")
    choice = next((m for m in (preferred, *live, "qwen3.5-2b", "qwen3.5-4b") if m in models), models[0])
    data = dict(host=host, port=port, model=choice, models=models, live=live, contexts=contexts, reasoning=reasoning, instances=running, maximum=maximum)
    data["vision"] = {r["key"]: (r.get("capabilities") or {}).get("vision") for r in rows if r.get("key") in models}
    return data, key


def verify(args):
    name = args.get("endpoint", active_endpoint())
    if name in STRATA_ENDPOINTS:
        data = verify_strata(dict(args,endpoint=name))
    else:
        data, key = lm_verify(name, args)
    if args.get("save"):
        with db() as c:
            if name not in STRATA_ENDPOINTS:
                c.execute("INSERT OR REPLACE INTO lm_endpoints(name,host,port,secret) VALUES(?,?,?,?)",
                          (name, data["host"], data["port"], protect(key) if key else ""))
            previous = c.execute("SELECT name FROM connection_choice WHERE id=1").fetchone()[0]
            c.execute("UPDATE connection_choice SET name=? WHERE id=1", (name,))
            if previous == "lm-local" and name != previous:
                data["leftLocal"] = True
        agent_loop.invalidate()
        data["profiles"] = profiles()
    return dict(data, endpoint=name)


def image_inputs(rows):
    """Only trust explicit capabilities of the served instance, never a model name."""
    result = {}
    for row in rows:
        arch = row.get("architecture")
        modes = arch.get("input_modalities") if isinstance(arch, dict) else None
        if isinstance(modes, list) and modes and isinstance(row.get("id"), str):
            result[row["id"]] = "image" in modes
    return result


def verify_strata(args):
    global session_pair
    local = args.get("endpoint") == "strata-local"
    if local:
        old_host, old, secret = endpoint("strata-local")
        pair = ""
    else:
        old, secret, old_host, pair = config()
    host, port = network.endpoint(args.get("host",old_host),args.get("port",old))
    if local and host != "127.0.0.1":
        raise ValueError("このPCの Strata は 127.0.0.1 に接続します。")
    key = args.get("key", "").strip()
    if not key and (port,host)!=(old,old_host):
        raise ValueError("接続先変更時はAPIキーを再入力してください。")
    key = key or (protect(secret, True) if secret else "")
    client = None
    try:
        client, headers = connect(host, port, key, 6)
        client.request("GET", "/v1/models", headers=headers)
        response = client.getresponse()
        if response.status != 200:
            raise ValueError(error_status(response.status))
        rows = json.loads(response.read(2000000))["data"]
        try:
            models = loaded_models(rows)
        except ValueError:
            if not (args.get("allowEmpty") or args.get("save")) and not (pair and (host,port)==(old_host,old)):
                raise
            models = []
        contexts = {row["id"]: row["context_length"] for row in rows
                    if row.get("id") in models and type(row.get("context_length")) is int
                    and row["context_length"] > 0}
        if args.get("save") and local:
            with db() as c:
                c.execute("INSERT OR REPLACE INTO lm_endpoints(name,host,port,secret) VALUES('strata-local',?,?,?)",
                          (host,port,protect(key)))
        elif args.get("save"):
            with db() as c:
                if (host,port)!=(old_host,old):session_pair=None
                c.execute("UPDATE config SET port=?,secret=?,pair=CASE WHEN host=? AND port=? THEN pair ELSE '' END,host=? WHERE id=1", (port, protect(key),host,port,host))
        preferred = args.get("model")
        return {"imageInputs":image_inputs(rows),"host":host,"paired":bool(pair and (host,port)==(old_host,old)),"port": port, "model": preferred if preferred in models else (models[0] if models else ""), "models": models, "contexts": contexts}
    except (OSError, http.client.HTTPException) as exc:
        hint = ("このPCで Strata を起動し、「配信」の API ベース URL とモデルの準備状態を確認してください。"
                if host == "127.0.0.1" else
                "モデル側のPCで Strata を起動し、「配信」のローカルネットワーク共有と他のデバイス用のアドレスを確認してください。")
        raise inventory_error(exc, client is not None, hint) from exc
    finally:
        if client is not None:
            client.close()


def save_switch(host,port,key,remember):
    global session_pair
    encrypted=protect(key)
    with db() as c:
        changed=c.execute("UPDATE config SET pair=? WHERE host=? AND port=?", (encrypted if remember else "",host,port))
        if not changed.rowcount:
            raise ValueError("接続先が変更されました。もう一度登録してください。")
    session_pair=None if remember else (DATA,host,port,encrypted)


def local_control(command="list"):
    host, port, secret = endpoint("strata-local")
    if active_endpoint() != "strata-local" or host != "127.0.0.1" or not secret:
        raise ValueError("このPCのStrataに接続してください。")
    return local_strata.control(port, command)


def strata_control(command="list"):
    _, _, host, pair = config()
    if not pair:
        raise ValueError("Strata Model Switch を登録してください。")
    return switch_client.request(host, protect(pair, True), command)


def lm_post(host, port, key, action, body):
    client, headers = lm_connect(host, port, key)
    name = "lm-local" if host=="127.0.0.1" else "lm-lan"
    try:
        client.connect()
        client.sock.settimeout(180)
        client.request("POST", "/api/v1/models/" + action, json.dumps(body).encode(), headers)
        response = client.getresponse()
        if response.status not in (200, 201):
            raise ValueError(lm_error(response.status))
        result = json.loads(response.read(1000000))
        if not isinstance(result.get("instance_id"), str):
            raise ValueError("LM Studio の読み込み状態を確認できません。")
        return result["instance_id"]
    except (OSError, http.client.HTTPException) as exc:
        raise ValueError(lm_hint(name)) from exc
    finally:
        client.close()


def load_options(options, maximum):
    allowed = {"context_length": (1, 1048576), "eval_batch_size": (1, 8192),
               "offload_kv_cache_to_gpu": None, "flash_attention": None}
    if not isinstance(options, dict) or options.keys() - allowed.keys():
        raise ValueError("読み込み設定を確認してください。")
    for field, value in options.items():
        bounds = allowed[field]
        if (bounds and (type(value) is not int or not bounds[0] <= value <= bounds[1])) or (not bounds and type(value) is not bool):
            raise ValueError("読み込み設定を確認してください。")
    if maximum and options.get("context_length", 0) > maximum:
        raise ValueError(f"このモデルのコンテキスト上限は {maximum:,} です。")
    return options


def wait_model(check, timeout=25):
    end = time.monotonic() + timeout
    while not check():
        if time.monotonic() >= end:
            raise ValueError("モデルの状態を確認できないため停止しました。一覧を更新してください。")
        time.sleep(.5)


def peer_models(probe):
    # Only used for read-only probes of the OTHER server, never for unloads.
    try:
        return probe()
    except ValueError as exc:
        if isinstance(exc, NoPeerInventory) or isinstance(exc.__cause__, ConnectionRefusedError):
            return None
        raise


def peer_strata():
    try:
        return strata_control()
    except ValueError:
        # The helper can still be running after Strata has exited.
        peer = peer_models(lambda: verify_strata({"allowEmpty": True}))
        if peer is None or not peer["models"]:
            return None
        raise


def unload_lm(name, args, host, port, key, iid, mid):
    if lm_verify(name,args)[0]["instances"].get(iid)!=mid:
        raise ValueError("LM Studio の読み込み状態が変わりました。一覧を更新してください。")
    if lm_post(host,port,key,"unload",{"instance_id":iid})!=iid:
        raise ValueError("解放されたモデルを確認できません。")
    wait_model(lambda: iid not in lm_verify(name,args)[0]["instances"])
    managed.discard((name,host,port,iid))


def release_previous_local(args):
    # The new connection has already been verified and saved. Only inspect the
    # old loopback profile, never the new server's credentials or models.
    name, target = "lm-local", args.get("model")
    host, port, _ = endpoint(name)
    if (args.get("exclusive") is not True or args.get("endpoint")!=name or
            args.get("to") not in (*STRATA_ENDPOINTS,"lm-lan") or active_endpoint()!=args["to"] or
            host!="127.0.0.1" or (args.get("host"),args.get("port"))!=(host,port) or not target):
        raise ValueError("接続先またはモデルが変わりました。")
    local = {"host":host,"port":port}
    result = peer_models(lambda: lm_verify(name,local))
    if result is None:
        return {"done":True}
    info, key = result
    ids = [iid for iid,mid in info["instances"].items() if mid==target]
    if not ids:
        return {"done":True}
    if len(ids)!=1:
        raise ValueError("同じモデルが複数あります。LM Studio で対象を選んで解放してください。")
    iid = ids[0]
    release = [[name,target,iid]]
    if args.get("approved") is not None:
        if args["approved"]!=release:
            raise ValueError("LM Studio の読み込み状態が変わりました。")
    elif (name,host,port,iid) not in managed:
        return {"confirm":release}
    unload_lm(name,local,host,port,key,iid,target)
    return {"done":True,"released":True}


def manage_models(args):
    # Serialize picker actions and pre-send preparation. A test/refresh never changes residency.
    if not model_lock.acquire(False):
        raise ValueError("モデルを操作中です。")
    try:
        name, action = args["endpoint"], args["action"]
        source = args.get("from", name)
        # Haas warm-up and recognition share speech_lock. Permit only a read-only
        # check of the currently selected LM, never a picker or confirmed action.
        preflight = (name in ("lm-local","lm-lan") and source==name and action=="prepare"
                     and not args.get("loadNow") and args.get("approved") is None and bool(args.get("model")))
        with LOCK:
            speech_busy = media.speech_lock.locked()
            if active or (speech_busy and not preflight):
                raise ValueError("処理が終わってから切り替えてください。")
        if action=="leave-local":
            return release_previous_local(args)
        local = name == "strata-local"
        if "strata-local" in (name, source) and (source != name or action not in ("load", "unload")):
            raise ValueError("このPCのStrataのモデル画面から操作してください。")
        control = local_control if local else strata_control
        switching = source != name and action == "prepare"
        lm = name not in STRATA_ENDPOINTS
        exclusive = args.get("exclusive") is True and action != "unload"
        host, port = network.endpoint(args.get("host",endpoint(name)[0]),args["port"])
        if source != active_endpoint() or (not switching and
                (source!=name or (host,port)!=endpoint(name)[:2])):
            raise ValueError("接続先が変わりました。一覧を更新してください。")
        if action not in ("prepare","load","unload"):
            raise ValueError("操作を確認してください。")
        if action in ("load","unload"):
            agent_loop.invalidate()
        strata_port, secret, strata_host, pair = config()
        if local:
            strata_port = port
            verify_strata(dict(endpoint=name, allowEmpty=True))
        same = host==strata_host
        lm_name = name if lm else ("lm-local" if host=="127.0.0.1" else "lm-lan")
        if switching and (not exclusive or not pair or not same or
                {source,name}!={"strata",lm_name} or endpoint(source)[0]!=host or
                (not lm and port!=strata_port)):
            raise ValueError("同じPCに登録した接続先を選んでください。")
        target = args.get("model")
        lm_args = {"host":host,"port":port,"model":target} if lm else {}
        if switching and lm:
            lm_args.update(key=args.get("key",""))
        serving = []
        if switching and not lm:
            serving = verify_strata(dict(host=host,port=port,key=args.get("key","")))["models"]
        # A normal send to an already resident LM does not acquire or release
        # a model. Strata updates report busy even with no resident model.
        result = lm_verify(name, lm_args, strict=True) if lm else None
        if preflight and (exclusive or speech_busy or media.speech_lock.locked()):
            current = result[0]
            if current["live"]==[target] and list(current["instances"].values())==[target]:
                return {"done":True, "reuseInstance":next(iter(current["instances"]))}
        # A cold start or conflicting inventory can lead to load/unload below.
        if speech_busy or media.speech_lock.locked():
            raise ValueError("処理が終わってから切り替えてください。")
        strata = None
        releases = []
        if not lm:
            try:
                strata = control()
            except ValueError:
                # A paired helper isn't required to use an already served model.
                # All actual loads/unloads still require a working helper.
                if not switching or serving != [target]:
                    raise
        elif exclusive and same and pair:
            strata = peer_strata()
        if strata is not None:
            for entry in list(managed):
                if entry[:2]==("strata-local" if local else "strata",host) and entry[3] not in strata.get("instances",{}).values():
                    managed.discard(entry)
            if strata["busy"] or len(strata["live"])>1:
                raise ValueError("Strata は処理中または複数起動中です。先に完了を確認してください。")
            if switching and not lm and not strata["live"] and target not in strata["models"]:
                target = strata["models"][0] if len(strata["models"])==1 else None
                if not target:
                    # Open the destination picker before releasing any LM instance.
                    return {"selectionRequired": True}
            if not lm and action=="load":
                token = args.get("id",target)
                if target not in strata["models"] or not (token==target or token.endswith("/"+target)):
                    raise ValueError("Strata のモデル一覧を更新してください。")
            if strata["live"] and (lm or action=="unload"):
                mid = strata["live"][0]
                iid = strata.get("instances",{}).get(mid)
                if not iid:
                    raise ValueError("Strata を動かすPCの Strata Model Switch を更新してください。")
                if not lm and (mid != target or iid != args.get("instance")):
                    raise ValueError("Strata の読み込み状態が変わりました。")
                releases.append([name if local else "strata",mid,iid])
        elif lm and exclusive and same and secret and not pair:
            peer = peer_models(lambda: verify_strata({"allowEmpty":True}))
            if peer and peer["models"]:
                raise ValueError("Strata のモデルを解放するには補助アプリの登録が必要です。")
        with db() as c:
            known = c.execute("SELECT 1 FROM lm_endpoints WHERE name=? AND host=?",(lm_name,host)).fetchone()
        if not lm and exclusive and known:
            result = peer_models(lambda: lm_verify(lm_name, lm_args))
        if result is not None:
            info, key = result
            port = info["port"]
            for entry in list(managed):
                if entry[:3]==(lm_name,host,port) and entry[3] not in info["instances"]:
                    managed.discard(entry)
            if lm and action!="unload":
                if not target:
                    raise ValueError("モデルを選択してください。")
                options = load_options(args.get("options",{}), info["maximum"].get(target))
            for iid,mid in info["instances"].items():
                if action=="unload":
                    if iid!=args.get("instance") or mid!=target:
                        continue
                elif not ((exclusive and (not lm or mid!=target)) or (lm and action=="load" and mid==target)):
                    continue
                releases.append([lm_name,mid,iid])
            if lm and action=="unload" and not releases:
                raise ValueError("LM Studio の読み込み状態が変わりました。")
        if action=="unload" and not releases:
            raise ValueError("すでに解放されています。一覧を更新してください。")
        approved = args.get("approved")
        if approved is not None and approved != releases:
            raise ValueError("読み込み状態が変わりました。一覧を更新してください。")
        if releases and approved is None and (action=="unload" or len(releases)>1 or
                any((n,host,strata_port if n in STRATA_ENDPOINTS else port,iid) not in managed for n,mid,iid in releases)):
            return {"confirm":releases}
        for n,mid,iid in releases:
            if n in STRATA_ENDPOINTS:
                if not control("unload:"+iid).get("accepted"):
                    raise ValueError("Strata の解放を確認できません。")
                def idle():
                    state=control()
                    return not state["live"] and not state["busy"]
                wait_model(idle)
                managed.discard((n,host,strata_port,iid))
            else:
                unload_lm(n,lm_args,host,port,key,iid,mid)
        if not lm and result is not None:
            # Keep the final check strict after requesting a release.
            latest = lm_verify(lm_name,{}) if releases else peer_models(lambda: lm_verify(lm_name,{}))
            if latest is not None and latest[0]["instances"]:
                raise ValueError("LM Studio に使用中のモデルがあります。")
        if lm and (action=="load" or (action=="prepare" and (switching or args.get("loadNow") is True or args.get("options")) and target not in info["live"])):
            current = lm_verify(name,lm_args,strict=True)[0]
            if target in current["live"] or (exclusive and current["live"]):
                raise ValueError("モデルの状態が変わりました。再確認してください。")
            iid = lm_post(host,port,key,"load",dict(model=target,echo_load_config=True,**options))
            wait_model(lambda: lm_verify(name,lm_args)[0]["instances"].get(iid)==target)
            managed.add((name,host,port,iid))
        if switching and not lm and strata is not None and not strata["live"]:
            request = strata_control("load:"+target)
            if not request.get("accepted"):
                raise ValueError("Strata の読み込みを開始できません。")
            def ready():
                state = strata_control()
                if request.get("operationId") and state.get("operationId")==request["operationId"]:
                    if state.get("operation")=="failed":
                        raise ValueError("Strata で読み込みに失敗しました。")
                    if state.get("operation")=="running":
                        return False
                if state["busy"] or target not in state["live"]:
                    return False
                return target in verify_strata(dict(host=host,port=strata_port,key=args.get("key",""),allowEmpty=True))["models"]
            wait_model(ready,330)
            instance = strata_control().get("instances",{}).get(target)
            if instance:
                managed.add((name,host,strata_port,instance))
        if not lm and action=="load":
            return control("load:"+token)
        return {"done":True}
    finally:
        model_lock.release()


def stop(job):
    with LOCK:
        control = active.get(job)
        if control:
            control.cancel()
    if control:
        control.finished.wait(.5)


def picture(c, digest):
    row = c.execute("SELECT url FROM pictures WHERE digest=?", (digest,)).fetchone()
    if row is None:
        raise ValueError("画像が見つかりません。添付し直してください。")
    return row[0]


VISION_OFF = "Strataの配信モデルで画像読み取りがオフです。「モデル」→「モデルの読み込み・設定」で「画像を読み取る」をオンにして再読み込みしてください。"


def vision_image(conn, item):
    # Temporary generated pictures stay out of the history database. Never fetch URLs.
    if "screen" in item:
        from PIL import Image
        data = item["screen"]
        prefix = "data:image/webp;base64,"
        if not isinstance(data, str) or len(data)>16000000 or not data.startswith(prefix):
            raise ValueError("共有画像を確認してください。")
        raw = base64.b64decode(data[len(prefix):], validate=True)
        with Image.open(io.BytesIO(raw), formats=["WEBP"]) as image, io.BytesIO() as out:
            if max(image.size)>1920 or image.is_animated:
                raise ValueError("画面を縮小して共有してください。")
            image.convert("RGB").save(out,format="JPEG",quality=95,subsampling=0)
            return "data:image/jpeg;base64," + base64.b64encode(out.getvalue()).decode()
    if item.get("digest"):
        url = picture(conn, item["digest"])
    else:
        url = item.get("temporary", "")
        if not isinstance(url, str) or not url.startswith("data:image/webp;base64,"):
            raise ValueError("画像を確認できません。もう一度添付してください。")
    if url.startswith("data:image/webp;base64,"):
        with art_engine.unpack(url) as image, io.BytesIO() as out:
            image.save(out, format="JPEG", quality=94)
            return "data:image/jpeg;base64," + base64.b64encode(out.getvalue()).decode()
    return url


def with_images(messages):
    with db() as c:
        for msg in messages:
            images = msg.pop("images", [])
            if images:
                msg["content"] = [{"type": "text", "text": msg["content"]}] + [
                    {"type": "image_url", "image_url": {"url": vision_image(c, item)}}
                    for item in images]


class ReplyBoundary:
    """Filter an orphan closing marker in short LFM replies, including split tokens."""
    marker='</think>'
    def __init__(self):
        self.head=self.pending=''
        self.tail=None
        self.done=False

    def push(self,piece='',final=False):
        if self.done:return piece
        if self.tail is not None:
            self.tail+=piece
            if not final and len(self.tail)<=512:return ''
            self.done=True
            return self.finish()
        data=self.pending+piece
        self.pending=''
        lead,sep,rest=data.partition(self.marker)
        if not final and not sep:
            for n in range(min(len(data),len(self.marker)-1),0,-1):
                if data.endswith(self.marker[:n]):
                    lead,self.pending=data[:-n],data[-n:]
                    break
        self.head+=lead
        if any(token in self.head for token in ('<think>',chr(96),'「</','</code>')) or len(self.head)>512:
            self.done=True
            return data
        if sep:
            self.tail=rest
            if final:return lead+self.finish()
        return lead

    def finish(self):
        a,b=self.head.strip(),self.tail.strip()
        if a and (b==a or a.endswith(('。','！','？','!','?')) and b.startswith(a)):return b[len(a):]
        return self.tail


def generate(args, emit):
    memory_task.cancel()
    job = args["job"]
    cancel = agent_loop.Control()
    with LOCK:
        if active or model_lock.locked():
            raise ValueError("別の回答を生成中です。完了後にもう一度お試しください。")
        active[job] = cancel
    client = research = usage = None
    shared = "shareTarget" in args
    if shared:
        args = dict(args, web=None, agent={}, recall=None, imageDetail="off")
    spec = args.get("agent") or {}
    loop = isinstance(spec, dict) and spec.get("enabled") is True
    if loop and spec.get("hold") is True:
        cancel.pause(True,0)
    original_emit = emit

    def emit(event):
        cancel.check()
        original_emit(event)

    try:
        name = active_endpoint()
        if args.get("endpoint", name) != name:
            raise ValueError("接続先が変わりました。画面を開き直してください。")
        lm = name not in STRATA_ENDPOINTS
        # Inventory is read-only. A slow LAN probe must not keep an interrupted
        # investigation in the single active slot while the user asks again.
        def inventory():
            request={"model":args.get("model")}
            return lm_verify(name,request,strict=True) if lm else (verify_strata(dict(request,endpoint=name)),None)
        selected, key = cancel.run(inventory) if loop or shared else inventory()
        if shared:
            if args["shareTarget"] != [name,selected["host"],selected["port"],selected["model"]]:
                raise ValueError("共有先が変わりました。共有をやり直してください。")
            if lm and selected["model"] not in selected["live"]:
                raise ValueError("先に LM Studio でモデルを読み込んでください。")
            if lm and selected.get("vision",{}).get(selected["model"]) is False and args["messages"][-1].get("images"):
                raise ValueError("文字専用のモデルです。Edge 本文を使うか、画像対応モデルに変更してください。")
        if lm:
            selected["endpoint"] = name
            reuse = args.get("reuseInstance")
            if reuse and selected["instances"].get(reuse)!=selected["model"]:
                raise ValueError("LM Studio のモデルが解放または変更されました。もう一度送信してください。")
        if not selected["model"]:
            raise ValueError("モデル画面で Strata のモデルを読み込んでください。")
        if args.get("exclusive") and lm and (any(m != selected["model"] for m in selected["live"]) or len(selected["instances"])>1):
            raise ValueError("LM Studio の読み込み状態が変わりました。モデル一覧を更新してください。")
        emit(selected)
        if cancel.is_set():
            return
        body = {k: args[k] for k in ("messages", "temperature", "top_p", "max_tokens", "reasoning_effort")}
        if not lm and selected.get("imageInputs", {}).get(selected["model"]) is False:
            if body["messages"][-1].get("images"):
                raise ValueError(VISION_OFF)
            # Old attachments must not prevent subsequent text-only questions.
            for m in body["messages"]:
                m.pop("images", None)
        top_k = args.get("top_k", 0)
        if type(top_k) is not int or not 0 <= top_k <= (10000 if lm else 64):
            raise ValueError("Top K の値を確認してください。")
        if top_k:
            body["top_k"] = top_k
        if lm and args.get("repeat_penalty") is not None:
            repeat = args["repeat_penalty"]
            if type(repeat) not in (float, int) or not 0 < repeat <= 2:
                raise ValueError("繰り返しペナルティの値を確認してください。")
            body["repeat_penalty"] = repeat
        # A zero preference delegates the output budget to the engine.
        limit = body["max_tokens"]
        context = selected["contexts"].get(selected["model"])
        if not limit or (context and limit >= context):
            del body["max_tokens"]
        inference_id = selected["model"]
        if lm:
            matches = [iid for iid, mid in selected["instances"].items() if mid == inference_id]
            if matches and inference_id not in matches:
                inference_id = matches[0]
            options = selected["reasoning"][selected["model"]]
            if not options:
                body.pop("reasoning_effort", None)
            elif "on" in options and body["reasoning_effort"] != "none":
                body["reasoning_effort"] = "medium"
            body["ttl"] = 300
        else:
            host, port, secret = endpoint(name)
            if shared and (host,port)!=(selected['host'],selected['port']):
                raise ValueError("共有先が変わりました。共有をやり直してください。")
            key = protect(secret, True) if secret else ""

        def open_model(deadline=None):
            cancel.check(deadline, True)
            timeout = min(6, max(.05,deadline-time.monotonic())) if deadline else 8
            if lm:
                conn, headers = lm_connect(selected["host"], selected["port"], key)
                conn.timeout = timeout
                conn.connect()
            else:
                conn, headers = connect(host, port, key, timeout)
            try:
                cancel.check(deadline, True)
                cancel.track(conn.sock)
                conn.sock.settimeout(max(.05,deadline-time.monotonic()) if deadline else 300)
                return conn, headers
            except Exception:
                conn.close()
                raise

        def decide(messages, tools, deadline, *, review=False, reading=False):
            request = dict(model=inference_id, stream=False, messages=messages, temperature=.1, max_tokens=192)
            if reading:
                request.update(temperature=0, max_tokens=384)
            if "reasoning_effort" in body:
                request["reasoning_effort"]="none"
            if review:
                request.update(reasoning_effort=body["reasoning_effort"],max_tokens=512,temperature=.4,repeat_penalty=1.1)
            if tools:
                request["tools"]=tools
            conn, headers = open_model(deadline)
            sock = conn.sock
            try:
                cancel.check(deadline, True)
                conn.request("POST","/v1/chat/completions",json.dumps(request,ensure_ascii=False).encode(),headers)
                response=conn.getresponse()
                if response.status in (400,404,415,422,501):
                    raise agent_loop.ProtocolError
                if response.status!=200:
                    raise ValueError((lm_error if lm else error_status)(response.status))
                return json.loads(response.read(512000))
            except TimeoutError:
                raise agent_loop.Expired from None
            finally:
                cancel.forget(sock)
                conn.close()

        url_images = []
        query = args.get("web")
        if isinstance(spec,dict) and (spec.get("webAllowed") is False or spec.get("scope")=="none"):
            query=None
        if loop:
            identity=(name,selected["host"],selected["port"],inference_id,context,tuple(selected.get("live",[])))
            research=agent_loop.Research(args,cancel,emit,decide,identity,context)
            research.compact_review=bool(lm and 'lfm3' in selected['model'].lower().replace('lfm-3','lfm3'))
            research.split_thinking=bool(research.deep and research.compact_review
                                         and body.get('reasoning_effort') not in (None,'none'))
            result=research.prepare(body)
            query=spec.get("urls") if result=="legacy" else None
            if not result and not research.plans:
                research=None
        if query:
            try:
                # A cancelled legacy fetch cannot proceed to another provider or a redirect.
                url_images = cancel.run(lambda:web_lookup.enrich(body["messages"], query, emit, cancel), network=loop)
            except web_lookup.LookupFailure as exc:
                emit({"error": str(exc), "webError": True})
                return
        if research:
            research.progress("answer","回答を作成中")
        citations=agent_loop.Citations(research.info["sources"]) if research and research.info else None
        visual = bool(url_images) or any(m.get("images") for m in body["messages"])
        with_images(body["messages"])
        original_content = None
        last_message = body['messages'][-1]
        if lm and not (url_images or query or loop) and isinstance(last_message['content'], list):
            deadline=time.monotonic()+45
            def read_image(url, prompt):
                cancel.check(deadline,True)
                msg=[dict(role='user',content=[dict(type='text',text=prompt),dict(type='image_url',image_url=dict(url=url))])]
                choice=decide(msg,None,deadline,reading=True)['choices'][0]
                result=choice['message']['content']
                if choice.get('finish_reason')=='length' or not isinstance(result,str) or not result.strip():
                    raise ValueError('partial')
                return result.strip()
            try:
                # Don't persist extracted text or change the caller's prompt.
                parts = [part.copy() for part in last_message['content']]
                if vision_detail.enrich(parts,args.get('imageDetail','auto'),
                                        read_image,lambda label:emit(dict(imageProgress=label))):
                    original_content = last_message['content']
                    body['messages'] = [*body['messages'][:-1], dict(last_message,content=parts)]
            except (ValueError,KeyError,IndexError,TypeError,OSError,ImportError,http.client.HTTPException,
                    agent_loop.Expired,agent_loop.ProtocolError):
                cancel.check()
                emit(dict(imageProgress='原画像で確認中'))
        if url_images:
            last = body["messages"][-1]
            if isinstance(last["content"], str):
                last["content"] = [{"type": "text", "text": last["content"]}]
            last["content"][1:1] = [{"type": "image_url", "image_url": {"url": url}} for url in url_images]
        original_messages=body['messages']
        used=recall.lookup(DATA,args.get('recall'),name,selected['model'],context=context) if not visual and not shared else []
        applied=recall.attach(body,used,context)
        body.update(model=inference_id, stream=True, stream_options={"include_usage": True})
        if visual and name == "strata-local":
            emit(dict(imageProgress="このPCのStrataで画像を確認中", localVision=True))
        while True:
            client, headers = open_model()
            cancel.check(None,True)
            client.request("POST", "/v1/chat/completions", json.dumps(body, ensure_ascii=False).encode(), headers)
            response = client.getresponse()
            if applied and response.status in (400,413,422):
                cancel.forget(client.sock)
                client.close()
                body['messages']=original_messages
                applied=False
                continue
            if applied and response.status==200:
                emit(dict(memoryIds=[x['id'] for x in used],memoryRefs={x['id']:x['revision'] for x in used}))
            if not original_content or response.status not in (400,413,422):
                break
            # Added notes may push a nearly full conversation beyond the context limit.
            cancel.forget(client.sock)
            client.close()
            body['messages'][-1]['content'] = original_content
            original_content = None
            emit(dict(imageProgress='原画像で再確認中'))
        if lm and response.status != 200:
            if visual and response.status in (400, 415, 422):
                raise ValueError("LM Studioで画像の処理に失敗しました。画像対応モデルと画像入力設定を確認してください。")
            raise ValueError(lm_error(response.status))
        if visual and response.status in (400, 413, 415, 422, 500, 502, 503):
            detail = response.read(4096).lower()
            if b"without the vision encoder" in detail or b"cannot read images" in detail:
                raise ValueError(VISION_OFF)
            if response.status == 413 or b"context length" in detail or b"context size" in detail:
                raise ValueError("画像または会話が長すぎます。画像を小さくするか、新しいチャットで試してください。")
            raise ValueError(f"画像を含む会話を処理できません。StrataのVision設定、画像サイズ、会話の長さを確認してください。(HTTP {response.status})")
        if response.status != 200:
            raise ValueError(error_status(response.status))
        boundary=ReplyBoundary() if (lm and inference_id.lower().startswith('lfm3')
            and not citations and not visual and '</think>' not in str(original_messages[-1]['content'])) else None
        finished = wrote = exhausted = False
        for line in response:
            if cancel.is_set():
                return
            if not line.startswith(b"data:"):
                continue
            raw = line[5:].strip()
            if raw == b"[DONE]":
                finished = True
                break
            if not raw:
                continue
            obj = json.loads(raw)
            if obj.get("error"):
                if lm:
                    raise ValueError("LM Studioで生成に失敗しました。モデルの状態と会話の長さを確認してください。")
                if visual:
                    raise ValueError("画像の処理に失敗しました。StrataのVision設定を確認してください。")
                raise ValueError("Strataで生成エラーが発生しました。配信画面を確認してください。")
            choice = (obj.get("choices") or [{}])[0]
            delta = choice.get("delta") or {}
            finished |= bool(choice.get("finish_reason"))
            usage = obj.get("usage") or usage
            piece = delta.get("content")
            wrote |= bool(piece and piece.strip())
            exhausted |= choice.get('finish_reason')=='length'
            if boundary and piece:
                piece=boundary.push(piece)
            if citations and piece:
                piece=citations.push(piece)
            emit({"text": piece, "thinking": delta.get("reasoning_content") or delta.get("reasoning"),
                  "usage": obj.get("usage"), "reason": choice.get("finish_reason")})
        if boundary:
            tail=boundary.push(final=True)
            if tail:emit(dict(text=tail))
        if not finished and not cancel.is_set():
            raise ValueError("受信が途中で切れました。再生成してください。")
        if (lm and research and research.info and research.info['sources'] and exhausted
                and not wrote and not visual and body.get('reasoning_effort') not in (None,'none')):
            # One bounded retry on exactly the same evidence. No second search.
            cancel.check(None,True)
            try:
                result=decide(body['messages'],None,time.monotonic()+30)
            except (agent_loop.Expired,agent_loop.ProtocolError) as exc:
                raise ValueError('思考が上限に達しました。思考をオフにして再生成してください。') from exc
            choice=result['choices'][0]
            piece=choice['message'].get('content')
            if not piece:
                raise ValueError('本文を生成できませんでした。思考をオフにして再生成してください。')
            emit(dict(text=citations.push(piece),reason=choice.get('finish_reason') or 'stop',usage=result.get('usage'),
                      citationWarning='思考が上限に達したため、同じ資料から思考オフで再回答しました。'))
        if citations:
            tail=citations.push(final=True)
            if tail:
                emit({"text":tail})
            if citations.invalid:
                emit({"citationWarning":"一致しない出典番号やリンクを除きました。"})
        emit({"done": True})
    except agent_loop.Cancelled:
        return
    except (OSError, http.client.HTTPException) as exc:
        if cancel.is_set():
            return
        if name not in STRATA_ENDPOINTS:
            raise ValueError(lm_hint(name)) from exc
        raise
    finally:
        if client:
            client.close()
        with LOCK:
            if active.get(job) is cancel:
                active.pop(job, None)
        cancel.finished.set()
        if research and spec.get("diagnostics") is True:
            try:
                with (DATA/"web-research.jsonl").open("a",encoding="utf8") as log:
                    log.write(json.dumps(dict(steps=research.trace,elapsedMs=research.elapsed(),
                        reason="cancelled" if cancel.is_set() else research.reason,
                        **agent_loop.counts(usage)),ensure_ascii=False)+"\n")
            except OSError:
                pass


def make_art(args, emit, song=False):
    memory_task.cancel()
    control = agent_loop.Control()
    job = args['job']
    with LOCK:
        if active or model_lock.locked():
            raise ValueError("処理中です。完了後にもう一度お試しください。")
        active[job] = control

    def translate(system, user):
        name, model = args["endpoint"], args["model"]
        lm = name not in STRATA_ENDPOINTS
        def inventory():
            control.check()
            if name != active_endpoint():
                raise ValueError("接続先が変更されました。もう一度生成してください。")
            data, key = lm_verify(name, {"model":model}, strict=True) if lm else (verify_strata({"model":model,"endpoint":name}), None)
            if not model or data["model"] != model or (data["host"], data["port"]) != (args["host"], args["port"]):
                raise ValueError("モデルか接続先が変わりました。再確認してください。")
            return data, key

        data, key = inventory()
        picks=recall.lookup(DATA,args.get('recall'),name,model,'song' if song else 'art')
        if picks:user=recall.note(picks)+user
        host, port = data["host"], data["port"]
        reference = args.get("referenceImage") if not song and args.get("scene") else None
        if reference:
            if not lm and data.get("imageInputs", {}).get(model) is False:
                raise ValueError(VISION_OFF)
            if not isinstance(reference, dict):
                raise ValueError("参考画像を確認できません。添付し直してください。")
            with db() as c:
                url = reference.get("temporary", "")
                if not reference.get("digest") and isinstance(url,str) and url.startswith("data:image/jpeg;base64,"):
                    validate_picture(url)
                else:
                    url = vision_image(c, reference)
            user = [{"type":"text","text":user}, {"type":"image_url","image_url":{"url":url}}]
        if lm:
            ids = [i for i, m in data["instances"].items() if m == model]
            if not ids:
                raise ValueError("LM Studioでモデルを読み込んでください。")
            iid = model if model in ids else ids[0]
            if reference or song:
                body = dict(model=iid, temperature=0, stream=False, max_tokens=240,
                            messages=[dict(role="system",content=system),dict(role="user",content=user)])
                if "off" in data["reasoning"][model]:
                    body["reasoning_effort"] = "none"
                path = "/v1/chat/completions"
            else:
                body = dict(model=iid, system_prompt=system, input=user, temperature=0,
                            max_output_tokens=240, store=False, stream=False)
                if "off" in data["reasoning"][model]:
                    body["reasoning"] = "off"
                path = "/api/v1/chat"
            client, headers = lm_connect(host, port, key)
            client.connect()
        else:
            iid = model
            body = dict(model=model, temperature=0, stream=False, max_tokens=240, reasoning_effort="none",
                        messages=[dict(role="system",content=system),dict(role="user",content=user)])
            path = "/v1/chat/completions"
            client, headers = connect(host, port, protect(endpoint(name)[2], True), 8)
        sock = client.sock
        try:
            control.track(sock)
            sock.settimeout(120)
            if song:
                body.update(temperature=.82, max_tokens=900)
                body['response_format'] = singing.response_format(args.get('seconds',10))
            client.request("POST", path, json.dumps(body, ensure_ascii=False).encode(), headers)
            response = client.getresponse()
            if song and response.status in (400,422):
                # Some local model providers do not implement JSON Schema.
                response.close()
                control.forget(sock)
                client.close()
                control.check()
                if lm:
                    client, headers = lm_connect(host, port, key)
                    client.connect()
                else:
                    client, headers = connect(host, port, protect(endpoint(name)[2], True), 8)
                sock = client.sock
                control.track(sock)
                sock.settimeout(120)
                body.pop('response_format')
                client.request("POST", path, json.dumps(body, ensure_ascii=False).encode(), headers)
                response = client.getresponse()
            if response.status != 200:
                if song:
                    raise ValueError(f"作詞・作曲に失敗しました（HTTP {response.status}）。")
                if reference:
                    raise ValueError(f"参考画像を読み取れませんでした（HTTP {response.status}）。画像対応モデルと画像入力設定を確認してください。")
                raise ValueError(f"英文変換に失敗しました（HTTP {response.status}）。モデルを確認してください。")
            result = json.loads(response.read(4000000))
        finally:
            control.forget(sock)
            client.close()
        after, _ = inventory()
        actual = result.get("model_instance_id") or result.get("model")
        if (actual and actual not in (model, iid)) or (lm and after["instances"].get(iid) != model):
            raise ValueError("処理中にモデルが変わったため、生成を中止しました。")
        if lm and not reference and not song:
            raw = " ".join(x["content"] for x in result["output"] if x["type"] == "message")
        else:
            raw = result["choices"][0]["message"]["content"]
        if not isinstance(raw, str):
            raise ValueError("モデルの出力を取得できません。モデルと入力を確認してください。")
        return raw, iid, actual

    try:
        if song:
            import singing
            return singing.generate(args, emit, control, translate, DATA)
        art_engine.generate(args, emit, control, translate)
    except agent_loop.Cancelled:
        return
    except (OSError, http.client.HTTPException, KeyError, IndexError, json.JSONDecodeError) as exc:
        if not control.is_set():
            if song:
                raise ValueError("作曲に失敗しました。接続先とCPU音声環境を確認してください。") from exc
            raise ValueError("画像生成に失敗しました。接続と画像エンジンを確認してください。") from exc
    finally:
        with LOCK:
            active.pop(job, None)
        control.finished.set()


def validate_picture(url):
    if url.startswith("data:image/webp;base64,"):
        art_engine.unpack(url)
    elif not url.startswith(("data:image/jpeg;base64,", "data:image/png;base64,")):
        raise ValueError("画像の形式に対応していません。")


def resources():
    # Windows MEMORYSTATUSEX, in bytes. No GPU runtime is loaded by the chat process.
    info = (ct.c_ulonglong * 8)()
    info[0] = ct.sizeof(info)
    data = {}
    if ct.windll.kernel32.GlobalMemoryStatusEx(ct.byref(info)):
        data.update(ram=info[1] >> 20, available=info[2] >> 20)
    try:
        result = subprocess.run(["nvidia-smi.exe", "--query-gpu=memory.total,memory.free,utilization.gpu",
                                 "--format=csv,noheader,nounits"], capture_output=True,
                                creationflags=subprocess.CREATE_NO_WINDOW, timeout=3, check=True)
        fields = result.stdout.splitlines()[0].split(b",")
        data.update(vram=int(fields[0]), free=int(fields[1]))
        if len(fields)>2:data['gpuUsage']=int(fields[2])
    except (OSError, subprocess.SubprocessError, ValueError, IndexError):
        pass
    return data


def restore_history(data):
    # Restore as new conversations only. Never import credentials or executable settings.
    if data.get("format") != "strata-history-1":
        raise ValueError("Strata Chat の履歴ファイルを選んでください。")
    restored = []
    with db() as c:
        for old in reversed(data["chats"]):
            chat = dict(id=str(uuid.uuid4()), title=str(old["title"]), messages=[],
                        folder=str(old.get("folder", "")), pin=bool(old.get("pin")))
            if old.get("memoryPrivate") is True:
                chat["memoryPrivate"] = True
            for m in old["messages"]:
                if m["role"] not in ("user", "assistant") or not isinstance(m["content"], str):
                    raise ValueError("会話の形式を確認してください。")
                msg = dict(role=m["role"], content=m["content"])
                if m["role"] == "user":
                    for flag in ("topicStart", "memorySkipped"):
                        if m.get(flag) is True:
                            msg[flag] = True
                elif m.get("memoryUsed") is True or (isinstance(m.get("memoryIds"), list) and m["memoryIds"]):
                    # Preserve the history boundary without linking to another profile's memory IDs.
                    msg["memoryUsed"] = True
                for key in ("model", "thinking", "stats", "note", "voicePersona"):
                    if isinstance(m.get(key), str):
                        msg[key] = m[key]
                if m.get("stamp") in art_storage.STAMPS and m["role"] == "assistant":
                    msg["stamp"] = m["stamp"]
                if m.get("artRequest") is True:
                    msg["artRequest"] = True
                if m["role"] == "assistant" and isinstance(m.get("art"), dict):
                    msg["art"] = {k:v for k,v in m["art"].items() if type(v) in (str,int,float,bool)}
                if isinstance(m.get("web"), dict):
                    web = m["web"]
                    msg["web"] = dict(provider=str(web.get("provider", "")), time=str(web.get("time", "")),
                                      note=str(web.get("note", "")), combined=bool(web.get("combined")),
                                      sources=[{k: str(s.get(k, "")) for k in ("title","url","scope")}
                                               for s in web.get("sources", [])])
                for item in m.get("images", []):
                    digest = item["digest"]
                    url = data["pictures"][digest]
                    validate_picture(url)
                    if hashlib.sha256(url.encode()).hexdigest() != digest:
                        raise ValueError("添付画像が破損しています。")
                    c.execute("INSERT OR IGNORE INTO pictures VALUES(?,?)", (digest, url))
                    msg.setdefault("images", []).append(dict(id=str(uuid.uuid4()), digest=digest, name=str(item.get("name","画像"))))
                for imported in msg.get("images", []):
                    art_storage.register(c, msg, imported, True)
                chat["messages"].append(msg)
            c.execute("INSERT INTO chats VALUES(?,?,?)", (chat["id"], time.time_ns(), json.dumps(chat,ensure_ascii=False)))
            restored.append(chat)
    return {"chats": restored[::-1]}


def dispatch(route, args):
    if route == "/edge-page":
        import edge_receive
        return edge_receive.receive(args)
    if route == "/eco":
        try:return eco.service.dispatch(DATA,args,getattr(window,'alert_eco',None))
        except OSError as exc:raise ValueError('登録フォルダーとファイルの状態を確認してください。') from exc
    if route == "/memory":return recall.dispatch(DATA,args)
    if route == "/eco-aside":return memory_task.aside(sys.modules[__name__],args)
    if route == "/eco-aside-stop":
        if args.get("ticket"):memory_task.cancel(args["ticket"])
        return {}
    if route == "/memory-assist":return memory_task.classify(sys.modules[__name__],args)
    if route == "/memory-stop":
        memory_task.cancel()
        return {}
    global session_pair
    if route == "/art-loras":
        return art_engine.lora_list(args.get("open") is True)
    if route == "/art-folder":
        try:
            return art_engine.browse(args.get("folder", ""))
        except Exception as exc:
            raise ValueError("フォルダーを開けません。保存先のパスを入力してください。") from exc
    if route == "/art-export":
        with db() as c:
            url = picture(c, args["digest"]) if args.get("digest") else args.get("url", "")
            result = art_engine.export(url, args)
            art_storage.track(c, args, result["path"])
            return result
    if route == "/art-purge":
        with db() as c:
            return {"expired": art_storage.purge(c)}
    if route in ("/voice-export","/voice-import","/voice-cache"):
        return voice_bank.handle(route,args)
    if route == "/resources":
        return resources()
    if route == "/asr-warm":
        engine = args.get("engine")
        if engine == media.haas_gguf.GPU and media.gguf_model is None:
            # Keep spare VRAM above the measured ~800 MiB peak. Manual ASR is unaffected.
            free = resources().get("free")
            if free is not None and free < 1200:
                return {"ready": False}
        return {"ready": media.warm_asr(engine)}
    if route == "/conversation":
        local_tts.conversation(args.get("active") is True)
        return {}
    if route == "/backup":
        with db() as c:
            chats = [json.loads(row[0]) for row in c.execute("SELECT data FROM chats ORDER BY updated DESC")]
            ids = {i["digest"] for chat in chats for m in chat["messages"] for i in m.get("images", [])}
            return dict(format="strata-history-1", chats=chats, pictures={d:picture(c,d) for d in ids})
    if route == "/restore":
        return restore_history(args)

    if route == "/diagnostics":
        import importlib.util
        return dict(nativeRuntime=components.native_runtime(),pdf=bool(importlib.util.find_spec("pypdf")))
    if route == "/model-action":
        return manage_models(args)
    if route == "/discover":
        return {"servers":network.discover()}
    if route.startswith("/components"):
        return components.dispatch(route,args,DATA,local_tts,media)
    if route in ("/switch-preview", "/switch-register"):
        port, secret, host, pair = config()
        if not secret or (args.get("host"),args.get("port")) != (host,port):
            raise ValueError("接続設定で Strata のアドレスと APIキーを確認して保存してください。")
        if route == "/switch-preview":
            return {"number":switch_client.preview(host)}
        remember = args.get("remember") is True
        key = switch_client.register(host,args.get("number"),remember)
        save_switch(host,port,key,remember)
        return {"paired":True}
    if route == "/local-strata-list":
        return local_control()
    if route.startswith("/switch-"):
        if active_endpoint() != "strata":
            raise ValueError("Strataに接続してから操作してください。")
        port, secret, host, pair = config()
    if route == "/switch-forget":
        session_pair=None
        with db() as c: c.execute("UPDATE config SET pair='' WHERE id=1")
        return {}
    if route == "/switch-load":
        return manage_models(dict(args,action="load",endpoint="strata",port=port,model=args["id"].split("/")[-1],exclusive=True))
    if route == "/switch-list":
        code=args.get("key","").strip()
        if code:
            remember=args.get("remember") is True
            key=switch_client.register(host,code,remember)
            save_switch(host,port,key,remember)
        elif pair:
            key=protect(pair,True)
        else:
            raise ValueError("補助アプリで登録コードを発行してください。")
        return switch_client.request(host,key,"list")
    if route == "/voice-window":
        # An active microphone can keep Edge reporting a visible document.
        # Wait on the desktop thread's event rather than polling every frame.
        return {"minimized": window.minimized.wait(5) if window else None}
    if route == "/attach-window":
        return {"attached": bool(window and window.attach(WINDOW_TITLE))}
    if route == "/window" and window:
        if args["startup"] not in ("normal", "remember", "max", "tray") or type(args["tray"]) is not bool or type(args.get("closeTray", True)) is not bool:
            raise ValueError("起動設定を確認してください。")
        if "autoLaunch" in args:
            desktop.set_login(args["autoLaunch"])
        window.save(startup=args["startup"], tray=args["tray"], closeTray=args.get("closeTray", True))
        return {}
    if route == "/exit" and window:
        window.exit()
        return {}
    if route == "/meguru":
        import meguru
        return meguru.dispatch(args)
    if route == "/tts-status":
        return local_tts.status()
    if route == "/tts-choice":
        if components.ready("pdd4"):
            try:
                line=subprocess.check_output(["nvidia-smi.exe","--query-gpu=memory.free,utilization.gpu","--format=csv,noheader,nounits"],timeout=4,creationflags=subprocess.CREATE_NO_WINDOW)
                free,util=map(int,line.splitlines()[0].split(b","))
                if free>=6000 and util<15:return {"engine":"pdd4"}
            except (OSError,ValueError,IndexError,subprocess.SubprocessError):pass
        return {"engine":"cpu_balance"}
    if route == "/tts-prepare":
        if components.busy():return {"ready":False}
        engine = args.get("engine")
        if engine in ("pdd2", "pdd4") and local_tts.status()["loaded"] != engine:
            # The chat already uses 5000 MiB as its low-VRAM threshold.
            if resources().get("free", 0) < 5000:
                return {"ready": False, "low": True}
        return {"ready": local_tts.prepare(args)}
    if route == "/tts-purge":
        local_tts.set_purge(args.get("enabled"), args.get("seconds"), args.get("engine"))
        return {}
    if route == "/tts-stop":
        local_tts.stop(args.get("job"))
        return {}
    if route == "/tts-release":
        local_tts.release()
        return {}
    if route == "/ping":
        return {}
    if route == "/init":
        name = active_endpoint()
        host, port, secret = endpoint(name)
        pair = config()[3]
        with db() as c:
            art_storage.purge(c)
            return dict(asrInstalled=[k for k in components.ASR if components.ready(k)],miuReady=bool(voice_bank.miu_reference()),avatarSizes=[window.prefs.get(k) for k in ("petSize","fullPetSize")] if window else [],autoLaunch=desktop.login_state() if window else None, tts=local_tts.available(), voiceEngines=True, autoOutput=True, paired=bool(pair), desktop=WINDOW_TITLE if window else None, endpoint=name, profiles=profiles(), host=host, port=port, saved=name not in STRATA_ENDPOINTS or bool(secret), agentLoop=True, web=True, webCombined=True, inlineUrls=True, chats=[json.loads(row[0]) for row in c.execute("SELECT data FROM chats ORDER BY updated DESC")])
    if route == "/save":
        chat = args["chat"]
        refs = {}
        with db() as c:
            for m in chat["messages"]:
                art_storage.prepare(m)
                for item in m.get("images", []):
                    url = item.pop("url", None)
                    if url:
                        validate_picture(url)
                        digest = hashlib.sha256(url.encode()).hexdigest()
                        refs[item["id"]] = item["digest"] = digest
                        c.execute("INSERT OR IGNORE INTO pictures VALUES(?,?)", (digest, url))
                    art_storage.register(c, m, item, bool(url))
            c.execute("INSERT OR REPLACE INTO chats VALUES(?,?,?)", (chat["id"], time.time_ns(), json.dumps(chat, ensure_ascii=False)))
        return {"refs": refs}
    elif route == "/image":
        with db() as c:
            return {"url": picture(c, args["digest"])}
    elif route in ("/delete", "/delete-selected"):
        ids = [args["id"]] if route == "/delete" else args["ids"]
        if not isinstance(ids, list) or not ids or not all(isinstance(i, str) and i for i in ids):
            raise ValueError("削除するチャットを選択してください。")
        with recall.deleting_chats(DATA, ids, db) as c:
            c.executemany("DELETE FROM chats WHERE id=?", [(i,) for i in ids])
            c.execute("""DELETE FROM pictures WHERE digest NOT IN
                      (SELECT json_extract(i.value,'$.digest') FROM chats,
                       json_each(chats.data,'$.messages') m, json_each(m.value,'$.images') i)""")
    elif route == "/verify":
        return verify(args)
    elif route == "/forget":
        name = args.get("endpoint", active_endpoint())
        endpoint(name)
        with db() as c:
            if name == "strata":
                session_pair=None
                c.execute("UPDATE config SET secret='',pair='' WHERE id=1")
            else:
                c.execute("UPDATE lm_endpoints SET secret='' WHERE name=?", (name,))
        return {"profiles": profiles()}
    elif route == "/research-hold":
        with LOCK:
            control = active.get(args["job"])
            if control and type(args.get("seq")) is int:
                control.pause(args.get("hold") is True,args["seq"])
    elif route == "/stop":
        stop(args["job"])
    else:
        raise ValueError("未対応の操作です。")
    return {}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def start(self, mime):
        self.send_response(200)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; media-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()

    def valid(self):
        return self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"

    def do_GET(self):
        files = {"/setup.js":("setup.js","application/javascript"),"/miu.mp3":("voices/miu.mp3","audio/mpeg"),"/share.js":("share.js","application/javascript"), "/share.css":("share.css","text/css"), "/proactive.js":("proactive.js","application/javascript"),"/eco.js":("eco.js","application/javascript"),"/focus.js":("focus.js","application/javascript"),"/memory.js":("memory.js","application/javascript"),"/sing.js": ("sing.js","application/javascript"), "/art.js": ("art.js","application/javascript"), "/avatar-actions.png":("avatar-actions.png","image/png"), "/avatar-full.png":("avatar-full.png","image/png"), "/avatar-gestures.png":("avatar-gestures.png","image/png"), "/reference.js":("reference.js","application/javascript"), "/studio.js":("studio.js","application/javascript"), "/studio.css":("studio.css","text/css"), "/avatar.png":("avatar.png","image/png"), "/acting.js": ("acting.js", "application/javascript"), "/extras.js": ("extras.js", "application/javascript"), "/characters.js": ("characters.js", "application/javascript"), "/": ("index.html", "text/html"), "/app.js": ("app.js", "application/javascript"),
                 "/companion.js": ("companion.js", "application/javascript"),
                 "/speech_level.js": ("speech_level.js", "application/javascript"),
                 "/topic.js": ("topic.js", "application/javascript"),
                 "/media.js": ("media.js", "application/javascript"),
                 "/meguru.js": ("meguru.js", "application/javascript"),
                 "/meguru_guide.js": ("meguru_guide.js", "application/javascript"),
                 "/voice_talk.js": ("voice_talk.js", "application/javascript"),
                 "/voice_mic.js": ("voice_mic.js", "application/javascript"),
                 "/style.css": ("style.css", "text/css"), "/logo.svg": ("logo.svg", "image/svg+xml")}
        files.update({f"/stamps/{key}.webp": (f"docs/images/stamps/{key}.webp", "image/webp")
                      for key in art_storage.STAMPS})
        if not self.valid() or self.path not in files:
            return self.send_error(404)
        file, mime = files[self.path]
        data = (ROOT / file).read_bytes()
        if file == "voices/miu.mp3" and hashlib.sha256(data).hexdigest()!=voice_bank.MIU_ASSET:
            return self.send_error(500)
        if file == "index.html":
            data = data.replace(b"__SESSION__", SESSION.encode())
        self.start(mime)
        self.wfile.write(data)

    def emit(self, data):
        self.wfile.write((json.dumps(data, ensure_ascii=False) + "\n").encode())
        self.wfile.flush()

    def do_POST(self):
        global last_seen
        if (not self.valid() or self.headers.get("Origin") != "http://" + self.headers["Host"]
                or self.headers.get("X-Session") != SESSION):
            return self.send_error(403)
        last_seen = time.monotonic()
        self.start("application/x-ndjson")
        try:
            raw = self.rfile.read(int(self.headers["Content-Length"]))
            if self.path in ("/audio", "/pdf", "/docx"):
                if self.path=="/audio" and components.busy():raise ValueError("音声機能をセットアップ中です。")
                engine = self.headers.get("X-Voice-Engine", media.haas_gguf.DEFAULT)
                keywords = ""
                if self.path == "/audio" and engine in media.haas_gguf.MODELS:
                    try:
                        keywords = base64.b64decode(self.headers.get("X-Voice-Keywords", ""), validate=True).decode()
                        if "\0" in keywords or len(keywords.encode()) > 32768:
                            raise ValueError()
                    except ValueError:
                        raise ValueError("音声認識の専門用語辞書を確認してください。") from None
                self.emit(media.extract(self.path[1:], raw, engine,
                                        self.headers.get("X-Transcript-Mode", "verbatim"),
                                        keywords, self.headers.get("X-Voice-Turn") == "1"))
                return
            args = json.loads(raw)
            if self.path == "/sing":
                make_art(args, self.emit, song=True)
            elif self.path == "/songs":
                import singing
                self.emit(singing.library(DATA,args))
            elif self.path == "/art":
                make_art(args, self.emit)
            elif self.path == "/chat":
                generate(args, self.emit)
            elif self.path == "/tts":
                if components.busy():raise ValueError("音声機能をセットアップ中です。")
                local_tts.read(args, self.emit)
            else:
                self.emit(dispatch(self.path, args))
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            return
        except (OSError, http.client.HTTPException):
            self.emit({"error": "Strata に接続できません。Strata を起動し、「配信」の状態と接続先を確認してください。"})
        except sqlite3.Error as exc:
            if self.path in ("/delete", "/delete-selected") and getattr(exc, "sqlite_errorcode", None) in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED):
                self.emit({"error": "保存先が使用中です。少し待ってから、もう一度削除してください。"})
            else:
                self.emit({"error": "PCに保存できません。空き容量と保存先を確認してください。"})
        except (json.JSONDecodeError, KeyError, TypeError):
            self.emit({"error": "応答形式を確認できません。StrataのLAN用ポートを確認してください。"})
        except ValueError as e:
            self.emit({"error": str(e)})


class Server(ThreadingHTTPServer):
    # Edge can reconnect for all scripts and styles at once during a reload.
    request_queue_size = 32
    allow_reuse_address = False

    def server_bind(self):
        self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def launch():
    global window
    init()
    url = f"http://127.0.0.1:{PORT}/"
    mutex = ct.windll.kernel32.CreateMutexW
    mutex.restype = ct.c_void_p
    handle = mutex(None, False, "Local\\StrataChat49373")
    existing = ct.windll.kernel32.GetLastError() == 183
    if not handle:
        raise OSError("アプリを起動できません。")
    if existing and desktop.wake():
        return
    if not existing:
        window = desktop.Desktop(DATA, ROOT / "StrataChat.ico")
        server = Server(("127.0.0.1", PORT), Handler)
    edge = Path(os.environ["ProgramFiles(x86)"]) / "Microsoft/Edge/Application/msedge.exe"
    if not edge.exists():
        edge=next((Path(os.environ[k])/"Microsoft/Edge/Application/msedge.exe" for k in ("ProgramFiles","LOCALAPPDATA") if (Path(os.environ[k])/"Microsoft/Edge/Application/msedge.exe").exists()),edge)
    def open_window():
        if edge.exists():
            subprocess.Popen([str(edge), "--app=" + url, "--no-first-run", "--disable-background-mode",
                              "--user-data-dir=" + str(DATA / "Edge")])
        else:
            webbrowser.open(url)
    if existing:
        open_window()
        return
    if not existing:
        window.start(open_window)
        server.timeout = 0.5
        try:
            with server, read_session(DATA):
                while not window.quitting.is_set() and (window.hidden or window.hwnd or components.busy() or active or media.speech_lock.locked() or local_tts.speaking() or time.monotonic() - last_seen < 180):
                    server.handle_request()
        finally:
            eco.service.close()
            window.remove()
            for job in list(active):
                stop(job)
            local_tts.close()


if __name__ == "__main__":
    try:
        launch()
    except Exception as exc:
        ct.windll.user32.MessageBoxW(None, str(exc), "Strata Chat", 16)

