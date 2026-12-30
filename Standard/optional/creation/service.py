"""Optional, session-owned creation jobs. No user prompts in conversation history."""
import base64
import contextlib
from datetime import datetime
import io
import os
import json
import re
import secrets
import socket
import hashlib
import time
from pathlib import Path
from core.config import digest
import threading

from core.config import VOICES
from core.dialogue import Job, Cancelled
from . import assets

DEFAULT = dict(image=False, song=False, device="auto", folder="", hold=True, artKeepDays=0, songKeep=0,
               songStyle="random", songLength=10, verifySong=True, pictureStyle="auto", artFormat="webp",
               artAuto=False, exportDir="", imageIntent=True, songIntent=True,
               loraOne="", strengthOne=0.6, loraTwo="", strengthTwo=0.6)
GENRES = ("future","idol","piano","box","rap","swing","bossa","chip","cafe")
FILE_TYPES = {"png":"image/png","webp":"image/webp","jpg":"image/jpeg","opus":"audio/ogg"}
ID = re.compile("[a-f0-9]{24}")


def export_folder(name):
    folder=Path(name) if name else Path.home()/"Pictures"/"Strata Chat Standard"
    if not folder.is_absolute() or len(folder.drive)!=2 or ".." in folder.parts:
        raise ValueError("このPCにある画像の保存先をフルパスで指定してください。")
    resolved=folder.resolve()
    if len(resolved.drive)!=2 or (resolved.exists() and not resolved.is_dir()):
        raise ValueError("このPCのフォルダーを指定してください。")
    return resolved


def settings(data):
    if not isinstance(data,dict) or data.keys()-DEFAULT.keys():
        raise ValueError("追加機能の設定を確認してください。")
    out = {**DEFAULT,**data}
    if (any(type(out[k])!=bool for k in ("image","song","hold","imageIntent","songIntent","artAuto","verifySong"))
            or out["songStyle"] not in ("random",*GENRES)
            or type(out["songLength"])!=int or out["songLength"] not in (10,30)
            or out["pictureStyle"] not in ("auto","anime","screen","photo","sticker")
            or out["artFormat"] not in ("webp","jpg","png")
            or type(out["artKeepDays"])!=int or out["artKeepDays"] not in (0,-1,7,30,60,365)
            or type(out["songKeep"])!=int or out["songKeep"] not in (0,-1,3,10)
            or not isinstance(out["exportDir"],str) or len(out["exportDir"])>1024 or "\0" in out["exportDir"]
            or out["device"] not in ("auto","cpu","gpu","vulkan") or not isinstance(out["folder"],str)
            or len(out["folder"])>1024 or "\0" in out["folder"]):
        raise ValueError("画像・音楽の設定を確認してください。")
    for slot in ("One","Two"):
        name=out["lora"+slot]
        strength=out["strength"+slot]
        if (not isinstance(name,str) or len(name)>255 or any(c in name for c in "/\\:\0")
                or name and not name.lower().endswith(".safetensors")
                or type(strength) not in (int,float) or not 0.1<=strength<=2):
            raise ValueError("LoRAのファイル名と強度を確認してください。")
    if out["loraOne"] and out["loraOne"]==out["loraTwo"]:
        raise ValueError("同じLoRAを二度指定することはできません。")
    out["exportDir"]=out["exportDir"].strip().strip('"')
    if not out["artKeepDays"]:
        out["artAuto"]=False
    if out["artAuto"]:
        export_folder(out["exportDir"])
    out["folder"]=out["folder"].strip().strip('"')
    return out


def number(value,lo,hi,real=False):
    if type(value) not in ((float,int) if real else (int,)) or not lo<=value<=hi:
        raise ValueError(f"作成する値を {lo} から {hi} の範囲で指定してください。")
    return value


def text(value,limit):
    if not isinstance(value,str) or len(value)>limit or "\0" in value:
        raise ValueError(f"入力は{limit}文字以内にしてください。")
    return value.strip()


