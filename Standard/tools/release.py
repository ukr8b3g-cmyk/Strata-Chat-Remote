"""Build a local preview from the reviewed file inventory."""
import hashlib, json, re, tempfile
from pathlib import Path
from zipfile import ZipFile
from core.layout import ROOT, HOME
from tools.build_portable import build
from tools.build_template import files

def verify(z):
    prefix='Strata Chat/'
    names={n[len(prefix):] for n in z.namelist() if n.startswith(prefix)}
    if len(names)!=len(z.namelist()) or z.testzip(): raise ValueError('ZIP paths or CRC')
    for n in names:
        if n in ('app/models.json','app/manifest.json','app/presets/standard.json','app/downloads.json'):
            config=z.read(prefix+n)
            if re.search(rb'(?:192\.168\.|10\.\d+\.\d+\.|172\.(?:1[6-9]|2\d|3[01])\.)|"(?:apiKey|api_key|pairingSecret|password)"\s*:\s*"[^"]+',config):
                raise ValueError('private settings in '+n)
        if n=='app/runtime/pip/_vendor/certifi/cacert.pem':
            if b'PRIVATE KEY' in z.read(prefix+n):raise ValueError(n)
            continue
        if '..' in Path(n).parts or re.search(r'(^|/)(\.env[^/]*|\.git|__pycache__|results|data/.+|models/(llm|tts|asr|runtime)/.+)$|\.(part|key|pem|sqlite3.*|log|tmp|wav|safetensors)$',n,re.I):
            raise ValueError(n)
        data=z.read(prefix+n)
        if n.endswith(('.py','.js','.md','.json','.html','.cmd','.ps1','.cjs','.jsonl','.txt','.yaml','.yml')) and re.search(rb'(?i)(?:[a-z]:[\\/]+(?:Users[\\/]+links|Codex[\\/]+(?:Projects|Work))|\bsk-[a-z0-9_-]{24,}|gh[pousr]_[a-z0-9]{30,}|-----BEGIN (?:RSA |OPENSSH )?PRIVATE KEY-----)',data):
            raise ValueError('private content in '+n)
    import posixpath
    for n in names:
        if not n.endswith('.md') or n.startswith(('app/runtime/','app/adapters/','app/notices/','optional/')):continue
        for link in re.findall(r'\]\(([^)]+)\)',z.read(prefix+n).decode('utf8')):
            if link.startswith(('https://','http://','#','mailto:')):continue
            target=posixpath.normpath(posixpath.join(posixpath.dirname(n),link.split('#')[0]))
            if target not in names and not any(x.startswith(target+'/') for x in names):raise ValueError((n,target))
    manifest=json.loads(z.read(prefix+'app/manifest.json'))
    for n in [manifest['entry'],'app/portable.layout','app/runtime/python.exe','tools/Check-Standard.cmd','tools/Prepare-Voice.cmd','app/AGENTS.md','app/docs/human/UPDATE.md','app/THIRD_PARTY.md','app/LICENSE']:
        if n not in names: raise ValueError(n)
    for command in manifest["operations"].values():
        for word in command.split():
            if word.endswith((".exe",".py",".cmd",".cjs",".jsonl")) and word not in names:
                raise ValueError("manifest command path "+word)
    for row in json.loads(z.read(prefix+'app/assets/voices/standard.json')):
        if hashlib.sha256(z.read(prefix+'app/'+row['file'])).hexdigest()!=row['sha256']: raise ValueError(row['id'])
    return manifest['version']

def main():
    if HOME!=ROOT: raise ValueError('Build from Standard source')
    version=json.loads((ROOT/'manifest.json').read_bytes())['version']
    if not re.fullmatch(r'\d+\.\d+\.\d+-preview\.\d+',version): raise ValueError('preview version')
    allowed=set((ROOT/'tools/package-files.txt').read_text('utf8').splitlines())
    paths=list(files())
    if {name for _,name in paths}!=allowed or len(paths)!=len(allowed): raise ValueError('Review tools/package-files.txt')
    folder=ROOT/'out'
    folder.mkdir(exist_ok=True)
    dest=folder/f'Strata-Chat-{version}-Windows-x64.zip'
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        path=Path(tmp)/dest.name
        build(path)
        with ZipFile(path) as z:
            if verify(z)!=version: raise ValueError('version mismatch')
        digest=hashlib.sha256(path.read_bytes()).hexdigest()
        path.replace(dest)
        dest.with_suffix('.zip.sha256').write_text(digest+'  '+dest.name+'\n',encoding='ascii')
    print(dest, 'Local preview only. Check media rights and live test record before publication.')
if __name__=='__main__':main()
