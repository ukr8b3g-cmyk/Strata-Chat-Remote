"""Session-local mailbox. The browser starts the sender only after a user gesture."""
import ctypes as ct
import json
import threading

_lock = threading.Lock()
_size = 262144
_name = r'Local\StrataChatRemote.Edge.v1'


def _exchange(p, op, key):
    state = ct.c_int32.from_address(p)
    token = ct.string_at(p + 4, 16).hex()
    if op != 'accept' and key != token:
        return {'ended': True}
    if op == 'stop':
        state.value = -2
        return {'ended': True}
    n = state.value
    if n == -2:
        return {'ended': True}
    if op == 'check':
        return {'alive': True}
    if op == 'refresh' and n == 0:
        state.value = -1
        return {'pending': True}
    if not 0 < n <= _size - 20 or (op == 'accept' and key):
        return {'pending': True}
    try:
        page = json.loads(ct.string_at(p + 20, n))
        if not isinstance(page, dict) or not isinstance(page.get('text'), str):
            raise ValueError('ページの形式が不正です。')
    except Exception:
        state.value = -2
        raise
    state.value = -2 if page.get('selected') else 0
    return {'page': page, 'key': token}


def receive(args):
    op = args.get('op')
    if op not in ('accept','refresh','check','stop','poll'):
        raise ValueError('受信方法を確認してください。')
    k = ct.WinDLL('kernel32', use_last_error=True)
    k.OpenFileMappingW.restype = k.MapViewOfFile.restype = ct.c_void_p
    with _lock:
        h = k.OpenFileMappingW(6, False, _name)
        if not h:
            return {'pending': True} if op == 'accept' else {'ended': True}
        try:
            p = k.MapViewOfFile(ct.c_void_p(h), 6, 0, 0, _size)
            if not p:
                raise ValueError('Edge から受信できませんでした。')
            try:
                return _exchange(p, op, args.get('key'))
            finally:
                k.UnmapViewOfFile(ct.c_void_p(p))
        finally:
            k.CloseHandle(ct.c_void_p(h))
