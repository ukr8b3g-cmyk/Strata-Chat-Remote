"""Window placement and notification icon for the dedicated Edge app."""
import ctypes as c
from ctypes import wintypes as w
import json
import sys
import winreg
from pathlib import Path
import threading
import time

u, shell = c.windll.user32, c.windll.shell32
P, U, I = c.c_void_p, w.UINT, c.c_int
callback = c.WINFUNCTYPE(c.c_ssize_t, P, U, c.c_size_t, c.c_ssize_t)


class Class(c.Structure):
    _fields_ = [('style', U), ('proc', callback), ('ce', I), ('we', I),
                ('instance', P), ('icon', P), ('cursor', P), ('bg', P),
                ('menu', w.LPCWSTR), ('name', w.LPCWSTR)]


class Icon(c.Structure):
    _fields_ = [('size', U), ('hwnd', P), ('id', U), ('flags', U),
                ('msg', U), ('icon', P), ('tip', c.c_wchar * 128),
                ('state', U), ('mask', U), ('info', c.c_wchar * 256),
                ('version', U), ('title', c.c_wchar * 64), ('infoflags', U),
                ('guid', c.c_byte * 16), ('balloon', P)]


class Placement(c.Structure):
    _fields_ = [('size', U), ('flags', U), ('show', U), ('min', w.POINT),
                ('max', w.POINT), ('rect', w.RECT)]


for fn in (u.FindWindowW, u.CreateWindowExW, u.LoadImageW, c.windll.kernel32.GetModuleHandleW):
    fn.restype = P
u.DefWindowProcW.restype = c.c_ssize_t
u.DefWindowProcW.argtypes = [P, U, c.c_size_t, c.c_ssize_t]
u.CreateWindowExW.argtypes = [U, w.LPCWSTR, w.LPCWSTR, U, I, I, I, I, P, P, P, P]
CLASS = 'StrataChatWindowManager49373'


RUN_NAME = "StrataChatRemote"
RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"


def login_command():
    root = Path(__file__).resolve().parent
    launcher = root / "StrataChat.exe"
    if launcher.is_file() and (root / "remote-package.txt").is_file():
        return f'"{launcher}"'
    return f'"{Path(sys.executable).with_name("pythonw.exe")}" -B -X utf8 "{root / "app.py"}"'


def login_state():
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as key:
            command, kind = winreg.QueryValueEx(key, RUN_NAME)
        # Do not claim or remove an entry created by another installation.
        return True if kind == winreg.REG_SZ and command == login_command() else None
    except FileNotFoundError:
        return False
    except OSError:
        return None


def set_login(enabled):
    if type(enabled) is not bool:
        raise ValueError("自動起動の設定を確認してください。")
    previous = login_state()
    if previous is None:
        raise ValueError("同名の登録またはアクセス制限があります。Windows のスタートアップを確認してください。")
    if previous == enabled:
        return
    command = login_command()
    if enabled and len(command.encode("utf-16-le")) > 520:
        raise ValueError("自動起動に使うパスが長すぎます。")
    try:
        with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE) as key:
            if enabled:
                winreg.SetValueEx(key, RUN_NAME, 0, winreg.REG_SZ, command)
            else:
                winreg.DeleteValue(key, RUN_NAME)
    except OSError as exc:
        raise ValueError("自動起動を変更できません。Windows のスタートアップ設定を確認してください。") from exc


def wake():
    hwnd = u.FindWindowW(CLASS, None)
    result = c.c_size_t()
    return bool(hwnd and u.SendMessageTimeoutW(P(hwnd), 0x8021, 0, 0, 2, 1200, c.byref(result)) and result.value)


