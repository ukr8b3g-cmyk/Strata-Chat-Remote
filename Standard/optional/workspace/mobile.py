"""Private, opt-in HTTPS proxy target. Never expose the desktop HTTP handler."""
import hashlib, hmac, io, json, os, re, secrets, socket, sqlite3, subprocess, threading, time
from contextlib import closing
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

scope = threading.local()
COOKIE = "__Host-strata"
PUBLIC = {"pair.js", "phone.css", "logo.svg", "phone.webmanifest", "phone-sw.js"}
CLIENT = {"app.js", "acting.js", "reading.js", "characters.js", "media.js", "voice_talk.js", "voice_mic.js",
          "extras.js", "style.css", "phone.js", "pet-beret.png", "setup.js"}
MIME = {"js":"application/javascript", "css":"text/css", "svg":"image/svg+xml",
        "png":"image/png", "webmanifest":"application/manifest+json", "html":"text/html"}

def history_path(data):
    return data / getattr(scope, "database", "chat.sqlite3")

def history(c):
    return [dict(json.loads(raw), _rev=str(updated)) for raw, updated in
            c.execute("SELECT data,updated FROM chats ORDER BY updated DESC")]

def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()

def tail_name():
    exe = Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Tailscale/tailscale.exe"
    if exe.is_file():
        try:
            data = subprocess.check_output([str(exe), "status", "--json"], timeout=4,
                         creationflags=subprocess.CREATE_NO_WINDOW, stderr=subprocess.DEVNULL)
            return json.loads(data)["Self"]["DNSName"].rstrip(".")
        except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
            pass
    return ""

class Server(ThreadingHTTPServer):
    allow_reuse_address = False
    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

