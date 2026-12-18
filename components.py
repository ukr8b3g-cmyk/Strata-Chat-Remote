"""Optional downloads live outside the program directory. No installer accepts a URL from the UI."""
import hashlib,json,os,subprocess,sys,threading,urllib.request,urllib.error,tarfile,time,http.client
from pathlib import Path

APP=Path(__file__).resolve().parent
DATA=Path(os.environ['LOCALAPPDATA'])/'StrataChatRemote'
ENG=DATA/'engines'
MANIFEST=json.loads((APP/'models.json').read_text('utf8'))
ASR=('haas15_q4','haas15_q8','haas','whisper')
PACKS={'haas15_q4':['haas15_q4'],'haas15_q8':['haas15_q8'],'haas':['haas'],'whisper':['whisper'],'cpu':['cpu'],'pdd4':['pdd4','codec','watermark'],'pdd2':['pdd2','codec','watermark']}
LOCK=threading.Lock()
STATE={'running':False,'message':''}
FLAGS={'creationflags':subprocess.CREATE_NO_WINDOW}
def busy(): return LOCK.locked()
def settings():
    f=DATA/'components.json'
    return json.loads(f.read_text('utf8')) if f.exists() else {}
def models():
    return Path(settings().get('folder',DATA/'models'))
def asr_pack(name):
    return 'haas15_q8' if name=='haas15_q8_gpu' else name
def engine(name):
    if name.startswith('haas15_'):return ENG/'haas15'
    return ENG/('gpu' if name.startswith('pdd') else name)
def shared():
    value=settings().get('studio')
    return Path(value) if value else None
def is_shared(k):
    root=shared()
    return bool(k.startswith('pdd') and root and (root/'.venv/Scripts/python.exe').is_file() and
                (root/'tts_engine.py').is_file() and (root/'models'/('Irodori-TTS-v5-Small-PDD-'+k[-1]+'step')/'model.safetensors').is_file())
def check_avx2():
    import ctypes
    if not ctypes.windll.kernel32.IsProcessorFeaturePresent(40):  # PF_AVX2_INSTRUCTIONS_AVAILABLE
        raise ValueError('Haas v1.5 には AVX2 対応の CPU が必要です。')
def haas15_installed(dest):
    return (dest/'installed-v1').is_file() and all((dest/'packages'/pkg/'__init__.py').is_file() for pkg in ('av','numpy'))
def ready(k):
    k=asr_pack(k)
    if k.startswith('haas15_') and not haas15_installed(engine(k)):return False
    return is_shared(k) or ((engine(k)/'installed-v1').exists() and (engine(k)/('irodori-cpu' if k=='cpu' else 'packages')).exists() and
        all((models()/group/r['file']).is_file() and (models()/group/r['file']).stat().st_size==r['size']
            for group in PACKS[k] for r in MANIFEST[group]))
def report():
    return dict(**STATE,folder=str(models()),studio=str(shared() or ''),items={k:dict(ready=ready(k),shared=is_shared(k),
        mb=round(sum(r['size'] for group in PACKS[k] for r in MANIFEST[group])/1000000)) for k in PACKS})
def digest(p):
    with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def download(row,path):
    for attempt in range(4):
        try:
            return _transfer(row,path)
        except urllib.error.HTTPError as exc:
            if exc.code not in (408,429,500,502,503,504):raise
        except (urllib.error.URLError,TimeoutError,ConnectionError,http.client.IncompleteRead):
            pass
        if attempt==3:
            raise ValueError(f"{path.name} の取得に失敗しました。通信を確認して「追加・修復」で再開してください。")
        STATE['message']=f"{path.name} の取得を再試行中（{attempt+1}/3）"
        time.sleep(2**attempt)

