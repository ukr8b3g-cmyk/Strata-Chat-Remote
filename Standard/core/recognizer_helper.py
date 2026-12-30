"""Run optional CPU recognizers in the locally configured Python ABI.

The bundled Q4/Q8 paths never start this process. Called serially by media's
speech lock. Input is one length-prefixed recording, never a path or command.
"""
import json
from pathlib import Path
import subprocess
import sys
import threading

class Recognizer:
    def __init__(self, python, engine):
        if engine not in ('whisper', 'haas'):
            raise ValueError('認識方式を確認してください。')
        self.engine = engine
        self.worker = subprocess.Popen(
            [str(python), '-I', '-B', '-X', 'utf8', str(Path(__file__).resolve()), engine],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))

    def recognize(self, data):
        child = self.worker
        if not 0 < len(data) <= 128 * 1024**2:
            raise ValueError('音声ファイルのサイズを確認してください。')
        def expired():
            if child.poll() is None:
                child.kill()
        timeout = threading.Timer(180, expired)
        timeout.daemon = True
        timeout.start()
        try:
            child.stdin.write(len(data).to_bytes(4, 'little'))
            child.stdin.write(data)
            child.stdin.flush()
            result = json.loads(child.stdout.readline(4*1024**2))
        except (OSError, ValueError):
            raise ValueError('音声認識の補助プロセスが応答しません。部品とPythonの組み合わせを確認してください。') from None
        finally:
            timeout.cancel()
        if result.get('error'):
            raise ValueError(result['error'])
        return result['text']

    def close(self):
        child = self.worker
        try:
            child.stdin.close()
        except OSError:
            pass
        try:
            child.wait(timeout=2)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()
        child.stdout.close()


def serve(engine):
    import os
    os.environ.update(HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', HF_HUB_DISABLE_TELEMETRY='1')
    out = sys.stdout.buffer
    sys.stdout = sys.stderr
    root = Path(__file__).resolve().parents[1]
    home = root.parent if (root/'portable.layout').exists() else root
    sys.path[:0] = [str(home/'optional/workspace'), str(root), str(home)]
    inp = sys.stdin.buffer
    while header := inp.read(4):
        size = int.from_bytes(header, 'little')
        if len(header) != 4 or not 0 < size <= 128 * 1024**2:
            return
        buf = inp.read(size)
        if len(buf) != size:
            return
        try:
            import media
            result = {'text':media._recognize(buf, engine)}
        except (ImportError, AttributeError, OSError):
            result = {'error':'音声認識の追加部品、保存先、Pythonのバージョンを確認してください。'}
        except Exception:
            result = {'error':'音声を認識できません。音声形式と選択中のモデルを確認してください。'}
        finally:
            del buf
        out.write(json.dumps(result,ensure_ascii=False).encode('utf8')+b'\n')
        out.flush()


if __name__ == '__main__':
    serve(sys.argv[1])
