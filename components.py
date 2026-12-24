"""Optional downloads live outside the program directory. No installer accepts a URL from the UI."""
import ssl,hashlib,json,os,subprocess,sys,threading,urllib.request,urllib.error,time,http.client
from pathlib import Path

APP=Path(__file__).resolve().parent
NATIVE=APP/'native'
DATA=Path(os.environ['LOCALAPPDATA'])/'StrataChatRemote'
ENG=DATA/'engines'
MANIFEST=json.loads((APP/'models.json').read_text('utf8'))
ASR=('haas15_q4','haas15_q8','haas','whisper')
PACKS={'haas15_q4':['haas15_q4'],'haas15_q8':['haas15_q8'],'haas':['haas'],'whisper':['whisper'],'cpu':['cpu'],'pdd4':['pdd4','codec','watermark'],'pdd2':['pdd2','codec','watermark']}
ART=('art_cpu','art_gpu')
PACKS.update(meguru=['meguru'],anima=['anima'],art_cpu=['art_cpu'],art_gpu=['art_gpu'])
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
    if k in ART:return (engine(k)/'installed-v1').exists() and (engine(k)/'sd-cli.exe').is_file()
    if k=='anima':return all((models()/k/r['file']).is_file() and (models()/k/r['file']).stat().st_size==r['size'] for r in MANIFEST[k])
    if k=='cpu':
        row=MANIFEST['cpu'][0]
        model=models()/'cpu'/row['file']
        return ((engine(k)/'installed-v1').exists() and native_runtime() and (NATIVE/'irodori-cpu.exe').is_file()
                and model.is_file() and model.stat().st_size==row['size'])
    return is_shared(k) or ((engine(k)/'installed-v1').exists() and (engine(k)/'packages').exists() and
        all((models()/group/r['file']).is_file() and (models()/group/r['file']).stat().st_size==r['size']
            for group in PACKS[k] for r in MANIFEST[group]))
