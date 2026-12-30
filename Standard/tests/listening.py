"""Build a local, paired listening sheet beside two saved Standard trial folders."""
import argparse
import json
from pathlib import Path
import random
from core.config import ROOT, digest


def rows(folder):
    data=[json.loads(s) for s in (folder/"replies.jsonl").read_text("utf8").splitlines()]
    by_key={(r["person"],r["scene"],r["n"]):r for r in data}
    if len(data)!=len(by_key) or not data:
        raise ValueError("Empty trial or duplicate turn")
    return by_key


def make(name,left,right,title,*,seed=None):
    for x in (name,left,right,title):
        if not x or Path(x).name!=x or x in (".","..") or any(v in x for v in '#%?:"<>'):
            raise ValueError("Choose plain names inside the test suite")
    if left==right:
        raise ValueError("Choose two different runs")
    base=ROOT/"tests"/"results"/name
    labels=[left,right]
    pair=[rows(base/tag) for tag in labels]
    if pair[0].keys()!=pair[1].keys():
        raise ValueError("Different scenes")
    groups=[json.loads((base/tag/"conditions.json").read_text("utf8"))["input"] for tag in labels]
    if groups[0]!=groups[1] or groups[0] not in ("field","reserve","fresh","transfer","everyday"):
        raise ValueError("Different inputs")
    def media(folder,word,checksum):
        path=(base/folder/word).resolve(strict=True)
        if path.suffix.lower()!=".wav" or not path.is_relative_to((base/folder).resolve()) or digest(path)!=checksum:
            raise ValueError("Different recording")
        return path.relative_to(base.resolve()).as_posix()
    items=[]
    rng=random.Random(seed) if seed is not None else random.SystemRandom()
    for key,row in pair[0].items():
        order=[0,1]
        rng.shuffle(order)
        if row["sha256"]!=pair[1][key]["sha256"]:
            raise ValueError("Different input waveforms")
        output=[]
        for pos in order:
            r=pair[pos][key]
            clip=None if r.get("incomplete") else media(labels[pos],r["file"],r["outputHash"])
            output.append(dict(name=labels[pos],audio=clip,heard=r["asr"],answer=r["answer"],source=r["route"],
                               error=r.get("error","")))
        items.append(dict(person=row["person"],scene=row["scene"],turn=row["n"],text=row["text"],
                          audio=media("inputs-"+groups[0],row["file"],row["sha256"]),sides=output))
    content=json.dumps(items,ensure_ascii=False).replace("<","\\u003c").replace("&","\\u0026")
    target=base/(title+".html")
    with target.open("x",encoding="utf8") as out:
        out.write(PAGE.replace("@@ITEMS@@",content))
    return target