class Task(Job):
    def __init__(self,feature):
        super().__init__(secrets.token_hex(12))
        self.feature=feature
        self.status="準備中"
        self.progress=None
        self.lite_idle=60
        self.sockets=set()
        self.guard=threading.Lock()

    def update(self,detail):
        self.check()
        self.status=detail

    def wait(self,seconds):
        return self.cancelled.wait(seconds)

    def track(self,sock):
        with self.guard:
            self.check()
            self.sockets.add(sock)

    def forget(self,sock):
        with self.guard:
            self.sockets.discard(sock)

    def cancel(self):
        super().cancel()
        with self.guard:
            for sock in self.sockets:
                with contextlib.suppress(OSError):
                    sock.shutdown(socket.SHUT_RDWR)

    def run(self,fn):
        self.check()
        result=fn()
        self.check()
        return result

    def observe(self,path,reused=False):
        self.offset=path.stat().st_size if reused else 0
        self.phase="プロンプトを処理中" if reused else "モデルを読み込み中"
        self.progress=path

    def details(self):
        progress=self.progress  # The worker clears this when the image is ready.
        if progress:
            with contextlib.suppress(OSError):
                with progress.open("rb") as log:
                    log.seek(max(os.fstat(log.fileno()).st_size-8192,self.offset))
                    phases={b"encoding prompt":"プロンプトを処理中",b"sampling started":"描画中",
                            b"sample completed":"デコード中",b"vae_decode completed":"画像を取得中"}
                    phase=self.phase
                    for hit in re.finditer(rb"encoding prompt|sampling started|sample completed|vae_decode completed|(\d+)\s*/\s*(\d+)\s*-",log.read()):
                        if hit[1]:
                            if int(hit[2])==self.lite_steps:
                                phase=f"描画中 {int(hit[1])}/{self.lite_steps}"
                        else:
                            phase=phases[hit[0]]
                    return self.status+"　"+phase
        return self.status


def translate_fn(session,params,task):
    endpoint,model=session.selected(params)
    if endpoint.remote and params.get("allowRemote") is not True:
        if params.get("fromChat") is not True:
            raise ValueError("別PCに送る内容を確認してください。")
        # Only the active chat connection may handle a conversational request.
        active=session.current()
        prefs=session.creation.preferences()
        if (not active or active["connection"]!=params.get("connection")
                or active["model"]!=model or not prefs[task.feature]
                or not prefs[task.feature+"Intent"]):
            raise ValueError("選択中の会話モデルと会話からの作成設定を確認してください。")
    prefs=session.history.preferences().get("tuning",{})
    def translate(system,prompt):
        task.check()
        if session.selected(params)!=(endpoint,model):
            raise ValueError("接続先を選び直してください。")
        messages=[dict(role="system",content=system),dict(role="user",content=prompt)]
        data=[]
        for part in endpoint.complete(model,messages,task,{**prefs,"reasoning":"off","maxTokens":1024}):
            task.check()
            data.append(part)
        task.check()
        if session.selected(params)!=(endpoint,model):
            raise ValueError("接続先が変わりました。")
        return "".join(data),model,model
    return translate


def revise_scene(base, instruction, translate, task):
    """Handle simple global adjustments without overwriting an earlier edit."""
    from optional.workspace.art_prompt import rewrite
    q=re.sub(r'[、。,\s]', '', instruction)
    if re.fullmatch(r'(?:もう少し|もっと|少し)(?:明るく|暗く)して(?:ください|ね)?',q):
        exposure='slightly higher exposure' if '明るく' in q else 'slightly lower exposure'
        return re.sub(r', slightly (?:higher|lower) exposure$', '', base)+', '+exposure
    colors={'赤':'red','黒':'black','茶':'brown','白':'white','青':'blue','緑':'green','金':'blonde','銀':'silver','紫':'purple','ピンク':'pink'}
    hair=re.fullmatch(r'(?:(?:この|その|今の|さっきの)(?:絵|画像)の)?(?:髪の色|髪色|髪)(?:だけ)?[はを]?('+'|'.join(colors)+r')(?:色)?に(?:変えて|して|変更して)(?:ください|ね)?',q)
    if hair:
        # A single character can be described both as "black-haired" and "black hair".
        pattern=r'\b(?:black|dark brown|brown|red|blue|white|green|blonde?|silver|purple|pink|auburn|dark)(?=[ -]hair(?:ed)?\b)'
        matches=set(x.casefold() for x in re.findall(pattern,base,re.I))
        if len(matches)==1:
            return re.sub(pattern,colors[hair[1]],base,flags=re.I)
    return rewrite(base,instruction,translate,task)["prompt"]


