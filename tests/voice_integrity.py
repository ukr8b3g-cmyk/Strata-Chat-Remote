"""Exercise failure and restore paths without a model or the user's profile."""
import base64
import io
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from threading import Event
from zipfile import ZipFile
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import local_tts as tts
import voice_bank as bank

def streaming():
    tts.set_purge(True, 30, 'cpu_balance')
    assert tts.status()['selected']=='cpu_balance' and tts.status()['loaded'] is None
    text='今日はいい天気ですね。少しだけ散歩をしましょう。公園で花を見て、お茶を飲みましょう。家に帰ったら、またお話を聞かせてくださいね。これが最後の一文です。合言葉は、青い空です。'
    parts=tts.reading_parts(text,fast_start=True)
    assert 16<=len(parts[0])<=34 and ''.join(parts)==text and parts[0].endswith('。')
    assert tts.reading_parts('あ'*60,fast_start=True)==['あ'*60]
    lines = ['最初の一文です。', '音声の途中で合成に失敗したら、未再生の部分だけ小さく分けて再合成します。', '最後の合言葉は青い空です。']
    events, calls = [], []
    cancel = Event()
    def render(line):
        calls.append(line)
        if line == lines[1]:
            raise tts.SegmentFailure('retry')
        return line

    tts._stream_parts(lines, render, events.append, cancel, True)
    assert events.pop() == {'done': True}
    assert ''.join(event['wav'] for event in events) == ''.join(lines)
    assert calls.count(lines[0]) == calls.count(lines[1]) == 1
    assert len(events) > len(lines) and events[-1]['segment'] == events[-1]['total'] == len(events)
    events.clear()
    def interrupt(line):
        if line == lines[1]:
            cancel.set()
        return line
    tts._stream_parts(lines, interrupt, events.append, cancel, True)
    assert len(events) == 1 and events[0]['wav'] == lines[0]
    cancel.clear()
    events.clear()
    calls.clear()
    def fail(line):
        calls.append(line)
        raise tts.SegmentFailure('fail')
    try:
        tts._stream_parts(lines, fail, events.append, cancel, True)
        raise AssertionError('reported completion after failure')
    except tts.SegmentFailure:
        assert len(calls) == 2 and not events
    print('PASS ordered retry, cancellation, persistent synthesis failure')

def archives():
    sample = (Path(__file__).resolve().parents[1] / 'voices' / 'yui.wav').read_bytes()
    enc = lambda raw: base64.b64encode(raw).decode('ascii')
    with TemporaryDirectory() as tmp:
        bank.configure(Path(tmp) / 'origin')
        key = bank.handle('/voice-cache', {'wav': enc(sample)})['reference']
        doc = dict(format='strata-voices-1',voices=[dict(name='テスト',reference=key)]*2)
        data = bank.handle('/voice-export', doc)
        bank.configure(Path(tmp) / 'restored')
        assert bank.handle('/voice-import', data) == doc
        assert bank.path(key).read_bytes() == sample
        bank.configure(Path(tmp) / 'reject')
        for label, file in [('hash', key+'.wav'), ('path', '../outside.wav')]:
            buf = io.BytesIO()
            with ZipFile(buf, 'w') as z:
                z.writestr('voices.json', json.dumps(doc))
                z.writestr(file, sample[:-1]+bytes([sample[-1]^1]))
            try:
                bank.handle('/voice-import', {'zip':enc(buf.getvalue())})
                raise AssertionError(label)
            except ValueError:
                assert not bank.folder.exists()
        assert not (Path(tmp)/'outside.wav').exists()
        print('PASS voice archive round trip, shared sample, corrupted and unexpected files rejected')

if __name__ == '__main__':
    streaming()
    archives()
