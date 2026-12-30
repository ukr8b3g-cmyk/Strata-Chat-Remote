"""Only assets in the template are eligible. Never search other installations."""
import hashlib
import json
import re
from pathlib import Path

from .layout import HOME,ROOT,resource


def metadata(name):
    return json.loads((ROOT / name).read_text(encoding="utf-8-sig"))


def local(relative, folder):
    path = resource(relative).resolve()
    if not path.is_relative_to(resource(folder)):
        raise ValueError("指定のフォルダー内にファイルを置いてください。")
    return path


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


CHARACTERS = metadata("presets/characters.json")
MODELS = metadata("models.json")
ASR = local(MODELS["asr"]["file"], "models/asr")
TTS = local(MODELS["tts"]["file"], "models/tts")
PRESET = metadata("presets/standard.json")
DEFAULTS = PRESET["shared"]
TUNING = PRESET["tuning"]
RECOMMENDED = MODELS["llm"][PRESET["recommendedLLM"]]
RECOMMENDATIONS = {PRESET["title"]: RECOMMENDED, **{
    label: MODELS["llm"][key] for label,key in PRESET.get("otherRecommendations",{}).items()
}}
VOICES = {}
for row in MODELS["voices"]:
    name = row["id"]
    if not re.fullmatch("[a-z][a-z0-9_-]*", name) or name in VOICES:
        raise ValueError("話者IDを確認してください。")
    voice = local(row["file"], "assets/voices")
    if voice.is_file() and digest(voice) == row["sha256"]:
        VOICES[name] = voice
if DEFAULTS["voice"] not in VOICES:
    raise ValueError("標準の話者GGUFが見つからないか、ハッシュが一致しません。")


def optional_ready():
    root = HOME / "optional/meguru"
    return all((root / "packages" / pkg / "__init__.py").is_file()
               for pkg in ("numpy", "onnxruntime", "tokenizers")) and all(
        (root / f["file"]).is_file() and (root / f["file"]).stat().st_size == f["size"]
        for f in metadata("downloads.json")["meguru"])


def reading_entry(line):
    """Keep old equals-delimited keys intact, including keys containing arrows."""
    if '=' in line and '=>' not in line:
        return tuple(line.split('=',1))
    pair=re.split(r'\s*(?:→|->|=>|=|＝|\t)\s*',line,maxsplit=1)
    return (pair[0],pair[1]) if len(pair)==2 else (line,'')


def tuning(data):
    if not isinstance(data,dict) or data.keys()-TUNING.keys():
        raise ValueError("詳細設定の項目を確認してください。")
    values={**TUNING, **data}
    from .extended_voice import validate
    validate(values['detail'])
    for key,choices in (("characterMode",("auto","plain",*CHARACTERS["roles"])),
                        ("talkEnding",("auto","plain",*CHARACTERS["endings"])),
                        ("mode",("dark","light","auto")),("accent",("amber","blue","pink","mint")),
                        ("surface",("standard","warm","plain")),("length",("brief","auto","detail","free")),
                        ("startupRoute",("ask","auto","off")),("clockMode",("auto","off")),("contextMode",("auto","recent","off")),
                        ("sendKey",("enter","ctrl")),("readMode",("stream","voice","full")),
                        ("endMode",("auto","800","1500","2500","4000","custom")),
                        ("barge",("smart","interrupt","queue","revise","wait")),
                        ("reasoning",("off","auto","low","medium","high"))):
        if values[key] not in choices:
            raise ValueError("設定の選択肢を確認してください。")
    for key,lo,hi in (("fontSize",14,22),("ttsRate",.75,1.4),("pauseMs",-150,1500),
                      ("temperature",0,2),("maxTokens",0,131072),("turns",1,80),("volume",0,150),
                      ("sensitivity",0.5,2),("silenceMs",300,30000),("topP",0,1),("topK",0,10000),
                      ("minP",0,1),("repeatPenalty",0,2),("seed",-1,2147483647)):
        types=(float,int) if key in ("ttsRate","temperature","sensitivity","topP","minP","repeatPenalty") else (int,)
        if type(values[key]) not in types or not lo<=values[key]<=hi:
            raise ValueError("数値の範囲を確認してください。")
    for key,count in (("persona",1200),("systemPrompt",12000),("assistantName",48),("userName",48),
                      ("userReading",96),("searchFolder",512),("notes",4000),("pronunciations",4000)):
        if not isinstance(values[key],str) or len(values[key])>count:
            raise ValueError("指示文、名前、メモの長さを確認してください。")
    if any(type(values[k]) is not bool for k in ("samplingAuto","wide","skipLinks","dialogueAssist","asrContext","noiseSuppression",
            "echoCancellation","autoGainControl","agenda","autoFacts","mediaFacts","remoteNotes","showSource")):
        raise ValueError("会話の設定を確認してください。")
    for line in values["pronunciations"].splitlines():
        key, word = reading_entry(line)
        if line.strip() and (not key.strip() or not word.strip() or len(key)>80 or len(word)>160):
            raise ValueError("読み方は1行ごとに「単語=よみ」で指定してください。")
    return values


def options(data):
    if not isinstance(data, dict) or set(data) - set(DEFAULTS) - {"tuning"}:
        raise ValueError("設定の項目を確認してください。")
    result = {**DEFAULTS, **data}
    if "tuning" in result:
        selected=tuning(result.pop("tuning"))
        if selected!=TUNING:
            result["tuning"]=selected
    if (result["voice"] not in VOICES or result["avatar"] not in ("round", "custom", "off")
            or any(type(result[k]) is not bool for k in ("meguru", "speech", "web"))):
        raise ValueError("話者とアバターの設定を確認してください。")
    if result["meguru"] and not optional_ready():
        raise ValueError("先に追加機能の Meguru を準備してください。")
    return result
