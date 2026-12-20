"""Single-user Windows client for Strata and LM Studio."""
import base64
import hashlib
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
import network, components
import switch_client
import desktop
import media
import web_lookup
import agent_loop
import local_tts
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = Path(__file__).resolve().parent
DATA = Path(os.environ["LOCALAPPDATA"]) / "StrataChatRemote"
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


def init():
    voice_bank.configure(DATA)
    DATA.mkdir(parents=True, exist_ok=True)
    with db() as c:
        c.execute("CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY, updated INTEGER, data TEXT)")
        c.execute("CREATE TABLE IF NOT EXISTS pictures(digest TEXT PRIMARY KEY, url TEXT NOT NULL)")
        c.execute("CREATE TABLE IF NOT EXISTS config(id INTEGER PRIMARY KEY, port INTEGER, secret TEXT, host TEXT, pair TEXT)")
        c.execute("INSERT OR IGNORE INTO config VALUES(1,47831,'','127.0.0.1','')")
        c.execute("CREATE TABLE IF NOT EXISTS lm_endpoints(name TEXT PRIMARY KEY, host TEXT, port INTEGER, secret TEXT)")
        c.execute("CREATE TABLE IF NOT EXISTS connection_choice(id INTEGER PRIMARY KEY, name TEXT)")
        c.execute("INSERT OR IGNORE INTO connection_choice VALUES(1,'strata')")


def config():
    with db() as c:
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
    with db() as c:
        return c.execute("SELECT name FROM connection_choice WHERE id=1").fetchone()[0]


def endpoint(name):
    if name == "strata":
        port, secret, host, _ = config()
        return host, port, secret
    if name not in ("lm-local", "lm-lan"):
        raise ValueError("接続先を選んでください。")
    with db() as c:
        row = c.execute("SELECT host,port,secret FROM lm_endpoints WHERE name=?", (name,)).fetchone()
    return row or ("127.0.0.1" if name == "lm-local" else "", 1234, "")


def profiles():
    result = {}
    for name in ("strata", "lm-local", "lm-lan"):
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


def lm_verify(name, args, strict=False):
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
    try:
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
        raise ValueError(lm_hint(name)) from exc
    except (TypeError, AttributeError, KeyError, json.JSONDecodeError) as exc:
        raise ValueError("LM Studioのモデル一覧を取得できません。API v1対応のサーバーを確認してください。") from exc
    finally:
        client.close()
    if not models:
        raise ValueError("LM Studioに会話用のモデルがありません。")
    preferred = args.get("model")
    if strict and preferred and preferred not in models:
        raise ValueError("選択したモデルがLM Studioにありません。一覧を更新してください。")
    choice = next((m for m in (preferred, *live, "qwen3.5-2b", "qwen3.5-4b") if m in models), models[0])
    data = dict(host=host, port=port, model=choice, models=models, live=live, contexts=contexts, reasoning=reasoning, instances=running, maximum=maximum)
    return data, key


def verify(args):
    name = args.get("endpoint", active_endpoint())
    if name == "strata":
        data = verify_strata(args)
    else:
        data, key = lm_verify(name, args)
    if args.get("save"):
        with db() as c:
            if name != "strata":
                c.execute("INSERT OR REPLACE INTO lm_endpoints(name,host,port,secret) VALUES(?,?,?,?)",
                          (name, data["host"], data["port"], protect(key) if key else ""))
            previous = c.execute("SELECT name FROM connection_choice WHERE id=1").fetchone()[0]
            c.execute("UPDATE connection_choice SET name=? WHERE id=1", (name,))
            if previous == "lm-local" and name != previous:
                data["leftLocal"] = True
        agent_loop.invalidate()
        data["profiles"] = profiles()
    return dict(data, endpoint=name)


def verify_strata(args):
    global session_pair
    old, secret, old_host, pair = config()
    host, port = network.endpoint(args.get("host",old_host),args.get("port",old))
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
        if args.get("save"):
            with db() as c:
                if (host,port)!=(old_host,old):session_pair=None
                c.execute("UPDATE config SET port=?,secret=?,pair=CASE WHEN host=? AND port=? THEN pair ELSE '' END,host=? WHERE id=1", (port, protect(key),host,port,host))
        preferred = args.get("model")
        return {"host":host,"paired":bool(pair and (host,port)==(old_host,old)),"port": port, "model": preferred if preferred in models else (models[0] if models else ""), "models": models, "contexts": contexts}
    except (OSError, http.client.HTTPException) as exc:
        if host == "127.0.0.1":
            raise ValueError("このPCで Strata を起動し、「配信」の API ベース URL とモデルの準備状態を確認してください。") from exc
        raise ValueError("モデル側のPCで Strata を起動し、「配信」のローカルネットワーク共有と他のデバイス用のアドレスを確認してください。") from exc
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
    # Only an explicit refusal on the unused API means we can skip it.
    # Never turn timeouts, bad credentials or failed unloads into success.
    try:
        return probe()
    except ValueError as exc:
        if isinstance(exc.__cause__, ConnectionRefusedError):
            return None
        raise


