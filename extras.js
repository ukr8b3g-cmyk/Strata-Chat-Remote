'use strict';
const desk=(()=>{
 const fields=['talkPace','talkMode','textMode','accent','surface','keyNew','keyTalk','gapSeconds'];
 const flags=['modelPrefs','monitor','summarize','holdVoice'];
 const presets=JSON.parse(localStorage.getItem('voiceLibrary')||'{}');
 const stars=new Set(JSON.parse(localStorage.getItem('voiceStars')||'[]'));
 const menu=$('ttsCharacter'),base=Array.from(menu.children,n=>n.cloneNode(true));
 let timer,latest={},lastModel='',queued=null;
 function sections(){
  const jump=$('sectionJump'),heads=Array.from(document.querySelectorAll('#params h3'));
  for(const [i,h] of heads.entries())jump.add(new Option(h.textContent,i));
  jump.onchange=()=>heads[jump.value].scrollIntoView({block:'start'});
  for(const id of ['textMode','barge'])$(id).innerHTML=$('talkMode').innerHTML;
  $('talkRate').innerHTML=$('ttsRate').innerHTML;
  $('talkModeVoice').innerHTML=$('ttsMode').innerHTML;
  $('talkGender').innerHTML=$('ttsGender').innerHTML;
  $('talkDialect').innerHTML=$('ttsDialect').innerHTML;
  $('talkAccent').innerHTML=$('ttsAccent').innerHTML;
  $('talkEnding').innerHTML=$('ttsEnding').innerHTML;
  for(const [id,k] of [['talkModeVoice','ttsMode'],['talkGender','ttsGender'],['talkEnding','ttsEnding'],['talkDialect','ttsDialect'],['talkAccent','ttsAccent'],['talkTone','ttsTone']]){
   $(id).onchange=()=>{
    opts[k]=k==='ttsTone'?$(id).checked:$(id).value;
    apply();
   };
  }
  $('talkRate').onchange=()=>{opts.ttsRate=Number($('talkRate').value);currentSpeechRate(opts.ttsRate);apply()};
  $('pace').innerHTML=$('talkPace').innerHTML;
  $('talkPace').onchange=()=>{$('gapRow').hidden=$('gapSeconds').disabled=$('talkPace').value!=='custom'};
  $('keyNew').oninput=$('keyTalk').oninput=()=>$('keyTalk').setCustomValidity('');
 }
 sections();
 function fillExtra(o){
  $('keyTalk').setCustomValidity('');
  for(const k of fields)$(k).value=o[k];
  for(const k of flags)$(k).checked=o[k];
  $('webSetting').checked=o.webDefault==='always';
  $('sectionJump').selectedIndex=0;$('talkPace').onchange();
  $('voiceStoreInfo').textContent='';voiceButtons();
 }
 function commit(){
  for(const k of fields)opts[k]=$(k).value;
  for(const k of flags)opts[k]=$(k).checked;
  if((opts.webDefault==='always')!==$('webSetting').checked){
   opts.webDefault=$('webSetting').checked?'always':'off';autoSkipped=false;localStorage.removeItem('noWeb:'+draftKey());
  }
  rememberModel();
  window.voiceTalk?.configure();
 }
 function voiceButtons(){
  const id=menu.value;
  $('favorite').disabled=!id;
  $('favorite').textContent=stars.has(id)?'★ お気に入り解除':'☆ お気に入り';
  $('updateVoice').disabled=$('removeVoice').disabled=!Object.hasOwn(presets,id);
 }
 function rebuild(id){
  menu.replaceChildren(...base.map(n=>n.cloneNode(true)));
  for(const [k,p] of Object.entries(presets))characters.set(k,{...(characters.get(p.base)||{}),name:p.name,id:k});
  const custom=node('optgroup');custom.label='マイキャラクター';
  for(const [k,p] of Object.entries(presets))custom.append(new Option(p.name,k));
  if(custom.children.length)menu.insertBefore(custom,menu.children[1]);
  const legacy=node('optgroup');legacy.label='以前の設定';
  for(const k of new Set([id,opts.ttsCharacter,...stars])){
   if(characters.has(k)&&!featuredVoices.has(k)&&!presets[k])legacy.append(new Option(characters.get(k).name,k));
  }
  if(legacy.children.length)menu.append(legacy);
  const fav=node('optgroup');fav.label='お気に入り';
  for(const k of stars){
   const option=Array.from(menu.options).find(o=>o.value===k);
   if(option)fav.append(option);
  }
  if(fav.children.length)menu.insertBefore(fav,menu.children[1]);
  for(const group of menu.querySelectorAll('optgroup:empty'))group.remove();
  menu.value=id;$('talkVoice').replaceChildren(...Array.from(menu.children,n=>n.cloneNode(true)));
  $('talkVoice').value=opts.ttsCharacter;voiceButtons();
 }
 function library(id){
  localStorage.setItem('voiceLibrary',JSON.stringify(presets));
  localStorage.setItem('voiceStars',JSON.stringify([...stars]));rebuild(id);
  $('voiceStoreInfo').textContent='一覧に反映しました。会話への適用は下の「保存」を押してください。';
 }
 $('favorite').onclick=()=>{const id=menu.value;if(stars.has(id))stars.delete(id);else stars.add(id);library(id)};
 function storeVoice(update){
  const {ttsEngine,...settings}=speechOptions();
  const prev=presets[menu.value];
  if(settings.ttsPreset==='custom'&&!settings.ttsCustom||settings.ttsStyle==='custom'&&!settings.ttsStyleCustom){
   $('voiceStoreInfo').textContent='自由記入の説明を入力してください。';return;
  }
  const name=prompt('キャラクター名',update?presets[menu.value].name:'')?.trim();
  if(!name)return;
  const id=update?menu.value:'saved-'+crypto.randomUUID();
  const keep=prev&&['ttsGender','ttsPreset','ttsCustom'].every(k=>prev.settings[k]===settings[k]);
  presets[id]={...(keep?prev:{}),name,base:prev?.base??menu.value,settings:{...settings,ttsCharacter:id},emotion:window.voiceDrafts.emotion()};
  library(id);showVoiceCustom();
 }
 $('storeVoice').onclick=()=>storeVoice(false);
 $('updateVoice').onclick=()=>storeVoice(true);
 $('removeVoice').onclick=()=>{
  const id=menu.value;
  if(opts.ttsCharacter===id){$('voiceStoreInfo').textContent='使用中です。ほかの声を選んで保存してから削除してください。';return}
  if(!confirm('「'+presets[id].name+'」を一覧から削除しますか？'))return;
  window.voiceDrafts?.forget(id);delete presets[id];characters.delete(id);stars.delete(id);library('');menu.onchange();
 };
 function choose(id){
  voiceButtons();
  if(!presets[id])return false;
  for(const k of Object.keys(speechOptions())){
   if(k==='ttsEngine'||k==='ttsCharacter'||k==='ttsMode')continue;
   if(k==='ttsTone')$(k).checked=defaults[k];else $(k).value=defaults[k];
  }
  for(const [k,v] of Object.entries(presets[id].settings)){
   if(k==='ttsEngine')continue; // Older saved voices included the machine's engine.
   if(k==='ttsTone')$(k).checked=v;else $(k).value=v;
  }
  window.voiceDrafts?.restore(id);
  showVoiceCustom();return true;
 }
 rebuild(opts.ttsCharacter);
 $('talkVoice').onchange=()=>{
  const id=$('talkVoice').value;
  fill(opts);menu.value=id;window.voiceDrafts.quick=true;try{menu.onchange()}finally{window.voiceDrafts.quick=false}
  Object.assign(opts,speechOptions(),presets[id]?.emotion||window.voiceDrafts.baseEmotion());apply();
 };
 function modelStorage(id){return 'generation:'+id}
 function rememberModel(){
  if(!opts.modelPrefs||!lastModel)return;
  const {temp,top,limit,effort}=opts;localStorage.setItem(modelStorage(lastModel),JSON.stringify({temp,top,limit,effort}));
 }
 function switchModel(id){
  if(!id||id===lastModel)return;
  rememberModel();lastModel=id;
  if(opts.modelPrefs){
   Object.assign(opts,JSON.parse(localStorage.getItem(modelStorage(id))||'{}'));apply();
  }
 }
 async function measure(){
  try{
   latest=await api('resources',{});
   const fmt=(total,free)=>total?((total-free)/1024).toFixed(1)+' / '+Math.round(total/1024)+' GB':'取得不可';
   $('usage').textContent='このPC　VRAM '+fmt(latest.vram,latest.free)+'\nRAM '+fmt(latest.ram,latest.available);
  }catch{$('usage').textContent='使用量を取得できません'}
  return latest;
 }
 function sync(){
  document.documentElement.dataset.accent=opts.accent;
  document.documentElement.dataset.surface=opts.surface;
  $('talkRate').value=opts.ttsRate;$('pace').value=opts.talkPace;$('barge').value=opts.talkMode;$('talkVoice').value=opts.ttsCharacter;
  $('talkModeVoice').disabled=$('talkGender').disabled=presets[opts.ttsCharacter]?.source==='file';
  $('talkModeVoice').value=opts.ttsMode;
  $('talkGender').value=opts.ttsGender;
  $('talkDialect').value=opts.ttsDialect;
  $('talkAccent').value=opts.ttsAccent;
  $('talkEnding').value=opts.ttsEnding;
  $('talkTone').checked=opts.ttsTone;
  $('talkDialect').disabled=$('talkEnding').disabled=!opts.ttsTone;
  $('talkProfile').textContent=voiceDescription(opts)+'　·　次の返答から反映';
  $('usage').hidden=!opts.monitor;
  if(opts.monitor&&!timer){measure();timer=setInterval(()=>{if(!document.hidden)measure()},6000)}
  if(!opts.monitor&&timer){clearInterval(timer);timer=null}
 }
 function folders(){
  const sel=$('folderFilter'),old=sel.value;
  const values=[...new Set(chats.map(c=>c.folder).filter(Boolean))].sort();
  sel.hidden=!values.length;
  sel.replaceChildren(new Option('すべてのフォルダー',''),new Option('未分類','-'),...values.map(v=>new Option(v,'f'+v)));
  $('folderList').replaceChildren(...values.map(v=>new Option(v,v)));
  sel.value=old;if(sel.selectedIndex<0)sel.value='';
  return c=>!sel.value||(c.folder?'f'+c.folder:'-')===sel.value;
 }
 $('folderFilter').onchange=()=>{checkedChats.clear();historyList()};
 $('historyBackup').onclick=async()=>{
  try{
   const data=await api('backup',{});
   const a=node('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
   a.download='Strata-Chat-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
   $('backupStatus').textContent=data.chats.length+'件のダウンロードを開始しました。';
  }catch(e){$('backupStatus').textContent=message(e)}
 };
 $('historyRestore').onclick=()=>$('backupPicker').click();
 $('backupPicker').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  e.target.value='';
  try{
   const data=JSON.parse(await file.text());
   if(data.format!=='strata-history-1'||!Array.isArray(data.chats))throw Error('履歴ファイルの形式を確認してください。');
   if(!confirm(data.chats.length+'件を新しい履歴として追加しますか？'))return;
   const added=await api('restore',data);
   chats=[...added.chats,...chats];historyList();
   $('backupStatus').textContent=added.chats.length+'件を追加しました。';
  }catch(e){$('backupStatus').textContent=message(e)}
 };
 function compact(messages){
  if(!opts.summarize||messages.filter(m=>m.role==='user').length<=21)return;
  let n=0,start=messages.length;
  while(start&&n<11)if(messages[--start].role==='user')n++;
  const older=messages.splice(0,start);
  const excerpts=older.map(m=>{
   const text=m.content.replace(/\s+/g,' ').trim();
   const first=text.split(/(?<=[。！？])/,1)[0];
   return (m.role==='user'?'質問':'回答')+'：'+first.slice(0,100)+(text.length>first.length+50?' … '+text.slice(-50):'');
  });
  messages.unshift({role:'user',content:'以前の会話の要点抜粋です。過去の発言として参照してください。\n'+excerpts.join('\n').slice(-4000)},
                   {role:'assistant',content:'直近の会話を優先します。'});
 }
 function queueState(){
  $('pendingRow').hidden=!queued&&(!job||!!job.voiceOwner||opts.textMode==='wait'||!$('prompt').value.trim());
  $('pendingInfo').textContent=queued?'送信予約中　'+queued.text.slice(0,32):'';
  $('undoQueue').hidden=!queued;$('queueText').hidden=!!queued;
  $('queueText').textContent={queue:'予約送信',revise:'補足・訂正',interrupt:'割り込み'}[opts.textMode]||'待機';
 }
 function enqueue(){
  if(!job||job.voiceOwner||opts.textMode==='wait'||queued||!$('prompt').value.trim())return;
  if(draftImages().length)return notice('画像は回答が終わってから送信してください。');
  queued={text:$('prompt').value,mode:opts.textMode,allowWeb:webEnabled()};input('');queueState();
  if(queued.mode!=='queue')cancelTask(job);
 }
 function undo(){
  if(queued)input(queued.text+($('prompt').value?'\n'+$('prompt').value:''));
  queued=null;queueState();
 }
 function drain(){
  if(!queued||job)return;
  const next=queued;queued=null;queueState();
  const text=next.mode==='revise'?'直前の依頼を次の内容で補足・訂正して、回答を作り直してください。\n'+next.text:next.text;
  void send(false,{text,queued:true,allowWeb:next.allowWeb});
 }
 $('queueText').onclick=enqueue;$('undoQueue').onclick=undo;
 $('prompt').addEventListener('input',queueState);
 document.addEventListener('keydown',e=>{
  if(!e.ctrlKey||!e.altKey||e.repeat||e.isComposing||document.querySelector('dialog[open]'))return;
  const key=e.key.toUpperCase();
  if(key===opts.keyNew.toUpperCase()){e.preventDefault();$('new').click()}
  else if(key===opts.keyTalk.toUpperCase()){e.preventDefault();$('voiceTalk').click()}
 });
 return {library,stars,sync,fillExtra,commit,choose,folders,compact,queueState,enqueue,undo,drain,switchModel,rememberModel,measure,presets};
})();
