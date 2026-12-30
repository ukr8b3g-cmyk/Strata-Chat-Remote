"""Standalone 48 kHz WORLD renderer. All audio is piped, never cached on disk."""
import base64, io, json, math, os, re, struct, subprocess as sp, sys, unicodedata, wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import array
import contextlib
from optional.creation import assets
from optional.creation.song_reading import readings, alternate, articulate
from adapters import haas, irodori, pcm
from core.config import TTS, ASR, MODELS, VOICES
assets.activate("numpy")
import numpy as np
FFMPEG=assets.ffmpeg()


ROOT = Path(__file__).resolve().parent
WORLD = ROOT / 'native/sing-live.exe'
fs=48000
chords={'C':[0,4,7],'Dm':[2,5,9],'Em':[4,7,11],'F':[5,9,12],'G':[7,11,14],'Am':[9,12,16],'G7':[7,11,14,17]}
scale=[0,2,4,5,7,9,11,12]
def ease(x):
 x=np.clip(x,0,1);return x*x*(3-2*x)
# WORLD renders fixed 3.75 s blocks. Fit each phrase before synthesis.
BLOCK = 180000
def phrase_samples(count):
 if count==3:return 10*fs//3
 if count==8:return BLOCK
 raise ValueError("歌詞は3行か8行にしてください。")
def delay(a,s):
 n=int(s*fs);return np.pad(a[:-n],(n,0))
def filter_audio(x,freq):
 args=[FFMPEG,'-v','error','-f','f32le','-ar','48000','-ac','1','-i','-','-af',f'highpass=f=95,lowpass=f={freq},acompressor=threshold=0.14:ratio=2.6:attack=6:release=95','-f','f32le','-']
 return np.frombuffer(sp.run(args,input=x.astype('<f4').tobytes(),capture_output=True,creationflags=sp.CREATE_NO_WINDOW,check=True).stdout,'<f4').astype(float)
def loud(x):
 log=sp.run([FFMPEG,'-f','f32le','-ar','48000','-ac','2','-i','-','-af','ebur128=peak=true','-f','null','-'],input=x.astype('<f4').tobytes(),capture_output=True,creationflags=sp.CREATE_NO_WINDOW).stderr.decode(errors='ignore')
 return float(log.split('Integrated loudness:')[-1].split('I:')[1].split()[0])
def norm(s):
 return re.sub('[^ぁ-ん一-龥ー]','', ''.join(chr(ord(c)-96) if 'ァ'<=c<='ヶ' else c for c in unicodedata.normalize('NFKC',s)))
def distance(a,b):
 x=list(range(len(b)+1))
 for i,c in enumerate(a):
  y=[i+1]
  for j,k in enumerate(b):y.append(min(x[j+1]+1,y[j]+1,x[j]+(c!=k)))
  x=y
 return x[-1]
def cafe(score):
 span=phrase_samples(len(score))/fs;N=phrase_samples(len(score))*len(score)
 y=np.zeros((N,2));beat=span/8
 def hit(at,n,level,pan,decay,bell=False):
  a=round(at*fs);t=np.arange(min(N-a,int(fs*2)))/fs
  w=2*np.pi*440*2**((n-69)/12)*t
  z=np.sin(w)+.22*np.sin(2*w)*np.exp(-5*t)+(.22*np.sin(w*3.001)*np.exp(-4*t) if bell else .075*np.sin(3*w))
  z*=level*ease(t/.012)*np.exp(-decay*t)*ease((t[-1]-t)/.08)
  y[a:a+len(t)]+=z[:,None]*[1-pan,1+pan]
 for i,r in enumerate(score):
  start=i*span;ch=[r['root']+u for u in chords[r['chord']]][:3]
  for j in [0,2,4,6]:
   hit(start+j*beat,ch[0]-24+(7 if j in (2,6) else 0),.088,0,3.9)
  for j in [0,1.5,3,4.5,6.5]:
   for k,n in enumerate(ch):hit(start+j*beat+.021*k,n-12 if n>=69 else n,.037,-.31,5.6)
  for j,k in [(1,2),(2.5,1),(5,0),(7,2),(7.5,1)]:
   if i==len(score)-1 and j>=7:continue
   hit(start+j*beat,ch[k]+12,.026,.36,4.1,True)
 return y
