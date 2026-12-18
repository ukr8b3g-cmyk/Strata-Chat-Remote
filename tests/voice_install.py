"""Run via installed runtime/python.exe with a disposable LOCALAPPDATA."""
from pathlib import Path
import sys, uuid, base64, wave, json, traceback
import app, components, local_tts, media

assert Path(app.__file__).resolve().parent==Path.cwd()
out=Path(sys.argv[1]).resolve()
out.mkdir(exist_ok=True,parents=True)
errors=[]
for engine in sys.argv[2:]:
    try:
        if engine in components.ASR or engine==media.haas_gguf.GPU:
            result=media.transcribe((out.parent/'w768-48k.wav').read_bytes(),engine)
            print(engine, result,flush=True)
            assert result.strip()
            continue
        options=dict(engine=engine,gender='female',preset='woman_bright',style='natural',
                     mode='direct',job=str(uuid.uuid4()),text='こんにちは。音声の動作を確認します。')
        assert app.dispatch('/tts-prepare',options)['ready']
        status=app.dispatch('/tts-status',{})
        print(status,flush=True)
        assert status['loaded']==engine
        packets=[]
        local_tts.read(options,packets.append)
        assert packets[-1]['done']
        wav=out/(engine+'-'+options['job'][:6]+'.wav')
        wav.write_bytes(base64.b64decode(packets[0]['wav']))
        with wave.open(str(wav)) as audio:
            assert audio.getframerate()==48000 and audio.getnframes()>24000
            print('PASS',wav.name,audio.getframerate(),round(audio.getnframes()/audio.getframerate(),2),flush=True)
    except Exception:
        traceback.print_exc()
        errors.append(engine)
    finally:
        local_tts.release()
        assert local_tts.status()['phase']=='idle'
if errors:sys.exit('FAIL '+str(errors))
