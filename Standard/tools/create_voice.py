"""Create/register a voice in this Standard folder only. Requires an authorized WAV."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import tempfile
from adapters.irodori import BIN
from core.config import ROOT, TTS, digest


def make_voice(wav, target):
    if not wav.is_file() or wav.suffix.lower() != ".wav":
        raise ValueError("参照用の WAV ファイルを指定してください。")
    if not TTS.is_file():
        raise ValueError("Prepare-Voice.cmd で音声モデルを準備してください。")
    subprocess.run([BIN, "voice", wav, target, "--model", TTS], check=True,
                   creationflags=subprocess.CREATE_NO_WINDOW)
    with target.open("rb") as f:
        if f.read(4) != b"GGUF":
            raise ValueError("話者の作成に失敗しました。WAV の形式を確認してください。")


def register(root, wav, key, label):
    if not re.fullmatch("[a-z][a-z0-9_-]*", key) or not label.strip() or not label.isprintable():
        raise ValueError("英小文字で始まる ID と、声の表示名を指定してください。")
    manifest = root / "models.json"
    original = manifest.read_bytes()
    config = json.loads(original)
    folder = root / "assets/voices"
    dest = folder / (key + ".voice.gguf")
    if dest.exists() or any(v["id"] == key for v in config["voices"]):
        raise ValueError("この ID は既にあります。別の ID を指定してください。")
    with tempfile.TemporaryDirectory(dir=folder) as scratch:
        voice = Path(scratch) / dest.name
        make_voice(wav.resolve(), voice)
        item = {"id": key, "name": label.strip(), "file": dest.relative_to(root).as_posix(),
                "sha256": digest(voice)}
        config["voices"].append(item)
        new = Path(scratch) / "models.json"
        new.write_text(json.dumps(config, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
        if manifest.read_bytes() != original:
            raise ValueError("話者の一覧が変更されました。もう一度試してください。")
        voice.rename(dest)
        try:
            new.replace(manifest)
        except BaseException:
            dest.rename(voice)
            raise
    return item


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="使用許可のある WAV から話者を作成します。")
    for arg in ("wav", "id", "name"):
        p.add_argument(arg, nargs="?")
    args = p.parse_args()
    print("ご自身の声、または合成に使用できる許可を得た音声を使ってください。")
    try:
        result = register(ROOT, Path((args.wav or input("WAV のパス > ")).strip('" ')),
                          args.id or input("話者 ID（例 hana）> "), args.name or input("表示名 > "))
        print(result["file"], "を追加しました。起動し直して「設定」から声を選んでください。")
    except (OSError, subprocess.CalledProcessError, ValueError) as e:
        raise SystemExit("登録できませんでした。 " + str(e))
