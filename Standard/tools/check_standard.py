"""Offline preflight for a fresh or customized Standard. Never opens a user profile."""
import re
import sys
from pathlib import Path
from tempfile import TemporaryDirectory


def check():
    from core import config as cfg
    from core.dialogue import Job, reply
    from core.history import History
    from core.speech import Speech
    from adapters import reading_engine
    from tools.setup import verify
    from app import STATIC

    print("Strata Chat Standard　動作確認", flush=True)
    config=cfg.metadata("manifest.json")
    for entry in config["modules"].values():
        for path in entry if isinstance(entry,list) else [entry]:
            file=cfg.resource(path).resolve()
            if not file.is_relative_to(cfg.HOME) or not file.is_file():
                raise ValueError(path+" を確認してください。")
    for value in STATIC.values():
        path=value[0] if isinstance(value,tuple) else value
        if not (cfg.ROOT/path).is_file():
            raise ValueError(str(path)+" がありません。")
    opts=cfg.options({})
    print("確認済み　画面と設定　推奨モデル "+cfg.RECOMMENDED["label"]+"　初期音声 "+opts["voice"]+
          "　アバター "+opts["avatar"],flush=True)
    with TemporaryDirectory(prefix="standard-check-") as tmp:
        db=History(Path(tmp))
        for q in ("面談は午前10時です。","時刻だけ午後、3時半に訂正します。","面談は何時ですか？"):
            result="".join(text for _,text in reply(None,None,q,db.rows("check"),[],False,Job("check")))
            db.add("check",q,result)
        if result!="午後3時30分です。" or db.rows("other"):
            raise ValueError("予定の訂正または会話の分離を確認してください。")
    print("確認済み　一時履歴で時刻を訂正　"+result,flush=True)
    if not reading_engine.installed():
        raise ValueError("読み補正辞書が見つかりません。ZIPをすべて展開してください。")
    assets=cfg.metadata('downloads.json')
    missing=[]
    for key,file in (("asr",cfg.ASR),("tts",cfg.TTS)):
        if file.is_file():
            verify(file,assets[key])
            print("確認済み　"+file.name,flush=True)
        else:
            missing.append(file.name)
    if missing:
        print("音声は未準備　"+"、".join(missing)+"\n配布ZIPでは tools/Prepare-Voice.cmd、ソース版では Prepare-Voice.cmd を実行後に再確認してください。")
        return 2
    voice=Speech()
    try:
        speech=voice.synthesize("明日の会議は午前十時です。",opts["voice"],Job("speech"))
        heard=voice.recognize(speech)
        print("合成音声の認識結果　"+heard,flush=True)
        if not re.search(r"会議.{0,8}(10|十)時",heard):
            raise ValueError("音声から「会議」と「10時」を確認できませんでした。話者や音声モデルを確認してください。")
    finally:
        voice.release(True)
    print("音声の準備ができました。Strata Chat.exe を開いて「声を試す」を押してください。")
    print("マイク、スピーカー、会話サーバーとの接続はこの確認に含みません。")
    return 0


if __name__=="__main__":
    try:
        sys.exit(check())
    except Exception as exc:
        print("確認を完了できませんでした。"+str(exc),file=sys.stderr)
        sys.exit(1)
