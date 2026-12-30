"""Windows folder picker for the embedded Python, which has no Tk."""
import ctypes as c
from ctypes import wintypes as w

Callback=c.WINFUNCTYPE(c.c_int,w.HWND,w.UINT,w.LPARAM,w.LPARAM)
class BrowseInfo(c.Structure):
    _fields_=[('owner',w.HWND),('root',c.c_void_p),('display',w.LPWSTR),
              ('title',w.LPCWSTR),('flags',w.UINT),('callback',Callback),
              ('param',w.LPARAM),('image',c.c_int)]

def choose(title,initial=''):
    shell=c.WinDLL('shell32.dll',winmode=0x800)
    ole=c.WinDLL('ole32.dll',winmode=0x800)
    send=c.WinDLL('user32.dll',winmode=0x800).SendMessageW
    send.argtypes=[w.HWND,w.UINT,w.WPARAM,w.LPARAM]
    send.restype=w.LPARAM
    browse=shell.SHBrowseForFolderW
    browse.argtypes=[c.POINTER(BrowseInfo)]
    browse.restype=c.c_void_p
    getpath=shell.SHGetPathFromIDListW
    getpath.argtypes=[c.c_void_p,w.LPWSTR]
    getpath.restype=w.BOOL
    ole.CoTaskMemFree.argtypes=[c.c_void_p]
    ole.CoTaskMemFree.restype=None
    initial_path=c.create_unicode_buffer(str(initial))
    @Callback
    def init(hwnd,event,lp,data):
        if event==1 and initial:send(hwnd,0x467,1,c.addressof(initial_path))
        return 0
    info=BrowseInfo(None,None,None,title,0x51,init,0,0)
    if ole.CoInitializeEx(None,2)<0:raise ValueError('フォルダー選択を開始できません。')
    try:
        item=browse(c.byref(info))
        if not item:return ''
        try:
            path=c.create_unicode_buffer(260)
            if not getpath(item,path):raise ValueError('このフォルダーは選択できません。')
            return path.value
        finally:ole.CoTaskMemFree(item)
    finally:ole.CoUninitialize()
