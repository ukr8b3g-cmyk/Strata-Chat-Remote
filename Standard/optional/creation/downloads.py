"""Anima Lite Portable verified transfers. The caller chooses fixed manifest entries only."""
import hashlib
from contextlib import contextmanager
import http.client
import os
from pathlib import Path
import ssl
import time
import urllib.request
from urllib.parse import urlsplit
import zipfile
import json
MANIFEST=json.loads(Path(__file__).with_name('components.json').read_text('utf8'))
BLOCK = 1024 * 1024
class SecureRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if urlsplit(newurl).scheme != 'https':
            raise ValueError('ダウンロード先を確認できません。')
        return super().redirect_request(req,fp,code,msg,headers,newurl)


@contextmanager
def windows_https(url,offset):
    """WinHTTP uses Schannel, including Windows' normal automatic root retrieval.
    No certificate exceptions or custom roots. Only the pinned downloads use it.
    """
    import ctypes as c
    from ctypes.wintypes import BOOL, DWORD, HANDLE, LPCWSTR
    parts=urlsplit(url)
    if parts.scheme!='https' or parts.port not in (None,443):
        raise ValueError('HTTPS 接続を確認してください。')
    lib=c.WinDLL('winhttp.dll',use_last_error=True)
    def call(name,result,types,*values):
        f=getattr(lib,'WinHttp'+name)
        f.restype=result
        f.argtypes=types
        value=f(*values)
        if not value:raise c.WinError(c.get_last_error())
        return value
    session=call('Open',HANDLE,[LPCWSTR,DWORD,LPCWSTR,LPCWSTR,DWORD],'StrataChat-Standard/1.0',4,None,None,0)
    handles=[session]
    try:
        call('SetTimeouts',BOOL,[HANDLE]+[c.c_int]*4,session,8000,10000,10000,15000)
        host=call('Connect',HANDLE,[HANDLE,LPCWSTR,c.c_ushort,DWORD],session,parts.hostname,443,0)
        handles.append(host)
        req=call('OpenRequest',HANDLE,[HANDLE,LPCWSTR,LPCWSTR,LPCWSTR,LPCWSTR,c.c_void_p,DWORD],
                 host,'GET',parts.path,None,None,None,0x00800000)
        handles.append(req)
        # WINHTTP_OPTION_REDIRECT_POLICY_NEVER_REDIRECT_HTTPS_TO_HTTP
        policy=DWORD(1)
        call('SetOption',BOOL,[HANDLE,DWORD,c.c_void_p,DWORD],req,88,c.byref(policy),c.sizeof(policy))
        headers='Accept-Encoding: identity\r\n'
        if offset:
            headers+=f'Range: bytes={offset}-\r\n'
        call('SendRequest',BOOL,[HANDLE,LPCWSTR,DWORD,c.c_void_p,DWORD,DWORD,c.c_size_t],
             req,headers,len(headers),None,0,0,0)
        call('ReceiveResponse',BOOL,[HANDLE,c.c_void_p],req,None)
        def header(key):
            value=c.create_unicode_buffer(256)
            size=DWORD(c.sizeof(value))
            call('QueryHeaders',BOOL,[HANDLE,DWORD,LPCWSTR,c.c_void_p,c.POINTER(DWORD),c.c_void_p],
                 req,key,None,value,c.byref(size),None)
            return value.value
        status=int(header(19))  # WINHTTP_QUERY_STATUS_CODE
        if status not in (200,206):
            err=OSError('HTTP response')
            err.code=status
            raise err
        buffer=c.create_string_buffer(BLOCK)
        class Response:
            def read(self,n):
                received=DWORD()
                call('ReadData',BOOL,[HANDLE,c.c_void_p,DWORD,c.POINTER(DWORD)],
                     req,buffer,min(n,BLOCK),c.byref(received))
                return buffer[:received.value]
        response=Response()
        response.status=status
        response.headers={'Content-Range':header(53)} if status==206 else {}
        yield response
    finally:
        for handle in reversed(handles):
            call('CloseHandle',BOOL,[HANDLE],handle)


