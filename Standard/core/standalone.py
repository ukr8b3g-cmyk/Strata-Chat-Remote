"""User-initiated preparation and lifetime of one private CPU, CUDA or Vulkan llama.cpp server."""
from pathlib import Path
import hashlib
import http.client
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import tempfile
import threading
import time
from urllib.request import urlopen
from .transfers import download, DownloadError, explain
from zipfile import ZipFile, BadZipFile

from adapters.llm import Endpoint
from . import model_files
from .config import HOME as ROOT, ASR, TTS, metadata

ASSETS = metadata("downloads.json")
PROFILES = metadata("presets/gguf.json")
RUNTIME = ROOT/"models"/"runtime"/ASSETS["llama"]["file"]
MODEL_DIR = ROOT/"models"/"llm"
RECOMMENDED = MODEL_DIR/ASSETS["standardLLM"]["file"]


CATALOG={"standardLLM":"Standard　Qwen3.5 4B · HauhauCS","lightLLM":"Light　Qwen3.5 2B · 日本語 iMatrix","advancedLLM":"Advanced　Gemma 4 12B · HauhauCS"}

def candidate(key,vision=False):
    spec=ASSETS[key+("Vision" if vision else "")]
    local=MODEL_DIR/spec["file"]
    shared=Path.home()/".lmstudio"/"models"/spec["url"].split("huggingface.co/")[1].split("/resolve/")[0]/spec["file"]
    if not local.exists() and shared.is_file() and shared.stat().st_size==spec["size"]:
        return shared
    return local

def state_of(path,key):
    if not path.is_file(): return "未導入"
    if path.stat().st_size!=ASSETS[key]["size"]: return "サイズ不一致"
    return "起動時に照合"

def partials():
    targets={"asr":ASR,"tts":TTS}
    for key in CATALOG:
        for name in (key,key+"Vision"):
            targets[name]=MODEL_DIR/ASSETS[name]["file"]
    for mode,keys in BACKENDS.items():
        targets.update(zip(keys,runtime_files(mode)))
    for key,target in targets.items():
        spec=ASSETS[key]
        path=target.with_name("."+target.name+"."+spec["sha"][:16]+".part")
        if (not target.exists() and path.is_file() and not path.is_symlink()
                and path.resolve().is_relative_to(ROOT.resolve()) and path.stat().st_nlink==1):
            yield key,path

def recommendations():
    for key,label in CATALOG.items():
        path=candidate(key)
        yield dict(id=key,label=label,file=path.name,profile=profile_for(path.name)["id"],
                   origin="LM Studio" if path.parent!=MODEL_DIR else "Standard",
                   status=state_of(path,key),visionStatus=state_of(candidate(key,True),key+"Vision"),
                   ready=state_of(path,key)=="起動時に照合",visionReady=state_of(candidate(key,True),key+"Vision")=="起動時に照合",
                   size=ASSETS[key]["size"],visionSize=ASSETS[key+"Vision"]["size"])

BACKENDS={"cpu":("llama",),"cuda":("llamaCuda","llamaCudart"),"vulkan":("llamaVulkan",)}
def cuda_available():
    try:
        import ctypes
        cuda=ctypes.WinDLL("nvcuda.dll",winmode=0x800)
        count=ctypes.c_int()
        return cuda.cuInit(0)==0 and cuda.cuDeviceGetCount(ctypes.byref(count))==0 and count.value>0
    except (AttributeError,OSError):
        return False

def runtime_files(mode):
    return [RUNTIME if key=="llama" else RUNTIME.parent/ASSETS[key]["file"] for key in BACKENDS[mode]]

def vulkan_available():
    try:
        import ctypes
        ctypes.WinDLL("vulkan-1.dll",winmode=0x800)
        return True
    except (AttributeError,OSError):
        return False

