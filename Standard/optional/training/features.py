"""Produce local completion-only features without retaining or reading app history."""
import json
import re
import unicodedata
import numpy as np

from core.config import resource,ROOT,TUNING,digest
from core.dialogue import Job,conversation_options,reply
from core.standalone import ASSETS
from .runtime import private_model,template,tokenize,hidden

def get_rows():
    from tests.dialogue_audio import SCENES
    def normalized(text):
        return re.sub(r"[\s、。,?!.]+","",unicodedata.normalize("NFKC",text).casefold())
    path=ROOT/"examples/dialogue/practice.jsonl"
    rows=[json.loads(line) for line in path.read_text("utf8").splitlines() if line]
    forbidden={normalized(line) for group in SCENES.values() for lines in group.values() for line in lines}
    for file in ("validation.jsonl","quality.jsonl"):
        for line in (path.parent/file).read_text("utf8").splitlines():
            item=json.loads(line)
            forbidden.add(normalized(item["input"] if "input" in item else item["messages"][-2]["content"]))
    prompt_set=set()
    ids=set()
    for record in rows:
        msgs=record["prompt"]
        if len(msgs)%2!=1 or not all(
            set(m)=={"role","content"} and m["role"]==("user" if i%2==0 else "assistant")
            and isinstance(m["content"],str) and m["content"].strip()
            for i,m in enumerate(msgs)):
            raise ValueError("Invalid role sequence")
        if record["id"] in ids or not record["chosen"].strip():
            raise ValueError("Duplicate ID or missing response")
        if "rejected" in record and (not record["rejected"].strip() or record["rejected"]==record["chosen"]):
            raise ValueError("Missing contrast")
        if "<|" in json.dumps(record,ensure_ascii=False):
            raise ValueError("Special tokens are not sample text")
        if any(normalized(m["content"]) in forbidden for m in msgs if m["role"]=="user"):
            raise ValueError("Evaluation overlap")
        key=json.dumps(msgs,sort_keys=True)
        if key in prompt_set:
            raise ValueError("Duplicate prompt")
        prompt_set.add(key)
        ids.add(record["id"])
    return rows

def instruction(record):
    p=record["prompt"]
    question=p[-1]["content"]
    messages=[]
    class Probe:
        remote=False
        def complete(self,model,items,job,preferences):
            messages.extend(items)
            return ()
    # Run all local routes. Only examples actually reaching the model have a loss.
    # A fixture's date belongs in the fixture. The training machine's wall clock
    # must never become evidence or invalidate an otherwise identical replay.
    prefs=conversation_options({"voice":"yui","tuning":{**TUNING,"clockMode":"off"}},question)
    list(reply(Probe(),"local",question,p[:-1],[],False,Job("offline"),preferences=prefs))
    return messages

def signature(model):
    hashes={s:digest(resource(s)) for s in ("core/dialogue.py","core/social.py","core/agenda.py","core/config.py",
            "core/choices.py","core/confirmed.py","presets/standard.json",
            "examples/dialogue/practice.jsonl","optional/training/features.py","optional/training/runtime.py")}
    if digest(model)!=ASSETS["standardLLM"]["sha"]:
        raise ValueError("This experiment requires the approved local file, not another quantization.")
    hashes["base"]=ASSETS["standardLLM"]["sha"]
    return hashes

def state_rows(ep,input_ids,answer):
    # The model predicts the first output token from the LAST input position.
    # No target token comes from the instruction, user input, or preceding dialogue.
    answers=tokenize(ep,answer+"<|im_end|>")
    if not answers or len(input_ids)+len(answers)>512:
        raise ValueError("Sample is outside the tested feature window")
    tokens=input_ids+answers[:-1]
    states=np.array(hidden(ep,tokens)[len(input_ids)-1:],dtype=np.float32)
    if states.shape!=(len(answers),2560) or not np.isfinite(states).all():
        raise ValueError("Bad state array")
    return states,np.asarray(answers,dtype=np.int32)

def extract(model,work,threads=6):
    stamp=signature(model)
    rows=get_rows()
    work.mkdir(parents=True,exist_ok=True)
    cache=work/"features"
    cache.mkdir(exist_ok=True)
    contract=work/"inputs.json"
    if contract.exists():
        if json.loads(contract.read_text("utf8"))!=stamp:
            raise ValueError("Inputs changed. Select a fresh work directory.")
    else:
        contract.write_text(json.dumps(stamp,indent=2),"utf8")
    index=[]
    with private_model(model,embedding=True,threads=threads) as ep:
        stop=tokenize(ep,"<|im_end|>")
        if len(stop)!=1:
            raise ValueError("Unrecognized stop token")
        for i,row in enumerate(rows):
            messages=instruction(row)
            if not messages:
                print("Local route omitted:",row["id"],flush=True)
                continue
            prompt=template(ep,messages)
            if not prompt.endswith("<|im_start|>assistant\n<think>\n\n</think>\n\n"):
                raise ValueError("Unexpected assistant prefix")
            input_ids=tokenize(ep,prompt,initial=True)
            for kind in ("chosen","rejected"):
                if kind not in row:
                    continue
                name=f"{i:04d}-{kind}.npz"
                dest=cache/name
                if not dest.exists():
                    x,y=state_rows(ep,input_ids,row[kind])
                    stage=cache/(name+".part")
                    with stage.open("wb") as file:
                        np.savez(file,x=x,y=y)
                    stage.replace(dest)
                with np.load(dest,allow_pickle=False) as item:
                    y=item["y"]
                    if y[-1]!=stop[0] or item["x"].shape!=(len(y),2560):
                        raise ValueError("Unexpected cached features")
                    index.append(dict(id=row["id"],axis=row["axis"],kind=kind,file=name,
                        promptTokens=len(input_ids),lossTokens=len(y),sha256=digest(dest)))
            if (i+1)%5==0 or i+1==len(rows):
                print("Frozen features",i+1,len(rows),len(index),sum(x["lossTokens"] for x in index),flush=True)
    (work/"index.json").write_text(json.dumps(index,ensure_ascii=False,indent=2),"utf8")
    return index