def fetch(row, target, check, progress, opener=None):
    """A .part is never used as a model. Resume only a matching byte range."""
    target.parent.mkdir(parents=True,exist_ok=True)
    temp = target.with_suffix(target.suffix+'.part')
    opener = opener or urllib.request.build_opener(SecureRedirect)
    native=False
    for attempt in range(3):
        check()
        try:
            offset = temp.stat().st_size if temp.is_file() else 0
            if offset > row['size']:
                temp.unlink()
                offset=0
            if offset < row['size']:
                headers={'User-Agent':'StrataChat-Standard/1.0','Accept-Encoding':'identity'}
                if offset:
                    headers['Range']='bytes=%d-'%offset
                request=urllib.request.Request(row['url'],headers=headers)
                try:
                    stream=windows_https(row['url'],offset) if native else opener.open(request,timeout=30)
                except OSError as exc:
                    if not isinstance(getattr(exc,'reason',exc),ssl.SSLCertVerificationError):
                        raise
                    # A clean Windows installation may not have cached roots for
                    # all the CDN hosts in the store visible to OpenSSL yet.
                    native=True
                    stream=windows_https(row['url'],offset)
                with stream as response:
                    if response.status==200:
                        offset=0
                    elif response.status!=206 or not response.headers.get('Content-Range','').startswith(f'bytes {offset}-'):
                        temp.unlink(missing_ok=True)
                        raise OSError('Invalid range')
                    progress(offset)
                    with temp.open('ab' if offset else 'wb') as out:
                        while chunk:=response.read(BLOCK):
                            check()
                            offset+=len(chunk)
                            if offset>row['size']:
                                raise ValueError('ファイルのサイズが一致しません。再試行してください。')
                            out.write(chunk)
                            progress(offset)
            if offset!=row['size']:
                raise OSError('Incomplete download')
            if not verified(temp,row,check):
                temp.unlink(missing_ok=True)
                raise ValueError('ファイルのSHA-256が一致しません。再試行してください。')
            check()
            os.replace(temp,target)
            return
        except (OSError,http.client.HTTPException) as exc:
            if attempt==2:
                if getattr(exc,'winerror',0) in (12037,12038,12045,12175):
                    raise ValueError('配布先の証明書を確認できません。PCの日時とWindowsの証明書更新を確認し、再開してください。') from exc
                code=getattr(exc,'code',None) or getattr(exc,'winerror',None)
                clue=f'（{code}）' if code else ''
                raise ValueError(f'{row["file"]} の取得に失敗しました{clue}。接続と空き容量を確認し、再開してください。') from exc
            time.sleep(1+attempt)


def fingerprint(path):
    s=path.stat()
    return (s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns)


def verified(path,row,check):
    try:
        if not path.is_file() or path.stat().st_size!=row['size']:
            return False
        h=hashlib.sha256()
        with path.open('rb') as f:
            while block:=f.read(BLOCK):
                check()
                h.update(block)
        return h.hexdigest()==row['sha']
    except OSError:
        return False


def extract(zip_path, folder, allowed, check):
    # Use fixed destination names, never archive member paths.
    with zipfile.ZipFile(zip_path) as archive:
        for info in archive.infolist():
            check()
            name=info.filename.rsplit('/',1)[-1]
            if name not in allowed or info.is_dir():
                continue
            if info.file_size!=allowed[name]['size']:
                raise ValueError('エンジンの展開サイズが一致しません。')
            with archive.open(info) as src,(folder/name).open('wb') as dest:
                while chunk:=src.read(BLOCK):
                    check()
                    dest.write(chunk)


def binaries(device):
    return {k:v for k,v in MANIFEST['engines'][device].items() if k.endswith(('.exe','.dll'))}


def engine_ok(path, device, check):
    if not (path/'sd-cli.exe').is_file() or not (path/'sd-server.exe').is_file():
        return False
    expected=binaries(device)
    # Avoid loading an unlisted backend from an unrelated sd.cpp build.
    if any(f.name not in expected for f in path.glob('*.dll')):
        return False
    return all(verified(path/name,row,check) for name,row in expected.items())
