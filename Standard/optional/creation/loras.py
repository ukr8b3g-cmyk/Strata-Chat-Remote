"""Validated LoRA selection from Anima Lite Portable."""
import io
import shutil
from . import art_engine as engine

class LoRASet:
    """Anima Lite's validated selection for one sd-server request."""
    def __init__(self, adapter):
        self.items=adapter if isinstance(adapter,list) else [adapter]
        self.files=[engine.LORA_DIR/item['lora'] for item in self.items]
        self.key=tuple(self.fingerprint(p) for p in self.files)
        self.aliases=['selected','selected2'][:len(self.items)]

    @staticmethod
    def fingerprint(path):
        info=path.lstat()
        return (path,info.st_dev,info.st_ino,info.st_size,info.st_mtime_ns)

    def stage(self, folder, control):
        for path,alias,expected in zip(self.files,self.aliases,self.key):
            control.check()
            shutil.copyfile(path,folder/(alias+'.safetensors'))
            if self.fingerprint(path)!=expected:
                raise ValueError('読み込み中にLoRAが変更されました。')
        return ['--lora-model-dir',str(folder),'--lora-apply-mode','forward']

    def apply(self, body):
        # The CLI removes each "<lora:...>" but leaves its separator. This
        # whitespace affects Anima's tokenizer. sd-server takes a JSON array.
        body['prompt']+=' '*len(self.items)
        body['lora']=[dict(path=name+'.safetensors',multiplier=item['loraStrength'])
                      for name,item in zip(self.aliases,self.items)]

    def verify(self, path, offset):
        with path.open('rb') as f:
            f.seek(offset)
            log=io.BytesIO(f.read())
        results=[engine.lora_result(log,name) for name in self.aliases]
        for item,result in zip(self.items,results):
            item.update(result)