PAGE="""<!doctype html><html lang="ja"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; media-src 'self' file:; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>返事を聞き比べる · Strata Chat</title>
<style>
*{box-sizing:border-box}body{font:16px/1.7 "Yu Gothic UI",Meiryo,sans-serif;color:#272a3c;background:#f6f5f2;
margin:auto;width:min(880px,94vw);padding:30px 0}h1{font-size:1.55rem;margin:0 0 5px}p{margin:3px 0 12px}
small,output{color:#525263}nav,.actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 0}
nav{display:grid;grid-template-columns:auto minmax(0,1fr) auto}nav select{min-width:0;width:100%}
@media(max-width:480px){nav{gap:5px}nav button,nav select{padding:7px 9px}#votes{gap:6px}#votes button{padding:7px 9px}}
section{background:#fff;padding:16px;border:1px solid #d8d6d8;border-radius:16px}main{display:grid;
grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:14px;margin:14px 0}
button,select{font:inherit;color:inherit;background:white;padding:8px 13px;border:1px solid #afaeb7;border-radius:10px;
min-height:44px;max-width:100%;cursor:pointer}select{flex:1}button[aria-pressed=true],#all{color:white;background:#643e3f}
audio{display:block;width:100%;height:42px;margin:9px 0}button:disabled{opacity:.5;cursor:default}
h2{font-size:1.08rem;margin:0}pre{white-space:pre-wrap;font:inherit;overflow-wrap:anywhere;margin:0}
details{padding:8px 0}summary{cursor:pointer}button:focus-visible,select:focus-visible{outline:3px solid #5077a5}
</style><body>
<small>STRATA CHAT　／　音声比較</small>
<h1>どちらの返事が会話に合いますか</h1>
<p>入力は共通です。返事の順番は発話ごとに入れ替えています。まず声で聴いてから、文字と条件を確認できます。</p>
<nav><button id="prev">前へ</button><select id="select" aria-label="発話を選ぶ"></select><button id="next">次へ</button></nav>
<section><h2>相手の声</h2><p id="question"></p><audio id="input" controls preload="none"></audio>
<button id="all">入力 → A → B を聴く</button> <button id="stop">停止</button></section>
<main><section><h2>返事 A</h2><audio controls id="a" preload="none"></audio><pre id="ca"></pre></section>
<section><h2>返事 B</h2><audio controls id="b" preload="none"></audio><pre id="cb"></pre></section></main>
<div class="actions" id="votes"></div>
<details id="show"><summary>認識文・返答・比較条件を表示</summary><pre id="answers"></pre></details>
<div class="actions"><output id="progress" aria-live="polite"></output><button id="save">判定をJSONで保存</button></div>
<small>声は合成した試験素材です。採点はこの画面にだけ保持されます。ページを閉じる前に必要な結果を保存してください。</small>
<script>
const rows=@@ITEMS@@,id=s=>document.getElementById(s),select=id("select"),tracks=["input","a","b"].map(id),
ratings=Array(rows.length).fill(""),opts=["A","B","同程度","両方に問題あり","保留"];
let idx=0,serial=0;
function stop(){serial++;for(const player of tracks){player.onended=null;player.pause();player.currentTime=0}}
function play(k,s){if(s!==serial||k===3)return;const player=tracks[k];
 if(!player.hasAttribute("src"))return play(k+1,s);
 player.onended=()=>play(k+1,s);player.play().catch(()=>{if(s===serial)id("progress").textContent="再生ボタンからお聴きください。"})}
function counts(){[...id("votes").children].forEach(b=>b.setAttribute("aria-pressed",String(b.textContent===ratings[idx])));
 id("progress").textContent="記録済み "+ratings.filter(Boolean).length+" / "+rows.length+"件"}
function set(n){stop();idx=n;select.selectedIndex=idx;const v=rows[idx];id("show").open=false;
 id("question").textContent=v.text;tracks[0].src=v.audio;id("prev").disabled=idx===0;id("next").disabled=idx===rows.length-1;
 id("answers").textContent=v.sides.map((r,j)=>(j?"B":"A")+"　"+r.name+"　"+r.source+"\\n認識　"+r.heard+"\\n返事　"+(r.answer||r.error)).join("\\n\\n");
 v.sides.forEach((s,j)=>{const p=tracks[j+1];if(s.audio)p.src=s.audio;else p.removeAttribute("src");p.load();
 id(j?"cb":"ca").textContent=s.error||""});counts()}
tracks.forEach(p=>p.onplay=()=>tracks.forEach(q=>{if(p!==q){q.onended=null;q.pause()}}));
rows.forEach((v,i)=>select.add(new Option((i+1)+" / "+rows.length+"　"+v.person+"　"+v.text.slice(0,22),i)));
opts.forEach(v=>{const b=document.createElement("button");b.textContent=v;b.onclick=()=>{ratings[idx]=v;counts()};id("votes").append(b)});
id("prev").onclick=()=>set(idx-1);id("next").onclick=()=>set(idx+1);select.onchange=()=>set(select.selectedIndex);
id("all").onclick=()=>{stop();play(0,serial)};id("stop").onclick=stop;
id("save").onclick=()=>{const obj=rows.map((r,i)=>({person:r.person,scene:r.scene,turn:r.turn,A:r.sides[0].name,B:r.sides[1].name,vote:ratings[i]}));
 const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:"application/json"}));
 a.download="strata-listening.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)};set(0)
</script></body></html>"""

if __name__=="__main__":
    p=argparse.ArgumentParser(description="Build a local A/B player from two matched speech trials.")
    for name in ("suite","left","right","title"):
        p.add_argument(name)
    args=p.parse_args()
    print(make(args.suite,args.left,args.right,args.title))