def device_options():
    missing={mode:sum(ASSETS[key]["size"] for key,path in zip(names,runtime_files(mode))
                      if not path.is_file()) for mode,names in BACKENDS.items()}
    cuda=cuda_available()
    order=[]
    if not missing["cuda"] and cuda:order.append("cuda")
    if vulkan_available():order.append("vulkan")
    order.append("cpu")
    return dict(cudaAvailable=cuda,downloads=missing,autoOrder=order)

def observe_offload(stream,stats):
    with stream:
        for line in stream:
            if "layers" in stats:continue
            match=re.search(rb'offloaded (\d+)/(\d+) layers to GPU',line)
            if match:stats.update(layers=int(match[1]),total=int(match[2]))


def profile_for(name, selected="auto"):
    for row in PROFILES:
        if row["id"]==selected or (selected=="auto" and re.search(row["match"],name,re.I)):
            return row
    raise ValueError("モデルの初期設定を選んでください。")


def fingerprint(path, cancel, update):
    dig=hashlib.sha256()
    total=path.stat().st_size
    import mmap
    with path.open("rb") as data:
        # Hash the OS-cached file directly, retaining full verification on every start.
        try:
            mapped=mmap.mmap(data.fileno(),0,access=mmap.ACCESS_READ) if total>=16*1024**2 else None
        except (OSError,ValueError,OverflowError):
            mapped=None
        if mapped is not None:
            with mapped, memoryview(mapped) as view:
                step=8*1024**2
                for offset in range(0,len(view),step):
                    if cancel.is_set():raise InterruptedError()
                    dig.update(view[offset:offset+step])
                    update("ファイルを照合中",path.name,min(offset+step,len(view)),total)
        else:
            while buf:=data.read(4*1024**2):
                if cancel.is_set():raise InterruptedError()
                dig.update(buf)
                update("ファイルを照合中",path.name,data.tell(),total)
    return dig.hexdigest()


def checked_download(path, spec, cancel, update, *, offline=False):
    if not path.resolve().is_relative_to(ROOT) or path.name!=spec["file"]:
        raise ValueError("保存先を確認してください。")
    path.parent.mkdir(exist_ok=True,parents=True)
    size=spec["size"]
    if path.exists():
        if path.stat().st_size!=size or fingerprint(path,cancel,update)!=spec["sha"]:
            raise ValueError(path.name+" の内容が一致しません。既存ファイルを残して中止しました。")
        return
    if offline:raise ValueError(path.name+" が未導入です。設定から準備してください。")
    if not spec["url"].startswith(("https://huggingface.co/","https://github.com/ggml-org/llama.cpp/releases/download/")):
        raise ValueError("取得元を確認してください。")
    download(path, spec, cancel, update, urlopen, fingerprint)


def quick_vulkan(cfg):
    return (cfg.get("device")=="vulkan" and cfg.get("id")=="qwen35-4b"
            and cfg.get("quickVulkan",True) is True)

def prime_vulkan(target,cancel):
    # Local, stateless prefill plus decode. No conversation, history, tools or TTS.
    done=threading.Event()
    success=[]
    def run():
        try:
            conn,res=target.request("/completion",None,dict(prompt=[1]*360,n_predict=2,
                temperature=0,cache_prompt=False,ignore_eos=True,stream=False))
            try:
                data=json.loads(res.read(200000))
                if isinstance(data,dict) and data.get("tokens_predicted",0)>=2:success.append(True)
            finally:
                res.close()
                conn.close()
        except (ValueError,OSError,http.client.HTTPException,TypeError):
            pass
        finally:done.set()
    if cancel.is_set():raise InterruptedError()
    threading.Thread(target=run,daemon=True).start()
    while not done.wait(.1):
        if cancel.is_set():raise InterruptedError()
    return bool(success)