def _transfer(row,path):
    path.parent.mkdir(parents=True,exist_ok=True)
    if path.exists():
        if digest(path)==row['sha']:return
        # Never overwrite a user's unrelated file in a custom model directory.
        if not path.is_relative_to(DATA):raise ValueError('保存先に内容の異なる同名ファイルがあります。別の専用フォルダを選択してください。')
    part=path.with_suffix(path.suffix+'.part')
    size=row.get('size')
    if part.exists() and size and part.stat().st_size>=size:
        if digest(part)==row['sha']:part.replace(path);return
        part.unlink()
    n=part.stat().st_size if part.exists() and size else 0
    req=urllib.request.Request(row['url'],headers={'Range':f'bytes={n}-'} if n else {})
    with urllib.request.urlopen(req,timeout=90) as stream:
        if not stream.url.startswith('https://'):raise ValueError('ダウンロード先を確認できません。')
        if stream.status==200:n=0
        elif stream.status!=206 or not stream.headers.get('Content-Range','').startswith(f'bytes {n}-'):raise ValueError('再開できません。')
        with part.open('ab' if n else 'wb') as f:
            while data:=stream.read(1024*1024):
                n+=len(data);f.write(data)
                STATE['message']=path.name+'  '+str(n//1000000)+' MB'+(' / '+str(size//1000000)+' MB' if size else '')
    if size and n<size:raise ConnectionError('short transfer')
    if digest(part)!=row['sha']:
        if not size or n>=size:part.unlink()
        raise ValueError('ファイルを検証できません。修復をお試しください。')
    part.replace(path)

def wslpath(p):
    return subprocess.check_output(['wsl.exe','-d','Ubuntu','--exec','wslpath','-u',str(p)],encoding='utf8',timeout=20,**FLAGS).strip()
def install_cpu(dest):
    try: wslpath(dest)
    except (OSError,subprocess.SubprocessError):raise ValueError('WSLのUbuntuを準備してから再試行してください。')
    archive=dest/'cpu.tar.gz'
    download(dict(url='https://github.com/nyosegawa/irodori-cpu/releases/download/v0.2.0/irodori-cpu-0.2.0-linux-x64.tar.gz',
                  sha='8aed51f6419d0510b4c0e318039138c20f334a30371776168053483a963a049b'),archive)
    with tarfile.open(archive) as tar:
        for name in ['irodori-cpu','LICENSE']:
            (dest/name).write_bytes(tar.extractfile('irodori-cpu-0.2.0-linux-x64/'+name).read())
    subprocess.run(['wsl.exe','-d','Ubuntu','--exec','chmod','u+x',wslpath(dest/'irodori-cpu')],check=True,**FLAGS)

def python():
    return Path(sys.executable).with_name('python.exe')
def install_packages(name,dest):
    group=engine(name).name
    log=DATA/'setup.log'
    STATE['message']='音声ライブラリを準備中… '+group
    env=dict(os.environ,STRATA_DATA=str(DATA),STRATA_MODELS=str(models()),PYTHONUTF8='1')
    with log.open('a',encoding='utf8') as out:
        def run(*args):
            subprocess.run([str(python()),'-B',*args],stdout=out,stderr=subprocess.STDOUT,check=True,env=env,**FLAGS)
        # Windows locks loaded PyAV/NumPy binaries. Validate in a fresh process
        # before attempting a repair, even if the model itself is missing.
        probe = (f"import sys;sys.path.insert(0,{str(dest/'packages')!r});sys.path.insert(1,{str(APP)!r});"
                 "import av,numpy,haas_gguf;haas_gguf.library();"
                 "assert av.__version__=='16.1.0' and numpy.__version__=='2.3.5'")
        if group=='haas15' and (dest/'packages').exists():
            try:
                run('-X','utf8','-c',probe)
                return
            except subprocess.CalledProcessError:
                if any(getattr(sys.modules.get(module),'__file__','') and
                       Path(sys.modules[module].__file__).is_relative_to(dest) for module in ('av','numpy')):
                    raise ValueError('認識用ライブラリが使用中です。アプリを終了し、開き直してから「追加・修復」を実行してください。') from None
        run('-m','pip','--isolated','install','--target',str(dest/'packages'),'--upgrade','--no-compile','--disable-pip-version-check',
            '--no-warn-script-location','--find-links',str(APP/'wheels'),'--only-binary=:all:','-r',str(APP/(group+'.txt')))
        imports={'gpu':'import torch,torchaudio,tts_engine,pdd4_engine,dacvae,silentcipher','haas':'import av,torch,sentencepiece,safetensors,soundfile','whisper':'import faster_whisper'}
        try:
            if group=='haas15':
                run('-X','utf8','-c',probe)
            else:
                run('-X','utf8','-c',f"import sys;sys.path[:0]=[{str(dest/'packages')!r},{str(APP/'gpu')!r}];"+imports[group])
        except subprocess.CalledProcessError:
            if group in ('haas','whisper','haas15'):
                import ctypes
                try:
                    ctypes.WinDLL('msvcp140.dll')
                    if group=='haas15':
                        ctypes.WinDLL('vcomp140.dll')
                        ctypes.WinDLL('vcruntime140_1.dll')
                    if group=='whisper':ctypes.WinDLL('msvcp140_1.dll')
                except OSError:
                    raise ValueError('Microsoft Visual C++ v14 再頒布可能パッケージ（X64）をインストールし、アプリを開き直して「追加・修復」を実行してください。README の音声手順を参照してください。') from None
            raise
def work(keys,remove):
    try:
        prepared=set()
        for name in keys:
            dest=engine(name)
            if is_shared(name):continue
            if remove:
                # Only files in the selected dedicated model namespace. Do not delete a shared Studio.
                for row in MANIFEST[name]:
                    path=models()/name/row['file']
                    if path.is_file() and digest(path)==row['sha']:path.unlink()
                continue
            dest.mkdir(parents=True,exist_ok=True)
            if name=='cpu':install_cpu(dest)
            elif dest not in prepared:
                if name.startswith('haas15_'):
                    check_avx2()
                    install_packages(name,dest)
                elif not (dest/'installed-v1').exists() or not (dest/'packages').exists() or ready(name):
                    install_packages(name,dest)
                prepared.add(dest)
            for group in PACKS[name]:
                for row in MANIFEST[group]:download(row,models()/group/row['file'])
            (dest/'installed-v1').write_text('ok')
        STATE['message']='モデルを削除しました。' if remove else '準備完了。設定でエンジンを選択できます。'
    except ValueError as e:STATE['message']=str(e)
    except Exception as e:
        with (DATA/'setup.log').open('a',encoding='utf8') as log:
            print(name,type(e).__name__,getattr(e,'code',''),file=log)
        STATE['message']=f"{name} のセットアップ失敗（{type(e).__name__}）。通信・空き容量と {DATA/'setup.log'} を確認してください。"
    finally:STATE['running']=False;LOCK.release()

def dispatch(route,args,data,tts,media):
    if route=='/components':return report()
    if not LOCK.acquire(False):raise ValueError('セットアップ中です。')
    started=False
    try:
        if tts.speaking() or media.speech_lock.locked():raise ValueError('音声処理が終わってから操作してください。')
        if route=='/components-config':
            tts.release()
            media._release_recognizer(force=True)
            pref={}
            for k in ['folder','studio']:
                v=args.get(k,'').strip().strip('"')
                if not v:continue
                p=Path(v)
                if not p.is_absolute() or len(p.drive)!=2 or p.anchor==str(p):raise ValueError('ローカルのフォルダを指定してください。')
                if k=='studio' and not (p/'tts_engine.py').is_file():raise ValueError('Irodori-TTS Studio が見つかりません。')
                if k=='folder' and p.resolve()==p.resolve().parent:raise ValueError('専用フォルダを指定してください。')
                pref[k]=str(p.resolve())
            f=DATA/'components.json'
            f.with_suffix('.tmp').write_text(json.dumps(pref),'utf8');f.with_suffix('.tmp').replace(f)
            return report()
        if route!='/components-install':raise ValueError('操作を確認してください。')
        keys=args.get('keys',[])
        if not keys or not all(k in PACKS for k in keys):raise ValueError('機能を選んでください。')
        tts.release()
        media._release_recognizer(force=True)
        STATE.update(running=True,message='準備中…')
        threading.Thread(target=work,args=(list(dict.fromkeys(keys)),args.get('remove') is True),daemon=False).start()
        started=True
        return report()
    finally:
        if not started:LOCK.release()