def peer_strata():
    try:
        return strata_control()
    except ValueError:
        # The helper can still be running after Strata has exited.
        if peer_models(lambda: verify_strata({"allowEmpty": True})) is None:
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
            args.get("to") not in ("strata","lm-lan") or active_endpoint()!=args["to"] or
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
        with LOCK:
            if active or media.speech_lock.locked():
                raise ValueError("処理が終わってから切り替えてください。")
        name, action = args["endpoint"], args["action"]
        if action=="leave-local":
            return release_previous_local(args)
        source = args.get("from", name)
        switching = source != name and action == "prepare"
        lm = name != "strata"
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
        if switching and not lm:
            verify_strata(dict(host=host,port=port,key=args.get("key","")))
        # A normal send to an already resident LM does not acquire or release
        # a model. Strata updates report busy even with no resident model.
        result = None
        if (lm and exclusive and action=="prepare" and not switching
                and not args.get("loadNow") and args.get("approved") is None and target):
            result = lm_verify(name, lm_args, strict=True)
            current = result[0]
            if current["live"]==[target] and list(current["instances"].values())==[target]:
                return {"done":True, "reuseInstance":next(iter(current["instances"]))}
        strata = None
        releases = []
        if not lm or (exclusive and same and pair):
            strata = peer_strata() if lm else strata_control()
        if strata is not None:
            for entry in list(managed):
                if entry[:2]==("strata",host) and entry[3] not in strata.get("instances",{}).values():
                    managed.discard(entry)
            if strata["busy"] or len(strata["live"])>1:
                raise ValueError("Strata は処理中または複数起動中です。先に完了を確認してください。")
            if switching and not lm and not strata["live"] and target not in strata["models"]:
                target = strata["models"][0] if len(strata["models"])==1 else None
                if not target:
                    raise ValueError("読み込み先を特定できません。自動解放をオフにして、Strata のモデルを選んでください。")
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
                releases.append(["strata",mid,iid])
        elif exclusive and same and secret and not pair:
            peer = peer_models(lambda: verify_strata({"allowEmpty":True}))
            if peer and peer["models"]:
                raise ValueError("Strata のモデルを解放するには補助アプリの登録が必要です。")
        with db() as c:
            known = c.execute("SELECT 1 FROM lm_endpoints WHERE name=? AND host=?",(lm_name,host)).fetchone()
        if lm and result is None:
            result = lm_verify(lm_name, lm_args, strict=True)
        elif not lm and exclusive and known:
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
                any((n,host,strata_port if n=="strata" else port,iid) not in managed for n,mid,iid in releases)):
            return {"confirm":releases}
        for n,mid,iid in releases:
            if n=="strata":
                if not strata_control("unload:"+iid).get("accepted"):
                    raise ValueError("Strata の解放を確認できません。")
                def idle():
                    state=strata_control()
                    return not state["live"] and not state["busy"]
                wait_model(idle)
                managed.discard((n,host,strata_port,iid))
            else:
                unload_lm(n,lm_args,host,port,key,iid,mid)
        if not lm and result is not None and lm_verify(lm_name,{})[0]["instances"]:
            raise ValueError("LM Studio に使用中のモデルがあります。")
        if lm and (action=="load" or (action=="prepare" and (switching or args.get("loadNow") is True or args.get("options")) and target not in info["live"])):
            current = lm_verify(name,lm_args,strict=True)[0]
            if target in current["live"] or (exclusive and current["live"]):
                raise ValueError("モデルの状態が変わりました。再確認してください。")
            iid = lm_post(host,port,key,"load",dict(model=target,echo_load_config=True,**options))
            wait_model(lambda: lm_verify(name,lm_args)[0]["instances"].get(iid)==target)
            managed.add((name,host,port,iid))
        if switching and not lm and not strata["live"]:
            if not strata_control("load:"+target).get("accepted"):
                raise ValueError("Strata の読み込みを開始できません。")
            def ready():
                state = strata_control()
                if not state["busy"] and target not in state["live"]:
                    raise ValueError("Strata で読み込みに失敗しました。")
                return not state["busy"] and target in state["live"]
            wait_model(ready,330)
            instance = strata_control().get("instances",{}).get(target)
            if instance:
                managed.add((name,host,strata_port,instance))
        if not lm and action=="load":
            return strata_control("load:"+token)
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


