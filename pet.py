"""A non-activating, alpha-blended desktop companion for voice sessions."""
import ctypes as c
from ctypes import wintypes as w
from functools import lru_cache
from pathlib import Path
import math
import re
import struct
import time
import threading

P = c.c_void_p
u, g = c.windll.user32, c.windll.gdi32
for fn in (g.CreateCompatibleDC, g.CreateDIBSection, g.SelectObject):
    fn.restype = P
SIZE = 131
u.MonitorFromRect.restype = P
SHEETS = {"plush": ("pet-beret.png", 5, 4), "full": ("avatar-full.png", 4, 5)}

@lru_cache(maxsize=1)
def full_sheet():
    from PIL import Image
    with Image.open(Path(__file__).with_name("avatar-full.png")) as sheet:
        return sheet.convert("RGBA")

@lru_cache(maxsize=12)
def full_frame(size, tile):
    from PIL import Image
    x,y = tile%4*512,tile//4*512
    img = full_sheet().crop((x,y,x+512,y+512))
    return img.resize((size,size),Image.Resampling.LANCZOS).convert("RGBa").tobytes("raw","BGRa")

@lru_cache(maxsize=12)
def thinking_sprite(size, tile, beat):
    from PIL import Image, ImageDraw
    bg,mask=backdrop(size)
    frame=bg.copy()
    x,y=tile%4*512,tile//4*512
    pose=full_sheet().crop((x+42,y,x+470,y+428))
    frame.alpha_composite(pose.resize((size,size),Image.Resampling.LANCZOS))
    draw=ImageDraw.Draw(frame)
    for i in range(3):
        cx,cy,r=size*(.42+.08*i),size*.9,size*(.026 if i==beat else .015)
        draw.ellipse((cx-r,cy-r,cx+r,cy+r),fill="#86efd4" if i==beat else "#416261")
    frame.putalpha(mask)
    return frame.convert("RGBa").tobytes("raw","BGRa")

def full_pose(phase,t,lip,greeting):
    if phase in ("waiting","preparing"):
        return cycle(((280,16),(240,17),(750,18),(430,16),(240,17),(900,18),(480,19)),t)
    if phase.startswith("speaking"):
        if not lip:return 2 if t%4.2>4.06 else 4
        if phase=="speaking-joy" and t%4<.65:return 12
        if phase=="speaking-surprise" and t<.5:return 13
        return 5 if lip in (3,5) else 6
    if phase in ("muted","paused"):return 15
    if greeting and t<.85:return 14
    if phase=="hearing":return cycle(((860,7),(520,0),(150,2),(860,8),(600,4)),t)
    return cycle(((1050,0),(900,1),(125,2),(800,3),(850,7),(680,4),(620,11),(900,0),(125,2),(680,9),(640,10)),t)



# Centers of the embroidered smile on the 418 px animation cells.
MOUTHS = [(262,265),(229,263),(278,263),(230,265),(230,265),(232,267),(260,263),(230,265),(241,281),
          (263,264),(262,264),(257,269),(291,254),(243,267),(243,263),(249,318),(274,262),(244,289)]

@lru_cache(maxsize=2)
def atlas(extra=False):
    from PIL import Image
    with Image.open(Path(__file__).with_name("avatar-gestures.png" if extra else "avatar.png")) as sheet:
        if sheet.size != (1254,1254):
            raise ValueError("アバター画像のサイズが違います。")
        return sheet.convert("RGBA")

@lru_cache(maxsize=36)
def layer(tile, lip, size):
    from PIL import Image, ImageDraw
    sheet = atlas(tile>=9)
    cell=tile%9
    x,y = cell%3*418,cell//3*418
    img = sheet.crop((x,y,x+418,y+403))
    if lip:
        draw=ImageDraw.Draw(img)
        x,y=MOUTHS[tile]
        y+=3
        w,h=((0,0),(12,5),(14,9),(15,15),(17,6),(11,14))[lip]
        draw.ellipse((x-w,y-h,x+w,y+h),fill="#743a33",outline="#45211b",width=2)
        draw.ellipse((x-w*.64,y+h*.20,x+w*.64,y+h*.76),fill="#d78178")
    return img.resize((size,size),Image.Resampling.LANCZOS)

