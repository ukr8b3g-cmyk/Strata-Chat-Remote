"""Private, temporary llama.cpp server for an explicitly requested offline experiment."""
from contextlib import contextmanager
from pathlib import Path
import json
import os
import secrets
import socket
import subprocess
import tempfile
import time
from zipfile import ZipFile
from core.standalone import ASSETS, RUNTIME, launch_arguments, profile_for, NativeEndpoint
from core.config import digest

def request(endpoint, path, **body):
    c,r=endpoint.request(path,body=body)
    try:
        return json.loads(r.read())
    finally:
        c.close()

def template(endpoint,messages):
    return request(endpoint,"/apply-template",messages=messages,
                   chat_template_kwargs={"enable_thinking":False})["prompt"]

def tokenize(endpoint,text,*,initial=False):
    return request(endpoint,"/tokenize",content=text,add_special=initial,parse_special=True)["tokens"]

def hidden(endpoint,ids):
    result=request(endpoint,"/embeddings",input=ids,embd_normalize=-1)
    outputs=result[0]["embedding"]
    if len(outputs)!=len(ids) or len(result)!=1:
        raise ValueError("Expected one hidden state per token")
    return outputs

@contextmanager
def private_model(model, *, embedding=False, adapter=None, alias=None, threads=6, budget=None):
    if (not RUNTIME.is_file() or digest(RUNTIME)!=ASSETS["llama"]["sha"] or
            not model.is_file() or model.suffix.lower()!=".gguf"):
        raise ValueError("A local GGUF and the matching llama.cpp runtime must be present")
    if adapter and embedding:
        raise ValueError("Training features must use the frozen base")
    with tempfile.TemporaryDirectory(prefix="standard-training-") as work:
        directory=Path(work)
        with ZipFile(RUNTIME) as z:
            for n in z.namelist():
                if (n=="llama-server.exe" or n.endswith(".dll")) and Path(n).name==n:
                    z.extract(n,directory)
        with socket.socket() as bound:
            bound.bind(("127.0.0.1",0))
            port=bound.getsockname()[1]
        name=alias or model.stem
        key=secrets.token_hex(32)
        cfg=dict(profile_for(name),context=4096,threads=threads)
        ep=NativeEndpoint(port,key,ASSETS["standardLLM"]["sha"])
        ep.profile_reasoning=cfg["reasoning"]
        args=launch_arguments(directory/"llama-server.exe",model,name,port,cfg)
        if embedding:
            for option in ("--batch-size","--ubatch-size"):
                args[args.index(option)+1]="512"
            args+=["--embeddings","--pooling","none","--embd-normalize","-1"]
        if budget is not None:
            args+=["--reasoning-budget",str(int(budget))]
        if adapter:
            args+=["--lora",str(adapter)]
        env={k:v for k,v in os.environ.items() if k.upper() in
             ("SYSTEMROOT","WINDIR","TEMP","TMP","PATH","USERPROFILE","APPDATA","LOCALAPPDATA","NUMBER_OF_PROCESSORS")}
        env["LLAMA_API_KEY"]=key
        with tempfile.TemporaryFile() as log:
            proc=subprocess.Popen(args,cwd=directory,env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=log,
                                  creationflags=subprocess.CREATE_NO_WINDOW)
            try:
                failure=""
                for _ in range(600):
                    if proc.poll() is not None:
                        log.seek(0)
                        last=log.read().decode("utf8","replace")[-1200:].replace(key,"")
                        raise RuntimeError("llama.cpp exited during startup\n"+last)
                    try:
                        models=ep.models()
                        if name in models:
                            break
                        failure="model not visible"
                    except (ValueError,OSError) as exc:
                        failure=str(exc).replace(key,"")[:240]
                    time.sleep(.15)
                else:
                    log.seek(0)
                    last=log.read().decode("utf8","replace")[-800:].replace(key,"")
                    raise TimeoutError("llama.cpp startup "+failure+"\n"+last)
                yield ep
            finally:
                if proc.poll() is None:
                    proc.terminate()
                proc.wait(timeout=15)
