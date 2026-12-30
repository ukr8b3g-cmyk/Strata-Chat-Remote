"""Explicit, local-only training. Never expose a path or command argument over HTTP."""
import subprocess,sys,threading,uuid,json
from pathlib import Path
from .config import ROOT,HOME
from .standalone import candidate,RUNTIME

def interpreter():
    setting=HOME/'data/training-python.txt'
    if setting.is_file():
        exe=Path(setting.read_text('utf-8-sig').strip())
        if exe.is_absolute() and exe.name.lower()=='python.exe' and exe.is_file():return exe
    return HOME/'optional/training/venv/Scripts/python.exe'

def choices(folder):
    root=folder/'training'
    return [p.relative_to(root).as_posix() for p in root.glob('*/adapters/*.gguf')
            if p.stem in ('sft','dpo') and p.with_suffix('.json').is_file() and p.resolve().is_relative_to(root.resolve())]

def prepare_adapter(folder,path,identity,choice,dest):
    from .config import digest
    if choice not in choices(folder):raise ValueError("追加学習の選択を確認してください。")
    adapter=folder/'training'/choice
    meta=json.loads(adapter.with_suffix('.json').read_bytes())
    if meta.get("base")!=identity or digest(adapter)!=meta.get("adapter"):
        raise ValueError("学習元とモデルまたは差分が一致しません。")
    code="""import sys,shutil
from pathlib import Path
sys.path[:0]=sys.argv[1:3]
from optional.training.head import named_output
with named_output(Path(sys.argv[3]),Path(sys.argv[4])) as p:
 p.rename(Path(sys.argv[4])/'output-model.gguf')
"""
    subprocess.run([str(interpreter()),'-I','-B','-c',code,str(ROOT),str(HOME),str(path),str(dest)],check=True,creationflags=subprocess.CREATE_NO_WINDOW)
    return adapter

class Study:
    def __init__(self,folder):
        self.folder=folder/'training'
        self.lock=threading.Lock()
        self.task=None
        self.state={'phase':'idle','message':'未実行'}

    def status(self):
        return dict(self.state,ready=interpreter().is_file() and candidate("standardLLM").is_file() and RUNTIME.is_file())

    def dispatch(self,obj):
        with self.lock:
            if obj.get('operation')=='status':return self.status()
            if obj.get('operation')!='start' or obj.get('confirmed') is not True or obj.get('stage') not in ('sft','dpo'):
                raise ValueError('学習の種類を確認してください。')
            if self.task and self.task.is_alive():raise ValueError('学習中です。')
            if not self.status()['ready']:raise ValueError('学習用Python、内蔵ランタイム、推奨4Bを確認してください。')
            self.state=dict(phase='working',message='学習用データの確認中')
            self.task=threading.Thread(target=self.run,args=(obj['stage'],),daemon=False)
            self.task.start()
            return self.status()

    def run(self,stage):
        folder=self.folder/uuid.uuid4().hex
        try:
            folder.mkdir(parents=True)
            with (folder/'training.log').open('xb') as log:
                for key in (['features','sft','dpo'] if stage=='dpo' else ['features','sft']):
                    self.state=dict(phase='working',message={'features':'特徴を抽出中','sft':'SFTを実行中','dpo':'DPOを実行中'}[key])
                    code="import sys,runpy;sys.path[:0]="+repr([str(ROOT),str(HOME)])+";runpy.run_module('optional.training.fit',run_name='__main__')"
                    subprocess.run([str(interpreter()),'-I','-B','-u','-X','utf8','-c',code,
                                    str(candidate('standardLLM')),str(folder),key],cwd=ROOT,stdin=subprocess.DEVNULL,
                                   stdout=log,stderr=log,creationflags=subprocess.CREATE_NO_WINDOW,check=True)
            if not (folder/'adapters'/(stage+'.gguf')).is_file():raise ValueError()
            self.state=dict(phase='done',message='実験用差分を保存しました。自動適用はしません。 '+str(folder))
        except (OSError,ValueError,subprocess.CalledProcessError):
            self.state=dict(phase='error',message='学習できませんでした。学習用Python、NumPy、ggufを確認してください。記録 '+str(folder))
