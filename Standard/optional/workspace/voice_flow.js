'use strict';
// Ephemeral playback, conversational pacing and explicit background work.
// Neither playback markers nor user style become part of saved preferences.
const StrataFlow=(()=>{
 const bounded=(v,a,b)=>Math.max(a,Math.min(v,b));
 const plain=t=>String(t||'').normalize('NFKC').replace(/[\s。！、,.!?？]/gu,'');
 function voicedPoint(samples,position){
  if(!samples||!samples.length||position<=0||position>=1)return position;
  // Called only on an actual interruption. Skip leading/trailing silence and
  // long pauses instead of considering all audio frames equally informative.
  let weight=0,spoken=0;
  for(let i=0;i<samples.length;i+=960){
   let sum=0;
   const end=Math.min(samples.length,i+960);
   for(let j=i;j<end;j+=8)sum+=Math.abs(samples[j]);
   const active=Math.min(1,sum*8/(end-i)/160);
   weight+=active;
   if(i<samples.length*position)spoken+=active;
  }
  return weight?bounded(spoken/weight,0,1):position;
 }
 function begin(out,item,player,answer){
  if(!out||!answer||!item.words)return;
  const point=out.point??={answer,end:0,done:'',part:null};
  if(point.part?.item===item)return; // play() after pause
  const text=item.words.trim(),base=answer.content;
  const index=base.indexOf(text,point.end);
  let pos=index>=0?index:point.end,len=index>=0?text.length:0;
  if(index<0){
   // Kanji can have been read as kana. Only map to a unique boundary in
   // the original sentence. Keep a separate spoken tail for disambiguation.
   const prefix=text.match(/^[^\s。、?!]{3,}/)?.[0]?.slice(0,5);
   const n=prefix?base.indexOf(prefix,point.end):-1;
   if(n>=0)pos=n;
   const suffix=text.match(/[^。、?!]{3,}[。、?!]?$/)?.[0].slice(-6);
   const k=suffix?base.indexOf(suffix,pos):-1;
   const cut=base.slice(pos).search(/[。！？!?]/);
   if(k>=0&&k-pos<=text.length*2)len=k+suffix.length-pos;
   else if(cut>=0&&/[。！？!?]$/.test(text))len=cut+1;
  }
  point.part={item,player,text,pos,len};
 }
 function finish(out){
  const point=out?.point,p=point?.part;
  if(!p)return;
  point.end=p.pos+p.len;
  point.done=(point.done+p.text).slice(-220);
  point.part=null;
 }
 function bookmark(out){
  const point=out?.point;
  if(!point||!out.question||out.song||out.proactive||out.cancelled)return null;
  const {answer,part:p}=point;
  if(answer.error||answer.memoryIds?.length||answer.art||answer.images||answer.shared)return null;
  let at=point.end,heard=point.done,position=0,precise=true;
  if(p){
   const {player,text,pos,len}=p;
   const percent=player.ended?1:player.duration>0?bounded(player.currentTime/player.duration,0,1):0;
   position=voicedPoint(p.item.playedPCM,percent);
   const stop=Math.floor(text.length*position);
   heard+=text.slice(0,stop);
   if(!len)precise=false;
   const slice=answer.content.slice(pos,pos+Math.floor(len*position));
   // Replay the beginning of the interrupted clause. Never cut a name or number.
   const boundary=[...slice.matchAll(/[、,。!?！？\n]|(?:ですので|ますので|ですが|ますが|けれども|それから)/gu)].at(-1);
   at=pos+(position>=.995?len:boundary?boundary.index+boundary[0].length:0);
  }
  if(!heard.trim())return null;
  const left=answer.content.slice(at).trim();
  if(!left&&!answer.live)return null;
  return {question:out.question,heard:heard.slice(-160),left,complete:!answer.live&&!answer.note&&precise,
    at,ratio:Math.round(position*100),index:answer,model:answer.model};
 }
 const reprise=/^(?:(?:じゃあ|では|はい|うん|あの|その|さっきの|前の|先ほどの|今の|元の|中断した|途中で止めた|止めた|先程の|少し前の|さっきの話の|さっきの説明の|さっきの回答の|話の|説明の|今の話の|今の説明の|お話の|途中から|そこから|そこまでの)){0,6}(?:続き(?:を|も|から|からまた)?|つづき(?:を|も|から)?|続けて|つづけて|再開|続きをもう一度)(?:を|から)?(?:話して|教えて|説明して|聞かせて|聞きたい|読み上げて|読んで|続けて|再開して|して|お願い(?:します)?)?(?:ください|下さい|くれる|ね|もらえる|もらえますか)?$/;
 const wantsMore=q=>{const text=plain(q);return text.length<=104&&reprise.test(text)};
 function resume(q,b){
  if(!b||!wantsMore(q))return null;
  if(b.complete&&b.left&&/[\p{L}\p{N}]/u.test(b.left))return {line:b.left,source:b.index};
  return {hint:'直前に読み上げの途中で中断した。元の依頼と実際に再生した範囲は次の引用データ。止まった文の要点から自然につなぎ、既に話した説明や挨拶は繰り返さない。\n'+
    JSON.stringify({依頼:b.question.slice(-400),再生済みの末尾:b.heard,中断箇所:b.left.slice(0,140)})};
 }
 function adapt(habit,text,input){
  if(!text||/[「『“]|翻訳|訳して|復唱|例文|という言葉|そのまま読/.test(text))return;
  const q=plain(text);
  const request=/(?:話して|して|お願い|使って|答えて|でいい|がいい|ほしい|ください|頼む)(?:ね|よ|ください|します)?$/;
  if(/(?:うなず|頷)くだけ(?:で|にして|にしてほしい|でいい|にしてください)/.test(q))habit.cues='quiet';
  if(/相づち|相槌|あいづち/.test(q)){
   if(/(?:やめ|止め|とめ|減らさ)ないで|再開して|元に戻して/.test(q))habit.cues='';
   else if(/やめ|なし|不要|要らな|いらな|うなずくだけ|しないで|いりません|止めて|とめて|やめよう|やめようか/.test(q))habit.cues='quiet';
   else if(/控えめ|少なめ|減らして|多すぎ|多過ぎ/.test(q))habit.cues='rare';
   else if(/して|戻して|欲しい|ほしい|普通/.test(q))habit.cues='';
  }
  // Apply the last explicit register request; "丁寧にしないで" reverses
  // the modifier. Quoted examples and correction of the text itself stay out.
  if(!/文章|文面|書き直|添削|言い換え|メール|例文/.test(q)){
   const negative=/(敬語|丁寧|ですます|ため口|タメ口|カジュアル|フランク|砕けた|くだけた)(?:調|口調|言い方|表現|話し方)?(?:は|を|で|に|な|の)?(?:やめて|止めて|やめよう|なしで?|使わないで|しないで|話さないで|やめてほしい)(?:ください|ね|よ|ほしい|くれる)?$/;
   const denied=q.match(negative);
   if(denied)habit.explicit=/^(敬語|丁寧|ですます)$/.test(denied[1])?'casual':'formal';
   else if(request.test(q)||/(?:敬語|タメ口|ため口|ですます調)で$/.test(q)){
    const controls=[...q.matchAll(/敬語なし|敬語|丁寧|ですます|ため口|タメ口|カジュアル|フランク|砕けた|くだけた/g)];
    const last=controls.at(-1)?.[0];
    if(last&&!/丁寧すぎ|敬語を使わ/.test(q))habit.explicit=/^(?:敬語|丁寧|ですます)$/.test(last)?'formal':'casual';
    if(/元の口調|普通の口調|元の話し方|(?:口調|話し方|言葉遣い)を元に戻/.test(q))habit.explicit='';
   }
  }
  if(q.length<5||q.length>180)return;
  const style=/です|ます|でしょう|ください|頂け|いただけ|お願い|ございます/.test(q)?1:
   /だよ|だね|だな|だぜ|だろ|ちょうだい|かな|かも|じゃん|だっけ|なの|いいよ|してよ|ねえ/.test(q)?-1:0;
  habit.formality=(habit.formality||0)*.72+style*.28;
  habit.length=(habit.length||q.length)*.75+q.length*.25;
  if(input?.tempo)habit.tempo=input.tempo;
  habit.turns=(habit.turns||0)+1;
 }
 function distance(habit,question){
  if(!habit||/台詞|演じ|真似|文章|訳して|小説|文体|語尾|そのまま|一語|だけで|なりき|キャラ/.test(question))return '';
  if(/つら|辛い|悲し|疲れ|悩|緊急|苦し|不安|怖|心配/.test(question)){
   const mood=typeof StrataDuplex!=='undefined'?StrataDuplex.attitude(question):'';
   if(mood!=='warm'&&mood!=='joy')return '気持ちを決めつけず、静かに受け止め、急かさない。';
  }
  const style=habit.explicit||(habit.turns>=3?(habit.formality>.48?'formal':habit.formality<-.48?'casual':''):'');
  return style==='formal'?'自然な敬語で、相手のペースに合わせる。':style==='casual'?'親しみのある短い口調で、馴れ馴れしくしない。':'';
 }
 // Some small models start by repeating an injected delivery instruction.
 // Buffer only the matching prefix. Any unrelated reply streams immediately.
 function stylePrefix(text,rule){
  if(!rule)return 'answer';
  const part=text.trimStart().replace(/^[「『“"'* \t]*/,'');
  if(part.startsWith(rule))return 'echo';
  return rule.startsWith(part)?'pending':'answer';
 }
 function cleanStyle(text,rule){
  if(stylePrefix(text,rule)!=='echo')return text;
  const rest=text.slice(text.indexOf(rule)+rule.length).replace(/^[」』”"'\s*、,。:：]+/,'');
  // Never let a comment about following a directive become spoken dialogue.
  const clean=rest.replace(/^(?:(?:と|そう|に|を|この|その)[^。\n]{0,16})?(?:指示|ルール|指定|命令|プロンプト)[^。\n]*(?:[。\n]+|$)/,'').trim();
  return clean&&!clean.includes(rule)?clean:'うまく答えをまとめられませんでした。';
 }
 function cue(text,habit,feeling,elapsed,phase){
  const q=String(text||'');
  if(habit?.cues==='quiet'||/静かに|黙って|発言しないで|うなずくだけ|(?:相づち|相槌|あいづち).{0,5}(?:不要|なし|やめ|いらな|しないで)/.test(q))return 'silent';
  if(feeling==='care'||/死|怪我|大変|不安|お悔やみ|入院|失敗|苦し|事故|残念|緊急|痛い|心配/.test(q))return 'care';
  if(phase==='listening'&&(/(?:待って|考え中|考えさせ|少し時間|整理してる|思い出してる|途中)|[?？]/.test(q)||elapsed<2000))return 'silent';
  if(/(?:一語|数字|名前|答え|結論|回答|単語|一言|ひらがな)だけ|復唱|ストップ|読み上げ|(?:違う|訂正|じゃなくて)|[0-9]\s*[+\-×÷％%]/.test(q))return 'silent';
  if(elapsed<(habit?.cues==='rare'?15500:habit?.tempo>1.15?8800:0))return 'silent';
  return 'voice';
 }
 function phrasing(words,mood,base=1,tempo=1,following=false){
  const text=String(words||'').trim(),soft=/^(?:care|sad|serious|warm|shy|sleepy|troubled)$/.test(mood);
  const question=/[?？]$|(?:ですか|ますか|かな|だっけ)[。]?$/.test(text);
  const exclaim=/[!！]$/.test(text);
  const emphasis=/^(?:まず|次に|最後に|とくに|特に|大切なのは|ポイントは|要するに|結論|つまり|一つ目|二つ目|ただし)/.test(text);
  const rate=bounded(base+(emphasis?-.024:question?-.015:exclaim&&!soft?.018:following&&soft?-.012:0),.91,1.075);
  // Existing pauses in the waveform count towards these gaps. Do not add a
  // fixed delay to every sentence or slow down the first audible sample.
  const pause=question?165:exclaim?108:/[。！？.!?]$/.test(text)?(soft?174:120):/[、，,]$/.test(text)?68:0;
  return {rate,pause:Math.round(pause/bounded(tempo||1,.8,1.25)),emphasis,question};
 }
 function tail(samples){
  if(!samples?.length)return 0;
  let n=0;
  for(let j=samples.length-1;j>=0&&n<12000;j-=24,n+=24)if(Math.abs(samples[j])>260)break;
  return Math.floor(n/48);
 }
 // A spoken example is data, not an operation. Do this before dispatching
 // background work, including on the detailed voice surface.
 function quotedRequest(text){
  const src=String(text||'').trim();
  const lead=src.match(/^(?:(?:あの|では|じゃあ|えっと|ねえ)[、, 　]*)?(?:そっくり)?(?:このまま|そのまま)(?:復唱して|繰り返して|くり返して|くりかえして)(?:ね|ください|下さい|くれる)?(?:[。：:、, !?！？　]+|$)/u)||
    src.match(/^(?:(?:では|それじゃ|じゃあ|続けて|つづけて|ねえ|あの|あー|えー|え[っえぇー]?と|(?:そっくり)?そのまま(?:の言葉)?で|一字一句そのまま)[、, 　]*){0,3}(?:次の|この|これから言う|今から言う)(?:一言|ひと言|言葉|単語|フレーズ|文|文章|台詞|せりふ|セリフ)(?:を|は)?[、, 　]*(?:(?:[1１一]回(?:だけ)?|一度(?:だけ)?|(?:そっくり)?そのまま|一字一句|そっくり|一言一句|変えずに)[、, 　]*){0,3}(?:言って|読んで|繰り返して|くり返して|くりかえして|復唱して|読み上げて)(?:ね|ください|下さい|くれる)?(?:[。：:、, !?！？　]+|$)/u);
  const tail=!lead&&src.match(/^(.+?(?:[。!！?？]|[」』”"])[ 　]*)(?:これ|この(?:文|一文|文章|言葉))を[、, 　]*そのまま(?:読んで|読み上げて|言って|繰り返して|復唱して)(?:ね|ください|下さい|くれる)?[。!！?？]*$/u);
  if(!lead&&!tail)return null;
  const rest=(lead?src.slice(lead[0].length):tail[1]).trim();
  return rest.match(/^[「『“"](.+?)[」』”"][。.!]*$/u)?.[1]||rest
 }
 function dictation(text){return quotedRequest(text)!==null}
 function withdrawn(text){
  const q=plain(text);
  if(!q||q.length>420||/[「」『』“”"]|例文|翻訳|セリフ|と言|って言|という意味|やめない|キャンセルしない|キャンセルしなく/u.test(q))return false;
  // Only withdraw the request in this utterance. A command referring to
  // another job has its own scope and must still go to the job manager.
  return /(?:調べ|検索し|調査し|リサーチし|探し|確認し)(?:ておい|とい|てい)?て(?:ください|もらえる|ほしい|くれる|ね)?(?:あっ?|えっ?|えっと|いや|いえ|ごめん|やっぱり|やっぱ|今の(?:は|を)?|さっきのは|それは|もう|ちょっと){0,5}(?:やめて|やめよう|いいや|なしで|やめとく|取り消し(?:て)?|取消(?:して)?|キャンセル(?:して)?|中止(?:して)?|やめておいて)(?:ね|ください|で|します)?$/u.test(q)
 }
 function voiceDirective(text){
  const literal=quotedRequest(text);
  if(literal!==null)return {label:'Strata Chat · 復唱',answer:literal||'そのまま言う言葉を聞かせてください。'};
  if(withdrawn(text))return {label:'Strata Chat · 取り消し',answer:'今回は検索しません。'};
  // Respect an offline constraint without pretending to know live data.
  // Leave advice, regular knowledge questions and the user's Web setting alone.
  const offline=plain(text).replace(/(?:ウェブ|ウエブ|インターネット|ネット|web)(?:検索)?(?:を|で|は)?(?:使わずに?|使わないで|しないで|検索しないで|なしで)(?:ほしい|ね|よ|ください)?/iu,'');
  if(offline!==plain(text)&&/^(?:(?:えっと|あの|じゃあ|今|きょう|今日|あした|明日|明後日|今週|週末|今夜|最新|現在)(?:の)?){0,3}(?:[ぁ-んァ-ヶ一-龥]{1,10}の)?(?:お?天気(?:予報)?|気温|降水確率|降雨量|運行状況|運行情報|渋滞情報)(?:は|を|って|の)?(?:教えて|わかる|分かる|知りたい|どう|どうなる|どうですか)?(?:ください|かな|ね)?$/u.test(offline))
    return {label:'Strata Chat · 検索なし',answer:'ネットは使いません。今の情報はここでは確認できないよ。'};
  return null
 }
 function cancelResearch(q){
  const cmd=(typeof StrataDuplex!=='undefined'?StrataDuplex:require('./duplex.js')).withoutFillers(q).replace(/[\s。！？、!?，,.…]/g,'');
  return /^(?:今|いま|さっきの)?(?:(?:裏|バックグラウンド)で(?:調べ|検索し|調査し)て(?:い)?る(?:の|こと)|(?:Web|ウェブ|裏の|並行|バックグラウンドの)?(?:調査|検索))(?:を|は)?(?:もう)?(?:やめて|中止|キャンセル|止めて|停止|取り消し)(?:して)?(?:ください|下さい|ね)?$/i.test(cmd);
 }
 function wantsResearch(q){
  if(voiceDirective(q))return false;
  const text=plain(q);
  if(!/調べ|検索|調査|リサーチ|確認しておいて|探しておいて/.test(text))return false;
  // Hearing about a past lookup or a quoted request is not permission to
  // start one. Respect a withdrawal even if it follows an imperative.
  if(/[「」『』“”"]|(?:調べ|検索し|調査し|リサーチし|探し|確認し)(?:ておい|とい)(?:た|て(?:って|と[話言頼書]|ほしくない))|(?:検索|調査|調べ|ネット|ウェブ|web).{0,14}(?:しない|使わない|使わず|使いたくない|しなくて|せず|いらない|ほしくない|やめて)|(?:やっぱり|今のは)?(?:やめて|取り消して|キャンセルして)$/iu.test(text))return false;
  return /(?:裏で|裏側で|並行して|バックグラウンドで|あとで教え|後で教え|話しながら|別の話|調べておい|調べとい|調べてて|調べていて|検索しておい|検索しとい|調査しておい|後で結果|あとで結果|終わったら教え)/.test(text);
 }
 function topic(text){
  return text.replace(/^(?:それと|じゃあ|では|ちょっと)?[、,\s]*(?:裏で|裏側で|バックグラウンドで|並行して|話しながら)[、,\s]*/,'')
   .replace(/(?:を|について)?[、,\s]*(?:裏で|並行して|バックグラウンドで)?(?:調べ|検索し|調査し|リサーチし|探し|確認し)(?:ておい|とい|てい|て)?て(?:ください|下さい|くれる|くれますか|もらえる|もらえますか|いただけますか|ね)?[。、，,！!？?\s]*(?:(?:終わったら|後で|あとで)(?:結果を)?教えて(?:ください)?)?[。！!？?\s]*$/,'').trim();
 }
 return {voicedPoint,begin,finish,bookmark,wantsMore,resume,adapt,distance,stylePrefix,cleanStyle,cue,phrasing,tail,wantsResearch,cancelResearch,topic,dictation,quotedRequest,voiceDirective};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=StrataFlow;
