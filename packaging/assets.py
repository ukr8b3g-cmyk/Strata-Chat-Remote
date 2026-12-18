"""Build-time model lock. No model weights are included in the installer."""
import hashlib,json,urllib.request as http,concurrent.futures
from pathlib import Path
repos={
'cpu':('sakasegawa/Irodori-TTS-v5-Small-PDD-4step-GGUF','555e378bc9b97d75ea17888bfc2c03dcd256d479',['Irodori-TTS-1.3B-PDD-4step-v5-Q8_0.gguf']),
'haas15_q8':('Holy-fox/haas-ja-v1.5-GGUF','e15adeb0457df44b70fa6b0d3dfcd61d1126b516',['Haas-616M-ja-v1.5-Q8_0.gguf']),
'haas15_q4':('Holy-fox/haas-ja-v1.5-GGUF','e15adeb0457df44b70fa6b0d3dfcd61d1126b516',['Haas-616M-ja-v1.5-Q4_K.gguf']),
'haas':('StudioYebisu-ship-it/Haas-ja-v1.0-Ternary','ca524571ffb88d048abf3fba3211e2e2d1fad9e4',['haas-ja-ternary.safetensors']),
'whisper':('Systran/faster-whisper-base','ebe41f70d5b6dfa9166e2c581c45c9c0cfc57b66',['config.json','model.bin','tokenizer.json','vocabulary.txt']),
'codec':('Aratako/Semantic-DACVAE-Japanese-32dim','47376ee24834d7a05a48ebabfe3cde29b3c5e214',['weights.pth']),
'watermark':('sony/silentcipher','a1c4d021905e0dc5b24be5f68db5fc4dba410ee1',['44_1_khz/73999_iteration/'+f for f in ['dec_c.ckpt','dec_m_0.ckpt','enc_c.ckpt','hparams.yaml']]),
}
for n,rev in [(2,'13233a00063cfd5fd7b8252fcc9a489771fba70e'),(4,'a18e2a2f21398e3b870af86110804d551a6d216c')]:
 repos['pdd'+str(n)]=(f'dena-ai/Irodori-TTS-v5-Small-PDD-{n}step',rev,['model.safetensors','tokenizer/tokenizer.json','tokenizer/tokenizer_config.json'])
def lock(key):
 repo,rev,files=repos[key]
 data=json.load(http.urlopen(f'https://huggingface.co/api/models/{repo}/revision/{rev}?blobs=true',timeout=30))
 assert data['sha']==rev
 rows=[]
 for name in files:
  i=next(r for r in data['siblings'] if r['rfilename']==name)
  url=f'https://huggingface.co/{repo}/resolve/{rev}/{name}'
  sha=i.get('lfs',{}).get('sha256')
  if not sha:
   assert i['size']<10000000
   sha=hashlib.sha256(http.urlopen(url,timeout=40).read()).hexdigest()
  rows.append(dict(file=name,url=url,size=i['size'],sha=sha))
 print(key,sum(r['size'] for r in rows))
 return key,rows
with concurrent.futures.ThreadPoolExecutor(5) as pool:
 result=dict(pool.map(lock,repos))
Path('models.json').write_text(json.dumps(result,indent=2)+'\n','utf8')