def picture(session,task,prefs,params):
    from . import art_engine as engine, art_prompt
    from .loras import LoRASet
    source=text(params.get("source"),2000)
    if not source:
        raise ValueError("描きたい内容を入力してください。")
    width=number(params.get("width",512),16,16368)
    height=number(params.get("height",512),16,16368)
    if width%16 or height%16:
        raise ValueError("幅と高さは16の倍数にしてください。")
    steps=number(params.get("steps",8),1,100)
    cfg=number(params.get("cfg",1),.1,30,True)
    seed=params.get("seed")
    seed=secrets.randbelow(2147483647) if seed is None else number(seed,0,2147483647)
    style=params.get("style",prefs["pictureStyle"])
    fmt=params.get("format",prefs["artFormat"])
    if fmt not in ("png","webp","jpg") or style not in art_prompt.STYLES:
        raise ValueError("保存形式と画風を選んでください。")
    quality=number(params.get("quality",90),1,100)
    adapters=params.get("loras",[])
    if not isinstance(adapters,list) or len(adapters)>2 or not all(isinstance(x,dict) for x in adapters):
        raise ValueError("画像用LoRAは2個まで選べます。")
    chosen=[row for item in adapters if (row:=engine.lora_settings(item))]
    if len(chosen)==2 and chosen[0]["lora"]==chosen[1]["lora"]:
        raise ValueError("同じLoRAを二度指定することはできません。")
    device=task.device
    if params.get("editBase"):
        if not hasattr(task,"translated"):
            task.update("直前の英文の変更箇所を確認中")
            base=text(params["editBase"],6000)
            instruction=text(params.get("change",""),500)
            task.translated=revise_scene(base,instruction,translate_fn(session,params,task),task)
        prompt=task.translated
    elif params.get("exactPrompt"):
        prompt=task.translated=text(params["exactPrompt"],6000)
    elif hasattr(task,"translated"):
        prompt=task.translated
    elif params.get("translate") is True:
        task.update("選択中の会話モデルで描画用の英文を作成中")
        raw,_,_=translate_fn(session,params,task)(
            art_prompt.common+art_prompt.brief+art_prompt.direction(style,source),"Scene: "+source)
        prompt=task.translated=art_prompt.finish(source,raw,style)["prompt"]
    else:
        prompt=source
    if not (params.get("exactPrompt") or params.get("editBase")):
        prompt=art_prompt.compose(prompt,text(params.get("tags",""),800),art_prompt.resolve_style(source,style))
    if len(prompt)>6000 or not prompt:
        raise ValueError("画像用のプロンプトを短くしてください。")
    task.update(assets.LABEL[device]+" で画像を作成中")
    task.lite_cpu=device=="cpu"
    task.lite_steps=steps
    task.lite_cfg=cfg
    task.lite_batch=True
    reuse=prefs["hold"] and (not chosen or device!="cpu")
    if chosen and reuse:
        task.lite_loras=LoRASet(chosen)
    if not reuse:
        engine.release()
    try:
        pic=engine.render_image(prompt,seed,device,task,width,height,adapter=chosen or None,
                                steps=steps,cfg=cfg,reuse=reuse)
    except OSError as exc:
        if device=="cpu":
            raise
        raise engine.GPUUnavailable(assets.LABEL[device]+" を起動できませんでした。") from exc
    task.check()
    task.progress=None
    task.update("画像を保存形式に変換中")
    memory=io.BytesIO()
    with pic:
        pic.save(memory,format={"jpg":"JPEG","webp":"WEBP","png":"PNG"}[fmt],
                 **({"quality":quality} if fmt!="png" else {}))
    return dict(title=source[:80],prompt=prompt,width=width,height=height,seed=seed,format=fmt,
                device=device,steps=steps,cfg=cfg,loras=chosen,mode=getattr(task,"art_execution","単発")),memory.getvalue()


