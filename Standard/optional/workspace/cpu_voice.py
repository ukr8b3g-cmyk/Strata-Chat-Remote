"""Strata Chat's private CPU worker. No network, Torch or GPU runtime."""
import base64
import hashlib
import os
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import wave

ROOT = Path.home() / ".local/share/strata-chat/irodori-f81ef58"
BIN = ROOT / "build/irodori-cpu"
MODEL = ROOT / "Irodori-TTS-1.3B-PDD-4step-v5-Q8_0.gguf"
DECODER = sys.argv[1] if len(sys.argv)>1 else "w768-48k"
if DECODER not in ("w384-48k", "w768-48k"):
    raise ValueError("Invalid decoder")
NATIVE = sys.platform == "win32"
if NATIVE:
    BIN, MODEL = map(Path, sys.argv[2:4])
FLAGS = subprocess.CREATE_NO_WINDOW if NATIVE else 0
LINKED = NATIVE and BIN.name in ("irodori-linked.exe", "irodori-speech.exe")


def thread_options():
    if not NATIVE:
        return ["--threads", "6"]
    # Measured only for this CPU / full topology. On all other hosts use the engine's default.
    if LINKED and os.cpu_count() == 24 and os.getenv("STRATA_LINK_THREADS") != "auto":
        import winreg
        try:
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as key:
                if winreg.QueryValueEx(key, "ProcessorNameString")[0].strip() == "AMD Ryzen 9 3900X 12-Core Processor":
                    return ["--threads", "18"]
        except OSError:
            pass
    return []


ARGS = [BIN, "worker", MODEL, *thread_options(), "--precision", "int8", "--codec-decoder", DECODER]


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
                                     encoding="utf-8", bufsize=1, creationflags=FLAGS)
        ready = json.loads(self.proc.stdout.readline())
        self.can_continue = any(x.get("name") == "original_text" for x in ready.get("model", {}).get("options", []))
        if ready.get("type") != "ready" or ready["model"]["sample_rate"] != 48000:
            raise RuntimeError(str(ready.get("error", "unexpected audio format")))

    def prime(self, audio):
        if not self.proc or not self.can_continue or self.proc.poll() is not None:
            return None
        with wave.open(io.BytesIO(base64.b64decode(audio, validate=True)), 'rb') as source:
            if source.getparams()[:3] != (1, 2, 48000) or source.getnframes() > 576000:
                return None
            pcm = source.readframes(source.getnframes())
        packet = dict(type="prime", id="prime", pcm=base64.b64encode(pcm).decode("ascii"))
        print(json.dumps(packet), file=self.proc.stdin, flush=True)
        answer = json.loads(self.proc.stdout.readline())
        if answer.get("type") == "primed" and answer.get("id") == "prime":
            return answer.get("history")
        return None

    def render(self, text, seed, style, caption=None, prefix=None, history=None):
        job = dict(type="synthesize", id="1", voice=self.voice_id if self.key else "none", text=text, seed=seed)
        if caption:
            job["voice_caption"] = caption
        if style:
            job["instructions"] = style
        if prefix and history:
            job.update(original_text=prefix[0], history=history)
        elif prefix:
            # Only the worker's own, complete mono PCM and its matching transcript.
            previous, audio = prefix
            raw = base64.b64decode(audio, validate=True)
            with wave.open(io.BytesIO(raw), 'rb') as source:
                job.update(original_text=previous, sample_rate=source.getframerate())
                seq = 0
                while chunk := source.readframes(24000):
                    packet = dict(type="chunk", id=job["id"], seq=seq, pcm=base64.b64encode(chunk).decode("ascii"))
                    print(json.dumps(packet), file=self.proc.stdin)
                    seq += 1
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
                manifest = json.loads((Path(__file__).resolve().parent / "voices.json").read_text("utf8"))
                for name, hashes in manifest.items():
                    wav = Path(__file__).resolve().parent / "voices" / (name + ".wav")
                    ref = BIN.parent.parent / "assets/voices" / (name + ".voice.gguf")
                    if (ref.is_file() and hashlib.sha256(ref.read_bytes()).hexdigest()==hashes[1] and
                            (not wav.exists() or hashlib.sha256(wav.read_bytes()).hexdigest()==hashes[0])):
                        self.bank[name] = ref
            except (OSError, ValueError):
                self.bank = {}
        if not self.bank or (speaker is not None and speaker not in self.bank):
            return False
        if self.key != "builtin-bank" or not self.proc or self.proc.poll() is not None:
            refs = []
            for name, ref in self.bank.items():
                refs.extend(("--add-voice", name + "=" + str(ref)))
            self.start(*refs)
            self.key = "builtin-bank"
        # The native worker also supports text-only conditioning with registered
        # voices. Never carry a fixed speaker over to a direct request.
        self.voice_id = speaker or "none"
        return True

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
        # Reuse an already running bank, but don't cold-load every preset for
        # someone who only uses text conditioning.
        direct = (not speaker and job.get("direct") and LINKED
                  and self.key == "builtin-bank" and self.proc and self.proc.poll() is None
                  and os.getenv("STRATA_SHARED_BANK") != "0")
        if NATIVE and (speaker or direct) and os.getenv("STRATA_PRESET_BANK") != "0":
            if self.preset_bank(speaker):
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
                            subprocess.run([BIN, "voice", sample, voice, "--model", MODEL],
                                           stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, timeout=60, check=True, creationflags=FLAGS)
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
                                   stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, timeout=60, check=True, creationflags=FLAGS)
                    self.start("--add-voice", "ref=" + str(voice))
                self.key = key

    def speak(self, job):
        self.prepare(job)
        args = (job["text"], job["seed"], job.get("style_caption"),
                job.get("voice_caption") if job.get("direct") else None)
        prefix = job.get("preceding_audio") if self.can_continue else None
        history = job.get("encoded_history") if prefix else None
        try:
            if history:
                try:
                    data = self.render(*args, prefix=prefix, history=history)
                except RuntimeError:
                    if self.proc.poll() is not None:
                        raise
                    history = None
                    data = self.render(*args, prefix=prefix)
            else:
                data = self.render(*args, prefix=prefix)
        except RuntimeError:
            if not prefix or self.proc.poll() is not None:
                raise
            # Prefix length and the current utterance share the model's token budget.
            # A rejected pair has emitted no audio to the client. Retry this part alone.
            data = self.render(*args)
            self.timing["prefix_fallback"] = True
            prefix = None
        self.timing["primed"] = bool(prefix and history)
        self.timing["continued"] = bool(prefix)
        self.timing["prefix_supported"] = self.can_continue
        return data


if __name__ == "__main__":
    speaker = Speaker()
    try:
        for line in sys.stdin:
            try:
                job = json.loads(line)
                if job.get("prime"):
                    response = {"ok": True, "history": speaker.prime(job["prime"])}
                elif job.get("prepare"):
                    speaker.prepare(job)
                    response = {"ok": True}
                else:
                    response = {"ok": True, "wav": base64.b64encode(speaker.speak(job)).decode("ascii"), "timing": speaker.timing}
            except Exception as exc:
                speaker.close()
                response = {"error": str(exc)}
            if response.get("ok"):
                response["engine"] = ("cpu_" if NATIVE else "cpu_wsl_") + ("fast" if DECODER == "w384-48k" else "balance")
            print(json.dumps(response), flush=True)
            # Avoid keeping transcripts or audio buffers while waiting for the next request.
            line = job = response = None
    finally:
        speaker.close()
