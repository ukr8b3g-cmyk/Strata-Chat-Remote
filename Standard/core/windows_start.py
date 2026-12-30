"""Windows desktop entry points only. HTTP sessions stay in the ordinary Standard server."""
import msvcrt,subprocess,time
from .layout import HOME
from .desktop_tools import open_window

def shortcut():
    code=subprocess.run([str(HOME/'Strata Chat.exe'),'--shortcut'],cwd=HOME,
                        creationflags=subprocess.CREATE_NO_WINDOW,timeout=20).returncode
    if code==3:raise ValueError("同名のショートカットが別の場所を指しています。上書きしませんでした。")
    if code:raise ValueError("デスクトップに書き込めませんでした。")
    return dict(done=True)

def launch(factory,no_browser):
    folder=HOME/'data'
    folder.mkdir(exist_ok=True)
    portfile=folder/'desktop.port'
    with (folder/'desktop.lock').open('a+b') as lock:
        lock.seek(0)
        try:msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
        except OSError:
            for _ in range(100):
                try:
                    port=int(portfile.read_text('ascii'))
                    if 0<port<=65535:
                        if not no_browser:open_window('http://127.0.0.1:%d/'%port)
                        return
                except (ValueError,OSError):pass
                time.sleep(.08)
            raise RuntimeError('Standard is starting or closing')
        portfile.write_text('','ascii')
        try:
            with factory(folder) as server:
                server.desktop=True
                from .desktop_tools import preferences,tray,stop_tray
                if preferences(folder).get('tray'):
                    try:tray(server)
                    except (ValueError,OSError):pass
                try:
                    portfile.write_text(str(server.server_port),'ascii')
                    if not no_browser:open_window('http://'+server.address+'/')
                    server.serve_forever()
                finally:
                    stop_tray(server)
                    server.session.close()
        finally:portfile.write_text('','ascii')