def with_images(messages):
    with db() as c:
        for msg in messages:
            images = msg.pop("images", [])
            if images:
                msg["content"] = [{"type": "text", "text": msg["content"]}] + [
                    {"type": "image_url", "image_url": {"url": picture(c, item["digest"])}}
                    for item in images]


def generate(args, emit):
    job = args["job"]
    cancel = agent_loop.Control()
    with LOCK:
        if active or model_lock.locked():
            raise ValueError("別の回答を生成中です。完了後にもう一度お試しください。")
        active[job] = cancel
    client = research = usage = None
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
        lm = name != "strata"
        # Inventory is read-only. A slow LAN probe must not keep an interrupted
        # investigation in the single active slot while the user asks again.
        def inventory():
            request={"model":args.get("model")}
            return lm_verify(name,request,strict=True) if lm else (verify_strata(request),None)
        selected, key = cancel.run(inventory) if loop else inventory()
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
            port, secret, host, _ = config()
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

        def decide(messages, tools, deadline, *, review=False):
            request = dict(model=inference_id, stream=False, messages=messages, temperature=.1, max_tokens=192)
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
        client, headers = open_model()
        visual = bool(url_images) or any(m.get("images") for m in body["messages"])
        with_images(body["messages"])
        if url_images:
            last = body["messages"][-1]
            if isinstance(last["content"], str):
                last["content"] = [{"type": "text", "text": last["content"]}]
            last["content"][1:1] = [{"type": "image_url", "image_url": {"url": url}} for url in url_images]
        body.update(model=inference_id, stream=True, stream_options={"include_usage": True})
        cancel.check(None,True)
        client.request("POST", "/v1/chat/completions", json.dumps(body, ensure_ascii=False).encode(), headers)
        response = client.getresponse()
        if lm and response.status != 200:
            if visual and response.status in (400, 415, 422):
                raise ValueError("LM Studioで画像の処理に失敗しました。画像対応モデルと画像入力設定を確認してください。")
            raise ValueError(lm_error(response.status))
        if visual and response.status in (400, 413, 415, 422, 500, 502, 503):
            raise ValueError(f"画像を含む会話を処理できません。StrataのVision設定、画像サイズ、会話の長さを確認してください。(HTTP {response.status})")
        if response.status != 200:
            raise ValueError(error_status(response.status))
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
            if citations and piece:
                piece=citations.push(piece)
            emit({"text": piece, "thinking": delta.get("reasoning_content") or delta.get("reasoning"),
                  "usage": obj.get("usage"), "reason": choice.get("finish_reason")})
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
        if name != "strata":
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


def resources():
    # Windows MEMORYSTATUSEX, in bytes. No GPU runtime is loaded by the chat process.
    info = (ct.c_ulonglong * 8)()
    info[0] = ct.sizeof(info)
    data = {}
    if ct.windll.kernel32.GlobalMemoryStatusEx(ct.byref(info)):
        data.update(ram=info[1] >> 20, available=info[2] >> 20)
    try:
        result = subprocess.run(["nvidia-smi.exe", "--query-gpu=memory.total,memory.free",
                                 "--format=csv,noheader,nounits"], capture_output=True,
                                creationflags=subprocess.CREATE_NO_WINDOW, timeout=3, check=True)
        total, free = map(int, result.stdout.splitlines()[0].split(b","))
        data.update(vram=total, free=free)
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
            for m in old["messages"]:
                if m["role"] not in ("user", "assistant") or not isinstance(m["content"], str):
                    raise ValueError("会話の形式を確認してください。")
                msg = dict(role=m["role"], content=m["content"])
                if m["role"] == "user" and m.get("topicStart") is True:
                    msg["topicStart"] = True
                for key in ("model", "thinking", "stats", "note", "voicePersona"):
                    if isinstance(m.get(key), str):
                        msg[key] = m[key]
                if isinstance(m.get("web"), dict):
                    web = m["web"]
                    msg["web"] = dict(provider=str(web.get("provider", "")), time=str(web.get("time", "")),
                                      note=str(web.get("note", "")), combined=bool(web.get("combined")),
                                      sources=[{k: str(s.get(k, "")) for k in ("title","url","scope")}
                                               for s in web.get("sources", [])])
                for item in m.get("images", []):
                    digest = item["digest"]
                    url = data["pictures"][digest]
                    if not url.startswith(("data:image/jpeg;base64,", "data:image/png;base64,")) or hashlib.sha256(url.encode()).hexdigest() != digest:
                        raise ValueError("添付画像が破損しています。")
                    c.execute("INSERT OR IGNORE INTO pictures VALUES(?,?)", (digest, url))
                    msg.setdefault("images", []).append(dict(id=str(uuid.uuid4()), digest=digest, name=str(item.get("name","画像"))))
                chat["messages"].append(msg)
            c.execute("INSERT INTO chats VALUES(?,?,?)", (chat["id"], time.time_ns(), json.dumps(chat,ensure_ascii=False)))
            restored.append(chat)
    return {"chats": restored[::-1]}


