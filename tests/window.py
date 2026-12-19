import os, sys, time, tempfile, threading, subprocess
from pathlib import Path
sys.path.insert(0, os.environ.get('TEST_INSTALL_ROOT') or str(Path(__file__).resolve().parents[1]))
import app, desktop
from unittest.mock import patch
from desktop import u, P

def wait(check):
    for _ in range(100):
        if check():
            return
        time.sleep(.15)
    raise AssertionError('timeout: '+str(check))

with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    desktop.CLASS += 'Test' + str(os.getpid())
    app.DATA=Path(tmp)
    app.init()
    d=app.window=desktop.Desktop(app.DATA, app.ROOT/'StrataChat.ico')
    d.save(startup='max',tray=True)
    clear_header=threading.Event()
    class AlwaysVisible(app.Handler):
        def do_GET(self):
            if self.path == '/clear-header':
                clear_header.set()
                self.start('text/plain')
            elif self.path == '/studio.js':
                self.start('application/javascript')
                self.wfile.write((app.ROOT/'studio.js').read_bytes())
                self.wfile.write(b'''
;const checkHeader=setInterval(()=>{
 const canvas=$('bodySprite'),v=$('viewport').getBoundingClientRect(),r=canvas.getBoundingClientRect();
 if(!config?.desktop||r.width!==131||r.bottom>v.top||Math.abs(r.left+r.width/2-v.left-v.width/2)>1)return;
 if(canvas.getContext('2d').getImageData(256,200,1,1).data[3]){
  clearInterval(checkHeader);fetch('/clear-header');
 }
},100);
''')
            elif self.path == '/profile':
                self.start('text/html')
                self.wfile.write(b'<script src="/profile.js"></script>')
            elif self.path == '/profile.js':
                self.start('application/javascript')
                if os.environ.get('TEST_TEXT_AVATAR'):
                    self.wfile.write(b"location.replace('/');")
                else:
                    self.wfile.write(b'''if(!localStorage.prefs)localStorage.prefs=JSON.stringify({avatarWhen:'always'});location.replace('/');''')
            elif self.path == '/voice_talk.js' and os.environ.get('TEST_TEXT_AVATAR'):
                self.start('application/javascript')
                self.wfile.write((app.ROOT/'voice_talk.js').read_bytes())
                self.wfile.write(b'''
;const manualTest=setInterval(()=>{
 if(!config?.desktop)return;
 clearInterval(manualTest);
 if(opts.avatarWhen==='talk'&&!voiceTalk.active()&&$('avatarToggle').getAttribute('aria-pressed')==='false')
  $('avatarToggle').click();
},50);
''')
            else:
                super().do_GET()
    with app.Server(('127.0.0.1',0),AlwaysVisible) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        def opener():
            subprocess.Popen([os.environ['ProgramFiles(x86)']+r'\Microsoft\Edge\Application\msedge.exe',
                '--user-data-dir='+tmp+r'\Edge','--app=http://127.0.0.1:'+str(server.server_port)+'/profile',
                '--disable-backgrounding-occluded-windows','--disable-background-timer-throttling','--disable-features=CalculateNativeWinOcclusion','--disable-gpu','--no-first-run','--disable-background-mode'])
        d.open_window=opener
        def launch():
            assert desktop.wake()
            wait(lambda:d.hwnd)
            return P(d.hwnd)
        try:
            d.save(startup='tray',closeTray=True)
            d.start(opener)
            assert d.hidden and not d.hwnd
            d.save(startup='max')
            with patch.object(u,'TrackPopupMenu',return_value=1) as choose:
                u.PostMessageW(P(d.manager),0x8020,1,0x205)
                wait(lambda:d.hwnd)
                choose.assert_called_once()
            h=P(d.hwnd)
            wait(lambda:u.IsZoomed(h))
            wait(lambda:d.prefs.get('maximized'))
            wait(clear_header.is_set)
            def no_pet():
                assert not hasattr(d,'pet')
                assert not u.FindWindowW(desktop.CLASS+'Pet',None)
            no_pet()
            print('PASS centered 131px canvas, no independent avatar window')
            u.ShowWindow(h,0)
            assert not d.hidden and not u.IsIconic(h) and not u.IsWindowVisible(h)
            assert desktop.wake()
            wait(lambda:u.IsWindowVisible(h) and u.IsZoomed(h))
            u.ShowWindow(h,6)
            wait(lambda:d.hidden and not u.IsWindowVisible(h))
            time.sleep(.4)
            no_pet()
            assert desktop.wake()
            wait(lambda:not d.hidden and u.IsWindowVisible(h) and u.IsZoomed(h))
            d.save(startup='remember',tray=False)
            u.ShowWindow(h,9)
            u.MoveWindow(h,90,90,1000,680,1)
            wait(lambda:not d.prefs.get('maximized'))
            time.sleep(.5)
            bounds=d.prefs['rect']
            u.PostMessageW(h,16,0,0)
            wait(lambda:not d.hwnd and d.hidden)
            time.sleep(.6)
            no_pet()
            assert desktop.wake()
            wait(lambda:d.hwnd)
            h=P(d.hwnd)
            time.sleep(.8)
            assert not u.IsZoomed(h) and d.prefs['rect']==bounds,(bounds,d.prefs)
            u.ShowWindow(h,6)
            wait(lambda:u.IsIconic(h))
            time.sleep(.4)
            assert not d.hidden
            no_pet()
            assert desktop.wake()
            wait(lambda:not u.IsIconic(h))
            print('PASS tray, taskbar and close leave no avatar')
            action=os.environ.get('TEST_EXIT','close')
            if action=='button':
                app.dispatch('/exit',{})
            elif action=='tray':
                u.ShowWindow(h,6)
                d.save(tray=True)
                wait(lambda:d.hidden)
                with patch.object(u,'TrackPopupMenu',return_value=2) as choose:
                    u.PostMessageW(P(d.manager),0x8020,1,0x205)
                    wait(d.quitting.is_set)
                    choose.assert_called_once()
            else:
                d.save(closeTray=False)
                u.PostMessageW(h,16,0,0)
            wait(d.quitting.is_set)
            wait(lambda:not u.IsWindow(h))
            assert not d.hidden
            print('PASS startup tray, menu open, shortcut wake, maximize, tray and taskbar minimize, close to tray, reopen, placement, exit via',action,bounds)
        finally:
            if d.hwnd and u.IsWindow(P(d.hwnd)):
                u.PostMessageW(P(d.hwnd),16,0,0)
                wait(lambda:not u.IsWindow(P(d.hwnd)))
            server.shutdown()
            time.sleep(1)

