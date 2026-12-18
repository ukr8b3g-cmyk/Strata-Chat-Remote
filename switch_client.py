"""Small authenticated client. No proxying of arbitrary Strata requests."""
import base64
import hmac
import json
import re
import socket

PORT = 49375


def request(host, key, command):
    if not re.fullmatch('[0-9a-f]{32}', key):
        raise ValueError("補助アプリに表示された32文字のキーを入力してください。")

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
                raise ValueError("補助アプリのペアリングキーを確認してください。")
            response = json.loads(base64.b64decode(body))
            if response.get('error'):
                raise ValueError(response['error'])
            if response.pop("paired_now",False):
                response["session_key"]=hmac.digest(key.encode(),b"session:"+nonce,"sha256").hex()[:32]
            return response
    except OSError:
        raise ValueError("セカンドPCの補助アプリに接続できません。起動状態とLAN接続を確認してください。") from None

