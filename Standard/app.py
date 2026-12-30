"""Strata Chat. Only the local desktop accepts requests."""
import argparse
import base64
import contextlib
import copy
import http.client
import hashlib
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import re
import secrets
import socket
from pathlib import Path
import threading
import time
import webbrowser
from urllib.parse import urlsplit

from adapters.llm import Endpoint
from adapters import reading_engine
from core.config import HOME,ROOT, CHARACTERS, ASR, TTS, MODELS, VOICES, RECOMMENDED, RECOMMENDATIONS, TUNING, options, optional_ready
from core import generation
from core.recall import context_break
from core.dialogue import Job, Cancelled, reply, prepare_messages, conversation_options, profile_answer
from core.history import History
from core.speech import Speech
from core.standalone import LocalSetup
from optional.meguru import worker
from optional.creation.service import Creation

from core.layout import resource
from core import voice_actions,notebook

STATIC = {
    "/bootstrap.js": ("desktop/bootstrap.js","text/javascript; charset=utf-8"),
    "/skills.js": ("desktop/skills.js","text/javascript; charset=utf-8"),
    "/companion.js": ("desktop/companion.js","text/javascript; charset=utf-8"),
    "/voice_actions.js": ("desktop/voice_actions.js","text/javascript; charset=utf-8"),
    **{"/"+name+".js":(resource("optional/workspace/"+name+".js"),"text/javascript; charset=utf-8")
       for name in ("focus","voice_jobs","voice_flow","voice_facts","backchannel","eco_rules")},
    "/": ("desktop/index.html", "text/html; charset=utf-8"),
    "/app.js": ("desktop/app.js", "text/javascript; charset=utf-8"),
    "/setup.js": ("desktop/setup.js", "text/javascript; charset=utf-8"),
    "/creation.js": ("desktop/creation.js", "text/javascript; charset=utf-8"),
    "/creation.css": ("desktop/creation.css", "text/css; charset=utf-8"),
    "/preferences.js": ("desktop/preferences.js", "text/javascript; charset=utf-8"),
    "/remote.js": ("desktop/remote.js", "text/javascript; charset=utf-8"),
    "/speech.js": ("desktop/speech.js", "text/javascript; charset=utf-8"),
    "/turns.js": ("core/turns.js", "text/javascript; charset=utf-8"),
    "/duplex.js": ("core/duplex.js", "text/javascript; charset=utf-8"),
    "/voice_context.js": ("core/voice_context.js", "text/javascript; charset=utf-8"),
    "/clock.js": ("core/clock.js", "text/javascript; charset=utf-8"),
    "/mic.js": ("desktop/mic.js", "text/javascript; charset=utf-8"),
    "/style.css": ("desktop/style.css", "text/css; charset=utf-8"),
    "/avatar.png": ("assets/avatar.png", "image/png"),
    "/moon.ico": ("desktop/moon.ico","image/x-icon"),
    "/moon.png": ("desktop/moon.png","image/png"),
    "/logo.svg": ("desktop/logo.svg", "image/svg+xml"),
}


# Keep the source modules independently editable. A browser cannot start
# the microphone or a connection with half the program missing.
MAIN_SCRIPTS = (
    '/duplex.js', '/voice_context.js', '/voice_facts.js', '/clock.js', '/turns.js',
    '/speech.js', '/preferences.js', '/app.js', '/setup.js',
    '/remote.js', '/creation.js', '/voice_jobs.js', '/voice_flow.js',
    '/backchannel.js', '/eco_rules.js', '/focus.js', '/skills.js',
    '/voice_actions.js', '/companion.js',
)


def main_script():
    parts=[(ROOT/STATIC[path][0]).read_bytes() for path in MAIN_SCRIPTS]
    return b"\n;\n".join(parts+[b"globalThis.strataLoaded = true;"])


