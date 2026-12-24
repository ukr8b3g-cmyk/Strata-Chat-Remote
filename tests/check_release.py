"""Verify --extract outputs, Japanese docs and setup screenshots, hashes and the packaged file list."""
from pathlib import Path
from zipfile import ZipFile
import sys, hashlib, re

root=Path(sys.argv[1])
dist=Path(sys.argv[2]) if len(sys.argv)>2 else Path('dist')
for line in (dist/'SHA256SUMS.txt').read_text('ascii').splitlines():
    sha,filename=line.split()
    assert hashlib.sha256((dist/filename).read_bytes()).hexdigest().upper()==sha,filename
for name,archive in [('StrataChat','main'),('StrataModelSwitch','switch')]:
    app=root/name
    with ZipFile('build/'+archive+'.zip') as z:
        paths=z.namelist()
        assert len(paths)==len(set(p.lower() for p in paths))
        assert set(paths)=={p.relative_to(app).as_posix() for p in app.rglob('*') if p.is_file()}
        voices={'voices/'+key+'.wav' for key in 'little maid nanoda kind osaka hakata ai butler gent rin emma kei nobunaga yui'.split()} if archive=='main' else set()
        assert z.read('LICENSE')==Path('LICENSE').read_bytes()
        assert b'MIT License' in z.read('LICENSE')
        if archive=='main':
            for license_path in ('haas15/speech-LICENSE','haas15/ggml-LICENSE','gpu/LICENSE','gpu/silentcipher/LICENSE','haas_ja/LICENSE','gpu/dacvae/LICENSE','runtime/LICENSE.txt'):
                assert len(z.read(license_path)) > 900,license_path
            for lib in ('pip','pypdf','pillow'):
                assert any(p.startswith('runtime/'+lib+'-') and '/licenses/license' in p.lower() for p in paths),lib
            from io import BytesIO
            wheels=[p for p in paths if p.startswith('wheels/')]
            assert len(wheels)==2
            for wheel in wheels:
                with ZipFile(BytesIO(z.read(wheel))) as whl:
                    assert any('/licenses/license' in p.lower() for p in whl.namelist()),wheel
            assert z.read('native/EdgeShare.exe')==Path('build/native/EdgeShare.exe').read_bytes()
            assert len([p for p in paths if p.startswith('docs/images/stamps/')])>=4
            assert 'pet-white.png' not in paths
            assert {p for p in paths if p.endswith(('.mp3','.flac'))}=={'voices/miu.mp3'}
            assert hashlib.sha256(z.read('voices/miu.mp3')).hexdigest()=='de66fdfc1f9a5be7ad49bb029e9ae2aa929441b6fa6daa584fb766554cf388c8'
            for asset in ['native/irodori-cpu.exe','native/Setup.ps1','native/voices.json','native/LICENSE','native/NOTICE.md','native/UNICODE-LICENSE.txt','haas15/speech.dll','haas15/speech-vulkan.dll','haas15.txt','models.json','haas_gguf.py','components.py','media.py','media.js','setup.js','avatar.png','avatar-full.png','studio.js','studio.css','voice_bank.py','pet.py','pet-beret.png','acting.js','voice_talk.js','local_tts.py','cpu_voice.py','app.js','topic.js','app.py','agent_loop.py','web_lookup.py','companion.js','avatar-actions.png','extras.js','index.html','style.css']:
                assert z.read(asset)==Path(asset).read_bytes()
        assert {p for p in paths if p.lower().endswith('.wav')}==voices
        assert len({hashlib.sha256(z.read(p)).digest() for p in voices})==len(voices)
        for path in paths:
            original=z.read(path)
            assert original==(app/path).read_bytes(),path
            if not path.startswith(('runtime/','wheels/')) and path not in (name+'.exe','remote-package.txt','native/EdgeShare.exe'):
                assert original==Path(path).read_bytes(),path
            if path in voices:
                assert original==Path(path).read_bytes() and original[:4]==b'RIFF'
                continue
            if path in {'native/'+Path(v).stem+'.voice.gguf' for v in voices}:
                assert original[:4]==b'GGUF' and len(original)<100000
                continue
            assert not path.lower().endswith(('.wav','.key','.sqlite3','.gguf','.safetensors','.log','.dat','.pth','.pyc')),path
            assert not path.startswith(('tests/','build/','dist/')),path
            if not path.startswith(('runtime/','wheels/')):
                markers=[b'mock-12345',str(Path.cwd()).encode(),str(Path.home()).encode()]
                for marker in markers:
                    assert marker.lower() not in original.lower() and marker.decode().lower().encode('utf-16le') not in original.lower(),path
                for payload in (original,original.replace(b'\x00',b'')):
                    assert not re.search(rb'192\.168\.0\.(?!0/16\b)\d+\b',payload),path
        screens={p for p in paths if p.startswith('docs/images/') and p.endswith('.png')}
        assert len(screens)==24 and {'docs/images/title.png','docs/images/model-quick.png','docs/images/settings-search.png','docs/images/asr-defaults.png','docs/images/model-load.png','docs/images/model-defaults.png'}<=screens and screens==set(re.findall(r'\]\((docs/images/[^)]+)\)',z.read('README.md').decode()))
        for image in screens:
            assert z.read(image)==Path(image).read_bytes(),image
        assert '## インストール' in z.read('README.md').decode()
        for doc in ('README.md' ,'README.ja.md','THIRD_PARTY.md'):
            assert z.read(doc)==Path(doc).read_bytes()
            for link in re.findall(r'\]\(([^)]+)\)',z.read(doc).decode()):
                if link.startswith('#'):
                    assert link[1:] in re.findall(r'^#+ (.+)$',z.read(doc).decode().replace('\r',''),re.M),link
                elif '#' in link and not link.startswith('https://'):
                    target,anchor=link.split('#',1)
                    assert target in paths and anchor in re.findall(r'^#+ (.+)$',z.read(target).decode().replace('\r',''),re.M),link
                else:
                    assert link.startswith('https://') or link in paths,link
        if archive=='main':
            assert {'runtime/PIL/Image.py','runtime/pypdf/__init__.py','runtime/pythonw.exe','runtime/python.exe'}<=set(paths)
            assert any('pillow-' in p and 'license' in p.lower() for p in paths)
        print('PASS',name,len(paths),'files, source docs, links, SHA256, package contents')