def launch_arguments(exe,model,alias,port,cfg):
    # Avoid small matrix-vector tails at 256/512-token boundaries on Vulkan.
    batch=cfg["batch"]
    ubatch=min(256,batch)
    if quick_vulkan(cfg) and not cfg.get("reuseContext") and not cfg.get("saved",{}).get("batch"):
        batch=ubatch=min(2048,cfg["context"])
    threads=max(1,min(cfg["threads"],(os.cpu_count() or 2) if cfg.get("manualThreads") else (os.cpu_count() or 2)//2))
    return [str(exe),"--model",str(model),"--alias",alias,
        "--host","127.0.0.1","--port",str(port),"--parallel","1","--offline","--no-webui",
        # b13741 reports its actual layer placement at INFO (4). Never save server logs.
        *(["-lv","4"] if cfg.get("device","cpu")!="cpu" else []),
        # Recurrent checkpoints split off a tiny tail, triggering extra Vulkan pipelines.
        *(["--ctx-checkpoints","0"] if quick_vulkan(cfg) and not cfg.get("reuseContext") else []),
        "--no-slots",*(["--mmproj",str(cfg["projector"])] if cfg.get("projector") else ["--no-mmproj"]),"--gpu-layers",("0" if cfg.get("device","cpu")=="cpu" else str(cfg.get("layers") or "auto")),"--ctx-size",str(cfg["context"]),
        "--batch-size",str(batch),"--ubatch-size",str(ubatch),
        "--threads",str(threads),"--threads-batch",str(min(os.cpu_count() or 2,threads*2)),"--flash-attn","auto","--jinja","--reasoning","auto"]


class NativeEndpoint(Endpoint):
    native=True

    def __init__(self,port,key,identity):
        super().__init__(f"http://127.0.0.1:{port}","openai",key,False)
        self.identity=identity

    def scope(self, model):
        # The random loopback port changes every launch. History follows the exact weights.
        return json.dumps(["builtin",self.identity,model])


class LocalSetup:
    def __init__(self,folder=None):
        self.choice_file=Path(folder)/"llama-device.json" if folder else None
        self.lock=threading.RLock()
        self.cancel=threading.Event()
        self.task=None
        self.process=self.directory=self.endpoint=None
        self.pool={}
        self.inventory={}
        self.protected=set()
        self.active={}
        self.state={"phase":"idle"}

    def preference(self):
        try:
            if self.choice_file:
                pref=json.loads(self.choice_file.read_bytes())
                if (isinstance(pref,dict) and pref.get("device") in ("auto","cuda","vulkan","cpu")
                    and type(pref.get("layers")) is int and 0<=pref["layers"]<=999):
                    return {k:pref[k] for k in ("device","layers","source","profile","vision","context","threads","batch","file","quickVulkan","reuseContext") if k in pref}
        except (OSError,ValueError):pass
        return dict(device="auto",layers=0)

    def save_device(self,cfg):
        if not self.choice_file:return
        temp=self.choice_file.with_suffix(".tmp")
        try:
            temp.write_text(json.dumps(dict(**cfg.get("saved",{}),device=cfg["requested"],layers=cfg["layers"])),encoding="utf8")
            temp.replace(self.choice_file)
        except OSError:
            self.active["notice"]="処理先を保存できませんでした。"

    def last_run(self):
        if self.choice_file:
            try:
                data=json.loads(self.choice_file.with_name("llama-last-run.json").read_bytes())
                if isinstance(data,dict) and data.get("backend") in BACKENDS:return data
            except (OSError,ValueError,TypeError):pass
        return {}

    def record_run(self,cfg):
        if not self.choice_file:return
        path=self.choice_file.with_name("llama-last-run.json")
        temp=path.with_suffix(".tmp")
        try:
            record=dict(at=time.strftime("%Y-%m-%d %H:%M"),requested=cfg["requested"],
                        backend=cfg["device"],primed=self.active.get("primed"),layers=self.active["layers"],fallback=cfg.get("fallback",""))
            temp.write_text(json.dumps(record,ensure_ascii=False),encoding="utf8")
            temp.replace(path)
        except OSError:pass

    def alive(self):
        return self.process is not None and self.process.poll() is None

    def choices(self, shared=False, explicit=""):
        with self.lock:
            locations=[(MODEL_DIR,"Standard")]
            if shared:
                locations.append((Path.home()/".lmstudio"/"models","LM Studio"))
            if explicit:
                path=Path(explicit.strip().strip('"'))
                if (not path.is_absolute() or len(path.drive)!=2 or path.drive[1]!=":" or
                        not path.is_file() or path.suffix.lower()!=".gguf" or len(path.resolve().drive)!=2):
                    raise ValueError("このPCにある会話用GGUFのフルパスを指定してください。")
                locations.insert(0,(path,"指定ファイル"))
            models=[]
            self.pool={}
            seen=set()
            previous=self.preference().get("file")
            if previous and not shared and not explicit:
                old=Path(previous)
                if old.is_absolute() and len(old.drive)==2 and old.suffix.lower()==".gguf" and old.is_file():
                    locations.append((old,"前回の指定ファイル"))
            for root,origin in locations:
                if not root.exists():
                    continue
                for file in (root.rglob("*.gguf") if root.is_dir() else [root]):
                    if (not file.is_file() or file.name.lower().startswith(("mmproj","mtp-","projector-","adapter-","lora-"))
                            or re.search(r"-\d{5}-of-\d{5}\.gguf$",file.name,re.I) and "-00001-of-" not in file.name):
                        continue
                    path=file.resolve()
                    if path in seen or len(path.drive)!=2 or not path.is_relative_to(root.resolve()):
                        continue
                    seen.add(path)
                    token=secrets.token_hex(12)
                    self.pool[token]=path
                    models.append(dict(id=token,file=path.name,size=path.stat().st_size,origin=origin,
                        previous=str(path)==previous,recommended=path.name==RECOMMENDED.name,profile=profile_for(path.name)["id"]))
            if explicit and not any(m["origin"]=="指定ファイル" for m in models):
                raise ValueError("指定のファイルは会話モデルとして選択できません。分割GGUFは先頭を指定してください。")
            self.inventory=model_files.snapshot(MODEL_DIR)
            files=[dict(token=t,name=p.name,path=str(p.relative_to(MODEL_DIR)),size=st[2],locked=self.alive() and p.resolve() in self.protected) for t,(p,st) in self.inventory.items()]
            return dict(free=shutil.disk_usage(ROOT).free,partials=[dict(key=k,file=ASSETS[k]["file"],size=p.stat().st_size,stamp=str(p.stat().st_mtime_ns)) for k,p in partials()],
                        preference=self.preference(),devices=device_options(),lastRun=self.last_run(),files=files,models=models,recommended=list(recommendations()),profiles=PROFILES,modelReady=RECOMMENDED.is_file(),
                        runtimeReady=RUNTIME.is_file(),active=self.active if self.alive() else {},
                        sizes={k:ASSETS[k]["size"] for k in ("llama","standardLLM","asr","tts")},
                        asr=ASR.is_file(),tts=TTS.is_file(),state=self.state.copy())

    def restart_download(self,obj):
        with self.lock:
            if obj.get("confirmed") is not True or (self.task and self.task.is_alive()):
                raise ValueError("準備中は途中ファイルを変更できません。")
            for key,path in partials():
                if key==obj.get("key") and str(path.stat().st_mtime_ns)==obj.get("stamp") and path.stat().st_size==obj.get("size"):
                    path.unlink()
                    return {}
            raise ValueError("途中ファイルが変わりました。一覧を更新してください。")

    def remove_file(self,obj):
        with self.lock:
            if self.task and self.task.is_alive():raise ValueError("準備中です。完了後に操作してください。")
            model_files.remove(MODEL_DIR,self.inventory,obj,self.protected if self.alive() else set())
            self.pool.clear()

    def update(self,label,file="",done=0,total=0):
        with self.lock:
            self.state.update(label=label,file=file,done=done,total=total)

    def resume(self,model):
        pref=self.preference()
        if pref.get("file"):
            saved=next((r for r in self.choices()["models"] if r["previous"]),None)
            if not saved:raise ValueError("前回のGGUFが見つかりません。")
            pref["source"]=saved["id"]
        elif pref.get("source") not in CATALOG:
            raise ValueError("前回の内蔵モデルを選び直してください。")
        return self.start(dict(pref,mode="native",confirmed=True),offline=True,expected=model)

    def start(self,args,*,remember=False,offline=False,expected=None):
        with self.lock:
            if self.task and self.task.is_alive():
                raise ValueError("準備中です。実行中の操作を確認してください。")
            mode=args.get("mode")
            if mode not in ("native","voice") or args.get("confirmed") is not True:
                raise ValueError("準備する内容を確認してください。")
            if mode=="native" and self.alive():
                raise ValueError("内蔵モデルが起動中です。切り替えるときは先に内蔵モデルを解放してください。")
            source=args.get("source","recommended")
            key=source if source in CATALOG else None
            path=candidate(key) if key else RECOMMENDED if source=="recommended" else self.pool.get(source)
            if not path:
                raise ValueError("モデルの一覧を取得し直してください。")
            if expected is not None:
                alias=re.sub(r"[^a-zA-Z0-9._-]","-",path.stem).strip("-")
                if not path.is_file() or not alias or alias!=expected:
                    raise ValueError("前回のモデルと一致しません。接続先を選び直してください。")
            cfg=profile_for(path.name,args.get("profile","auto")).copy()
            device=args.get("device","auto")
            if device not in ("auto","cpu","cuda","vulkan"):raise ValueError("処理先を確認してください。")
            layers=args.get("layers",0)
            if type(layers)!=int or not 0<=layers<=999:raise ValueError("GPUへの割り当てを確認してください。")
            cfg["reuseContext"]=args.get("reuseContext") is True
            cfg["quickVulkan"]=args.get("quickVulkan",True) is True
            cfg.update(requested=device,layers=layers,remember=remember,offline=offline)
            if key:
                cfg["catalog"]=key
                if args.get("vision") is True:
                    cfg["projector"]=candidate(key,True)
            for field,maximum in (("threads",os.cpu_count() or 1),("batch",2048)):
                v=args.get(field,0)
                if type(v)!=int or not 0<=v<=maximum:raise ValueError("スレッド数とバッチの範囲を確認してください。")
                if v:cfg[field]=v
                if field=="threads" and v:cfg["manualThreads"]=True
            if args.get("context"):
                if args["context"] not in (2048,4096,8192,16384,32768):
                    raise ValueError("コンテキスト長を確認してください。")
                cfg["context"]=args["context"]
            cfg["saved"]={k:args[k] for k in ("vision","context","threads","batch","profile") if k in args}
            cfg["saved"]["reuseContext"]=cfg["reuseContext"]
            cfg["saved"]["quickVulkan"]=cfg["quickVulkan"]
            if key:cfg["saved"]["source"]=key
            elif source!="recommended":cfg["saved"]["file"]=str(path.resolve())
            required=[]
            if mode=="voice" or args.get("voice") is True:
                required.extend([("asr",ASR),("tts",TTS)])
            if mode=="native":
                if key:required.append((key,path))
                if cfg.get("projector"):required.append((key+"Vision",cfg["projector"]))
                engine=device_options()["autoOrder"][0] if device=="auto" else device
                required.extend(zip(BACKENDS[engine],runtime_files(engine)))
            if not offline:
                partial={k:p.stat().st_size for k,p in partials()}
                need=sum(max(0,ASSETS[k]["size"]-partial.get(k,0)) for k,f in required if not f.exists())
                free=shutil.disk_usage(ROOT).free
                if need>free:raise ValueError(f"取得先の空き容量が不足しています。残りの取得量 {need/1e9:.2f} GB、空き {free/1e9:.2f} GB。")
            self.cancel.clear()
            self.state=dict(id=secrets.token_hex(12),phase="working",mode=mode,label="準備中",file="",done=0,total=0)
            self.task=threading.Thread(target=self.prepare,args=(mode,path,cfg,args.get("voice") is True),daemon=True)
            self.task.start()
            return self.state.copy()

    def start_backend(self,path,identity,cfg):
        auto=cfg["requested"]=="auto"
        order=device_options()["autoOrder"] if auto else [cfg["requested"]]
        failures=[]
        for mode in order:
            if self.cancel.is_set():raise InterruptedError()
            cfg.update(device=mode,fallback="、".join(failures))
            offline=cfg.get("offline",False) or (auto and mode=="cuda")
            stage="ファイルの準備"
            try:
                if mode=="vulkan" and cfg.get("_preload"):
                    cfg["_ready"]=cfg["_preload"].result()
                else:
                    for name,file in zip(BACKENDS[mode],runtime_files(mode)):
                        checked_download(file,ASSETS[name],self.cancel,self.update,offline=offline)
                if self.cancel.is_set():raise InterruptedError()
                stage="起動"
                self.launch(path,identity,cfg)
                return
            except InterruptedError:raise
            except (OSError,ValueError,BadZipFile,http.client.HTTPException) as exc:
                if not auto or mode=="cpu":
                    if failures and isinstance(exc,ValueError):
                        raise ValueError("、".join(failures)+"。CPUの準備にも失敗しました。接続設定で必要なファイルを確認してください。") from None
                    raise
                self.release()
                if self.cancel.is_set():raise InterruptedError()
                if str(exc).startswith("GPUでの読み込み"):stage="GPU割り当ての確認"
                if isinstance(exc,DownloadError):reason="："+str(exc)
                elif "未導入です" in str(exc):reason="：未導入です。接続設定で準備してください"
                elif "内容が一致しません" in str(exc):reason="：整合性の照合に失敗しました"
                elif stage=="GPU割り当ての確認":reason="：GPUへの配置を確認できません"
                else:reason="：エンジンのファイルとドライバーを確認してください"
                failures.append(mode.upper()+"の"+stage+"に失敗"+reason)
                self.update(failures[-1]+"。次の処理先を確認中",path.name)

    def prepare(self,mode,path,cfg,voice):
        result=dict(phase="done",label="準備できました")
        pool=None
        try:
            if mode=="voice" or voice:
                for goal,name in ((ASR,"asr"),(TTS,"tts")):
                    if self.cancel.is_set():
                        raise InterruptedError()
                    checked_download(goal,ASSETS[name],self.cancel,self.update,offline=cfg.get("offline",False))
            if mode=="native":
                self.release()
                if self.cancel.is_set():
                    raise InterruptedError()
                if (cfg.get("catalog")=="standardLLM" and path.is_file()
                        and cfg.get("quickVulkan") and cfg["requested"] in ("auto","vulkan")
                        and all(f.is_file() for f in runtime_files("vulkan"))
                        and (cfg["requested"]=="vulkan" or device_options()["autoOrder"][0]=="vulkan")):
                    from concurrent.futures import ThreadPoolExecutor
                    pool=ThreadPoolExecutor(max_workers=1)
                    cfg["_preload"]=pool.submit(self.preload_vulkan)
                if cfg.get("catalog"):
                    key=cfg["catalog"]
                    def verify(dest,spec,progress):
                        if dest.parent==MODEL_DIR:
                            checked_download(dest,spec,self.cancel,progress,offline=cfg.get("offline",False))
                        elif not dest.is_file() or fingerprint(dest,self.cancel,progress)!=spec["sha"]:
                            raise ValueError(dest.name+" の内容が一致しません。共有ファイルは変更していません。")
                    projector=cfg.get("projector")
                    if projector and projector.is_file() and path.is_file():
                        from concurrent.futures import ThreadPoolExecutor
                        with ThreadPoolExecutor(max_workers=1) as worker:
                            extra=worker.submit(verify,projector,ASSETS[key+"Vision"],lambda *a:None)
                            verify(path,ASSETS[key],self.update)
                            extra.result()
                    else:
                        verify(path,ASSETS[key],self.update)
                        if projector:verify(projector,ASSETS[key+"Vision"],self.update)
                    identity=ASSETS[key]["sha"]
                elif path==RECOMMENDED:
                    if self.cancel.is_set():
                        raise InterruptedError()
                    checked_download(path,ASSETS["standardLLM"],self.cancel,self.update,offline=cfg.get("offline",False))
                    identity=ASSETS["standardLLM"]["sha"]
                else:
                    with path.open("rb") as f:
                        if f.read(4)!=b"GGUF":
                            raise ValueError("GGUFのヘッダーを確認してください。")
                    identity=fingerprint(path,self.cancel,self.update)
                    if path.name==RECOMMENDED.name and identity!=ASSETS["standardLLM"]["sha"]:
                        raise ValueError("推奨モデルと同名ですが内容が異なります。ファイルを確認してください。")
                self.start_backend(path,identity,cfg)
                if not self.cancel.is_set():self.record_run(cfg)
                result["model"]=self.active["model"]
                if cfg["remember"] and not self.cancel.is_set():self.save_device(cfg)
            if self.cancel.is_set():
                raise InterruptedError()
        except InterruptedError:
            result=dict(phase="cancelled",label="準備を中止しました。取得済みのデータは次回も利用できます。")
        except ValueError as e:
            result=dict(phase="error",label=str(e))
        except BadZipFile:
            result=dict(phase="error",label="内蔵エンジンのZIPを開けません。再取得してください。")
        except (OSError,http.client.HTTPException) as exc:
            result=dict(phase="error",label=explain(exc)[0])
        except Exception:
            result=dict(phase="error",label="準備に失敗しました。ファイルの形式と動作環境を確認してください。")
        finally:
            if pool:
                pool.shutdown(wait=True)
                job=cfg.pop("_preload")
                if not job.exception() and job.result() is not self.directory:
                    job.result().cleanup()
            if mode=="native" and (result["phase"]!="done" or not self.alive()):
                self.release()
            with self.lock:
                self.state.update(result,asr=ASR.is_file(),tts=TTS.is_file())

    def extract_runtime(self,device):
        directory=tempfile.TemporaryDirectory(prefix="strata-llama-")
        try:
            folder=Path(directory.name)
            for runtime in runtime_files(device):
                with ZipFile(runtime) as archive:
                    for item in archive.infolist():
                        name=item.filename
                        if name=="llama-server.exe" or name.endswith(".dll"):
                            if Path(name).name!=name:
                                raise ValueError("ランタイムの構成を確認してください。")
                            archive.extract(item,folder)
            return directory
        except BaseException:
            directory.cleanup()
            raise

    def preload_vulkan(self):
        for key,file in zip(BACKENDS["vulkan"],runtime_files("vulkan")):
            checked_download(file,ASSETS[key],self.cancel,lambda *a:None,offline=True)
        return self.extract_runtime("vulkan")

    def launch(self,path,identity,cfg):
        self.update("内蔵 llama.cpp を起動中（"+cfg["device"].upper()+"）",path.name)
        self.directory=cfg.pop("_ready",None) or self.extract_runtime(cfg["device"])
        folder=Path(self.directory.name)
        if self.cancel.is_set():
            raise InterruptedError()
        with socket.socket() as sock:
            sock.bind(("127.0.0.1",0))
            port=sock.getsockname()[1]
        key=secrets.token_hex(32)
        target=NativeEndpoint(port,key,identity)
        target.profile_reasoning=cfg["reasoning"]
        target.vision=bool(cfg.get("projector"))
        target.context=cfg["context"]
        alias=re.sub(r"[^a-zA-Z0-9._-]","-",path.stem).strip("-") or "GGUF-"+identity[:12]
        args=launch_arguments(folder/"llama-server.exe",path,alias,port,cfg)
        if self.choice_file:
            from .desktop_tools import preferences
            options=preferences(self.choice_file.parent)
            args[args.index('--flash-attn')+1]=options.get('flash','auto')
            if options.get('cache')=='cpu':args.append('--no-kv-offload')
            if options.get('adapter') and identity==ASSETS['standardLLM']['sha']:
                from .study import prepare_adapter
                self.update("追加学習の出力層を準備中",path.name)
                adapter=prepare_adapter(self.choice_file.parent,path,identity,options['adapter'],folder)
                args[args.index('--model')+1]=str(folder/'output-model.gguf')
                args.extend(['--lora',str(adapter)])
        # Inherit neither cloud configuration nor server flags from other installations.
        env={k:v for k,v in os.environ.items() if k.upper() in
             ("SYSTEMROOT","WINDIR","TEMP","TMP","PATH","USERPROFILE","APPDATA","LOCALAPPDATA","NUMBER_OF_PROCESSORS")}
        if quick_vulkan(cfg):
            env["GGML_VK_DISABLE_COOPMAT2"]="1"
        env["LLAMA_API_KEY"]=key
        self.process=subprocess.Popen(args,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,
            cwd=folder,env=env,creationflags=subprocess.CREATE_NO_WINDOW)
        stats={}
        threading.Thread(target=observe_offload,args=(self.process.stderr,stats),daemon=True).start()
        for _ in range(600):
            if self.cancel.wait(.25):
                raise InterruptedError()
            if not self.alive():
                raise ValueError("llama.cpp が起動できません。対応GGUF、空きメモリ、コンテキスト長を確認してください。")
            try:
                if alias in target.models():
                    if cfg["device"]!="cpu":
                        for _ in range(20):
                            if "layers" in stats:break
                            time.sleep(.025)
                    if cfg["device"]!="cpu" and not stats.get("layers"):
                        raise RuntimeError("GPUでの読み込みを確認できません。CPUを選択するか、GPUドライバーと空き容量を確認してください。")
                    primed=None
                    if quick_vulkan(cfg):
                        self.update("Vulkanで初回の会話を準備中（初回は時間がかかります）",path.name)
                        primed=prime_vulkan(target,self.cancel)
                        if self.cancel.is_set():raise InterruptedError()
                        if not self.alive():raise RuntimeError("Vulkanの事前処理中に終了しました。")
                    target.backend=cfg["device"]
                    target.layers=stats.get("layers",0)
                    target.fallback=cfg.get("fallback","")
                    with self.lock:
                        self.endpoint=target
                        self.protected={path.resolve()}
                        if cfg.get("projector"):self.protected.add(cfg["projector"].resolve())
                        if "-00001-of-" in path.name:self.protected.update(x.resolve() for x in path.parent.glob(path.name.replace("-00001-of-","-?????-of-")))
                        self.active=dict(requested=cfg.get("requested",target.backend),model=alias,primed=primed,backend=target.backend,layers=target.layers,fallback=target.fallback,vision=target.vision,profile=cfg["label"],context=cfg["context"],url=target.url)
                    return
            except RuntimeError as e:raise ValueError(str(e)) from e
            except (ValueError,OSError,http.client.HTTPException):
                pass
        raise ValueError("内蔵モデルの起動を確認できませんでした。メモリとモデルの対応状況を確認してください。")

    def progress(self,args):
        with self.lock:
            if not self.state.get("id") or args.get("id")!=self.state["id"]:
                raise ValueError("実行中の準備を選んでください。")
            if args.get("operation")=="cancel" and self.state["phase"]=="working":
                self.cancel.set()
            return self.state.copy()

    def release(self):
        with self.lock:
            self.endpoint=None
            self.active={}
            if self.alive():
                self.process.terminate()
                self.process.wait(timeout=10)
            self.process=None
            if self.directory:
                self.directory.cleanup()
                self.directory=None

    def close(self):
        self.cancel.set()
        if self.task and self.task.is_alive():
            self.task.join(timeout=65)
        self.release()
