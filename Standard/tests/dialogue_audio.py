"""Reproducible, opt-in Irodori speech inputs. All scenes and people are fictional."""
import argparse
import json
from pathlib import Path
from adapters import irodori, japanese_reading, reading_engine
from core.config import ROOT, MODELS, TTS, VOICES, digest
from tests.observe import Monitor

# Do not use fresh or transfer as training data. Record which run first saw a scene.
SCENES = {
 "field": {
    "train": [
        "ちょっと聞いて。帰りの駅で、懐かしい曲が流れてたんだ。",
        "うん、曲の名前は思い出せないけどね。",
        "解決したいわけじゃないから、今日は聞いてくれるだけでいいよ。",
        "でも、やっぱり曲を探したいな。鼻歌だけで探す方法を一つだけ教えて。",
    ],
    "garden": [
        "近所のお店で、青い鉢を見つけたんだ。",
        "買ったのは鉢じゃなくて、花の種だよ。",
        "私が買ったのは何だったっけ？",
    ],
    "gift": [
        "友達に贈るものを考えてる。食べ物以外で、千円以内のものを二つ挙げて。",
        "二つ目のいいところだけ教えて。",
        "今の答えをもう一度そのまま言って。",
    ],
    "call": [
        "友達に電話したら、出なかったんだ。",
        "どうしたらいいかって聞かれたけど、今は相談じゃないよ。",
        "そうだね。明日かけ直すことを伝える短い文を一つ考えて。",
    ],
    "appointment":[
        "読書会は木曜日の午後三時に市民図書館で開きます。覚えておいてね。",
        "時間だけ訂正します。午後四時半になりました。",
        "読書会の曜日と時間と場所を教えて。",
    ],
 },
 "reserve": {
    "market":[
        "商店街のくじを引いたら、赤い玉が出たよ。",
        "まだ景品は受け取ってないんだ。",
        "何が当たったか、私もう言ったっけ？",
    ],
    "neighbor":[
        "朝、隣の人から引っ越すって聞いたよ。",
        "何かしたほうがいいかなって思ったけど、今はただ聞いてほしい。",
        "やっぱりお礼の言葉を一つ考えて。敬語で短くね。",
    ],
    "lake":[
        "弟が週末に湖で写真を撮る予定なんだ。",
        "訂正、弟じゃなくて兄の予定だよ。",
        "写真を撮るのは誰だっけ？"
    ],
 },
 "fresh": {
    "tank":[
        "仕事場のロビーに、大きな水槽が置かれたよ。",
        "水は入ってるけど、まだ魚は一匹もいないんだ。",
        "その水槽には、今、何匹いるって言ったっけ？",
    ],
    "glass":[
        "ガラス細工の体験に行ってね、形がなかなか決まらなくてさ。",
        "今日はコツの話はいいから、ちょっと聞いててほしい。",
        "でも最後は、自分で作った小さな花瓶を持って帰れたよ。",
    ],
    "window":[
        "家を出た後で、窓を閉めたか気になるんだ。",
        "今は、アドバイスはいらないよ。",
        "やっぱり、道具を使わず、閉めたその場でできる工夫を一つ考えて。",
    ],
    "stage":[
        "劇の衣装を縫うのは、田中さん。照明は森さんだよ。",
        "訂正、衣装は田中さんじゃなくて、中村さんになったよ。",
        "衣装と照明、順番に担当者を教えて。",
    ]
 },
 "everyday": {
    "shop":[
        "駅前の雑貨屋で、赤い傘を見かけたんだ。",
        "買ったのは傘じゃなくて、白い帽子だよ。",
        "何を買ったって言ったっけ？",
    ],
    "exhibit":[
        "今日、妹と小さな展示会に行ってきたよ。",
        "今は話を聞いてほしいだけなんだ。",
        "もう少しだけ、聞いててくれる？",
        "帰りに妹が描いた絵を見せてくれたよ。",
    ],
    "music":[
        "ピアノの練習で、左手がうまく動かなくてね。",
        "今は練習のコツはいらないよ。",
        "でも最後は一曲通して弾けたんだ。",
    ],
    "key":[
        "外に出てから、玄関の鍵をかけたか気になるんだ。",
        "今度は道具を使わず、その場でできる工夫を一つ教えて。",
    ],
    "book":[
        "明日は借りた本を返すんだ。",
        "朝、家を出る前に忘れないようにしたい。紙だけでできる案を一つ教えて。",
    ]
 },
 "transfer": {
    "parcel":[
        "昼休みに申込書をポストに入れたか、思い出せないんだ。",
        "次は、何も使わずに、出した瞬間にできる工夫を一つだけ教えて。",
        "あ、かばんに封筒が残ってた。まだ出してなかったよ。",
    ],
    "choir":[
        "合唱の練習で、高いところがなかなか歌えなくてね。",
        "今は練習の仕方はいいから、少し聞いててほしいな。",
        "でも、最後の一回はみんなと声がそろったんだ。",
    ],
    "photo":[
        "朝の広場に、一枚の写真が落ちていました。",
        "これだけで、写真を撮った人が誰か、わかる？",
        "じゃあ、架空のカメラマンを登場させて、物語の続きを一文で書いて。",
    ],
    "form":[
        "昨日、参加の返事を送ったかどうか、自信がないな。",
        "今、送信済みのところを見たら、返事を送ったのは一昨日だったよ。",
        "私が返事を送ったのはいつって言ったっけ？",
    ]
 }
}

