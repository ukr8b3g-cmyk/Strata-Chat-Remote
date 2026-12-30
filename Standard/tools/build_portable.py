"""Assemble the Windows portable edition without copying a user profile."""
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
from tools.build_template import files
from core.layout import ROOT,HOME
import hashlib, json,sys

def content():
    if ROOT!=HOME:
        for path,_ in files():
            yield path.relative_to(HOME).as_posix(),path.read_bytes()
        yield 'app/portable.layout',b'1\n'
        return
    for path,name in files():
        raw=path.read_bytes()
        if name in ('Strata Chat.exe','はじめに.html') or name.startswith(('optional/','tools/')):
            yield name,raw
        elif name.endswith('.cmd') and '/' not in name:
            if name=='Start.cmd':
                raw=b'@echo off\r\nstart "" "%~dp0..\\Strata Chat.exe"\r\n'
            else:
                raw=raw.replace(b'%~dp0',b'%~dp0..\\').replace(b'runtime\\python',b'app\\runtime\\python')
            yield 'tools/'+name,raw
        else:
            if name=='runtime/python312._pth':
                raw=raw.replace(b'import site',b'..\\..\r\nimport site')
            if name=='manifest.json':
                doc=json.loads(raw)
                for section in doc.values():
                    if isinstance(section,dict):
                        for key,val in section.items():
                            if isinstance(val,str) and '.cmd' in val and '/' not in val:section[key]='tools/'+val
                doc['sourceEntry']='tools/Start.cmd'
                raw=json.dumps(doc,ensure_ascii=False,indent=2).encode('utf8')
            if name.endswith('.md') and not name.startswith('adapters/reading_runtime/'):
                text=raw.decode('utf-8')
                import re
                text=re.sub(r'(\]\((?:\.\./)*)(optional/|tools/)',r'\1../\2',text)
                raw=text.encode('utf-8')
            yield 'app/'+name,raw
    yield 'app/portable.layout',b'1\n'

def build(dest):
    dest.parent.mkdir(parents=True,exist_ok=True)
    hashes={}
    folder='Strata Chat/'
    with ZipFile(dest,'x',ZIP_DEFLATED,compresslevel=6) as archive:
        for sub in ['models','data']:archive.mkdir(folder+sub+'/')
        for key,raw in content():
            if key in hashes or '..' in Path(key).parts or Path(key).is_absolute():raise ValueError(key)
            hashes[key]=hashlib.sha256(raw).digest()
            archive.writestr(folder+key,raw)
    with ZipFile(dest) as archive:
        assert len(archive.infolist())==len(hashes)+2
        for key,value in hashes.items():
            assert hashlib.sha256(archive.read(folder+key)).digest()==value,key
        report=dict(files=len(hashes),expanded=sum(f.file_size for f in archive.infolist()),compressed=dest.stat().st_size,
                    sha256=hashlib.sha256(dest.read_bytes()).hexdigest())
    print(json.dumps(report))
if __name__=='__main__':
    build(Path(sys.argv[1]) if len(sys.argv)>1 else HOME/'out'/'Strata-Chat-Windows-x64.zip')
