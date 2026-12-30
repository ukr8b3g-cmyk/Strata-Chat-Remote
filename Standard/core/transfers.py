"""Resumable, digest-pinned downloads for the Standard setup wizard and CLI."""
import errno
import hashlib
import http.client
import os
import shutil
import socket
import ssl
from urllib.error import HTTPError, URLError
from urllib.request import Request
from urllib.parse import urlsplit


class DownloadError(ValueError):
    """Only sanitized messages may reach the UI or the device log."""


class ShortRead(ConnectionError):
    pass


def explain(exc):
    if isinstance(exc, HTTPError):
        code = exc.code
        if code == 429 or code in (408, 500, 502, 503, 504):
            return f"配信先が混雑中か応答できません（HTTP {code}）。", True
        return f"配信先から取得できません（HTTP {code}）。取得先とアクセス権を確認してください。", False
    reason = exc.reason if isinstance(exc, URLError) else exc
    if isinstance(reason, ssl.SSLCertVerificationError):
        if getattr(reason,"verify_code",None)==10:
            return "証明書の有効期限が切れています。PCの日時を確認し、正しければ配信元や通信経路の証明書更新後に再試行してください。", False
        return "証明書を確認できません。PCの日時とネットワークの証明書を確認してください。", False
    if isinstance(reason, socket.gaierror):
        return "配信先の名前解決に失敗しました。ネット接続とDNSを確認してください。", True
    if isinstance(reason, TimeoutError):
        return "配信先からの応答が時間内に届きませんでした。", True
    if isinstance(reason, PermissionError):
        return "保存先に書き込めません。アクセス権と使用中のファイルを確認してください。", False
    if getattr(reason, "errno", None) == errno.ENOSPC:
        return "保存先の空き容量が足りません。", False
    if (isinstance(exc, (URLError, http.client.HTTPException, ConnectionError, ssl.SSLError))
            or getattr(exc, 'errno', None) in (errno.ENETUNREACH, errno.EHOSTUNREACH, errno.ENETDOWN)):
        return "ダウンロード中に通信が途切れました。", True
    return "ファイルの読み書きに失敗しました。保存先を確認してください。", False


def _check(cancel):
    if cancel.is_set():
        raise InterruptedError()


def _receive(opener, part, spec, cancel, report):
    size = spec["size"]
    offset = part.stat().st_size if part.exists() else 0
    if offset == size:
        return
    if offset > size:
        raise DownloadError("途中ファイルのサイズが不正です。")
    headers = {"User-Agent": "Strata-Chat-Standard", "Accept-Encoding": "identity"}
    if offset:
        headers["Range"] = f"bytes={offset}-"
    report("続きから取得中" if offset else "取得先に接続中", offset)
    with opener(Request(spec["url"], headers=headers), timeout=60) as response:
        if urlsplit(response.url).scheme != "https":
            raise DownloadError("HTTPSで取得できません。")
        status = getattr(response, "status", 200)
        if status == 206:
            value = response.headers.get("Content-Range", "")
            if value != f"bytes {offset}-{size-1}/{size}":
                raise DownloadError("配信先の再開位置が一致しません。途中ファイルは変更していません。")
        elif status == 200:
            if offset:
                report("配信先が途中再開に対応しないため先頭から取得中", 0)
            offset = 0
        else:
            raise DownloadError(f"配信先の応答を確認してください（HTTP {status}）。")
        if shutil.disk_usage(part.parent).free < size - offset:
            raise DownloadError("保存先の空き容量が足りません。")
        _check(cancel)
        with part.open("ab" if offset else "wb") as out:
            while True:
                _check(cancel)
                try:
                    block = response.read(1024 * 1024)
                except http.client.IncompleteRead as e:
                    block = e.partial
                    if not block:
                        raise
                if not block:
                    break
                if out.tell() + len(block) > size:
                    raise DownloadError("配信されたファイルが指定サイズを超えています。")
                out.write(block)
                report("続きから取得中" if offset else "ダウンロード中", out.tell())
            if out.tell() != size:
                raise ShortRead()


def download(path, spec, cancel, update, opener, fingerprint):
    size = spec["size"]
    # Do not append across versions. A .part file is never a selectable model.
    part = path.with_name("." + path.name + "." + spec["sha"][:16] + ".part")
    if part.is_symlink() or (part.exists() and (not part.is_file() or part.stat().st_nlink != 1)):
        raise DownloadError("途中ファイルの保存先を確認してください。")
    def report(label, done):
        update(label, path.name, done, size)
    delays = (1, 3, 7, 15)
    restarted = False
    for attempt in range(len(delays) + 1):
        _check(cancel)
        try:
            _receive(opener, part, spec, cancel, report)
            _check(cancel)
            if part.stat().st_size != size or fingerprint(part, cancel, lambda s, _, n, t: report(s, n)) != spec["sha"]:
                part.unlink()
                if restarted:
                    raise DownloadError("SHA-256が一致しません。ファイルは採用していません。")
                restarted = True
                raise ShortRead("digest")
            _check(cancel)
            if path.exists():
                raise DownloadError("保存先に別のファイルがあります。上書きしていません。")
            if os.name == "nt":
                part.rename(path)
            else:
                os.link(part, path)
                part.unlink()
            return
        except InterruptedError:
            raise
        except (OSError, http.client.HTTPException) as exc:
            _check(cancel)
            reason, retry = explain(exc)
            if isinstance(exc, ShortRead) and exc.args:
                reason = "SHA-256が一致しません。先頭から再取得します。"
            if not retry or attempt == len(delays):
                raise DownloadError(path.name + "　" + reason) from None
            wait = delays[attempt]
            if isinstance(exc, HTTPError):
                seconds = (exc.headers or {}).get("Retry-After", "")
                if seconds.isdecimal():
                    if int(seconds) > 60:
                        raise DownloadError(reason + "時間をおいて再度お試しください。") from None
                    wait = max(wait, int(seconds))
            report(f"{reason} {wait}秒後に再試行（{attempt+1}/{len(delays)}）",
                   part.stat().st_size if part.exists() else 0)
            if cancel.wait(wait):
                raise InterruptedError()
