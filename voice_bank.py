"""Generated reference clips. Only content hashes cross the UI/worker boundary."""
import base64
import hashlib
import io
import json
import re
import wave
import zipfile
from pathlib import Path

# Decoded PCM may differ slightly between Edge versions. Cache the actual
# reference key by compressed asset revision instead of pinning a decoder.
MIU_ASSET = '8decc77bfadf0cd489cff1a3f00c9d9d5951040b7d8269fc9d02d07a3d8058f2'

def miu_index():
    return folder / ('miu-' + MIU_ASSET + '.txt')

def miu_reference():
    try:
        key = miu_index().read_text(encoding='ascii')
        if hashlib.sha256(path(key).read_bytes()).hexdigest() == key:
            return key
    except (ValueError, OSError):
        pass
    return None

folder = None
MAX = 64 * 1024 * 1024

def configure(data):
    global folder
    folder = Path(data) / "MyVoices"

def path(key):
    if not isinstance(key,str) or not re.fullmatch("[a-f0-9]{64}",key):
        raise ValueError("固定音声の識別子が不正です。")
    file = folder / (key+".wav")
    if not file.is_file():
        raise ValueError("固定音声がありません。バックアップを復元してください。")
    return file

def audio(key):
    return base64.b64encode(path(key).read_bytes()).decode("ascii")

def validate(data):
    if len(data)>3_000_000:
        raise ValueError("見本は30秒以内にしてください。")
    with wave.open(io.BytesIO(data)) as f:
        n=f.getnframes()
        if (f.getnchannels(),f.getsampwidth(),f.getframerate())!=(1,2,48000) or not 4800<=n<=1440000 or len(f.readframes(n))!=2*n:
            raise ValueError("見本の音声形式を確認してください。")
    return hashlib.sha256(data).hexdigest()

def put(key,data):
    folder.mkdir(parents=True,exist_ok=True)
    target=folder/(key+".wav")
    if not target.exists() or hashlib.sha256(target.read_bytes()).hexdigest()!=key:
        target.write_bytes(data)

def refs(doc):
    if doc.get("format")!="strata-voices-1" or not isinstance(doc.get("voices"),list):
        raise ValueError("マイボイスのバックアップを選んでください。")
    found=set()
    for voice in doc["voices"]:
        key=voice.get("reference")
        if key:
            if not re.fullmatch("[a-f0-9]{64}",key):
                raise ValueError("参照音声の形式が違います。")
            found.add(key)
    return found

def handle(route,args):
    try:
        if route=="/voice-cache":
            data=base64.b64decode(args["wav"],validate=True)
            key=validate(data)
            put(key,data)
            if args.get("builtin")=="miu":
                miu_index().write_text(key,encoding="ascii")
            return {"reference":key}
        if route=="/voice-export":
            keys=refs(args)
            manifest=json.dumps(args,ensure_ascii=False).encode()
            if len(manifest)>2_000_000 or sum(path(k).stat().st_size for k in keys)+len(manifest)>MAX:
                raise ValueError("64 MBを超えます。個別保存してください。")
            out=io.BytesIO()
            with zipfile.ZipFile(out,"w") as z:
                z.writestr("voices.json",manifest)
                for k in sorted(keys):
                    z.write(path(k),k+".wav")
            return {"zip":base64.b64encode(out.getvalue()).decode("ascii")}
        if len(args["zip"])>92_000_000:
            raise ValueError("バックアップが大きすぎます。")
        with zipfile.ZipFile(io.BytesIO(base64.b64decode(args["zip"],validate=True))) as z:
            if sum(f.file_size for f in z.infolist())>MAX or z.getinfo("voices.json").file_size>2_000_000:
                raise ValueError("展開後のサイズが大きすぎます。")
            doc=json.loads(z.read("voices.json"))
            keys=refs(doc)
            if len(z.infolist())!=1+len(keys):
                raise ValueError("ファイルの構成を確認してください。")
            clips={k:z.read(k+".wav") for k in keys}
            if any(validate(buf)!=k for k,buf in clips.items()):
                raise ValueError("音声ファイルが破損しています。")
            for k,buf in clips.items():
                put(k,buf)
            return doc
    except (zipfile.BadZipFile,EOFError,wave.Error,KeyError,AttributeError,RuntimeError,TypeError,ValueError) as exc:
        raise ValueError("マイボイスのファイルを確認してください。"+(str(exc) if isinstance(exc,ValueError) else "")) from exc