class Desktop:
    def __init__(self, data, icon):
        self.path = data / 'window.json'
        self.icon = str(icon)
        self.prefs = dict(startup='remember', tray=False, closeTray=True)
        try:
            self.prefs.update(json.loads(self.path.read_text()))
        except (OSError, ValueError):
            pass
        self.lock = threading.Lock()
        self.hwnd = self.manager = None
        self.hidden = False
        self.ready = threading.Event()
        self.quitting = threading.Event()
        self.minimized = threading.Event()
        self.open_window = None
        self.opening_until = 0
        self.proc = callback(self.handle)
        threading.Thread(target=self.loop, daemon=True).start()

    def start(self, opener):
        self.open_window = opener
        self.ready.wait(3)
        if self.prefs['startup'] != 'tray' or not self.to_tray():
            self.restore()

    def to_tray(self):
        if self.hidden:
            return True
        if self.manager and hasattr(self, 'nid') and self.nid.icon and shell.Shell_NotifyIconW(0, c.byref(self.nid)):
            self.hidden = True
            return True
        return False

    def exit(self):
        self.quitting.set()
        self.remove()
        if self.hwnd and u.IsWindow(P(self.hwnd)):
            u.PostMessageW(P(self.hwnd), 0x10, 0, 0)

    def popup(self):
        u.CreatePopupMenu.restype = P
        menu = P(u.CreatePopupMenu())
        if not menu:
            return
        try:
            u.AppendMenuW(menu, 0, 1, '開く')
            u.AppendMenuW(menu, 0x800, 0, None)
            u.AppendMenuW(menu, 0, 2, '終了')
            pos = w.POINT()
            u.GetCursorPos(c.byref(pos))
            u.SetForegroundWindow(P(self.manager))
            action = u.TrackPopupMenu(menu, 0x102, pos.x, pos.y, 0, P(self.manager), None)
            u.PostMessageW(P(self.manager), 0, 0, 0)
            if action == 1:
                self.restore()
            elif action == 2:
                self.exit()
        finally:
            u.DestroyMenu(menu)

    def save(self, **changes):
        with self.lock:
            if all(self.prefs.get(k) == v for k, v in changes.items()):
                return
            self.prefs.update(changes)
            tmp = self.path.with_suffix('.tmp')
            tmp.write_text(json.dumps(self.prefs))
            tmp.replace(self.path)

    def attach(self, title):
        h = u.FindWindowW('Chrome_WidgetWin_1', title)
        if not h:
            return False
        if self.hwnd != h:
            self.hwnd = h
            self.opening_until = 0
            self.remove()
            pos = Placement(c.sizeof(Placement))
            if u.GetWindowPlacement(P(h), c.byref(pos)):
                if self.prefs.get('rect'):
                    pos.rect = w.RECT(*self.prefs['rect'])
                mode = self.prefs['startup']
                pos.flags = 0
                pos.show = 3 if mode == 'max' or (mode in ('remember','tray') and self.prefs.get('maximized')) else 1
                u.SetWindowPlacement(P(h), c.byref(pos))
        return True

    def alert_eco(self):
        # Do not expose the reminder text on the Windows lock screen.
        if self.hidden and hasattr(self,'nid'):
            info=Icon(c.sizeof(Icon),self.manager,1,16)
            info.title='Strata Chat'
            info.info='リマインダーの時刻です。Ecoで確認してください。'
            info.infoflags=1
            shell.Shell_NotifyIconW(1,c.byref(info))
        elif self.hwnd and u.IsWindow(P(self.hwnd)):
            u.FlashWindow(P(self.hwnd),True)

    def remove(self):
        if self.hidden:
            shell.Shell_NotifyIconW(2, c.byref(self.nid))
            self.hidden = False

    def handle(self, hwnd, msg, wp, lp):
        if msg == self.restart and self.hidden:
            if not shell.Shell_NotifyIconW(0, c.byref(self.nid)):
                self.restore()
        if msg == 0x8020 and lp == 0x205:
            self.popup()
            return 1
        if msg == 0x8021 or (msg == 0x8020 and lp in (0x202, 0x400, 0x401)):
            return int(self.restore())
        return u.DefWindowProcW(hwnd, msg, wp, lp)

    def restore(self):
        if self.quitting.is_set():
            return False
        if self.hwnd and u.IsWindow(P(self.hwnd)):
            h = P(self.hwnd)
            if self.hidden or u.IsIconic(h) or not u.IsWindowVisible(h):
                u.ShowWindow(h, 3 if self.prefs.get('maximized') else 9)
                if not u.IsWindowVisible(h):
                    u.ShowWindow(h, 5)  # SW_SHOW preserves the current placement.
            u.SetForegroundWindow(h)
            self.remove()
            return True
        if not self.open_window:
            return False
        if time.monotonic() >= self.opening_until:
            self.opening_until = time.monotonic() + 8
            try:
                self.open_window()
            except OSError:
                self.opening_until = 0
                return False
        return True

    def tick(self):
        h = P(self.hwnd)
        if not h or self.quitting.is_set():
            return
        if not u.IsWindow(h):
            self.hwnd = None
            if not self.prefs['closeTray'] or not self.to_tray():
                self.exit()
            return
        if self.hidden:
            # A minimized window can still be visible while SW_HIDE is queued.
            if u.IsWindowVisible(h) and not u.IsIconic(h):
                self.remove()
            return
        if u.IsIconic(h):
            if self.prefs['tray'] and self.to_tray():
                self.hidden = True
                u.ShowWindowAsync(h, 0)
            return
        pos = Placement(c.sizeof(Placement))
        if u.IsWindowVisible(h) and u.GetWindowPlacement(h, c.byref(pos)):
            r = pos.rect
            if r.right > r.left and r.bottom > r.top:
                self.save(rect=[r.left, r.top, r.right, r.bottom], maximized=bool(u.IsZoomed(h)))

    def loop(self):
        self.restart = u.RegisterWindowMessageW('TaskbarCreated')
        instance = c.windll.kernel32.GetModuleHandleW(None)
        wc = Class(0, self.proc, 0, 0, instance, None, None, None, None, CLASS)
        if not u.RegisterClassW(c.byref(wc)):
            return
        self.manager = u.CreateWindowExW(0, CLASS, CLASS, 0, 0, 0, 0, 0, None, None, instance, None)
        icon = u.LoadImageW(None, self.icon, 1, 16, 16, 0x10)
        self.nid = Icon(c.sizeof(Icon), self.manager, 1, 7, 0x8020, icon, 'Strata Chat Remote を開く')
        self.ready.set()
        msg = w.MSG()
        while True:
            while u.PeekMessageW(c.byref(msg), None, 0, 0, 1):
                u.DispatchMessageW(c.byref(msg))
            try:
                self.tick()
                h = P(self.hwnd)
                minimized = bool(self.hidden or (h and (u.IsIconic(h) or not u.IsWindowVisible(h))))
                if minimized != self.minimized.is_set():
                    if minimized:
                        self.minimized.set()
                    else:
                        self.minimized.clear()
            except OSError:
                pass
            u.MsgWaitForMultipleObjects(0, None, False, 200, 0x4ff)