def prepare(folder, other, group):
    if digest(other)==digest(VOICES["yui"]):
        raise ValueError("Choose a second voice distinct from the supplied speaker")
    target = folder / ("inputs-" + group)
    target.mkdir(parents=True,exist_ok=True)
    result = dict(tts=digest(TTS),seed=42,group=group,speakers={})
    speaker=irodori.Speaker()
    try:
        for person,voice in (("kei",other),("yui",VOICES["yui"])):
            dest=target / person
            dest.mkdir(exist_ok=True)
            speaker.prepare(TTS,MODELS["tts"]["decoder"],voice)
            entries=[]
            result["speakers"][person]=dict(hash=digest(voice),items=entries)
            for scene,lines in SCENES[group].items():
                for i,text in enumerate(lines,1):
                    path=dest/(scene+"-"+str(i)+".wav")
                    spoken=japanese_reading.prepare(text,{"mode":"auto","context":True},wait=True)["spoken"]
                    if not path.exists():
                        path.write_bytes(speaker.render(spoken))
                    entries.append(dict(scene=scene,n=i,file=path.relative_to(target).as_posix(),
                        text=text,spoken=spoken,sha256=digest(path)))
                print(person,scene,len(entries),flush=True)
    finally:
        speaker.close()
        reading_engine.engine.close()
    with (target/"manifest.json").open("x",encoding="utf8") as out:
        json.dump(result,out,indent=2,ensure_ascii=False)

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("name")
    p.add_argument("group",choices=SCENES)
    p.add_argument("second_voice",type=Path)
    cfg=p.parse_args()
    if not cfg.name or Path(cfg.name).name!=cfg.name or cfg.name in (".",".."):
        p.error("Provide a new folder name inside tests/results")
    base=ROOT/"tests/results"/cfg.name
    base.mkdir(parents=True,exist_ok=True)
    if (base/("inputs-"+cfg.group)/"manifest.json").exists():
        p.error("Input set already prepared. Reuse the manifest.")
    suffix="-resume" if (base/("tts-"+cfg.group+"-gpu.json")).exists() else ""
    with Monitor(cfg.name+"/tts-"+cfg.group+suffix):
        prepare(ROOT/"tests/results"/cfg.name,cfg.second_voice,cfg.group)