class Session:
    def __init__(self, directory):
        self.started_ns = time.monotonic_ns()
        self.secret = secrets.token_urlsafe(32)
        from core.workspace import Workspace
        self.workspace = Workspace(directory)
        from core.voice_library import Library
        self.library=Library(self.workspace.folder)
        from core.study import Study
        self.study=Study(self.workspace.folder)
        self.history = History(directory)
        self.speech = Speech()
        self.speech.policy(self.history.preferences().get("tuning",{}).get("detail",{}))
        self.setup = LocalSetup(directory)
        self.lock = threading.RLock()
        self.control_lock = threading.Lock()
        self.jobs = {}
        self.endpoint = self.connection = None
        self.pending = self.chosen = None
        self.models = []
        self.stop_event = threading.Event()
        self.creation = Creation(self, directory)
        threading.Thread(target=self.idle, daemon=True).start()

    def idle(self):
        while not self.stop_event.wait(5):
            self.speech.release()

    def stop(self, token=None):
        with self.lock:
            for job in list(self.jobs.values()):
                if not token or token == job.token:
                    job.cancel()
                    self.speech.interrupt(job)
                    if job.short_reply:
                        worker.dispatch(dict(op="stop", owner="standard", job=job.token))

    def stop_web(self):
        """Stop public lookups only, including the foreground chat stream."""
        with self.lock:
            for job in self.jobs.values():
                if job.web_search:
                    job.cancel()

    def busy(self):
        # A cancelled stream may still be closing its socket. It can no longer save a turn.
        return any(not job.cancelled.is_set() for job in self.jobs.values())

    @contextlib.contextmanager
    def work(self, token):
        if not isinstance(token, str) or not re.fullmatch("[a-f0-9-]{8,64}", token):
            raise ValueError("操作を識別できません。")
        with self.lock:
            if token in self.jobs:
                raise ValueError("同じ操作が実行中です。")
            job = self.jobs[token] = Job(token)
        try:
            yield job
        finally:
            with self.lock:
                self.jobs.pop(token, None)

    def disconnect(self, connection=None):
        with self.lock:
            if connection and connection != self.connection:
                raise ValueError("接続先が変わりました。画面を更新してください。")
            self.stop()
            if getattr(self.endpoint,"native",False):
                self.workspace.disconnect()
                self.setup.release()
            self.endpoint = self.connection = None
            self.pending = self.chosen = None
            self.models = []

    @staticmethod
    def key_slot(target):
        return "api-key/" + target.protocol + "/" + hashlib.sha256(target.url.encode()).hexdigest()

    def reveal_key(self, obj):
        with self.control_lock, self.lock:
            _, target, _ = self.resolve(obj)
            entered = Endpoint(obj["url"], obj["protocol"], "", obj.get("lan"))
            if (target.url != entered.url or target.protocol != entered.protocol
                    or target.remote != entered.remote or getattr(target, "key_source", None) not in ("saved", "registered")):
                raise ValueError("この接続先の保存キーを確認できません。")
            auth = target.headers.get("Authorization", "")
            if not auth.startswith("Bearer "):
                raise ValueError("保存されたAPIキーがありません。")
            return {"value": auth[7:]}

    def forget_key(self, obj):
        target = Endpoint(obj["url"], obj["protocol"], "", obj.get("lan"))
        with self.control_lock, self.history.db() as db:
            db.execute("DELETE FROM settings WHERE name=?", (self.key_slot(target),))

    def connect(self, obj):
        # A lookup must never cancel a conversation or point it at the server being inspected.
        with self.lock:
            self.pending = None
        registered = obj.get("registered") is True
        key = (obj.get("key") or "").strip()
        if key and obj.get("reuse"):
            raise ValueError("新しいAPIキーで一覧を取得し直してください。")
        if obj.get("protocol")=="builtin":
            with self.setup.lock:
                if not self.setup.alive() or not self.setup.endpoint:
                    raise ValueError("内蔵モデルを起動してください。")
                target=self.setup.endpoint
        elif obj.get("reuse"):
            with self.lock:
                if (obj["reuse"] != self.connection or not self.endpoint
                        or obj["protocol"] != self.endpoint.protocol or obj["url"] != self.endpoint.url):
                    raise ValueError("接続先が変わりました。接続情報を確認してください。")
                # Credentials stay on the server. The preview owns its inventory and nonce.
                target = copy.copy(self.endpoint)
                target.snapshot = target.preview = target.catalog = None
                target.bound_model = None
        elif registered:
            from optional.strata_switch.registered import existing
            target = existing(obj["protocol"], obj.get("lan"))
            target.registered = True
        else:
            target = Endpoint(obj["url"], obj["protocol"], "", obj.get("lan"))
            if target.remote and target.protocol == "strata":
                from optional.strata_switch.registered import pair_name, protect
                target.pair_key = protect(self.history.get(pair_name(target)), True)
        if target.remote != (obj.get("lan") is True):
            raise ValueError("選択したPCと実際の接続先が一致しません。")
        save_key = False
        matching_auth = None
        if not getattr(target, "native", False) and not obj.get("reuse"):
            from optional.strata_switch.registered import protect
            if registered and key and obj.get("url", "").strip():
                entered = Endpoint(obj["url"], target.protocol, "", target.remote)
                if entered.url != target.url:
                    raise ValueError("入力先と登録先が異なるためAPIキーを送信しませんでした。接続先を確認してください。")
            slot = self.key_slot(target)
            stored = self.history.get(slot)
            if target.remote and target.protocol == "strata" and not registered and obj.get("useMatchingProfile") is True:
                from optional.strata_switch.registered import remote_address, existing
                if target.url == remote_address():
                    try:
                        profile = existing("strata", True)
                    except (ValueError, OSError):
                        profile = None
                    if profile and profile.url == target.url:
                        if not target.pair_key:
                            target.pair_key = profile.pair_key
                        if not key:
                            matching_auth = profile.headers.get("Authorization")
                            if not stored and matching_auth:
                                target.headers["Authorization"] = matching_auth
            target.key_source = "registered" if target.headers.get("Authorization") else "none"
            if key:
                target.key_source = "session"
                save_key = obj.get("saveKey") is True
            elif stored:
                key = protect(stored, True)
                target.key_source = "saved"
            if key:
                if not key.isascii() or not key.isprintable():
                    raise ValueError("APIキーを確認してください。")
                target.headers["Authorization"] = "Bearer " + key
        nonce = secrets.token_hex(16)
        try:
            ids = target.models()
        except ValueError as error:
            # Only a rejected saved key may fall back to the exact matching profile.
            if (getattr(error, "status", None) != 401 or not matching_auth
                    or target.key_source != "saved" or matching_auth == target.headers.get("Authorization")):
                raise
            target.headers["Authorization"] = matching_auth
            ids = target.models()
            target.key_source = "registered"
        if save_key:
            with self.history.db() as db:
                db.execute("INSERT OR REPLACE INTO settings VALUES(?,?)", (slot, protect(key)))
            target.key_source = "saved"
        with self.lock:
            if obj.get("preview") is True:
                self.pending = (nonce, target, ids)
            else:
                # Existing non-browser clients explicitly select the connection here.
                if self.busy():
                    raise ValueError("処理が終わってから接続先を変更してください。")
                self.connection, self.endpoint, self.models = nonce, target, ids
                self.chosen = None
            return self.describe(target, nonce, ids)

    @staticmethod
    def describe(target, nonce, ids):
        pair = getattr(target, "pair_key", "")
        pair_id = hashlib.sha256(("StrataPair-ID:" + pair).encode()).hexdigest()[:12].upper() if pair else ""
        return dict(connection=nonce, pairId=pair_id, keySource=getattr(target,"key_source","none"), models=ids, running=[m for m in ids if m in target.running],
                    control=target.control, paired=bool(target.pair_key), remote=target.remote,
                    protocol="builtin" if getattr(target,"native",False) else target.protocol,
                    url=target.url, registered=target.registered,
                    address=hashlib.sha256(target.url.encode()).hexdigest(),
                    installed=target.installed, instances=target.instances)

    def current(self):
        with self.lock:
            if self.endpoint and self.chosen:
                return dict(connection=self.connection, model=self.chosen, sampling=generation.profiles(self.chosen),
                            vision=getattr(self.endpoint,"vision",None),backend=getattr(self.endpoint,"backend",None),
                            layers=getattr(self.endpoint,"layers",0),fallback=getattr(self.endpoint,"fallback",""),
                            protocol="builtin" if getattr(self.endpoint,"native",False) else self.endpoint.protocol,
                            url=self.endpoint.url, lan=self.endpoint.remote, registered=self.endpoint.registered)

    def route_choices(self):
        return json.loads(self.history.get("routeChoices") or '{"slots":{}}')

    def remember_choice(self,connection,model):
        # Store verified endpoints only. A draft never becomes an activation or a load.
        with self.lock:
            nonce,target,ids=self.resolve({"connection":connection})
            if getattr(target,"native",False) or self.history.preferences().get("tuning",TUNING)["startupRoute"]=="off":
                return self.route_choices()
            available = target.snapshot[1]["available"] if target.protocol == "strata" and target.snapshot else ()
            if model and model not in ids and model not in target.installed and model not in available:
                raise ValueError("一覧にないモデルです。")
            book=self.route_choices()
            place="remote" if target.remote else "local"
            slot=place+":"+target.protocol
            fingerprint=hashlib.sha256(target.url.encode()).hexdigest()
            old=book["slots"].get(slot,{})
            if not model and old.get("address")==fingerprint:
                model=old.get("model","")
            record=dict(protocol=target.protocol,lan=target.remote,registered=target.registered,
                        address=fingerprint,model=model,modelKey=target.instances.get(model) or
                        (old.get("modelKey") if model==old.get("model") and old.get("address")==fingerprint else None) or model)
            if not target.registered:record["url"]=target.url
            book["slots"][slot]=record
            book[place]=book["last"]=slot
            with self.history.db() as db:
                db.execute("INSERT OR REPLACE INTO settings VALUES('routeChoices',?)",(json.dumps(book),))
            return book

    def remember_route(self):
        with self.lock:
            if self.history.preferences().get("tuning",TUNING)["startupRoute"]=="off":
                with self.history.db() as db:db.execute("DELETE FROM settings WHERE name IN ('lastRoute','routeChoices')")
                return None
            sel=self.current()
            if not sel:return json.loads(self.history.get("lastRoute") or "null")
            hint={k:sel[k] for k in ("model","lan","protocol","registered")}
            if sel["protocol"]!="builtin" and not sel["registered"]:hint["url"]=sel["url"]
            hint["modelKey"]=self.endpoint.instances.get(sel["model"]) or sel["model"]
            hint["address"]=hashlib.sha256(self.endpoint.url.encode()).hexdigest()
            hint["scope"]=hashlib.sha256(self.endpoint.scope(sel["model"]).encode()).hexdigest()
            with self.history.db() as db:
                db.execute("INSERT OR REPLACE INTO settings VALUES('lastRoute',?)",(json.dumps(hint),))
            return hint

    def resume_route(self):
        hint=json.loads(self.history.get("lastRoute") or "null")
        if not hint or self.history.preferences().get("tuning",TUNING)["startupRoute"]=="off":
            raise ValueError("保存した接続先がありません。")
        native=hint["protocol"]=="builtin"
        with self.control_lock:
            if self.current() or self.busy():raise ValueError("接続中または処理中です。")
            if native and not self.setup.alive():
                return dict(preparing=self.setup.resume(hint["model"]))
            target=self.connect(dict(protocol=hint["protocol"],lan=hint["lan"],url=hint.get("url",""),
                registered=hint.get("registered",not native and "url" not in hint),preview=True))
            nonce=target["connection"]
            try:
                with self.lock:
                    endpoint=self.resolve({"connection":nonce})[1]
                    scope=hashlib.sha256(endpoint.scope(hint["model"]).encode()).hexdigest()
                if hint["model"] not in target["models"] or hint.get("scope",scope)!=scope:
                    raise ValueError("前回のモデルを確認できません。接続先と読み込み状態を確認してください。")
            except Exception:
                self.discard(nonce)
                raise
        try:return self.activate(dict(connection=nonce,model=hint["model"]))
        finally:self.discard(nonce)

    def discard(self, nonce):
        with self.lock:
            if self.pending and nonce == self.pending[0]:
                self.pending = None

    def resolve(self, obj):
        if self.pending and obj.get("connection") == self.pending[0]:
            return self.pending
        if self.endpoint and obj.get("connection") == self.connection:
            return self.connection, self.endpoint, self.models
        raise ValueError("接続先が変わりました。モデル一覧をもう一度取得してください。")

    def activate(self, obj):
        with self.control_lock:
            with self.lock:
                nonce, target, models = self.resolve(obj)
                model = obj.get("model")
                if model not in models or (nonce == self.connection and self.chosen and model != self.chosen):
                    raise ValueError("一覧にある会話モデルを選択してください。")
                expected = target.instances.get(model)
            ids = target.models()
            if (model not in ids or target.instances.get(model) != expected or
                    target.bound_model and target.bound_model != (model,expected)):
                raise ValueError("読み込み状態が変わりました。モデル一覧を更新してください。")
            rows = self.history.rows(notebook.active(self.history,target.scope(model)))
            with self.lock:
                self.resolve(obj)
                if self.busy():
                    raise ValueError("処理が終わってから接続先を変更してください。")
                if getattr(self.endpoint,"native",False) and target is not self.endpoint:
                    self.workspace.disconnect()
                    self.setup.release()
                self.connection, self.endpoint, self.models = nonce, target, ids
                self.chosen = model
                if target.protocol == "lmstudio":
                    target.bound_model = (model, expected)
                self.discard(nonce)
                return dict(rows=rows, selection=self.current())

    def manage(self, obj):
        from optional.strata_switch.control import manage
        with self.control_lock:
            with self.lock:
                nonce, target, ids = self.resolve(obj)
                op = obj.get("operation")
                selected_instance = obj.get("instance") if target.protocol == "lmstudio" else obj.get("model")
                unloading_active = (op == "unload" and self.endpoint and self.chosen and
                    self.chosen == selected_instance and self.endpoint.scope(self.chosen) == target.scope(self.chosen))
            # Keep the stop button independent of LAN round trips. Only confirmed
            # changes require excluding a concurrent conversation on this server.
            with self.lock if op != "list" else contextlib.nullcontext():
                if op != "list":
                    self.resolve(obj)
                    if self.busy():
                        raise ValueError("処理が終わってからモデルを操作してください。")
                # Read the serving API alone while waiting for a desktop load.
                if op == "serving" and target.protocol == "strata" and target.remote:
                    result = {}
                else:
                    result = manage(target, self.history, obj)
                if op not in ("load","unload","list","serving"):
                    return {**self.describe(target,nonce,ids), **result}
                ids = list(target.instances) if target.protocol == "lmstudio" else target.models()
            with self.lock:
                self.resolve(obj)
                if nonce == self.connection:
                    self.models = ids
                else:
                    self.pending = (nonce, target, ids)
                if unloading_active:
                    self.chosen = None
                    self.models = []
                    self.endpoint = self.connection = None
                    self.pending = (nonce, target, ids)
                    target.bound_model = None
                    result["disconnected"] = True
                return {**self.describe(target,nonce,ids), **result}

    def transcribe(self, raw, connection=None):
        detail=self.history.preferences().get('tuning',{}).get('detail',{})
        if detail.get('voiceEngine','haas15_q4')!='haas15_q4':
            from core.extended_voice import recognize
            return recognize(self,raw,detail,connection)
        from core.extended_voice import asr_options,apply_terms
        mode,hints,terms=asr_options(detail)
        prior=(lambda:self.spoken_context(connection)) if connection else ""
        text=self.speech.recognize(raw,prior,mode=mode,keywords=hints)
        return apply_terms(text,terms)

    def spoken_context(self,connection):
        prior=""
        with self.lock:
            if connection and connection==self.connection and self.endpoint and self.chosen:
                prefs=self.history.preferences().get("tuning",TUNING)
                if prefs["asrContext"] and prefs["contextMode"]!="off":
                    turns=min(3,prefs["turns"])
                    rows=self.history.rows(notebook.active(self.history,self.endpoint.scope(self.chosen)))[-2*turns:]
                    for m in rows:
                        if m["role"]=="user":
                            if re.search(r"話を変え|別の話|ところで|忘れて|取り消|非公開|例文|翻訳|[「『]",m["content"]):
                                prior=""
                            else:
                                prior=(prior+"\n"+m["content"])[-400:]
        return prior

    def selected(self, obj):
        with self.lock:
            if (not self.endpoint or obj.get("connection") != self.connection
                    or obj.get("model") not in self.models or (self.chosen and obj["model"] != self.chosen)):
                raise ValueError("接続設定でモデルを選び直してください。")
            return self.endpoint, obj["model"]

    def close(self):
        self.stop_event.set()
        self.workspace.close()
        self.creation.close()
        self.disconnect()
        self.speech.release(True)
        self.setup.close()
        worker.close()