def beatmix(future,score):
 span=phrase_samples(len(score))/fs;N=phrase_samples(len(score))*len(score)
 y=np.zeros((N,2));rng=np.random.default_rng(452);beat=span/8
 def add(at,dur,kind,note,g,pan=0):
  start=round(at*fs);t=np.arange(min(N-start,round(dur*fs)))/fs
  if len(t)<48:return
  w=2*np.pi*440*2**((note-69)/12)*t
  env=ease(t/.004)*ease((t[-1]-t)/.023)
  if kind=='k':v=np.sin(2*np.pi*(49*t+2.65*(1-np.exp(-46*t))))*np.exp(-10*t)
  elif kind in ('sn','hh'):
   noise=np.diff(rng.normal(size=len(t)+1))
   if kind=='hh':v=noise*np.exp(-55*t)
   else:v=(.54*noise+.69*np.sin(2*np.pi*189*t))*np.exp(-20*t)
  elif kind=='sub':v=(np.sin(w+.72*(1-np.exp(-32*t)))+.24*np.sin(w*2))*ease(t/.024)*np.exp(-1.7*t)
  elif kind=='pad':
   v=sum(np.sin(w*h*(1+pan*.007)+.12*h)/h**1.35 for h in range(1,9))
   v*=ease(t/.078)*ease((t[-1]-t)/.10)*(.24+.76*ease((t%beat)/.19))
  elif kind=='keys':v=(np.sin(w)+.27*np.sin(w*2.001)+.08*np.sin(w*3))*np.exp(-3*t)
  else:v=(np.sin(w+.85*np.exp(-12*t)*np.sin(2*w))+.18*np.sin(2*w))*np.exp(-8*t)
  y[start:start+len(t)]+=g*(v*env)[:,None]*[1-pan,1+pan]
 for i,r in enumerate(score):
  b=i*span;c=[r['root']+n for n in chords[r['chord']]][:3]
  for j in range(16):
   t=b+(j*.5+(.077 if j%2 and not future else 0))*beat
   if i==len(score)-1 and j>13:break
   if j in ([0,3,7,8,11] if future else [0,3,6,9,11]):
    add(t,.36,'k',0,.131)
    add(t,.65 if j%8==0 else .38,'sub',c[0]-24+(7 if j==11 else 0),.093)
   if j in [4,12]:add(t,.215,'sn',0,.047)
   if j%2 or j==14:add(t,.077,'hh',0,.009 if j%4==1 else .005,.27*(-1)**(j//2))
   if future:
    if j in [0,3,6,8,11,14]:
     for n in c:
      for pan in [-.61,.61]:add(t,(.64 if j%8 in (0,3) else .46),'pad',n-12 if n>=69 else n,.019,pan)
    if j in [1,5,7,10,13,15]:add(t,.34,'pluck',c[[0,2,1,0,1,2][[1,5,7,10,13,15].index(j)]]+12,.037,.41*(-1)**(j//2))
   elif j in [0,5,8,13]:
    for k,n in enumerate(c):add(t+.016*k,.76,'keys',n-12,.047,-.32)
    add(t+.045,.43,'keys',c[1],.033,.3)
 return y


def voices(a):
 samples=phrase_samples(len(a))
 def levels(values):
  return np.repeat(np.asarray(values)[[0,3,7]] if len(a)==3 else values,samples)
 lead=filter_audio(a[:,0].ravel(),8200)*levels([.92,.93,.98,.97,1.,1.05,1.06,1.02])
 ph=np.arange(len(lead))%samples*(3.75/samples)
 low=filter_audio(a[:,1].ravel(),5100)*levels([0,.19,0,.21,.15,0,.21,.24])*ease((ph-levels([0,1.9,0,1.55,1.25,0,1.72,1.25]))/.33)*ease((3.55-ph)/.25)
 return lead,low
def backing(s,score):
 span=phrase_samples(len(score))/fs;N=phrase_samples(len(score))*len(score)
 y=np.zeros((N,2));rng=np.random.default_rng(2026)
 def play(q,n,g,kind,dur=.46,pan=0):
  start=round((span*i+step*q)*fs);t=np.arange(min(N-start,int(dur*fs)))/fs
  if len(t)<30:return
  w=2*np.pi*440*2**((n-69)/12)*t
  decay=3.5;attack=.008
  if kind=='bass':z=np.sin(w)+.23*np.sin(2*w)+.11*np.sin(3*w);decay=2.25
  elif kind=='key':z=sum(np.sin(w*j*(1+.00012*(j-1)**2))*np.exp(-2*(j-1)*t)/j**1.7 for j in range(1,6));decay=1.87
  elif kind=='pad':z=np.sin(w)+.38*np.sin(w*1.004)+.26*np.sin(w*2);attack=.26;decay=.52
  elif kind=='ep':z=np.sin(w+1.32*np.sin(w*2)*np.exp(-5*t));decay=2.9
  elif kind=='bell':z=np.sin(w)+.25*np.sin(2.003*w)*np.exp(-4*t)+.09*np.sin(4.12*w)*np.exp(-7*t);decay=3.1
  elif kind=='pluck':z=np.sin(w)+.41*np.sin(w*2)*np.exp(-8*t)+.16*np.sin(w*3)*np.exp(-9*t);decay=6.4
  elif kind=='square':z=sum(np.sin(w*j)/j for j in (1,3,5,7,9));decay=1.25
  elif kind=='kick':z=np.sin(2*np.pi*(53*t+2.18*(1-np.exp(-46*t))));decay=12;attack=.002
  elif kind=='rim':z=np.sin(2*np.pi*630*t)+.28*rng.normal(size=len(t));decay=66;attack=.001
  elif kind=='sna':z=.53*np.diff(rng.normal(size=len(t)+1))+.53*np.sin(2*np.pi*205*t);decay=24;attack=.003
  elif kind=='hat':z=np.diff(rng.normal(size=len(t)+1));decay=39;attack=.002
  z*=g*ease(t/attack)*np.exp(-decay*t)*ease((t[-1]-t)/(.19 if kind=='pad' else .026))
  y[start:start+len(t)]+=z[:,None]*[1-pan,1+pan]
 for i,r in enumerate(score):
  step=span/(6 if s=='box' else 8)
  c=[r['root']+n for n in chords[r['chord']]][:3]
  bass=c[0]-24
  if bass<35:bass+=12
  close=[v-12 if v>68 else v for v in c]
  if s=='box':
   for j in range(6):
    if j%3==0:play(j,bass,.071,'key',1.3)
    else:
     for k,n in enumerate(close):play(j+.022*k,n,.029,'pluck',.49,-.32)
    play(j,c[[0,1,2,1,0,2][j]]+12,.033,'bell',1.22,.34)
    if j in [2,5] and i%2==0:play(j+.51,c[1]+12,.021,'bell',.8,.23)
  if s=='piano':
   for j,k in enumerate([0,2,1,2,0,1,2,1]):
    if j%4==0:play(j,bass,.094,'key',1.95,-.23)
    play(j,c[k]-(12 if j%4==0 else 0),.054,'key',1.42,.24)
    if j%2:play(j+.5,c[(k+1)%3],.025,'key',1,-.14)
   for k,n in enumerate(close):play(.04*k,n-12,.021,'pad',3.72,.41*(-1)**k)
  if s=='bossa':
   for j in [0,2,4,6]:play(j,bass+(7 if j%4 else 0),.105,'bass',.72)
   for j in [0,1.5,3,4.5,6,7.5]:
    for k,n in enumerate(close+[c[0]-(2 if r['chord'] in ['Dm','Em','Am','G'] else 1)]):play(j+.024*k,n,.033,'pluck',.44,-.33)
   for j in [1,3.5,5,6.5]:play(j,0,.053,'rim',.095,.4)
   for j in range(16):play(j/2,0,.005 if j%2 else .009,'hat',.11,.23)
  if s=='swing':
   for j in range(8):
    play(j,bass+[0,4 if c[1]-c[0]==4 else 3,7,9,12,7,5,2][j],.089,'bass',.441)
    play(j,0,.011,'hat',.15,.43)
    if j%2:
     play(j+.63,0,.009,'hat',.10,.43);play(j,0,.029,'sna',.17)
   for j in [0,1.63,3,4.63,6,7.63]:
    for n in close:play(j,n,.035,'ep',.36,-.32)
  if s=='idol':
   for j in range(8):
    play(j,0,.137,'kick',.34);play(j+.5,0,.014,'hat',.14,.35)
    if j%2:play(j,0,.047,'sna',.17)
    play(j,bass+(7 if j in (3,6) else 0),.093,'bass',.32)
    for n in close:play(j+.49,n,.029,'ep',.22,-.26)
    if i>=2:play(j+.02,c[[0,1,2,1][j%4]]+12,.026,'bell',.46,.39)
   if i in [3,len(score)-1]:
    for j in [6.5,7.25,7.5]:play(j,0,.027,'sna',.13)
  if s=='chip':
   for j in range(8):
    play(j,bass+(7 if j%4==3 else 0),.078,'square',.35,-.09)
    if j%2:play(j,0,.034,'sna',.127)
    else:play(j,0,.085,'kick',.25)
    for k in range(4):
     play(j+k/4,c[[0,1,2,1][k]]+(12 if j in [3,7] else 0),.03,'square',.108,.38*(-1)**k)
  if i==len(score)-1:
   for k,n in enumerate(close):play((span-.54+k*.039)/step,n,.039,'bell' if s=='box' else 'key',.53)
 if s in ("future","rap"):y=beatmix(s=="future",score)*(1.48 if s=="future" else 1.49)
 if s=='cafe':y=cafe(score)
 return y*.73

def mix(s,style):
 lead,low=voices(style);low=low*dict(future=.91,rap=.22,idol=.98,box=.48,piano=.63,swing=.59,bossa=.54,chip=.38,cafe=.55)[s]
 m=np.column_stack([lead+.87*low,lead+1.13*low]);x=lead+delay(low,.006)
 for j,ms in enumerate([27,39,53,67,83,107,131,161]):
  m[:,j%2]+=(.077 if s in ['piano','box'] else .042)*delay(x,ms/1000)*np.exp(-ms/150)
 if s!='rap':m=.95*m+.05*lead[:,None]
 return m

def encode(m):
 m[-12500:]*=ease(np.linspace(1,0,12500))[:,None]
 m*=10**((-16.5-loud(m))/20);m=.88*np.tanh(m/.88)
 data=sp.run([FFMPEG,'-v','error','-f','f32le','-ar','48000','-ac','2','-i','-','-c:a','libopus','-b:a','48k','-f','opus','-'],input=m.astype('<f4').tobytes(),capture_output=True,creationflags=sp.CREATE_NO_WINDOW,check=True).stdout
 decoded=np.frombuffer(sp.run([FFMPEG,'-v','error','-i','-','-f','f32le','-'],input=data,capture_output=True,creationflags=sp.CREATE_NO_WINDOW,check=True).stdout,'<f4').reshape(-1,2)
 if decoded.shape!=m.shape or not np.isfinite(decoded).all() or np.max(abs(decoded))>=1:raise ValueError('音量の検査に失敗しました。')
 return data
def smooth(v,n):
 w=np.hanning(2*n+1);return np.convolve(np.pad(v,n,mode='edge'),w/w.sum(),'valid')
def linebuf(x,q,r,s,i,mode):
 u=np.arange(len(q))*.005;t0=np.arange(751)*.005
 end=np.where(q[:,5]>.007)[0][-1]
 voiced=smooth(ease((q[:,4]-.44)/.38)*ease((q[:,5]-.007)/.046),6)
 f=q[:,6].copy();f[f>610]/=2
 ok=(f>72)&(f<610)&(voiced>.45)
 if not ok.any():raise ValueError("声の音程を検出できません。")
 nat=smooth(12*np.log2(np.interp(u,u[ok],f[ok])/330),9)
 nat=np.clip(nat-np.median(nat[ok]),-3.8,3.8)
 dur={'rap':2.18,'box':3.55,'piano':3.60,'chip':3.28}.get(s,3.43)
 ratio=r['samples']/BLOCK
 if r['last']:dur-=.11
 dur*=ratio
 axis=np.cumsum(.43+.88*voiced[:end+1]);axis=(axis-axis[0])/np.ptp(axis)*dur
 n=len(r['notes'])
 if s=='rap':
  grid=np.linspace(0,dur-.41,n)+.042*(np.arange(n)%2)
 else:
  patterns={'future':[0,2,3,6,8,11],'chip':[0,2,4,6,8,10],'bossa':[0,2,5,7,9,11],
            'swing':[0,2.66,4,6.66,8,11],'idol':[0,1,4,6,9,11]}
  pattern=np.array(patterns.get(s,[0,2,4,6,8,10]),float)*.234375
  if s=='box':pattern=np.arange(6)*.595
  if s=='piano':pattern=np.arange(6)*.568
  grid=np.interp(np.linspace(0,5,n),np.arange(6),pattern)
  if i%2 and n==6 and s in ('future','chip','bossa'):grid[1:-1]+=[.105,.09,-.082,.068]
 if s!='rap':grid*=ratio
 grid+=.058
 strength=smooth(q[:,5],5)*(.26+.74*voiced)
 peaks=np.where((strength[1:-1]>strength[:-2])&(strength[1:-1]>=strength[2:])&(strength[1:-1]>.025))[0]+1
 peaks=peaks[peaks<end]
 marks=[];targets=[]
 for g in grid:
  near=peaks[(abs(axis[peaks]-g)<.18)&(axis[peaks]>.025)&(axis[peaks]<dur-.11)]
  if len(near):
   h=near[np.argmin(abs(axis[near]-g)-.21*strength[near])]
   if marks and axis[h]-marks[-1]<.105:continue
   marks.append(axis[h]);targets.append(.72*g+.28*axis[h])
 proposed=np.interp(axis,[0,*marks,dur],[0,*targets,dur])
 # Consonant timing near 1:1, redistribute the extra duration to sustained sounds.
 lengths=np.diff(proposed);blend=smooth(voiced[:end],5)
 start=.056
 target=dur-start
 lo,hi=.1,6.
 for z in range(26):
  c=(lo+hi)/2
  dt=np.clip((1-blend)*.005+blend*np.clip(lengths,.002,.014)*c,.003,.018)
  if dt.sum()<target:lo=c
  else:hi=c
 axis=np.r_[0,np.cumsum(dt)]*target/dt.sum()+start
 if mode=='B':
  # Keep more of the timing and speech contour as a separate alternative.
  axis=.66*axis+.34*np.linspace(start,dur,len(axis))
  dur=min(dur,.9*(end*.005)+.95)
  axis=start+(axis-start)*(dur-start)/(axis[-1]-start)
  grid=grid*(dur/((3.43 if s!='rap' else 2.18)*ratio))
 grid+=.042
 r['times']=grid.tolist();r['matched']=len(marks)
 buf=bytearray(struct.pack('<I',len(x))+x.astype('<f8').tobytes())
 for k in range(2):
  t=t0-.016*(k>0);pos=np.interp(t,axis,u[:end+1])
  
  notes=r['harmony' if k else 'notes']
  m=np.full(len(t),float(notes[0]));gain=np.ones_like(t)
  for j,note in enumerate(notes):
   dt=t-grid[j];span=(grid[j+1] if j+1<len(notes) else dur)-grid[j]
   width=.09 if s in ('rap','chip') else .177
   if j:m+=(note-notes[j-1])*ease(dt/width+.57)
   gain+=(.15 if s=='rap' else .075)*np.exp(-((dt-.06)/.079)**2)
   if span>.42 and s!='rap':m+=.145*np.sin(2*np.pi*(4.8+.11*k)*dt+i)*ease((dt-.21)/.21)*ease((span-dt)/.11)
  mid=r['root']+5
  if s=='rap':m=mid+.35*(m-mid)+.7*np.interp(pos,u,nat)
  else:m+=.232*np.interp(pos,u,nat)-.32*np.maximum(m-69,0)
  m-=.37*np.exp(-np.maximum(t-.05,0)*16)+(.35 if i%2 else .12)*ease((t-dur+.29)/.27)
  if mode=='B' and s!='rap':
   m=mid+.79*(m-mid)+.21*np.interp(pos,u,nat)
  gain*=ease((t-.053)/.008)*ease((dur+.035-t)/.093)*(.94+.09*np.sin(t*1.4+i))
  gain[t>dur]=0
  gain*=ease((dur-t)/.016)
  buf+=np.column_stack([pos*1000,440*2**((m-69)/12),gain]).astype('<f8').tobytes()
 return buf
 
def render(x,q,row,s,i,mode):
 buf=linebuf(x,q,row,s,i,mode)
 raw=sp.run([WORLD,'repair','pitch','noise'],input=buf,capture_output=True,creationflags=sp.CREATE_NO_WINDOW,check=True).stdout
 section=np.frombuffer(raw,'<f8').reshape(2,BLOCK)[:,:row['samples']].copy()
 p=np.frombuffer(buf[-751*48:],'<f8').reshape(2,751,3)[0]
 if not np.isfinite(section).all() or min(np.std(section,axis=1))<1e-6:
  raise ValueError("歌声の音量が不足しています。")
 for y in section:
  y*=.094/np.std(y);y[:1440]*=ease(np.linspace(0,1,1440));y[-2400:]*=ease(np.linspace(1,0,2400))
 # Restore unvoiced consonants from the source instead of synthesizing noise.
 prob=np.interp(p[:,0],q[:,1]*5,q[:,4])
 rms=np.interp(p[:,0],q[:,1]*5,q[:,5])
 gate=smooth(ease((.65-prob)/.4)*ease((rms-.002)/.012),3)*ease(p[:,2]/.4)
 t=np.arange(row['samples'])/240
 dry=np.interp(np.interp(t,np.arange(751),p[:,0])*48,np.arange(len(x)),x)
 weight=np.interp(t,np.arange(751),gate)
 y=section[0]
 y[:]=y*(1-.70*weight)+weight*dry*.87*.094/np.std(x)
 y*=.094/np.std(y)
 return section

def report(**kwargs):
    print(json.dumps(kwargs), flush=True)


def record(proc, voice, line, genre, retry=False):
    # Standard uses the selected 48 kHz voice GGUF. Do not open a microphone.
    # Alternate articulation on a retry without changing the displayed lyrics.
    if retry and len(line)>4 and '、' not in line:
        line=articulate(line,line)
    data=proc.render(line+'。')
    with wave.open(io.BytesIO(data)) as w:
        x = np.frombuffer(w.readframes(w.getnframes()),'<i2').astype(float)/32768
    if len(x)<4800 or len(x)>480000 or np.std(x)<.002:
        raise ValueError('声の長さや音量を確認できません。歌詞を短くして再度お試しください。')
    active = np.flatnonzero(abs(x)>.006)
    x = x[max(0,active[0]-2400):active[-1]+3600]
    return x*.084/np.std(x)


def probe(x):
    data=struct.pack('<I',len(x))+x.astype('<f8').tobytes()
    return np.loadtxt(io.BytesIO(sp.run([WORLD]+['p']*5,input=data,capture_output=True,creationflags=sp.CREATE_NO_WINDOW,check=True).stderr))


def recognize(asr,x):
    signal=x[:len(x)//3*3].reshape(-1,3).mean(axis=1)
    samples=array.array('f',np.pad(signal,(3200,3200)).astype('<f4').tobytes())
    result=norm(asr.run(pcm.Mono(samples,16000),'verbatim',''))
    return result


def discrepancy(text,heard,want,yomi):
    def rate(a,b):
        a,b=norm(a),norm(b)
        return distance(a,b)/max(len(a),len(b),1)
    return min(rate(text,heard),rate(want,yomi))


def open_checker(enabled):
    if not enabled:
        return None
    try:
        return haas.Recognizer(ASR)
    except (ImportError, OSError, RuntimeError):
        report(status='Haasを起動できないため、歌詞の照合を省いて続けます')
        return None


def perform(job):
    s,rows,voice=job['genre'],job['rows'],job['voice']
    asr = open_checker(job['check'])
    check_status = 'checked' if asr else ('unavailable' if job['check'] else 'off')
    raw,checks,retakes=[],[],0
    with ThreadPoolExecutor(max_workers=min(4,max(1,(os.cpu_count() or 2)//3))) as pool:
        reading=pool.submit(readings,[r['text'] for r in rows]) if asr else None
        with contextlib.closing(irodori.Speaker()) as p:
            try:
                p.prepare(TTS,MODELS["tts"]["decoder"],VOICES[voice])
                for i,row in enumerate(rows):
                    report(status=f'歌声を準備中　{i+1} / {len(rows)}')
                    try:
                        x=record(p,voice,row['text'],s)
                    except ValueError:
                        x=record(p,voice,row['text'],s,True)
                    raw.append(x)
                    checks.append(pool.submit(probe,x))
                probes=[item.result() for item in checks]
                def pitches(q):
                    return q[(q[:,6]>72)&(q[:,6]<555)&(q[:,4]>.60)&(q[:,5]>.018),6]
                for i,q in enumerate(probes):
                    if not len(pitches(q)):
                        raw[i]=record(p,voice,rows[i]['text'],s,True)
                        probes[i]=probe(raw[i])
                freq=np.concatenate([pitches(q) for q in probes])
                if not len(freq):
                    raise ValueError('声の高さを検出できません。別の声でお試しください。')
                base=int(np.clip(np.rint(69+12*np.log2(np.median(freq)/440)-2),46,63))
                for i,row in enumerate(rows):
                    row['samples']=phrase_samples(len(rows))
                    row['last']=i==len(rows)-1
                    row['root']=base
                    row['notes']=[base+scale[n-1] for n in row['melody']]
                    row['harmony']=[base+(scale[n-3] if n>2 else scale[n+4]-12) for n in row['melody']]
                report(status='メロディーとハーモニーを合成中')
                mode='B' if s=='rap' else 'A'
                takes=[pool.submit(render,x,q,r,s,i,mode) for i,(x,q,r) in enumerate(zip(raw,probes,rows))]
                accompaniment=pool.submit(backing,s,rows)
                parts=np.stack([t.result() for t in takes])
                music=accompaniment.result()
                if asr:
                    # Check what the listener hears. Keep one full arrangement for every take.
                    targets=reading.result()
                    def errors(stems,indices):
                        if not indices:
                            return {}
                        lead=mix(s,stems)
                        mono=(lead+music).mean(axis=1).reshape(len(rows),-1)
                        nonlocal check_status
                        try:
                            heard=[recognize(asr,mono[i]) for i in indices]
                        except (OSError, RuntimeError, UnicodeError):
                            # Retain the last usable takes. Never replace them with unchecked audio.
                            check_status='interrupted'
                            report(status='歌詞の照合を中断し、今の歌声で仕上げます')
                            return {}
                        kana=readings(heard)
                        return {i:discrepancy(rows[i]['text'],t,targets[i],y)
                                for i,t,y in zip(indices,heard,kana)}
                    report(status='伴奏と合わせて歌詞を照合中')
                    best=errors(parts,range(len(rows)))
                    for attempt in range(4):
                        weak=[i for i in best if best[i]>.075]
                        if not weak or check_status!='checked':break
                        report(status=('歌い方を調整中' if not attempt else '一部を歌い直しています')+f'　{len(weak)}行')
                        alt=parts.copy()
                        def change(i,x,q,m):
                            try:
                                return render(x,q,rows[i],s,i,m)
                            except (IndexError,ValueError):
                                return parts[i]
                        tasks={}
                        for i in weak:
                            if not attempt:
                                tasks[i]=pool.submit(change,i,raw[i],probes[i],'B' if mode=='A' else 'A')
                            else:
                                try:
                                    text=rows[i]['text']
                                    if attempt>=2:
                                        changed=(alternate if attempt==2 else articulate)(text,targets[i])
                                        if changed==text:continue
                                        text=changed
                                    x=record(p,voice,text,s,True)
                                    tasks[i]=pool.submit(change,i,x,probe(x),'B' if attempt==3 else mode)
                                except ValueError:
                                    continue
                        for i,t in tasks.items():
                            alt[i]=t.result()
                        for i,err in errors(alt,tasks).items():
                            if err<best[i]:
                                parts[i]=alt[i]
                                best[i]=err
                                if attempt:retakes+=1
            finally:
                if asr:asr.close()
    report(status='伴奏と音量を調整中')
    data=encode(mix(s,parts)+music)
    report(audio=base64.b64encode(data).decode('ascii'),key=base,retakes=retakes,lyricCheck=check_status)


if __name__=='__main__':
    try:
        perform(json.loads(sys.stdin.readline()))
    except (ValueError, RuntimeError) as exc:
        report(error=str(exc) if re.match('[ぁ-んァ-ヶ一-龠]',str(exc)) else '歌声を合成できません。声や歌詞を変更してください。')
    except Exception:
        import traceback
        traceback.print_exc()
        report(error='歌唱処理に失敗しました。CPU音声モデル、Haas、FFmpegを確認してください。')

