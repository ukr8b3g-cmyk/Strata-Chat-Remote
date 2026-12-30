"""Persistent CPU speech.cpp adapter, one precomputed voice per worker."""
import base64
import io
import json
import subprocess
import threading
import wave
from pathlib import Path

BIN = Path(__file__).resolve().parents[1]/"native"/"irodori-speech.exe"

def wav(pcm):
    out = io.BytesIO()
    with wave.open(out, "wb") as f:
        f.setparams((1, 2, 48000, 0, "NONE", "not compressed"))
        f.writeframes(pcm)
    return out.getvalue()


class Speaker:
    def __init__(self):
        self.lock = threading.Lock()
        self.key = self.proc = None

    def close(self):
        proc, self.proc, self.key = self.proc, None, None
        if proc:
            if proc.poll() is None:
                proc.terminate()
                proc.wait(timeout=5)
            proc.stdin.close()
            proc.stdout.close()

    def prepare(self, model, decoder, voice):
        key = (model, decoder, voice)
        if self.key == key and self.proc and self.proc.poll() is None:
            return
        self.close()
        args = [BIN, "worker", model, "--precision", "int8", "--codec-decoder", decoder,
                "--add-voice", "selected=" + str(voice)]
        self.proc = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            encoding="utf-8", bufsize=1, creationflags=subprocess.CREATE_NO_WINDOW)
        data = json.loads(self.proc.stdout.readline())
        if data.get("type") != "ready" or data["model"]["sample_rate"] != 48000:
            raise RuntimeError("読み上げエンジンを準備できません。")
        self.key = key

    def render(self, text):
        job = dict(type="synthesize", id="1", voice="selected", text=text, seed=42)
        print(json.dumps(job, ensure_ascii=False), file=self.proc.stdin, flush=True)
        pcm = bytearray()
        for line in self.proc.stdout:
            event = json.loads(line)
            if event["type"] == "chunk":
                pcm.extend(base64.b64decode(event["pcm"], validate=True))
            elif event["type"] == "end":
                if event["stop"] == "complete" and len(pcm) == 2 * event["samples"] and pcm:
                    self.timing = {k.replace("_seconds", "_ms"): round(event[k] * 1000, 1) for k in
                                   ("text_seconds", "sampling_seconds", "codec_seconds")
                                   if isinstance(event.get(k), (int, float))}
                    self.timing["audio_ms"] = round(len(pcm) / 96)
                    return wav(pcm)
                break
            else:
                raise RuntimeError(str(event.get("error", event["type"])))
        raise RuntimeError("Incomplete CPU audio")

