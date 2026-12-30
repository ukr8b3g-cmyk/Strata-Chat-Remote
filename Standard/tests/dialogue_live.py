"""Explicit local test via the real Standard HTTP APIs. No microphone or LAN."""
from pathlib import Path
import argparse, http.client, json, re, secrets, threading, time, tempfile
from contextlib import contextmanager
import app
from core.config import ROOT, digest
from core import standalone
from adapters.irodori import wav as pack_wav
from tests.observe import Monitor

class IncompleteReply(ValueError):
    """The app explicitly reported a length limit, not a valid short answer."""


def dump(path, data):
    path.write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding="utf8")

@contextmanager
def running(directory, weights, seed, context=4096):
    if not standalone.RUNTIME.is_file():
        raise FileNotFoundError("Prepare the built-in CPU engine first")
    if digest(standalone.RUNTIME)!=standalone.ASSETS["llama"]["sha"]:
        raise ValueError("Runtime mismatch")
    with tempfile.TemporaryDirectory(dir=directory) as work:
        server=app.make_server(Path(work))
        thread=threading.Thread(target=server.serve_forever,daemon=True)
        thread.start()
        def api(route,data=None,raw=None):
            conn=http.client.HTTPConnection("127.0.0.1",server.server_port,timeout=200)
            try:
                body=raw if raw is not None else json.dumps(data or {}).encode()
                spoken={"X-Strata-Conversation":data["connection"]} if route=="asr" and data else {}
                conn.request("POST","/api/"+route,body,{**spoken,"Origin":"http://"+server.address,"X-Strata":server.session.secret,
                    "Content-Type":"audio/wav" if raw is not None else "application/json"})
                response=conn.getresponse()
                payload=response.read()
                if response.status!=200:
                    raise ValueError(route+" "+payload[:500].decode(errors="replace"))
                if route=="chat":
                    result=[json.loads(x) for x in payload.splitlines()]
                    if result and str(result[-1].get("error","")).startswith("回答が途中で切れました。"):
                        raise IncompleteReply(result[-1]["error"])
                    if not result or not result[-1].get("done"):
                        raise ValueError(str(result[-1:]))
                    return "".join(x.get("text","") for x in result),result[0]["source"]
                return payload if route=="tts" else json.loads(payload)
            finally:
                conn.close()
        try:
            listing=api("setup",dict(operation="list",file=str(weights)))
            entry=next(m for m in listing["models"] if m["origin"]=="指定ファイル")
            step=api("setup",dict(operation="start",mode="native",confirmed=True,source=entry["id"],context=context))
            while step["phase"]=="working":
                time.sleep(.1)
                step=api("setup",dict(operation="status",id=step["id"]))
            if step["phase"]!="done":
                raise ValueError(step["label"])
            link=api("connect",dict(protocol="builtin",preview=True))
            sel=dict(connection=link["connection"],model=step["model"])
            api("activate",sel)
            info=api("init")
            settings=info["settings"]
            settings["tuning"]={**info["tuning"],**settings.get("tuning",{})}
            if seed is not None:
                settings["tuning"]["seed"]=seed
            api("configure",dict(settings=settings))
            assert not settings["meguru"] and not link["remote"]
            yield api,sel,server.session,settings
        finally:
            server.shutdown()
            thread.join()
            server.server_close()
            server.session.close()
            assert not server.session.setup.alive()

def synthesize(api,answer):
    # The browser enqueues a sentence at a time, even when the response is long.
    chunks=[]
    pending=answer
    while pending:
        end=re.search(r"[。！？!?\n]",pending[:110])
        n=end.end() if end else 110
        s,pending=pending[:n],pending[n:]
        if not any(c.isalnum() for c in s):
            continue
        data=api("tts",dict(text=s,voice="yui",job=secrets.token_hex(12)))
        assert data[:4]==b"RIFF" and data[36:40]==b"data" and len(data)>44
        chunks.append(data[44:])
    if not chunks:
        raise ValueError("No speech")
    return pack_wav(b"".join(chunks)),len(chunks)

