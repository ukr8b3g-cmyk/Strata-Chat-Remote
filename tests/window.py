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
    class AlwaysVisible(app.Handler):
        def do_GET(self):
            if self.path == '/profile':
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
                '--disable-gpu','--no-first-run','--disable-background-mode'])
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
            work=desktop.w.RECT()
            assert u.SystemParametersInfoW(48,0,desktop.c.byref(work),0)
            expected=((work.left+work.right-111)//2,work.top)
            # In always-on mode Edge must request the avatar before any audio.
            import pet as renderer
            tiles=set()
            for state in ('idle','listening','speaking-joy','speaking-surprise','hearing','waiting','muted'):
                for tick in range(440):
                    t=tick/20
                    tile=renderer.gesture(state,t,state=='listening' and t<1.12)
                    if tile is not None:tiles.add(tile)
            assert tiles=={3,*range(9,18)},tiles
            frames=[renderer.portrait(111,i,0,0,0) for i in range(18)]
            assert len(set(frames))==18 and all(len(b)==111*111*4 for b in frames)
            print('PASS 18 distinct portrait frames, all gestures reachable')
            wait(lambda:d.pet.seq[0] and d.pet.request[:2]==('plush','idle'))
            wait(lambda:d.pet.hwnd and u.IsWindowVisible(P(d.pet.hwnd)))
            assert d.pet.size==111 and d.pet.placement()==expected
            print('PASS idle portrait from Edge without mic or TTS', 'manual click' if os.environ.get('TEST_TEXT_AVATAR') else 'always')
            d.save(petPos=[53,806])
            assert d.pet.placement()==expected
            skin='plush'
            checks=[('listening',{1,2,3}),('hearing',{5}),('speaking',{8,9,10,19}),('waiting',{6,7}),('muted',{15})]
            for phase,poses in checks:
                app.dispatch('/pet',dict(skin=skin,phase=phase))
                time.sleep(.25)
                wait(lambda:d.pet.error or d.pet.last and d.pet.last[0]==skin and d.pet.last[1] in poses)
                assert not d.pet.error,d.pet.error
                assert u.IsWindowVisible(P(d.pet.hwnd))
            rect=desktop.w.RECT()
            assert u.GetWindowRect(P(d.pet.hwnd),desktop.c.byref(rect))
            assert (rect.left,rect.top)==expected and (rect.right-rect.left,rect.bottom-rect.top)==(111,111)
            print('PASS top-center initial portrait, new and legacy placement', expected)
            for face in ('joy','warm','shy','surprise','serious','calm','care','sad'):
                app.dispatch('/pet',dict(skin=skin,phase='speaking',face=face))
                wait(lambda:d.pet.animation.state==(skin,'speaking-'+face))
                assert not d.pet.error and u.IsWindowVisible(P(d.pet.hwnd))
            app.dispatch('/pet',dict(skin=skin,phase='speaking'))
            wait(lambda:d.pet.animation.state==(skin,'speaking'))
            print('Pet emotion sync OK')
            pet=P(d.pet.hwnd)
            assert u.SendMessageW(pet,0x84,0,0)==2
            app.dispatch('/pet',dict(skin='plush',phase='listening'))
            wait(lambda:d.pet.animation.state==('plush','listening'))
            def click_avatar():
                u.PostMessageW(pet,0xa1,2,0)
                time.sleep(.06)
                u.PostMessageW(pet,0x202,0,0)
            u.PostMessageW(pet,0xa4,2,0)
            wait(lambda:d.pet.slider and u.IsWindowVisible(P(d.pet.slider)))
            slider=P(d.pet.slider)
            bounds=desktop.w.RECT()
            for x,target in [(24,72),(198,640)]:
                u.SendMessageW(slider,0x201,1,x|(28<<16))
                u.SendMessageW(slider,0x202,0,x|(28<<16))
                wait(lambda:d.prefs.get('petSize')==target)
                wait(lambda:u.GetWindowRect(pet,desktop.c.byref(bounds)) and bounds.right-bounds.left==target)
                assert u.IsWindowVisible(slider) and not d.pet.error
            print('PASS avatar minimum 72, maximum 640')
            u.SendMessageW(slider,0x201,1,24|(28<<16))
            u.SendMessageW(slider,0x200,1,48|(28<<16))
            u.SendMessageW(slider,0x202,0,48|(28<<16))
            wait(lambda:d.prefs.get("petSize")==150)
            bounds=desktop.w.RECT()
            wait(lambda:u.GetWindowRect(pet,desktop.c.byref(bounds)) and bounds.right-bounds.left==150)
            monitors=[]
            @desktop.c.WINFUNCTYPE(desktop.I,P,P,desktop.c.POINTER(desktop.w.RECT),desktop.c.c_ssize_t)
            def monitor(h,dc,r,lp):
                monitors.append((r.contents.left,r.contents.top))
                return 1
            u.EnumDisplayMonitors(None,None,monitor,0)
            for x,y in monitors:
                pos=[x+110,y+115]
                u.SendMessageW(pet,0x231,0,0)
                assert u.SetWindowPos(pet,None,*pos,0,0,0x15)
                u.SendMessageW(pet,0x216,1,desktop.c.byref(bounds))
                u.SendMessageW(pet,0x232,0,0)
                wait(lambda:d.prefs.get('petPos')==pos)
                assert d.pet.placement()==tuple(pos)
                assert not u.IsWindowVisible(slider)
                app.dispatch('/pet',dict(skin='off',phase=''))
                wait(lambda:not u.IsWindowVisible(pet))
                app.dispatch('/pet',dict(skin='plush',phase='speaking',track='321000'))
                wait(lambda:u.IsWindowVisible(pet))
                assert u.GetWindowRect(pet,desktop.c.byref(bounds))
                assert [bounds.left,bounds.top]==pos and bounds.right-bounds.left==150
            print('PASS click slider size 150, WM_MOVING, remember monitors',monitors)
            u.SendMessageW(pet,0x231,0,0)
            assert u.SetWindowPos(pet,None,110,115,0,0,0x15)
            rect=desktop.w.RECT()
            u.SendMessageW(pet,0x216,1,desktop.c.byref(rect))
            u.SendMessageW(pet,0x232,0,0)
            wait(lambda:d.prefs.get('petPos')==[110,115])
            app.dispatch('/pet',dict(skin='off',phase=''))
            wait(lambda:not u.IsWindowVisible(pet))
            print('Pet OK: plush, phases, drag position, off')
            app.dispatch('/pet',dict(skin='plush',phase='idle'))
            wait(lambda:u.IsWindowVisible(pet))
            u.ShowWindow(h,0)
            assert not d.hidden and not u.IsIconic(h) and not u.IsWindowVisible(h)
            assert desktop.wake()
            wait(lambda:u.IsWindowVisible(h) and u.IsZoomed(h))
            u.ShowWindow(h,6)
            wait(lambda:d.hidden and not u.IsWindowVisible(h))
            time.sleep(.4)
            assert u.IsWindowVisible(pet)
            app.dispatch('/pet',dict(skin='plush',phase='idle',showMinimized=False))
            wait(lambda:not u.IsWindowVisible(pet))
            app.dispatch('/pet',dict(skin='plush',phase='listening',showMinimized=True))
            wait(lambda:u.IsWindowVisible(pet))
            app.dispatch('/pet',dict(skin='plush',phase='idle',showMinimized=False))
            wait(lambda:not u.IsWindowVisible(pet))
            app.dispatch('/pet',dict(skin='plush',phase='idle',showMinimized=True))
            wait(lambda:u.IsWindowVisible(pet))
            click_avatar()
            wait(lambda:not d.hidden and u.IsWindowVisible(h) and u.IsZoomed(h))
            wait(lambda:u.IsWindowVisible(pet))
            print('PASS tray avatar on/off, listening and restore')
            d.save(startup='remember',tray=False)
            u.ShowWindow(h,9)
            u.MoveWindow(h,90,90,1000,680,1)
            wait(lambda:not d.prefs.get('maximized'))
            time.sleep(.5)
            bounds=d.prefs['rect']
            u.PostMessageW(h,16,0,0)
            wait(lambda:not d.hwnd and d.hidden)
            time.sleep(.6)
            wait(lambda:u.IsWindowVisible(pet))
            click_avatar()
            wait(lambda:d.hwnd)
            h=P(d.hwnd)
            time.sleep(.8)
            assert not u.IsZoomed(h) and d.prefs['rect']==bounds,(bounds,d.prefs)
            u.ShowWindow(h,6)
            wait(lambda:u.IsIconic(h))
            time.sleep(.4)
            assert not d.hidden
            assert u.IsWindowVisible(pet)
            click_avatar()
            wait(lambda:not u.IsIconic(h))
            previous=d.pet.size
            u.PostMessageW(pet,0xa4,2,0)
            wait(lambda:u.IsWindowVisible(slider))
            for msg in (0x201,0x202):
                u.SendMessageW(slider,msg,0,318|(28<<16))
            wait(lambda:d.pet.dismissed.is_set() and not u.IsWindowVisible(pet))
            assert not u.IsWindowVisible(slider) and previous==d.pet.size
            app.dispatch('/pet',dict(skin='plush',phase='speaking'))
            time.sleep(.35)
            assert not u.IsWindowVisible(pet)
            app.dispatch('/pet',dict(skin='plush',phase='idle',reveal=True))
            wait(lambda:u.IsWindowVisible(pet))
            print('PASS avatar click to restore tray, closed-to-tray and taskbar, right-click hide and reveal')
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

