'use strict';
// One form keeps unsaved values intact while moving between settings pages.
const settingsPages=(()=>{
 const nav=$('prefNav'),jump=$('sectionJump'),body=$('prefBody');
 const query=$('prefQuery'),results=$('prefResults');
 const pages=[...body.querySelectorAll('.prefPage')];
 const controls=new Map();
 let group='',current;
 function dismiss(){results.hidden=true;query.value='';results.replaceChildren()}
 function select(page,focus=false){
  if(!page)return;
  dismiss();
  if(current!==page){
   if(current){current.hidden=true;controls.get(current).removeAttribute('aria-current')}
   page.hidden=false;controls.get(page).setAttribute('aria-current','page');
  }
  current=page;jump.value=page.id;
  void refreshEngine();
  body.scrollTop=0;
  localStorage.setItem('settingsPage',page.id);
  const b=controls.get(page);
  if(b.offsetTop<nav.scrollTop||b.offsetTop+b.offsetHeight>nav.scrollTop+nav.clientHeight)
   nav.scrollTop=Math.max(0,b.offsetTop-nav.clientHeight/2);
  if(focus)page.querySelector('h3').focus({preventScroll:true});
 }
 // The same navigation order is used for the sidebar, compact menu and keyboard.
 const groups=[
  ['基本',['chat','model','presets','display']],
  ['音声とキャラクター',['talk','mic','voice','acting','dictionary','library','avatar']],
  ['画像と歌',['art','song']],
  ['記憶とシステム',['memory','performance','backup','keys']]
 ];
 for(const [label,ids] of groups)for(const id of ids){
  const page=$('pref-'+id);
  const title=page.querySelector('h3');title.tabIndex=-1;
  if(group!==label){
   group=label;nav.append(node('div','prefGroup',group));
  }
  const b=button(title.textContent,page.dataset.icon,()=>select(page));
  b.type='button';b.setAttribute('aria-controls',page.id);
  nav.append(b);controls.set(page,b);jump.add(new Option(title.textContent,page.id));
 }
 jump.onchange=()=>select($(jump.value));
 for(const b of body.querySelectorAll('[data-page]'))b.onclick=()=>select($('pref-'+b.dataset.page),true);
 function reveal(field){
  const page=field.closest('.prefPage');
  if(!page)return;
  if(current!==page)select(page);
  const d=field.closest('details');if(d)d.open=true;
  field.scrollIntoView({block:'nearest'});
 }
 // Reveal the first invalid input before the browser attempts to focus it.
 let validating=false;
 $('params').addEventListener('invalid',e=>{
  if(validating){e.preventDefault();return}
  validating=true;reveal(e.target);queueMicrotask(()=>{validating=false});
 },true);
 const aliases={companionPreset:'Lite Standard Advanced 構成 軽量 CPU 日本語会話 会話設定',temp:'temperature',top:'topp',topK:'topk',exclusive:'アンロード 解放 メモリ 排他',
  ttsEngine:'TTS Irodori 読み上げエンジン',voiceEngine:'マイク 文字起こし Haas 音声入力',
  webSetting:'ネット 検索 ウェブ',loopSetting:'Web 調査 ループ 追加検索',userName:'名前 ニックネーム',closeTray:'常駐',autoLaunch:'スタートアップ',
  ttsCharacter:'キャラクター ボイス',talkPace:'無音 マイク',voicePet:'ペット',limit:'出力上限',
  ecoPrefs:'エコ 自発行動 独り言 通知 リマインダー GPU',imageDetail:'画像認識 画像解析 OCR Vision',
  meguru:'めぐる メグル 相づち',voiceContinuity:'声質 発話 連続性',artKeepDays:'画像保存 期限 履歴',memoryMode:'長期記憶 覚える'};
 const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[\s・_-]+/g,'');
 // Index only labels, never the user's field values. Dynamic preset changes
 // invalidate the index, while conditional visibility is checked at selection time.
 let index;
 new MutationObserver(()=>{index=null}).observe(body,{childList:true,subtree:true,characterData:true});
 function labels(){
  const items=[];
  for(const page of pages){
   const name=page.querySelector('h3').textContent;
   for(const el of page.querySelectorAll('h3,h4,label,button:not(.pageLink),summary')){
    const field=el.control||el;
    const text=[...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim();
    if(text)items.push({el,field,name,text,key:norm(text),alias:norm(aliases[field.id]||'')});
   }
  }
  return items;
 }
 function search(){
  const q=norm(query.value);
  results.replaceChildren();results.hidden=!q;
  if(!q)return;
  const matches=[];
  for(const row of index??=labels()){
   const {el,key,alias}=row;
   const rank=key===q?0:key.includes(q)?1:alias.includes(q)?2:3;
   if(rank<3&&!el.closest('[hidden]:not(.prefPage)'))matches.push({...row,rank});
  }
  for(const {el,field,name,text} of matches.sort((a,b)=>a.rank-b.rank)){
   const b=node('button');b.type='button';
   b.append(node('span','',text));if(text!==name)b.append(node('small','',name));
   b.onclick=()=>{
    dismiss();reveal(field);el.scrollIntoView({block:'center'});
    (field.matches('input,select,textarea,button,summary')&&!field.disabled?field:current.querySelector('h3')).focus({preventScroll:true});
    if(!matchMedia('(prefers-reduced-motion:reduce)').matches)
     el.animate([{background:'var(--tint)'},{background:'transparent'}],{duration:1200});
   };
   results.append(b);
  }
  if(!matches.length)results.append(node('p','','該当する設定がありません'));
 }
 query.oninput=search;
 const box=query.parentElement;
 box.addEventListener('keydown',e=>{
  if(e.isComposing||results.hidden)return;
  const items=[...results.children].filter(el=>el.tagName==='BUTTON');
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();dismiss();query.focus()}
  if(e.key==='Enter'&&e.target===query){e.preventDefault();items[0]?.click()}
  if(['ArrowDown','ArrowUp'].includes(e.key)){
   e.preventDefault();(items[items.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)]||query).focus();
  }
 });
 box.addEventListener('focusout',e=>{if(!box.contains(e.relatedTarget))dismiss()});
 $('settings').addEventListener('close',dismiss);
 function open(){
  select(pages.find(p=>p.id===localStorage.getItem('settingsPage'))||pages[0]);
 }
 return {open,reveal};
})();
const desk=(()=>{
 const fields=['imageDetail','contextMode','talkPace','talkMode','textMode','accent','surface','keyNew','keyTalk','gapSeconds'];
 const flags=['contextRefs','contextShift','contextMemory','contextSpeech','exclusive','modelPrefs','monitor','summarize','holdVoice'];
 const presets=JSON.parse(localStorage.getItem('voiceLibrary')||'{}');
 const stars=new Set(JSON.parse(localStorage.getItem('voiceStars')||'[]'));
 const localVoice='saved-local-miu';
 const menu=$('ttsCharacter'),base=Array.from(menu.children,n=>n.cloneNode(true));
 let timer,latest={},lastModel='',queued=null;
 function sections(){
  for(const id of ['textMode','barge'])$(id).innerHTML=$('talkMode').innerHTML;
  $('textMode').querySelector('[value="duplex"]')?.remove();
  $('talkRate').innerHTML=$('ttsRate').innerHTML;
  $('talkBackchannel').innerHTML=$('backchannel').innerHTML;
  $('talkMeguru').onchange=()=>{
   opts.meguru=$('meguru').checked=$('talkMeguru').checked;
   apply();
  };
  $('talkBackchannel').onchange=()=>{
   opts.backchannel=$('backchannel').value=$('talkBackchannel').value;
   apply();
  };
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
 function contextHelp(){
  const mode=$('contextMode').value,none=$('turns').value==='0';
  $('contextHelp').textContent=none?'「今回の質問のみ」では前の会話を参照しません。':({
   off:'文脈の補足を行いません。選択した履歴は送信します。',
   light:'短い指示だけを加えます。以前の条件の抜粋は作りません。',
   auto:'「それについて詳しく」などの追い質問に、直前の話題を添えます。',
   strong:'毎回、直近のやり取りと以前の条件を補足します。入力が長くなります。'
  })[mode];
  for(const id of ['contextRefs','contextShift','contextSpeech','contextMemory'])$(id).disabled=none||mode==='off'||(id==='contextMemory'&&mode==='light');
 }
 for(const id of ['turns','contextMode'])$(id).addEventListener('change',contextHelp);
 function fillExtra(o){
  $('keyTalk').setCustomValidity('');
  for(const k of fields)$(k).value=o[k];
  for(const k of flags)$(k).checked=o[k];
  contextHelp();
  $('webSetting').checked=o.webDefault==='always';
  $('loopSetting').checked=o.webLoop&&$('webSetting').checked;
  $('loopSetting').disabled=!config?.agentLoop;
  $('loopSteps').value=o.loopSteps;
  $('loopGuide').value=o.loopGuide;
  $('loopLog').checked=o.loopLog;
  loopHint();
  $('talkPace').onchange();
  $('voiceStoreInfo').textContent='';voiceButtons();
 }
 function commit(){
  for(const k of fields)opts[k]=$(k).value;
  for(const k of flags)opts[k]=$(k).checked;
  if((opts.webDefault==='always')!==$('webSetting').checked){
   opts.webDefault=$('webSetting').checked?'always':'off';autoSkipped=false;localStorage.removeItem('noWeb:'+draftKey());
  }
  if(opts.webDefault==='off')revokeWeb();
  opts.webLoop=opts.webDefault==='always'&&$('loopSetting').checked&&!$('loopSetting').disabled;
  opts.loopSteps=Number($('loopSteps').value);
  opts.loopGuide=$('loopGuide').value;
  opts.loopLog=$('loopLog').checked;
  rememberModel();
  window.voiceTalk?.configure?.();
 }
 function voiceButtons(){
  const id=menu.value;
  $('favorite').disabled=!id;
  $('favorite').textContent=stars.has(id)?'★ お気に入り解除':'☆ お気に入り';
  $('updateVoice').disabled=$('removeVoice').disabled=id===localVoice||!Object.hasOwn(presets,id);
 }
 function rebuild(id){
  menu.replaceChildren(...base.map(n=>n.cloneNode(true)));
  for(const [k,p] of Object.entries(presets))characters.set(k,{...(characters.get(p.base)||{}),name:p.name,id:k});
  const custom=node('optgroup');custom.label='マイキャラクター';
  for(const [k,p] of Object.entries(presets)){
   if(k===localVoice)menu.insertBefore(new Option('ミュー　穏やかで少しお茶目',k),menu.children[1]);
   else custom.append(new Option(p.name,k));
  }
  if(custom.children.length)menu.insertBefore(custom,menu.children[1]);
  const legacy=node('optgroup');legacy.label='以前の設定';
  for(const k of new Set([id,opts.ttsCharacter,...stars])){
   if(characters.has(k)&&!retiredVoices.has(k)&&!featuredVoices.has(k)&&!presets[k])legacy.append(new Option(characters.get(k).name,k));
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
  window.memoryUI?.showTarget();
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
  presets[id]={...(keep?prev:{}),name,base:prev?.base??menu.value,settings:{...settings,ttsCharacter:id},emotion:window.voiceDrafts.emotion(),
   identity:prev?.identity?{...prev.identity,name}:undefined,portraits:prev?.portraits};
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
 function rememberModel(){
  if(!opts.modelPrefs||!lastModel)return;
  const {temp,top,topK,samplingAuto,limit,effort}=opts;
  localStorage.setItem(lastModel,JSON.stringify({temp,top,topK,samplingAuto,limit,effort}));
 }
 function switchModel(id){
  if(!id)return;
  const key='generation:'+modelKey()+':'+id;
  if(lastModel===key)return;
  const first=!lastModel;
  rememberModel();lastModel=key;
  if(opts.modelPrefs){
   const current=localStorage.getItem(key),legacy=localStorage.getItem('generation:'+id);
   if(current||legacy){
    const stored=JSON.parse(current||legacy);
    Object.assign(opts,{topK:0,samplingAuto:false},stored);
   }else if(!first||localStorage.getItem('generation:initialized')){
    for(const k of ['temp','top','topK','samplingAuto','limit','effort'])opts[k]=defaults[k];
   }
   localStorage.setItem('generation:initialized','1');
  }
  Object.assign(opts,samplingFor(opts,id));
  rememberModel();apply();
 }
 // Share only an in-flight status read, never a stale allocation decision.
 let measuring;
 function measure(){
  return measuring??=readResources().finally(()=>{measuring=null});
 }
 async function readResources(){
  try{
   latest=await api('resources',{});
   window.proactive?.sample(latest);
   const fmt=(total,free)=>total?((total-free)/1024).toFixed(1)+' / '+Math.round(total/1024)+' GB':'取得不可';
   $('usage').textContent='このPC　VRAM '+fmt(latest.vram,latest.free)+'\nRAM '+fmt(latest.ram,latest.available);
  }catch{$('usage').textContent='使用量を取得できません'}
  return latest;
 }
 function sync(){
  document.documentElement.dataset.accent=opts.accent;
  document.documentElement.dataset.surface=opts.surface;
  $('talkRate').value=opts.ttsRate;$('pace').value=opts.talkPace;$('barge').value=opts.talkMode;$('talkVoice').value=opts.ttsCharacter;
  $('talkBackchannel').value=opts.backchannel;
  $('talkMeguru').checked=opts.meguru;
  $('talkModeVoice').disabled=$('talkGender').disabled=presets[opts.ttsCharacter]?.source==='file';
  $('talkModeVoice').value=opts.ttsMode;
  $('talkGender').value=opts.ttsGender;
  $('talkDialect').value=opts.ttsDialect;
  $('talkAccent').value=opts.ttsAccent;
  $('talkEnding').value=opts.ttsEnding;
  $('talkTone').checked=opts.ttsTone;
  $('talkDialect').disabled=$('talkEnding').disabled=!opts.ttsTone;
  const role=duties.label(opts);
  $('talkProfile').textContent=[voiceDescription(opts),role,'次の返答から反映'].filter(Boolean).join('　·　');
  $('talkVoice').title=role||'声の名前';
  duties.decorate($('talkVoice'),opts);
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
  return true;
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
  queued={text:$('prompt').value,mode:opts.textMode,...webPermission()};input('');queueState();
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
  void send(false,{text,queued:true,permission:next});
 }
 $('queueText').onclick=enqueue;$('undoQueue').onclick=undo;
 $('prompt').addEventListener('input',queueState);
 document.addEventListener('keydown',e=>{
  if(!e.ctrlKey||!e.altKey||e.repeat||e.isComposing||document.querySelector('dialog[open]'))return;
  const key=e.key.toUpperCase();
  if(key===opts.keyNew.toUpperCase()){e.preventDefault();$('new').click()}
  else if(key===opts.keyTalk.toUpperCase()){e.preventDefault();$('voiceTalk').click()}
 });
 return {library,stars,sync,fillExtra,commit,choose,folders,compact,queueState,enqueue,undo,drain,hasQueue:()=>!!queued,switchModel,rememberModel,measure,presets};
})();

// Only portable fields are accepted. Never assign the imported object to opts.
const configLibrary=(()=>{
 const key='chat.configPresets.v1',menu=$('configPreset'),name=$('configName');
 const hint='選択後、下の「保存」で反映します。JSONにはシステムプロンプトと声の説明も含まれます。';
 const note=text=>{$('configNote').textContent=text};
 const builtins=[
  ['日常会話',.7,.9,0,'none','voice','自然な日本語で、まず短く答えてください。'],
  ['調査・検討',.3,.9,0,'medium','voice','根拠と推測を区別し、不確かな点は明記してください。'],
  ['小説・創作',1,.95,0,'none','voice','情景と会話を大切にし、指定された文体や視点を守ってください。'],
  ['正確性優先',.2,.85,0,'medium','voice','事実と仮定を区別し、数値と固有名詞を慎重に扱ってください。'],
  ['ベンチマーク',0,1,0,'none','off','']
 ].map(([name,temp,top,limit,effort,readScope,system])=>({name,settings:{temp,top,limit,effort,readScope,system}}));
 const voiceKeys=Object.keys(speechOptions());
 const emotions=['emotionLevel','actingLevel','manualEmotion','autoEmotion','modelEmotion','personalActing','petEmotion'];
 const portable=['temp','top','topK','samplingAuto','limit','system','effort','readScope','readMode',...voiceKeys,...emotions];
 const validName=n=>typeof n==='string'&&n.trim()&&n.length<=48&&!/[\x00-\x1f]/.test(n);
 function validate(data){
  if(data?.format!=='strata-chat-settings-v1'||!validName(data.name)||!data.settings)throw Error('Strata Chat の設定JSONを選んでください。');
  const s=data.settings,clean={};
  for(const id of portable){
   const v=Object.hasOwn(s,id)?s[id]:id==='topK'?0:id==='samplingAuto'?false:undefined,field=$(id==='effort'?'configEffort':id);
   const invalid=()=>{throw Error('設定の値を確認してください（'+id+'）。')};
   if(typeof v!==(id==='readScope'?'string':typeof defaults[id]))invalid();
   if(id==='samplingAuto'){clean[id]=v;continue}
   if(id==='limit'){
    if(!Number.isInteger(v)||v<0||v>1048576)invalid();
   }else if(field.tagName==='SELECT'){
    if(!Array.from(field.options).some(x=>x.value===String(v))){
     if(id==='ttsCharacter')throw Error('この声が見つかりません。標準の声を選んで書き出し直してください。');
     invalid();
    }
   }else if(field.type==='number'){
    const test=field.cloneNode();test.value=v;if(!test.validity.valid)invalid();
   }else if(typeof v==='string'&&field.maxLength>=0&&v.length>field.maxLength)invalid();
   clean[id]=v;
  }
  if(clean.ttsPreset==='custom'&&!clean.ttsCustom.trim()||clean.ttsStyle==='custom'&&!clean.ttsStyleCustom.trim())throw Error('自由記入の声と話し方には説明が必要です。');
  return {format:data.format,name:data.name.trim(),settings:clean};
 }
 function snapshot(){
  const act=acting.read();
  return validate({format:'strata-chat-settings-v1',name:name.value.trim()||'現在の設定',settings:{
   temp:$('temp').valueAsNumber,top:$('top').valueAsNumber,topK:$('topK').valueAsNumber,samplingAuto:$('preset').value==='auto',limit:outputValue(),system:$('system').value,
   effort:$('configEffort').value,readScope:$('readScope').value,readMode:$('readMode').value,
   ...speechOptions(),...Object.fromEntries(emotions.map(id=>[id,act[id]]))
  }});
 }
 function load(s){
  $('topK').value=0;
  for(const [k,v] of Object.entries(s)){
   if(k==='samplingAuto')continue;
   if(k==='limit'){
    $('limit').value=!v||outputSizes.includes(v)?String(v):'custom';$('customLimit').value=v||'';
   }else{
    const field=$(k==='effort'?'configEffort':k);
    if(typeof v==='boolean')field.checked=v;else field.value=v;
   }
  }
  matchPreset(!!s.samplingAuto);outputInfo();showVoiceCustom();acting.update();
  resetVoiceLength=false;
 }
 let saved=[];
 try{const list=JSON.parse(localStorage.getItem(key));if(Array.isArray(list))saved=list}catch{}
 function refresh(id=''){
  menu.length=1;
  for(const [list,label,prefix] of [[builtins,'標準','b'],[saved,'登録済み','s']]){
   if(!list.length)continue;
   const group=document.createElement('optgroup');group.label=label;
   list.forEach((p,i)=>group.append(new Option(p.name,prefix+i)));menu.append(group);
  }
  menu.value=id;$('configDelete').disabled=!id.startsWith('s');
 }
 function persist(list,id){
  localStorage.setItem(key,JSON.stringify(list));saved=list;refresh(id);
 }
 function safely(action){try{action()}catch(e){note(e.message)}}
 function reset(){refresh();name.value='';note(hint)}
 menu.onchange=()=>safely(()=>{
  const id=menu.value;
  if(!id){load({...Object.fromEntries(portable.map(k=>[k,opts[k]])),readScope:!opts.earlySpeech?'off':opts.autoReadText?'all':'voice'});reset();return}
  const custom=id.startsWith('s'),p=custom?validate(saved[+id.slice(1)]):builtins[+id.slice(1)];
  load(p.settings);name.value=custom?p.name:'';
  $('configDelete').disabled=!custom;
  note((custom?'登録した設定':'生成条件・指示・逐次読み上げ')+'を読み込みました。下の「保存」で反映します。Web検索の状態は変わりません。');
 });
 name.onkeydown=e=>{
  if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$('configSave').click()}
 };
 $('configSave').onclick=()=>safely(()=>{
  if(!validName(name.value)){name.focus();throw Error('プリセット名を入力してください。')}
  const p=snapshot(),list=saved.slice();let i=list.findIndex(x=>x.name===p.name);
  if(i>=0&&!confirm('「'+p.name+'」を上書きしますか？'))return;
  if(i<0)i=list.length;list[i]=p;persist(list,'s'+i);
  note('「'+p.name+'」を登録しました。会話への反映は下の「保存」です。');
 });
 $('configDelete').onclick=()=>safely(()=>{
  if(!menu.value.startsWith('s'))return;
  const i=+menu.value.slice(1);
  if(!confirm('「'+saved[i].name+'」を削除しますか？'))return;
  persist(saved.filter((_,j)=>i!==j),'');name.value='';note('登録を削除しました。使用中の設定は変わりません。');
 });
 $('configExport').onclick=()=>safely(()=>{
  const p=snapshot();
  if(p.settings.ttsCharacter.startsWith('saved-'))throw Error('マイボイスはこのPC専用です。標準の声を選んで書き出してください。');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(p,null,2)],{type:'application/json'}));a.download='StrataChat-settings.json';
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);note('システムプロンプトと声の説明を含むJSONを書き出しました。共有前に内容を確認してください。');
 });
 $('configImport').onclick=()=>$('configFile').click();
 $('configFile').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if(!file)return;
  try{
   const p=validate(JSON.parse(await file.text()));
   if(!$('settings').open)return;
   load(p.settings);refresh();name.value=p.name;
   note('内容を確認し、「登録」で一覧に追加、下の「保存」で反映します。');
  }catch(err){note(err instanceof SyntaxError?'JSONを読み込めませんでした。':err.message)}
 };
 // Only the response policy is available to a duty, never voice, sampling or engine controls.
 function policies(){
  const titles=['daily','research','fiction','precise'];
  return builtins.slice(0,4).map((p,i)=>[titles[i],p.name,p.settings.system]);
 }
 return {reset,policies};
})();