class Handler(BaseHTTPRequestHandler):
    server_version = "Standard"
    protocol_version = "HTTP/1.1"
    timeout = 15
    def log_message(self, *args):
        pass

    @property
    def session(self):
        return self.server.session

    def headers_for(self, code, kind, length=None):
        self.send_response(code)
        self.send_header("Content-Type", kind)
        if length is not None:
            self.send_header("Content-Length", str(length))
        # Rejected requests may still have an unread body. Never reuse that connection.
        if length is None or code >= 400:
            self.send_header("Connection","close")
            self.close_connection=True
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; "
                         "frame-src http://127.0.0.1:*; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()

    def send(self, data, kind="application/json; charset=utf-8", code=200):
        if not isinstance(data, bytes):
            data = json.dumps(data, ensure_ascii=False).encode()
        self.headers_for(code, kind, len(data))
        self.wfile.write(data)

    def permitted(self):
        return self.headers.get("Host") == self.server.address

    def do_GET(self):
        path = urlsplit(self.path).path
        if not self.permitted():
            return self.send({}, code=404)
        if path == "/standard.js":
            try:
                source=main_script()
            except OSError:
                return self.send({"error":"アプリのファイルを確認してください。"},code=503)
            return self.send(source,"text/javascript; charset=utf-8")
        if path not in STATIC:
            return self.send({}, code=404)
        file, kind = STATIC[path]
        data = (ROOT / file).read_bytes()
        if path == "/":
            data = data.replace(b"__CAPABILITY__", self.session.secret.encode())
        self.send(data, kind)

    def do_POST(self):
        if self.path=="/v1/chat/completions" and self.permitted() and not self.headers.get("Origin"):
            return self.relay()
        if (not self.permitted() or self.headers.get("Origin") != "http://" + self.server.address
                or self.headers.get("X-Strata") != self.session.secret):
            return self.send({}, code=403)
        self.streaming = False
        try:
            if self.headers.get("Transfer-Encoding") or len(self.headers.get_all("Content-Length", [])) != 1:
                return self.send({"error":"送信サイズを指定してください。"}, code=400)
            n = int(self.headers.get("Content-Length", "-1"))
            if not 0 <= n <= 32 * 1024**2:
                return self.send({"error":"送信サイズを確認してください。"}, code=413)
            raw = self.rfile.read(n)
            if self.path == "/api/asr":
                self.send(dict(text=self.session.transcribe(raw,self.headers.get("X-Strata-Conversation"))))
            else:
                body = json.loads(raw)
                if not isinstance(body, dict):
                    raise ValueError("入力形式を確認してください。")
                self.dispatch(self.path, body)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            # Never attempt to parse another request on a broken connection.
            self.close_connection = True
            return
        except Exception as exc:
            if isinstance(exc, Cancelled):
                message = "中止しました。"
            elif type(exc) is ValueError:
                message = str(exc)
            elif isinstance(exc, (OSError, http.client.HTTPException)):
                message = "接続または音声処理に失敗しました。接続先、ポート、音声ファイルを確認してください。"
            else:
                message = "応答形式または音声の処理を確認してください。"
            with contextlib.suppress(OSError):
                if self.streaming:
                    self.line(error=message)
                else:
                    self.send(dict(error=message), code=400)

    def relay(self):
        # A private, revocable ticket scoped to the selected backend and model.
        link=getattr(self.session.workspace,'link',None)
        if not link or not secrets.compare_digest(self.headers.get("Authorization",""),"Bearer "+link[0]):
            return self.send({},code=403)
        started=False
        try:
            n=int(self.headers.get('Content-Length','0'))
            if self.headers.get('Transfer-Encoding') or not 0<n<=32*1024**2:raise ValueError()
            obj=json.loads(self.rfile.read(n))
            if obj.get('model')!=link[2]:raise ValueError()
            s=self.session
            with s.work(secrets.token_hex(16)) as job:
                target,model=s.selected(dict(connection=link[1],model=link[2]))
                opts={**TUNING,**s.history.preferences().get('tuning',{})}
                for k,v in [('temperature','temperature'),('top_p','topP'),('top_k','topK'),('max_tokens','maxTokens')]:
                    if k in obj:opts[v]=obj[k]
                out=[]
                for chunk in target.complete(model,obj['messages'],job,opts):
                    if link!=s.workspace.link:raise ValueError()
                    if obj.get('stream'):
                        if not started:
                            self.headers_for(200,'text/event-stream');started=True
                        self.wfile.write(('data: '+json.dumps(dict(choices=[dict(delta=dict(content=chunk))]))+'\n\n').encode())
                    else:out.append(chunk)
                if started:self.wfile.write(b'data: [DONE]\n\n')
                else:self.send(dict(choices=[dict(message=dict(role='assistant',content=''.join(out)))]))
        except Exception:
            if not started:self.send(dict(error='接続先を確認してください。'),code=400)

    def line(self, **obj):
        self.wfile.write((json.dumps(obj, ensure_ascii=False) + "\n").encode())
        self.wfile.flush()

    def dispatch(self, path, obj):
        s = self.session
        db = s.history
        if path == "/api/study":
            return self.send(s.study.dispatch(obj))
        if path == "/api/register-voice":
            return self.send(s.library.add(obj))
        if path == "/api/close-tool":
            s.workspace.disconnect()
            return self.send(dict(ok=True))
        if path == "/api/desktop-tools":
            from core.desktop_tools import dispatch
            with s.lock:return self.send(dispatch(self.server,obj))
        if path == "/api/memos":
            with s.lock:return self.send(notebook.notes(db,obj))
        if path == "/api/books":
            with s.lock:
                if s.busy() and obj.get('action') not in notebook.RESEARCH_ACTIONS:
                    raise ValueError("応答が終わってから操作してください。")
                target,model=s.selected(obj)
                if obj.get('action')=='image':
                    row,_=s.creation.record(obj['key'])
                    if row['feature']!='image' or row.get('temporary'):raise ValueError('保存した画像を指定してください。')
                result=notebook.dispatch(db,target.scope(model),obj)
                match_sound=(obj.get('action')=='researchList' and obj.get('soundFor')
                             and db.preferences().get('tuning',{}).get('asrContext',True))
            # Never hold the session or a SQLite transaction while a reading
            # model starts. A stale UI request is discarded by the caller.
            if match_sound:
                result['sounds']=notebook.spoken_topics(result['items'],obj['soundFor'])
                return self.send(dict(id=result['id'],sounds=result['sounds']))
            return self.send(result)
        if path == "/api/workspace":
            s.workspace.parent=self.server.server_port
            return self.send(s.workspace.open(s,obj.get("shared") is True))
        if path == "/api/initiative":
            from core import initiative
            return self.send(initiative.dispatch(s,obj))
        if path == "/api/actions":
            # Capture the original conversation before a background search.
            # A late result cannot be kept in another conversation.
            if obj.get("op")=="web":
                target,model=s.selected(obj)
                owner=notebook.ref(notebook.active(db,target.scope(model)))
                result=voice_actions.dispatch(s,obj)
                if result.get("web"):result["web"]=dict(result["web"],book=owner)
                return self.send(result)
            return self.send(voice_actions.dispatch(s,obj))
        if path == "/api/creation":
            return self.send(s.creation.dispatch(obj))
        if path == "/api/shortcut" and getattr(self.server,"desktop",False) and obj.get("confirmed") is True:
            from core.windows_start import shortcut
            return self.send(shortcut())
        if path == "/api/init":
            from core.config import metadata
            pic = db.get("picture")
            return self.send(dict(version=metadata("manifest.json")["version"],settings=db.preferences(), selection=s.current(), connectionApi=2,
                remoteDefault=db.get("remoteDefault") or "",
                routeChoices=s.route_choices(),desktop=getattr(self.server,"desktop",False),previous=json.loads(db.get("lastRoute") or "null"),
                uptimeMs=(time.monotonic_ns()-s.started_ns)//1_000_000,
                picture=base64.b64encode(pic).decode() if pic else "",
                recommended=RECOMMENDED, recommendations=RECOMMENDATIONS, tuning=TUNING,
                voices=s.library.list(), characters=CHARACTERS,
                optional=optional_ready(), reading=reading_engine.installed(), asr=ASR.is_file(),
                tts=TTS.is_file(), engines=[MODELS[k]["label"] for k in ("asr", "tts")]))
        if path == "/api/prompt":
            from core import agenda
            sample=obj.get("sample","")
            if not isinstance(sample,str) or len(sample)>600:
                raise ValueError("発言の例は600文字までで入力してください。")
            prefs=conversation_options(options(obj["settings"]),sample)
            route="このPCの予定の確認" if prefs["agenda"] and agenda.resolve([],sample) else ""
            if profile_answer(prefs,sample,[]):
                route="プロフィール（"+prefs["assistantName"].strip()+"）"
            preview,notice=prepare_messages([],sample,[],prefs,remote=bool(s.endpoint and s.endpoint.remote))
            if notice and not route:
                route="会話メモ"
            prompt=next((m["content"] for m in preview if m["role"]=="system"),"")
            return self.send(dict(prompt=prompt,route=route))
        if path == "/api/configure":
            prefs = options(obj["settings"])
            pic = base64.b64decode(obj.get("picture", ""), validate=True)
            if pic and (len(pic)>2_000_000 or not pic.startswith(b"\x89PNG\r\n\x1a\n")):
                raise ValueError("画像を読み込めません。")
            db.save(prefs, pic)
            if not prefs['web']:
                s.stop_web()
            s.speech.policy(prefs.get("tuning",{}).get("detail",{}))
            previous=s.remember_route()
            if not prefs["meguru"]:
                worker.close()
            return self.send(dict(previous=previous))
        if path == "/api/route-choice":
            return self.send(s.remember_choice(obj.get("connection"),obj.get("model","")))
        if path == "/api/resume":
            return self.send(s.resume_route())
        if path == "/api/reveal-key":
            return self.send(s.reveal_key(obj))
        if path == "/api/forget-key":
            s.forget_key(obj)
            return self.send({})
        if path == "/api/strata-address":
            from optional.strata_switch.registered import remote_address
            address = remote_address()
            return self.send(dict(url=address))
        if path == "/api/connect":
            with s.control_lock:
                return self.send(s.connect(obj))
        if path == "/api/control":
            return self.send(s.manage(obj))
        if path == "/api/setup":
            op=obj.get("operation")
            if op=="restartDownload":return self.send(s.setup.restart_download(obj))
            if op=="delete":
                if s.study.task and s.study.task.is_alive():raise ValueError("追加学習の完了後に削除できます。")
                s.setup.remove_file(obj)
                return self.send({})
            if op=="list":
                return self.send(s.setup.choices(obj.get("shared") is True, obj.get("file","")))
            if op=="start":
                if s.busy():
                    raise ValueError("返答が終わってから準備を開始してください。")
                return self.send(s.setup.start(obj,remember=True))
            if op in ("status","cancel"):
                return self.send(s.setup.progress(obj))
            if op=="stop" and obj.get("confirmed") is True:
                with s.control_lock,s.lock:
                    if s.busy() or s.setup.state["phase"]=="working":
                        raise ValueError("処理が終わってから解放してください。")
                    if not s.setup.alive() or obj.get("model")!=s.setup.active.get("model"):
                        raise ValueError("内蔵モデルの状態を確認してください。")
                    was_selected=bool(getattr(s.endpoint,"native",False))
                    if was_selected:
                        s.disconnect(obj.get("connection"))
                    else:
                        s.setup.release()
                    return self.send(dict(disconnected=was_selected))
            raise ValueError("内蔵モデルの操作を確認してください。")
        if path == "/api/activate":
            result=s.activate(obj)
            result["previous"]=s.remember_route()
            if result["selection"]["protocol"]!="builtin":
                result["routeChoices"]=s.remember_choice(obj["connection"],obj["model"])
            return self.send(result)
        if path == "/api/discard":
            s.discard(obj.get("connection"))
            return self.send({})
        if path == "/api/disconnect":
            with s.control_lock:
                s.disconnect(obj.get("connection"))
            return self.send({})
        if path == "/api/stop":
            if not obj.get("job"):
                raise ValueError("対象を確認してください。")
            s.stop(obj["job"])
            return self.send({})
        if path == "/api/voice-ready":
            s.selected(obj)
            if obj.get("active") is False:
                s.speech.standby(s)
                return self.send({})
            return self.send(s.speech.warm(db.preferences(),s.stop_event,session=s))
        if path == "/api/tts":
            with s.work(obj["job"]) as job:
                prefs = db.preferences().get("tuning", TUNING)
                if "previewStyle" in obj:
                    from core.extended_voice import preview_options
                    prefs=preview_options(prefs,obj["previewStyle"])
                return self.send(s.speech.synthesize(obj["text"], obj["voice"], job, prefs, session=s), "audio/wav")
        if path == "/api/quit":
            self.send({})
            threading.Thread(target=self.server.shutdown, daemon=True).start()
            return
        if path not in ("/api/chat", "/api/history", "/api/clear", "/api/playback"):
            return self.send({}, code=404)
        target, model = s.selected(obj)
        scope = notebook.active(db,target.scope(model))
        if path == "/api/history":
            return self.send(dict(rows=db.rows(scope)))
        if path == "/api/playback":
            with s.lock:
                s.selected(obj)
                db.playback(scope,obj.get("turn"),obj.get("state"),obj.get("heard"),obj.get("partialMs",0),obj.get("resumed") is True)
            return self.send({})
        if path == "/api/clear":
            with s.lock:
                s.stop()
                db.clear(scope)
            return self.send({})
        text = obj["text"].strip()
        if not 0 < len(text) <= 6000:
            raise ValueError("1〜6,000文字で入力してください。")
        with s.work(obj["job"]) as job:
            target, model = s.selected(obj)
            self.headers_for(200, "application/x-ndjson; charset=utf-8")
            self.streaming = True
            answer = ""
            from core import web_search
            query=web_search.query_for(text) if obj.get("web") is not None and not obj.get("images") else None
            # Register before reading preferences. Either we see the new setting
            # or a concurrent disable sees this job and cancels its network work.
            job.web_search=query is not None and obj.get("web") is True
            prefs=db.preferences()
            tuning=generation.apply(conversation_options(prefs,text),model,obj.get("spoken") is True,bool(obj.get("images")))
            tuning={**tuning,"notes":notebook.available(db,tuning["notes"])}
            hint=obj.get("continueHint")
            if isinstance(hint,str) and hint and len(hint)<=1400:
                tuning={**tuning,"systemPrompt":tuning["systemPrompt"]+"\n"+hint}
            if obj.get("images"):
                from core.vision import analyze
                stream=analyze(target,model,text,obj["images"],obj.get("permitImages"),db.rows(scope),tuning,job,self.line)
            elif query is not None and not (prefs["web"] and obj.get("web") is True):
                stream=[("Strata Chat · Web検索","Web検索はオフです。会話欄の上でオンにできます。")]
            elif query is not None:
                def research_event(**event):
                    if event.get('web'):
                        event['web']=dict(event['web'],book=notebook.ref(scope))
                    self.line(**event)
                stream=web_search.respond(target,model,query,job,tuning,research_event)
            else:
                stream=reply(target,model,text,db.rows(scope),obj.get("evidence",[]),
                             prefs["meguru"],job,obj.get("local"),tuning,interrupted=obj.get("interrupted"))
            for source, chunk in stream:
                if not isinstance(chunk, str):
                    raise ValueError("回答の形式が不正です。")
                job.check()
                answer += chunk
                self.line(source=source, text=chunk)
            if not answer.strip():
                raise ValueError("回答が空でした。モデルの出力を確認してください。")
            with s.lock:
                job.check()
                s.selected(obj)
                turn=db.add(scope, text, answer,obj.get("track") is True)
            self.line(done=True,turn=turn,**({"breakContext":True} if context_break(text) else {}))