def dispatch(route, args):
    global session_pair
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
            return dict(asrInstalled=[k for k in components.ASR if components.ready(k)],miuReady=bool(voice_bank.miu_reference()),avatarSizes=[window.prefs.get(k) for k in ("petSize","fullPetSize")] if window else [],autoLaunch=desktop.login_state() if window else None, tts=local_tts.available(), voiceEngines=True, autoOutput=True, paired=bool(pair), desktop=WINDOW_TITLE if window else None, endpoint=name, profiles=profiles(), host=host, port=port, saved=name!="strata" or bool(secret), agentLoop=True, web=True, webCombined=True, inlineUrls=True, chats=[json.loads(row[0]) for row in c.execute("SELECT data FROM chats ORDER BY updated DESC")])
    if route == "/save":
        chat = args["chat"]
        refs = {}
        with db() as c:
            for m in chat["messages"]:
                for item in m.get("images", []):
                    url = item.pop("url", None)
                    if url:
                        if not url.startswith(("data:image/jpeg;base64,", "data:image/png;base64,")):
                            raise ValueError("画像の形式に対応していません。")
                        digest = hashlib.sha256(url.encode()).hexdigest()
                        refs[item["id"]] = item["digest"] = digest
                        c.execute("INSERT OR IGNORE INTO pictures VALUES(?,?)", (digest, url))
            c.execute("INSERT OR REPLACE INTO chats VALUES(?,?,?)", (chat["id"], time.time_ns(), json.dumps(chat, ensure_ascii=False)))
        return {"refs": refs}
    elif route == "/image":
        with db() as c:
            return {"url": picture(c, args["digest"])}
    elif route in ("/delete", "/delete-selected"):
        ids = [args["id"]] if route == "/delete" else args["ids"]
        if not isinstance(ids, list) or not ids or not all(isinstance(i, str) and i for i in ids):
            raise ValueError("削除するチャットを選択してください。")
        with db() as c:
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
        files = {"/avatar-actions.png":("avatar-actions.png","image/png"), "/companion.js":("companion.js","application/javascript"), "/miu.mp3":("voices/miu.mp3","audio/mpeg"), "/avatar-full.png":("avatar-full.png","image/png"), "/avatar-gestures.png":("avatar-gestures.png","image/png"), "/reference.js":("reference.js","application/javascript"), "/studio.js":("studio.js","application/javascript"), "/studio.css":("studio.css","text/css"), "/avatar.png":("avatar.png","image/png"), "/setup.js": ("setup.js","application/javascript"), "/acting.js": ("acting.js", "application/javascript"), "/extras.js": ("extras.js", "application/javascript"), "/characters.js": ("characters.js", "application/javascript"), "/": ("index.html", "text/html"), "/app.js": ("app.js", "application/javascript"),
                 "/topic.js": ("topic.js", "application/javascript"),
                 "/media.js": ("media.js", "application/javascript"),
                 "/voice_talk.js": ("voice_talk.js", "application/javascript"),
                 "/voice_mic.js": ("voice_mic.js", "application/javascript"),
                 "/style.css": ("style.css", "text/css"), "/logo.svg": ("logo.svg", "image/svg+xml")}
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
            if self.path == "/chat":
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
        except sqlite3.Error:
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
            with server:
                while not window.quitting.is_set() and (window.hidden or window.hwnd or components.busy() or active or media.speech_lock.locked() or local_tts.speaking() or time.monotonic() - last_seen < 180):
                    server.handle_request()
        finally:
            window.remove()
            for job in list(active):
                stop(job)
            local_tts.close()


if __name__ == "__main__":
    try:
        launch()
    except Exception as exc:
        ct.windll.user32.MessageBoxW(None, str(exc), "Strata Chat", 16)