@lru_cache(maxsize=3)
def backdrop(size):
    from PIL import Image, ImageDraw
    mask=Image.new("L",(size*3,size*3))
    ImageDraw.Draw(mask).ellipse((0,0,size*3-1,size*3-1),fill=255)
    return Image.new("RGBA",(size,size),"#102629"),mask.resize((size,size),Image.Resampling.LANCZOS)

@lru_cache(maxsize=48)
def portrait(size,tile,lip,tilt,lift):
    from PIL import Image
    bg,mask=backdrop(size)
    frame=bg.copy()
    # A small head turn pivots around the clasp. The shoulders follow less.
    pose=layer(tile,lip,size)
    if tilt:
        pivot=(size//2,int(size*.76))
        rotated=pose.rotate(tilt,resample=Image.Resampling.BILINEAR,center=pivot)
        pose=rotated
    frame.alpha_composite(pose,(0,lift+int(size*.025)))
    frame.putalpha(mask)
    return frame.convert("RGBa").tobytes("raw","BGRa")

# Additional poses use cells 9–17. Only use pre-open mouths outside playback.
def gesture(phase, elapsed, greeting=False):
    if greeting and elapsed<1.12:
        return (9,10,11,10,11,10,9)[int(elapsed*6.25)%7]
    if phase=="muted":
        return 17 if elapsed%9>1 else 3
    if phase=="hearing":
        t=elapsed%4.8
        if 1.08<t<1.52:return 15 if 1.16<t<1.40 else 3
    if phase in ("waiting","preparing") and .32<elapsed%4.6<3.25:return 12
    if phase in ("idle","listening"):
        t=elapsed%22
        if 3.3<t<4.1:return 16
        if 8<t<8.6:return 14
        if 13<t<13.9:return 12
        if phase=="idle" and 18<t<20.8:return 17
    if phase=="speaking-joy" and elapsed%4<1.3:return 14
    if phase=="speaking-surprise" and elapsed<.48:return 13
    if phase=="speaking-warm" and .8<elapsed%5<1.45:return 16
    return None


def motion(phase,frame,now,track,at,rate,start,elapsed=0,greeting=False):
    speaking=phase.startswith("speaking")
    mood=phase[9:] if speaking else ""
    beat=now%5.3
    blink=beat<.14 or 3.2<beat<3.33
    tile=1
    if phase=="muted" or blink:tile=3
    elif phase in ("waiting","preparing"):tile=0 if beat<2.4 else 2
    elif phase=="hearing":tile=6 if beat<2.8 else 1
    elif mood in ("care","sad","shy") or frame==14:tile=8
    elif mood=="joy" or frame in (11,12,13):tile=4
    elif mood=="surprise":tile=7
    elif mood=="serious":tile=5
    elif not speaking and frame in (4,18):tile=0
    elif not speaking and frame in (2,5):tile=6
    extra=gesture(phase,elapsed,greeting)
    if extra is not None:tile=extra
    index=int((at+max(0,now-start)*rate)*25)
    lip=int(track[index]) if speaking and 0<=index<len(track) else 0
    tilt=round((2.7 if phase=="hearing" else 1.4)*math.sin(now*1.55)+(.8*math.sin(now*3.3) if speaking else 0))
    lift=round(1.4*math.sin(now*2)+(.7*math.sin(now*5.1) if speaking else 0))
    if tile==13 and not lip:tile=7
    if tile==15:lift+=3
    return tile,lip,tilt,lift


# Times in milliseconds. Hold the listening and thinking poses long enough to
# read them. The last row of the atlas includes the supplied portrait and blink.
HELLO = ((140, 16), (120, 1), (210, 2), (160, 3), (220, 2), (140, 1), (220, 11))
IDLE = ((1540, 16), (120, 17), (1200, 16), (540, 18), (900, 16), (140, 17),
        (2000, 16), (650, 4), (980, 16), (120, 17), (1500, 16), (520, 11))
HEAR = ((180, 4), (820, 5), (350, 4), (700, 16), (130, 17), (600, 16))
THINK = ((330, 18), (820, 6), (400, 7), (650, 6), (230, 4))
SPEAK = ((110, 19), (90, 16), (130, 19), (100, 16), (135, 8), (165, 9),
         (120, 10), (100, 9), (110, 0), (140, 8), (125, 0), (125, 19),
         (90, 16), (125, 19), (140, 17), (150, 9), (125, 8), (100, 0))
CHEER = ((140, 12), (440, 13), (120, 12), (250, 11), (320, 14), (160, 11))


def cycle(sequence, t):
    ms = (1000 * t) % sum(duration for duration, _ in sequence)
    for duration, frame in sequence:
        if ms < duration:
            return frame
        ms -= duration
    return sequence[-1][1]


def pose(skin, phase, t):
    if phase == "cheer":
        # Parabolic arc with anticipation, landing and bow.
        u = max(0, min(1, (t - .14) / .44))
        return cycle(CHEER, t), round(-4 * 26 * u * (1 - u))
    if phase == "hello":
        return cycle(HELLO, t), round(-4 * math.sin(math.pi * t / 1.21))
    if phase.startswith("speaking-"):
        mood = phase[9:]
        if mood == "joy":
            return cycle(((220, 11), (150, 9), (180, 10), (170, 19), (110, 16)), t), round(-6 * abs(math.sin(5 * t)))
        if mood == "surprise" and t < .55:
            return (7 if t < .32 else 8), round(-9 * math.sin(t * math.pi / .55))
        if mood in ("care", "sad", "calm", "serious"):
            return cycle(((220, 17 if mood in ("care", "sad") else 16), (200, 19), (120, 8), (160, 16)), t), round(math.sin(3 * t))
        if mood in ("warm", "shy"):
            return cycle(((300, 4 if mood == "warm" else 17), (210, 9), (160, 19), (180, 16)), t), round(2 * math.sin(4 * t))
        phase = "speaking"
    if phase == "speaking":
        return cycle(SPEAK, t), round(-1.5 + 1.5 * math.cos(10 * t))
    if phase in ("waiting", "preparing"):
        return cycle(THINK, t), round(-2 + 2 * math.cos(3.4 * t))
    if phase == "muted":
        return (17 if t < .18 else 15), round(math.sin(t * 2))
    if phase == "paused":
        return 16, 0
    if phase == "hearing":
        return cycle(HEAR, t), round(-2 + 2 * math.cos(5 * t))
    if phase == "recovery":
        return 14, 0
    return cycle(IDLE, t), round(1.4 * math.sin(2.4 * t))


class Animation:
    """Time each action from its entry, independent of network heartbeats."""
    def __init__(self):
        self.state = None
        self.start = 0
        self.action = None

    def play(self, action, now):
        self.action = (action, now)

    def current(self, skin, phase, now):
        if self.state != (skin, phase):
            previous = self.state
            self.state = (skin, phase)
            self.start = now
            self.action = None
            if skin in SHEETS and phase == "listening" and (
                    not previous or previous[0] != skin or previous[1] in ("idle", "paused")):
                self.play("hello", now)
        if self.action:
            action, when = self.action
            duration = sum(ms for ms, _ in (CHEER if action == "cheer" else HELLO))
            if (now - when) * 1000 < duration:
                return pose(skin, action, now - when)
            self.action = None
            self.start = now
        return pose(skin, phase, now - self.start)


def paint(hwnd, pos, pixels, size, height=None):
    height=height or size
    dc = P(g.CreateCompatibleDC(None))
    bits = P()
    header = struct.pack('<IiiHHIIiiII', 40, size, -height, 1, 32, 0, len(pixels), 0, 0, 0, 0)
    bitmap = P(g.CreateDIBSection(dc, header, 0, c.byref(bits), None, 0))
    try:
        if not bitmap or not bits:
            raise c.WinError()
        old = P(g.SelectObject(dc, bitmap))
        try:
            c.memmove(bits, pixels, len(pixels))
            blend = c.c_uint32(0x01ff0000)  # source alpha, full opacity
            if not u.UpdateLayeredWindow(hwnd, None, c.byref(w.POINT(*pos)),
                                          c.byref(w.SIZE(size, height)), dc,
                                          c.byref(w.POINT()), 0, c.byref(blend), 2):
                raise c.WinError()
        finally:
            g.SelectObject(dc, old)
    finally:
        if bitmap:
            g.DeleteObject(bitmap)
        g.DeleteDC(dc)


class Pet:
    def __init__(self, owner, callback):
        self.size=owner.prefs.get("petSize",SIZE)
        if type(self.size) is not int or not 72<=self.size<=640:
            self.size=SIZE
        self.size=min(self.size,300)
        self.full=False
        self.reflow=False
        self.pending={}
        self.moving=False
        self.show_minimized=True
        self.dismissed=threading.Event()
        self.menu_changed=threading.Event()
        self.header_rect=None
        self.menu_style=None
        self.style="small"
        self.drag_full=False
        if owner.prefs.get("petDismissed"):
            self.dismissed.set()
        self.hide_pressed=False
        self.slider=None
        self.until=0
        self.drag_size=False
        self.options = (SIZE,True,"",0,1,0)
        self.z = None
        self.seq = (0,0)
        self.owner = owner
        self.animation = Animation()
        self.proc = callback(self.handle)
        self.request = ("off", "", 0)
        self.hwnd = None
        self.last = None
        self.error = ""

    def register(self, cls, instance, name):
        self.name, self.instance = name, instance
        wc = cls(0, self.proc, 0, 0, instance, None, None, None, None, name)
        u.RegisterClassW(c.byref(wc))

    def size_for(self,full):
        if full in self.pending:return self.pending[full]
        if full==self.full:return self.size
        value=self.owner.prefs.get("fullPetSize" if full else "petSize")
        return min(value,640 if full else 300) if type(value) is int and 72<=value<=640 else (320 if full else SIZE)

    def update(self, args):
        skin, phase = args.get("skin"), args.get("phase")
        if skin not in ("off", *SHEETS) or phase not in (
                "", "idle", "paused", "listening", "hearing", "preparing", "speaking", "waiting", "muted", "recovery"):
            raise ValueError("ペットの表示設定を確認してください。")
        face = args.get("face")
        if phase == "speaking" and face in ("joy", "surprise", "care", "sad", "warm", "shy", "serious", "calm"):
            phase += "-" + face
        seq=(args.get("epoch",0),args.get("seq",0))
        if seq[0] and seq<=self.seq:
            return {"ok":True}
        self.seq=seq
        if args.get("style") in ("small","full") and not self.menu_style:
            self.style=args["style"]
        size=self.size
        track=args.get("track","")
        if not re.fullmatch("[0-5]{0,6000}",track):
            raise ValueError("アバターの再生情報が不正です。")
        now=time.monotonic()
        self.options=(size,args.get("top",True),track,float(args.get("position",0)),float(args.get("rate",1)),now)
        if args.get("reveal") is True and self.dismissed.is_set():
            self.owner.save(petDismissed=False)
            self.dismissed.clear()
        self.show_minimized = args.get("showMinimized", True) is True
        self.request = (skin, phase, now + 30)
        return {"ok": not self.error,"size":self.size_for(skin=="full")}

    def bounds(self, x, y, size):
        class Info(c.Structure):
            _fields_=[("cb",w.DWORD),("monitor",w.RECT),("work",w.RECT),("flags",w.DWORD)]
        info=Info()
        info.cb=c.sizeof(info)
        box=w.RECT(x,y,x+size,y+size)
        monitor=u.MonitorFromRect(c.byref(box),2)
        if monitor and u.GetMonitorInfoW(P(monitor),c.byref(info)):
            return info.work
        r=w.RECT()
        u.SystemParametersInfoW(48,0,c.byref(r),0)
        return r

    @staticmethod
    def layout(r, size, full, saved=None):
        width,height=r.right-r.left,r.bottom-r.top
        pad=min(12,max(0,(min(width,height)-72)//2)) if full else 0
        size=max(1,min(size,width-2*pad,height-2*pad))
        if not full:
            gap=min(40,round(height*.035),height-size)
            return ((r.left+r.right-size)//2,r.top+gap),size
        x,y=saved or (r.right-pad-size,r.top+round(height*.18))
        return (max(r.left+pad,min(x,r.right-pad-size)),
                max(r.top+pad,min(y,r.bottom-pad-size))),size

    def dismiss(self):
        if self.slider:
            u.ShowWindow(P(self.slider),0)
        self.until=0
        self.drag_size=False
        self.hide_pressed=False

    def resize(self, value, persist=True):
        value=max(72,min(int(value),640 if self.full else 300))
        if self.size!=value:
            portrait.cache_clear()
            layer.cache_clear()
        self.size=value
        if self.last:
            self.position=self.placement()
        if persist:
            self.owner.save(**{"fullPetSize" if self.full else "petSize":value})

    def slider_pixels(self,preview=None):
        from PIL import Image, ImageDraw, ImageFont
        img=Image.new("RGBA",(368,158))
        draw=ImageDraw.Draw(img)
        draw.rounded_rectangle((0,0,367,157),16,fill="#182029",outline="#43545d")
        small=preview if preview and not self.drag_full else self.size_for(False)
        x=24+round((small-72)*174/228)
        draw.rounded_rectangle((24,25,198,31),3,fill="#43545d")
        draw.rounded_rectangle((24,25,x,31),3,fill="#79e2c6")
        draw.ellipse((x-9,19,x+9,37),fill="#87efd4")
        try:
            font=ImageFont.truetype("segoeui.ttf",15)
        except OSError:
            font=ImageFont.load_default()
        draw.text((213,25),str(small)+" px",anchor="lm",font=font,fill="#f5fafa")
        draw.rounded_rectangle((277,9,357,46),10,fill="#30464d",outline="#52666c")
        try:
            font=ImageFont.truetype("meiryo.ttc",14)
            large=preview if preview and self.drag_full else self.size_for(True)
            x=24+round((large-72)*174/568)
            draw.rounded_rectangle((24,66,198,72),3,fill="#43545d")
            draw.rounded_rectangle((24,66,x,72),3,fill="#79e2c6")
            draw.ellipse((x-9,60,x+9,78),fill="#87efd4")
            draw.text((213,69),str(large)+" px",anchor="lm",font=font,fill="#f5fafa")
            draw.text((317,69),"全身",anchor="mm",font=font,fill="#edfaf7")
            draw.text((18,89),"音声会話中の姿　　サイズ調整：上段は丸型、下段は全身",font=ImageFont.truetype("meiryo.ttc",12),fill="#b9c9d3")
            for left,right,mode,label in [(12,179,"small","丸型"),(189,355,"full","全身")]:
                chosen=self.style==mode
                draw.rounded_rectangle((left,111,right,146),9,fill="#79e2c6" if chosen else "#30464d")
                draw.text(((left+right)//2,128),label,anchor="mm",font=font,fill="#102629" if chosen else "#edfaf7")
            draw.text((317,27),"非表示",anchor="mm",font=font,fill="#edfaf7")
        except OSError:
            draw.text((317,27),"Hide",anchor="mm",font=font,fill="#edfaf7")
        return img.convert("RGBa").tobytes("raw","BGRa")

    def toggle(self):
        if self.until:
            self.dismiss()
            return
        if not self.slider:
            self.slider=u.CreateWindowExW(0x08080088,self.name,"Strata Chat Avatar Size",
                0x80000000,0,0,368,158,self.hwnd,None,self.instance,None)
            if not self.slider:
                return
        x,y=self.position
        r=self.bounds(x,y,self.draw_size)
        sx=max(r.left,min(x+self.draw_size//2-184,r.right-368))
        sy=y+self.draw_size+6
        if sy>r.bottom-158:
            sy=max(r.top,y-164)
        self.anchor=(sx,sy)
        self.until=time.monotonic()+6
        paint(P(self.slider),self.anchor,self.slider_pixels(),368,158)
        u.ShowWindow(P(self.slider),4)

    def slide(self, hwnd, msg, wp, lp):
        if msg==0x84:
            return 1
        x=c.c_short(lp & 65535).value
        y=c.c_short((lp >> 16) & 65535).value
        on_hide=277<=x<=357 and 9<=y<=46
        if msg==0x201 and y>=89:
            if 111<=y<=146:
                mode="small" if 12<=x<=179 else "full" if 189<=x<=355 else None
                if mode:
                    self.style=self.menu_style=mode
                    self.menu_changed.set()
                    self.dismiss()
            return 0
        if msg==0x201 and x>215:
            if on_hide:
                self.hide_pressed=True
                u.SetCapture(P(hwnd))
            return 0
        if msg==0x202 and self.hide_pressed:
            self.hide_pressed=False
            u.ReleaseCapture()
            if on_hide:
                self.dismissed.set()
                self.menu_changed.set()
                self.hide()
                try:
                    self.owner.save(petDismissed=True)
                except OSError:
                    pass
            return 0
        if msg==0x201:
            self.drag_full=y>=49
            self.drag_size=True
            u.SetCapture(P(hwnd))
        if msg in (0x201,0x200,0x202) and self.drag_size:
            self.until=time.monotonic()+5
            final=msg==0x202
            limit=640 if self.drag_full else 300
            value=max(72,min(limit,72+round((x-24)*(limit-72)/174)))
            if self.drag_full==self.full:
                self.resize(value,final)
            elif final:
                self.owner.save(**{"fullPetSize" if self.drag_full else "petSize":value})
            paint(P(hwnd),self.anchor,self.slider_pixels(None if final else value),368,158)
            if final:
                self.drag_size=False
                u.ReleaseCapture()
            return 0
        if msg==0x215:
            self.hide_pressed=False
            self.drag_size=False
        if msg==0x10:
            self.dismiss()
            return 0
        return u.DefWindowProcW(hwnd,msg,wp,lp)

    def handle(self, hwnd, msg, wp, lp):
        if self.slider and hwnd==self.slider:
            return self.slide(hwnd,msg,wp,lp)
        if msg in (0x7e,0x1a,0x2e0):  # display, work area or DPI changed
            self.reflow=True
        if msg == 0x84:
            return 2
        if msg == 0xa4 and wp == 2 and self.last:  # WM_NCRBUTTONDOWN
            self.toggle()
            return 0
        if msg == 0xa1 and wp == 2 and self.request[0] in SHEETS:
            if self.drag_size:
                self.dismiss()
            if not self.full:
                self.dismiss()
                self.owner.restore()
                return 0
            self.dragged = False
            result = u.DefWindowProcW(hwnd, msg, wp, lp)
            if not self.dragged and self.last:
                self.dismiss()
                self.owner.restore()
            return result
        if msg == 0x231:  # WM_ENTERSIZEMOVE
            self.moving=True
        if msg == 0x216:  # WM_MOVING
            self.moving=True
            self.dragged = True
            self.dismiss()
        if msg == 0x232:  # WM_EXITSIZEMOVE
            self.moving=False
            if not getattr(self, "dragged", True):
                return 0
            r = w.RECT()
            if u.GetWindowRect(P(hwnd), c.byref(r)):
                if self.full:
                    area=self.bounds(r.left,r.top,self.draw_size)
                    self.position,self.draw_size=self.layout(area,self.size,True,(r.left,r.top))
                    try:
                        self.owner.save(fullPetPos=list(self.position))
                    except OSError:
                        pass
                else:
                    self.position=self.placement()
                self.last=("drag",-1,0)
            return 0
        if msg == 0x10:
            self.request = ("off", "", 0)
            return 0
        return u.DefWindowProcW(hwnd, msg, wp, lp)

    def placement(self):
        saved=self.owner.prefs.get("fullPetPos") if self.full else None
        if isinstance(saved,list) and len(saved)==2 and all(type(v) is int for v in saved):
            # Anchor to the original monitor even when the sprite grows across a seam.
            r=self.bounds(*saved,1)
        else:
            saved=None
            r=w.RECT()
            u.SystemParametersInfoW(48,0,c.byref(r),0)
        pos,self.draw_size=self.layout(r,self.size,self.full,saved)
        return pos

    def track_header(self, hwnd):
        # Send changes through the existing menu notification, not a new polling loop.
        rect=None
        if hwnd and not self.full and not u.IsIconic(P(hwnd)):
            origin=w.POINT()
            client=w.RECT()
            if u.GetClientRect(P(hwnd),c.byref(client)) and client.right and u.ClientToScreen(P(hwnd),c.byref(origin)):
                x,y=self.position
                rect=(x-origin.x,y-origin.y,self.draw_size,client.right)
        if rect!=self.header_rect:
            self.header_rect=rect
            self.menu_changed.set()

    def hide(self):
        self.track_header(None)
        self.dismiss()
        if self.hwnd:
            u.ShowWindow(P(self.hwnd), 0)
        self.last = None
        full_frame.cache_clear()
        thinking_sprite.cache_clear()
        portrait.cache_clear()
        layer.cache_clear()

    def tick(self):
        if self.moving:
            return
        skin, phase, expires = self.request
        full=skin=="full"
        if full!=self.full:
            if self.drag_size:u.ReleaseCapture()
            self.hide()
            self.size=self.size_for(full)
            self.full=full
        for mode in list(self.pending):
            value=self.pending.pop(mode)
            if mode==full:self.resize(value)
            else:self.owner.save(**{"fullPetSize" if mode else "petSize":value})
        if self.until and not self.drag_size and time.monotonic()>=self.until:
            self.dismiss()
        now = time.monotonic()
        # Idle belongs to the main window. It needs no audio heartbeat, even
        # when Edge throttles a covered chat on a different monitor.
        h = self.owner.hwnd
        expired = phase != "idle" and now >= expires
        hidden = not self.show_minimized and self.owner.minimized.is_set()
        if skin == "off" or self.dismissed.is_set() or not (h or self.owner.hidden) or expired or hidden or self.owner.quitting.is_set():
            if self.last:
                self.hide()
            self.error = ""
            return
        try:
            if not self.hwnd:
                # WS_EX_NOACTIVATE | LAYERED | TOOLWINDOW | TOPMOST, WS_POPUP
                self.hwnd = u.CreateWindowExW(0x08080088, self.name, "Strata Chat Pet",
                                               0x80000000, 0, 0, SIZE, SIZE,
                                               None, None, self.instance, None)
                if not self.hwnd:
                    raise c.WinError()
            if not self.last:
                self.position = self.placement()
                self.animation = Animation()
            if self.reflow:
                self.reflow=False
                self.dismiss()
                self.position=self.placement()
                self.last=("layout",-1,0)
            self.track_header(h)
            frame, dy = self.animation.current(skin, phase, now)
            _,top,*timing=self.options
            size=self.draw_size
            if self.z!=top:
                u.SetWindowPos(P(self.hwnd),P(-1 if top else -2),0,0,0,0,0x13)
                self.z=top
            state=motion(phase,frame,now,*timing,now-self.animation.start,bool(self.animation.action and self.animation.action[0]=="hello"))
            if full:
                state=(full_pose(phase,now-self.animation.start,state[1],bool(self.animation.action)),)
            renderer=full_frame if full else portrait
            if not full and phase in ("waiting","preparing"):
                elapsed=now-self.animation.start
                state=(full_pose(phase,elapsed,0,False),int(elapsed*5)%3)
                renderer=thinking_sprite
            if self.last and self.last[2:]==(size,state):
                self.last=(skin,frame,size,state)
                return
            x,y=self.position
            paint(P(self.hwnd),(x,y),renderer(size,*state),size)
            if not self.last:
                u.ShowWindow(P(self.hwnd),4)
            self.last=(skin,frame,size,state)
            self.error = ""
        except (OSError, ImportError, ValueError) as exc:
            self.error = str(exc)
            self.hide()
            self.request = ("off", "", 0)