class LocalServer(ThreadingHTTPServer):
    request_queue_size=32

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.allow_reuse_address=False
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def make_server(directory):
    # Browser permissions are scoped to the origin, including the port.
    # desktop.port is only for live instance discovery and is cleared on exit.
    saved = Path(directory) / "browser.port"
    port = 0
    with contextlib.suppress(FileNotFoundError, ValueError):
        candidate = int(saved.read_text("ascii"))
        if 1024 <= candidate <= 65535:
            port = candidate
    try:
        server = LocalServer(("127.0.0.1", port), Handler)
    except OSError:
        if not port:
            raise
        # Keep the preferred address for the next launch after a conflict.
        server = LocalServer(("127.0.0.1", 0), Handler)
    server.address = "127.0.0.1:%d" % server.server_port
    try:
        if not port:
            saved.parent.mkdir(parents=True, exist_ok=True)
            saved.write_text(str(server.server_port), "ascii")
        server.session = Session(directory)
    except BaseException:
        server.server_close()
        raise
    return server


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--desktop",action="store_true")
    args = parser.parse_args()
    if args.desktop:
        from core.windows_start import launch
        return launch(make_server,args.no_browser)
    with make_server(HOME / "data") as server:
        url = "http://" + server.address + "/"
        print("Strata Chat", url, flush=True)
        try:
            if not args.no_browser:
                webbrowser.open(url)
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.session.close()


if __name__ == "__main__":
    main()
