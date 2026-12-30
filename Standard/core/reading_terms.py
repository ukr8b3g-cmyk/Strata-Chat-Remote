"""Built-in Japanese product names. Kept separate from the private pronunciation dictionaries."""
import json
import re

TECH = {
    "Civitai": "シビタイ",
    "Hugging Face": "ハギングフェイス",
    "HuggingFace": "ハギングフェイス",
    "safetensors": "セーフテンサーズ",
    "CUDA": "クーダ",
    "PyTorch": "パイトーチ",
    "ONNX": "オニキス",
    "Mecari": "メカリ",
    "pymecari": "パイメカリ",
    "ComfyUI": "コンフィユーアイ",
    "Codex": "コーデックス",
    "Strata": "ストラタ",
    "ChatGPT": "チャットジーピーティー",
    "Anima Lite": "アニマライト",
    "Stable Diffusion": "ステーブルディフュージョン",
    "Forge": "フォージ",
    "WebUI": "ウェブユーアイ",
    "DeepSeek": "ディープシーク",
    "llama.cpp": "ラマシーピーピー",
    "TensorRT": "テンソルアールティー",
    "LLM": "エルエルエム",
    "ASR": "エーエスアール",
    "VAE": "ブイエーイー",
    "NVIDIA": "エヌビディア",
    "Ryzen": "ライゼン",
    "NumPy": "ナンパイ",
    "WSL": "ダブリューエスエル",
    "PowerShell": "パワーシェル",
    "Docker": "ドッカー",
    "TypeScript": "タイプスクリプト",
    "JavaScript": "ジャバスクリプト",
    "JSON": "ジェイソン",
    "YAML": "ヤムル",
    "Git": "ギット",
    "Linux": "リナックス",
    "Ubuntu": "ウブントゥ",
    "Windows": "ウィンドウズ",
    "macOS": "マックオーエス",
    "SSD": "エスエスディー",
    "HDMI": "エイチディーエムアイ"
}

COMMON = {
    "ChatGPT": "チャットジーピーティー",
    "GitHub": "ギットハブ",
    "RTX": "アールティーエックス",
    "Irodori-TTS": "イロドリティーティーエス",
    "Irodori": "イロドリ",
    "GPU": "ジーピーユー",
    "CPU": "シーピーユー",
    "RAM": "ラム",
    "VRAM": "ブイラム",
    "USB": "ユーエスビー",
    "Windows": "ウィンドウズ",
    "YouTube": "ユーチューブ",
    "Wi-Fi": "ワイファイ",
    "Python": "パイソン",
    "OpenAI": "オープンエーアイ",
    "LM Studio": "エルエムスタジオ",
    "Strata Chat": "ストラタチャット",
    "Qwen": "クウェン",
    "Gemma": "ジェンマ",
    "SQLite": "エスキューライト",
    "LoRA": "ローラ",
    "WebP": "ウェッピー",
    "Haas": "ハース",
    "GGUF": "ジージーユーエフ",
    "API": "エーピーアイ",
    "TTS": "ティーティーエス"
}

# The detailed client receives only these two built-in tables. Never include
# user dictionaries, names or any other preferences in the script.
def script(source):
    public = json.dumps(dict(common=COMMON, tech=TECH), ensure_ascii=False, separators=(",", ":"))
    return source.replace(b"/*PUBLIC_TERMS*/{common:{},tech:{}}", public.encode("utf8"), 1)


_FOLD = str.maketrans({c:chr(c-0xfee0) for c in range(0xff01,0xff5f)} | {0x3000:" "})


def _matcher(table):
    spellings = sorted(table, key=len, reverse=True)
    tokens = "|".join(re.escape(word).replace(r"\ ",r"[ \t]+") for word in spellings)
    pattern = re.compile(r"(?<![a-z0-9_./\\-])(?:"+tokens+r")(?![a-z0-9_/-]|\.[a-z0-9])",re.I|re.ASCII)
    return pattern,{k.lower():v for k,v in table.items()}


_BASE = _matcher(COMMON)
_ALL = _matcher(COMMON | TECH)


def matches(text, tech=True):
    """Non-overlapping spans in original coordinates for japanese_reading.prepare."""
    if not re.search("[A-Za-zＡ-Ｚａ-ｚ]",text):
        return []
    pattern,readings = _ALL if tech else _BASE
    s = text.translate(_FOLD)
    # Keep phrases in the middle of an English sentence in the original voice.
    english = bool(re.fullmatch(r"[a-zA-Z ,.'!?]+",s) and " " in s.strip())
    out = []
    for hit in pattern.finditer(s):
        if english and s.strip().rstrip(".!?") != hit[0]:
            continue
        a,b = hit.span()
        key = " ".join(hit[0].lower().split())
        out.append([a,b,text[a:b],readings[key],"専門用語"])
    return out
