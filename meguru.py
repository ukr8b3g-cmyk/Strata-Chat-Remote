"""Optional Meguru CPU responder. No chat history, tools, or model-server access."""
import atexit
import json
import os
import subprocess
import sys
import threading
from pathlib import Path

import components
if __name__=="__main__":
    sys.path.insert(0,str(components.engine("meguru")/"packages"))
ROOT = components.models() / "meguru"
_lock = threading.Lock()
_compute = threading.Lock()
_owner = None
_worker = None
_running = None


class Engine:
    def __init__(self):
        import numpy as np
        import onnxruntime as ort
        from tokenizers import Tokenizer
        self.np, self.ort = np, ort
        self.tok = Tokenizer.from_file(str(ROOT / "tokenizer.json"))
        self.eos = self.tok.token_to_id("<eos>")
        so = ort.SessionOptions()
        so.intra_op_num_threads = 2
        so.enable_cpu_mem_arena = False
        so.add_session_config_entry("session.intra_op.allow_spinning", "0")
        self.session = ort.InferenceSession(str(ROOT / "model.int8.onnx"),
                                            so, providers=["CPUExecutionProvider"])
        self.empty = np.empty((42, 2, 1, 8, 0, 64), dtype=np.float32)

    def answer(self, question, run, seed=None):
        np = self.np
        ids = self.tok.encode(f"ユーザー: {question}\nアシスタント: ").ids
        if len(ids) > 128:
            return ""
        rng = np.random.default_rng(seed)
        cache, out = self.empty, []
        for _ in range(16):
            if run.terminate:
                return ""
            scores, cache = self.session.run(["logits", "present"],
                {"ids": np.asarray([ids], dtype=np.int64), "past": cache}, run)
            logits = scores[0]
            top = np.argpartition(logits, -40)[-40:]
            weights = logits[top].astype(np.float64)
            prob = np.exp((weights - weights.max()) / .2)
            token = int(rng.choice(top, p=prob / prob.sum()))
            if token == self.eos:
                break
            out.append(token)
            ids = [token]
            line = self.tok.decode(out).strip()
            if len(line) >= 4 and line.endswith(("。", "！", "!")):
                return line
        return self.tok.decode(out).strip()



def _serve():
    # stdin is control-only. Keep it responsive even during an ONNX kernel.
    from concurrent.futures import ThreadPoolExecutor
    model = Engine()
    print(json.dumps({"ready": True, "provider": model.session.get_providers()}), flush=True)
    run = None

    def reply(args, options):
        try:
            line = model.answer(args["text"], options, args["seed"])
            result = {"text": line if not options.terminate else ""}
        except Exception:
            result = {"text": ""}
        print(json.dumps(result), flush=True)

    with ThreadPoolExecutor(max_workers=1) as pool:
        for raw in sys.stdin:
            args = json.loads(raw)
            if args.get("op") == "stop":
                if run is not None:
                    run.terminate = True
            else:
                run = model.ort.RunOptions()
                pool.submit(reply, args, run)


def _write(process, args):
    process.stdin.write(json.dumps(args) + "\n")
    process.stdin.flush()


def _release():
    global _worker
    p, _worker = _worker, None
    if p is not None and p.poll() is None:
        p.terminate()
        p.wait(timeout=2)


def close():
    global _owner
    with _lock:
        _owner = None
        _release()


def _timeout(process):
    with _lock:
        if _worker is process:
            _release()


def dispatch(args):
    global _owner, _worker, _running
    owner, job, op = args.get("owner"), args.get("job"), args.get("op")
    if not isinstance(owner, str) or not 1 <= len(owner) <= 64:
        return {"ready": False}
    with _lock:
        if op == "open" and not components.ready("meguru"):
            return {"ready":False}
        if op == "open":
            _owner = owner
        elif owner != _owner:
            return {"ready": False}
        elif op == "close":
            _owner = None
            _release()
            return {"ready": False}
        elif op == "stop":
            if _running == (owner, job) and _worker:
                try:
                    _write(_worker, {"op": "stop"})
                except OSError:
                    pass
            return {}
        elif op != "reply":
            return {"ready": False}
    if not _compute.acquire(blocking=op == "open"):
        return {"busy": True}
    p = None
    try:
        with _lock:
            if owner != _owner:
                return {"ready": False}
            p = _worker
            if op == "open":
                if p and p.poll() is None:
                    return {"ready": True}
                p = _worker = subprocess.Popen(
                    [sys.executable, "-B", "-u", "-X", "utf8", str(Path(__file__).resolve())],
                    stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                    encoding="utf8", creationflags=subprocess.CREATE_NO_WINDOW,
                    env=dict(os.environ, OPENBLAS_NUM_THREADS="1", RAYON_NUM_THREADS="1"))
            else:
                text = args.get("text")
                if not p or not isinstance(job, str) or not isinstance(text, str) or not 1 <= len(text) <= 64 or not text.isprintable():
                    return {"ready": False}
                _running = owner, job
                seed = args.get("seed")
                _write(p, {"text": text, "seed": seed if type(seed) is int and seed in (0, 1) else None})
        # Keep the lock available for immediate stop/close while waiting.
        watchdog = threading.Timer(20 if op == "open" else 4, _timeout, (p,))
        watchdog.daemon = True
        watchdog.start()
        try:
            result = json.loads(p.stdout.readline())
        finally:
            watchdog.cancel()
        with _lock:
            return result if owner == _owner and p is _worker else {"ready": False}
    except (OSError, ValueError):
        with _lock:
            if _worker is p:
                _release()
        return {"ready": False}
    finally:
        with _lock:
            _running = None
        _compute.release()


if __name__ == "__main__":
    _serve()
else:
    atexit.register(close)