def play(api,sel,run,source,monitor,short,check,limit=0,record_limits=False):
    inputs=json.loads((source/"manifest.json").read_text("utf8"))
    failures=0
    with (run/"replies.jsonl").open("x",encoding="utf8") as report:
        for label,voice in inputs["speakers"].items():
            if short and label!="kei":
                continue
            where=run/label
            where.mkdir()
            previous=""
            for ix,x in enumerate(voice["items"],1):
                if limit and ix>limit:
                    break
                if x["scene"]!=previous:
                    previous=x["scene"]
                    api("clear",sel)
                    monitor.mark(label+"."+previous)
                wav=source/x["file"]
                assert digest(wav)==x["sha256"]
                heard=api("asr",sel,raw=wav.read_bytes())["text"]
                if not heard:
                    raise ValueError(x["file"])
                try:
                    answer,engine=api("chat",dict(**sel,text=heard,job=secrets.token_hex(12)))
                except IncompleteReply as e:
                    if not record_limits:
                        raise
                    record=dict(**x,person=label,asr=heard,answer="",route=sel["model"],
                                error=str(e),incomplete=True)
                    print(json.dumps(record,ensure_ascii=False),file=report,flush=True)
                    print(label,wav.stem,"INCOMPLETE",flush=True)
                    failures+=1
                    continue
                record=dict(**x,person=label,asr=heard,answer=answer,route=engine)
                if not short:
                    reply=where/wav.name
                    stream,record["chunks"]=synthesize(api,answer)
                    assert stream.startswith(b"RIFF") and len(stream)>12044
                    reply.write_bytes(stream)
                    record.update(outputHash=digest(reply),outputSeconds=round((len(stream)-44)/96000,3))
                    if check:
                        record["playbackAsr"]=api("asr",raw=stream)["text"]
                print(json.dumps(record,ensure_ascii=False),file=report,flush=True)
                print(label,wav.stem,heard,"=>",answer[:140],flush=True)
    return failures

def evaluation(session,settings,sel,run,monitor):
    from core.dialogue import Job,conversation_options,reply
    monitor.mark("minimal_pairs")
    with (run/"pairs.jsonl").open("x",encoding="utf8") as report:
        for line in (ROOT/"examples/dialogue/quality.jsonl").read_text("utf8").splitlines():
            x=json.loads(line)
            y=x["input"]
            result=list(reply(session.endpoint,sel["model"],y,x["history"],[],False,Job(secrets.token_hex(12)),
                              preferences=conversation_options(settings,y)))
            row=dict(**x,answer="".join(m[1] for m in result),route=result[0][0])
            print(json.dumps(row,ensure_ascii=False),file=report,flush=True)
            print(x["id"],row["answer"][:110],flush=True)

def run_test(cfg):
    for n in (cfg.name,cfg.label):
        if not n or Path(n).name!=n or n in (".",".."):
            raise ValueError("Use names inside tests/results")
    folder=ROOT/"tests/results"/cfg.name
    run=folder/cfg.label
    run.mkdir(parents=True)
    with Monitor(cfg.name+"/"+cfg.label+"/load") as monitor, running(run,cfg.weights.resolve(strict=True),cfg.seed) as state:
        api,sel,session,settings=state
        dump(run/"conditions.json",dict(model=sel["model"],sha256=session.endpoint.identity,
            context=session.setup.active["context"],runtime=standalone.RUNTIME.name,settings=settings,
            input=cfg.group,route="builtin CPU, raw PCM to ASR, SQLite, chat, TTS",microphone=False))
        failures=0
        if not cfg.only_pairs:
            failures=play(api,sel,run,folder/("inputs-"+cfg.group),monitor,cfg.short,cfg.check,cfg.limit,
                          getattr(cfg,"record_limits",False))
        if cfg.pairs or cfg.only_pairs:
            evaluation(session,settings,sel,run,monitor)
    dump(run/"finished.json",{"closed":True,"incomplete":failures})

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("name")
    p.add_argument("label")
    p.add_argument("weights",type=Path)
    p.add_argument("--seed",type=int,default=1957)
    p.add_argument("--group",choices=("field","reserve","fresh","transfer","everyday"),default="field")
    p.add_argument("--pairs",action="store_true")
    p.add_argument("--only-pairs",action="store_true")
    p.add_argument("--short",action="store_true")
    p.add_argument("--check",action="store_true")
    p.add_argument("--record-limits",action="store_true",
                   help="Count explicit output-limit errors as failures and continue; never retry as a pass.")
    p.add_argument("--limit",type=int,default=0)
    run_test(p.parse_args())
