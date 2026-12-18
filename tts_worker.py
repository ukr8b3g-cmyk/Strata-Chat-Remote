"""Private JSON-lines worker owned by Strata Chat, using the local Irodori GPU runtime."""
import os
# Limit cuDNN convolution workspace in this dedicated process only.
os.environ.setdefault("CUDNN_CONV_WSCAP_DBG", "256")
import contextlib
import json
from pathlib import Path
import sys

if sys.argv[1]=='gpu':
    sys.path.insert(0,sys.argv[2])
    os.environ["STRATA_MODELS"]=sys.argv[3]
    os.environ["STRATA_DATA"]=sys.argv[4]
sys.path.insert(0, str(Path.cwd()))
protocol = sys.stdout
with contextlib.redirect_stdout(sys.stderr):
    from tts_engine import TTSEngine
    import torch
engine = TTSEngine()
try:
    for line in sys.stdin:
        try:
            with contextlib.redirect_stdout(sys.stderr):
                job = json.loads(line)
                if job.pop("prepare", False):
                    engine._load(job["engine"])
                else:
                    engine.generate(job)
            status = {"ok": True, "engine": engine.runtime_engine}
        except Exception as exc:
            status = {"error": str(exc), "engine": engine.runtime_engine}
        if torch.cuda.is_initialized():
            torch.cuda.empty_cache()
        print(json.dumps(status, ensure_ascii=False), file=protocol, flush=True)
finally:
    with contextlib.redirect_stdout(sys.stderr):
        engine.unload()
