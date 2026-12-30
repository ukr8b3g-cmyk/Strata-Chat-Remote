"""Small authenticated client. No proxying of arbitrary Strata requests."""
import base64
import hmac
import json
import re
import socket

PORT = 49375


def request(host, key, command):
    if not re.fullmatch('[0-9a-f]{32}', key):
        raise ValueError("登録コードを発行して接続してください。")

    def sign(data):
        return base64.b64encode(hmac.digest(key.encode(), data, 'sha256'))

    try:
        with socket.create_connection((host, PORT), timeout=4) as sock, sock.makefile('rb') as stream:
            nonce = stream.readline(34).strip()
            if not re.fullmatch(b'[0-9a-f]{32}', nonce):
                raise ValueError("補助アプリの応答を確認できません。")
            data = base64.b64encode(command.encode())
            sock.sendall(sign(b'req:' + nonce + b':' + data) + b' ' + data + b'\n')
            sock.settimeout(36)
            signature, _, body = stream.readline(2000000).strip().partition(b' ')
            if not body or not hmac.compare_digest(signature, sign(b'res:' + nonce + b':' + body)):
                raise ValueError("「接続先」→「Strata のリモート操作」で登録し直してください。")
            response = json.loads(base64.b64decode(body))
            if response.get('error'):
                raise ValueError(response['error'])
            if response.pop("paired_now",False):
                response["session_key"]=hmac.digest(key.encode(),b"session:"+nonce,"sha256").hex()[:32]
            return response
    except OSError:
        raise ValueError("セカンドPCの補助アプリに接続できません。起動状態とLAN接続を確認してください。") from None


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

