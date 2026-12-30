"""Small authenticated client. No proxying of arbitrary Strata requests."""
import base64
import hmac
import json
import re
import socket
import time

PORT = 49375


def request(host, key, command):
    if not re.fullmatch('[0-9a-f]{32}', key):
        raise ValueError("登録コードを発行して接続してください。")

    def sign(data):
        return base64.b64encode(hmac.digest(key.encode(), data, 'sha256'))

    for attempt in range(2):
        stage = "接続"
        try:
            with socket.create_connection((host, PORT), timeout=4) as sock, sock.makefile('rb') as stream:
                # Model Switch accepts clients serially, even for read-only status.
                stage = "初期応答"
                sock.settimeout(16)
                nonce = stream.readline(34).strip()
                if not nonce:
                    raise ConnectionResetError
                if not re.fullmatch(b'[0-9a-f]{32}', nonce):
                    raise ValueError("補助アプリの応答を確認できません。")
                data = base64.b64encode(command.encode())
                stage = "送信"
                sock.sendall(sign(b'req:' + nonce + b':' + data) + b' ' + data + b'\n')
                stage = "処理結果"
                sock.settimeout(36)
                signature, _, body = stream.readline(2000000).strip().partition(b' ')
                if not signature and not body:
                    raise ConnectionResetError
                if not body or not hmac.compare_digest(signature, sign(b'res:' + nonce + b':' + body)):
                    raise ValueError("「接続先」→「Strata のリモート操作」で登録し直してください。")
                response = json.loads(base64.b64decode(body))
                if response.get('error'):
                    raise ValueError(response['error'])
                if response.pop("paired_now",False):
                    response["session_key"]=hmac.digest(key.encode(),b"session:"+nonce,"sha256").hex()[:32]
                return response
        except OSError as exc:
            code = getattr(exc, "winerror", None) or exc.errno
            transient = isinstance(exc, (TimeoutError, ConnectionError)) or code in (10051, 10065)
            if command == "list" and not attempt and transient and stage != "処理結果":
                time.sleep(0.35)
                continue
            if isinstance(exc, TimeoutError):
                reason = "待ち時間を超えました"
            elif isinstance(exc, ConnectionRefusedError):
                reason = "接続が拒否されました。別PCでModel Switchの起動を確認してください"
            elif isinstance(exc, PermissionError):
                reason = "通信が許可されていません。LANの許可設定を確認してください"
            else:
                reason = "通信が切れました" if isinstance(exc, ConnectionError) else "通信できません"
            detail = f" ({code})" if code else ""
            raise ValueError(f"Model Switch（{host}:{PORT}）の{stage}で{reason}{detail}。") from None


def preview(host):
    # Read the public certificate identifier for a visual check on both PCs.
    return _pair(host, None, False)


def register(host, code, remember=True):
    if not isinstance(code,str) or not re.fullmatch('[0-9]{12}',re.sub(r'[\s-]', '', code)):
        raise ValueError('両方のPCの番号を確認してから登録してください。')
    return _pair(host, code, remember)


def _pair(host, code, remember):
    import ssl, hashlib
    digits = re.sub(r'[\s-]', '', code) if code is not None else None
    # The code displayed on the other PC pins a one-use TLS certificate.
    ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.check_hostname=False
    ctx.verify_mode=ssl.CERT_NONE
    try:
        with socket.create_connection((host,PORT),timeout=6) as sock:
            with sock.makefile('rb',buffering=0) as stream:
                if not re.fullmatch(b'[0-9a-f]{32}\n',stream.readline(34)):
                    raise ValueError("補助アプリを確認してください。")
            sock.sendall(b'PAIR-TLS\n')
            with ctx.wrap_socket(sock) as tls:
                digest=hashlib.sha256(tls.getpeercert(True)).digest()
                expected='%012d'%(int.from_bytes(digest[:8],'little')%10**12)
                if digits is None:
                    return expected
                if not hmac.compare_digest(digits,expected):
                    raise ValueError('番号が変わりました。もう一度「番号を表示」を押してください。')
                tls.settimeout(90)
                tls.sendall(bytes([1 if remember else 4]))
                with tls.makefile('rb') as r:
                    key=r.read(32)
                    if not re.fullmatch(b'[0-9a-f]{32}',key):
                        raise ValueError("登録されませんでした。コードを再発行してください。")
                    tls.sendall(b'\x02')
                    if r.read(1)!=b'\x03':
                        raise ValueError('登録が完了しませんでした。')
                    return key.decode()
    except (ConnectionRefusedError, socket.timeout):
        raise ValueError("スイッチが応答しません。Strata 側で StrataModelSwitch-LAN.exe を起動し、接続先とLANの許可を確認してください。") from None
    except OSError:
        raise ValueError("Strata 側で「登録コードを発行」を押してから、もう一度「番号を表示」を押してください。") from None


# Only registered endpoints that reported a live owner-local instance may relay.
import hashlib
import http.client
import struct

_routes = {}

def route(host, key):
    return (host, hashlib.sha256(key.encode()).digest())

def model_rows(host, key, rows):
    if rows:
        _routes.pop(route(host, key), None)
        return rows
    try:
        status = request(host, key, 'list')
    except ValueError:
        _routes.pop(route(host, key), None)
        return rows
    model = status.get('relay')
    if model and status.get('management') == 'owner-local' and status.get('live') == [model]:
        _routes[route(host, key)] = model
        return [{'id':model,'status':'ready'}]
    _routes.pop(route(host,key),None)
    return rows

def chat_connection(host, key, timeout):
    model = _routes.get(route(host, key))
    if not model:
        return None

    class Relay(http.client.HTTPConnection):
        def request(self, method, url, body=None, headers=None, **kwargs):
            if method != 'POST' or url != '/v1/chat/completions' or not isinstance(body,bytes) or len(body)>8388608:
                raise ValueError('中継は会話リクエストのみ利用できます。')
            if json.loads(body).get('model') != model:
                raise ValueError('配信モデルが変わりました。一覧を更新してください。')
            if self.sock is None:
                self.connect()
            with self.sock.makefile('rb') as f:
                nonce=f.readline(34).strip()
                if not re.fullmatch(b'[a-f0-9]{32}',nonce):
                    raise ValueError('Model Switchに再接続してください。')
                command=b'relay:'+base64.b64encode(hashlib.sha256(body).digest())
                data=base64.b64encode(command)
                def sign(payload):
                    return base64.b64encode(hmac.digest(key.encode(),payload,'sha256'))
                self.sock.sendall(sign(b'req:'+nonce+b':'+data)+b' '+data+b'\n')
                if not hmac.compare_digest(f.readline(64).strip(),sign(b'ready:'+nonce+b':'+command)):
                    raise ValueError('中継先を確認できません。会話は送信していません。')
            self.sock.sendall(struct.pack('!I',len(body))+body)

        def getresponse(self):
            res=http.client.HTTPResponse(self.sock,method='POST')
            res.begin()
            return res
    return Relay(host,PORT,timeout=timeout)
