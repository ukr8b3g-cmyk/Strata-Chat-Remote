"""One optional, CPU-only MaAI process. Only the client can supply PCM.
The fixed model and the private CPU build never share a loader with ASR/TTS.
"""
import atexit
import base64
import concurrent.futures
from contextlib import suppress
import hashlib
import json
import math
import os
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]))
from core.components import component
import re
import subprocess
import threading
import time

ROOT = component("maai",Path(__file__).resolve().parent / "native" / "maai-vap")
MODEL = "MaAI-VAP-59M-medium-mc-jp-kyoto-v3-F32.gguf"
MANIFEST = "0626ddb809e9c53963f687d979ec8cb94432dd88d169c3a53db79e135547a2fa"
THREADS = 2
LEASE = 12
_serial = threading.Lock()
_stream = None
_verified = None
_owner_id = re.compile(r"[a-zA-Z0-9_-]{12,64}")


def _runtime():
    global _verified
    manifest = (ROOT / "manifest.json").read_bytes()
    if hashlib.sha256(manifest).hexdigest() != MANIFEST:
        raise ValueError("manifest")
    files = json.loads(manifest)["files"]
    if {f.name for f in ROOT.glob("*.dll")} != {f for f in files if f.endswith(".dll")}:
        raise ValueError("runtime")
    stamp = []
    for name in files:
        f = ROOT / name
        stat = f.stat()
        if f.is_symlink() or not f.is_file():
            raise ValueError("file")
        stamp.append((name, stat.st_mtime_ns, stat.st_size, stat.st_ino))
    if _verified != stamp:
        for name, expected in files.items():
            with (ROOT / name).open("rb") as handle:
                if hashlib.file_digest(handle, "sha256").hexdigest() != expected:
                    raise ValueError("digest")
        _verified = stamp


def _pair(values):
    return (isinstance(values, list) and len(values) == 2 and
            all(type(x) in (float, int) and 0 <= x <= 1 for x in values))


def _frame(event, sid, seq):
    if (event.get("type") != "prediction" or event.get("id") != sid or
            type(event.get("seq")) is not int or event["seq"] != seq):
        raise ValueError("sequence")
    row = event["frame"]
    when = row["time_sec"]
    if not (type(when) in (float, int) and math.isclose(when, (seq + 1) * .08, abs_tol=.002, rel_tol=.000001)):
        raise ValueError("time")
    bins = row["p_bins"]
    if not (isinstance(bins, list) and len(bins) == 2 and all(
            isinstance(v, list) and len(v) == 4 and _pair(v[:2]) and _pair(v[2:]) for v in bins)):
        raise ValueError("bins")
    keep = ("vad", "p_now", "p_future", "p_bins_now", "p_bins_future")
    if not all(_pair(row[k]) for k in keep):
        raise ValueError("scores")
    return {k: row[k] for k in keep}