def image_job(session,task,prefs,params,info,prepare):
    from . import art_engine as engine
    fallback=""
    while info["available"]:
        assets.activate("pillow")
        try:
            if not prepare:
                return info,picture(session,task,prefs,params),fallback
            if task.device=="vulkan" and prefs["hold"]:
                # Use one sampling step at normal resolution. Keep the server's
                # default command unchanged so the first real 8-step job reuses it.
                task.update("Vulkan の初回描画を準備中（試し描きは保存しません）")
                task.lite_cpu=False
                task.lite_batch=True
                task.lite_steps=1
                task.lite_cfg=1
                with engine.render_image("blue sky",42,"vulkan",task,512,512,reuse=True):
                    task.check()
            return info,None,fallback
        except engine.GPUUnavailable as exc:
            task.check()
            if prefs["device"]!="auto" or task.device=="cpu":
                raise ValueError(str(exc)) from exc
            engine.release()
            task.progress=None
            task.failed_devices.add(task.device)
            fallback+=assets.LABEL[task.device]+" を使用できませんでした。"
            info=assets.plan("image",prefs,task)
    return info,None,fallback


def music(session,task,prefs,params):
    from . import song
    seconds=params.get("seconds",prefs["songLength"])
    count=song.phrase_count(seconds)
    genre=params.get("genre",prefs["songStyle"])
    if genre=="random":
        genre=secrets.choice(GENRES)
    if genre not in GENRES:
        raise ValueError("曲調を選んでください。")
    topic=text(params.get("source"),500)
    if not topic:
        raise ValueError("題材か、歌わせたい歌詞を入力してください。")
    voice=params.get("voice",session.history.preferences()["voice"])
    if not isinstance(voice,str) or voice not in VOICES:
        raise ValueError("歌う声を選んでください。")
    if params.get("lyrics") is True:
        lines=[line.strip() for line in topic.splitlines() if line.strip()]
        if len(lines)!=count:
            raise ValueError(f"歌詞を{count}行に分けて入力してください。")
        clean=[re.sub(r'[\s、。！？!?・,.♪♫〜「」…~♡☆★]', '',song.unicodedata.normalize('NFKC',line)) for line in lines]
        if not all(re.fullmatch('[ぁ-んァ-ヶ一-龥々ー]{2,15}',line) for line in clean):
            raise ValueError("歌詞は1行につき、ひらがな・カタカナ・漢字で2〜15文字にしてください。")
        # Original notes for user-supplied words. No notation from external works.
        steps=[1,2,3,5,6]
        def notes(i):
            seq=[secrets.choice(steps)]
            for _ in range(5):
                seq.append(secrets.choice([n for n in steps if abs(n-seq[-1])<=3 and n!=seq[-1]]))
            if i+1==count:
                seq[-2:]=[2,1]
            return seq
        rows=[dict(text=line,chord="C" if i+1==count else secrets.choice(song.CHORDS),
                   melody=notes(i)) for i,line in enumerate(clean)]
        title=clean[0]
    else:
        task.update("選択中の会話モデルで作詞・作曲中")
        title,rows=song.compose(translate_fn(session,params,task),task,genre,topic,text(params.get("reference",""),1200),seconds)
    task.update("歌唱を準備中")
    result=song.render(dict(genre=genre,rows=rows,voice=voice,check=params.get("check",prefs["verifySong"]) is True),
                       task,lambda evt:task.update(evt.get("status","歌唱を準備中")))
    data=base64.b64decode(result["audio"],validate=True)
    if not data.startswith(b"OggS"):
        raise ValueError("音声データを確認できません。")
    return dict(title=title,format="opus",voice=voice,genre=song.GENRES[genre],seconds=seconds,
                lyrics=[r["text"] for r in rows],retakes=result["retakes"],lyricCheck=result["lyricCheck"]),data


