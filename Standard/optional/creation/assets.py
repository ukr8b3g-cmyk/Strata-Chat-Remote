"""Optional Standard assets. No lookup, import of a wheel or network transfer at startup."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import stat
import sys
import tempfile
from urllib.parse import unquote, urlsplit
import zipfile

from core.config import ROOT, TTS, VOICES, ASR
from .downloads import MANIFEST, engine_ok, extract, fetch, fingerprint, verified

HOME = Path(__file__).resolve().parent
STORE = HOME / "local"
VERSION = "f5917dd"
_CACHE = {}
_ACTIVE = {}
LIB = {"image": "pillow", "song": "numpy"}
KIND = {"image": "画像", "song": "音楽"}
NOTICES = ("CircleStone.md", "NVIDIA-Open-Model.txt", "Apache-2.0.txt", "TAEHV.txt",
           "stable-diffusion.cpp.txt", "Anima-Lite-MIT.txt")


def child_env(gpu):
    env = os.environ.copy()
    env["PATH"] = str(ROOT / "runtime") + os.pathsep + env.get("PATH", "")
    if gpu:
        env.update(CUDA_MODULE_LOADING="LAZY", CUDA_CACHE_MAXSIZE="1073741824")
        if not env.get("CUDA_CACHE_PATH"):
            cache = STORE / "cuda-cache"
            cache.mkdir(exist_ok=True, parents=True)
            env["CUDA_CACHE_PATH"] = str(cache)
    return env


def ffmpeg():
    # An installed FFmpeg is reused. Never launch an executable supplied by a web request.
    for directory in os.get_exec_path():
        if directory and Path(directory).is_absolute():
            exe = Path(directory)/"ffmpeg.exe"
            if exe.is_file():
                return str(exe)
    return ""


def package(name):
    return STORE / MANIFEST[name]["file"][:-4]


def ready(name):
    folder = package(name)
    mod = "numpy" if name == "numpy" else "PIL"
    try:
        return ((folder/mod/"__init__.py").is_file() and
                (folder/".complete").read_text("ascii").strip() == MANIFEST[name]["sha"])
    except (OSError, UnicodeError):
        return False


def activate(name):
    if not ready(name):
        raise ValueError("作成に必要な追加部品を準備してください。")
    path = str(package(name))
    if path not in sys.path:
        sys.path.append(path)


def install(name, wheel, check):
    row = MANIFEST[name]
    if not verified(wheel, row, check):
        raise ValueError("追加部品の検証に失敗しました。")
    dest = package(name)
    if dest.exists():
        if ready(name):
            return
        raise ValueError("以前の追加部品が不完全です。local 内の該当フォルダーを移動してから再試行してください。")
    with tempfile.TemporaryDirectory(dir=STORE) as tmp, zipfile.ZipFile(wheel) as z:
        base = Path(tmp)/"lib"
        base.mkdir()
        for item in z.infolist():
            check()
            member = item.filename
            if item.is_dir():
                continue
            relative = Path(member)
            if ("\\" in member or ":" in member or relative.is_absolute() or ".." in relative.parts
                    or not (base/relative).resolve().is_relative_to(base.resolve())
                    or stat.S_ISLNK(item.external_attr >> 16)):
                raise ValueError("追加部品の内容を確認してください。")
            target = base/relative
            target.parent.mkdir(parents=True, exist_ok=True)
            with z.open(item) as inp, target.open("xb") as output:
                shutil.copyfileobj(inp, output)
        (base/".complete").write_text(row["sha"],"ascii")
        check()
        base.rename(dest)


def source_folder(source):
    if not isinstance(source, str) or len(source)>1024 or "\0" in source:
        raise ValueError("Anima Lite のフォルダーを確認してください。")
    if not source.strip():
        return None
    path = Path(source.strip().strip('"'))
    if not path.is_absolute() or str(path).startswith("\\\\") or not path.is_dir():
        raise ValueError("このPCの Anima Lite Portable のフォルダーを指定してください。")
    return path.resolve()


def valid_file(p,row,check):
    try:
        key = (p, row["sha"])
        if not p.is_file() or p.is_symlink():
            return False
        stamp = fingerprint(p)
        if _CACHE.get(key)==stamp:
            return True
        if verified(p,row,check):
            _CACHE[key]=stamp
            return True
    except OSError:
        pass
    return False


def valid_engine(folder,device,check):
    if not (folder/"sd-cli.exe").is_file():
        return False
    expected = MANIFEST["engines"][device]
    return (all(p.name in expected for p in folder.glob("*.dll")) and
            all(valid_file(folder/n,row,check) for n,row in expected.items() if n.endswith((".exe",".dll"))))


def resolve(device,source,check):
    if device not in ("cpu","gpu","vulkan"):
        raise ValueError("画像の処理先を選択してください。")
    sources = [source_folder(source), STORE]
    roots = [r for r in sources if r]
    models = []
    for row in MANIFEST["models"]:
        actual = unquote(urlsplit(row["url"]).path.split("/")[-1])
        options = (base/place/file for base in roots for place in ("models", "", "models/anima",
                   "anima12b/models","anima/models") for file in dict.fromkeys((row["file"],actual)))
        models.append(next((p for p in options if valid_file(p,row,check)),None))
    name = "cuda12" if device=="gpu" else device
    folders = (base/sub for base in roots for sub in ("engines/"+VERSION+"/"+device,
                   "engines/"+device, "engines/art_"+device, "runtime/"+name, name, ""))
    engine = next((p for p in folders if valid_engine(p,device,check)),None)
    return models,engine


def paths(device):
    if device not in _ACTIVE:
        raise ValueError("画像モデルを準備してください。")
    return _ACTIVE[device]


def terms():
    return [{"title":name, "text": (HOME/"notices"/name).read_text("utf-8-sig")} for name in NOTICES]


def library_cost(feature):
    name=LIB[feature]
    return 0 if ready(name) else MANIFEST[name]["size"]


def transfer(row, target, control):
    if not target.resolve().is_relative_to(STORE.resolve()) or target.name!=row["file"]:
        raise ValueError("追加部品の保存先を確認してください。")
    if target.exists():
        if valid_file(target,row,control.check):
            return
        raise ValueError(target.name+" が指定された版と異なるため、上書きしません。")
    partial = target.with_suffix(target.suffix+".part")
    if partial.is_symlink():
        raise ValueError("一時ファイルの保存先を確認してください。")
    def progress(n):
        control.update(f"{row['file']} を取得中　{n / 1e6:.1f} / {row['size'] / 1e6:.1f} MB")
    fetch(row,target,control.check,progress)


def ensure_library(feature,control):
    name=LIB[feature]
    if ready(name):
        return
    row=MANIFEST[name]
    STORE.mkdir(parents=True,exist_ok=True)
    target=STORE/"packages"/row["file"]
    transfer(row,target,control)
    control.update(name+" を標準のPythonと別に展開しています")
    install(name,target,control.check)
    target.unlink(missing_ok=True)


LABEL = {"gpu":"CUDA","vulkan":"Vulkan","cpu":"CPU"}

def driver(device):
    dll={"gpu":"nvcuda.dll","vulkan":"vulkan-1.dll"}[device]
    return (Path(os.environ.get("SystemRoot",r"C:\Windows"))/"System32"/dll).is_file()

def choose(settings,control):
    requested=settings["device"]
    failed=getattr(control,"failed_devices",set())
    if requested=="auto":
        if "gpu" not in failed and driver("gpu"):
            models,engine=resolve("gpu",settings["folder"],control.check)
            if engine:
                return "gpu",models,engine
        requested="vulkan" if "vulkan" not in failed and driver("vulkan") else "cpu"
    return requested,*resolve(requested,settings["folder"],control.check)

def plan(feature,settings,control):
    if feature not in LIB:
        raise ValueError("追加機能を選択してください。")
    control.check()
    name=LIB[feature]
    entries=[] if ready(name) else [MANIFEST[name]]
    if feature=="image":
        control.update("画像モデルと描画エンジンを照合しています")
        device,models,engine=choose(settings,control)
        control.device=device
        entries.extend(row for row,p in zip(MANIFEST["models"],models) if not p)
        if not engine:
            entries.extend(MANIFEST[device])
        else:
            if all(models):
                _ACTIVE[device]=(engine/"sd-cli.exe",*models)
    else:
        if not ffmpeg():
            raise ValueError("FFmpeg が見つかりません。ffmpeg.exe のフォルダーを PATH に追加し、Standard を開き直してください。")
        if not TTS.is_file():
            raise ValueError("先に「音声を準備」または Prepare-Voice.cmd で Irodori を準備してください。")
        if hashlib.sha256((HOME/"native/sing-live.exe").read_bytes()).hexdigest()!=MANIFEST["world"]:
            raise ValueError("歌唱エンジンが指定の版と一致しません。")
    review = dict(files=[{"name":r["file"],"bytes":r["size"],"source":urlsplit(r["url"]).hostname} for r in entries],
                  bytes=sum(r["size"] for r in entries),available=not entries)
    if feature=="image":
        review["backend"]=device
    revision = [settings,feature,review,MANIFEST]
    if feature=="image":
        revision.append(terms())
    review["revision"]=hashlib.sha256(json.dumps(revision,sort_keys=True).encode()).hexdigest()
    return review


def install_all(feature,settings,review,control):
    current=plan(feature,settings,control)
    if not review or review!=current["revision"]:
        raise ValueError("準備内容が変わりました。もう一度確認してください。")
    ensure_library(feature,control)
    if feature=="image":
        device=current["backend"]
        models,engine=resolve(device,settings["folder"],control.check)
        for row,p in zip(MANIFEST["models"],models):
            if p is None:
                transfer(row,STORE/"models"/row["file"],control)
        if not engine:
            dest=STORE/"engines"/VERSION/device
            if dest.exists():
                raise ValueError("画像エンジンに一致しないファイルがあります。既存のフォルダーは保持しました。")
            dest.parent.mkdir(parents=True,exist_ok=True)
            with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
                work = Path(tmp)/"engine"
                work.mkdir()
                for row in MANIFEST[device]:
                    archive=STORE/"packages"/row["file"]
                    transfer(row,archive,control)
                    extract(archive,work,MANIFEST["engines"][device],control.check)
                if not engine_ok(work,device,control.check):
                    raise ValueError("描画エンジンの検証に失敗しました。")
                control.check()
                work.rename(dest)
            for row in MANIFEST[device]:
                (STORE/"packages"/row["file"]).unlink(missing_ok=True)
    final=plan(feature,settings,control)
    if not final["available"]:
        raise ValueError("必要な追加部品を確認してください。")
    return final
