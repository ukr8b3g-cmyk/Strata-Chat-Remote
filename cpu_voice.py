"""Strata Chat's private Windows CPU worker. No network, Torch or GPU runtime."""
import base64
import io
import hashlib
import os
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import wave

BIN, MODEL, DECODER = sys.argv[1:4]
if DECODER not in ("w384-48k", "w768-48k"):
    raise ValueError("Invalid decoder")
ARGS = [BIN, "worker", MODEL, "--precision", "int8", "--codec-decoder", DECODER]

threads = os.environ.get("IRODORI_THREADS", "")
if threads.isdigit() and 1 <= int(threads) <= 64:
    ARGS.extend(("--threads", threads))


def wav(pcm):
    out = io.BytesIO()
    with wave.open(out, "wb") as f:
        f.setparams((1, 2, 48000, 0, "NONE", "not compressed"))
        f.writeframes(pcm)
    return out.getvalue()


class Speaker:
    def __init__(self):
        self.embeddings = {}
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
                                     encoding="utf-8", bufsize=1, creationflags=subprocess.CREATE_NO_WINDOW)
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

    def preset_bank(self, speaker):
        # Only precomputed, verified built-in voices. Never store personal references.
        if getattr(self, "bank", None) is None:
            self.bank = {}
            try:
                manifest = json.loads((Path(BIN).parent / "voices.json").read_text("utf8"))
                for name, hashes in manifest.items():
                    wav = Path(BIN).parent.parent / "voices" / (name + ".wav")
                    ref = Path(BIN).parent / (name + ".voice.gguf")
                    if wav.is_file() and ref.is_file() and hashes == [
                            hashlib.sha256(p.read_bytes()).hexdigest() for p in (wav, ref)]:
                        self.bank[name] = ref
            except (OSError, ValueError):
                self.bank = {}
        if speaker not in self.bank:
            return False
        if self.key != "builtin-bank" or not self.proc or self.proc.poll() is not None:
            refs = []
            for name, ref in self.bank.items():
                refs.extend(("--add-voice", name + "=" + str(ref)))
            self.start(*refs)
            self.key = "builtin-bank"
        self.voice_id = speaker
        return True

    def encode(self, sample, voice):
        # Reuse only bundled presets. Personal references and temporary WAVs are excluded.
        key = None
        if sample.parent == Path(__file__).resolve().parent / "voices" and os.getenv("IRODORI_CACHE") != "0":
            model = Path(MODEL).stat()
            key = (model.st_size, model.st_mtime_ns, hashlib.sha256(sample.read_bytes()).digest())
            if key in self.embeddings:
                voice.write_bytes(self.embeddings[key])
                return
        subprocess.run([BIN, "voice", sample, voice, "--model", MODEL],
                       stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                       creationflags=subprocess.CREATE_NO_WINDOW, timeout=60, check=True)
        if key is not None:
            if len(self.embeddings) >= 16:
                self.embeddings.pop(next(iter(self.embeddings)))
            self.embeddings[key] = voice.read_bytes()

    def prepare(self, job):
        seed = job["seed"]
        caption = job.get("voice_caption")
        style = job.get("anchor_style")
        speaker = job.get("speaker")
        if speaker and speaker.startswith("user-"):
            if "reference_wav" in job:
                self.key = None
                self.user_clip = base64.b64decode(job.pop("reference_wav"), validate=True)
                self.user_ref = speaker
            if self.user_ref != speaker:
                raise ValueError("Missing reference for selected voice")
        else:
            self.user_ref = self.user_clip = None
        self.voice_id = "ref"
        if speaker and os.getenv("STRATA_PRESET_BANK") != "0" and self.preset_bank(speaker):
            return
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
                            self.encode(sample, voice)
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
                    self.encode(sample, voice)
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
                response["engine"] = "cpu_fast" if DECODER == "w384-48k" else "cpu_balance"
            print(json.dumps(response), flush=True)
    finally:
        speaker.close()
