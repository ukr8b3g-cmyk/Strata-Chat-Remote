'use strict';
// This layer operates on a disposable spoken copy. It never edits the chat or the voice anchor.
const acting=(()=>{
 const defaults={emotionLevel:'natural',actingLevel:'natural',autoEmotion:true,manualEmotion:'calm',
  voiceContinuity:'auto',personalActing:true,petEmotion:true,useTerms:true,readTerms:'',userReading:''};
 const people={
  miu:['穏やかに、笑い声を挟まずに','gentle, composed','pause'],
  yui:['微笑み、少しお茶目に','gentle, subtly playful','chuckle'],
  little:['弾む声と小さな笑い','bright, playful','chuckle'],
  maid:['丁寧に、ひと呼吸置く','polite, graceful','pause'],
  nanoda:['好奇心いっぱいに声を弾ませる','curious, animated','breath'],
  kind:['柔らかい声で寄り添う','warm, gentle','pause'],
  osaka:['軽快に笑いを交えて話す','lively, conversational','chuckle'],
  hakata:['照れながら柔らかく笑う','shy, warm','chuckle'],
  ai:['落ち着いて要点を伝える','calm, matter-of-fact','pause'],
  butler:['爽やかに、余裕を持って話す','friendly, measured','chuckle'],
  gent:['落ち着いた低めの調子で間を取る','relaxed, measured','pause'],
  rin:['得意げに勢いよく話す','confident, spirited','breath'],
  emma:['驚きを大きな抑揚で伝える','animated, expressive','breath'],
  kei:['気さくに笑いかける','easygoing, friendly','chuckle'],
  nobunaga:['重々しく間を取る','dignified, commanding','pause']
 };
 const moods={joy:['喜び','happy','delighted','excited'],warm:['安心','gentle','warm, reassuring','tender, reassuring'],
  surprise:['驚き','curious','surprised','astonished'],sad:['悲しみ','soft','sad, quiet','sorrowful, soft'],
  shy:['照れ','shy','bashful','embarrassed, smiling'],serious:['真剣','serious','firm, measured','stern, commanding'],
  calm:['冷静','calm','calm, measured','composed, measured']};
 function read(){
  return Object.fromEntries(Object.entries(defaults).map(([key,v])=>[key,typeof v==='boolean'?$(key).checked:$(key).value.trim()]));
 }
 function fill(o){
  $('readWord').value=$('readKana').value='';
  $('readEditStatus').textContent='登録したら、設定を保存してください。';
  for(const [key,v] of Object.entries(defaults))$(key)[typeof v==='boolean'?'checked':'value']=o[key]??v;
  update();
 }
 function preview(){
  const hits=[];
  try{
   const o={...read(),readMode:$('readMode').value,voiceTerms:$('voiceTerms').value,userName:$('userName').value.trim()};
   $('readPreview').textContent=pronunciation(o)($('readExample').value,hits);
   $('readHits').textContent=o.readMode==='native'?'原語優先のため変換しません。':
    [...new Set(hits.map(h=>h.word+' → '+h.reading+'（'+h.source+'）'))].join('、')||'適用する語はありません。';
  }catch(e){$('readPreview').textContent='';$('readHits').textContent='辞書の入力形式を確認してください。'}
 }
 function update(){
  preview();
  const id=$('ttsCharacter').value,info=people[desk.presets[id]?.base||id];
  $('manualMood').hidden=$('autoEmotion').checked;
  $('actingHint').textContent=$('personalActing').checked&&$('ttsTone').checked&&$('ttsStyle').value==='character'&&info?info[0]:'共通の演技を使います。';
  if($('emotionLevel').value==='off'&&$('actingLevel').value==='off')$('actingHint').textContent='声と話し方の設定だけを使います。';
 }
 function detect(text,context,o){
  const both=context+' '+text;
  if(/亡く|死ん|死亡|不幸|訃報|葬儀|お悔やみ|自殺|つらい|辛い|苦しい|泣き|悲し|けが|怪我|病気|倒れ|失恋|落ち込|災害|事故|怖い|うれしくない|嬉しくない/.test(both))return 'care';
  if(/ベンチ|測定|推論|トークン|スコア|設定手順|エラー|不具合|コード|コマンド|プログラ|メモリ|インストール|CPU|GPU|VRAM|[0-9]+(?:ms|GB|%)|https?:|^\s*[#|>]|[\x60]/im.test(both))return 'technical';
  if(o.autoEmotion===false)return Object.hasOwn(moods,o.manualEmotion)?o.manualEmotion:'calm';
  if(/危険|警告|気をつけ|注意して|重要です|真剣/.test(both))return 'serious';
  if(/心配|不安|大丈夫|安心|お疲れ|おつかれ|ゆっくり休/.test(both))return 'warm';
  if(/照れ|恥ずかし|はずかし|照れる/.test(text))return 'shy';
  if(/驚|びっくり|まさか|なんと[！!]|えっ[！!?？]|本当[？?]/.test(text))return 'surprise';
  if(/うれし|嬉し|おめでとう|やった[！!ね]|よかった|良かった|最高|楽しい|楽しかった|大好き|素敵|すごい|合格した|いいことがあった/.test(both))return 'joy';
  return 'neutral';
 }
 // Deliberate laughter belongs in the dialogue, never add a second laugh.
 function quietReply(profile,request=''){
  if(!profile.miu)return false;
  if(/笑わない|笑って(?:ほしくない|はいけない|しまう|しまった)|笑い(?:声)?(?:を|は)?(?:入れない|入れず|やめ|なし|不要|抜き)/.test(request))return true;
  return !/(?:笑って|笑えよ|笑い声(?:を|で)?(?:出|聞か|聴か|入れ|やって)|笑いながら|笑う演技)/.test(request);
 }
 function spokenLine(text,profile,request){
  if(!quietReply(profile,request))return text;
  return speechParts(text).map((s,i)=>i%2?s:s
   .replace(/(?:[（(](?:笑|笑い|笑い声|くすり|[うウ]?[ふフ]{2,}[っッ]?)[）)]|\[(?:soft breathy chuckle|chuckle|laugh(?:ter|s)?)\])/gi,'')
   .replace(/(^|[。！？!?、，,\s…])(?:(?:[うウ]?[ふフ]{2,}|[えエ][へヘ]{2,}|[あア][はハ]{2,}|ハ{2,}|くすくす|クスクス)[っッー〜～♪♡]*)(?:[、，,。！!？?…\s]+|$)/gu,'$1')
  ).join('').trim();
 }
 function decide(o,profile,text,context='',last='',preview=false){
  const id=profile.key.split('|')[0];
  const who=o.personalActing&&o.ttsTone&&o.ttsStyle==='character'?people[id]:null;
  const mood=detect(text,context,o);
  const level=o.emotionLevel,act=o.actingLevel;
  const safe=mood==='care',plain=mood==='technical'||mood==='neutral';
  const measured=(profile.miu||who&&['ai','gent','nobunaga'].includes(id))&&['joy','shy','surprise'].includes(mood);
  const quality=level==='off'||plain?'':safe?'gentle, reassuring':moods[mood][level==='subtle'||measured&&level==='natural'?1:level==='natural'||measured?2:3];
  const reserved=['quiet','guide','custom'].includes(o.ttsStyle);
  const expressive=!reserved&&quality&&!safe&&!['sad','serious','warm'].includes(mood);
  const delivery=quality&&[quality,expressive&&who?.[1],expressive&&!measured&&level==='anime'&&'dramatic, animated'].filter(Boolean).join(', ');
  let event='';
  if(act!=='off'&&!plain&&!safe&&profile.readEnding!=='dearu'&&!['sad','serious'].includes(mood)){
   if(mood==='surprise')event=measured?'pause':'breath';
   if((mood==='joy'||mood==='shy')&&!profile.miu)event=who?.[2]||'chuckle';
   if(mood==='warm')event='pause';
   if((reserved||act==='subtle')&&event)event='pause';
   if(act!=='rich'&&!preview&&!/[。！？!?].*\S/.test(text)&&!/[！!]/.test(text))event='';
   if(last===event)event='';
  }
  const softer=(safe||['warm','serious','sad','calm'].includes(mood))&&quality&&['character','cheerful'].includes(o.ttsStyle);
  const style=softer?{style:'quiet',style_custom:''}:measured&&quality&&id==='ai'?{style:'custom',style_custom:'控えめな抑揚で、明瞭に話す。'}:{};
  return {mood,style,delivery,event,face:o.petEmotion&&(level!=='off'||event)&&!plain?mood:''};
 }
 const escape=word=>word.replace(/[.*+?^$()|[\]\\]/g,'\\$&');
 const fold=s=>s.replace(/[！-～]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0)).replace(/　/g,' ');
 const wordKey=s=>fold(s).toLowerCase().replace(/[ \t]+/g,' ');
 function pronunciation(o){
  const mode=o.readMode||'auto';
  if(mode==='native')return text=>text;
  const map=new Map();
  const add=(k,v,source='標準')=>map.set(wordKey(k),{v,source});
  const common={'ChatGPT':'チャットジーピーティー','GitHub':'ギットハブ','RTX':'アールティーエックス','Irodori-TTS':'イロドリティーティーエス','Irodori':'イロドリ','GPU':'ジーピーユー','CPU':'シーピーユー','RAM':'ラム','VRAM':'ブイラム','USB':'ユーエスビー','Windows':'ウィンドウズ','YouTube':'ユーチューブ','Wi-Fi':'ワイファイ','Python':'パイソン','OpenAI':'オープンエーアイ','LM Studio':'エルエムスタジオ','Strata Chat':'ストラタチャット','Qwen':'クウェン','Gemma':'ジェンマ','SQLite':'エスキューライト','LoRA':'ローラ','WebP':'ウェッピー','Haas':'ハース','GGUF':'ジージーユーエフ','API':'エーピーアイ','TTS':'ティーティーエス'};
  if(mode!=='terms')for(const [k,v] of Object.entries(common))add(k,v);
  if(mode==='ja')for(const [k,v] of Object.entries({good:'グッド',morning:'モーニング',hello:'ハロー',world:'ワールド',thank:'サンク',you:'ユー',voice:'ボイス',test:'テスト',chat:'チャット',model:'モデル'}))add(k,v);
  if(o.useTerms){
   for(const [read,word] of terms(o.voiceTerms||'')){
    const old=map.get(wordKey(word));
    if(!old||/^[ァ-ヶー・ 　]+$/.test(read)||!/^[ァ-ヶー・ 　]+$/.test(old.v))add(word,read,'音声入力');
   }
  }
  for(const [word,read] of terms(o.readTerms||''))add(word,read,'読み上げ');
  if(o.userName&&o.userReading)add(o.userName,o.userReading,'名前');
  if(!map.size)return text=>text;
  // Match on a length-preserving folded copy. Never run a replacement through another rule.
  const pattern=[...map.keys()].sort((a,b)=>b.length-a.length).map(k=>
   (/^[a-z0-9]/i.test(k)?'(?<![a-zA-Z0-9_])':'')+escape(k).replace(/ /g,'[ \\t]+')+(/[a-z0-9]$/i.test(k)?'(?![a-zA-Z0-9_])':''));
  const units={gb:'ギガバイト',mb:'メガバイト',tb:'テラバイト',ghz:'ギガヘルツ',mhz:'メガヘルツ',khz:'キロヘルツ',hz:'ヘルツ',fps:'エフピーエス'};
  if(mode!=='terms')pattern.push('(?:\\b\\d+(?:\\.\\d+)?[ \\t]*(?:'+Object.keys(units).join('|')+'))\\b');
  const re=new RegExp(pattern.join('|'),'gi');
  function adapt(s,hits){
   const folded=fold(s);
   const english=mode==='auto'&&/^[a-z ,.'!?]+$/i.test(folded)&&folded.trim().includes(' ');
   let result='',offset=0;
   for(const m of folded.matchAll(re)){
    const k=wordKey(m[0]);
    let rule=map.get(k);
    if(!rule){
     const pair=/^([\d.]+)\s*([a-z]+)$/.exec(k);
     if(pair&&units[pair[2]])rule={v:pair[1]+units[pair[2]],source:'単位'};
    }
    if(!rule||english&&rule.source==='標準'&&wordKey(folded.trim().replace(/[.!?]+$/,''))!==k)continue;
    const end=m.index+m[0].length;
    result+=s.slice(offset,m.index)+rule.v;
    hits?.push({word:s.slice(m.index,end),reading:rule.v,source:rule.source});
    offset=end;
   }
   return result+s.slice(offset);
  }
  return (text,hits)=>text.split(/((?:https?:\/\/|www\.)[^\s。！？「」]+|\x60{3}[\s\S]*?(?:\x60{3}|$)|~{3}[\s\S]*?(?:~{3}|$)|\x60[^\x60\n]*(?:\x60|$)|[\w.+-]+@[\w.-]+\.[a-z]+|\[[a-z][a-z ,\-]*\])/gi)
   .map((s,i)=>i%2?s:adapt(s,hits)).join('');
 }
 function linkKey(o,v,a,engine){
  // Fixed Miu already has a stable reference. Linking increased drift in both decoder trials.
  if(o.voiceContinuity==='auto'&&v.tts.speaker==='miu')return '';
  if(!['cpu_balance','cpu_fast'].includes(engine)||!['auto','linked'].includes(o.voiceContinuity)
     ||a.event||!['neutral','technical','calm'].includes(a.mood))return '';
  return JSON.stringify([engine,o.ttsCharacter,v.key,v.readEnding,v.tts,a.style,a.mood,a.delivery,o.emotionLevel,o.actingLevel,o.personalActing]);
 }
 function cast(text,o){
  const ids=new Map();
  for(const [id,[name]] of Object.entries(namedVoices)){ids.set(name,id);ids.set(id,id)}
  ids.set('地の文','');ids.set('default','');
  const rows=[];let id='';
  const add=line=>{
   if(!line.trim())return;
   const settings=id?{...o,ttsCharacter:id,ttsGender:'auto',ttsStyle:'character',ttsCustom:'',ttsStyleCustom:'',
    ttsPersonality:'',ttsMode:'fixed',ttsPreset:'character',ttsDialect:'auto',ttsAccent:'auto',ttsEnding:'plain',ttsTone:true}:o;
   rows.push({text:line.trim(),profile:voiceProfile(settings),settings});
  };
  for(const [n,line] of text.split('\n').entries()){
   let rest=line;
   const lead=/^\s*([^：:\s]{1,24})[：:](?!\/\/)\s*/.exec(rest);
   if(lead&&ids.has(lead[1])){id=ids.get(lead[1]);rest=rest.slice(lead[0].length)}
   else if(lead&&/^[^\d]/.test(lead[1]))throw Error((n+1)+'行目の話者「'+lead[1]+'」を確認してください。');
   if(/\{voice:/i.test(rest.replace(/\{voice:[^}]+\}/g,'')))throw Error((n+1)+'行目の話者の書き方を確認してください。');
   let at=0;
   for(const m of rest.matchAll(/\{voice:([^}]+)\}/g)){
    add(rest.slice(at,m.index));
    if(!ids.has(m[1]))throw Error((n+1)+'行目の話者を確認してください。');
    id=ids.get(m[1]);at=m.index+m[0].length;
   }
   add(rest.slice(at));
  }
  if(!rows.length)throw Error('朗読する文章を入力してください。');
  return rows;
 }
 function report(m,timing){
  if(timing!==undefined){
   if(timing?.continued)m.continued=(m.continued||0)+1;
   if(timing?.primed)m.primed=(m.primed||0)+1;
   if(timing?.prefix_fallback)m.fallback=true;
   for(const name of ['text_ms','sampling_ms','codec_ms','wall_ms','audio_ms'])
    if(Number.isFinite(timing?.[name]))m[name]=(m[name]||0)+timing[name];
  }
  const t=m.turn,lines=[engineNames[m.engine]+'　'+m.count+'区間'];
  const add=(label,n)=>{if(Number.isFinite(n))lines.push(label+'　'+Math.round(n)+' ms')};
  if(m.continued)lines.push('直前の声を使用　'+m.continued+'区間');
  if(m.primed)lines.push('うち先読み済み　'+m.primed+'区間');
  if(m.fallback)lines.push('声を引き継げず通常合成に切り替えました。');
  add('文字起こし',t?.asr);
  add('回答の最初の文字まで',t?.firstText);
  add('回答の生成完了まで',t?.llm);
  if(t&&m.playAt)add('送信から再生開始まで',m.playAt-t.start);
  if(m.playAt)add((t?.early?'先行合成':'合成依頼')+'から再生開始まで',m.playAt-m.start);
  add('合成処理の合計（読み込みを含む）',m.wall_ms);
  add('　文章処理',m.text_ms);add('　音声生成',m.sampling_ms);add('　波形への変換',m.codec_ms);
  add('音声の長さ（等速）',m.audio_ms);
  if(m.wall_ms>0&&m.audio_ms>0)lines.push('合成速度　'+(m.audio_ms/m.wall_ms).toFixed(2)+'倍');
  $('voiceReport').textContent=lines.join('\n');
 }
 return {preview,linkKey,wordKey,report,defaults,read,fill,update,people,moods,detect,decide,pronunciation,cast,quietReply,spokenLine};
})();

window.addEventListener('DOMContentLoaded',()=>{
 const mood=$('manualEmotion');
 for(const [key,[name]] of Object.entries(acting.moods))mood.add(new Option(name,key));
 $('params').addEventListener('change',acting.update);
 $('readTerms').oninput=()=>$('readTerms').setCustomValidity('');
 for(const id of ['readExample','voiceTerms','readTerms','userName','userReading','useTerms','readMode'])$(id).addEventListener('input',acting.preview);
 function edit(remove){
  const word=$('readWord').value.trim(),kana=$('readKana').value.trim(),field=$('readTerms'),msg=$('readEditStatus');
  if(!word||(!remove&&!kana)||/→|->/.test(word)||(!remove&&/→|->/.test(kana))){
   msg.textContent=remove?'削除する表記を入力してください。':'矢印を含めず、表記と読み方を入力してください。';return;
  }
  const rows=field.value.split('\n'),rest=rows.filter(line=>acting.wordKey(line.split(/→|->/)[0].trim())!==acting.wordKey(word));
  const found=rest.length!==rows.length;
  if(remove&&!found){msg.textContent='読み上げ辞書にこの表記はありません。';return}
  if(!remove)rest.push(word+' → '+kana);
  field.value=rest.join('\n').trim();
  if(!acting.wordKey($('readExample').value).includes(acting.wordKey(word)))$('readExample').value=word;
  field.dispatchEvent(new Event('input',{bubbles:true}));
  msg.textContent='「'+word+'」を'+(remove?'削除':found?'更新':'登録')+'しました。設定を保存すると反映されます。';
 }
 $('putReading').onclick=()=>edit(false);
 $('removeReading').onclick=()=>edit(true);
 $('scriptExample').onclick=()=>{
  const field=$('castText');
  field.setRangeText('地の文：朝の公園で二人は出会いました。\nヒナ：やった！ 今日は一緒に遊べるね！\nユイ：まずは、どこへ行きましょうか？\n',field.selectionStart,field.selectionEnd,'end');
  field.focus();
 };
 $('castNames').textContent=[...featuredVoices].map(id=>characters.get(id).name).join('、');
 for(const id of ['castPlay','actingTest','readingTest']){
  $(id).onclick=event=>{
   const settings={...opts,...speechOptions(),...acting.read(),readMode:$('readMode').value,userName:$('userName').value.trim(),voiceTerms:$('voiceTerms').value};
   const field=id==='castPlay'?'castText':id==='readingTest'?'readExample':'emotionExample';
   const text=$(field).value.trim();
   if(!text){$(field).focus();return}
   settings.audition=id;
   readAnswer(event,-1,text,settings);
  };
 }
});