class Bridge:
    def __init__(self, app, port, https):
        self.app, self.port, self.https = app, port, https
        self.lock = threading.RLock()
        self.server = self.invite = None
        self.origin = self.problem = ""
        self.jobs, self.voice, self.devices = {}, {}, {}
        self.csrf = secrets.token_hex(24)
        self.slots = threading.BoundedSemaphore(8)

    def persist(self):
        with self.app.db() as db:
            db.execute("CREATE TABLE IF NOT EXISTS mobile(id INTEGER PRIMARY KEY, settings TEXT)")
            db.execute("INSERT OR REPLACE INTO mobile VALUES(1,?)", (json.dumps(
                dict(origin=self.origin, enabled=bool(self.server), devices=self.devices)),))

    def restore(self):
        try:
            with self.app.db() as db:
                if not db.execute("SELECT 1 FROM sqlite_master WHERE name='mobile'").fetchone():
                    return
                state = json.loads(db.execute("SELECT settings FROM mobile WHERE id=1").fetchone()[0])
            self.origin, self.devices = state["origin"], state["devices"]
            if state["enabled"]:
                self.enable(self.origin)
        except (OSError, sqlite3.Error, ValueError, KeyError, TypeError):
            self.problem = "連携を再開できません。URLとポートを確認してください。"

    def enable(self, origin):
        origin = origin.strip().rstrip("/").lower()
        if not re.fullmatch(r"https://(?:[a-z0-9-]+\.)+ts\.net(?::[0-9]{1,5})?", origin):
            raise ValueError("Tailscale Serve の HTTPS アドレスを指定してください。")
        if (urlsplit(origin).port or 443) != self.https:
            raise ValueError(f"HTTPS ポートは {self.https} を指定してください。")
        if self.server:
            raise ValueError("変更するには一度オフにしてください。")
        try:
            srv = Server(("127.0.0.1", self.port), Handler)
        except OSError:
            raise ValueError("スマホ連携のポートが使用中です。") from None
        if self.origin != origin:
            self.devices.clear()
        self.origin, self.server, self.problem = origin, srv, ""
        srv.bridge = self
        threading.Thread(target=srv.serve_forever, args=(0.1,), daemon=True).start()

    def cancel(self, device):
        for (owner, kind, _), job in list(self.jobs.items()):
            if owner == device:
                (self.app.stop if kind == "/chat" else self.app.local_tts.stop)(job)

    def disable(self):
        self.invite = None
        srv, self.server = self.server, None
        if srv:
            for device in self.devices:
                self.cancel(device)
            srv.shutdown()
            srv.server_close()

    def admin(self, route, args):
        name = tail_name() if route == "/mobile-status" and not self.origin else ""
        with self.lock:
            if route == "/mobile-voice":
                self.voice = {k:v for k,v in args.items() if isinstance(v,(str,bool,int,float))
                    and (k.startswith("tts") and not k.startswith("ttsPurge") or k in
                    ("emotionLevel","actingLevel","autoEmotion","manualEmotion","petEmotion",
                     "personalActing","earlySpeech","voicePet","voiceEngine"))}
                return {}
            if route == "/mobile-enable":
                self.enable(args["origin"])
            elif route == "/mobile-off":
                self.disable()
            elif route == "/mobile-revoke":
                self.devices.pop(args["device"],None)
                self.cancel(args["device"])
            elif route == "/mobile-invite" and self.server:
                ttl = args.get("minutes")
                if ttl not in (30,480,10080):
                    raise ValueError("期限を選んでください。")
                code = f"{secrets.randbelow(10**8):08}"
                self.invite = dict(code=code, until=time.monotonic()+300, tries=5,
                    shared=args.get("shared") is True, switch=args.get("switch") is True, minutes=ttl)
                return dict(code=code, url=self.origin+"/#"+code)
            elif route != "/mobile-status":
                raise ValueError("スマホ連携をオンにしてください。")
            now = time.time()
            self.devices = {k:d for k,d in self.devices.items() if d["seen"]+d["minutes"]*60>now}
            if route != "/mobile-status":
                self.persist()
            return dict(enabled=bool(self.server), problem=self.problem, port=self.port, https=self.https,
                origin=self.origin or (f"https://{name}:{self.https}" if name else ""),
                devices=[dict(id=k, **{f:v for f,v in d.items() if f!="hash"}) for k,d in self.devices.items()])

    def pair(self, args):
        with self.lock:
            i = self.invite
            if not self.server or not i or i["tries"]<=0 or time.monotonic()>i["until"]:
                return None
            i["tries"] -= 1
            if not hmac.compare_digest(i["code"].encode(), str(args.get("code","")).encode()):
                return None
            self.invite = None
            token, uid = secrets.token_urlsafe(32), secrets.token_hex(16)
            self.devices[uid] = dict(name=str(args.get("name","")).strip()[:32] or "スマホ",
                 hash=digest(token), seen=time.time(), **{k:i[k] for k in ("shared","switch","minutes")})
            if not i["shared"]:
                with closing(sqlite3.connect(self.app.DATA / ("phone-"+uid+".sqlite3"))) as c, c:
                    c.execute("CREATE TABLE chats(id TEXT PRIMARY KEY, updated INTEGER, data TEXT)")
                    c.execute("CREATE TABLE pictures(digest TEXT PRIMARY KEY, url TEXT NOT NULL)")
            self.persist()
            return token

    def auth(self, token, touch=False):
        with self.lock:
            now = time.time()
            for uid,d in self.devices.items():
                if hmac.compare_digest(d["hash"],digest(token)) and d["seen"]+60*d["minutes"]>now:
                    if touch:
                        write = now-d["seen"]>=60
                        d["seen"] = now
                        if write:
                            self.persist()
                        elif now-getattr(self,"checkpoint",0)>60:
                            self.persist()
                            self.checkpoint = now
                    return uid,d
        return None,None

    def run(self, uid, device, route, args, emit):
        app = self.app
        scope.database = "chat.sqlite3" if device["shared"] else "phone-"+uid+".sqlite3"
        if route == "/init":
            cfg = app.config()
            secret = cfg[1]
            key = cfg[3] if len(cfg)>2 else (app.DATA/"switch.key").is_file()
            with app.db(True) as c:
                return dict(mobile=True, shared=device["shared"], voice=self.voice, saved=bool(secret),
                    host="PC", port=self.https, tts=app.local_tts.available(), paired=bool(key and device["switch"]),
                    voiceEngines=True, autoOutput=True, web=True, webCombined=True, inlineUrls=True, chats=history(c))
        if route in ("/history","/image"):
            return app.dispatch(route,args)
        if route == "/save":
            chat = args["chat"]
            if not isinstance(chat["title"],str) or not isinstance(chat["id"],str) or not isinstance(chat["messages"],list):
                raise ValueError()
            for m in chat["messages"]:
                if m["role"] not in ("user","assistant") or not isinstance(m["content"],str):
                    raise ValueError()
                for item in m.get("images",[]):
                    if not (item.get("url") or re.fullmatch("[a-f0-9]{64}",item.get("digest",""))):
                        raise ValueError()
            return app.dispatch(route,args)
        if route == "/verify":
            return app.verify({"model":args.get("model")})
        if route == "/ping":
            return {"voice":self.voice}
        if route in ("/switch-list","/switch-load") and device["switch"]:
            result = app.dispatch("/switch-list",{})
            if route == "/switch-load":
                if args["id"] not in result["models"] or args["id"].startswith("@"):
                    raise ValueError()
                app.dispatch(route,{"id":args["id"]})
                return {"accepted":True}
            return {k:result[k] for k in ("models","live","busy")}
        if route in ("/tts-status","/tts-choice","/tts-prepare","/reading-warm","/reading-preview","/reading-status"):
            return app.dispatch(route,args)
        if route == "/conversation":
            return {}  # Phone must not pin the desktop worker after a disconnect.
        if route in ("/stop","/tts-stop"):
            kind = "/chat" if route=="/stop" else "/tts"
            with self.lock:
                job = self.jobs.get((uid,kind,args["job"]))
            if job:
                (app.stop if kind == "/chat" else app.local_tts.stop)(job)
            return {}
        if route in ("/chat","/tts"):
            key = (uid,route,args["job"])
            with self.lock:
                if uid not in self.devices or not self.server or key in self.jobs:
                    raise ValueError()
                self.jobs[key] = args["job"] = secrets.token_hex(16)
            try:
                if route == "/chat":
                    args.pop("recall", None)  # Desktop memory is not available over the phone bridge.
                    args["messages"] = [dict(role=m["role"],content=m["content"],images=[
                        {"digest":i["digest"]} for i in m.get("images",[])]) for m in args["messages"]
                        if m["role"] in ("user","assistant","system") and isinstance(m["content"],str)]
                    app.generate(args,emit)
                else:
                    app.local_tts.read(args,emit)
            finally:
                with self.lock:
                    self.jobs.pop(key,None)
            return None
        return {"error":"この操作はPC側で行ってください。"}

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(30)
        self.b = self.server.bridge

    def authenticate(self, touch=False):
        cookie = SimpleCookie()
        from http.cookies import CookieError
        try:
            cookie.load(self.headers.get("Cookie",""))
        except CookieError:
            pass
        self.uid,self.device = self.b.auth(cookie[COOKIE].value if COOKIE in cookie else "",touch)
        return self.device is not None

    def valid(self):
        return self.b.server is self.server and self.headers.get("Host","").lower() in (
            urlsplit(self.b.origin).netloc, f"127.0.0.1:{self.server.server_port}")

    def headers_for(self, mime, token=None, status=200):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control","no-store")
        self.send_header("Referrer-Policy","no-referrer")
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Content-Security-Policy","default-src 'self'; img-src 'self' data:; media-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        if token:
            self.send_header("Set-Cookie",f"{COOKIE}={token}; Secure; HttpOnly; Path=/; SameSite=Strict; Max-Age=2592000")
        self.end_headers()

    def do_GET(self):
        if not self.valid():
            return self.send_error(404)
        auth = self.authenticate()
        f = self.path[1:]
        if not f:
            f = "index.html" if auth else "pair.html"
        elif f in ("phone-192.png","phone-512.png"):
            from PIL import Image
            size = int(f[6:9])
            with Image.open(self.b.app.ROOT/"StrataChat.ico") as pic:
                out = io.BytesIO()
                pic.convert("RGBA").resize((size,size),Image.Resampling.LANCZOS).save(out,"PNG")
            self.headers_for("image/png")
            self.wfile.write(out.getvalue())
            return
        elif f not in PUBLIC and not (auth and f in CLIENT):
            return self.send_error(404)
        path = self.b.app.ROOT/f
        if not path.is_file():
            return self.send_error(404)
        data = self.b.app.client_asset(f)
        if f=="index.html":
            data = data.replace(b"__SESSION__",self.b.csrf.encode()).replace(
                b'<html lang="ja">',b'<html lang="ja" class="phone">').replace(
                b'initial-scale=1"', b'initial-scale=1, viewport-fit=cover"').replace(
                b'/phone-panel.js',b'/phone.js').replace(b'</head>',
                b'<link rel="manifest" href="/phone.webmanifest"><link rel="apple-touch-icon" href="/phone-192.png"><meta name="theme-color" content="#12161d"></head>')
        self.headers_for(MIME[path.suffix[1:]])
        self.wfile.write(data)

    def emit(self, obj):
        if self.uid not in self.b.devices or self.b.server is not self.server:
            raise ConnectionAbortedError()
        obj = {k:v for k,v in obj.items() if k not in ("host","port","key","secret","session_key")}
        if "paired" in obj:
            obj["paired"] = bool(obj["paired"] and self.device["switch"])
        self.wfile.write((json.dumps(obj,ensure_ascii=False)+"\n").encode())
        self.wfile.flush()

    def do_POST(self):
        if not self.valid() or self.headers.get("Origin")!=self.b.origin:
            return self.send_error(403)
        pair = self.path=="/join"
        if pair:
            if self.headers.get("X-Join")!="1":
                return self.send_error(403)
        elif self.headers.get("X-Session")!=self.b.csrf or not self.authenticate(self.path!="/ping"):
            return self.send_error(401)
        try:
            size = int(self.headers.get("Content-Length","-1"))
        except ValueError:
            size = -1
        if not 0<=size<=(1024 if pair else 24*1024*1024):
            return self.send_error(413)
        if not self.b.slots.acquire(False):
            return self.send_error(429)
        try:
            raw = self.rfile.read(size)
            if pair:
                try:
                    token = self.b.pair(json.loads(raw))
                except (ValueError,AttributeError,TypeError):
                    token = None
                self.headers_for("application/json",token,200 if token else 403)
                self.wfile.write(b"{}")
                return
            self.headers_for("application/x-ndjson; charset=utf-8")
            try:
                if self.path=="/audio":
                    engine = self.headers.get("X-Voice-Engine","haas")
                    if engine not in ("haas","whisper"):
                        raise ValueError()
                    result = self.b.app.media.extract("audio",raw,engine)
                else:
                    result = self.b.run(self.uid,self.device,self.path,json.loads(raw),self.emit)
                if result is not None:
                    self.emit(result)
            except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError):
                return
            except Exception as exc:
                msg = str(exc) if type(exc) is ValueError and re.search(r"[ぁ-んァ-ン一-龯]",str(exc)) else ""
                self.emit({"error":msg or "処理できませんでした。PCで接続と音声機能を確認してください。"})
        except (ConnectionError,TimeoutError):
            pass
        finally:
            self.b.slots.release()

