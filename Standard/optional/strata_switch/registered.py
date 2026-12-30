"""Opt-in Windows connection profiles. No import of the other app or its history."""
import base64
import ctypes as ct
import os
from pathlib import Path
import sqlite3

from adapters.llm import Endpoint


class Blob(ct.Structure):
    _fields_ = [("size", ct.c_uint32), ("ptr", ct.c_void_p)]


def protect(value, decrypt=False):
    # Same per-Windows-user DPAPI representation as Strata Chat.
    if not value:
        return ""
    raw = base64.b64decode(value, validate=True) if decrypt else value.encode()
    buf = ct.create_string_buffer(raw)
    src, dst = Blob(len(raw), ct.addressof(buf)), Blob()
    crypt = ct.windll.crypt32
    call = crypt.CryptUnprotectData if decrypt else crypt.CryptProtectData
    if not call(ct.byref(src), None, None, None, None, 1, ct.byref(dst)):
        raise ValueError("このWindowsユーザーでは登録情報を利用できません。")
    try:
        data = ct.string_at(dst.ptr, dst.size)
        return data.decode() if decrypt else base64.b64encode(data).decode()
    finally:
        ct.windll.kernel32.LocalFree(ct.c_void_p(dst.ptr))


def remote_address():
    """Read only the LAN address. No credentials or network access."""
    file = Path(os.environ["LOCALAPPDATA"]) / "StrataChat" / "chat.sqlite3"
    if not file.is_file():
        return ""
    try:
        db = sqlite3.connect(file.as_uri()+"?mode=ro", uri=True)
        try:
            row = db.execute("SELECT host,port FROM config WHERE id=1").fetchone()
        finally:
            db.close()
        if not row or not row[0] or not isinstance(row[1], int):
            return ""
        host, port = row
        address = f"[{host}]" if ":" in host else host
        ep = Endpoint(f"http://{address}:{port}", "strata", "", True)
        return ep.url if ep.remote and ep.host == host and ep.port == port else ""
    except (sqlite3.Error, ValueError, TypeError):
        return ""


def existing(protocol, allow_lan):
    if type(allow_lan) is not bool or protocol not in ("strata", "lmstudio"):
        raise ValueError("登録済みの接続先を確認してください。")
    file = Path(os.environ["LOCALAPPDATA"]) / "StrataChat" / "chat.sqlite3"
    if not file.is_file():
        raise ValueError("常用版の保存済み接続が見つかりません。URLを指定してください。")
    try:
        db = sqlite3.connect(file.as_uri()+"?mode=ro",uri=True)
        try:
            if allow_lan:
                lm = db.execute("SELECT host,port,secret FROM lm_endpoints WHERE name='lm-lan'").fetchone()
                strata = db.execute("SELECT host,port,secret,pair FROM config WHERE id=1").fetchone()
            else:
                name = "strata-local" if protocol=="strata" else "lm-local"
                local = db.execute("SELECT host,port,secret FROM lm_endpoints WHERE name=?", (name,)).fetchone()
        finally:
            db.close()
    except sqlite3.Error:
        raise ValueError("常用版の登録情報を確認できません。") from None

    def target(row, kind):
        if not row or not row[0]:
            raise ValueError("常用版にこの接続先が登録されていません。")
        host, port, key = row[:3]
        if not isinstance(port, int) or not 0 < port <= 65535:
            raise ValueError("登録されたポートを確認してください。")
        address = "["+host+"]" if ":" in host else host
        endpoint = Endpoint(f"http://{address}:{port}", kind, protect(key, True), allow_lan)
        if endpoint.host != host or endpoint.remote != allow_lan:
            raise ValueError("登録された接続先を確認してください。")
        if kind == "strata" and allow_lan and row[3]:
            endpoint.pair_key = protect(row[3], True)
        return endpoint

    if not allow_lan:
        return target(local, protocol)
    current = target(strata if protocol=="strata" else lm, protocol)
    if lm and strata and lm[0]==strata[0] and strata[3]:
        current.peer = target(lm,"lmstudio") if protocol=="strata" else target(strata,"strata")
    return current


def pair_name(endpoint):
    return f"switch/{endpoint.host}/{endpoint.port}"
