"""Local user preferences for Standard only. No automatic registration."""
from pathlib import Path
from .layout import ROOT,HOME
import json,os,subprocess,threading,sys
def powershell():
    return str(Path(os.environ["SystemRoot"])/"System32/WindowsPowerShell/v1.0/powershell.exe")
def startup(enable=None, *, directory=None):
    """Inspect without writing. Change only this portable copy's own shortcut."""
    script="""$ErrorActionPreference='Stop'
$dir=if ($env:STRATA_START_DIR) {$env:STRATA_START_DIR} else {[Environment]::GetFolderPath('Startup')}
$file=Join-Path $dir 'Strata Chat Standard.lnk'
$exists=Test-Path -LiteralPath $file
if (!$exists -and $env:STRATA_ENABLE -ne '1'){[Console]::WriteLine('off');exit 0}
$shell=New-Object -ComObject WScript.Shell
$link=$shell.CreateShortcut($file)
$other=$exists -and ($link.TargetPath -ne $env:STRATA_APP -or $link.Arguments -ne '')
if ($env:STRATA_ENABLE -eq 'inspect'){
 if($other){[Console]::WriteLine('other')}else{[Console]::WriteLine('on')}
 exit 0
}
if ($other){throw 'Another installation'}
if ($env:STRATA_ENABLE -eq '1') {
 $link.TargetPath=$env:STRATA_APP
 $link.WorkingDirectory=Split-Path -Parent $env:STRATA_APP
 $link.Arguments=''
 $link.Save()
 if (!(Test-Path -LiteralPath $file) -or $shell.CreateShortcut($file).TargetPath -ne $env:STRATA_APP) {throw 'Shortcut was not saved'}
 [Console]::WriteLine('on')
} elseif ($exists){
 Remove-Item -LiteralPath $file
 if(Test-Path -LiteralPath $file){throw 'Shortcut was not removed'}
 [Console]::WriteLine('off')
}
"""
    try:
        result=subprocess.run([powershell(),'-NoProfile','-NonInteractive','-Command',script],
            env={**os.environ,'STRATA_APP':str(HOME/'Strata Chat.exe'),'STRATA_ENABLE':'inspect' if enable is None else str(int(enable)),
                 'STRATA_START_DIR':str(directory) if directory else ''},
            stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,creationflags=subprocess.CREATE_NO_WINDOW,timeout=15,check=True)
        value=result.stdout.strip().decode('ascii','ignore')
        if value not in ('on','off','other') or (enable is not None and value!=('on' if enable else 'off')):
            raise OSError("shortcut state")
        return value
    except (OSError, subprocess.SubprocessError) as e:
        if enable is None:return 'unknown'
        raise ValueError('サインイン時の起動設定を変更できません。ほかのStandardの登録とWindowsのスタートアップフォルダーを確認してください。') from e


def open_window(url):
    """Use the same browser for a tray return and both launcher entry points."""
    import webbrowser
    if not webbrowser.open(url):
        os.startfile(url)


def stop_tray(server):
    p=getattr(server,'tray',None)
    if not p:return
    if p.stdin:
        p.stdin.close()
    try:
        p.wait(timeout=3)
    except subprocess.TimeoutExpired:
        p.terminate()
        p.wait(timeout=3)
    server.tray=None

def tray(server):
    if getattr(server,'tray',None) and server.tray.poll() is None:return
    script="""$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$icon=New-Object System.Windows.Forms.NotifyIcon
$icon.Icon=[System.Drawing.Icon]::ExtractAssociatedIcon($env:STRATA_APP)
$icon.Text='Strata Chat Standard'
$menu=New-Object System.Windows.Forms.ContextMenuStrip
$open={[Console]::WriteLine('open')}
$icon.add_DoubleClick($open)
$null=$menu.Items.Add('Standard を開く',$null,$open)
$null=$menu.Items.Add('終了',$null,{[Console]::WriteLine('exit');[System.Windows.Forms.Application]::Exit()})
$icon.ContextMenuStrip=$menu
$icon.Visible=$true
$t=New-Object System.Windows.Forms.Timer
$reader = [System.IO.StreamReader]::new([Console]::OpenStandardInput())
$done = $reader.ReadLineAsync()
$t.Interval=350
$t.add_Tick({if($done.IsCompleted){[System.Windows.Forms.Application]::Exit()}})
$t.Start()
[Console]::WriteLine('ready')
try{[System.Windows.Forms.Application]::Run()}finally{$icon.Visible=$false;$icon.Dispose();$reader.Dispose();$t.Dispose();$menu.Dispose()}
"""
    p=server.tray=subprocess.Popen([powershell(),'-NoProfile','-NonInteractive','-Command',script],env={**os.environ,'STRATA_APP':str(HOME/'Strata Chat.exe')},stdin=subprocess.PIPE,stdout=subprocess.PIPE,creationflags=subprocess.CREATE_NO_WINDOW)
    ready=threading.Event()
    def listen():
        with p.stdout:
            if p.stdout.readline().strip()==b'ready':
                ready.set()
                for line in p.stdout:
                    if server.tray is not p:break
                    if line.strip()==b'exit':
                        server.shutdown()
                        break
                    if line.strip()==b'open':
                        try:open_window('http://'+server.address+'/')
                        except OSError:pass  # Keep the icon usable when the browser cannot start.
    threading.Thread(target=listen,daemon=True).start()
    if not ready.wait(8) or p.poll() is not None:
        stop_tray(server)
        raise ValueError('通知領域に表示できませんでした。デスクトップの状態を確認してください。')

