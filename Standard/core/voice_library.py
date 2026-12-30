"""Per-profile voice embeddings. No WAV, display name or sample goes in models.json."""
from pathlib import Path
import base64,json,threading,tempfile,secrets
from .config import MODELS,VOICES,digest
from tools.create_voice import make_voice

class Library:
    def __init__(self,folder):
        self.folder=folder/'speakers'
        self.lock=threading.Lock()
        self.rows=[]
        for entry in sorted(self.folder.glob('user_*.json')):
            try:
                row=json.loads(entry.read_bytes())
                path=entry.with_suffix('.voice.gguf')
                if row['id']!=entry.stem or digest(path)!=row['sha256']:continue
                self.rows.append(row)
                VOICES[row['id']]=path
            except (OSError,ValueError,KeyError,TypeError):continue

    def list(self):
        return [v for v in MODELS['voices'] if v['id'] in VOICES]+self.rows

    def add(self,data):
        label=data.get('name','').strip()
        if data.get('consent') is not True or not 1<=len(label)<=36 or not label.isprintable():
            raise ValueError("名前と音声の利用許可を確認してください。")
        wav=base64.b64decode(data['wav'],validate=True)
        if wav[:4]!=b'RIFF' or wav[8:12]!=b'WAVE' or len(wav)>20_000_000:
            raise ValueError("20 MB以内の参照WAVを選んでください。")
        with self.lock:
            if any(row['name']==label for row in self.list()):raise ValueError('別の表示名にしてください。')
            key='user_'+secrets.token_hex(12)
            self.folder.mkdir(parents=True,exist_ok=True)
            with tempfile.TemporaryDirectory(dir=self.folder) as scratch:
                sample=Path(scratch)/'sample.wav'
                sample.write_bytes(wav)
                temp=sample.with_suffix('.gguf')
                make_voice(sample,temp)
                item=dict(id=key,name=label,sha256=digest(temp))
                target=self.folder/(key+'.voice.gguf')
                temp.rename(target)
                (self.folder/(key+'.json')).write_text(json.dumps(item,ensure_ascii=False),'utf8')
                self.rows.append(item)
                VOICES[key]=target
                return item