class Stream:
    def __init__(self, owner):
        _runtime()
        self.owner = owner
        self.stopped = threading.Event()
        self.generation = -1
        self.seq = 0
        self.sid = ""
        self.touch = time.monotonic()
        # Exclude optional backend loader overrides inherited from a model studio.
        env = {k: v for k, v in os.environ.items() if not k.upper().startswith(("GGML_", "SPEECH_"))}
        env["CUDA_VISIBLE_DEVICES"] = "-1"
        self.proc = subprocess.Popen(
            [str(ROOT / "speech.exe"), "worker", str(ROOT / MODEL), "--device", "cpu", "--threads", str(THREADS)],
            cwd=ROOT, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        self.io = concurrent.futures.ThreadPoolExecutor(1, thread_name_prefix="turn-pipe")

    def _write(self, **msg):
        self.proc.stdin.write(json.dumps(msg, separators=(",", ":")).encode("ascii") + b"\n")
        self.proc.stdin.flush()

    def _read(self):
        raw = self.proc.stdout.readline(8193)
        if len(raw) > 8192 or not raw.endswith(b"\n"):
            raise ValueError("message")
        obj = json.loads(raw)
        if not isinstance(obj, dict):
            raise ValueError("message")
        return obj

    def start(self):
        event = self.io.submit(self._read).result(timeout=6)
        model = event.get("model", {})
        if (event.get("type") != "ready" or event.get("protocol") != 4 or event.get("version") != "0.20.1" or
                model.get("name") != "vap_v3_medium_mc_jp_kyoto" or model.get("device") != "CPU" or
                model.get("threads") != THREADS or model.get("sample_rate") != 16000 or
                model.get("frame_samples") != 1280 or model.get("task") != "turn_taking"):
            raise ValueError("device")
        self.touch = time.monotonic()

    def _cancel(self):
        if self.sid:
            sid, self.sid = self.sid, ""
            self._write(type="cancel", id=sid)
            reply = self._read()
            if reply.get("type") != "cancelled" or reply.get("id") != sid:
                raise ValueError("cancel")

    def _next(self, generation, pcm):
        if generation != self.generation:
            self._cancel()
            self.generation = generation
            self.seq = 0
            self.sid = "t" + str(generation)
            self._write(type="turn_taking", id=self.sid, sample_rate=16000)
        self._write(type="chunk", id=self.sid, seq=self.seq, pcm=pcm)
        values = _frame(self._read(), self.sid, self.seq)
        self.seq += 1
        return values

    def predict(self, args):
        gen, seq, pcm = args.get("generation"), args.get("seq"), args.get("pcm")
        if not (type(gen) is int and 0 <= gen <= 0x7fffffff and type(seq) is int and seq >= 0
                and isinstance(pcm, str) and len(pcm) == 6828):
            return {"ready": False, "reason": "invalid"}
        try:
            if len(base64.b64decode(pcm, validate=True)) != 5120:
                return {"ready": False, "reason": "invalid"}
        except ValueError:
            return {"ready": False, "reason": "invalid"}
        if gen < self.generation or seq != (self.seq if gen == self.generation else 0):
            return {"ready": False, "reason": "sequence"}
        self.touch = time.monotonic()
        row = self.io.submit(self._next, gen, pcm).result(timeout=.65)
        return {"ready": True, "generation": gen, "seq": seq, "frame": row,
                "ms": round((time.monotonic() - self.touch) * 1000, 3)}

    def close(self):
        self.stopped.set()
        p = self.proc
        try:
            if p.poll() is None:
                self.io.submit(self._cancel).result(timeout=.18)
                p.stdin.close()
                p.wait(timeout=.25)
        except (OSError, ValueError, EOFError, TimeoutError, subprocess.TimeoutExpired, RuntimeError):
            pass
        finally:
            if p.poll() is None:
                p.kill()
                p.wait(timeout=2)
            self.io.shutdown(wait=True, cancel_futures=True)
            # Windows can report EINVAL when closing a pipe whose reader
            # crashed while a buffered frame was being written.
            for pipe in (p.stdin, p.stdout):
                with suppress(OSError):
                    pipe.close()


def _remove():
    global _stream
    old, _stream = _stream, None
    if old:
        old.close()


def shutdown():
    with _serial:
        _remove()


def _expire(stream):
    remaining = LEASE
    while not stream.stopped.wait(remaining):
        with _serial:
            if _stream is not stream:
                return
            remaining = _stream.touch + LEASE - time.monotonic()
            if remaining <= 0:
                _remove()
                return


def dispatch(args):
    """One in-flight inference, no unbounded pending PCM queue, stale owners ignored."""
    global _stream
    if not isinstance(args, dict):
        return {"ready": False, "reason": "invalid"}
    op, owner = args.get("op"), args.get("owner", "")
    if not (isinstance(owner, str) and _owner_id.fullmatch(owner) and op in ("open", "close", "frame")):
        return {"ready": False, "reason": "invalid"}
    # Let the idle reaper finish its timestamp check without queuing up
    # a second inference behind the first one.
    if not _serial.acquire(timeout=.005 if op == "frame" else -1):
        return {"ready": False, "reason": "busy"}
    try:
        if _stream and _stream.owner != owner:
            return {"ready": False, "reason": "busy"}
        if op == "close":
            _remove()
            return {"ready": False}
        if op == "open":
            if not _stream:
                _stream = Stream(owner)
                _stream.start()
                threading.Thread(target=_expire, args=(_stream,), daemon=True).start()
            return {"ready": True, "device": "CPU", "threads": THREADS, "frameSamples": 1280}
        return _stream.predict(args) if _stream else {"ready": False, "reason": "closed"}
    except TimeoutError:
        _remove()
        return {"ready": False, "reason": "timeout"}
    except (KeyError, AttributeError, IndexError, OSError, ValueError,
            RuntimeError, subprocess.SubprocessError, OverflowError, TypeError):
        _remove()
        return {"ready": False, "reason": "unavailable"}
    finally:
        _serial.release()


atexit.register(shutdown)
