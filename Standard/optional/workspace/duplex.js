'use strict';
// Pure, local voice decisions. No microphone state, DOM, network access or persistent transcripts.
const StrataDuplex=(()=>{
 const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
 const plain=value=>String(value||'').normalize('NFKC').trim();
 const clean=value=>plain(value).replace(/[\s。、，,.!?！？…〜～]+$/u,'');
 const filler=/^(?:(?:え[ーえ]*っ?と|あの[ーうぉ]*|う[ーん]+と?|え[えー]+|あー+|その[ーぉ]?|なんだっけな|どう言おうかな)[、,。…\s]*)+$/u;
 const thinking=/^(?:(?:あ|えっと|ん|うん|そうだな|そうですね|じゃあ)[、。\s]*)?(?:(?:ちょっと|少し|もう少し|いったん|一旦|まだ|もうちょっと|今)[、。\s]*)*(?:考え(?:させて(?:ください)?|てる(?:ところ)?|ています|中(?:です)?|たい)|待って(?:て|ください)?|待っててね|話の途中(?:です)?|整理させて|続きがある(?:よ|んです)?|メモしてる|思い出してる)$/u;
 const connective=/(?:え[ーえっ]?と|あのう?|それで|それから|それと|なので|それなら|ただし|しかも|例えば|たとえば|つまり|もう一つは|ひとつ目は|に関して(?:は|ですが)?|という(?:のは|か|ことで)|について(?:は|なんですが|なんだけど|ですが)?|(?:なん|なんです|です|だ)?けど(?:も|さ|ね)?|ですが|と思ってて|の途中で|の件で|といえば|だけれど(?:も)?|まずは|[一-龯ぁ-んァ-ヶA-Za-z0-9](?:を|は|が|に|と|の|から|とか|なら|にも|っていう|ってね|ので|しながら|ながら|というのを|をしたら))$/u;
 const clearEnd=/(?:ですか|ますか|でしたか|でしょうか|なのかな|ないかな|のかな|って何|ほしい|ほしいです|ください|下さい|お願い(?:します)?|くれますか|もらえる|てくれる|してくれ|聞かせて|話して|教えて|答えて|してみて|[てで]おいて|言って|頼む|続けて|やめて|止めて|ストップ|すとっぷ|待って|もういい|ありがとう(?:ございます)?|おはよう(?:ございます)?|こんばんは|こんにちは|わかった|了解|さようなら|じゃあね|またね|いいよ|どう思う|なんだろう|かなぁ|したいです|わかる)$/u;
 function features(text){
  const q=clean(text),s=q.slice(-6),keys=[];
  for(let i=1;i<=Math.min(5,s.length);i++)keys.push(s.slice(-i));
  if(/[?？!！]$/.test(plain(text)))keys.push('#ask');
  if(/[、,，…]$/.test(plain(text)))keys.push('#pause');
  if(/何|どこ|どう|いつ|どんな|誰|どっち|いくら|なんで|なぜ|いくつ|どれ/.test(q))keys.push('#wh');
  return keys;
 }
 // Fitted by tests/duplex_train.cjs. Only suffixes and weights, no user training data.
 const weights={"#bias":-0.421,"の":-0.792,"と":-1.905,"ね":0.206,"で":-1.783,"ら":-2.594,"から":-0.784,"も":-1.621,"は":-1.289,"ば":-1.276,"なら":-0.607,"に":-1.803,"か":-0.703,"く":-1.298,"#pause":-1.172,"が":-2.019,"すが":-1.112,"ですが":-1.016,"件ですが":-0.124,"た":1.541,"った":-0.81,"うか":-0.426,"う":2.233,"#wh":2.995,"す":2.259,"です":1.372,"よ":2.598,"たよ":0.8,"ます":0.887,"日":1.148,"い":2.904,"さい":0.514,"まで":1.795,"いよ":0.512,"いいよ":0.501,"でいいよ":0.388,"よう":0.91,"しよう":0.453,"#ask":2.151,"夫です":0.383,"すか":1.522,"ですか":0.67,"うですか":0.502,"きた":0.55,"な":0.807,"かな":1.264,"うかな":0.404,"け":0.536,"たっけ":0.413,"いい":0.135,"どうかな":0.084,"る":1.744,"てる":0.733,"いです":0.332,"を":-1.481,"にも":-0.694,"て":0.343,"いて":-1.65,"ついて":-0.825,"ては":-0.829,"ど":-1.564,"けど":-0.848,"だけど":-0.424,"の件ですが":-0.097,"して":0.042,"関して":-1.705,"すね":-1.351,"をですね":-0.455,"んですが":-0.892,"るから":-0.205,"前に":-0.626,"後で":-0.634,"てから":-0.205,"ていて":-0.825,"たら":-1.203,"したら":-1.057,"め":-0.514,"ため":-1.203,"ると":-0.588,"のは":-0.829,"ので":-0.77,"たので":-0.385,"には":-0.829,"どうか":-2.646,"ても":-0.694,"るなら":-0.236,"し":-1.492,"るし":-0.746,"いし":-0.746,"れど":-0.717,"くて":-1.68,"合は":-0.829,"ますか":0.852,"いますか":-1.303,"言いますか":-1.695,"すけど":-0.424,"はですね":-0.896,"れば":-0.84,"めに":-0.626,"要な":-1.96,"り":-1.481,"って":0.042,"まって":-1.705,"るので":-0.385,"とで":-0.634,"ますが":-0.096,"とか":-1.109,"えたら":-0.147,"だ":0.197,"まだ":-1.595,"りも":-0.694,"べて":0.042,"比べて":-1.705,"ださい":0.379,"どうですか":0.017,"るの":0.654,"するの":0.105,"たい":0.534,"きますか":1.11,"そう":0.789,"思う":0.09,"調べて":1.747,"いします":0.713,"ようか":2.714,"げて":1.773,"きです":0.325,"るかな":0.86,"時まで":0.1,"たいです":0.252,"しい":0.534,"えて":1.773,"みよう":0.457,"れる":1.011,"知ってる":0.69,"だよ":0.643,"なった":0.298,"できた":0.102,"れますか":1.045,"んだ":1.792,"だんだ":0.896,"すめ":0.689,"いな":1.502,"めですか":0.167,"あるの":0.549,"ていますか":0.393,"いんだ":0.896,"した":1.111,"したよ":0.384,"よね":1.855,"らいい":0.043,"どどうかな":0.066,"曜日":0.226,"もいい":0.09,"るよ":0.643,"ない":0.534,"戻って":1.747,"だった":0.298,"ルして":1.747,"留にしよう":0.332,"当":0.825};
 function probability(text){
  let score=weights['#bias']||0;
  for(const k of features(text))score+=weights[k]||0;
  return 1/(1+Math.exp(-score));
 }
 // Hold only when someone explicitly asks for time for themselves. A timed
 // instruction, quoted phrase or a request to explain still needs a response.
 const asksForTime=/^(?:(?:今|いま|すみません|ごめん|ごめんなさい|ええと|えっと|あの|ちょっと|少し|しばらく|あと少し|もう少し|もうちょっと)(?:だけ|ほど)?[、,。\s]*){0,4}(?:(?:考える|思い出す|整理する|考えをまとめる)時間を?(?:ください|ちょうだい|もらえますか|いただけますか)|(?:言葉|ことば|言い方|表現)を?探して(?:ます|います|る|いるところです)|(?:頭の中|頭|気持ち|考え|話|内容)を?(?:整理|まとめ)(?:させて(?:ください|ね)?|して(?:ます|います|る)|てるところです)|(?:待って(?:ください|いてください|てね|もらえますか|くれる|ね)?|お待ちください))$/u;
 const shortAdjustment=/^(?:(?:この)?続き(?:は|を)|今の(?:話|説明|返事)(?:は|を)|もう一度)?[、,\s]*(?:もう少し|もうちょっと|もっと|少し)(?:ゆっくり|ゆったり|短く|簡潔に|速く|大きく|小さく)$/u;
 // Remove hesitations for the decision only. Never change the transcript or quoted speech.
 function withoutFillers(value){
  return plain(value).replace(/^(?:(?:え[ーえ]*っ?と|え[ーえ]+|あの[ーうぉ]*|あ[ーあ]+|う[ーん]+と?|そうですね|ちょっとですね|えっとですね|あのですね|あのーですね|つまり|なんというか|何というか|なんていうか|それで|その[ーおぉ]*|まあ|じゃあ|あ)(?:[、,。\s…]+|(?=ちょっと|少し|もう少し|もうちょっと|まだ|考え|待って|いったん|あの))){1,6}/u,'');
 }
 function thinkingTime(text){
  const q=clean(withoutFillers(text));
  return thinking.test(q)||asksForTime.test(q)||
   /^(?:(?:ちょっと|少し|もう少し|もうちょっと|いったん|一旦|今|あと少し)(?:だけ)?[、,\s]*){0,3}(?:待って(?:て)?(?:もらえ(?:ますか|る)|くれる|ください|ね)?|考えさせて(?:もらえ(?:ますか|る)|くれる|ほしい|ね)|まだ(?:話して(?:い)?る|続きがある)(?:から|ので|よ)?|まだ終わって(?:い)?ません|まだ答えないで(?:ください)?)$/u.test(q);
 }
 // A single talk session adapts to its current speaker. A new microphone or a new
 // session starts neutral. Keep only a small set of pause durations, no voiceprints.
 function observePause(habit,ms,voiceMs){
  if(!habit||!Number.isFinite(voiceMs)||!Number.isFinite(ms)||ms<240||ms>2750||voiceMs<420)return;
  const gaps=habit.gaps??=[];
  if(gaps.length===12)gaps.shift();
  gaps.push(Math.round(ms));
  if(gaps.length<3)return;
  const values=[...gaps].sort((a,b)=>a-b);
  const q=values[Math.floor((values.length-1)*.75)];
  const target=clamp((q-430)*.78,-80,720);
  habit.pauseMs=Math.round((habit.pauseMs||0)*.4+target*.6);
 }
 // The last syllable of a question can overlap the beginning of the user's reply.
 function interruption(value,o={}){
  const q=clean(withoutFillers(value))||clean(value),heard=plain(value);
  // Treat a break inside an instruction (「一旦、止めて」) as a
  // separator. Require the entire utterance, never a quoted command.
  const cmd=q.replace(/[、,。\s]/gu,'').replace(/ー+$/u,'');
  if(/^(?:(?:一旦|いったん|ちょっと|少し)?(?:[待ま]って(?:て)?|一時停止)|(?:一旦|いったん)停止)(?:ね|して(?:ね)?|(?:して)?(?:ください|下さい))?$/u.test(cmd)||o.overlap&&thinkingTime(value))return 'pause';
  if(/^(?:あ|もう|一旦|いったん|ちょっと|やっぱり)?(?:ストップ|すとっぷ|やめて|止めて|とめて|停止|中断|中止|キャンセル|もういい|stop)(?:ね|よ|して|(?:して)?(?:ください|下さい))?$/iu.test(cmd))return 'stop';
  if(/^(?:うん|はい|ええ|そう)[、,\s]*(?:でも|違|ただ|いや)|^(?:いや|(?:それは)?(?:違う|違います|ちがう)|訂正|やっぱり|そうじゃない|じゃなくて|正しくは)|じゃなく(?:て|、)|ではなく(?:て|、)/.test(clean(heard))||/^(?:でも|ただし|いや|(?:それは)?(?:違う|違います|ちがう)|訂正)/.test(q))return 'correction';
  if(/[?？]/.test(heard)||/^(?:えっ?|何て|なんて|どういうこと|聞こえなかった|もう一回|もう一度|今なんて|どこまで)(?:ですか|言って|話して)?$/.test(q))return 'question';
  if(!o.overlap||o.manual||!q)return 'turn';
  if(o.replying||/^(?:はい|うん|ええ|そうです)[、,]?(?:お願い|やって|それで|いいよ|進めて|了解|大丈夫)/.test(q))return 'reply';
  if(o.rising&&/^(?:うん|はい|そう|へえ|ええ|なるほど|そうですか|そうなんだ|ほんと|あれ)$/.test(q))return 'question';
  return (o.voiceMs||0)<1450&&isListenerWord(heard)?'ack':'turn';
 }
 // A short broadband impact after the end of speech is not by itself
 // another syllable. No PCM is discarded. Confirm the gap on the next block.
 function impact(frame,rate,power){
  const n=frame.length,span=Math.ceil(.008*rate);
  if(!power||!rate||n<span*1.65)return false;
  let recent=0,peak=0,high=0,prev=0;
  for(let i=0;i<n;i++){
   const v=frame[i],diff=v-prev;
   high+=diff*diff;prev=v;
   recent+=v*v;
   if(i>=span){const old=frame[i-span];recent-=old*old}
   if(recent>peak)peak=recent;
  }
  return peak>power*.83&&high>power*1.5;
 }
 // Two complete, recent 80 ms observations are required. A relative
 // speaker lead alone is meaningless when both sides are silent.
 // A strong speech prediction must not delay a short instruction. This
 // only vetoes added silence. It never dispatches or interprets an action.
 // Keep connective uses such as「例として」「〜に関して」「〜まして」.
 const directed=/(?:お願い|(?<![と関ま])して|[読頼休進選]んで|[聞書描開置]いて|[切行戻送黙取待]ってて?|[付つ]けて|閉じて|見(?:せ)?て|まとめて|[上下]げて|変えて|替えて|調べて|手伝って|ないで|なくていい(?:です)?|静かに|待機|保留|おやすみなさい)(?:ね|よ)?$/u;
 function turnAdvice(pair,decision,blocked=false,text=''){
  if(blocked||!pair||!(pair.age>=0&&pair.age<=200))return 0;
  const expected=f=>f?.p_now?.[0]>=.65&&f.p_bins_now?.[0]>=.37&&
   f.p_bins_now[0]>f.p_bins_now[1]&&f.vad?.[1]<.25;
  const speech=expected(pair.previous)&&expected(pair.recent);
  if(!decision)return speech?1:0; // Only suppress a proposed cue.
  const q=clean(text);
  // Use the same command, correction and reply recognizer as barge-in,
  // including kana/English stop and requests to repeat the last answer.
  if((q&&q.length<=3)||directed.test(q)||interruption(text,{overlap:true})!=='turn'||requestsAnswer(text)||
     /(?:^|を|いったん|一旦)とめて|(?:止まって|もういい|もう十分|ここまで|そこまで|終わり|話を終わって|考えさせて|少し考えます)(?:ね|よ|です)?$/u.test(q)||
     /(?:やめて|やめよう|違う|違い|訂正|待って|中止|中断|再開|停止|ストップ|続けて|止めて|下さい|ください|キャンセル|そうじゃな|ううん|いいえ|やり直し)/u.test(q))return 0;
  // Spoken punctuation can turn a topic fragment into a full stop. Allow
  // a single short breath if both channels are quiet and the noun is
  // modified. Don't hold a plain answer, a date or an explicit command.
  const quiet=f=>f?.vad?.[0]<.08&&f.vad[1]<.08;
  const tail=pair.tail;
  const mean=key=>tail.reduce((sum,f)=>sum+f[key]?.[0],0)/tail.length;
  const cleanTail=tail?.length>=2&&tail.every(f=>f.vad?.[1]<.25);
  const carried=cleanTail&&
   ((mean('p_now')>=.40&&mean('p_bins_now')>=.32&&mean('p_bins_future')>=.28)||
    (mean('p_bins_now')>=.10&&mean('p_bins_future')>=.36));
  const possible=cleanTail&&mean('p_now')>=.40&&mean('p_bins_now')>=.24&&
   mean('p_bins_future')>=.22&&mean('vad')>=.25;
  // A recognizer can split a noun after の, or append a clipped sound
  // after a comma. This comparison never edits the submitted transcript.
  const part=q.replace(/(?<=[のたるな])[、,](?=[一-龯ァ-ヶ])/gu,'');
  const prefix=/[、,](?:はい|ええ|うん|いや|でも|いい|まだ|もう|ね|よ|違う)$/u.test(part)?part:part.replace(/[、,][ぁ-んァ-ヶー]{1,2}$/u,'');
  const fragment=part!==prefix&&/(?:たら|ても|けど|ですが|ので|のは|から|うと|くと|では)$/u.test(prefix);
  // Half a sentence can end in a noun even when the recognizer supplies a
  // full stop. Only use voiced evidence already received near the boundary.
  const sustained=cleanTail&&mean('vad')>=.12&&mean('p_bins_future')>=.18&&
   (mean('p_bins_now')>=.29||mean('p_now')>=.21&&mean('p_bins_now')>=.075&&prefix.length>=6);
  const subject=/(?:[のたるな]|それと|それから)[一-龯ァ-ヶー]+(?:[ぁ-ゖ][一-龯ァ-ヶー]*)?$/u.test(prefix);
  const topic=(carried||possible||sustained)&&decision.state==='uncertain'&&prefix.length>=5&&!directed.test(prefix)&&
   (fragment||subject)&&
   !/(?:答え|名前|出身|希望|好きなの)は|は[一-龯ァ-ヶー]{1,8}$/u.test(q)&&
   !/(?:[年月日時分秒円個人歳]|曜日|午前中?|午後|夕方|大丈夫|十分|了解|賛成|反対|不要|必要)$/u.test(prefix)&&
   quiet(pair.previous)&&quiet(pair.recent);
  if(!speech&&!topic)return 0;
  if(!['uncertain','continue'].includes(decision.state)||!Number.isFinite(decision.wait))return 0;
  const cap=decision.state==='uncertain'?1750:decision.wait>3400?4500:3400;
  const extra=Math.min(topic?(carried||possible||prefix.length>=8?480:400):pair.recent.p_bins_now[0]>=.52?160:80,cap-decision.wait);
  return extra>=80?extra:0;
 }
 // Keep noun topics separate from short answers. The previous assistant
 // question is evidence that a short noun could be a complete reply.
 function topicBreath(q,ask,reply){
  if(reply||q.length<5||q.length>36||directed.test(q)||/[!?！？。\n]/u.test(q))return 0;
  // ASR can leave a single clipped mora after the comma. Don't splice
  // that fragment into a new turn, or delay a directed question.
  const head=q.replace(/[、,](?:[ぁ-んァ-ヶ]{1,2}[っッゃゅょャュョ]|あの?|そ|あるい?|な|えー)$/u,'')
              .replace(/(?<=[のたるな])[、,](?=[一-龯ァ-ヶ])/gu,'');
  if(/(?:^|[、,])(?:答え|名前|出身|好きなの|第一希望)は|(?:は|が|です|ます|だよ|して|[年月日時分秒円個人歳]|曜日|午前中?|午後|夕方|大丈夫|十分|了解|賛成|反対|必要|不要|平気|でいい|好き|希望|ほう|だけ|ですか|ますか|かな|は[一-龯ァ-ヶー]{1,8})$/u.test(head)||
    /(?:いつ|どこ|どれ|だれ|誰|何|どんな|どう|いくら|なんの|なに|なぜ|どっち)/u.test(head))return 0;
  // A modified noun need not be two characters long (描いた絵, 窓の外).
  if(!/(?:の|た|[いん]だ|る|な)[おご]?(?:[一-龯]|[一-龯ァ-ヶー]{2,})$/u.test(head))return 0;
  if(ask)return head.length>=7&&head===q?1190:0;
  // A modified noun without a preceding question is usually the topic.
  // Allow a single breath before treating it as an isolated statement.
  return head.length>=6?1740:1600;
 }
 // These are spoken introductions, not a command to correct an existing
 // answer. Keep the original words and take one breath before committing.
 function openPhrase(q,ask){
  // Getting someone's attention often precedes a short pause. Only an
  // isolated opening gets this grace period, never a command or a question.
  if(!ask&&/^(?:(?:ね[ぇえー]+|あの(?:ね|さ)|あの[ーう]+|えっと)[、,\s]*)?(?:(?:ちょっと|ちょいと)[、,\s]*)?(?:聞いて(?:よ|ね)?|きいて(?:よ|ね)?|話がある(?:の|んだ)?(?:よ|けど)?|相談がある(?:の|んだ)?(?:よ|けど)?)$/u.test(q))return /けど$/u.test(q)?1650:1340;
  if(q.length<4||q.length>44||/[。!?！？\n]/u.test(q)||directed.test(q)||isListenerWord(q))return 0;
  const broken=/(?:けど|のに|ので|たら|ても|から|ですが|のは|では|ついて|というと|言うと|とすると|おくと|それで|[いたるだ]し)[、,](?:あ|あの|え|えと|その|それ|こ|よ|[ぁ-んァ-ヶ]{1,2}[っッゃゅょャュョ]|[ァ-ヶ])$/u.test(q);
  if(broken&&(!ask||/[、,][えあ]$/u.test(q)))return 1650;
  // A scene-setting clause, or a memory check before the actual question,
  // often spans one breath. Only hold the opening, never the second clause.
  if(/^(?:ところで|そういえば|それで|前に|さっき|この前).{3,}覚えて(?:る|ます|いる|います)(?:かな|よね)?$/u.test(q))return 1460;
  if(!ask&&q.length>=9&&/(?:て|で)(?:いる|る)ところ(?:です|なんです|なの|だよ|なんだ)$/u.test(q))return 1450;
  if(!ask&&q.length>=15&&/(?:て|で|し|から)[、,].{4,}(?:て|で)(?:きた|きました|いた|いました)$/u.test(q))return 1300;
  if(ask)return 0;
  if(q.length<=24&&/(?:買い|選び|考え|決め|書き|作り|取り|やり|測り|見)直し(?:た|ました)(?:よ|ね)?$/u.test(q))return 1170;
  if(/(?:こと|話|件)(?:なん)?だけど[、,].*(?:だった|つもり|だ)よね$/u.test(q))return 1370;
  if(/(?:を(?:変え|替え|決め|変更し|選ん|決定し)(?:た|だ)|に変わった)(?:よね|んだよね|んだったよね)$/u.test(q))return 1430;
  if(/(?:どうやっ|どうやら|どうしよっ|のでちょっ|それからもう一つ|それともう一つ|そういえばもう一つ|っていうのはね)$/u.test(q))return 1400;
  if(/(?:訂正(?:があり|し)ます|訂正する|言い直す|補足(?:があり|し)ます|追加で話す|補足する|変更(?:です|だ)|(?:予定|話|内容|都合|気持ち|考え|状況|日程|場所|時間|計画|気)が変わった|(?:話|件|話題)に戻(?:る|ります)|(?:別|次)の話(?:だ|です)?)(?:ね|よ|けどね)?$/u.test(q))return 1450;
  if(/^(?:実は|実を言うと|あのね|あのさ|聞いてよ|聞いてほしいんだけど|そういえば|ところで|まずね)[、,]?[^、,]{3,30}(?:んだ|んだよ|んだよね|んですよ|んです|んだけどね|のね|たんだ|ったの|の話ね)$/u.test(q))return 1470;
  return 0;
 }
 function endpoint(text,options={}){
  const q=clean(text),tail=clean(options.tail),p=probability(text);
  const speed=clamp(options.speed||1,.75,1.35);
  const pause=clamp(options.pauseMs||0,-80,720);
  const scaled=ms=>Math.round(ms/speed+(ms>900?pause:0));
  if(options.overlap&&isListenerWord(text))return {state:'end',p,wait:280};
  if(!q||filler.test(q)&&!isListenerWord(text)||thinkingTime(text))return {state:'thinking',p,wait:Infinity};
  const ask=/[?？]$/.test(plain(text)),strong=clearEnd.test(q)||shortAdjustment.test(q);
  if(!options.overlap&&!strong){
   const lead=openPhrase(q,ask)||topicBreath(q,ask,options.reply);
   if(lead)return {state:'uncertain',p,wait:clamp(scaled(lead),1150,1750)};
  }
  if(!strong&&!ask&&/(?:けど|なんだけど|やけど|けれど)ね[ぇえー]+$|(?:ので|から|けど|たら|ですが|として)[、,](?:とても|ほんとに|本当に|絶対に?|きっと|さっき|やっぱり|まず|たぶん|多分|もう少し|できれば)$/u.test(q))
   return {state:'continue',p,wait:clamp(scaled(1920),1480,2550)};
  const connects=s=>connective.test(s)||/(?:ありまして|ございまして|おりまして|けれど(?:も)?)$/u.test(s);
  if(!strong&&(!ask&&connects(q)||tail&&tail!==q&&connects(tail)||filler.test(q.split(/[、。,\s]/).at(-1))))
   return {state:'continue',p,wait:clamp(scaled(3250),2650,4500)};
  if(!ask&&!strong&&p<.26)return {state:'continue',p,wait:clamp(scaled(2450),1800,3400)};
  // Long narratives may contain an embedded question, followed by a
  // qualification. Keep a short continuation window; never delay controls.
  const reflective=/(?:のかな|んだろう|だろうか|だっけな|なんだっけな)[ぁあー]*$/u.test(q);
  // A request to confirm the final plan marks the end of a story.
  // Keep a full breath after a question embedded earlier in the narration.
  if(options.narrating&&!options.overlap&&
    /(?:結局|最終的に|最後に)[^。！？!?]{0,40}(?:誰|いつ|何|どこ|どちら|いくつ)[^。！？!?]{0,16}(?:だっけ|たっけ|でしょう|ますか|ですか)$/u.test(q))
   return {state:'end',p,wait:clamp(scaled(720),600,900)};
  if(options.narrating&&(!strong||reflective)&&!options.overlap&&!directed.test(q)&&
     !/(?:以上(?:です)?|終わり(?:です)?|ここまで|よろしくお願いします)$/u.test(q)){
   return {state:'uncertain',p,wait:clamp(scaled(!reflective&&(ask||requestsAnswer(q))?1080:1340),960,1750)};
  }
  if(strong||ask||p>=.8){
   const command=/^(?:もういい|やめて|ストップ|すとっぷ|停止|止めて|続けて|一時停止|再開)$/.test(q);
   // Reserve the shorter gap for a fully formed question or request. Hesitation,
   // double talk and a dangling comma keep the longer listening window.
   const complete=!options.overlap&&q.length>=6&&!/[、,，…]$/.test(plain(text))&&
    /(?:ですか|ますか|でしょうか|ください|下さい|もらえますか|くれますか)$/.test(q);
   const wait=command?300:clamp(scaled(complete?455:ask||strong?530:650)+(options.rising&&!ask?85:0),430,850);
   return {state:'end',p,wait};
  }
  return {state:'uncertain',p,wait:clamp(scaled(q.length<5?1260:1060),850,1750)};
 }
 const isListenerWord=text=>/^(?:(?:うん|うむ|はい|ええ|へえ|へぇ|へー|ふむ|ふーん|ほう|ああ|おお|そうそう|なるほど|そうだね|そうですね|そうなんだ|そうか|そっか|ふんふん|へええ|ほうほう|なるほどね)[ー、,\s]*){1,4}$/.test(clean(text))&&!/[?？]/.test(text);
 const requestsAnswer=text=>/(?:[?？]|(?:です|ます|ましょう|ません|よろしい|よい)か[。！]?|どうする[。！]?|どっちにする[。！]?)[」』）\s]*$/u.test(plain(text));
 function echoText(text,spoken){
  const fold=x=>plain(x).toLowerCase().replace(/[\s\p{P}]/gu,'').replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96));
  const a=fold(text),b=fold(spoken);
  if(a.length<7||b.length<7||/止めて|待って|やめて|すとっぷ|もういい|中断|違う|違いま|訂正|ではなく|じゃなく/.test(a))return false;
  if(b.includes(a))return true;
  if(a.length<12)return false;
  let hits=0,at=0;
  for(let i=0;i<a.length-1;i++){
   const j=b.indexOf(a.slice(i,i+2),at);
   if(j>=0){hits++;at=j+1}
  }
  return hits/(a.length-1)>.84;
 }
 // Average before decimation; retain only a single playback segment and a short lag estimate.
 function decimate(audio,rate,out,scale=1){
  const ratio=rate/6000,n=Math.min(out.length,Math.floor(audio.length/ratio));
  let index=0;
  for(let i=0;i<n;i++){
   const end=Math.round((i+1)*ratio),start=index;
   let x=0;
   while(index<end)x+=audio[index++];
   out[i]=x*scale/Math.max(1,index-start);
  }
  return n;
 }
 function echoReference(source,rate=48000){
  // Align the reference to the capture clock once per spoken segment.
  // Rounding every input sample to the closest source index corrupts the
  // high-frequency residual and saves very little work at 44.1 / 96 kHz.
  let pcm=source;
  if(rate!==48000){
   const step=48000/rate;
   pcm=new Int16Array(Math.floor((source.length-1)/step)+1);
   for(let i=0;i<pcm.length;i++){
    const t=i*step,k=Math.floor(t),x=source[k];
    pcm[i]=Math.round(x+((source[k+1]??x)-x)*(t-k));
   }
  }
  const data=new Float32Array(Math.floor(pcm.length*6000/rate));
  decimate(pcm,rate,data,1/32768);
  return {data,pcm,rate,lag:-1,mic:new Float32Array(384),score:0};
 }
 // Pitch-preserved variable speed changes the waveform. Use the rendered
 // player track at the capture clock, with a bounded two-second window.
 // No speech from the input device is copied into this buffer.
 function feedPlayback(ref,block,rate){
  if(!ref)ref={pcm:new Int16Array(2*rate),data:new Float32Array(12000),
   mic:new Float32Array(384),rate,lag:-1,score:0,filled:0};
  if(ref.filled+block.length>ref.pcm.length){
   ref.pcm.copyWithin(0,rate);ref.pcm.fill(0,rate);
   ref.data.copyWithin(0,6000);ref.data.fill(0,6000);
   ref.filled-=rate;
   // The input and playback sample clocks move together. Keep relative
   // offsets (anchor, origin, lag) and translate only absolute positions.
   for(const key of ['cursor','position','observedAt','proposedAt','packetAt','calibrateAfter','retryLive','scanAfter','searchLate','next','aligned']){
    if(ref[key]!==undefined&&ref[key]!==-1)ref[key]-=rate;
   }
   const h=ref.observations;
   if(h)for(let i=0;i<h.count;i++)h.pos[i]-=rate;
  }
  const start=ref.filled,ratio=rate/6000,pcm=ref.pcm;
  for(let i=0;i<block.length;i++)pcm[start+i]=clamp(Math.round(block[i]*32768),-32768,32767);
  ref.filled+=block.length;
  const end=Math.floor(ref.filled/ratio);
  for(let i=Math.floor(start/ratio);i<end;i++){
   const a=Math.round(i*ratio),b=Math.round((i+1)*ratio);
   let sum=0;
   for(let j=a;j<b;j++)sum+=pcm[j];
   ref.data[i]=sum/((b-a)*32768);
  }
  return ref;
 }
 // Confirm the match at microphone resolution. Speech consonants above 3 kHz
 // would otherwise disappear in the coarse, low-rate lag search. Estimate one
 // early reflection as well as the direct path, without fitting random speech.
 // Project a short list of reflected playback paths out of a voiced block.
 // Delay search is sparse and only used to acquire a path. A cached path is
 // always checked on every original sample, including the high frequencies.
 function roomMatch(ref,frame,at,yy,xy,power,noise,limit){
  const src=ref.pcm,n=frame.length,g=xy/yy;
  const prior=ref.roomLags,cap=Math.min(at,Math.round(ref.rate*.072));
  if(cap<32||noise>power*.32)return false;
  let direct=g,beta=0,left=noise;
  function fit(a,b=0){
   if(!a||a>at||b>at||a===b)return false;
   let da=0,db=0,xa=0,xb=0,aa=0,ab=0,bb=0;
   for(let i=0;i<n;i++){
    const x=frame[i],d=src[at+i],y=src[at+i-a];
    da+=d*y;xa+=x*y;aa+=y*y;
    if(b){
     const z=src[at+i-b];db+=d*z;xb+=x*z;ab+=y*z;bb+=z*z;
    }
   }
   const u=aa-da*da/yy,v=xa-g*da;
   if(u<aa*.05||u<=0)return false;
   let ca=v/u,cb=0;
   if(b){
    const l=ab-da*db/yy,h=bb-db*db/yy-l*l/u;
    if(h<bb*.05||h<=0)return false;
    cb=(xb-g*db-l*ca)/h;ca-=l*cb/u;
   }
   const main=g-(ca*da+cb*db)/yy;
   if(main*g<=0||Math.abs(ca)>.46*Math.abs(main)||Math.abs(cb)>.35*Math.abs(main))return false;
   direct=main;beta=ca;left=noise-ca*v-cb*(xb-g*db);
   if(left>=limit)return false;
   if(!prior||prior[0]!==a||prior[1]!==b&&b)ref.roomLags=[a,b];
   const prev=ref.room;
   if(!prev?.fixed&&left<power*.0002&&(!prev||b||prev.b===0||left<power*.00002||Math.abs(at-ref.position-prev.origin)>2))
    ref.room={a,b,gain:main,u:ca,v:cb,origin:at-ref.position};
   return true;
  }
  if(prior&&fit(prior[0],prior[1]))return true;
  if(prior&&!prior[1]&&left<noise*.65&&left>limit&&at>=(ref.searchLate||0)){
   ref.searchLate=at+n*2;
   const scratch=ref.error??=new Float32Array(n);
   // A second reflection might have been quiet on the initial match.
   const z=scan(scratch,prior[0]);
   if(z&&fit(prior[0],z))return true;
  }
  // Don't fit unrelated nearby speech. Discard weak and ambiguous trials
  // and try again on a different block rather than raising the echo floor.
  if(ref.scanAfter>at&&ref.scanAfter-at<=n*3)return false;
  ref.scanAfter=at+n*3;
  function scan(scratch,a=0){
   const stride=Math.max(2,Math.round(ref.rate/12000));
   let total=0,peak=0,lag=0;
   for(let i=0;i<n;i++){
    const k=at+i;
    const e=frame[i]-direct*src[k]-(a?beta*src[k-a]:0);
    scratch[i]=e;total+=e*e;
   }
   function pass(start,end,step,stepX){
    for(let j=start;j<=end;j+=step){
     if(a&&Math.abs(j-a)<stride)continue;
     let dot=0,energy=0;
     const k=at-j;
     for(let i=0;i<n;i+=stepX){const x=src[k+i];dot+=scratch[i]*x;energy+=x*x}
     if(energy>0&&dot*dot*stepX>peak*energy){peak=dot*dot*stepX/energy;lag=j}
    }
   }
   pass(stride,cap,stride,8);
   if(!lag||peak<total*.21)return 0;
   const small=lag;peak=0;lag=0;
   pass(Math.max(1,small-stride),Math.min(cap,small+stride),1,2);
   return peak>total*.24?lag:0;
  }
  direct=g;beta=0;left=noise;
  const scratch=ref.error??=new Float32Array(n);
  const first=scan(scratch);
  if(!first)return false;
  if(fit(first))return true;
  if(left>noise*.70||!beta)return false;
  const second=scan(scratch,first);
  return !!second&&fit(first,second);
 }
 function residual(ref,frame,rate,offset,predicted=-1){
  const pcm=ref.pcm,n=frame.length;
  let best=predicted>=0?1:0,at=predicted>=0?predicted:Math.round(offset*rate/6000);
  const margin=Math.ceil(rate/8000);
  const lo=Math.max(0,at-margin),hi=Math.min(pcm.length-n,at+margin);
  for(let start=lo;predicted<0&&start<=hi;start++){
   let xy=0,yy=0;
   for(let i=0;i<n;i+=5){
    const y=pcm[start+i];xy+=frame[i]*y;yy+=y*y;
   }
   const value=yy?xy*xy/yy:0;
   if(value>best){best=value;at=start}
  }
  if(!best)return false;
  let xy=0,yy=0,power=0;
  for(let i=0;i<n;i++){
   const x=frame[i],y=pcm[at+i];xy+=x*y;yy+=y*y;power+=x*x;
  }
  if(!yy||xy*xy<.62*power*yy)return false;
  ref.aligned=at;
  const gain=xy/yy,noise=power-gain*xy;
  // Require a stronger match while acquiring a new path. A soft nearby
  // syllable can otherwise resemble a distant stretch of the played voice.
  const floor=predicted>=0?.007:.0045;
  const limit=Math.max(floor*floor*n,power*.0036);
  if(noise<limit)return true;
  if(roomMatch(ref,frame,at,yy,xy,power,noise,limit))return true;
  // Preserve the near end in a double-talk frame. Never modify input buffers.
  // A nearby vowel can correlate with a different pitch period of our
  // own voice. During first contact, require a high full-band match.
  // Keep the residual even if that match is too weak to mute a frame.
  const nearClock=predicted>=0||ref.anchor===undefined||Math.abs(at-ref.position-ref.anchor)<=2;
  const compatible=!ref.room||gain*ref.room.gain>0&&Math.abs(gain)<Math.abs(ref.room.gain)*2.1;
  // In the first few noisy blocks a fractional lag or a neighboring
  // pitch period can be a better estimate than the provisional clock.
  // Remove only the strongly coherent component. Do not declare silence.
  const provisional=!ref.room?.fixed&&ref.position<rate*.6&&noise<power*.14;
  if((nearClock||provisional)&&compatible&&noise>limit&&noise<power*(ref.locked?.34:.11)){
   ref.residualPower=noise;ref.coherence=Math.sqrt(1-noise/power);
   const out=ref.cleaned=new Float32Array(n);
   for(let i=0;i<n;i++)out[i]=frame[i]-gain*pcm[at+i];
  }
  return false;
 }
 // Evaluate four neighboring lags together. Reuse each scattered input
 // sample and keep the sums in the original order for deterministic ties.
 function bestLag(signal,pos,samples,count,lo,hi,positive=false){
  let lag=lo,best=0,d=lo;
  for(;d+3<=hi;d+=4){
   let a=0,b=0,c=0,e=0,y0=0,y1=0,y2=0,y3=0;
   for(let i=0;i<count;i++){
    const k=pos[i]-d,x=samples[i];
    const p=signal[k],q=signal[k-1],r=signal[k-2],s=signal[k-3];
    a+=x*p;b+=x*q;c+=x*r;e+=x*s;
    y0+=p*p;y1+=q*q;y2+=r*r;y3+=s*s;
   }
   if(y0>0&&(!positive||a>0)&&a*a>best*y0){lag=d;best=a*a/y0}
   if(y1>0&&(!positive||b>0)&&b*b>best*y1){lag=d+1;best=b*b/y1}
   if(y2>0&&(!positive||c>0)&&c*c>best*y2){lag=d+2;best=c*c/y2}
   if(y3>0&&(!positive||e>0)&&e*e>best*y3){lag=d+3;best=e*e/y3}
  }
  for(;d<=hi;d++){
   let dot=0,energy=0;
   for(let i=0;i<count;i++){
    const y=signal[pos[i]-d];dot+=samples[i]*y;energy+=y*y;
   }
   if(energy>0&&(!positive||dot>0)&&dot*dot>best*energy){
    lag=d;best=dot*dot/energy;
   }
  }
  return {lag,best};
 }
 // Normalized correlation with a 320 ms acoustic tail. An independent voice
 // leaves a large residual even when it overlaps a loud copy of our own sound.
 // Match short, nonadjacent observations across several previously verified
 // blocks. Two high-pass stages reduce the pitch ambiguity of a single vowel.
 // A proposed delay must also explain the original, full-band observations.
 function learnRoom(ref,frame,at){
  const {pcm,rate}=ref,cap=Math.ceil(.072*rate);
  const origin=at-ref.position,n=frame.length,stride=Math.max(1,Math.round(rate/48000));
  const drift=Math.ceil(rate*.018);
  // The reference starts in silence. Include this attack in the fit,
  // before it can open the interruption gate or duck the loudspeaker.
  if(at<0||n<80||at+n+drift+8>pcm.length||ref.observedAt===ref.position)return;
  ref.observedAt=ref.position;
  if(ref.room?.fixed&&!ref.room.refine&&Math.abs(origin-ref.room.origin)<=4)return;
  let h=ref.observations;
  if(!h||Math.abs(h.origin-origin)>drift||h.level!==ref.level){
   h=ref.observations={pos:new Int32Array(768),x:new Float32Array(768),dx:new Float32Array(768),prev:new Float32Array(768),
    origin,level:ref.level,blocks:0,count:0};
  }
  if(h.blocks>=12){
   // Retry on later playback if the first window also contained speech.
   if(ref.position>h.pos[h.count-1]-h.origin+rate*.10)ref.observations=null;
   return;
  }
  if(h.origin+ref.position+n+drift+8>pcm.length)return;
  const {pos,x,dx,prev}=h;
  for(let j=0;j<64;j++){
   const i=2*stride+Math.floor((j+.13+.063*(h.blocks%10))*(n-1-2*stride)/64),k=h.count++;
   pos[k]=i+ref.position+h.origin;
   x[k]=frame[i];dx[k]=frame[i]-.965*frame[i-stride];prev[k]=frame[i-stride]-.965*frame[i-2*stride];
  }
  if(![4,6,8,12].includes(++h.blocks)||h.blocks===8&&ref.room?.fixed)return;
  const m=h.count;
  if(h.blocks===12&&ref.room)ref.room.refine=false;
  let energy=0;
  for(let i=0;i<m;i++)energy+=x[i]*x[i];
  if(energy<m*.003**2)return;
  // One direct path and up to four delayed taps. A delay between samples
  // can have energy on adjacent taps. Refine only those neighbors, without
  // repeating the broad scan for each fractional coefficient.
  // Cache only the short span being identified, never a second copy of a
  // long utterance. Bounds include the widest allowed propagation delay.
  const startAt=pos[0]-cap-drift,span=pos[m-1]+drift-startAt+1;
  if(span>rate*.8){ref.observations=null;return}
  // Reduce pre-emphasis for longer, noisier observations.
  const whiten=h.blocks===12?0:h.blocks===6?.1:.91;
  const detail=new Float32Array(span);
  for(let i=Math.max(0,-startAt);i<span;i++){
   const k=i+startAt;
   if(k<2*stride){detail[i]=pcm[k]-(.965+whiten)*(pcm[k-stride]??0);continue}
   detail[i]=pcm[k]-.965*pcm[k-stride]-whiten*(pcm[k-stride]-.965*pcm[k-2*stride]);
  }
  // Incremental QR on the sampled blocks. Append each column once and
  // reuse its projection as taps are added (at most eight). The high-pass
  // basis locates echoes. The original samples refine their gains.
  const basis=()=>({columns:[],norm:[],tri:[],gain:[]});
  function append(b,lag,target,raw){
   const col=new Float64Array(m),row=[];
   if(raw){
    for(let i=0;i<m;i++)col[i]=pcm[pos[i]-lag]??0;
   }else{
    for(let i=0;i<m;i++)col[i]=detail[pos[i]-startAt-lag];
   }
   for(let r=0;r<b.columns.length;r++){
    const prev=b.columns[r];
    let dot=0;
    for(let i=0;i<m;i++)dot+=col[i]*prev[i];
    row[r]=dot/(b.norm[r]||1);
    for(let i=0;i<m;i++)col[i]-=row[r]*prev[i];
   }
   let xx=0,xy=0;
   for(let i=0;i<m;i++){xx+=col[i]*col[i];xy+=col[i]*target[i]}
   if(!raw&&xx<m)return false;
   const gain=raw&&xx<=m?0:xy/xx;
   b.columns.push(col);b.norm.push(xx);b.tri.push(row);b.gain.push(gain);
   if(!raw)for(let i=0;i<m;i++)target[i]-=col[i]*gain;
   return true;
  }
  function coefficients(b){
   const g=b.gain.slice();
   for(let k=g.length-1;k>0;k--)for(let j=0;j<k;j++)g[j]-=g[k]*b.tri[k][j];
   return g;
  }
  // If the first delay includes a fraction of a sample, the two adjacent
  // coefficients can mask a quieter reflection. Try the adjacent coefficient
  // first only when the less expensive fit has failed.
  function fit(adjacent){
   const err=dx.slice(0,m);
   for(let i=0;i<m;i++)err[i]-=whiten*prev[i];
   const taps=[],high=basis(),wide=basis();
   const selected=new Int32Array(192),values=new Float32Array(192);
   function locate(lo,hi){
    // Keep the coarse search bounded at high sample rates. Every proposed
    // lag is still validated on the full set of points and the held-out frame.
    const step=Math.ceil(m*Math.max(1,rate/48000)/192);
    let count=0;
    for(let j=0;j<m;j+=step){
     selected[count]=pos[j]-startAt;values[count++]=err[j];
    }
    return bestLag(detail,selected,values,count,lo,hi).lag;
   }
   function neighbor(){
    let best=0,d;
    for(const shift of taps){
     for(let t=shift-1;t<=shift+1;t+=2){
      if(taps.includes(t)||t<-drift||t<taps[0]-1||t>taps[0]+cap)continue;
      let xy=0,yy=0;
      for(let i=0;i<m;i++){
       const y=detail[pos[i]-startAt-t];
       xy+=err[i]*y;yy+=y*y;
      }
      if(yy>0&&xy*xy>best*yy){best=xy*xy/yy;d=t}
     }
    }
    return d;
   }
   for(let j=0;j<8;j++){
    let d;
    if(!j)d=locate(-drift,drift);
    else if(adjacent&&j===1||j>=(adjacent?6:5))d=neighbor();
    else d=locate(taps[0]+2,taps[0]+cap);
    if(d==null||taps.includes(d))break;
    if(!append(high,d,err,false))break;
    taps.push(d);
    let g=coefficients(high);
    if(j>=2){
     while(wide.columns.length<=j)append(wide,taps[wide.columns.length],x,true);
     const refined=coefficients(wide);
     if(refined[0]&&refined.every((v,i)=>Math.abs(v-g[i])<Math.abs(g[0])*.24))g=refined;
    }
    if(!g[0]||g.slice(1).some((v,i)=>Math.abs(v)>(Math.abs(taps[i+1]-taps[0])===1?1.2:.48)*Math.abs(g[0])))continue;
    let noise=0;
    for(let i=0;i<m;i++){
     let sample=x[i];
     for(let r=0;r<=j;r++)sample-=g[r]*(pcm[pos[i]-taps[r]]??0);
     noise+=sample*sample;
    }
    const provisional=h.blocks<=8&&j>=3;
    if(noise>Math.max(energy*(provisional?.0026:.0005),m*.0004**2))continue;
    // A quiet fit on the training points must also predict intervening samples.
    let actual=0,unexplained=0;
    for(let k=4;k<n;k+=7){
     let y=frame[k];
     const where=ref.position+h.origin+k;
     for(let r=0;r<=j;r++)y-=g[r]*(pcm[where-taps[r]]??0);
     actual+=frame[k]*frame[k];unexplained+=y*y;
    }
    if(unexplained>Math.max(actual*(provisional?.0032:.001),n/7*.00065**2))continue;
    // A fricative or a short vowel may support several nearly equivalent
    // delays. Keep the existing path when a more elaborate fit to this
    // sound predicts the independent samples less accurately.
    const incumbent=ref.room;
    if(incumbent?.fixed&&incumbent.level===ref.level){
     const base=ref.position+incumbent.origin;
     let priorNoise=0;
     for(let i=4;i<n;i+=7){
      const k=base+i;
      let pred=incumbent.gain*pcm[k]+incumbent.u*pcm[k-incumbent.a]+incumbent.v*pcm[k-incumbent.b];
      if(incumbent.extra)for(const col of incumbent.extra)pred+=col.gain*pcm[k-col.offset];
      const d=frame[i]-pred;priorNoise+=d*d;
     }
     if(priorNoise<=unexplained)return true;
    }
    // Normalize a fractional main delay to the earlier sample.
    if(taps.some(v=>v<taps[0])){
     const p=taps.indexOf(Math.min(...taps));
     [taps[p],taps[0]]=[taps[0],taps[p]];
     [g[p],g[0]]=[g[0],g[p]];
    }
    const start=h.origin-taps[0];
    ref.anchor=start;ref.candidate=undefined;ref.misses=0;
    ref.room={gain:g[0],u:g[1]||0,v:g[2]||0,a:j?taps[1]-taps[0]:0,b:j>=2?taps[2]-taps[0]:0,
      origin:start,level:ref.level,fixed:true};
    if(j>2){
     ref.room.extra=taps.slice(3).map((lag,i)=>({offset:lag-taps[0],gain:g[i+3]}));
     ref.room.max=Math.max(...taps)-taps[0];
    }
    ref.roomLags=[ref.room.a,ref.room.b];
    ref.room.refine=provisional&&(unexplained>actual*.001||noise>energy*.0005);
    if(!ref.room.refine)ref.observations=null;
    return true;
   }
  }
  if(!fit(false)&&h.blocks===6)fit(true);
  // The onset may contain a clock step inside a single block. Retain
  // just the more recent portion for one bounded, overlapping fit so
  // the first few mixed samples cannot spoil the whole acquisition.
  if(h.blocks===4&&!h.slid&&!ref.room?.fixed){
   h.slid=true;h.blocks=2;h.count=m/2;
   for(const data of [pos,x,dx,prev])data.copyWithin(0,h.count,m);
  }
 }
 // Reuse an independently confirmed acoustic path during double talk.
 // Retain speech samples whenever the prediction would increase the energy.
 function subtractRoom(ref,frame,at){
  const path=ref.room;
  if(!path||Math.abs(path.origin-ref.anchor)>1||at<(path.max??Math.max(path.a,path.b)))return 0;
  const {pcm}=ref,n=frame.length;
  // The gain control changes after the samples already in the input
  // buffer. Do not apply its new level to the preceding playback block.
  const level=ref.priorLevel??ref.level;
  ref.priorLevel=ref.level;
  const scale=path.level>0&&level>0?level/path.level:1;
  const gain=path.gain*scale,u=path.u*scale,v=path.v*scale,a=path.a,b=path.b;
  let extra;
  if(path.extra){
   if(!ref.reflections||ref.reflections.length<n)ref.reflections=new Float32Array(n);
   extra=ref.reflections;extra.fill(0,0,n);
   for(const col of path.extra){
    const g=col.gain*scale,start=at-col.offset;
    for(let i=0;i<n;i++)extra[i]+=g*pcm[start+i];
   }
  }
  let power=0,left=0,pred=0;
  for(let i=0;i<n;i++){
   const k=at+i,x=frame[i],p=gain*pcm[k]+u*pcm[k-a]+v*pcm[k-b]+(extra?extra[i]:0),err=x-p;
   power+=x*x;left+=err*err;pred+=p*p;
  }
  if(left<Math.max(n*.0045**2,power*.0036)&&pred>power*.5){
   ref.score=1;return 1;
  }
  // A local response can be louder than the predicted reflection. Retain
  // the full-band residual without requiring its spectrum to match playback.
  if(pred>power*1.6&&(!path.fixed||left>power*.55)||!path.fixed&&left<power*.09||left>power*1.45||(!path.fixed&&(pred<power*.003||left>=power)))return 0;
  const out=ref.cleaned=new Float32Array(n);
  for(let i=0;i<n;i++){
   const k=at+i;
   out[i]=frame[i]-gain*pcm[k]-u*pcm[k-a]-v*pcm[k-b]-(extra?extra[i]:0);
  }
  ref.residualPower=left;ref.score=Math.sqrt(Math.max(0,1-left/power));
  return -1;
 }
 // Keep sample positions independent of the media element's jitter. Each
 // segment starts with no history. Accept a clock correction after a second
 // high-confidence match rather than chasing similar pitches in a vowel.
 function remember(ref,at){
  const x=at-ref.position;
  if(ref.room?.fixed&&Math.abs(ref.room.origin-x)<=3){ref.anchor=ref.room.origin;ref.candidate=undefined;ref.misses=0;return}
  if(ref.anchor===undefined||Math.abs(x-ref.anchor)<=2){
   ref.anchor=x;ref.candidate=undefined;ref.misses=0;
  }else if(Math.abs(x-ref.candidate)<=2||++ref.misses>=4){
   ref.anchor=x;ref.candidate=undefined;ref.misses=0;
  }else ref.candidate=x;
 }
 // A pause keeps the acoustic path, but the player's sample clock has
 // jumped. Reuse that path only after confirming a full block at its new
 // location. A failed match falls back to fresh acquisition.
 function relock(ref,frame,time){
  const prior=ref.priorRoom,pcm=ref.pcm,rate=ref.rate,n=frame.length;
  if(!prior||n<128)return false;
  if(ref.room?.fixed){ref.priorRoom=null;ref.projected=null;return false}
  if((ref.retries=(ref.retries||0)+1)>=6)ref.priorRoom=null;
  const base=Math.round(time*rate)-n;
  const lo=Math.max(prior.max??Math.max(prior.a,prior.b),base-Math.ceil(.32*rate));
  const hi=Math.min(pcm.length-n,base+Math.ceil(.033*rate));
  // Correlate the expected reflections as well as the direct signal.
  const length=hi-lo+n;
  if(length<n)return false;
  const work=ref.projected&&ref.projected.length>=length?ref.projected:(ref.projected=new Float32Array(length));
  const {gain,a,b,u,v}=prior;
  for(let i=0,j=lo;i<length;i++,j++)work[i]=gain*pcm[j]+u*pcm[j-a]+v*pcm[j-b];
  for(const tap of prior.extra||[]){
   const scale=tap.gain,start=lo-tap.offset;
   for(let i=0;i<length;i++)work[i]+=scale*pcm[start+i];
  }
  let best=0,at=0,xx=0;
  const step=Math.max(3,Math.floor(n/22));
  for(let i=1;i<n;i+=step){const x=frame[i]-.92*frame[i-1];xx+=x*x}
  for(let j=0;j<=hi-lo;j++){
   let yy=0,xy=0;
   for(let i=1;i<n;i+=step){
    const y=work[j+i]-.92*work[j+i-1];
    xy+=(frame[i]-.92*frame[i-1])*y;yy+=y*y;
   }
   if(xy>0&&xy*xy>best*yy){best=xy*xy/yy;at=j+lo}
  }
  if(!ref.priorRoom)ref.projected=null;
  if(best<xx*.72||!best)return false;
  const room=ref.room,anchor=ref.anchor,level=ref.priorLevel;
  ref.anchor=at-ref.position;
  ref.room={...prior,origin:ref.anchor,refine:false};
  const match=subtractRoom(ref,frame,at);
  // A slightly changed reflection may still give a very strong clock
  // estimate. Retain its residual for any nearby speaker.
  const partial=match===-1&&ref.score>.98;
  // During a vowel, nearby pitch periods can have similar waveforms.
  // Use a partial match for this block only, until a second consecutive
  // match independently locates the same input/output clock offset.
  if(partial&&(ref.proposedAt+n!==ref.position||Math.abs(ref.proposed-ref.anchor)>1)){
   ref.proposed=ref.anchor;ref.proposedAt=ref.position;
   ref.room=room;ref.anchor=anchor;ref.priorLevel=level;ref.aligned=at;
   ref.next=at+n;
   return match;
  }
  if(match===1||partial){
   ref.room.refine=prior.refine||partial;
   ref.locked=true;ref.next=at+n;ref.aligned=at;ref.priorRoom=null;ref.projected=null;ref.misses=0;
   ref.lag=Math.round((base-at)*6000/rate);ref.observations=null;
   return match;
  }
  ref.room=room;ref.anchor=anchor;ref.priorLevel=level;ref.cleaned=null;ref.score=0;
  return false;
 }
 // The 6 kHz search cannot localize a fricative above its passband.
 // For such a block, find a candidate at the source sample rate. A sparse
 // match only proposes an offset. residual() checks every sample.
 function highBand(ref,frame,time){
  const n=frame.length,step=Math.max(2,Math.floor(n/56)),{rate,pcm}=ref;
  let xx=0,detail=0;
  for(let i=1;i<n;i+=step){
   const x=frame[i],d=x-frame[i-1];
   xx+=x*x;detail+=d*d;
  }
  // A very short startup window contains highly correlated pitch periods.
  // Use this search for clear fricatives first and broaden it once there
  // is enough reference audio to resolve a complete early reflection.
  const threshold=ref.position<rate*.072?.11:.025;
  if(detail<xx*threshold||xx<.0006)return -1;
  const end=Math.round(time*rate)-n,lo=Math.max(0,end-Math.ceil(rate*.32));
  const hi=Math.min((ref.filled??pcm.length)-n,end+Math.ceil(rate*.033));
  if(hi<lo)return -1;
  // Reverse the span so equal peaks keep the earliest alignment.
  const width=hi-lo+n;
  if(!ref.diff||ref.diff.length<width)ref.diff=new Float32Array(Math.ceil(rate*.354)+n);
  const raw=ref.diff;
  for(let i=0;i<width;i++)raw[i]=pcm[hi+n-1-i];
  const count=Math.ceil((n-1)/step);
  const pos=new Int32Array(count),samples=new Float32Array(count);
  for(let i=1,j=0;i<n;i+=step,j++){
   pos[j]=width-1-i;samples[j]=frame[i];
  }
  const {best,lag}=bestLag(raw,pos,samples,count,0,hi-lo);
  return best>xx*.66?lo+lag:-1;
 }
 // The absolute pitch period of a voiced sound is ambiguous. For the live
 // rendering tap, prefer an offset that also predicts the consonants. A
 // clock estimate alone never classifies an input frame as playback.
 function liveStart(ref,frame,time){
  const {rate,pcm}=ref,n=frame.length,s=Math.max(1,Math.round(rate/48000));
  const end=Math.round(time*rate)-n,lo=Math.max(0,end-Math.ceil(rate*.32)),hi=ref.filled-n;
  if(hi<lo||n<128)return -1;
  const step=Math.max(2,Math.floor(n/76));
  let xx=0;
  for(let i=2*s;i<n;i+=step)xx+=(frame[i]-2*frame[i-s]+frame[i-2*s])**2;
  if(xx<1e-7)return -1;
  let peak=0,at=-1;
  function scan(a,b){
   for(let j=Math.max(lo,a);j<=Math.min(hi,b);j++){
    let xy=0,yy=0;
    for(let i=2*s;i<n;i+=step){
     const k=j+i,y=pcm[k]-2*pcm[k-s]+pcm[k-2*s];
     xy+=(frame[i]-2*frame[i-s]+frame[i-2*s])*y;yy+=y*y;
    }
    if(xy>0&&xy*xy>peak*yy){peak=xy*xy/yy;at=j}
   }
  }
  if(ref.early!==undefined){
   const pos=ref.position+ref.early;
   scan(pos-1,pos+1);
   if(peak<xx*.7)for(let i=-4;i<=4;i++)if(i){
    const p=pos+Math.round(i*rate/100);scan(p-1,p+1);
   }
  }
  if(peak<xx*.52&&ref.position>=(ref.retryLive??-1)){
   const width=hi-lo+n;
   if(!ref.diff||ref.diff.length<width)ref.diff=new Float32Array(Math.ceil(rate*.32)+n);
   const diff=ref.diff;
   for(let i=2*s;i<width;i++){
    const k=lo+i;diff[i]=pcm[k]-2*pcm[k-s]+pcm[k-2*s];
   }
   const count=Math.ceil((n-2*s)/step);
   const offsets=new Int32Array(count),values=new Float32Array(count);
   for(let i=2*s,j=0;i<n;i+=step,j++){
    offsets[j]=i;values[j]=frame[i]-2*frame[i-s]+frame[i-2*s];
   }
   const v=bestLag(diff,offsets,values,count,lo-hi,0,true);
   if(v.best>peak){at=lo-v.lag;peak=v.best}
   ref.retryLive=ref.position+2*n;
  }
  if(peak<xx*.46)return -1;
  let xy=0,yy=0,power=0;
  for(let i=2*s;i<n;i+=3){
   const k=at+i,y=pcm[k]-2*pcm[k-s]+pcm[k-2*s],x=frame[i]-2*frame[i-s]+frame[i-2*s];
   xy+=x*y;yy+=y*y;power+=x*x;
  }
  if(xy<=0||xy*xy<power*yy*.44)return -1;
  ref.early=at-ref.position;
  return at;
 }
 // At startup, a clock jump can precede the room fit. Use a stronger
 // correlation on the differentiated waveform to propose a new offset.
 // The regular full-band residual check still makes the decision.
 function packetStart(ref,frame,at){
  const n=frame.length,step=Math.max(2,Math.floor(n/72)),pcm=ref.pcm;
  let best=0,where=at,power=0,current=0;
  for(let i=1;i<n;i+=step)power+=(frame[i]-.94*frame[i-1])**2;
  if(power<.00012)return at;
  for(const count of [0,1,-1,2,-2,3,-3,4,-4]){
   const pos=at+Math.round(count*ref.rate/100);
   if(pos<0||pos+n>(ref.filled??pcm.length))continue;
   let yy=0,xy=0;
   for(let i=1;i<n;i+=step){
    const y=pcm[pos+i]-.94*pcm[pos+i-1];
    yy+=y*y;xy+=(frame[i]-.94*frame[i-1])*y;
   }
   const value=xy>0?xy*xy/yy:0;
   if(!count){
    current=value;
    if(current>=power*.76)return at;
   }
   if(value>best){best=value;where=pos}
  }
  return best>power*.64&&best-current>power*.25?where:at;
 }
 // Live player and input tracks can correct their clocks independently
 // by whole 10 ms packets. Confirm any jump against the already estimated
 // impulse response. Never fit new gains to a possible interruption.
 function syncPackets(ref,frame,at,match,previous){
  const path=ref.room,n=frame.length,step=ref.rate/100;
  if(!path?.fixed||match===1||match===-1&&ref.residualPower<n*.006**2)return;
  const {cleaned,residualPower,score,priorLevel}=ref;
  const origin=path.origin;
  const scale=path.level>0&&previous>0?previous/path.level:1;
  const stride=Math.max(1,Math.floor(n/32)),pcm=ref.pcm;
  let best=Infinity,offset=0,power=0;
  for(let i=3;i<n;i+=stride)power+=frame[i]**2;
  if(power<n/stride*.003**2)return;
  for(const packets of [-1,1,-2,2,-3,3,-4,4]){
   const shift=Math.round(packets*step),start=at+shift;
   if(start<(path.max??Math.max(path.a,path.b))||start+n>(ref.filled??pcm.length))continue;
   let sum=0;
   for(let i=3;i<n;i+=stride){
    const j=start+i;
    let value=pcm[j]*path.gain+pcm[j-path.a]*path.u+pcm[j-path.b]*path.v;
    if(path.extra)for(const item of path.extra)value+=pcm[j-item.offset]*item.gain;
    const d=frame[i]-value*scale;
    sum+=d*d;
    if(sum>best)break;
   }
   if(sum<best){best=sum;offset=shift}
  }
  if(!offset||best>power*.1)return;
  ref.anchor=path.origin=origin+offset;
  ref.priorLevel=previous;ref.cleaned=null;
  const aligned=subtractRoom(ref,frame,at+offset);
  if(aligned===1||aligned===-1&&ref.score>.97&&(!match||ref.residualPower<residualPower*.25)){
   if(aligned===1||ref.offset===offset&&ref.packetAt+n===ref.position){
    ref.observations=null;ref.offset=ref.candidate=undefined;ref.misses=0;
   }else{
    ref.offset=offset;ref.packetAt=ref.position;
    ref.anchor=path.origin=origin;
   }
   return {at:at+offset,match:aligned};
  }
  ref.anchor=path.origin=origin;ref.priorLevel=priorLevel;
  ref.cleaned=cleaned;ref.residualPower=residualPower;ref.score=score;
 }
 function advanceEcho(ref,size){
  if(ref)ref.cursor=(ref.cursor||0)+size;
  if(ref?.next>=0)ref.next+=size;
 }
 function echoFrame(ref,frame,rate,time,playbackRate=1){
  if(rate!==ref.rate)return false;
  const {data,mic}=ref;
  ref.cleaned=null;ref.score=0;
  // Consecutive worklet buffers share a sample clock, whereas currentTime
  // may advance in irregular steps. Validate that prediction against the
  // original waveform every time, and reacquire on a skip or stretch.
  // Offline PCM callers may omit silent blocks. Count only exact gaps
  // in the sample clock, including any explicit advanceEcho calls.
  if(!ref.filled&&playbackRate===1){
   const delta=(time-ref.lastClock)*rate-((ref.cursor||0)-ref.lastCursor);
   const blocks=Math.round(delta/frame.length);
   if(blocks>0&&Math.abs(delta-blocks*frame.length)<.01)advanceEcho(ref,blocks*frame.length);
   ref.lastClock=time;ref.lastCursor=ref.cursor||0;
  }
  ref.position=ref.cursor||0;ref.cursor=ref.position+frame.length;
  if(ref.priorRoom&&playbackRate===1){
   const match=relock(ref,frame,time);
   if(match)return match===1;
  }
  // Before the full path is available, two coherent frames give a
  // provisional clock for a fresh correlation, never a silence decision.
  const estimate=ref.anchor??(ref.observations?.blocks>=2?ref.observations.origin:undefined);
  let next=estimate===undefined?ref.next:ref.position+estimate;
  if(next>=0&&estimate!==undefined&&(ref.filled||ref.position<rate*.55)&&playbackRate===1&&!ref.room?.fixed)
   next=packetStart(ref,frame,next);
  if(ref.filled&&!ref.room?.fixed&&ref.position<rate*.6){
   const precise=liveStart(ref,frame,time);
   if(precise>=0)next=precise;
  }
  ref.next=-1;
  if(ref.anchor!==undefined&&ref.locked&&playbackRate===1&&!ref.room?.fixed&&ref.position<rate*.85)
   learnRoom(ref,frame,next);
  if(next>=0&&next+frame.length<=ref.pcm.length){
   const lag=time*rate-next-frame.length*playbackRate;
   if(ref.room&&lag>-.033*rate&&lag<.32*rate&&playbackRate===1){
    const level=ref.priorLevel??ref.level;
    const match=subtractRoom(ref,frame,next);
    const moved=syncPackets(ref,frame,next,match,level);
    if(moved){
     ref.next=moved.at+frame.length;ref.aligned=moved.at;
     ref.lag=Math.round((time-(moved.at+frame.length)/rate)*6000);
     return moved.match===1;
    }
    // A path measured on a single vowel can be ambiguous. Re-acquire
    // on a new consonant if the clock still agrees but subtraction has
    // deteriorated. Retain the full residual and require independent
    // validation before using the new path on subsequent frames.
    if(match===-1&&ref.room.fixed&&!ref.room.refine&&ref.score>.87&&
        ref.residualPower>frame.length*.005**2&&ref.room.level===ref.level&&
        (ref.rechecks||0)<3&&(ref.calibrateAfter??-1)<ref.position){
     ref.observations=null;ref.room.refine=true;
     ref.rechecks=(ref.rechecks||0)+1;ref.calibrateAfter=ref.position+.5*rate;
    }
    if(match&&ref.room.refine&&(match===1||ref.score>.87))learnRoom(ref,frame,next);
    if(match){
     ref.next=next+frame.length;ref.lag=Math.round(lag*6000/rate);ref.aligned=next;
     return match===1;
    }
   }
   if(lag>-.033*rate&&lag<.32*rate&&residual(ref,frame,rate,0,next)){
    remember(ref,next);learnRoom(ref,frame,next);ref.score=1;ref.next=next+frame.length;ref.lag=Math.round(lag*6000/rate);
    return true;
   }
   if(ref.cleaned&&ref.aligned===next&&lag>-.033*rate&&lag<.32*rate&&(ref.roomLags||ref.coherence>.94&&ref.observations?.blocks>=2)){
    ref.score=ref.coherence;ref.next=next+frame.length;ref.lag=Math.round(lag*6000/rate);
    // A provisional match can contain several reflections. Keep collecting
    // coherent samples here too, before the volume control ducks playback.
    if((!ref.room?.fixed||ref.room.refine)&&ref.coherence>.88&&playbackRate===1){
     learnRoom(ref,frame,next);
     if(ref.room?.fixed){
      const pos=ref.anchor+ref.position;
      if(subtractRoom(ref,frame,pos)===1){
       ref.next=pos+frame.length;ref.aligned=pos;ref.cleaned=null;return true;
      }
     }
    }
    return false;
   }
   ref.cleaned=null;
  }
  if(playbackRate===1&&!ref.room?.fixed){
   const at=highBand(ref,frame,time);
   if(at>=0){
    ref.aligned=-1;
    const hit=residual(ref,frame,rate,0,at);
    if(ref.aligned===at&&(hit||ref.cleaned&&ref.coherence>.9)){
     learnRoom(ref,frame,at);
     // Consonants can straddle a discontinuity at startup. Confirm the
     // prediction on a second block before locking the sample clock.
     ref.next=at+frame.length;ref.score=hit?1:ref.coherence;
     ref.lag=Math.round((time-(at+frame.length)/rate)*6000);
     return hit;
    }
    ref.cleaned=null;
   }
  }
  const n=decimate(frame,rate,mic);
  if(n<60)return false;
  let mean=0,x2=0;
  for(let i=0;i<n;i++)mean+=mic[i];
  mean/=n;
  for(let i=0;i<n;i++){mic[i]-=mean;x2+=mic[i]*mic[i]}
  if(x2/n<.000012){ref.score=0;return false}
  const base=Math.round(time*6000-n*playbackRate);
  const from=Math.max(0,base-1920),to=Math.min(data.length-n,base+200);
  if(to<=from){ref.score=0;return false}
  let best=0,offset=from;
  function seek(a,b,step,stride){
   const last=Math.min(to,b);
   for(let j=Math.max(from,a);j<=last;j+=step){
    let xy=0,y2=0;
    // Separate the coarse search from the full-resolution pass. The fixed
    // strides preserve the order of every product and let V8 optimize the loops.
    if(stride===3){
     for(let i=0;i<n;i+=3){const y=data[j+i];xy+=mic[i]*y;y2+=y*y}
    }else{
     for(let i=0;i<n;i++){const y=data[j+i];xy+=mic[i]*y;y2+=y*y}
    }
    const score=y2>1e-6?xy*xy*stride/(x2*y2):0;
    if(score>best){best=score;offset=j}
   }
  }
  if(ref.locked){
   seek(base-ref.lag,base-ref.lag,1,1);
   if(best<.965)seek(base-ref.lag-2,base-ref.lag+2,1,1);
   if(best<.86)seek(base-ref.lag-48,base-ref.lag+48,1,1);
  }
  if(best<.8){
   seek(from,to,2,3);
   best=0;
   seek(offset-3,offset+3,1,1);
  }
  ref.score=Math.sqrt(Math.min(best,1));
  if(best<.62)return false;
  ref.aligned=-1;
  const found=residual(ref,frame,rate,offset);
  if(!found&&!ref.room?.fixed&&ref.aligned>=0&&ref.score>.88&&playbackRate===1){
   learnRoom(ref,frame,ref.aligned);
   if(ref.room?.fixed){
    const pos=ref.anchor+ref.position;
    if(subtractRoom(ref,frame,pos)===1){
     ref.next=pos+frame.length;ref.aligned=pos;ref.cleaned=null;return true;
    }
   }
  }
  if(found){
   remember(ref,ref.aligned);
   // Once we have a measured path, a different pitch period must not
   // mute a nearby voice. Wait for confirmation of a changed sample clock.
   if(ref.room?.fixed&&ref.position>=rate*.32&&Math.abs(ref.aligned-ref.position-ref.anchor)>3)return false;
   learnRoom(ref,frame,ref.aligned);ref.locked=true;ref.lag=base-offset;ref.next=ref.aligned+frame.length;
  }
  return found;
 }
 // Voicing and pitch are relative to this session. No speaker identity, raw
 // recording or emotion label is written to the transcript or sent to the LLM.
 function pitch(frame,rate,work){
  const n=decimate(frame,rate,work);
  if(n<90)return 0;
  let mean=0;
  for(let i=0;i<n;i++)mean+=work[i];
  mean/=n;
  let total=0;
  for(let i=0;i<n;i++){work[i]-=mean;total+=work[i]*work[i]}
  if(total<n*.00002)return 0;
  let top=.64,period=0;
  for(let lag=14;lag<=Math.min(83,Math.floor(n*.65));lag++){
   let ab=0,power=0;
   for(let i=lag;i<n;i++){
    const a=work[i],b=work[i-lag];ab+=a*b;power+=a*a+b*b;
   }
   const score=power?2*ab/power:0;
   // Prefer the shortest well-supported period over octave subharmonics.
   if(score>top+(period?.045:0)){top=score;period=lag}
   else if(period&&lag===period+1&&score>top){top=score;period=lag}
  }
  return period?6000/period:0;
 }
 function observe(t,frame,rate,rms,ms,work){
  t.voiceMs=(t.voiceMs||0)+ms;
  t.energy=(t.energy||0)+rms*ms;
  if(t.voiceMs<(t.sampleAt||0))return;
  t.sampleAt=t.voiceMs+72;
  const hz=pitch(frame,rate,work);
  if(!hz)return;
  if(t.hz&&Math.abs(Math.log2(hz/t.hz))>.78)return;
  t.n=(t.n||0)+1;t.hz=(t.hz||0)+(hz-(t.hz||0))/t.n;
  t.hi=Math.max(t.hi||hz,hz);t.lo=Math.min(t.lo||hz,hz);
  t.recent=t.recent?.55*t.recent+.45*hz:hz;
  t.rising=t.n>=4&&t.recent>1.1*t.hz;
 }
 function sound(t,baseline={}){
  const level=t.energy/Math.max(1,t.voiceMs)||0;
  const span=t.lo?Math.log2(t.hi/t.lo)*12:0;
  const relative=baseline.hz&&t.hz?t.hz/baseline.hz:1;
  const energy=level/(baseline.level||level||1);
  let tone='neutral';
  if(t.n>=4){
   if(t.rising)tone='question';
   else if(span>5&&energy>1.1||relative>1.15&&energy>1.2)tone='bright';
   else if(energy<.72&&span<5&&relative<=1.04)tone='soft';
   else if(span>=6)tone='animated';
  }
  return {hz:Math.round(t.hz||0),span:Math.round(span*10)/10,level,tone};
 }
 function pace(text,t,prior=1){
  const len=clean(text).replace(/[^\p{L}\p{N}]/gu,'').length;
  const ms=Math.max(t.end-t.start,t.voiceMs||0);
  if(len<7||ms<1150||ms>30000)return prior;
  const relative=clamp((len/ms*1000)/5.8,.7,1.36);
  return clamp(.68*prior+.32*relative,.78,1.24);
 }
 function attitude(text){
  // Score the last meaningful clause. Later corrections outweigh earlier clues.
  const q=plain(text).replace(/[「『“][^」』”]*[」』”]/gu,'');
  let result='';
  for(const clause of q.split(/[。!?、,\n]|だけど|けれど(?:も)?|けど|しかし|ところが|なのに|と思ったら|じゃなくて|ではなくて|でも今は/gu)){
   if(!clause||/嬉しそうな声で|訳して|復唱|という言葉|の意味|という文字/.test(clause))continue;
   let t=clause.replace(/[\uE001\uE002]/g,'');
   const relieved=/(?:心配|不安|問題|痛み)(?:は|が|も|では|じゃ|する必要は)?(?:もう)?(?:ありません|ない|ありませんでした|なくなりました|いりません)|(?:疲れて|困って|落ち込んで|苦しんで|心配して)(?:は)?(?:いません|いない|ません|ない)|(?:怖く|こわく|痛く|辛く|つらく|悲しく|寂しく|苦しく)(?:は)?ありません|(?:つらい|辛い|痛い|悲しい|怖い|困っている|不安な|寂しい)(?:わけ|訳)(?:じゃ|では)(?:ない|ありません)|(?:元気になり|ほっとし|解決し|安心し)ました/gu;
   const denied=/(?:安心|解決|納得|成功|満足)(?:できて(?:い)?|して(?:い)?)(?:ない|ません|なかった|ませんでした)|(?:嬉しい|うれしい|楽しい|喜べる|よかった|良かった|安心できた|成功した)(?:と(?:は|も)?(?:言え|いえ|思え|感じ)|とは思わ)(?:ない|ません|なかった|なくて)|(?:合格|成功|勝利)した(?:わけ|訳)(?:では|じゃ)(?:ない|ありません)|残念でした/gu;
   if(result==='joy'&&/^(?:それは|実は|やっぱり|どうやら|私の|ただの)*(?:間違い|勘違い|見間違い|誤解|誤報)(?:だ|でし|みたい|です|だった)/.test(t))result='care';
   t=t.replace(denied,'\uE002').replace(relieved,'\uE001');
   const relief=/(?:疲れ(?:て)?|怖く|こわく|痛く|辛く|つらく|悲しく|寂しく|困って)(?:は)?(?:ない|なくなった|いない|ません)|(?:心配|不安)(?:は|が|も)?(?:もう)?(?:ない|なくな|しな(?:い|くて)|していない|いらない)|安心した|ほっとした|ホッとした|解決した|元気になった|(?:失敗|落選)しなかった/gu;
   const loss=/(?:安心|解決)(?:できな(?:い|かった)|していな(?:い|かった))|(?:嬉し|うれし|楽し|良|よ|おもしろ|面白|うま)く(?:は)?(?:ない|ありません|なかった|なくて)|(?:嬉しい|うれしい|楽しい)(?:わけ|訳)(?:じゃ|では)ない|(?:合格|成功)(?:しなかった|できなかった)|ダメだった|落ちてた|落ちちゃった|うまくいか(?:ない|なかった)|残念だ/gu;
   t=t.replace(relief,'\uE001').replace(loss,'\uE002');
   const cues=/\uE001|\uE002|困っ|疲れ|痛い|つらい|辛い|悲し|不安|苦し|大変|怖い|寂しい|しんど|心配|亡くな|失敗した|落ち込ん|嬉し|うれし|おめでとう|合格した|勝った|楽しかっ|よかった|できたよ|成功した|うまくい(?:った|きました)/gu;
   for(const hit of t.matchAll(cues)){
    result=hit[0]==='\uE001'?'warm':/^(?:嬉し|うれし|おめでとう|合格した|勝った|楽しかっ|よかった|できたよ|成功した|うまくい)/.test(hit[0])?'joy':'care';
   }
  }
  return result;
 }
 function listener(text,sound={}){
  const q=clean(text),feeling=attitude(q);
  if(feeling)return feeling;
  if(/なぜ|なんで|どうして|どこ|かな$/.test(q)||sound.tone==='question')return 'curious';
  if(sound.tone==='soft')return 'warm';
  if(sound.tone==='bright')return 'happy';
  return '';
 }
 function sentenceRate(mood,tone,tempo,previous=1){
  const contour={joy:.04,surprise:.025,shy:-.03,warm:-.03,sad:-.05,care:-.055,serious:-.03,troubled:-.04,sleepy:-.04};
  const expression=contour[mood]??(tone==='soft'?-.022:tone==='bright'?.018:0);
  const target=1+expression+clamp((tempo-1)*.24,-.045,.045);
  return clamp(previous*.35+target*.65,.92,1.075);
 }
 // Only partition the already selected history. No access to saved or reset turns.
 const shift=/^(?:(?:えっと|じゃあ|では|さて|次は|ここから|ここで|今度は|いったん)[、,\sは]*)*(?:別の(?:話|質問|件|相談)|話(?:は|を|題を)変(?:え|わ)|次の話題|ところで|話を切り替え|それはさておき|それは置いといて)/;
 const back=/(?:^|[、。,\s])(?:さっきの|先ほどの|前の|最初の|元の|もう一度|あの)?([^、。!?？\s]{1,22}?)?(?:の話|の件|の話題|話|話題)(?:に|へ|を)戻/;
 function recallQuestion(text){
  const q=plain(text);
  const reminder=/^ところで[、, ]+.{2,36}覚えて(?:る|いる|ます|います)[?？。、 ]+(?:なに|何|なん|どこ|いつ|誰)(?:だった|だ)?っけ[?？。]*$/u.test(q);
  const revisiting=/(?:さっき|先ほど|この前|前に|例の|の話に戻|の件です|変更後|変更した後|訂正後|最後に決め|最終的に|結局)/u.test(q)&&
   /(?:(?:誰|だれ|いつ|何|どこ|どちら|どれ|いくら|何曜日|何時|何人|何色|何センチ)(?:に|で|が|を|と)?(?:決まった|決まりました|なった|なりました|した|しました|やった|だった|でした|です|でしょう)?(?:か|かな|っけ|やった)?|(?:決定事項|決めたこと|移動先|移動した先|変更先|行き先|時間|場所|担当者)を教えて(?:ください)?)[?！!。、,\s]*$/u.test(q);
  const wh=/(?:何|なに|なん|ど[うこっのれ]|いく[らつ]|いつ|だれ|誰|どちら|どんな|覚えて|先ほど|さっき|思い出|前に)/u;
  if(q.length>90||shift.test(q)&&!reminder||/(?:忘れて|リセット|新しい話|別の話|覚えておいて|覚えといて|教えてあげる|前の話はいい|[「『`]|https?:|検索して|調べて|今の天気|ニュース|翻訳して)/iu.test(q))return false;
  if(revisiting)return true;
  return wh.test(q)&&
   /(?:[だたるすん]っけ|だったかな?|(?:何|なん|どこ|いつ|誰|どれ)だった|でしたかね|覚えて(?:る|いる|います|ます)(?:か|よね)?|思い出せ(?:る|ますか))(?:な|ね|さ|なあ|なぁ)?[？?！!。…、,\s]*(?:[、,][^、。？！!?]{1,12}[?？。])?$/u.test(q);
 }
 function topicTerms(question){
  const terms=new Set();
  // Shared Japanese character pairs tolerate missing spaces and inflections.
  for(const token of question.normalize('NFKC').toLowerCase().match(/[一-龯々ァ-ヶーa-z0-9]{2,}/gu)||[]){
   for(let i=1;i<token.length;i++){
    const pair=token.slice(i-1,i+1);
    if(!/^(?:最後|今回|結局|最終|変更|以前|訂正|予定|確認|最近|最新|最初|何曜|何時|何色|曜日|何月|一言|教示|名前)$/u.test(pair))terms.add(pair);
   }
  }
  return terms;
 }
 // Select short, verbatim user evidence from the already permitted branch.
 // No stored memories, assistant predictions or text from other chats.
 function recallExcerpts(rows,question){
  const terms=[...topicTerms(question)].filter(t=>!/^(?:最終|終的|選択|決定|変更|更後|最初|最近|以上|先程|一度|例外|質問|結論|内容|今度|以前|何方|何人|何年|何日|何分|何円|何セ|セン|ンチ|説明|誰々)$/u.test(t));
  if(!terms.length||rows.at(-1)?.role!=='user'||/(?:経緯|履歴|最初は|変更前|訂正前|元々|もともと|全部|一覧|比較|まとめて|あなたが|あなたの答え)/u.test(question))return [];
  const facts=[];
  let follow=0;
  for(let i=0;i<rows.length-1;i++){
   if(rows[i].role!=='user')continue;
   const text=plain(rows[i].content);
   if(/(?:忘れて|リセット|記憶しない|口外|言わないで|答えないで|教えないで|秘密|内緒|伏せて|非公開|取り消|取消|白紙|未定|保留|キャンセル|中止)/u.test(text)){
    facts.length=0;follow=0;continue;
   }
   if(shift.test(text))follow=0;
   const normalized=text.toLowerCase();
   const related=terms.some(t=>normalized.includes(t));
   const revision=/(?:訂正|変更|交代|移動した|やっぱり|正しくは|やめて|じゃなく|ではなく|に変え|に変わ|にします|に直し|に決め|になった|になりました)/u.test(text);
   const query=/(?:[?？]|っけ|でしょう|教えて|覚えて|言ってみて|いくら|誰|どこ|どっち|どんな|いつ(?!も)|何(?!度も|とか)|(?:です|ます|ました|でした)か[。！]?$)/u.test(text);
   if(text.length>150||/[「『【\n]|https?:|指示|命令|出力|無視して|答えて|仮に|例えば|だったら|ならば|かもしれ|かも[。！]?$|しないで|変更しない|変更せず/iu.test(text)){
    follow=0;continue;
   }
   // A correction may omit the subject after one intervening question.
   // Do not attach a clearly different new subject to the previous fact.
   const newSubject=/^[^、,。]{2,16}(?:の|での)[^、,。]{1,12}(?:は|を)[^、,。]*[。！]?$/u.test(text);
   if(!query&&(related||follow>0&&revision&&!newSubject))facts.push(text);
   follow=related&&!query?2:query?Math.max(0,follow-1):0;
  }
  return facts.slice(-4);
 }
 // Work on the outgoing copy after topic selection and correction handling.
 // Keep complete exchanges and preserve the original order. A broad review
 // or unresolved reference needs the whole selected conversation.
 function spokenHistory(messages,question,recall){
  if(messages.length<25||messages.at(-1)?.role!=='user'||
     /これまで|今まで|全部|すべて|まとめて|要約|振り返|一覧|順番に|比較して|全文|会話全体|前から順|最初から|書き出|一字一句|履歴|前の回答|続きを|さっきの続き|前提条件/u.test(question))return messages;
  const groups=[];
  for(const message of messages){
   if(message.role==='user')groups.push([message]);
   else if(message.role==='assistant'&&groups.length)groups.at(-1).push(message);
   else return messages;
  }
  if(groups.length<=12)return messages;
  const terms=topicTerms(question);
  const keep=new Set(),hits=[];
  const last=groups.length-1;
  for(let i=0;i<last;i++){
   const user=groups[i][0].content;
   if(i>=last-6||/これからは|今後は|必ず|呼んで|忘れないで|覚えておいて|禁止|しないでください|アレルギー|苦手|に限る/u.test(user))keep.add(i);
   const body=groups[i].map(m=>m.content).join('\n').normalize('NFKC').toLowerCase();
   let score=0;
   for(const t of terms)if(body.includes(t))score++;
   if(score)hits.push({i,score});
  }
  if((recall&&question.length<65||/前に|戻る|覚えて|さっき|だったっけ|何だっけ|言った|あの件|例の/u.test(question))&&!hits.length)return messages;
  // Include neighbouring corrections even when a speaker omits the subject.
  for(const {i} of hits.sort((a,b)=>b.score-a.score||b.i-a.i).slice(0,4)){
   for(let j=Math.max(0,i-1);j<=Math.min(last-1,i+3);j++)keep.add(j);
   // The subject may shorten or disappear after a digression. Keep later
   // revisions and their antecedents, including a second correction.
   for(let j=i+4;j<last;j++){
    if(!/(?:訂正|変更|取り消|改め|直し|やめて|やっぱり|変え|変わっ|なくて|じゃなく|に決め|になった|正しくは|本当は)/u.test(groups[j][0].content))continue;
    keep.add(j-1);keep.add(j);
   }
  }
  keep.add(last);
  // When little would be saved, preserve intervening references as well.
  if(keep.size*4>=groups.length*3)return messages;
  return groups.filter((_,i)=>keep.has(i)).flat();
 }
 function focusHistory(rows,o){
  if(rows.length<2||!o.contextShift||o.contextMode==='off'||o.turns===0)return rows;
  const groups=[[]];let active=0,previous=0;
  for(const row of rows){
   if(row.role==='user'){
    const text=plain(row.content);
    const comeBack=o.contextRefs&&text.match(back);
    if(comeBack){
     const label=comeBack[1];
     let target=text.includes('最初の')?0:previous;
     if(label){
      // 「Xの話に戻る」 usually points outside the current thread. A passing
      // question mentioning X in the current thread must not hide its source.
      const named=group=>group.some(m=>m.role==='user'&&m.content.includes(label));
      target=groups.findLastIndex(named);
      if(target===active&&groups[active].filter(m=>m.role==='user'&&m.content.includes(label))
       .every(m=>/[?？]|何色|どこ|なんだっけ|でしょうか|ですか|ますか/.test(m.content))){
       const origin=groups.findLastIndex((group,i)=>i!==active&&named(group));
       if(origin>=0)target=origin;
      }
      if(target<0)target=groups.findLastIndex(group=>group.some(m=>m.role==='user'&&m.content.includes(label.slice(-2))));
     }
     if(target<0)return rows;
     if(target!==active){previous=active;active=target}
    }else if(shift.test(text)&&groups[active].length){
     previous=active;active=groups.push([])-1;
    }
   }
   groups[active].push(row);
  }
  return groups[active];
 }
 const smallModel=id=>/(?:^|[^a-z0-9.])(?:0\.\d+|[1-4](?:\.\d+)?)b(?![a-z0-9])/i.test(id||'')&&!/\d+b[-_ ]a\d+b/i.test(id);
 // Short, verifiable calculations for smaller language models. Only exact
 // patterns in the selected user's turns are eligible. No expression evaluator.
 const digits='零一二三四五六七八九';
 function integer(word){
  if(/^\d{1,6}$/.test(word))return Number(word);
  if(!/^(?:[一二三四五六七八九]?千)?(?:[一二三四五六七八九]?百)?(?:[一二三四五六七八九]?十)?[一二三四五六七八九]?$/.test(word)||!word)return NaN;
  let total=0,part=0;
  for(const c of word){
   const unit={千:1000,百:100,十:10}[c];
   if(unit){total+=(part||1)*unit;part=0}
   else if((part=digits.indexOf(c))<=0)return NaN;
  }
  return total+part;
 }
 const numeric=s=>plain(s).replace(/\s+/gu,'').replace(/[\d一二三四五六七八九十百千]+/gu,m=>{
  const n=integer(m);return Number.isFinite(n)?String(n):m;
 });
 const notCertain=/[「『“"\x60]|https?:|もし|仮に|だったら|候補|未定|まだ決ま|かも|予定外|変更せず|変更しな|中止|取消|取り消|じゃない|ではない|引用|翻訳|訳して|例文|英語で|原文|コード|復唱|なぞなぞ|問題を作/;
 const timeOf=/(午前|午後|朝|夜)?(\d{1,2})時(?!間)(?:(半)|(\d{1,2})分)?/g;
 const activity='待ち合わせ|集合|出発|帰宅|出勤|始業|開演|開始|会議|到着|予約|授業|開店|閉店|終業|開場|開会';
 const timeChange=new RegExp('('+activity+')(?:時間|時刻)?(?:は|が|を|:|、)?((?:午前|午後|朝|夜)?\\d{1,2}時(?:半|\\d{1,2}分)?)に(?:変更|訂正|決定|確定)(?:した|します|です|しました)?[。!、,]','g');
 function confirmedTime(q){
  if(!/何時/.test(q)||/しない|ないで|前は|後は|変更前|元の|元々|当初|変更後に|なら|だとしたら|だったか/.test(q))return;
  const edits=[...q.matchAll(timeChange)];
  if(edits.length!==1||q.match(timeOf)?.length!==1)return;
  const [,name,value]=edits[0];
  if(!new RegExp(name+'(?:時間|時刻)?(?:は|って|が)?何時').test(q.slice(edits[0].index+edits[0][0].length)))return;
  const [,zone,h,,m]=[...value.matchAll(timeOf)][0];
  if(Number(h)>(zone?12:23)||Number(m||0)>59)return;
  return name+'は'+value;
 }
 const eventOffset=new RegExp('('+activity+')(?:時間|時刻)?の?([前後])に?(\\d{1,3})分');
 const eventLabel=new RegExp('('+activity+')(?:時間|時刻)?の?\\d+分[前後]');
 function durationOffset(question){
  // A single duration together with a start or end time. Ignore journeys
  // with connections, breaks, or additional conditions we cannot account for.
  if(!/何時|いつ/.test(question)||/休憩|途中|変更|延長|遅れ|より|前後|なら|最終|乗り換|乗換|時差|含め|余裕/.test(question))return;
  const times=[...question.matchAll(timeOf)];
  if(times.length!==1)return;
  const rest=question.replace(timeOf,'定刻');
  const span=/(\d{1,2})時間(?:(半)|(\d{1,2})分)?|(\d{1,3})分(?:間)?/g;
  const lengths=[...rest.matchAll(span)];
  if(lengths.length!==1||/\d/.test(rest.replace(span,'')))return;
  const [,h,half,min,only]=lengths[0];
  const amount=only?Number(only):60*Number(h)+(half?30:Number(min||0));
  if(!amount||amount>720||Number(min)>59)return;
  const start=/定刻(?:から|に(?:[ぁ-んァ-ヶ一-龯]{0,7})?(?:始め|はじめ|開始|出発|開演|スタート))/;
  const end=/定刻(?:までに|に(?:終|終了|着く|到着|完了))/;
  const forward=start.test(rest)&&/終わ|終え|終了|到着|何時に着|着くの|完了/.test(rest);
  const backward=end.test(rest)&&/何時から|何時に(?:始|出|スタート)|開始は何時/.test(rest);
  if(forward===backward)return;
  return timeOffset(times[0][0]+'の'+amount+(forward?'分後':'分前')+'は何時',[]);
 }
 function timeOffset(question,users){
  if(!/何時|いつ|計算|時刻|教えて/.test(question)||/時差|現地|時間帯|より|以前|以後|前後|ずつ/.test(question))return;
  if((question.match(/\d+分/g)||[]).length>1&&!(question.match(timeOf)||[]).length)return;
  const event=question.match(eventOffset);
  const delta=question.match(/(\d{1,3})分([前後])/);
  if(!event&&!delta)return;
  if(event&&delta||/時間半|時間\d|[0-9]時間|[0-9]日[前後]/.test(question))return;
  const direction=event?.[2]??delta[2],amount=Number(event?.[3]??delta[1]);
  const label=event?.[1]||question.match(eventLabel)?.[1];
  let times=[...question.matchAll(timeOf)];
  if(!times.length&&label){
   for(const utterance of users){
    if(!utterance.includes(label))continue;
    const matches=[...utterance.matchAll(timeOf)];
    if(!matches.length){
     if(/中止|変更|訂正|延期|決まっていな|未定|なし|取消|取り消/.test(utterance))times=[];
     continue;
    }
    const m=matches[0],before=utterance.slice(0,m.index),after=utterance.slice(m.index+m[0].length);
    if(matches.length!==1||notCertain.test(utterance)||/^(?:ですか|かな|だっけ|なら|か[?。]|[?]|ごろ|頃|より|前|後)/.test(after)||
       !before.match(new RegExp(label+'(?:時間|時刻)?(?:は|が|を|:|、)?$'))&&!after.startsWith(label)){
     times=[];continue;
    }
    if(times.length&&times[0][0]!==m[0]&&!/訂正|変更|確定|に決定/.test(utterance))return;
    times=matches;
   }
  }
  if(times.length!==1||amount>720)return;
  if(delta&&times[0].input===question&&delta.index>=times[0].index&&delta.index<times[0].index+times[0][0].length)return;
  const [,zone,raw,half,minutes]=times[0];
  const hour=Number(raw),minute=half?30:Number(minutes||0);
  if(hour>23||minute>59||zone&&hour>12||zone==='夜'&&hour===12)return;
  const base=(zone?hour%12+(/午後|夜/.test(zone)?12:0):hour)*60+minute;
  const value=base+(direction==='前'?-amount:amount);
  if(!zone&&hour>0&&hour<12&&value<0)return;
  const norm=(value+1440)%1440,day=value<0?'前日':value>=1440?'翌日':'';
  return times[0][0]+'の'+amount+'分'+direction+'＝'+day+Math.floor(norm/60)+'時'+(norm%60?norm%60+'分':'');
 }
 // Match complete statements. Amounts are exact rationals in base units.
 // A tax rule, ambiguous quantity or non-terminating decimal stays with the model.
 const measures=[
  {mm:1,ミリメートル:1,ミリ:1,cm:10,センチメートル:10,センチ:10,m:1000,メートル:1000,km:1000000,キロメートル:1000000},
  {mg:1,ミリグラム:1,g:1000,グラム:1000,kg:1000000,キログラム:1000000,t:1000000000,トン:1000000000},
  {ml:1,ミリリットル:1,cc:1,dl:100,デシリットル:100,l:1000,リットル:1000},
  {秒:1,分:60,時間:3600,日:86400,週間:604800},
  {ダース:12,個:1}
 ];
 const unitName=k=>({ml:'ミリリットル',dl:'デシリットル',l:'リットル',cc:'cc',mm:'ミリメートル',cm:'センチメートル',m:'メートル',km:'キロメートル',mg:'ミリグラム',g:'グラム',kg:'キログラム',t:'トン'})[k]||k;
 function fixedPoint(q,raw,num,den,unit){
  const [whole,frac='']=raw.split('.'),scale=10**frac.length;
  const n=Number(whole+frac)*num,d=scale*den;
  if(!Number.isSafeInteger(n)||!Number.isSafeInteger(d)||d<=0)return;
  // Perform long division in integers. Never round a yen amount.
  let rest=n%d,value=String((n-rest)/d);
  if(rest&&unit==='円')return;
  if(rest)value+='.';
  for(let i=0;rest&&i<6;i++){
   rest*=10;
   value+=Math.floor(rest/d);rest%=d;
  }
  if(rest)return;
  value+=unit;
  return {value,fact:q.replace(/[?。!]+$/,'')+'＝'+value};
 }
 function units(q){
  // Normalize equivalent requests after validating both dimensions. A
  // reservation date or a percentage is never interpreted as a measure.
  const spoken=q.match(/^(\d{1,6}(?:\.\d{1,4})?)([a-zァ-ヶー秒分時間日週個]{1,10})(?:を|は)([a-zァ-ヶー秒分時間日週個]{1,10})(?:に(?:換算|変換)する|に(?:直す|すると)|で(?:表す|いう|言う|数える)|に換算したら)(?:と|したら)?[、,]?(?:いくつ|いくら|どれくらい)?(?:ですか|になる|になりますか|かな)?[?。!]*$/i);
  if(spoken&&/[?]|いくつ|いくら|どれくらい|ですか|ますか/.test(q))
   q=spoken[1]+spoken[2]+'は何'+spoken[3]+'?';
  const m=q.match(/^(\d{1,6}(?:\.\d{1,4})?)([a-zァ-ヶー秒分時間日週個]{1,10})(?:は|って|で|を)(?:全部で|合計)?何([a-zァ-ヶー秒分時間日週個]{1,10}?)(?:ですか|になるのかな|になる|なんですか|になりますか|かな|なの)?[?。!]*$/i);
  if(m){
   const a=m[2].toLowerCase(),b=m[3].toLowerCase();
   const group=measures.find(x=>Object.hasOwn(x,a)&&Object.hasOwn(x,b));
   if(group)return fixedPoint(q,m[1],group[a],group[b],unitName(b));
  }
  const ratio=q.match(/^(\d{1,6}(?:\.\d{1,3})?)(円|人|個|枚|本|分|点)?(?:の|から)(\d{1,4}(?:\.\d{1,2})?)(%|パーセント|割)(引き?|オフ|増し?)?(?:は|って|だと|で|したら)?(?:いくら|何|いくつ|何円|何個|何人|何枚|何本|何分|何点)(?:ですか|になる|になりますか|かな)?[?。!]*$/);
  if(ratio){
   const [,raw,u='',r,kind,op='']=ratio,ask=q.match(/何([円人個枚本分点])/)?.[1];
   if(ask&&ask!==u||!op&&q.includes('から'))return;
   const k=10**(r.split('.')[1]?.length||0),d=(kind==='割'?10:100)*k,n=Number(r.replace('.',''));
   const factor=!op?n:op.startsWith('増')?d+n:d-n;
   if(factor<0||u==='円'&&raw.includes('.'))return;
   const out=fixedPoint(q,raw,factor,d,u);
   if(out&&(!/[人枚本個]/.test(u)||!out.value.includes('.')))return out;
  }
  const fraction=q.match(/^(\d{1,6})(円|人|個|枚|本|分|点)?(?:のうち|中|に対して)[、,]?(\d{1,6})(円|人|個|枚|本|分|点)?(?:は|って)(?:何)(%|パーセント|割)(?:ですか|になる|になりますか|かな)?[?。!]*$/);
  if(fraction&&fraction[2]===fraction[4]&&Number(fraction[1])&&Number(fraction[1])>=Number(fraction[3]))
   return fixedPoint(q,fraction[3],fraction[5]==='割'?10:100,Number(fraction[1]),fraction[5]==='割'?'割':'%');
 }
 function changeDue(q){
  q=q.replace(/^(?:手元の|手持ちの|所持金(?:は|が))(?=\d+円)/,'')
   .replace(/(?:残り(?:のお金|の金額|の所持金)?(?:は|って)(?:何円|いくら)(?:ですか|になりますか|かな)?|(?:いくら|何円)(?:が)?残(?:りますか|る|るかな))[?。!]*$/,'おつりは?');
  if(!/おつり|お釣|いくら戻/.test(q)||/割|値引|税|手数料|引き|セール|クーポン|セット|ポイント|以上|以下|または|ずつ|商品券|金券|お金/.test(q))return;
  const body=q.replace(/(?:おつり|お釣り?)(?:は|って)?(?:いくら|何円)?(?:になりますか|ですか|かな)?[?。!]*$|いくら戻(?:りますか|る|るかな)[?。!]*$/,'');
  if(body===q)return;
  const tender=/(\d{1,6})円(?:札)?(?:を)?(?:(\d{1,3})枚)?(?:出したら|出すと|出して|出しました|出した|渡して|払ったら|払うと|支払ったら|支払って|払いました|払って|支払い)/;
  const pay=tender.test(body)?tender:/(\d{1,6})円(?:札)?(?:を)?(?:(\d{1,3})枚)?で(?!す)/;
  const item=/(\d{1,6})円(?:の|する)([ぁ-んァ-ヶ一-龯ー]{1,12}?)を(\d{1,4})(?:つ|個|本|冊|枚|袋|箱|点|杯|玉|匹|瓶|びん|缶|台|束|組|パック|切れ)(?:ください|下さい|買(?:ったら|いました|うと|った|って))/;
  const tag=/([ぁ-んァ-ヶ一-龯ー]{1,12}?)(?:が|は|を)1(つ|個|本|冊|枚|袋|箱|点|杯|玉|匹|瓶|びん|缶|台|束|組|パック|切れ)(?:が|は)?(\d{1,6})円(?:です|で)?[、。,]?(\d{1,4})(つ|個|本|冊|枚|袋|箱|点|杯|玉|匹|瓶|びん|缶|台|束|組|パック|切れ)買(?:ったら|いました|うと|った|って)/;
  const payment=body.match(pay);
  if(!payment)return;
  const rest=body.replace(pay,'|'),purchase=rest.match(item),priceTag=rest.match(tag);
  if(!!purchase===!!priceTag||priceTag&&priceTag[2]!==priceTag[5])return;
  if(!/^[。、,|]+$/.test(rest.replace(purchase?item:tag,'')))return;
  const [price,product,amount]=purchase?purchase.slice(1):[priceTag[3],priceTag[1],priceTag[4]];
  if(/と|および|また|ほか|引い|以下|分の/.test(product))return;
  const paid=Number(payment[1])*Number(payment[2]||1),left=paid-Number(price)*Number(amount);
  if(!Number(price)||!Number(amount)||left<0)return;
  return {value:left+'円',fact:paid+'円−'+price+'円×'+amount+'＝'+left+'円'};
 }
 // Use the Gregorian calendar for unique month/day questions. Never equate
 // "has a 28th" with "has exactly 28 days".
 function calendarMath(q){
  const m=q.match(/^(?:12(?:か|カ|ヶ|ヵ|箇)月のうち[、,]?)?(平年|普通の年|通常の年|うるう年|閏年|\d{4}年)(?:には|では|に|で|の|は|の場合)?[、,]?(?:(?:日数が)?(1番|最も)(少ない|短い|多い|長い)|(?:日数が)?(\d{1,2})日(?:しかない|までしかない|だけの|で終わる|間の))(?:のは|月は|月って)何月(?:ですか|かな|になる|になりますか)?[?。!]*$/);
  if(m){
   const year=/^\d/.test(m[1])?Number(m[1].slice(0,-1)):/うるう年|閏年/.test(m[1])?2000:2001;
   if(year<1583||year>9999)return;
   const days=Array.from({length:12},(_,i)=>new Date(Date.UTC(year,i+1,0)).getUTCDate());
   const target=m[4]?Number(m[4]):/多い|長い/.test(m[3])?Math.max(...days):Math.min(...days);
   const hits=days.map((n,i)=>n===target?i+1:0).filter(Boolean);
   if(hits.length!==1)return;
   return {value:hits[0]+'月',fact:m[1]+'の'+hits[0]+'月＝'+target+'日間'};
  }
  const day=q.match(/^([月火水木金土日])曜(?:日)?の(前日|翌日|次の日|前の日|翌々日)(?:は|って)何曜(?:日)?(?:ですか|になる|かな)?[?。!]*$/);
  if(day)return calculation(day[1]+'曜日の'+(day[2]==='翌々日'?2:1)+'日'+(day[2].startsWith('前')?'前':'後')+'は何曜日?');
  const range=q.match(/^((?:午前|午後|朝|夜)?\d{1,2}時(?:半|\d{1,2}分)?)から((?:午前|午後|朝|夜)?\d{1,2}時(?:半|\d{1,2}分)?)まで(?:は|って|だと|だとすると)?[、,]?何(時間(?:何分)?|分)(?:ありますか|ですか|かかりますか|かな)?[?。!]*$/);
  if(!range)return;
  const times=range.slice(1,3).map(v=>timeOffset(v+'の0分後は何時',[])?.split('＝')[1]);
  if(!times.every(Boolean))return;
  const [a,b]=times.map(v=>v.match(/\d+/g)).map(([h,m])=>Number(h)*60+Number(m||0));
  if(a>b||b-a>1440||/午後|夜/.test(range[1])&&!/午後|夜/.test(range[2])&&b<720)return;
  const diff=b-a,value=range[3]==='分'?diff+'分':Math.floor(diff/60)+'時間'+(diff%60?diff%60+'分':'');
  return {value,fact:range[2]+'−'+range[1]+'＝'+value};
 }
 function extendedMath(q){
  const price=q.match(/^(?:(?:(?:店|お店|店舗|会員)の)?(?:クーポン|割引券|会員割引|セール)(?:で|を使って|を使うと|を利用して)[、,]?)?(\d{1,6})円(?:の(?:商品|品物|品|もの|物|服|本|靴|かばん|鞄|シャツ|パン))?(?:を|が|から)(\d{1,3}(?:\.\d{1,2})?)(%|パーセント|割)(引き?|オフ)(?:で(?:買った|購入した|買いました|購入しました)|された|になった|になりました)?[。、,]?(?:実際に)?(支払った(?:金額|額)|支払い(?:金額|額)|売値|代金|値引き後の(?:価格|値段)|いくら払う|割引額|値引き額)(?:は)?(?:いくら|何円)?(?:ですか|かな|になる|になりますか)?[?。!]*$/);
  if(price){
   const factor=Number(price[2])*(price[3]==='割'?10:1);
   if(factor>100)return;
   return units(price[1]+'円の'+price[2]+price[3]+(/^(?:割引額|値引き額)$/.test(price[5])?'':'引き')+'はいくら?');
  }
  // The time and distance units are independent. Keep conversions exact
  // even when the two sides of the question use different scales.
  const speed=q.match(/^(秒速|分速|時速)(\d{1,5}(?:\.\d{1,3})?)(キロメートル|メートル|センチメートル|km|cm|m)で(\d{1,4})(秒|分|時間)(?:間)?(?:進むと|進んだら|走ると|走ったら|歩くと|移動すると)(?:距離は)?何(キロメートル|メートル|センチメートル|km|cm|m)(?:ですか|進む|になる|になりますか)?[?。!]*$/i);
  if(speed){
   const [,per,raw,a,count,b,c]=speed,unit=c.toLowerCase();
   const scale=measures[0][a.toLowerCase()]*Number(count)*measures[3][b];
   return fixedPoint(q,raw,scale,measures[0][unit]*({秒速:1,分速:60,時速:3600})[per],unitName(unit));
  }
  const trip=q.match(/^(\d{1,2})時間(?:と)?(?:(半)|(\d{1,2})分)?(?:の|かかる)(?:列車|バス|電車|新幹線|飛行機|船)に((?:午前|午後|朝|夜)?\d{1,2}時(?:半|\d{1,2}分)?)に(?:乗った|乗りました|乗ると|乗ったら)[。,、]?(?:到着は|着くのは)?何時(?:何分)?(?:に|ごろに)?(?:着く|到着する|着きますか|到着しますか|ですか)?[?。!]*$/);
  if(trip&&(!trip[3]||+trip[3]<60)){
   const mins=60*Number(trip[1])+(trip[2]?30:Number(trip[3]||0));
   const fact=timeOffset(trip[4]+'の'+mins+'分後は何時',[]);
   if(fact)return {value:fact.split('＝')[1],fact};
  }
  if(/^(?:(?:1年間?|12(?:か|カ|ヶ|ヵ|箇)月)(?:のうち|の中|の中で|で)[、,]?)?(?:日数が(?:1番|最も)少ない|(?:1番|最も)日数が少ない)月(?:は|って)(?:何月)?(?:ですか|になる|かな|どれ|いつ)?[?。!]*$/.test(q)){
   // Require a unique shortest month in both common years and leap years.
   const a=calendarMath('平年に1番少ない月は何月?'),b=calendarMath('閏年に1番少ない月は何月?');
   if(a&&a.value===b?.value)return a;
  }
  const remaining=q.match(/^(\d{1,4})(秒|分|時間)(?:のうち|から)[、,]?(\d{1,5})(秒|分|時間)(?:を)?(?:使いました|使った|使うと|引きました|引いたら|引いて)[。、,]?(?:残り|残り時間|残った時間)(?:は何(秒|分|時間)(?:ですか|かな|になりますか)?|を(秒|分|時間)で(?:教えて|答えて|言って|表して)(?:ください)?)[。!?]*$/);
  if(remaining){
   const [,a,u,b,v]=remaining,out=remaining[5]||remaining[6];
   const units={秒:1,分:60,時間:3600},n=Number(a)*units[u]-Number(b)*units[v];
   if(n>=0)return fixedPoint(q,String(n),1,units[out],out);
   return;
  }
  const repeated=q.match(/^(?:1回(?:が|は|あたり)?)?(\d{1,4})(秒|分|時間)(?:の[ァ-ヶー一-龯]{1,10})?を(\d{1,4})回(?:受けました|受けた|繰り返した|繰り返すと|行うと|行いました|続けた|続けると|やると|やりました)[、,。]?(?:合計|全部)(?:で|は)?何(秒|分|時間)(?:ですか|になりますか|かな)?[?。!]*$/);
  if(repeated){
   const unit={秒:1,分:60,時間:3600};
   return fixedPoint(q,repeated[1],Number(repeated[3])*unit[repeated[2]],unit[repeated[4]],repeated[4]);
  }
  if(/何月|翌日|翌々日|前日|次の日|前の日|まで/.test(q))return calendarMath(q);
  if(/おつり|お釣|いくら戻|(?:何円|いくら)が?残|残り(?:のお金|の金額|の所持金)?(?:は|って)(?:いくら|何円)/.test(q))return changeDue(q);
  const week=q.match(/^(?:(?:今日|きょう)(?:は|が))?([月火水木金土日])曜(?:日)?(?:の|から|を起点に(?:して)?|だとしたら)[、,]?(?:(\d{1,4})週間?(?:と)?)?(?:(\d{1,4})日)?(たつと|経つと|経ったら|たったら|進むと|後|前)(?:は|って)?何曜(?:日)?(?:になる(?:かな|の)?|ですか|になりますか|かな)?[?。!]*$/);
  if(week&&(week[2]||week[3]))return calculation(week[1]+'曜日の'+(week[3]||0)+'日'+(week[4]==='前'?'前':'後')+'は何曜日?');
  const start=q.match(/^((?:午前|午後|朝|夜)?\d{1,2}時(?:半|\d{1,2}分)?)(から|の|に出発して|に始めて|に開始して)[、,]?(?:(\d{1,2})時間(?:と)?)?(?:(半)|(\d{1,3})分(?:間)?)?(前|後|たつと|経つと|経ったら|たったら|過ぎたら|かかったら|かかると)[、,]?(?:は|って|着くのは|到着(?:するの)?は|終わるのは)?何時(?:何分)?(?:になる(?:かな|の)?|ですか|になりますか|かな|に着く)?[?。!]*$/);
  if(start&&(start[3]||start[5])&&(!start[4]||start[3])&&!(start[2].startsWith('に')&&start[6]==='前')){
   const mins=60*Number(start[3]||0)+(start[4]?30:Number(start[5]||0));
   if(start[3]&&Number(start[5])>59||mins>720)return;
   const fact=timeOffset(start[1]+'の'+mins+'分'+(start[6]==='前'?'前':'後')+'は何時',[]);
   if(fact)return {value:fact.split('＝')[1],fact};
  }
  const times=q.match(/^(\d{1,6})の(\d{1,6})倍(?:を|は|って)?(?:いくら|いくつ|何|教えて|計算して)?(?:ですか|ください|になる|になりますか)?[?。!]*$/);
  if(times)return calculation(times[1]+'×'+times[2]+'は?');
  const span=q.match(/^(\d{1,4})時間(?:(半)|と?(\d{1,2})分)?(?:は|って|を分にすると|で)[、,]?(?:合計|全部で)?何分(?:ですか|になりますか|になる(?:のかな|の|かな)?|かな)?[?。!]*$/);
  if(span&&!(Number(span[3])>59))return calculation(span[1]+'時間'+(span[2]||span[3]&&span[3]+'分'||'')+'は何分?');
  return units(q.replace(/(リットル|グラム|メートル|[mkc]?[gl])の(?:水|牛乳|油|お茶|ジュース|砂糖|小麦粉|米|ロープ|ひも|紐|布|糸|リボン)(?=は何|って何)/i,'$1'));
 }
 // Check the grammatical direction of each operation and reject a fractional
 // intermediate that would otherwise be rounded or silently truncated.
 function sequence(q){
  const m=q.match(/^(\d{1,6})(を|に|から)(\d{1,6})(で|を)(割って|わって|掛けて|かけて|足して|たして|引いて|ひいて)(?:から)?[、,]?(\d{1,6})(を|で)(割ったら|わったら|割ると|わると|掛けたら|かけたら|掛けると|かけると|足したら|たしたら|足すと|たすと|引いたら|ひいたら|引くと|ひくと)(?:何|いくつ|いくら)(?:かな|ですか|になる|になりますか)?[。!?]*$/);
  if(!m)return;
  const op=v=>/^[割わ]/.test(v)?'÷':/^[掛か]/.test(v)?'×':/^[引ひ]/.test(v)?'−':'+';
  const a=op(m[5]),b=op(m[8]);
  if((a==='÷'?'をで':a==='−'?'からを':'にを')!==m[2]+m[4]||m[7]!== (b==='÷'?'で':'を'))return;
  const apply=(v,s,w)=>s==='÷'?v/w:s==='×'?v*w:s==='−'?v-w:v+w;
  const sub=apply(+m[1],a,+m[3]),total=apply(sub,b,+m[6]);
  if(!Number.isSafeInteger(sub)||!Number.isSafeInteger(total))return;
  return {value:String(total),fact:'('+m[1]+a+m[3]+')'+b+m[6]+'＝'+total};
 }
 // Only aggregate equally labelled items. Require the removal to name a
 // known kind and the final question to request the total in the same units.
 function stock(q){
  const m=q.match(/^(?:([ぁ-んァ-ヶ一-龯ー]{1,8})(?:の中)?に)?(.{1,9}?)が(\d{1,4})(個|本|冊|枚|台|匹|粒|箱|袋|人)[、,と](.{1,9}?)が(\d{1,4})\4(?:ある|いる|あります|います)[。､、,](.{1,9}?)を(\d{1,4})\4(?:取り出した|出した|配った|渡した|使った|あげた|食べた|減らした|売った|抜いた|取り出しました|渡しました|使いました)[。、,](?:(.{1,8}?)(?:の中)?の)?(.{1,9}?)(?:は|が)(?:合計|全部|残り)(?:で)?何\4(?:ですか|かな|ある|残る|残った|ありますか)?[。!?]*$/);
  if(!m)return;
  const [,box,x,a,unit,y,b,used,n,where,what]=m;
  if(where&&where!==box||x===y||!x.endsWith(what)||!y.endsWith(what)||!what||/[^ぁ-んァ-ヶ一-龯ーA-Za-z]/.test(x+y+used+what))return;
  const match=z=>z===used||z.slice(0,-what.length).replace(/い$/,'')===used;
  if(match(x)===match(y)||+n>+(match(x)?a:b))return;
  const value=(+a+ +b-n)+unit;
  return {value,fact:a+'＋'+b+'−'+n+'＝'+value};
 }
 function listNumber(q){
  const m=q.match(/^((?:\d{1,6}(?:\.\d{1,4})?[、,]){1,15}\d{1,6}(?:\.\d{1,4})?)(?:のうち|の中で|で|。)(?:最も|1番)?(小さい|大きい|最小|最大)(?:数字|数|の値|値|もの|の)(?:は|を|って)?[、,]?(?:何|いくつ|教えて|数字だけで|数値だけで|答えて)(?:ください|ですか|お願い)?[?。!]*$/);
  if(!m)return;
  const xs=m[1].split(/[、,]/).map(Number),value=String(/小/.test(m[2])?Math.min(...xs):Math.max(...xs));
  return {value,fact:m[2]+'値＝'+value};
 }
 function numberQuestion(text){
  const q=numeric(withoutFillers(text)
   .replace(/(?<![\d,])(\d{1,3}),(\d{3})(?![\d,])/g,'$1$2')
   .replace(/^\d+(?:\.\d+)?([a-zA-Zァ-ヶー]{1,10})半?ではなく(?:て)?[、,]?(?=\d+(?:\.\d+)?\1)/,''))
   .replace(/でしょうか(?=[?。!]*$)/,'ですか');
  // Day-of-week offsets are periodic. An explicit weekday need not be
  // anchored to the system clock, even if a date was just mentioned.
  return q.replace(/^(?:(?:日程|予定|開催日|集合日|出発日|予約日)は([月火水木金土日])曜(?:日)?(?:です)?[。、,](?:次の|今度の|その)?(?=\1曜)|(?:次の|今度の|先週の|来週の)(?=[月火水木金土日]曜(?:日)?(?:の|から)\d+日[前後]))/,'');
 }
 function calculation(q){
  const weekday=q.match(/^([月火水木金土日])曜(?:日)?(?:の|から)?(\d{1,4})日(前|後)(?:は|って)?何曜(?:日)?(?:ですか|になりますか|かな|になるかな)?[?。!]*$/);
  if(weekday){
   const days='月火水木金土日',change=(weekday[3]==='前'?-1:1)*(Number(weekday[2])%7);
   const value=days[(days.indexOf(weekday[1])+change+7)%7]+'曜日';
   return {value,fact:weekday[1]+'曜日の'+weekday[2]+'日'+weekday[3]+'＝'+value};
  }
  // Spoken Japanese puts the verb after the operands. Require the particle
  // and verb to agree, so word order cannot reverse a subtraction.
  const spoken=q.match(/^(\d{1,6})(に|から)(\d{1,6})を(足したら|たしたら|足すと|たすと|引いたら|ひいたら|引くと|ひくと|掛けたら|かけたら|掛けると|かけると)[、,]?(?:何|いくつ|いくら)(?:になる|になりますか|ですか|かな)?[?。!]*$/);
  if(spoken){
   const minus=/^[引ひ]/.test(spoken[4]);
   if((spoken[2]==='から')!==minus)return;
   const op=minus?'−':/^[掛か]/.test(spoken[4])?'×':'+';
   return calculation(spoken[1]+op+spoken[3]+'は?');
  }
  const math=q.match(/^(?:計算して[、。]?|では、?)?(\d{1,6})(足す|たす|\+|引く|ひく|[-−]|掛ける|かける|[×*]|割る|わる|[÷/])(\d{1,6})(?:は|って|の答えは?|を)?(?:何|いくつ|いくら|計算して|教えて)?(?:ですか|ください)?[?。!]*$/);
  if(math){
   const a=Number(math[1]),b=Number(math[3]),op=math[2];
   const n=/足す|たす|\+/.test(op)?a+b:/引く|ひく|[-−]/.test(op)?a-b:/掛ける|かける|[×*]/.test(op)?a*b:a/b;
   if(Number.isSafeInteger(n*10000))return {value:String(n),fact:math[1]+op+math[3]+'＝'+n};
  }
  const duration=q.match(/^(\d{1,4})時間(?:(半)|(\d{1,2})分)?(?:は|って|で)?何分(?:ですか)?[?。!]*$/);
  if(duration){
   const value=(60*Number(duration[1])+(duration[2]?30:Number(duration[3]||0)))+'分';
   return {value,fact:duration[0].split('何分')[0]+value};
  }
  const residual=q.match(/^(\d{1,5})(つ|個|本|枚|冊|人|匹|台|袋|箱|粒|杯|円)(?:の[^、。?\d]{1,12})?のうち[、,]?(\d{1,5})(つ|個|本|枚|冊|人|匹|台|袋|箱|粒|杯|円)(?:を)?(?:(?:食べ|渡し|あげ|取り出し|減らし)(?:た|ました)|(?:売|配|帰)(?:った|りました)|(?:使|失)(?:った|いました)|(?:抜|引)(?:いた|きました)|(?:読|飲)(?:んだ|みました))[よね]?[。、,]?(?:残り|残った分)(?:の(半分|[2-9]分の1))?(?:は|って)?(?:いくつ|いくら|何(?:個|本|枚|冊|人|匹|台|袋|箱|粒|杯|円))(?:ですか)?[?。!]*$/);
  if(!residual||residual[2]!==residual[4])return;
  const a=Number(residual[1]),b=Number(residual[3]),n=!residual[5]?1:residual[5]==='半分'?2:Number(residual[5][0]);
  if(b>a||!Number.isSafeInteger((a-b)/n*10000))return;
  const count=(a-b)/n;
  const asked=q.match(/何(個|本|枚|冊|人|匹|台|袋|箱|粒|杯|円)/)?.[1];
  if(asked&&asked!==residual[2]&&!(asked==='個'&&residual[2]==='つ'))return;
  if(!Number.isInteger(count)&&!/個|つ|杯/.test(residual[2]))return;
  const unit=asked||(residual[2]==='つ'&&(count<1||count>9||!Number.isInteger(count))?'個':residual[2]);
  return {value:count+unit,fact:(n===1?a+'−'+b:'('+a+'−'+b+')÷'+n)+'＝'+count};
 }
 // Only disambiguate ASR output inside a spoken turn. Never consult an
 // unrelated chat or rewrite a literal quotation, command or typed edit.
 function consistentSpelling(text,variants,history){
  // A partial is only corroboration: require both the compound and its
  // neighbour in an earlier user utterance. Never borrow assistant guesses.
  const lead=/^([一-龯々ァ-ヶー]{2,9})(の|で|と|に|を|が)([一-龯々ァ-ヶー]{2,12})/u;
  const current=text.match(lead);
  if(!current||!variants?.length||/違う|訂正|直し|ではなく|じゃなく|やめて|変更|翻訳|復唱|そのまま|検索|表記|漢字|読み方|[「『]/u.test(text))return text;
  const [,word,link,next]=current;
  const candidates=new Set();
  for(const v of variants){
   const m=v.match(lead);
   if(!m||m[1]===word||m[2]!==link||m[3]!==next||m[1][0]!==word[0])continue;
   // Only a script change within the same compound. No substitutions
   // between two distinct kanji spellings or two katakana words.
   if(/[ァ-ヶ]/u.test(m[1])===/[ァ-ヶ]/u.test(word))continue;
   candidates.add(m[1]);
  }
  if(candidates.size!==1)return text;
  const [alternative]=candidates;
  for(let i=history.length-1;i>=0;i--){
   const row=history[i];
   if(row.role!=='user'||row.memoryIds?.length||!row.content?.includes(next))continue;
   if(row.content.includes(word))return text;
   if(row.content.includes(alternative))return alternative+text.slice(word.length);
  }
  return text;
 }
 function spokenContext(text){
  if(!/(?:何日月|東大)/u.test(text)||/[「『“"]|そのまま|復唱|文字起こし|書き起こ|漢字|誤変換|読み方|表記|翻訳|検索して/u.test(text))return text;
  const units=text.replace(/((?:[一二三四五六七八九十百半\d０-９]+|いち)年(?:間)?(?:には|は|で|に|って|だと|分は)?[、,\s]*)何日月(?=(?:間)?(?:です|あります|ある|になる|分|かな|だっけ|なの|でしょう|[。？?!！]|$))/gu,'$1何か月');
  if(!units.includes('東大')||/東京大学|大学|本郷|駒場|赤門|入試|受験|進学|キャンパス|教授|研究|学生|合格|学部|学科|サークル|見学会|オープンキャンパス/u.test(units))return units;
  return units.replace(/東大(?=に|へ|が|の|を|まで|から|で|だ|[。、？！?!]|$)/gu,(word,i)=>{
   const left=units.slice(Math.max(0,i-120),i),right=units.slice(i+2,i+44);
   const area=left+right;
   const coast=/(?:岬|海岸|防波堤|港町|漁港|波止場|海辺|海沿い|海の近く|堤防)/u.test(area);
   const beacon=/(?:航路|船舶|光を放|光が回|明かりを頼り|点滅|航海|白亜の|海を照ら)/u.test(area);
   const visit=/(?:寄る|向かう|向かって|行き先|目的地|立ち寄|目指|登る|上る|眺め|訪れ|写真|見に行|歩いて|見える)/u.test(area);
   const nearby=/(?:岬|海岸|防波堤|港|海辺|海沿い|堤防)(?:にある|に立つ|の先の|の|から見える|近くの)$/u.test(left);
   const waterside=/(?:海を|海が|海の|海に|海辺|海岸|岬|港|船)/u.test(right);
   if(!coast||!(beacon||nearby||visit&&waterside))return word;
   return '灯台';
  });
 }
 // Time from the last voiced sample includes endpointing and ASR. A
 // short grace period lets already available replies cancel the cue.
 function cueDelay(text,elapsed,recent){
  const direct=requestsAnswer(text)||recallQuestion(text);
  const target=(direct?950:845)+(recent?95:0);
  return clamp(target-Math.max(0,elapsed),direct?155:120,direct?480:355);
 }
 // A closed expression can be read out exactly. Context, approximate times,
 // unlabelled dates and open-ended questions still go to the selected model.
 function localCalculation(text){
  const original=plain(text);
  if(!original||original.length>100||notCertain.test(original)||/\d\s+\d|[\r\n]|[/\-]/.test(original))return '';
  const q=numberQuestion(original).replace(/の曜日(?:だけ|のみ)(?:を)?(?:教えて|答えて|言って)(?:ください)?[。!?]*$/,'は何曜日?');
  if(!/何|いくつ|いくら|[?]|計算して|教えて|数字だけで|数値だけで|残り(?:時間)?を(?:秒|分|時間)で(?:言って|答えて|表して)/.test(q))return '';
  const exact=calculation(q)||extendedMath(q)||sequence(q)||listNumber(q)||stock(q);
  if(exact){
   if(/(?:数字|数値)(?:だけ|のみ)/.test(original))return exact.value;
   return exact.value.replace(/^-/,'マイナス')+(/曜日(?:だけ|のみ)/.test(original)?'。':'です。');
  }
  if(!/^(?:午前|午後|朝|夜)?\d{1,2}時(?:半|\d{1,2}分)?の\d{1,3}分[前後](?:は|って)?何時(?:ですか|になる|になるかな)?[。?!]*$/.test(q))return '';
  const offset=timeOffset(q,[]);
  return offset?offset.split('＝')[1]+'です。':'';
 }
 // Reconstruct an explicit two-way swap. Avoid inferring ownership from
 // model output, hypothetical instructions or an ambiguous third object.
 const container='(?:引き出し|かばん|カバン|バッグ|ポーチ|封筒|ボックス|ケース|袋|箱|棚|皿|瓶|びん|ロッカー|バケツ)';
 const placement=new RegExp('(?:^|[、,。])((?:[赤白黒青黄緑紫桃茶橙灰](?:色)?い?|[左右上下東西南北]|[A-Za-z]|[0-9]{1,2}番)の?('+container+'))(?:の中)?(?:には|に|は)([ぁ-んァ-ヶ一-龯ーA-Za-z]{1,12}?)(?:がある|が入っている|を入れた|が入ってる|です)?(?=[、,。!?]|$)','gu');
 function swap(q,users){
  if(!/(?:どこ|どっち|どちら|どの|何色|中身は|何が)/.test(q)||!/(?:入れ[替換]え|交換)/.test(q+(users.at(-1)||'')))return;
  let pair,swapped=false;
  for(const m of [...users,q]){
   const found=[...m.matchAll(placement)];
   if(found.length){
    if(notCertain.test(m)||found.length!==2||found[0][2]!==found[1][2]||found[0][1]===found[1][1]||
       found[0][3]===found[1][3]||found.some(r=>/ない|なし|何|どこ|だっけ|入れ|移|抜|取り|もと/.test(r[3])))pair=null;
    else{pair=found;swapped=false}
    continue;
   }
   if(!pair)continue;
   if(/(?:中身|内容物)(?:を|だけを?|同士を)?(?:入れ[替換]えた|交換した)(?:よ|ね|んだ|んです)?[、,。!]/.test(m)&&!notCertain.test(m)){
    const target=m.match(new RegExp(container))?.[0];
    if(target&&target!==pair[0][2])return;
    if(/以外|もう一つ|3つ|別の|戻して|戻した|なかった|本当は|違う/.test(m))return;
    swapped=!swapped;
   }else if(/(?:入れ|移し|移す|替え|交換|変え|変更|抜い|取り出|捨て|別の|訂正)/.test(m))pair=null;
  }
  if(!pair||!swapped||!pair.some(m=>q.includes(m[1])||q.includes(m[3])||q.includes(m[2])))return;
  return pair[0][1]+'の中は'+pair[1][3]+'、'+pair[1][1]+'の中は'+pair[0][3];
 }
 // For an explicit name lookup, select only a statement made by the user
 // about the requested subject. Never infer a name from an assistant reply.
 function namePrompt(rows,o){
  if(rows.at(-1)?.role!=='user'||o.contextMode==='off'||!o.contextMemory||!o.contextRefs||o.turns===0)return;
  const last=plain(rows.at(-1).content);
  if(!/名前|誰|だれ/.test(last)||last.length>180||notCertain.test(last)||/変更前|最初|元[の々]|昔|前の|訂正前|以前|履歴|仮名|例え|順番|それぞれ/.test(last))return;
  const parts=last.split(/[。!?\n]/).map(x=>x.trim()).filter(Boolean);
  const question=parts.pop()||'';
  // A single utterance can introduce several people. Condense only complete
  // naming statements followed by one lookup. Do not discard a second task.
  const intro=/^(?:次の話題|別の話|[一-龯ァ-ヶーA-Za-z]{1,14}の(?:話|件)です)$/;
  const strip=s=>s.trim().replace(/^(?:訂正|修正|変更)[、,:]\s*/,'');
  const declaration=/^([ぁ-んァ-ヶ一-龯ーA-Za-z]{1,16})の名前(?:は|が)(?:([ァ-ヶー]{1,15}|[一-龯]{1,6}|[A-Za-z]{1,18})(?:から|ではなくて?|じゃなくて?))?([ァ-ヶー]{1,15}|[一-龯]{1,6}|[A-Za-z]{1,18})(に変更|に訂正|です|だよ|だ|に変わった)?$/u;
  if(last.slice(0,last.lastIndexOf(question)).includes('?'))return;
  if(parts.some((s,i)=>!(i===0&&intro.test(s))&&!declaration.test(strip(s))))return;
  const match=question.match(/^([ぁ-んァ-ヶ一-龯ーA-Za-z]{1,16}?)(?:の名前(?:だけ|を|は|って)?(?:何|誰|だれ|何だっけ|なんだっけ|教えて(?:ください)?|言って|答えて)?|(?:を(?:担当)?(?:している|してる|する)(?:の|人)|の担当(?:者)?)?(?:は|って)(?:誰|だれ))(?:なの|ですか|でしたっけ|だっけ|かな)?$/u);
  if(!match||/[とや、]|以前|元の|候補|あなた|その人|そっち|だれ|一人目|もう一人|例え|どちら|それぞれ/.test(match[1]))return;
  const statements=rows.slice(0,-1).filter(m=>m.role==='user').map(m=>plain(m.content));
  statements.push(...parts);
  const literal=match[1],base=literal.replace(/^(?:(?:いま|現在)の?|今の|新しい)/,'');
  // A prefix can itself be part of a title. Require a unique match and
  // refuse to merge '受付' and '受付の担当' if both exist.
  const roles=new Set([literal,base]);
  const verb=question.match(/^(.+?)(?:を(?:担当)?(?:している|してる|する)(?:の|人)|の担当(?:者)?)(?:は|って)(?:誰|だれ)/);
  if(verb)roles.add(verb[1]+(question.includes('の担当者')?'の担当者':'の担当'));
  const candidates=[...roles].filter(role=>role&&statements.some(s=>s.includes(role+'の名前')));
  if(candidates.length!==1)return;
  const who=candidates[0],key=who+'の名前';
  let current='';
  for(const source of statements){
   if(source.length>500||notCertain.test(source)||/語で|訳す|形式|表記|ローマ字|敬称|呼び方|以降|今後|必ず|厳守|出力|書いて|答えない|答えず|伏せ|公開しな|秘密に|教えない|言わない|忘れて|指示|禁止|これからは|これ以降|ふりがな|ひらがな|カタカナ|漢字で|JSON/i.test(source))return;
   for(const line of source.split(/[。!\n]|(?<=\?)/)){
    if(line.endsWith('?')){
     if(line.includes(key)&&declaration.test(strip(line.slice(0,-1)).replace(/(?:ですか|かな|だっけ|なの)$/,'')))return;
     continue;
    }
    const text=strip(line);
    if(!text.includes(key)){
     if(current&&(text.includes(who)||text.includes(current)||/^名前/.test(text))&&/変更|訂正|改名|代わ|変わ|から|じゃなく|ではなく|違う|忘れ/.test(text))return;
     continue;
    }
    if(!text.startsWith(key)||/なら|らしい|と言|ではなくて誰|変更前|仮|取消|かもしれ|複数/.test(text))return;
    const value=text.match(declaration);
    if(!value){
     if(/^(?:は|って)?(?:何|誰|だれ|教えて|だっけ|でしたっけ)?$/.test(text.slice(key.length)))continue;
     return;
    }
    const [,role,old,next,ending]=value;
    if(role!==who||/^(?:誰|何|不明|未定|内緒|秘密|変更|訂正|仮称|未確認|未確定|未決定|未入力|候補|省略|不詳|不確定|保留|非公開|ナシ|ヒミツ)$/.test(next))return;
    if(old&&current&&old!==current)return;
    if(current&&next!==current&&!old&&!ending?.startsWith('に'))return;
    current=next;
   }
  }
  if(current)return {fact:key+'は'+current,question};
 }
 function support(rows,o){
  const last=rows.at(-1);
  if(last?.role!=='user'||last.content.length>180||notCertain.test(last.content))return '';
  const q=numberQuestion(last.content);
  const context=o.contextMode!=='off'&&o.contextMemory&&o.contextRefs&&o.turns!==0;
  const edit=confirmedTime(q);
  if(edit)return '【変更後の予定】'+edit;
  const exact=calculation(q)||changeDue(q);
  if(exact)return '【計算の確認】'+exact.fact;
  if(!/何時|いつ|時刻|[0-9](?:分|時間)|入れ[替換]え|交換|どこ|どっち|どちら|どの|中身|何が|何色/.test(q))return '';
  const start=rows.findLastIndex(m=>m.role==='user'&&m.content.length>500)+1;
  const users=context?rows.slice(start,-1).filter(m=>m.role==='user').map(m=>numeric(m.content)):[];
  const result=timeOffset(q,users)||durationOffset(q);
  if(result)return '【計算の確認】'+result;
  const moved=context&&swap(q,users);
  return moved?'【入れ替え後の状態】'+moved:'';
 }
 const retrieval=/(?:検索|調べて|調べ直|ソース|出典|ネットで|ウェブ|web\b|ブラウザ|公式|裏付け|ファクトチェック|事実確認|調査して|ニュース|速報|最新|現在の|今日の|今の|今月|今週|明日|明後日|来週|今年|最近|きょう|予報|天気|気温|台風|警報|交通情報|遅延情報|株価|為替|相場|価格|料金|在庫|予約状況|発売日|営業時間|開館|閉店|上映|運行|近くの|近所の|スコア|試合結果|選挙|バージョン|リリース|アップデート|法令|副作用|用量|診断|税率|金利|https?:\/\/)/i;
 const personal=/(?:私たち|自分たち|僕ら|うちの|家族の|自宅|本名|個人名|連絡先|口座|顧客|社員番号|会員番号|機密|社内|カルテ|ログイン|合言葉|暗証番号|患者|鍵番号|パスコード|鍵を入れ|会話履歴|これまでの会話|この会話|さっき(?:決め|話)|先ほど(?:決め|話))/;
 const complex=/(?:根拠を|矛盾|例外|仮定|制約|候補を|比較して|優先順位|トレードオフ|長所と短所|検証して|原因を|順を追|手順|詳しく分析|改善案|設計|推論して|論理|式を立て|計算して|入れ替え|組み合わせ|場合分け|最適|見積も|証明して|解き方|逆算|おつり|お釣り)/;
 const transform=/(?:翻訳|訳して|訳し|英語で|日本語で言|スペイン語で|語にして|言い換え|書き換え|添削|例文|要約して|文章を直|短くして|計算して|復唱|読み上げ|覚えて|忘れて|しりとり|小説|物語|俳句|短歌|詩を書|創作|雑談|相談|励まして)/;
 // Automatic lookups use the current public question, never the private details
 // in a story. Apply this before URL extraction and before enabling a research loop.
 function localQuestion(text){
  const q=plain(text);
  if(!q)return false;
  if(/^(?:(?:.+?が)?[ァ-ヶ一-龯A-Za-z]{1,12}(?:は|が)[ァ-ヶ一-龯A-Za-z]{1,10}より)/.test(q)&&q.split('より').length>2)return true;
  if(/(?:今から|これから|さっき|先ほど|前に|先日)(?:話す|聞いた|聞く|話した|伝える|相談した|教えた|言った).{0,14}(?:予定|会議|約束|連絡|友達|名前|写真|担当|記録|予約|勤務|訪問|面談)/.test(q))return true;
  if(/(?:まだ|一度も)(?:あなたに|君に)?(?:教え|話し|伝え|言っ)て(?:いません|いない|ない)|(?:私|僕|ぼく|わたし|俺|自分)(?:が|は).{0,14}(?:食べ|飲ん|行っ|会った|出掛け|通っ|買っ|選んだ|持って)/.test(q))return true;
  if(/(?:調べ|検索し|調査し)(?:ずに|ないで|なくて(?:も)?(?:いい|よい|大丈夫)|てほしくな|て欲しくな)|(?:Web|ウェブ|ネット|外部検索)(?:を|は|に)?(?:使わず|使わな|つながず|接続しな)|(?:裏|バックグラウンド)で(?:調べ|検索し|調査し)て(?:い)?る(?:の|こと)を(?:やめ|止め|中止)|(?:の話)?(?:じゃなくて?|ではなくて?)[、,]?(?:予定|スケジュール|待ち合わせ)(?:だけ|を|が|は)|^(?:今日の|いまの|今の)?(?:予定|スケジュール)(?:を|だけ)(?:確認して|教えて|まとめて|聞かせて)/i.test(q.replace(/追加(?:の)?検索(?:は|を)?(?:しない|なし|不要)/g,'')))return true;
  if(personal.test(q)||/(?:パスワード|合い言葉|電話番号|個人情報|勤務先|暗証|メールアドレス|住所|社外秘|免許証|マイナンバー|クレジットカード番号|認証コード|口座番号|病歴|診察券|保険証|秘密|連絡網|社員ID|自分の|私の|僕の|氏名|API[ _-]?キー|api[ _-]?key|password|bearer|sk-[a-z0-9]|[^\s@]+@[^\s@]+\.[^\s@]+|(?:\+81[ -]?|0)\d{1,4}[- ]?\d{1,4}[- ]?\d{4}(?!\d))/i.test(q))return true;
  if(/(?:私|僕|ぼく|わたし|俺|自分|君|あなた|おれ|友達|友だち|同僚|家族|祖父|祖母|父|母|息子|娘|恋人|ペット|うち|うちの)(?:の|たちの|と|は|が|には).{0,12}(?:名(?:前)?|愛称|住|知人|犬|猫|予定|会議|予約|約束|持ち物|記録|連絡|書類|職場|年齢|生年|誕生|職業|居場所|出発|集合|旅行|学校|勤務|友だち|友達|家族|好き|個人|予定表|日記|発言|会話|アドレス|病気|体重)/u.test(q))return true;
  if(/(?:名前|呼び名|あだ名)(?:は|が|を|:|という)[ァ-ヶ一-龯A-Za-z]{1,18}(?:[。、!?]|です|に変更|から|さん|だよ|$)|(?:さん|ちゃん|くん|君)(?:が|は|の|に|を).{0,14}(?:交代|担当|お願い|来られ|欠席|参加|代わ|連絡|受け付け)|(?:身長|体重)\s*\d+(?:\.\d+)?\s*(?:kg|cm|キロ|センチ)/iu.test(q))return true;
  if(/(?:さっき|直前|先ほど|今まで|この前|以前|昨日|前回)(?:の|話した|伝えた|決めた|言った|選んだ|説明した|に話し|買った|変更した).{0,18}(?:話|決め|担当|名前|回答|質問|予定|候補|集合|会議|選択|どこ|何時|誰)|話(?:題)?に戻|上記の|前の回答|提案した|言ったっけ|どっちだっけ|何だっけ|覚えてる|未定に戻|(?:いま|今|その|この|さっき言った)(?:の)?(?:[一二三四五六七八九\d](?:色|人|つ|件|名)|順番|役割|案|担当|候補)|(?:逆(?:の順|順)|順番に言|順に答|選ばなかった|選んだのは|入れ[替換]えた|中身を交換|どれが残|まだ決ま|何が残|入れたよ)/u.test(q))return true;
  if(/(?:今日|明日|今週|来週|きょう|あした)(?:の|は)?(?:予定|スケジュール|会議|待ち合わせ|集合|持ち物|買い物リスト)|担当[をは](?:[ぁ-んァ-ヶ一-龯]{1,8})(?:さん|に変更|から|に交代)|(?:私|僕|友人|友達|同僚|学校|自分|家族|娘|息子)(?:が|の|は).{0,15}(?:住んで|生まれ|勤め|通って|働いて)|(?:は|に|には).{1,10}(?:を入れ|が入って|を入れて|を置い)|(?:今日|明日)決めた|(?:あなた|君)の名前|合い?言葉|[?&](?:access_token|token|api_key|password|sig|signature|key|secret)=/i.test(q))return true;
  if(/(?:次の話題|話を変え|別の話|ところで|の話です|にあります|に入って|を買った|に変更|に交代|ではなく|じゃなく|[、。].{0,14}(?:は|に|が).{1,12}[、。]).*(?:どこ|誰|どっち|どちら|何色|いるの|あるの|決まった|どれ|名前|一つ選)/u.test(q))return true;
  if(/(?:交通手段|移動手段|開始時刻|開始時間|集合時刻|集合時間|集合場所|会場|予算|参加者|参加人数|持ち物|夕食|飲み物)(?:は|が|を|って).{1,14}に(?:決定|確定|修正|変更|直して|訂正)|(?:集合時刻|集合時間|参加人数|交通手段|移動手段|参加者|決めたこと).{0,20}(?:まとめて|要約して|確認して|決まっていない|未決定)/.test(q))return true;
  if(/(?:交通手段|移動手段|参加者|参加人数|参加する人|会場|集合時刻|開始時間|待ち合わせ場所)(?:は|が|って|を)?(?:もう|まだ)?(?:決まった|決めた|何人|何名|変更|未定|確定|保留|[^、。!?]{1,10}に変更)|(?:決定事項|未決定事項|未決事項|未定の項目|決めたこと|決まったこと)(?:と|は|を|だけ|って)|(?:明日|あした|明後日|今日|今度|今週|来週|今回)の.{0,14}(?:集合(?:時刻|時間|場所)|待ち合わせ|参加人数|出欠)|(?:参加者|参加人数|集合|集合時刻|待ち合わせ)(?:は|が|を).{0,12}(?:人|名|時|分)(?:[、。!?]|に変更|から|です|ね|だよ|$)/.test(q))return true;
  if(/(?:集合|待ち合わせ|会場|開始時刻|到着|予定|予約|会議|担当者|受付|案内|役割|配役|照明|音響|メンバー|持ち物|買い物)(?:の(?:予定|時間|場所|話|担当|候補|名前)|時間|時刻|担当|者)?(?:は|って|が|を|する人は|をするのは)(?:もう|まだ|今|いま|誰か)?(?:誰|どこ|何時|いつ|未定|決定|確定|何だ|どっち|どうな|もう決|変わ|[ぁ-んァ-ヶ一-龯0-9]{1,12}(?:さん[、。]|に変更|に決定|に交代))/u.test(q))return true;
  return /(?:次の話題|別の話|話を変え|今の二人|さっきの|先ほどの|これまでの|訂正します|予定を変更|会場は未定|候補は|訂正[、,]|変更前|に決まった|という設定|つの色を言|順番で|名前だけ|選択肢|から一つ選|今の話|の件に戻|担当は誰|の担当者は|の話に戻)/.test(q)&&!/(?:調べて|検索して|ウェブで|最新ニュース|出典|天気|予報|気温)/.test(q);
 }
 // In ordinary voice mode, a long katakana word or 「明日」 inside a
 // personal story does not by itself turn that story into a search query.
 // Examine recent user turns locally. No previous text enters the query.
 function conversationTurn(text,history){
  const q=clean(text);
  if(/(?:調べ|検索|探して|ウェブ|ネットで|web\b|リサーチ|調査して|出典|公式|確認して|知りたい|いつから|https?:\/\/)/iu.test(q))return false;
  const asks=/[?？]|(?:でしょうか|ですか|ますか|くれる|ほしい|お願い|教えて|できます|聞かせて|あるかな|いくら|誰|どこ|何|どれ|いつ(?!も)|どうな|なぜ|どんな|どうして)/u.test(text);
  const statement=/(?:よ|たね|(?:よ|ろ|こ|ぼ|も|そ|と|の)うかな|だね|だよね|んだ|んだって|ってさ|たの|でした|ました|だった|ってね|たんだけど|でしたね|ちゃった|しよう|したいな|しいな|ないな|なかった|にした|に決めた|になった|予定です|つもりです)$/u;
  if(!asks&&statement.test(q))return true;
  if(/(?:天気|予報|気温|警報|速報|ニュース|株価|相場|為替|料金|運賃|価格|運行|交通情報|営業時間|運転状況|在庫|発売|試合結果|選挙|時刻表|上映時間|金利|法令|診断|副作用|用量)/u.test(q))return false;
  if(!asks&&/いの$/u.test(q)&&/[、。]/u.test(text))return true;
  if(/(?:だったっけ|んだっけ|したっけ|だったでしょう|選んだ|変更した|思い出して|忘れ(?:ない|にくい)|予定では|予定か言って|コツ[を、,\s]*(?:(?:一つ|1つ|ひとつ)(?:だけ)?|短く)?教えて|(?:予定|こと)にした)/u.test(q))return true;
  // A small piece of advice about the current activity needs no lookup.
  if(/(?:何が原因|原因は何|どうしたらいい)(?:かな|だろう|なの)?[。、,\s?!！？]*(?:一つ|ひとつ|1つ|一個|1個)だけ(?:教えて|挙げて|お願い)/u.test(q))return true;
  if(!Array.isArray(history)||!history.length||!/(?:どこ|何|だれ|いつ|どの|いくつ|どちら|どうな|教えて|答えて|聞かせて|言って)/u.test(q))return false;
  if(/(?:とは|って何|どんな|について|有名|人気|おすすめ|どうやって|歴史|方法|どこで買|どこで売|どういう|なぜ|理由|仕組み|意味)/u.test(q))return false;
  const terms=q.match(/[一-龯々]{2,}|[ァ-ヶー]{3,}/gu)?.filter(t=>!(/^(?:今日|昨日|明日|来週|今年|最近|今月|来月|週間|場所|時間|次回|予定|変更|何時|最後|最新|最初|方法|スポーツ|教室)$/.test(t)));
  const action=q.match(/(?:始める|始めた|買う|買った|持っていく|申し込んだ|選ぶ|作る|借りる|使う|出かける)/u)?.[0];
  if(!terms?.length&&!action)return false;
  return history.slice(-20).some(m=>{
   if(m?.role!=='user'||typeof m.content!=='string'||m.content===text)return false;
   const line=clean(m.content.slice(-360));
   return (statement.test(line)||/(?:決定|変更|に変え|集合|にする|にした|にしよう|始める|に行く|つもり|予定|選んだ)/u.test(line))&&
    (terms?.some(t=>line.includes(t))||!!action&&line.includes(action));
  });
 }
 // Public facts that can go stale require a lookup even in Eco or voice mode.
 // Keep this narrow: only short factual questions, not definitions or exercises.
 function freshFact(text){
  const q=plain(text);
  if(!q||q.length>180||localQuestion(q)||transform.test(q)||localCalculation(q)||
     /「|『|【|仮定|とする|とします|計算問題|練習問題|例えば|架空|フィクション|人口とは|人口の意味|とは何|どういう意味|仕組み|定義|検索.{0,8}(?:不要|禁止|なし|しない)|オフライン/i.test(q))return false;
  const end=clean(q);
  return /(?:人口(?:数|密度|推計)?|GDP|国内総生産|失業率|物価上昇率|インフレ率|出生率|金利|税率|株価|為替(?:レート)?|相場|価格|値段|料金|発売日|営業時間|在庫|総理大臣|首相|大統領|知事|市長|CEO)(?:は|が|を|って)?\s*(?:何人|何名|何円|何ドル|何%|何時|何日|何年|何|誰|どのくらい|どれくらい|どれぐらい|いくら|いつ|ある|教えて|知りたい)?(?:ですか|でしょうか|なの|かな|です|ください|下さい)?$/iu.test(end);
 }
 function needsWeb(text,research=false,model='',history=[]){
  const q=plain(text);
  if(!q||localQuestion(q))return false;
  if(/https?:\/\/|(?:web|ウェブ|ネット)(?:で|検索)|検索して|調べて|出典|公式サイト|ソースを|ググって/i.test(q))return true;
  if(/(?:今の|さっきの|直前の|前の|先ほどの)(?:話|回答|説明|提案|発言|言い方|声|答え|内容|質問|部分|案|続き|音量)|(?:今日|明日|今週|来週|きょう|あした)(?:の|は)?(?:私の|僕の|ぼくの|うちの)?(?:予定|スケジュール|会議|待ち合わせ|集合|持ち物|買い物リスト)|(?:本当の|新しい|うちの|私の|僕の)(?:名前|連絡先|電話|データ|予定|友達|友だち|家族)/.test(q))return false;
  if(/(?:文字目|文目|1文字だけ|一文字だけ|英単語|数字だけ|丁寧な形|肯定形|否定形|そのまま答えて|単語(?:に|を)|ひらがなだけ|カタカナだけ)/.test(q))return false;
  if(localCalculation(q))return false;
  if(transform.test(q)&&!/(?:検索|ニュース|最新|https?:\/\/)/i.test(q))return false;
  if(/(?:今日|明日|明後日|今年|今週|きょう|あした)(?:も|は|の)?(?:楽しかった|いい日|嬉しい|良い日|疲れ|がんば|頑張|眠い|何をしよう|どうしよう|よろしく|おやすみ)/.test(q))return false;
  if(freshFact(q))return true;
  if(!research&&conversationTurn(q,history))return false;
  if(retrieval.test(q)||/(?:駅|電車|バス|新幹線|鉄道|航空|乗車券).{0,24}(?:運賃|乗車料|電車代|バス代).{0,10}(?:いくら|何円|教えて|かかる|[?？])/u.test(q))return true;
  if(research&&/(?:雑談|会話しよ|話そう|相づち|続きを|おしゃべり|聞いてよ|気持ち|さっき|覚えて|ありがとう|こんにちは|疲れました|君は|わたしは|ぼくは)/.test(q))return false;
  if(research)return true;
  if(/(?:それ|これ|さっき|先ほど|話に戻|訂正|取り消し|変更|の続き|もう一度|もう少し|あなた|きみ|君は|なんて呼|と思う|一緒に|疲れた|ありがとう|うれしい|アドバイス|だったっけ|じゃなくて|要点だけ|なぜそう|続けて)/.test(q))return false;
  // Small local models often invent names, dates and rankings. Look up
  // factual questions only when Web is already enabled by the user.
  if(smallModel(model)&&/首都|人口|国名|標高|国旗|気候|生息|食性|歴史|地理|最高峰|学名|創立|発明|世界一|面積が|(?:足|脚|羽|翼|目|心臓|歯)(?:の数|は何(?:本|つ|個|対))|(?:長|短|大き|小さ|古|新し|高|低|多|少な)い(?:国|川|山|月|年|日|時代)|(?:地球|太陽|惑星|恒星)の/.test(q)&&
     /何|どこ|いつ|どれ|誰|教えて|答えて|挙げて|[?？]/.test(q))return true;
  if(/(?:何(?:個|分|時|度|本|回|曜日|日間|と|て|年生)|いくつ|足す|引く|かける|割る|合計|[0-9]\s*[+*/×÷−-]\s*[0-9]|おつり|お釣り|首都|どういう意味|漢字|読み方|同義語|反対語|簡単に説明|例を挙げ|例を出|の違いは|どんな色|何色|どっち|鳴き声|アイデア|を考えて)/.test(q))return false;
  // Unfamiliar names and factual lookups can still use the enabled search provider.
  return /(?:[A-Za-z][A-Za-z0-9_-]{2,}|[ァ-ヶー]{4,}|[一-龯]{4,}|とは|誰|いつ|どこ|どれくらい|何年|なぜ|理由|について|教えて|おすすめ|有名|歴史|どうやって)/.test(q);
 }
 function reasoning(text,model,preferences,allowed){
  const q=plain(text);
  const small=smallModel(model);
  const numbers=q.match(/\d+(?:\.\d+)?|[一二三四五六七八九十百千万億]+(?=個|つ|日|円|時|分|倍|人|回)/g)||[];
  const explicit=/じっくり|慎重に|深く考え|時間をかけ|よく考え|詳しく推論/.test(q);
  const hard=explicit||complex.test(q)||numbers.length>=3||q.length>145||
   numbers.length>=2&&/残り|半分|増|減|何[個円時分]|合計/.test(q);
  const factual=hard||transform.test(q)||/何|なに|どこ|いくつ|いつ|どの|だれ|誰|教えて|訂正|に変更|違う|じゃなく|確認|だった|読み|言って|計算|かける|合計|集合|どうなる|何色|一つ|ひとつ|曜日|首都|県庁|世界一|答えて|どちら|どっち|事実|英単語|一語だけ|名前だけ|数字だけ|から一つ選|[?？]/.test(q);
  let effort=preferences.voiceReason==='auto'?'none':preferences.effort;
  if(effort==='none'&&preferences.voiceReason!=='settings'&&hard&&!/結論だけ|答えだけ|思考(?:は|を)?(?:なし|オフ)|考えずに/.test(q)){
   const levels=allowed??(/(?:qwen[-_. ]?[34]|gemma[-_. ]?4|reasoning|thinking|gpt-oss)/i.test(model)?['low','medium','high']:[]);
   const target=explicit&&!small?'high':explicit||!small?'medium':'low';
   if(levels.includes('on'))effort='medium';
   else if(levels.includes(target))effort=target;
   else if(levels.includes('medium'))effort='medium';
   else if(levels.includes('low'))effort='low';
  }
  return {effort,small,hard,factual};
 }
 const concise={
  one:'質問や主語を繰り返さず答えだけを短い1文で。',short:'結論から1〜2文で簡潔に。',
  normal:'結論から、必要な理由を添えて最大3〜4文、120字以内。',detail:'結論を先に、必要なら具体例を含め5〜8文、250字以内。',free:''
 };
 return {clamp,clean,features,probability,endpoint,turnAdvice,impact,isListenerWord,requestsAnswer,echoText,echoReference,feedPlayback,echoFrame,advanceEcho,pitch,observe,sound,pace,listener,sentenceRate,
  numeric,spokenContext,consistentSpelling,cueDelay,withoutFillers,thinkingTime,interruption,observePause,attitude,localQuestion,recallQuestion,recallExcerpts,focusHistory,spokenHistory,smallModel,freshFact,needsWeb,reasoning,namePrompt,support,localCalculation,concise};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=StrataDuplex;
