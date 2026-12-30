"""Isolated adapter comparison. The desktop and its launcher have no training mode."""
import argparse
from contextlib import contextmanager
import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from core import standalone
from core.config import ROOT, digest
from tests.dialogue_live import run_test, dump
from .head import named_output
from .features import signature


def checkpoint(work,stage):
    if stage=="base":
        return None
    if stage not in ("sft","dpo"):
        raise ValueError("Unknown local checkpoint")
    folder=work/"adapters"
    report=json.loads((folder/(stage+".json")).read_text("utf8"))
    path=folder/(stage+".gguf")
    if (report["stage"]!=stage or report["base"]!=standalone.ASSETS["standardLLM"]["sha"]
            or report["adapter"]!=digest(path)
            or (stage=="dpo" and report["reference"]!=digest(checkpoint(work,"sft")))):
        raise ValueError("Adapter / reference mismatch")
    return path


@contextmanager
def launch_with(adapter,model):
    """Only extend the real test server's command, within this isolated process."""
    original=standalone.launch_arguments
    if not adapter:
        yield
        return
    def argv(exe,weights,alias,port,cfg):
        if Path(weights).resolve()!=model.resolve():
            raise ValueError("Unexpected trial model")
        return original(exe,weights,alias,port,cfg)+["--lora",str(adapter)]
    with patch.object(standalone,"launch_arguments",argv):
        yield


def evaluate(model,work,suite,stages,seed=1957,only_pairs=False,group="reserve",prefix="grade"):
    if not suite or Path(suite).name!=suite or suite in (".","..") or group not in ("field","reserve","fresh","transfer","everyday"):
        raise ValueError("Expected a test suite name")
    if not prefix or not all(c.isascii() and (c.isalnum() or c in "_-") for c in prefix):
        raise ValueError("Choose a plain output label")
    if json.loads((work/"inputs.json").read_text("utf8"))!=signature(model):
        raise ValueError("Use checkpoints from this exact dialogue configuration")
    directory=ROOT/"tests"/"results"/suite
    if not only_pairs and not (directory/("inputs-"+group)/"manifest.json").is_file():
        raise ValueError("Generate the synthetic speech inputs first")
    directory.mkdir(parents=True,exist_ok=True)
    with named_output(model,work) as temp:
        # This derived, byte-distinct file must never be mistaken for the pinned base.
        weights=temp.with_name(temp.stem+"-separate-output.gguf")
        temp.rename(weights)
        for stage in stages:
            adapter=checkpoint(work,stage)
            label=prefix+"-"+stage
            if (directory/label).exists():
                raise FileExistsError("Preserve previous results by using a new suite")
            cfg=SimpleNamespace(name=suite,label=label,group=group,weights=weights,seed=seed,
                    pairs=True,only_pairs=only_pairs,check=True,short=False,limit=0)
            with launch_with(adapter,weights):
                run_test(cfg)
            dump(directory/label/"experiment.json",dict(stage=stage,base=standalone.ASSETS["standardLLM"]["sha"],
                adapter=digest(adapter) if adapter else None,derived=digest(weights),
                source=digest(work/"index.json"),scope="isolated CPU, synthetic speech only"))
    if temp.exists() or weights.exists():
        raise RuntimeError("Temporary GGUF was not removed")


if __name__=="__main__":
    p=argparse.ArgumentParser(description="Evaluate only in a separate Standard test process")
    p.add_argument("model",type=Path)
    p.add_argument("work",type=Path)
    p.add_argument("suite")
    p.add_argument("--stages",nargs="+",choices=("base","sft","dpo"),default=["base","sft","dpo"])
    p.add_argument("--only-pairs",action="store_true")
    p.add_argument("--prefix",default="grade",help="New output label for the same saved inputs")
    p.add_argument("--group",choices=("field","reserve","fresh","transfer","everyday"),default="reserve")
    args=p.parse_args()
    evaluate(args.model.resolve(strict=True),args.work.resolve(strict=True),args.suite,
             args.stages,only_pairs=args.only_pairs,group=args.group,prefix=args.prefix)
