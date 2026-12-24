from pathlib import Path
import zipfile,hashlib
voice_files={Path('voices',name+'.wav') for name in 'little maid nanoda kind osaka hakata ai butler gent rin emma kei nobunaga yui'.split()}
def make(name,paths):
    with zipfile.ZipFile('build/'+name+'.zip','w',zipfile.ZIP_DEFLATED) as z:
        z.writestr("remote-package.txt","Strata Chat Remote 0.3.0\n")
        for p in sorted(set(paths)):
            if not p.is_file() or "__pycache__" in p.parts:continue
            if p.parts[0]=="wheels" and not p.name.startswith(("argbind-0.3.9-","randomname-0.2.1-")):continue
            if p.parts[0] in ("gpu","haas_ja") and ("training" in p.parts or (p.suffix!=".py" and p.name!="LICENSE")):continue
            name=p.relative_to("build/bundle") if p.is_relative_to("build/bundle") else p.relative_to("build") if p.parts[0]=="build" else p
            if p not in voice_files and p not in bank and p.suffix.lower() in ['.wav','.key','.sqlite3','.gguf','.safetensors','.log','.dat','.pth','.pyc']:raise ValueError(str(p))
            z.write(p,name)
paths=[Path(x) for x in """art_engine.py art_prompt.py art_storage.py art.js eco.js eco.py edge_receive.py EdgeSetup.cmd focus.js local_strata.py meguru_guide.js meguru.js meguru.py meguru.txt memory_task.py memory.js proactive.js recall.py share.css share.js sing_engine.py sing.js singing.py song_reading.py speech_level.js sqlite_reads.py vision_detail.py build/native/EdgeShare.exe native/EdgeShare.ps1 native/irodori-linked.exe native/irodori-speech.exe native/sing-live.exe native/WORLD-LICENSE.txt edge-share/extract.js edge-share/manifest.json edge-share/worker.js app.py agent_loop.py app.js companion.js avatar-actions.png topic.js studio.js reference.js studio.css avatar.png avatar-gestures.png avatar-full.png voice_bank.py acting.js index.html voice_talk.js voice_mic.js media.js media.py haas_gguf.py haas15.txt haas15/speech.dll haas15/speech-vulkan.dll haas15/speech-LICENSE haas15/ggml-LICENSE setup.js characters.js extras.js style.css StrataChat.ico logo.svg network.py components.py switch_client.py web_lookup.py local_tts.py cpu_voice.py native/irodori-cpu.exe native/Setup.ps1 native/voices.json native/LICENSE native/UNICODE-LICENSE.txt native/NOTICE.md tts_worker.py desktop.py pet.py pet-beret.png gpu.txt haas.txt whisper.txt models.json build/StrataChat.exe LICENSE THIRD_PARTY.md README.md README.ja.md""".split()]
screens=[Path('docs/images', x+'.png') for x in ('title','model-quick','settings-search','chat-home','chat-connection','chat-voices','model-load','model-defaults','asr-defaults','lm-models','lm-menu','lm-local','lm-settings','strata-server','strata-model','remote-setup','voice-setup','talk-compact','talk-details','loop-settings','loop-sources','avatar-settings','avatar-listen','avatar-read')]
paths.extend(screens)
paths.extend(Path('docs/images/stamps').glob('*.webp'))
bank={Path('native',p.stem+'.voice.gguf') for p in voice_files}
paths.extend(bank)
paths.extend(voice_files)
paths.append(Path('voices/miu.mp3'))
assert all(f.is_file() for f in paths)
for d in ['gpu','haas_ja','wheels','build/bundle/runtime']:
    paths.extend(Path(d).rglob('*'))
make('main',paths)
make('switch',screens+[Path('build/StrataModelSwitch.exe'),Path('LICENSE'),Path('README.md'),Path('README.ja.md'),Path('THIRD_PARTY.md')])