class Creation:
    """One media job per app. An ordinary conversation can continue independently."""
    def __init__(self,session,directory):
        self.session=session
        self.directory=directory/"creations"
        self.failed_devices=set()
        self.temp={}
        self.lock=threading.RLock()
        self.thread=None
        self.task=None
        self.review=None
        self.outcome=dict(phase="idle")
        self.closed=False

    def preferences(self):
        return settings(json.loads(self.session.history.get("creation") or "{}"))

    def configure(self,data):
        opts=settings(data)
        if self.running():
            raise ValueError("作成または準備が終わってから設定を変更してください。")
        previous=self.preferences()
        if opts!=previous:
            if any(opts[k]!=previous[k] for k in ("device","folder","image","hold")):
                self.release()
                self.failed_devices.clear()
            self.review=None
            self.outcome=dict(phase="idle")
            with self.session.history.db() as db:
                db.execute("INSERT OR REPLACE INTO settings VALUES('creation',?)",(json.dumps(opts),))
        return self.info()

    def release(self):
        if self.running():
            raise ValueError("作成が終わってから解放してください。")
        if assets._ACTIVE:
            from . import art_engine
            art_engine.release()
            assets._ACTIVE.clear()

    def running(self):
        return self.thread is not None and self.thread.is_alive()

    def info(self):
        opts=self.preferences()
        loras=[]
        held=False
        if opts["image"]:
            from . import art_engine
            loras=art_engine.lora_list()["names"]
            # held() is deliberately lock-free while a worker waits for a response.
            held=art_engine.anima_worker.worker.held()
        return dict(options=opts,loras=loras,held=held,state=self.status(),
                    costs={k:assets.library_cost(k) for k in assets.LIB},
                    results=self.library())

    def status(self):
        if self.running() and self.task and self.outcome["phase"]=="working":
            return dict(phase="working",feature=self.task.feature,job=self.task.token,
                        message=self.task.details())
        return self.outcome

    def record(self,key):
        if not isinstance(key,str) or not ID.fullmatch(key):
            raise ValueError("作品を選び直してください。")
        meta=self.directory/(key+".json")
        if not meta.is_file() or meta.is_symlink() or meta.stat().st_size>131072:
            raise ValueError("作品の情報が見つかりません。")
        row=json.loads(meta.read_text("utf8"))
        if (not isinstance(row,dict) or row.get("id")!=key or row.get("format") not in FILE_TYPES or
                row.get("feature") not in assets.LIB):
            raise ValueError("作品の情報を確認してください。")
        path=self.directory/(key+"."+row["format"])
        if not path.is_file() or path.is_symlink() or not path.resolve().is_relative_to(self.directory.resolve()):
            raise ValueError("作品の保存ファイルが見つかりません。")
        return row,path

    def prune(self, song_limit=None):
        """Only retire files explicitly managed by the new policy, never older libraries."""
        if not self.directory.is_dir():
            return
        songs=[]
        for meta in self.directory.glob("*.json"):
            try:
                row,path=self.record(meta.stem)
                if row.get("favorite") or not row.get("managed"):
                    continue
                if row["feature"]=="song":
                    if song_limit and row.get("limited"):
                        songs.append((row["created"],meta.stat().st_mtime_ns,row,path,meta))
                elif row.get("expires") and time.time()>=row["expires"]:
                    self.retire(row,path,meta)
            except (ValueError,KeyError,TypeError,OSError):
                continue
        if song_limit:
            for _,_,row,path,meta in sorted(songs,key=lambda s:s[:2],reverse=True)[song_limit:]:
                with contextlib.suppress(OSError):
                    self.retire(row,path,meta)

    def retire(self,row,path,meta):
        # A manual download, replaced file or edited image must not be deleted.
        if digest(path)!=row.get("digest"):
            return
        if row.get("exportDir"):
            folder=Path(row["exportDir"])
            copy=folder/("Strata-"+row["id"]+"."+row["format"])
            if (folder.is_absolute() and len(folder.drive)==2 and folder.resolve()==folder
                    and not copy.is_symlink() and copy.is_file() and digest(copy)==row["digest"]):
                copy.unlink()
        path.unlink()
        meta.unlink()

    def publish(self,task,row,data,prefs):
        key="artKeepDays" if task.feature=="image" else "songKeep"
        keep=prefs[key]
        row.update(id=task.token,feature=task.feature,created=datetime.now().isoformat(timespec="seconds"),
                   managed=True,favorite=False,digest=hashlib.sha256(data).hexdigest())
        if keep==0:
            row["temporary"]=True
            self.temp[task.token]=(row,data)
            return row
        if task.feature=="image":
            if keep>0:
                row["expires"]=time.time()+keep*86400
            if prefs["artAuto"]:
                folder=export_folder(prefs["exportDir"])
                try:
                    folder.mkdir(parents=True,exist_ok=True)
                    with (folder/("Strata-"+task.token+"."+row["format"])).open("xb") as stream:
                        stream.write(data)
                    row["exportDir"]=str(folder)
                except OSError:
                    row["warning"]="フォルダーに書き込めません。作品一覧から保存してください。"
        else:
            row["limited"]=keep>0
        self.save(task,row,data)
        self.prune(keep if task.feature=="song" and keep>0 else None)
        return row

    def access(self,key,pin=False,value=None):
        if not isinstance(key,str) or not ID.fullmatch(key):
            raise ValueError("作品を選び直してください。")
        if key in self.temp:
            row,data=self.temp[key]
            if pin:
                row=dict(row,temporary=False,favorite=True)
                task=Task(row["feature"])
                task.token=key
                self.save(task,row,data)
                del self.temp[key]
        else:
            self.prune()
            row,path=self.record(key)
            if pin:
                row["favorite"]=value if isinstance(value,bool) else not row.get("favorite")
                meta=path.with_suffix(".json")
                temp=meta.with_suffix("."+secrets.token_hex(8)+".tmp")
                with temp.open("x",encoding="utf8") as file:
                    json.dump(row,file,ensure_ascii=False,indent=2)
                temp.replace(meta)
            data=path.read_bytes()
        return dict(item=row,mime=FILE_TYPES[row["format"]],file=key+"."+row["format"],
                    data=base64.b64encode(data).decode("ascii"))

    def library(self):
        self.prune()
        entries=[]
        if self.directory.is_dir():
            files=sorted(self.directory.glob("*.json"),key=lambda p:p.stat().st_mtime_ns, reverse=True)
            for p in files:
                with contextlib.suppress(OSError,ValueError,TypeError,KeyError):
                    meta,_=self.record(p.stem)
                    entries.append(dict(favorite=bool(meta.get("favorite")),**{k:meta[k] for k in ("id","feature","title","created")}))
        return entries

    def save(self,task,row,data):
        task.check()
        self.directory.mkdir(exist_ok=True,parents=True)
        row.update(id=task.token,feature=task.feature,created=datetime.now().isoformat(timespec="seconds"))
        path=self.directory/(task.token+"."+row["format"])
        meta=self.directory/(task.token+".json")
        with path.open("xb") as out:
            out.write(data)
        # Metadata is the commit marker. Completed work is kept in the app's own folder.
        with meta.open("x",encoding="utf8") as out:
            json.dump(row,out,ensure_ascii=False,indent=2)
        return row

    def start(self,op,params):
        prefs=self.preferences()
        feature=params.get("feature")
        if self.closed or self.running():
            raise ValueError("別の作成処理が進んでいます。")
        if feature not in ("image","song") or not prefs[feature]:
            raise ValueError("使う機能のチェックをオンにしてください。")
        if op=="prepare" and (params.get("confirmed") is not True or not self.review or
                self.review["revision"]!=params.get("revision") or self.review["feature"]!=feature):
            raise ValueError("追加する内容を確認してください。")
        if op=="generate":
            source=text(params.get("source"),2000 if feature=="image" else 500)
            if not source:
                raise ValueError("作りたい内容を入力してください。")
            if (feature=="image" and params.get("translate") is True or
                    feature=="song" and params.get("lyrics") is not True):
                self.session.selected(params)
        task=self.task=Task(feature)
        task.failed_devices=self.failed_devices
        self.outcome=dict(phase="working",job=task.token,feature=feature)
        self.thread=threading.Thread(target=self.work,args=(op,task,prefs,params),daemon=False)
        self.thread.start()
        return self.status()

    def work(self,op,task,prefs,params):
        done=dict(feature=task.feature,job=task.token)
        try:
            feature=task.feature
            if op=="prepare":
                info=assets.install_all(feature,prefs,params["revision"],task)
            else:
                info=assets.plan(feature,prefs,task)
            task.check()
            prefix=""
            if feature=="image":
                info,result,prefix=image_job(self.session,task,prefs,params,info,op!="generate")
                task.check()
            if not info["available"]:
                done.update(phase="review",message=prefix+"準備するファイルを確認してください。",**info)
            elif op in ("prepare","check"):
                label=assets.LABEL[task.device]+" で" if feature=="image" else ""
                done.update(phase="ready",message=prefix+label+assets.KIND[feature]+"を作成できます。",**info)
            else:
                row,data=result if feature=="image" else music(self.session,task,prefs,params)
                with self.lock:
                    task.check()
                    saved=self.publish(task,row,data,prefs)
                    message="作成しました。今回だけの表示です。" if saved.get("temporary") else "作品に保存しました。"
                    done.update(phase="done",message=prefix+saved.get("warning",message),result=saved["id"])
                    self.outcome=done
                    return
        except Cancelled:
            done.update(phase="cancelled",message="中止しました。")
        except (OSError,ValueError,RuntimeError,ImportError,KeyError,TypeError) as exc:
            message=str(exc) if type(exc) is ValueError else "作成できませんでした。追加部品と保存先を確認してください。"
            done.update(phase="error",message=message)
        except Exception:
            done.update(phase="error",message="エンジンが処理を完了できませんでした。準備状況をご確認ください。")
        with self.lock:
            if task.cancelled.is_set():
                done.update(phase="cancelled",message="中止しました。")
            self.review=done if done["phase"]=="review" else None
            self.outcome=done

    def dispatch(self,obj):
        op=obj.get("op")
        with self.lock:
            if op=="switches":
                feature=obj.get("feature")
                if feature not in ("image","song"):
                    raise ValueError("画像か音楽を指定してください。")
                current=self.preferences()
                # Reading the two switches must not load an engine, enumerate
                # the library, or change the reviewed download or active job.
                return dict(enabled=current[feature],fromChat=current[feature+"Intent"])
            if op=="info":
                return self.info()
            if op=="save":
                return self.configure(obj.get("options"))
            if op=="terms":
                return dict(notices=assets.terms())
            if op=="status":
                return self.status()
            if op=="release":
                self.release()
                return self.info()
            if op=="forgetPreview":
                key=obj.get("id")
                if isinstance(key,str) and self.outcome.get("result")!=key:
                    self.temp.pop(key,None)
                return {}
            if op in ("get","favorite"):
                return self.access(obj.get("id"),op=="favorite",obj.get("value"))
            if op in ("check","prepare","generate"):
                return self.start(op,obj)
            if op=="cancel" and self.task and self.task.token==obj.get("job"):
                if self.outcome["phase"]=="working":
                    self.task.cancel()
                return self.status()
            raise ValueError("作品の操作をやり直してください。")

    def close(self):
        with self.lock:
            self.temp.clear()
            self.closed=True
            if self.running():
                self.task.cancel()
            thread=self.thread
        if thread:
            thread.join()
        self.release()