def preferences(folder):
    try:
        saved=json.loads((folder/'desktop-tools.json').read_bytes())
        return saved if isinstance(saved,dict) else {}
    except (OSError,ValueError):return {}

def dispatch(server,o):
    folder=server.session.workspace.folder
    previous=preferences(folder)
    desktop=getattr(server,'desktop',False)
    registration=startup() if desktop else None
    had_tray=bool(getattr(server,'tray',None) and server.tray.poll() is None)
    if desktop:
        # A shortcut can be moved outside the application and a tray host may
        # have stopped. Never display a stale saved flag as the observed state.
        previous={**previous,'tray':had_tray,'startup':registration=='on'}
    from .standalone import ASSETS,candidate,runtime_files
    from .config import ASR,TTS
    from .study import choices
    if o.get('save') is True:
        data=dict(flash=o.get('flash'),cache=o.get('cache'),adapter=o.get('adapter',''))
        for key in ('tray','startup'):
            value=o.get(key,previous.get(key,False))
            if type(value) is not bool:raise ValueError('Windows の起動設定を確認してください。')
            data[key]=value
        if data['flash'] not in ('auto','on','off') or data['cache'] not in ('auto','cpu') or data['adapter'] and data['adapter'] not in choices(folder):
            raise ValueError('選択内容を確認してください。')
        if not desktop:
            for key in ('startup','tray'):data[key]=previous.get(key,False)
        else:
            if (('startupSeen' in o and o['startupSeen']!=registration) or
                ('traySeen' in o and o['traySeen'] is not had_tray)):
                raise ValueError('起動設定が変わりました。「モデル・部品管理」を開き直して確認してください。')
            if registration in ('other','unknown') and data['startup']:
                raise ValueError('スタートアップの登録先を確認できません。既存の登録は変更していません。')
            if data['tray']:tray(server)
            if data['startup']!=previous.get('startup',False):
                try:
                    registration=startup(data['startup'])
                except ValueError:
                    if data['tray'] and not had_tray:stop_tray(server)
                    raise
            if not data['tray']:stop_tray(server)
        tmp=folder/'desktop-tools.tmp'
        tmp.write_text(json.dumps(data),'utf8')
        tmp.replace(folder/'desktop-tools.json')
        previous=data
    parts=[ASR,TTS]+[candidate(k) for k in ('lightLLM','standardLLM','advancedLLM') if k in ASSETS]+[p for device in ('cpu','vulkan','cuda') for p in runtime_files(device)]
    from .components import component, whisper_weights
    root=HOME/'optional/workspace/components'
    extra=[('PDF','pdf',root/'site-packages','pypdf/__init__.py'),
           ('Whisper 本体','whisper',root/'faster_whisper','faster_whisper/__init__.py'),
           ('Whisper base','whisperModel',whisper_weights(),'model.bin'),
           ('Haas 旧版','haasLegacy',HOME/'optional/workspace/haas_ja','haas-ja-ternary.safetensors'),
           ('WD INT8','vision',root/'WD-Anima-Lab/models','int8.onnx'),
           ('タグ一覧','vision',root/'WD-Anima-Lab/models','selected_tags.csv'),
           ('Haas Q8','haasQ8',HOME/'models/asr','Haas-616M-ja-v1.5-Q8_0.gguf'),
           ('Haas Vulkan','haasQ8',HOME/'models/asr','speech-vulkan.dll'),
           ('Irodori GPU','tts',root/'Irodori-TTS','.venv/Scripts/python.exe'),
           ('Irodori スクリプト','tts',root/'Irodori-TTS','generate.py')]
    components=[dict(name=name,key=k,found=(component(k,path)/file).is_file()) for name,k,path,file in extra]
    return dict(prefs=previous,startupState=registration,adapters=choices(folder),components=components,parts=[dict(name=p.name,bytes=p.stat().st_size if p.is_file() else 0) for p in parts])
