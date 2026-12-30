"""Local component presets. Settings are data, never plug-in names or executable paths."""
import json
from pathlib import Path
from core.layout import ROOT as APP_DIR

ROOT = Path(__file__).resolve().parent
PRESETS = ("lite", "standard", "advanced")
# Only these form values may be suggested. No endpoint, private prompt, file
# path, memory, network permission or automatic download is part of a preset.
CHOICES = {
    "avatarStyle": ("small", "multiUpper", "multiFull", "liveUpper", "full", "classicFull"),
    "talkPace": ("auto", "1500", "manual"),
    "talkMode": ("interrupt", "duplex", "queue", "revise", "wait"),
    "turnPrediction": ("off", "observe", "assist"),
    "backchannel": ("off", "natural", "before"),
}
FLAGS = ("meguru", "holdVoice", "ttsPurgeEnabled", "profileParallel")
ASR_FILES = {"haas15_q4": "haas15/Haas-616M-ja-v1.5-Q4_K.gguf",
             "haas15_q8": "haas15/Haas-616M-ja-v1.5-Q8_0.gguf"}
TTS_FILES = {"cpu_balance": "winlab/Irodori-TTS-1.3B-PDD-4step-v5-Q8_0.gguf",
             "cpu_fast": "winlab/Irodori-TTS-1.3B-PDD-4step-v5-Q8_0.gguf"}


def _require(condition):
    if not condition:
        raise ValueError("構成の項目を確認してください。")


def _read(path, expected):
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    _require(isinstance(data, dict) and data.get("format") == expected)
    return data


def _name(value):
    _require(isinstance(value, str) and value.strip() and value.isprintable())
    return value


def _models(root):
    data = _read(root / "models.json", "strata-companion-models/1")
    models = data["models"]
    _require(isinstance(models, dict))
    return models


def _role(models, key, role):
    row = models[key]
    _require(isinstance(row, dict) and row.get("role") == role)
    _name(row["label"])
    if role == "llm":
        aliases = row.get("aliases")
        _require(isinstance(aliases, list) and aliases and all(_name(x) for x in aliases))
    return row


def _preset(root, key):
    _require(key in PRESETS)
    item = _read(root / "presets" / (key + ".json"), "strata-companion-preset/1")
    _require(item["id"] == key)
    return item


def choose_model(models, preferred, live, local, root=ROOT):
    """Explicit choice wins. Never displace a live model or initiate a load here."""
    if preferred in models:
        return preferred
    if not models:
        return ""
    if local:
        try:
            key = _preset(root, "advanced")["roles"]["llm"]
            aliases = _role(_models(root), key, "llm")["aliases"]
            for name in aliases:
                if name in models and (not live or name in live):
                    return name
        except (ValueError, OSError, KeyError, TypeError):
            # The optional template is not required for the existing chat UI.
            pass
    return next((m for m in (*live, "qwen3.5-2b", "qwen3.5-4b") if m in models), models[0])


def _profile(root, key):
    item = _preset(root, key)
    models = _models(root)
    roles = item["roles"]
    _require(isinstance(roles, dict) and set(roles) == {"llm", "asr", "tts"})
    entries = {k: _role(models, v, k) for k, v in roles.items()}
    settings = item["settings"]
    _require(isinstance(settings, dict) and set(settings) == set(CHOICES).union(FLAGS, {"ttsPurgeSeconds"}))
    _require(all(settings[k] in choices for k, choices in CHOICES.items()))
    _require(all(type(settings[k]) is bool for k in FLAGS))
    delay = settings["ttsPurgeSeconds"]
    _require(type(delay) is int and 0 <= delay <= 3600)
    asr, tts = entries["asr"]["engine"], entries["tts"]["engine"]
    _require(asr in ASR_FILES and tts in TTS_FILES)
    missing = []
    # Only check installed filenames in fixed app directories. No model index,
    # camera, directory picker, network call or model process is started here.
    def need(title, *files):
        def resolve(path):
            from core.components import component
            if path.startswith("haas15/") and "Q8" in path:return component("haasQ8",root.parents[1]/"models/asr")/Path(path).name
            if path.startswith("native/meguru/"):return component("meguru",root/"native/meguru")/Path(path).name
            if path.startswith("native/maai-vap/"):return component("maai",root/"native/maai-vap")/Path(path).name
            if path=="haas15/speech.dll":return APP_DIR/"native/speech.dll"
            if path.startswith("haas15/"):return root.parents[1]/"models/asr"/Path(path).name
            if path.startswith("winlab/"):return root.parents[1]/"models/tts"/Path(path).name
            return root/path
        if not all(resolve(path).is_file() for path in files):
            missing.append(title)
    need(entries["asr"]["label"], ASR_FILES[asr], "haas15/speech.dll")
    need(entries["tts"]["label"], TTS_FILES[tts])
    if not any((APP_DIR / "native" / name).is_file() for name in ("irodori-speech.exe", "irodori-linked.exe", "irodori-cpu.exe")):
        missing.append("読み上げエンジン")
    style = settings["avatarStyle"]
    if style in ("multiFull", "multiUpper"):
        need("多視点の画像", "avatar_multiview.webp", "avatar_multiview.js")
    if style not in ("small", "classicFull"):
        need("ライブ表示の画像", "avatar_live.png", "avatar_live.js")
    if style == "small":
        need("丸型の画像", "avatar.png")
    if settings["meguru"]:
        need("Meguru", "native/meguru/model.int8.onnx")
    if settings["turnPrediction"] != "off":
        need("MaAI", "native/maai-vap/manifest.json", "native/maai-vap/speech.exe",
             "native/maai-vap/MaAI-VAP-59M-medium-mc-jp-kyoto-v3-F32.gguf")
    return dict(id=key, title=_name(item["title"]), summary=_name(item["summary"]),
                labels={k: v["label"] for k, v in entries.items()}, aliases=entries["llm"]["aliases"],
                values=dict(settings, voiceEngine=asr, ttsEngine=tts), missing=missing)


def describe(key, root=ROOT):
    """Only the selected preset is parsed, and a broken one cannot block another."""
    try:
        return _profile(root, key)
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise ValueError("この構成を読めません。presets と models.json の項目を確認してください。現在の設定は変わりません。") from exc
