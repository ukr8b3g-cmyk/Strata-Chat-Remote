"""Strata Chat's private WSL worker. No network, Torch or GPU runtime."""
import base64
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import wave

BIN, MODEL, DECODER = sys.argv[1:4]
ARGS = [BIN, "worker", MODEL, "--threads", "6", "--precision", "int8", "--codec-decoder", DECODER]


def wav(pcm):
    out = io.BytesIO()
    with wave.open(out, "wb") as f:
        f.setparams((1, 2, 48000, 0, "NONE", "not compressed"))
        f.writeframes(pcm)
    return out.getvalue()


class Speaker:
    def __init__(self):
        self.proc = self.key = None
        self.user_ref = self.user_clip = None

    def close(self):
        proc, self.proc, self.key = self.proc, None, None
        if proc:
            proc.terminate()
            try:
                proc.wait(timeout=2)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
            proc.stdin.close()
            proc.stdout.close()

    def start(self, *extra):
        self.close()
        self.proc = subprocess.Popen([*ARGS, *extra], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     encoding="utf-8", bufsize=1)
        ready = json.loads(self.proc.stdout.readline())
        if ready.get("type") != "ready" or ready["model"]["sample_rate"] != 48000:
            raise RuntimeError(str(ready.get("error", "unexpected audio format")))

    def render(self, text, seed, style, caption=None):
        job = dict(type="synthesize", id="1", voice=self.voice_id if self.key else "none", text=text, seed=seed)
        if caption:
            job["voice_caption"] = caption
        if style:
            job["instructions"] = style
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

    def prepare(self, job):
        seed = job["seed"]
        caption = job.get("voice_caption")
        style = job.get("anchor_style")
        speaker = job.get("speaker")
        if speaker and speaker.startswith("user-"):
            if "reference_wav" in job:
                self.user_clip = base64.b64decode(job.pop("reference_wav"), validate=True)
                self.user_ref = speaker
            if self.user_ref != speaker:
                raise ValueError("Missing reference for selected voice")
        else:
            self.user_ref = self.user_clip = None
        self.voice_id = "ref"
        cast = tuple(job.get("cast_speakers", ()))
        if speaker and speaker in cast and len(cast) > 1 and cast != getattr(self, "unsupported", None):
            if self.key != cast or not self.proc or self.proc.poll() is not None:
                self.close()
                try:
                    with tempfile.TemporaryDirectory(prefix="strata-cast-") as folder:
                        refs = []
                        for name in cast:
                            sample = Path(__file__).resolve().parent / "voices" / (name + ".wav")
                            voice = Path(folder) / (name + ".voice.gguf")
                            subprocess.run([BIN, "voice", sample, voice, "--model", MODEL],
                                           stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, timeout=60, check=True)
                            refs.extend(("--add-voice", name + "=" + str(voice)))
                        self.start(*refs)
                        self.key = cast
                except (RuntimeError, ValueError, subprocess.SubprocessError):
                    self.close()
                    self.unsupported = cast
            if self.key == cast:
                self.voice_id = speaker
                return
        key = speaker or ((caption, seed, style) if caption and not job.get("direct") else None)
        if not self.proc or self.proc.poll() is not None or key != self.key:
            if speaker:
                self.close()
            else:
                self.start()
            if key:
                with tempfile.TemporaryDirectory(prefix="strata-speaker-") as folder:
                    voice = Path(folder) / "speaker.voice.gguf"
                    if self.user_clip:
                        sample = Path(folder) / "reference.wav"
                        sample.write_bytes(self.user_clip)
                    elif speaker:
                        sample = Path(__file__).resolve().parent / "voices" / (speaker + ".wav")
                    else:
                        audio = self.render(job["reference_text"], seed, style, caption)
                        self.close()
                        sample = Path(folder) / "sample.wav"
                        sample.write_bytes(audio)
                    subprocess.run([BIN, "voice", sample, voice, "--model", MODEL],
                                   stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, timeout=60, check=True)
                    self.start("--add-voice", "ref=" + str(voice))
                self.key = key

    def speak(self, job):
        self.prepare(job)
        return self.render(job["text"], job["seed"], job.get("style_caption"),
                           job.get("voice_caption") if job.get("direct") else None)


if __name__ == "__main__":
    speaker = Speaker()
    try:
        for line in sys.stdin:
            try:
                job = json.loads(line)
                if job.get("prepare"):
                    speaker.prepare(job)
                    response = {"ok": True}
                else:
                    response = {"ok": True, "wav": base64.b64encode(speaker.speak(job)).decode("ascii"), "timing": speaker.timing}
            except Exception as exc:
                speaker.close()
                response = {"error": str(exc)}
            if response.get("ok"):
                response["engine"] = "cpu_fast" if DECODER=="w384-48k" else "cpu_balance"
            print(json.dumps(response), flush=True)
    finally:
        speaker.close()
