"""Explicit opt-in downloads for this template. Never invoked by the chat process."""
from pathlib import Path
import os
import subprocess
import sys
import tempfile
from urllib.request import Request, urlopen
from core.config import HOME as ROOT, ASR, TTS, metadata, digest, optional_ready


def verify(path, asset):
    if path.stat().st_size != asset["size"] or digest(path) != asset["sha"]:
        raise ValueError(path.name + " が指定された版と一致しません。ファイルを確認してください。")


def obtain(path, asset):
    if not path.resolve().is_relative_to(ROOT) or path.name != asset["file"]:
        raise ValueError("保存先を確認してください。")
    if path.exists():
        verify(path, asset)
        print(path.name, "確認済み")
        return
    if not asset["url"].startswith("https://huggingface.co/"):
        raise ValueError("取得元を確認してください。")
    path.parent.mkdir(exist_ok=True, parents=True)
    print("取得中", path.name, flush=True)
    with tempfile.TemporaryDirectory(dir=path.parent) as folder:
        temp = Path(folder) / path.name
        request = Request(asset["url"], headers={"User-Agent": "StrataChat-Standard"})
        with urlopen(request, timeout=90) as response, temp.open("xb") as f:
            if not response.url.startswith("https://"):
                raise ValueError("HTTPS 接続を確認してください。")
            while chunk := response.read(1024 * 1024):
                f.write(chunk)
                if f.tell() > asset["size"]:
                    raise ValueError("取得したサイズを確認してください。")
                print("\r%5.1f%%" % (100*f.tell()/asset["size"]), end="", flush=True)
        print()
        verify(temp, asset)
        temp.rename(path)


def install_optional(assets):
    root = ROOT / "optional/meguru"
    for entry in assets:
        obtain(root / entry["file"], entry)
    if not optional_ready():
        packages = root / "packages"
        if packages.exists():
            raise ValueError("既存の packages を上書きできません。中身を確認してください。")
        with tempfile.TemporaryDirectory(dir=root) as folder:
            dest = Path(folder) / "packages"
            subprocess.run([sys.executable, "-I", "-B", "-m", "pip", "--isolated", "install",
                            "--disable-pip-version-check", "--no-cache-dir", "--no-compile",
                            "--only-binary=:all:", "--no-warn-script-location", "--target", str(dest),
                            "-r", str(root / "requirements.txt")], check=True,
                           env={**os.environ, "PIP_CONFIG_FILE": os.devnull})
            dest.rename(packages)
    from optional.meguru import worker
    try:
        if not worker.dispatch(dict(op="open", owner="setup")).get("ready"):
            raise ValueError("Meguru を開始できません。追加パッケージを確認してください。")
    finally:
        worker.close()
    print("準備できました。起動後に「設定」でオンにできます。")


def main(option):
    assets = metadata("downloads.json")
    if option == "voice":
        for key, file in (("asr", ASR), ("tts", TTS)):
            obtain(file, assets[key])
        print("音声モデルを確認しました。Start.cmd から起動できます。")
    elif option == "meguru":
        print("Meguru のモデル一式（約42.5 MB）と追加パッケージをこのフォルダーに取得します。")
        if input("続けるには Y を入力してください > ").strip().lower() == "y":
            install_optional(assets["meguru"])
    else:
        raise ValueError("voice または meguru を指定してください。")


if __name__ == "__main__":
    try:
        main(sys.argv[1] if len(sys.argv) == 2 else "")
    except (OSError, ValueError, subprocess.CalledProcessError) as e:
        raise SystemExit("準備できませんでした。 " + str(e))