def report():
    return dict(**STATE,nativeRuntime=native_runtime(),haasRuntime=native_runtime(haas=True),folder=str(models()),studio=str(shared() or ''),items={k:dict(ready=ready(k),shared=is_shared(k),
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
    try:
        response=urllib.request.urlopen(req,timeout=90)
    except urllib.error.URLError as exc:
        if not isinstance(exc.reason,ssl.SSLCertVerificationError):raise
        # Schannel can fetch missing intermediates on a clean Windows profile.
        # Keep HTTPS verification and the same pinned SHA-256 check below.
        curl=Path(os.environ['SystemRoot'])/'System32'/'curl.exe'
        STATE['message']=path.name+' を Windows の証明書ストアで取得中…'
        result=subprocess.run([str(curl),'-q','--proto','=https','--proto-redir','=https',
                               '--fail','--location','--silent','--speed-limit','1','--speed-time','90',
                               *(('--continue-at','-') if n else ()), '--output',str(part),row['url']],**FLAGS)
        if result.returncode:raise ConnectionError('Windows download failed') from exc
        n=part.stat().st_size
    else:
        with response as stream:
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

def native_runtime(haas=False):
    system=Path(os.environ['SystemRoot'])/'System32'
    required=('msvcp140.dll','vcruntime140.dll','vcruntime140_1.dll')
    if haas:required+=('vcomp140.dll',)
    return all((system/dll).is_file() for dll in required)

def ensure_native_runtime(haas=False):
    if not native_runtime(haas=haas):
        STATE['message']='Microsoft Visual C++ x64 を準備中です。Windows の確認画面に従ってください。'
        ps=Path(os.environ['SystemRoot'])/'System32/WindowsPowerShell/v1.0/powershell.exe'
        try:
            subprocess.run([str(ps),'-NoProfile','-ExecutionPolicy','Bypass','-File',str(NATIVE/'Setup.ps1'),
                            '-RuntimeOnly','-InstallRuntime']+(['-HaasRuntime'] if haas else []),check=True,timeout=900,**FLAGS)
        except (OSError,subprocess.SubprocessError):
            raise ValueError('Visual C++ x64 を追加できません。README の Microsoft 配布ページから導入してください。') from None

def install_cpu(dest):
    exe=NATIVE/'irodori-cpu.exe'
    if not exe.is_file():
        raise ValueError('Windows 音声エンジンがありません。Strata Chat を再インストールしてください。')
    ensure_native_runtime()
    try:
        subprocess.run([str(exe),'--version'],check=True,stdout=subprocess.DEVNULL,timeout=15,**FLAGS)
    except (OSError,subprocess.SubprocessError):
        raise ValueError('CPU 版を起動できません。Visual C++ x64 を修復してください。') from None

def python():
    return Path(sys.executable).with_name('python.exe')
def install_packages(name,dest):
    group=engine(name).name
    log=DATA/'setup.log'
    STATE['message']='ライブラリを準備中… '+group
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
        imports={'meguru':'import numpy,onnxruntime,tokenizers','gpu':'import torch,torchaudio,tts_engine,pdd4_engine,dacvae,silentcipher','haas':'import av,torch,sentencepiece,safetensors,soundfile','whisper':'import faster_whisper'}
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
        for name in sorted(keys,key=lambda k:k!='cpu'):
            dest=engine(name)
            if is_shared(name):continue
            if name in ART:
                art_runtime(name,remove)
                continue
            if remove:
                # Only files in the selected dedicated model namespace. Do not delete a shared Studio.
                for row in MANIFEST[name]:
                    path=models()/name/row['file']
                    if path.is_file() and digest(path)==row['sha']:path.unlink()
                continue
            dest.mkdir(parents=True,exist_ok=True)
            if name=='cpu':install_cpu(dest)
            elif name=='anima':pass
            elif name=='meguru':
                ensure_native_runtime()
                install_packages(name,dest)
            elif dest not in prepared:
                if name.startswith('haas15_'):
                    check_avx2()
                    ensure_native_runtime(haas=True)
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
        if 'meguru' in keys:
            import meguru
            meguru.close()
        tts.release()
        media._release_recognizer(force=True)
        STATE.update(running=True,message='準備中…')
        threading.Thread(target=work,args=(list(dict.fromkeys(keys)),args.get('remove') is True),daemon=False).start()
        started=True
        return report()
    finally:
        if not started:LOCK.release()

def art_runtime(name,remove):
    import zipfile, shutil, tempfile, re
    dest=engine(name)
    marker=dest/'installed-v1'
    if remove:
        if marker.exists():
            for file,sha in json.loads(marker.read_text('utf8')).items():
                if re.fullmatch(r'(?i)(sd-cli\.exe|[a-z0-9_.+-]+\.dll)',file):
                    path=dest/file
                    if path.is_file() and digest(path)==sha:path.unlink()
            marker.unlink()
        return
    ensure_native_runtime()
    dest.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest) as tmp:
        files={}
        for row in MANIFEST[name]:
            archive=dest/row['file']
            download(row,archive)
            with zipfile.ZipFile(archive) as z:
                for entry in z.infolist():
                    file=Path(entry.filename).name
                    if not re.fullmatch(r'(?i)(sd-cli\.exe|[a-z0-9_.+-]+\.dll)',file):continue
                    out=Path(tmp)/file
                    with z.open(entry) as src,out.open('wb') as dst:shutil.copyfileobj(src,dst)
                    files[file]=digest(out)
            archive.unlink()
        if 'sd-cli.exe' not in files:raise ValueError('画像エンジンの構成を確認できません。')
        marker.unlink(missing_ok=True)
        for file in files:(Path(tmp)/file).replace(dest/file)
        marker.write_text(json.dumps(files),'utf8')

def choose_folder(title,initial=''):
    ps=Path(os.environ['SystemRoot'])/'System32/WindowsPowerShell/v1.0/powershell.exe'
    script="""Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$d=New-Object Windows.Forms.FolderBrowserDialog
$d.Description=$env:STRATA_PROMPT
$d.SelectedPath=$env:STRATA_INITIAL
if($d.ShowDialog() -eq 'OK'){[Console]::Write($d.SelectedPath)}
$d.Dispose()"""
    return subprocess.run([str(ps),'-NoProfile','-STA','-NonInteractive','-Command',script],
        env=dict(os.environ,STRATA_PROMPT=title,STRATA_INITIAL=str(initial)),
        capture_output=True,check=True,**FLAGS).stdout.decode('utf8')
