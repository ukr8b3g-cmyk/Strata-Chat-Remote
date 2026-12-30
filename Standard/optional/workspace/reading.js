'use strict';
// The server only receives matched spans in this utterance. Private dictionaries
// stay with the existing preferences on the client that initiated playback.
const jaReading=(()=>{
 const defaults={ttsReadingMode:'off',readingNumbers:true,readingContext:true,readingTech:true,readingPersonal:true,
  readingCharacters:{},readingChats:{}};
 const {common,tech}=/*PUBLIC_TERMS*/{common:{},tech:{}};
 const flags=['readingNumbers','readingContext','readingTech','readingPersonal'];
 const enabled=o=>o.readMode!=='native'&&['auto','dictionary'].includes(o.ttsReadingMode);
 const active=o=>enabled(o)&&o.ttsReadingMode==='auto'&&o.readingContext;
 function addScoped(o,add){
  const list=(s,label)=>{if(typeof s==='string')for(const [word,read] of terms(s))add(word,read,label)};
  if(o.readingPersonal)list(o.readingCharacters?.[o.ttsCharacter],'キャラクター');
  list(o.readingChats?.[o.readingChatId],'チャット');
 }
 function allowed(s,a,b,rule,o){
  const word=s.slice(a,b);
  if(/^\p{Script=Han}/u.test(word)&&/\p{Script=Han}$/u.test(s.slice(0,a)))return false;
  if(/\p{Script=Han}$/u.test(word)&&/^\p{Script=Han}/u.test(s.slice(b))&&!/^(?:駅|府|県|市|区|町|村|郡|線|港|城|様|氏|さん|君)/u.test(s.slice(b)))return false;
  if(rule.source==='単位'&&o.ttsReadingMode==='auto'&&o.readingNumbers&&/(?:GB|MB|TB|ＧＢ|ＭＢ|ＴＢ)$/i.test(word))return false;
  return true;
 }
 // Revision is opaque. Never send a serialized settings object to the TTS server.
 let priorKey='',revision='';
 function snapshot(settings){
  const o={...settings,readingChatId:settings.readingChatId??current?.id??''};
  const key=JSON.stringify([o.ttsReadingMode,o.readMode,o.userName,o.userReading,o.readTerms,o.useTerms,o.voiceTerms,
   ...flags.map(k=>o[k]),o.readingCharacters,o.readingChats?.[o.readingChatId],o.readingOnce]);
  if(key!==priorKey){priorKey=key;revision=crypto.randomUUID()}
  o.readingRevision=revision;
  return o;
 }
 let preparing=null;
 function warm(o){
  if(!active(o)||preparing)return;
  const profile=voiceProfile(o).tts;
  if(!profile.dialect&&!profile.english_accent)
   preparing=api('reading-warm',{}).catch(()=>{}).finally(()=>{preparing=null});
 }
 function payload(text,o,pronounce=acting.pronunciation(o)){
  if(!enabled(o))return {};
  const hits=[];
  pronounce(text,hits);
  let at=0,pos=0;
  const spans=hits.map(h=>{
   pos+=Array.from(text.slice(at,h.start)).length;
   const start=pos;
   pos+=Array.from(h.word).length;at=h.end;
   return [start,pos,h.word,h.reading,h.source];
  });
  if(o.readingOnce){
   const {word,kana,offset}=o.readingOnce;
   const at=text.startsWith(word,offset)?offset:text.indexOf(word);
   const start=Array.from(text.slice(0,at)).length;
   if(at!==-1)spans.unshift([start,start+Array.from(word).length,word,kana,'今回']);
  }
  return {reading:{mode:o.ttsReadingMode,revision:o.readingRevision,numbers:o.readingNumbers,
    context:o.readingContext,terms:spans}};
 }
 // Keep an indivisible word out of a hard transport split. Speech synthesis has its own smaller limit.
 function blocks(text,o,pronounce){
  if(!enabled(o))return text.match(/[\s\S]{1,480}(?:[。！？!?\n]|$)|[\s\S]{1,480}/gu)||[];
  const result=[],chars=Array.from(text);
  if(chars.length<=480)return [text];
  const hits=[];pronounce(text,hits);
  for(const m of text.matchAll(/(?:[0-9０-９年月日分時：:.,]+|[a-zA-Z0-9_.-]+|[\p{Script=Han}]{2,64})/gu))
   hits.push({start:m.index,end:m.index+m[0].length});
  let offset=0,unit=0;
  while(chars.length-offset>480){
   const section=chars.slice(offset,offset+480).join('');
   let cut=Math.max(...Array.from('。！？!?'+'\n',c=>section.lastIndexOf(c)))+1||section.length;
   for(const h of hits)if(h.start>unit&&h.start<unit+cut&&h.end>unit+cut)cut=h.start-unit;
   const s=section.slice(0,cut);
   result.push(s);unit+=s.length;offset+=Array.from(s).length;
  }
  result.push(chars.slice(offset).join(''));
  return result;
 }
 let characters={},chatId='',character=null,previewSeq=0,timer;
 function updateCharacter(){
  const next=$('ttsCharacter').value;
  if(character!==null)characters[character]=$('readingCharacterTerms').value.trim();
  character=next;
  $('readingWho').textContent='キャラクター別の読み方（'+charactersName(next)+'）';
  $('readingCharacterTerms').value=characters[next]||'';
 }
 function fill(o){
  characters={...o.readingCharacters};character=null;chatId=current?.id||'';
  $('ttsReadingMode').value=enabled({...o,readMode:'auto'})?o.ttsReadingMode:'off';
  for(const id of flags)$(id).checked=o[id]!==false;
  $('readingChatTerms').value=o.readingChats?.[chatId]||'';
  $('readingChatTerms').disabled=!chatId;
  $('readingChatTerms').placeholder=chatId?'日本橋 → にっぽんばし':'チャットを開くと編集できます';
  updateCharacter();
 }
 function draft(){
  const scoped={...characters},chats={...opts.readingChats};
  if(character!==null)scoped[character]=$('readingCharacterTerms').value.trim();
  if(chatId)chats[chatId]=$('readingChatTerms').value.trim();
  const compact=data=>Object.fromEntries(Object.entries(data).filter(([,v])=>typeof v==='string'&&v.trim()));
  return {ttsReadingMode:$('ttsReadingMode').value,...Object.fromEntries(flags.map(id=>[id,$(id).checked])),
   readingCharacters:compact(scoped),readingChats:compact(chats),readingChatId:chatId};
 }
 function check(word,kana){
  if(!word.trim()||Array.from(word).length>64||/[\x00-\x1f\x7f<>\[\]〔〕→]|->/.test(word))throw Error('表記は記号や改行を含めず、64文字以内で入力してください。');
  if(!/^[ぁ-ゖァ-ヺー・ 　]{1,128}$/.test(kana)||!/[ぁ-ゖァ-ヺ]/.test(kana))throw Error('読み方はひらがなかカタカナで128文字以内にしてください。');
 }
 function validate(){
  try{
   const o=draft();
   for(const field of [...Object.values(o.readingCharacters),o.readingChats[chatId]||'']){
    for(const [word,kana] of terms(field))check(word,kana);
   }
   if(enabled({...o,readMode:$('readMode').value})){
    for(const [word,kana] of terms($('readTerms').value)){
     if(/[\x00-\x1f\x7f<>\[\]〔〕]/.test(kana)||kana.length>128||word.length>64)
      throw Error('読み上げ辞書の表記は64文字、読みは128文字以内にし、演技タグを除いてください。');
    }
   }
   delete o.readingChatId;
   return o;
  }catch(e){
   settingsPages.reveal($('readingState'));
   $('readingState').textContent=e.message.replace('読み方 → 表記','表記 → 読み方');
   return null;
  }
 }
 const status={ready:'Mecari は準備完了です。',idle:'Mecari は導入済みです。',loading:'Mecari を準備しています。',missing:'Mecari が未導入のため、辞書と標準ルールを使います。',failed:'Mecari を利用できないため、辞書と標準ルールを使います。'};
 function preview(o){
  const seq=++previewSeq;
  clearTimeout(timer);
  const on=enabled(o),auto=o.ttsReadingMode==='auto';
  $('readingOptions').hidden=!on;
  $('readingCompare').hidden=!on;
  $('readingTest').textContent=on?'補正後を試聴':'読み方を試す';
  for(const id of flags.slice(0,2))$(id).parentElement.hidden=!auto;
  $('readingCharacterTerms').disabled=!o.readingPersonal;
  const label=$('readingState');
  label.textContent=o.readMode==='native'?'原語優先のため、読みを変換しません。':!on?'従来の辞書と単位の読み方を使います。':!auto?'登録した読み方を優先します。Mecari は使いません。':'読み上げる文だけを補正します。';
  if(!on)return false;
  const text=$('readExample').value,profile=voiceProfile(o).tts;
  $('readPreview').textContent=text;$('readHits').textContent='';
  if($('pref-dictionary').hidden||!$('settings').open)return true;
  const data=payload(text,o);
  const dialect=!!(profile.dialect||profile.english_accent);
  timer=setTimeout(async()=>{
   try{
    const result=await api('reading-preview',{...data,text,dialect});
    if(seq!==previewSeq||!$('settings').open)return;
    $('readPreview').textContent=result.spoken;
    $('readHits').textContent=[...new Set(result.changes.map(x=>x.surface+' → '+x.reading+'（'+x.source+'）'))].join('、')||'補正する語はありません。';
    if(auto&&dialect)label.textContent='方言・英語訛りの声では辞書だけを使います。';
    else if(active(o))label.textContent=status[result.engine]||'';
   }catch(e){if(seq===previewSeq)label.textContent='読み方を確認できませんでした。'+message(e)}
  },160);
  return true;
 }
 function scopedLine(old,word,kana){
  const key=acting.wordKey(word);
  return [...(old||'').split('\n').filter(line=>line.trim()&&acting.wordKey(line.split(/→|->/)[0].trim())!==key),word+' → '+kana].join('\n');
 }
 const voiceName=()=>desk.presets[opts.ttsCharacter]?.name||charactersName(opts.ttsCharacter);
 const charactersName=id=>[...$('ttsCharacter').options].find(x=>x.value===id)?.textContent.trim().split(/　/)[0]||id||'指定なし';
 let selectedOffset=0;
 function openFix(content,text){
  const sel=getSelection();
  const selected=sel.rangeCount&&content.contains(sel.anchorNode)&&content.contains(sel.focusNode)?sel.toString().trim():'';
  const plain=content.innerText||text;
  let at=plain.indexOf(selected);
  if(selected&&sel.rangeCount){
   const r=sel.getRangeAt(0).cloneRange();
   r.selectNodeContents(content);r.setEnd(sel.getRangeAt(0).startContainer,sel.getRangeAt(0).startOffset);
   const guess=r.toString().length;
   if(plain.startsWith(selected,guess))at=guess;
  }
  const end=Math.max(at,0)+selected.length;
  const before=plain.slice(0,Math.max(at,0)).split(/[。！？!?\n]/).at(-1);
  const after=plain.slice(end).match(/^[^。！？!?\n]*[。！？!?]?/u)[0];
  $('fixLine').value=(before+selected+after).trim()||plain.trim();
  selectedOffset=before.trimStart().length;
  $('fixWord').value=selected;
  $('fixKana').value='';
  $('fixScope').value='once';$('fixScope').onchange();
  $('readingFixStatus').textContent='';
  $('readingFix').showModal();
  $(selected?'fixKana':'fixWord').focus();
 }
 function attach(content,tools,text){
  content.addEventListener('contextmenu',event=>{
   const s=getSelection();
   if(!s.isCollapsed&&content.contains(s.anchorNode)&&content.contains(s.focusNode)){
    event.preventDefault();openFix(content,text);
   }
  });
  const b=button('読みを修正',null,()=>openFix(content,text));
  b.onmousedown=e=>e.preventDefault();tools.append(b);
 }
 function fix(event,save){
  const note=$('readingFixStatus');
  if(speech?.button===event.currentTarget){endSpeech();return}
  const word=$('fixWord').value.trim(),kana=$('fixKana').value.trim(),scope=$('fixScope').value;
  const line=$('fixLine').value.trim();
  try{
   check(word,kana);
   if(!line.includes(word))throw Error('試聴する文に含まれる表記を入力してください。');
   const o={...opts,readMode:opts.readMode==='native'?'auto':opts.readMode,ttsReadingMode:enabled(opts)?opts.ttsReadingMode:'dictionary'};
   const who=opts.ttsCharacter,id=current?.id;
   if(save&&scope!=='once'){
    if(scope==='chat'&&!id)throw Error('チャットを開いてください。');
    if(scope==='chat')o.readingChats={...opts.readingChats,[id]:scopedLine(opts.readingChats?.[id],word,kana)};
    if(scope==='character'){
     o.readingPersonal=true;
     o.readingCharacters={...opts.readingCharacters,[who]:scopedLine(opts.readingCharacters?.[who],word,kana)};
    }
    if(scope==='all')o.readTerms=scopedLine(opts.readTerms,word,kana);
    const hits=[];acting.pronunciation({...o,readingChatId:id})(line,hits);
    if(!hits.some(h=>h.word===word&&h.reading===kana))throw Error('他の登録語が優先されるか、単語の途中です。前後を含めて登録してください。');
    localStorage.setItem('prefs',JSON.stringify(o));Object.assign(opts,o);
    note.textContent='「'+word+'」の読み方を保存しました。';
    return;
   }
   if(window.voiceTalk?.active?.()||speech)throw Error('音声会話・読み上げを止めてから試してください。');
   o.audition='readingFix';
   o.readingOnce={word,kana,offset:selectedOffset};
   readAnswer(event,-1,line,o);
  }catch(e){note.textContent=e.message}
 }
 window.addEventListener('DOMContentLoaded',()=>{
  $('ttsCharacter').addEventListener('change',()=>{updateCharacter();acting.preview()});
  for(const id of ['ttsReadingMode',...flags,'readingCharacterTerms','readingChatTerms','ttsDialect','ttsAccent']){
   $(id).addEventListener('input',()=>acting.preview());
  }
  new MutationObserver(()=>{if(!$('pref-dictionary').hidden)acting.preview()}).observe($('pref-dictionary'),{attributes:true,attributeFilter:['hidden']});
  $('settings').addEventListener('close',()=>{clearTimeout(timer);previewSeq++});
  for(const id of ['fixLine','fixKana','fixWord','fixScope'])$(id).oninput=()=>$('readingFixStatus').textContent='';
  $('fixScope').onchange=()=>{
   const once=$('fixScope').value==='once';
   $('fixApply').textContent=once?'この文を読み直す':'読み方を保存';
   $('fixHelp').textContent=once?'選んだ文だけを読み直します。会話の本文と辞書は変わりません。':
    (opts.readMode==='native'?'保存すると外国語の読み方が「自動」になります。':'')+
    (!enabled(opts)?'保存すると「辞書のみ」が有効になります。':'')+
    ($('fixScope').value==='character'?'「'+voiceName()+'」の辞書に登録します。':'次の読み上げから反映します。');
  };
  $('fixTry').onclick=e=>fix(e,false);
  $('fixApply').onclick=e=>fix(e,true);
  $('readingFix').addEventListener('close',()=>{if(speech?.button?.closest('dialog')===$('readingFix'))endSpeech()});
 });
 return {defaults,enabled,active,common,tech,addScoped,allowed,snapshot,warm,payload,blocks,fill,draft,validate,preview,attach};
})();
