'use strict';
(()=>{
 const preset=$('ttsCharacter'),note=t=>$('designNote').textContent=t;
 const emotions=['emotionLevel','actingLevel','autoEmotion','modelEmotion','manualEmotion','personalActing','petEmotion'];
 const pick=(o,keys)=>Object.fromEntries(keys.filter(k=>k in o).map(k=>[k,o[k]]));
 const drafts=JSON.parse(localStorage.getItem('speechDrafts')||'{}');
 const draftFields=['ttsCustom','ttsStyleCustom','ttsPersonality','ttsPreset','ttsStyle'];
 const remember=()=>localStorage.setItem('speechDrafts',JSON.stringify(drafts));
 const baseline=()=>JSON.parse(localStorage.getItem('baseEmotion')||'null')||pick(opts,emotions);
 if(!localStorage.getItem('baseEmotion'))localStorage.setItem('baseEmotion',JSON.stringify(baseline()));
 window.voiceDrafts={
  forget(id){delete drafts[id];remember();localStorage.removeItem("voiceDesigner:"+id)},
  get:id=>drafts[id],emotion:()=>pick(acting.read(),emotions),baseEmotion:baseline,
  restore(id){
   if(!this.quick&&drafts[id]){
    for(const k of draftFields)if(Object.hasOwn(drafts[id],k))$(k).value=drafts[id][k];
   }
   if(!this.quick&&$('settings').open)acting.fill({...acting.read(),...(desk.presets[id]?.emotion||baseline())});
  },
  commit(){
   if(!desk.presets[preset.value])localStorage.setItem('baseEmotion',JSON.stringify(this.emotion()));
   saveDraft();
  }
 };
 function saveDraft(){
  const entry=Object.fromEntries(draftFields.map(k=>[k,$(k).value]));
  // Keep handwritten values per voice. Other choices are not manual drafts.
  if(entry.ttsPreset!=='custom'||!entry.ttsCustom)delete entry.ttsPreset;
  if(entry.ttsStyle!=='custom'||!entry.ttsStyleCustom)delete entry.ttsStyle;
  if(entry.ttsCustom||entry.ttsStyleCustom||entry.ttsPersonality)drafts[preset.value]=entry;
  else delete drafts[preset.value];
  remember();
 }
 for(const k of draftFields)$(k).addEventListener('input',saveDraft);
 $('settings').addEventListener('close',()=>{$('undoJP').hidden=true});
 let oldSystem='';
 $('standardJP').onclick=()=>{
  oldSystem=$('system').value;$('system').value=standardJP;$('undoJP').hidden=false;
 };
 $('undoJP').onclick=()=>{$('system').value=oldSystem;$('undoJP').hidden=true};
 const options=[
  ['性別','女性','男性','中性的'],['年齢の印象','若々しい','若い大人','大人','成熟した','年配'],
  ['声の高さ','とても低い','低め','やや低め','中音','やや高め','高め','とても高い'],
  ['響き','明るい','軽やか','温かい','深みのある','重厚','鼻にかかった'],
  ['質感','透明感のある','柔らかい','なめらか','甘い','ハスキー','かすれた','力強い'],
  ['息の混じり方','息漏れのない','わずかに息が混じる','自然な息遣い','息を多く含む'],
  ['話し方','自然','丁寧','親しみやすい','元気','落ち着きのある','少しお茶目','クール'],
  ['抑揚','控えめ','自然','豊か','アニメ風'],['テンポ','ゆったり','ややゆっくり','普通','軽快','早口'],
  ['声量','ささやき','小さめ','普通','はっきり','力強い']
 ];
 const selectors=options.map(([label,...values],i)=>{
  const l=node('label','',label),sel=node('select');sel.id='trait'+i;
  sel.add(new Option('おまかせ',''));values.forEach(v=>sel.add(new Option(v,v)));
  l.append(sel);$('designFields').append(l);return sel;
 });
 const dialog=$('designer'),line='こんにちは。今日はどんなお話をしましょうか。少し楽しみにしていたんですよ。';
 let editingId='',base='',selected=null,active=null,source=null;
 const poses={normal:'通常',joy:'笑顔',sad:'悲しい',surprise:'驚き',sleepy:'眠い',serious:'真剣',talk:'発話中'};
 let portraits={},pendingImages=0;
 const previews={};
 $('designEnding').replaceChildren(...[...$('ttsEnding').options].map(o=>new Option(o.text,o.value)));
 function preview(id){
  const {image,remove}=previews[id];
  remove.hidden=image.hidden=!portraits[id];
  if(portraits[id])image.src=portraits[id];else image.removeAttribute('src');
 }
 async function portrait(file){
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>16*1024*1024)throw Error('16 MB以内のPNG・JPEG・WebPを選んでください。');
  const bitmap=await createImageBitmap(file);
  try{
   const canvas=document.createElement('canvas'),s=Math.min(1,320/Math.max(bitmap.width,bitmap.height));
   canvas.width=Math.max(1,Math.round(bitmap.width*s));canvas.height=Math.max(1,Math.round(bitmap.height*s));
   canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
   return canvas.toDataURL('image/webp',.88);
  }finally{bitmap.close()}
 }
 for(const [id,title] of Object.entries(poses)){
  const box=node('div'),input=node('input'),image=new Image(),add=button(title,null,()=>input.click());
  input.type='file';input.accept='image/png,image/jpeg,image/webp';input.hidden=true;input.id='face-'+id;
  image.alt=title;add.title=title+'の画像を選ぶ';
  box.onclick=e=>{if(e.target===box||e.target===image)input.click()};
  const remove=button('外す',null,()=>{delete portraits[id];preview(id)});
  previews[id]={image,remove};box.append(input,image,add,remove);$('designFaces').append(box);
  input.onchange=async()=>{
   const file=input.files[0],target=portraits;input.value='';if(!file)return;
   pendingImages++;add.disabled=true;
   try{
    const url=await portrait(file);
    if(target===portraits){portraits[id]=url;preview(id);note('')}
   }catch(e){if(target===portraits)note(e.message)}
   finally{pendingImages--;add.disabled=false}
  };
 }
 function fillCharacter(p){
  $('designSelf').value=p?.identity?.self||'';$('designCall').value=p?.identity?.call||'';
  $('designPersonality').value=p?.settings?.ttsPersonality||'';
  $('designEnding').value=p?.settings?.ttsEnding||'';
  $('designCharacter').open=!!p?.identity;
  portraits={...p?.portraits};for(const id in poses)preview(id);
 }
 function identityFor(name){
  const self=$('designSelf').value.trim(),call=$('designCall').value.trim();
  if(self||call||portraits.normal||$('designPersonality').value.trim()||$('designEnding').value)return {name,self,call};
 }
 function install(entries,id){
  const previous={...desk.presets},stars=new Set(desk.stars);
  for(const [key,item] of Object.entries(entries)){desk.presets[key]=item;if(item.star)desk.stars.add(key)}
  try{desk.library(id)}catch(e){
   for(const key in entries){if(previous[key])desk.presets[key]=previous[key];else delete desk.presets[key];if(!stars.has(key))desk.stars.delete(key)}
   if(e.name==='QuotaExceededError')throw Error('保存領域が不足しています。表情の画像を減らしてから再度保存してください。');
   throw e;
  }
 }
 function read(){
  return {name:$('designName').value.trim(),method:$('designMethod').value,traits:selectors.map(s=>s.value),
   voice:$('designVoiceText').value,style:$('designStyleText').value,line:$('sampleLine').value};
 }
 function configFor(d){
  const t=d.traits,free=d.method==='text',auto=d.method==='auto';
  const voice=[t[1],t[0],t[2]&&t[2]+'の音域',t[3]&&t[3]+'響き',t[4]&&t[4]+'声質',t[5]].filter(Boolean).join('、');
  const delivery=[t[6]&&t[6]+'話し方',t[7]&&t[7]+'な抑揚',t[8]&&'テンポは'+t[8],t[9]&&'声量は'+t[9]].filter(Boolean).join('、');
  const combine=(a,b)=>[free?'':a,auto?'':b.trim()].filter(Boolean).join('。');
  const custom=combine(voice,d.voice),style=combine(delivery,d.style);
  return {ttsPreset:custom?'custom':'none',ttsCustom:custom,ttsStyle:style?'custom':'natural',ttsStyleCustom:style,
   ttsGender:free?'auto':({'女性':'female','男性':'male'}[t[0]]||'auto')};
 }
 function refresh(){
  const d=read(),c=configFor(d);
  $('designFields').hidden=d.method==='text';$('designText').hidden=d.method==='auto';
  $('designResult').textContent='声　'+(c.ttsCustom||'指定なし')+'\n話し方　'+(c.ttsStyleCustom||'自然な会話');
  $('designResult').classList.toggle('warn',Math.max(c.ttsCustom.length,c.ttsStyleCustom.length)>150);
 }
 const key=()=> 'voiceDesigner:'+(editingId||'new');
 const stop=()=>{
  if(source){source.pause();source=null}
  if(active){active.abort();void api('tts-stop',{job:active.id}).catch(()=>{});active=null}
  $('designStop').hidden=true;
 };
 function invalidate(){stop();selected=null;$('designChoices').replaceChildren();note('')}
 function populate(d){
  invalidate();
  $('designName').value=d.name||'';$('designMethod').value=d.method||'auto';
  selectors.forEach((s,i)=>s.value=d.traits?.[i]||'');
  $('designVoiceText').value=d.voice||'';$('designStyleText').value=d.style||'';
  $('sampleLine').value=d.line||line;refresh();
 }
 function open(edit){
  editingId=edit?preset.value:'';const p=desk.presets[editingId];
  base=p?.base??editingId;
  const c=characters.get(base);
  const cached=JSON.parse(localStorage.getItem(key())||'null');
  populate(cached||p?.design||(edit?{method:'text',name:p?.name||c?.name||'',
   voice:$('ttsPreset').value==='custom'?$('ttsCustom').value:c?.voice||'',
   style:$('ttsStyle').value==='custom'?$('ttsStyleCustom').value:c?.style||''}:{traits:['女性','若い大人','やや高め','軽やか','透明感のある','','親しみやすい','自然']}));
  if(edit&&editingId&&(!cached||JSON.stringify({...cached,name:''})===JSON.stringify({...p?.design,name:''}))){
   selected={original:true,reference:p?.reference,seed:p?.seed};
   note('今の声を使います。声の特徴を変えると、新しく試聴できます。');
  }
  if(cached)note('前回の下書きを復元しました。');
  fillCharacter(edit?{...p,settings:speechOptions()}:null);
  $('designUpdate').hidden=!p||editingId==='saved-local-miu';
  dialog.showModal();dialog.querySelector('.fields').scrollTop=0;
 }
 $('newVoicePreset').onclick=$('designVoice').onclick=()=>open(false);$('editDesign').onclick=()=>open(true);
 dialog.onclose=stop;
 dialog.addEventListener('input',e=>{
  if($('designCharacter').contains(e.target))return;
  if(e.target.id!=='designName')invalidate();
  refresh();localStorage.setItem(key(),JSON.stringify(read()));
 });
 $('designClear').onclick=()=>{if(confirm('作成中の下書きを初期化しますか？')){localStorage.removeItem(key());populate({});fillCharacter()}};
 function validate(){
  const c=configFor(read());
  if(!c.ttsCustom)throw Error('声の特徴を選ぶか、声の説明を入力してください。');
  if(Math.max(c.ttsCustom.length,c.ttsStyleCustom.length)>150)throw Error('声と話し方の説明はそれぞれ150文字以内にしてください。');
  return c;
 }
 const guard=(fn,report=note)=>async()=>{try{await fn()}catch(e){if(e.name!=='AbortError')report(e.message)}};
 function play(wav){
  if(source)source.pause();
  const bytes=Uint8Array.from(atob(wav),v=>v.charCodeAt(0));
  const url=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));
  const player=new Audio(url);source=player;
  player.onended=player.onpause=()=>URL.revokeObjectURL(url);
  return player.play();
 }
 async function candidates(count){
  if(active||speech||window.voiceTalk?.active?.())throw Error('会話・読み上げを停止してから試してください。');
  const custom=validate(),d=read();
  if(!d.line.trim())throw Error('試聴する文章を入力してください。');
  invalidate();
  const controller=active=new AbortController();
  $('designStop').hidden=false;
  try{
   const settings={...opts,...speechOptions(),...custom,ttsCharacter:base,ttsMode:'direct',ttsTone:false,ttsAccent:'ja',ttsDialect:'standard'};
   const engine=settings.ttsEngine==='auto'?(await api('tts-choice')).engine:settings.ttsEngine;
   const tts=voiceProfile(settings).tts;
   if(count===1&&d.line.trim().length<6)throw Error('見本の文章は6文字以上にしてください。');
   for(let i=0;i<count&&controller===active;i++){
    const seed=crypto.getRandomValues(new Uint32Array(1))[0]&0x7fffffff;
    note('見本を作成中　'+(i+1)+' / '+count);
    controller.id=crypto.randomUUID();
    const reading=jaReading.snapshot({...settings,...jaReading.draft(),...acting.read(),readMode:$('readMode').value});
    const r=await post('tts',{...tts,seed,engine,job:controller.id,preview:true,text:d.line.trim(),...jaReading.payload(d.line.trim(),reading)},controller.signal);
    const clips=[];
    await stream(r,e=>{if(e.wav)clips.push(e.wav)});
    if(controller!==active)return;
    if(clips.length!==1)throw Error('見本の文章を短くしてください。');
    const wav=clips[0],row=node('div','row'),label='候補 '+String.fromCharCode(65+i);
    row.append(button('▶ '+label,null,guard(()=>play(wav))),node('small','','シード '+seed));
    const use=button('この声を固定',null,()=>{
     selected={seed,wav};
     for(const other of $('designChoices').children)other.lastChild.textContent='この声を固定';
     use.textContent='✓ 固定する声';note(label+' を選択しました。下の保存で登録します。');
    });
    row.append(use);$('designChoices').append(row);
    if(count===1){use.click();await play(wav)}
   }
   if(count===3&&!selected)note('再生して、固定したい声を選んでください。');
  }finally{if(controller===active){active=null;$('designStop').hidden=true}}
 }
 $('designListen').onclick=guard(()=>candidates(1));$('designCandidates').onclick=guard(()=>candidates(3));
 $('designStop').onclick=()=>{stop();note('停止しました。')};
 async function save(update){
  const d=read(),old=desk.presets[editingId],retain=selected?.original;
  const custom=retain?{}:validate();
  if(pendingImages)throw Error('画像の読み込みが終わるまでお待ちください。');
  if(Object.keys(portraits).length&&!portraits.normal)throw Error('通常の画像も登録してください。');
  if(active)throw Error('見本の作成が終わるまでお待ちください。');
  if(!d.name)throw Error('声の名前を入力してください。');
  if(update&&!confirm('「'+desk.presets[editingId].name+'」を上書きしますか？'))return;
  const id=update?editingId:'saved-'+crypto.randomUUID();
  const {ttsEngine,...settings}=speechOptions();
  const choice=selected;
  let reference=choice?.reference;
  if(choice?.wav)reference=(await api('voice-cache',{wav:choice.wav})).reference;
  if(!dialog.open||selected!==choice||JSON.stringify(d)!==JSON.stringify(read()))return;
  if(!editingId){settings.ttsEnding='';settings.ttsDialect='auto';settings.ttsAccent='auto';settings.ttsPersonality=''}
  Object.assign(settings,custom,{ttsCharacter:id,ttsMode:reference?'fixed':retain?settings.ttsMode:'direct'});
  settings.ttsEnding=$('designEnding').value;
  settings.ttsPersonality=$('designPersonality').value.trim();
  const identity=identityFor(d.name);
  if(identity&&!editingId)settings.ttsTone=true;
  install({[id]:{name:d.name,base,settings,identity,portraits:{...portraits},emotion:voiceDrafts.emotion(),design:d,reference,seed:choice?.seed,
   source:retain?old?.source:undefined}},id);
  localStorage.removeItem(key());delete drafts[id];remember();
  preset.onchange();dialog.close();
  $('voiceStoreInfo').textContent=d.name+' を登録しました。設定画面の「保存」で会話に適用します。';
  if(!$('pref-voice').hidden)$('ttsPreviewStatus').textContent=$('voiceStoreInfo').textContent;
 }
 $('designSave').onclick=guard(()=>save(false));$('designUpdate').onclick=guard(()=>save(true));
 const zipNote=t=>$('zipNote').textContent=t;
 async function backup(single){
  const voices=Object.entries(desk.presets).filter(([k])=>k!=='saved-local-miu'&&(!single||k===preset.value)).map(([id,v])=>({...v,star:desk.stars.has(id)}));
  if(!voices.length)throw Error(single?'保存したマイボイスを選んでください。':'保存済みのマイボイスがありません。');
  const data=await api('voice-export',{format:'strata-voices-1',voices});
  const a=node('a');a.href=URL.createObjectURL(new Blob([Uint8Array.from(atob(data.zip),v=>v.charCodeAt(0))],{type:'application/zip'}));
  a.download='Strata-Voices-'+Date.now()+'.zip';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  zipNote(voices.length+' 件をZIPにまとめました。');
 }
 $('voiceSingle').onclick=guard(()=>backup(true),zipNote);$('voiceAll').onclick=guard(()=>backup(false),zipNote);
 $('voiceRestore').onclick=()=>$('voiceZip').click();
 $('voiceZip').onchange=guard(async()=>{
  const file=$('voiceZip').files[0];$('voiceZip').value='';if(!file)return;
  if(file.size>65*1024*1024)throw Error('ZIPが大きすぎます。');
  const url=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file)});
  const {voices}=await api('voice-import',{zip:url.split(',')[1]});
  const allowed=Object.keys(speechOptions()).filter(k=>k!=='ttsEngine');
  const additions={};
  for(const v of voices){
   if(typeof v.name!=='string'||!v.name.trim()||!v.settings||typeof v.base!=='string'||(v.base&&!characters.has(v.base)))throw Error('このマイボイスは復元できません。');
   if(v.design&&(!['text','auto','mix'].includes(v.design.method)||!Array.isArray(v.design.traits)||
    v.design.traits.some(x=>typeof x!=='string')||['name','voice','style','line'].some(k=>typeof v.design[k]!=='string')))throw Error('声の作り方を確認してください。');
   if(v.seed!=null&&(!Number.isSafeInteger(v.seed)||v.seed<0))throw Error('シードを確認してください。');
   const id='saved-'+crypto.randomUUID();
   const settings=pick(v.settings,allowed);
   for(const [k,val] of Object.entries(settings)){
    if(k==='ttsCharacter')continue;
    if(typeof val!==typeof defaults[k]||($(k).options&&![...$(k).options].some(o=>o.value===String(val))))throw Error('不正な声の設定です。');
   }
   const emotion=pick(v.emotion||{},emotions);
   for(const [k,val] of Object.entries(emotion))if(typeof val!==typeof defaults[k]||($(k).options&&![...$(k).options].some(o=>o.value===val)))throw Error('感情設定を確認してください。');
   settings.ttsCharacter=id;
   const source=v.source==='file'&&v.reference?'file':undefined;
   if(source)Object.assign(settings,{ttsMode:'fixed',ttsPreset:'none',ttsCustom:''});
   const pics={};
   for(const [pose,url] of Object.entries(v.portraits||{})){
    if(!Object.hasOwn(poses,pose)||typeof url!=='string'||!/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(url))throw Error('表情の画像が不正です。');
    const img=new Image();img.src=url;await img.decode();
    if(img.naturalWidth>320||img.naturalHeight>320)throw Error('表情のサイズを確認してください。');
    pics[pose]=url;
   }
   if(Object.keys(pics).length&&!pics.normal)throw Error('通常の画像がありません。');
   const identity=v.identity;
   if(identity&&[identity.name,identity.self,identity.call].some(s=>typeof s!=='string'||s.length>64))throw Error('キャラクターの名前を確認してください。');
   additions[id]={source,name:v.name+'（復元）',identity:identity?pick(identity,['name','self','call']):undefined,portraits:pics,base:v.base,settings,emotion,reference:v.reference,seed:v.seed,design:v.design,star:v.star};
  }
  install(additions,preset.value);zipNote(voices.length+' 件を別名で復元しました。');
 },zipNote);
})();
window.avatar=(()=>{
 const toggle=$('avatarToggle');
 let leaving=false;
 window.addEventListener('pagehide',()=>{leaving=true;sync(true)});
 window.addEventListener('pageshow',e=>{if(e.persisted){leaving=false;sync(true)}});
 document.addEventListener('visibilitychange',()=>sync(true));
 const size=$('avatarSize'),fullSize=$('fullSize'),choice=$('talkSprite');
 fullSize.oninput=()=>{$('fullLabel').value=fullSize.value+' px'};
 choice.onchange=()=>{
  opts.avatarStyle=choice.value;
  localStorage.setItem('prefs',JSON.stringify(opts));sync(true);
 };
 let fullImage=null,fullReady=false,full=false;
 // Decode the desk sheet during input. A first drawImage on an undecoded
 // 2048×2560 PNG can block the same thread that schedules the first TTS chunk.
 function prepareDesk(){
  if(fullImage)return;
  fullImage=new Image();fullImage.decoding='async';fullImage.src='/avatar-full.png';
  fullImage.decode().then(()=>{fullReady=true}).catch(()=>{fullReady=!!fullImage.naturalWidth});
 }
 function updateFull(px){
  if(!Number.isInteger(px)||px<72||px>640)return;
  opts.fullSize=px;
  if(!$('settings').open){fullSize.value=px;fullSize.oninput()}
 }
 size.oninput=()=>{$('sizeLabel').value=size.value+' px'};
 function updateSize(px){
  if(!Number.isInteger(px)||px<72||px>300)return;
  opts.avatarSize=px;
  if(!$('settings').open){size.value=px;size.oninput()}
 }
 let status='',mood='',timer=0,manual=false;
 let resting='',restUntil=0,shownFace='';
 function afterSpeech(face){
  resting=face&&opts.petEmotion&&opts.reactions!=='off'&&!reduceMotion.matches?face:'';
  restUntil=resting?performance.now()+1800:0;
 }
 let sprite=null,actions=null,gestures=null,miniPhase='',since=0,greet=false;
 // Keep the regular portrait visible while the first optional sheet loads.
 function sheet(url){
  const image=new Image();image.decoding='async';image.src=url;return image;
 }
 const coords=[[262,265],[229,263],[278,263],[230,683-418],[230,683-418],[232,685-418],[260,1099-836],[230,1101-836],[241,1117-836],[263,264],[262,264],[257,269],[291,254],[243,267],[243,263],[249,318],[274,262],[244,289]];
 // Analyze actual PCM at 25 Hz. The playhead, not the synthesis clock, drives lips.
 function envelope(bytes){
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(v.byteLength<44)return '';
  const hz=v.getUint32(24,true),stride=v.getUint16(32,true);
  if(!hz||!stride||v.getUint16(34,true)!==16)return '';
  let off=12;
  while(off+8<=bytes.length&&v.getUint32(off)!==0x64617461){
   const n=v.getUint32(off+4,true);off+=8+n+(n&1);
  }
  if(off+8>bytes.length)return '';
  const end=Math.min(bytes.length,off+8+v.getUint32(off+4,true)),step=Math.max(1,Math.round(hz/25))*stride;
  const levels=[];let peak=.01;
  for(let i=off+8;i+1<end;i+=step){
   let power=0,changes=0,prev=0,n=0;
   for(let j=i;j+1<Math.min(i+step,end);j+=stride*3){
    const x=v.getInt16(j,true)/32768;power+=x*x;if(x*prev<0)changes++;prev=x;n++;
   }
   const rms=Math.sqrt(power/n);peak=Math.max(peak,rms);levels.push([rms,changes/n]);
  }
  return levels.map(([r,z])=>r<Math.max(.003,peak*.035)?0:z>.22?4:r<peak*.16?1:r<peak*.43?2:z<.045?5:3).join('');
 }
 // Full-body rendering stays in the chat's stacking context, never in a desktop or PiP window.
 const area=$('chatPet'),canvas=$('bodySprite'),tools=$('bodyTools'),view=$('viewport');
 const scale=tools.querySelector('input'),space=$('portraitSpace');
 let anchor=[1,.24],drag=null;
 try{
  const pair=JSON.parse(localStorage.getItem('chatPetPosition'));
  if(Array.isArray(pair)&&pair.length===2&&pair.every(v=>Number.isFinite(v)&&v>=0&&v<=1))anchor=pair;
 }catch{}
// Keep the old canvas as the hit target and instant fallback.
 let live=null,liveScript=null,failedLive=false
 let multiScript=null,failedMulti=false,requestedMulti=false,resumeMotion=null
 const multiStyle=()=>opts.avatarStyle==='multiFull'||opts.avatarStyle==='multiUpper'
 const upperStyle=()=>opts.avatarStyle==='liveUpper'||opts.avatarStyle==='multiUpper'
 let speechStep=1000/30
 let speechFrame=null,speechDue=0
 function stopSpeechFrames(){
  if(speechFrame!==null)cancelAnimationFrame(speechFrame)
  speechFrame=null;speechDue=0
 }
 function tickSpeech(time){
  // Keep the cadence on the display clock. Never replay a backlog after a stall.
  if(time+1<speechDue){speechFrame=requestAnimationFrame(tickSpeech);return}
  speechFrame=null
  // Lock to nearby refresh boundaries (e.g. 59.94 Hz), carry fractional
  // intervals on other displays, and resync after a missed frame.
  const late=time-speechDue
  speechDue=(late<1||late>=speechStep/2?time:speechDue)+speechStep
  sync()
 }
 function livePosition(){
  if(!live)return
  const layer=live.canvas
  if(!layer.style.width)for(const k of ['left','top','width','height'])layer.style[k]=canvas.style[k]
  const px=Math.max(128,Math.min(1086,Math.round((parseFloat(canvas.style.width)||320)*Math.min(devicePixelRatio||1,2)*1.55)))
  if(layer.width!==px){layer.width=layer.height=px;live.key=''}
 }
 function endLive(reset=true){
  stopSpeechFrames()
  if(drag&&live)release({pointerId:drag.id},true)
  pointer.down=pointer.lift=false;pointer.event=null;patDistance=0
  const old=live;live=null
  if(reset){failedLive=false;failedMulti=false}
  if(!old)return
  clearTimeout(old.limit);old.abort.abort();old.renderer?.dispose();old.canvas.remove()
  canvas.style.opacity='';delete area.dataset.live
 }
 function liveFail(old){
  if(old!==live)return
  if(old.multi){
   failedMulti=true;endLive(false);sync(true)
   notice('多視点アバターを読み込めなかったため、従来のライブ表示に切り替えました。ほかの姿を選んでから多視点を選ぶと再試行できます。')
   return
  }
  failedLive=true;endLive(false);sync(true)
  notice('ライブアバターを読み込めなかったため、旧版を表示しています。丸型に切り替えてから全身か上半身を選ぶと再試行できます。')
 }
 function liveLoad(){
  if(window.StrataLive)return Promise.resolve(window.StrataLive)
  if(!liveScript)liveScript=new Promise((resolve,reject)=>{
   const script=document.createElement('script')
   script.src='/avatar_live.js'
   script.onload=()=>window.StrataLive?resolve(window.StrataLive):reject(Error('live'))
   script.onerror=reject;document.head.append(script)
  }).catch(e=>{liveScript=null;throw e})
  return liveScript
 }
 // Both multi-view sizes share one renderer. Load the extra atlas and
 // module only after an explicit selection and after the existing rig.
 function multiLoad(){
  if(window.StrataMultiView)return Promise.resolve(window.StrataMultiView)
  if(!multiScript)multiScript=new Promise((resolve,reject)=>{
   const script=document.createElement('script')
   script.src='/avatar_multiview.js'
   script.onload=()=>{script.remove();window.StrataMultiView?resolve(window.StrataMultiView):reject(Error('multi'))}
   script.onerror=()=>{script.remove();reject(Error('multi'))}
   document.head.append(script)
  }).catch(e=>{multiScript=null;throw e})
  return multiScript
 }
 function liveFrame(phase,who,face,task,lip){
  const request=multiStyle()
  if(request!==requestedMulti){
   if(live)tools.hidden=true
   endLive();requestedMulti=request;resumeMotion=null
  }
  if(failedLive)return false
  if(!live){
   const layer=document.createElement('canvas')
   layer.id='liveAvatar';layer.setAttribute('aria-hidden','true')
   Object.assign(layer.style,{position:'absolute',pointerEvents:'none'})
   canvas.after(layer)
   const ref=live={canvas:layer,abort:new AbortController(),last:0,key:'',multi:request&&!failedMulti}
   livePosition()
   ref.limit=setTimeout(()=>liveFail(ref),ref.multi?8000:3000)
   liveLoad().then(async base=>{
    if(live!==ref)return
    const api=ref.multi?await multiLoad():base
    if(live!==ref)return
    const renderer=await api.create(layer,'/avatar_live.png',()=>liveFail(ref),ref.abort.signal)
    if(live!==ref){renderer.dispose();return}
    if(!options)loadControls(api)
    clearTimeout(ref.limit);ref.renderer=renderer;ref.api=api
    layer.dataset.rig=ref.multi?'multiview':'original'
    $('multiTilt').hidden=$('multiQuick').hidden=!ref.multi
    sync(true)
   }).catch(error=>{if(live!==ref)return;console.warn('ライブ素材を読み込めません',error);liveFail(ref)})
  }
  const ref=live
  if(!ref.renderer)return false
  try{
   if(ref.who!==who||!ref.motion){
    ref.motion=ref.multi&&resumeMotion?.who===who?resumeMotion.motion:ref.api.life()
    resumeMotion=null;ref.who=who;ref.last=0;ref.key=''
   }
   const now=performance.now(),motion=opts.liveMotion||'normal',reduce=reduceMotion.matches||motion==='off'
   const muted=!!task&&(task.audio.muted||task.audio.volume===0||task.audio.ended)
   const input={phase,live:!!task&&!muted,lip:muted?0:lip,auto:true,level:motion,face,action:companion.animation(now/1000),emote:opts.petEmotion,reduce,reactions:opts.reactions,closed:muted||!task&&(!$('songAudio').paused||!!speech||!!resting)||phase==='paused'||phase==='muted'}
   input.options=options;input.pointer=pointer;input.song=task?null:window.songUI?.motionFrame?.()
   if(task){
    const index=Math.floor(task.audio.currentTime*25),levels=task.lips||''
    input.energy=(Number(levels[index-1]||0)+lip*2+Number(levels[index+1]||0))/20
    input.accent=!!task.phrase?.emphasis&&index<13
    input.rising=!!task.phrase?.question&&levels.length-index<15
   }
   const key=[opts.avatarStyle,phase,face,input.lip,input.live,input.closed,reduce,input.song?.lip,options.mode,options.yaw,options.pitch,options.body,options.roll,options.power].join('/')
   if(!reduce||key!==ref.key){
    let state=ref.motion(ref.last?(now-ref.last)/1000:.04,input)
    ref.renderer.draw(state,upperStyle()?'upper':'full')
    ref.relaxed=ref.multi&&phase==='idle'&&!input.song&&!task&&state.move<0&&state.blink<.01
    ref.last=now;ref.key=key;ref.u=state.u;ref.v=state.v
    ref.canvas.dataset.action=state.move;ref.canvas.dataset.song=!!input.song
    ref.canvas.dataset.face=state.face;ref.canvas.dataset.lip=state.lip
   }
   area.dataset.live=request&&!ref.multi?(upperStyle()?'liveUpper':'full'):opts.avatarStyle
   canvas.style.opacity='0';return true
  }catch(error){console.warn('ライブ表示を停止しました',error);liveFail(ref);return false}
 }
 window.addEventListener('pagehide',()=>endLive())

 let reserved=0;
 function leaveRoom(px){
  if(px===reserved)return;
  reserved=px;
  if(px){
   view.dataset.avatarEdge=px<0?'left':'right';
   view.style.setProperty('--avatar-room',Math.abs(px)+'px');
  }else{
   delete view.dataset.avatarEdge;
   view.style.removeProperty('--avatar-room');
  }
  // A narrower text column may wrap the latest answer onto more lines.
  // Do not pull a reader away from an older message.
  if(follow)view.scrollTop=view.scrollHeight;
 }
 function placeBody(){
  if(area.hidden){leaveRoom(0);return}
  const w=view.offsetWidth,h=view.offsetHeight+space.offsetHeight;
  const pad=Math.min(12,w/8,h/8);
  const moving=drag?.moving&&!drag.angle;
  const edge=full&&(anchor[0]<=.16||anchor[0]>=.84);
  // Keep the saved scale and free placement. When docked on a small window,
  // fit the displayed sprite beside a usable column, even at 390 px.
  const maxSide=edge?Math.max(72,w-2*pad-Math.min(320,.60*w)):w;
  const size=moving?drag.size:Math.min(opts.fullSize,maxSide);
  const side=full?Math.max(0,Math.min(size,w-2*pad,h-2*pad)):Math.min(opts.avatarSize,w,space.offsetHeight);
  const x=full?pad+(w-side-2*pad)*anchor[0]:(w-side)/2;
  const y=full?pad+(h-side-2*pad)*anchor[1]:(space.offsetHeight-side)/2;
  Object.assign(area.style,{left:view.offsetLeft+'px',top:(full?view:space).offsetTop+'px',width:w+'px',height:h+'px'});
  Object.assign(canvas.style,{left:x+'px',top:y+'px',width:side+'px',height:side+'px'});
  livePosition();
  if(live)Object.assign(live.canvas.style,{left:x+'px',top:y+'px',width:side+'px',height:side+'px'});
  const badge=$('petBadge');
  let left=x,right=x+side;
  if(!badge.hidden){
   const width=badge.offsetWidth,height=badge.offsetHeight;
   const top=full&&y+side+height>h&&y>height?y-height:y+side-(full?6:16);
   const badgeX=Math.max(0,Math.min(x+side/2-width/2,w-width));
   badge.style.left=badgeX+'px';
   badge.style.top=Math.max(0,Math.min(top,h-height))+'px';
   left=Math.min(left,badgeX);right=Math.max(right,badgeX+width);
  }
  if(!moving)leaveRoom(!edge?0:anchor[0]<.5?-Math.ceil(right):Math.ceil(w-left));
  if(!tools.hidden){
   const leftRoom=x-tools.offsetWidth-6,rightRoom=x+side+6
   const beside=!livePanel.hidden&&(leftRoom>=0||rightRoom+tools.offsetWidth<=w)
   const left=beside?(leftRoom>=0?leftRoom:rightRoom):x+side/2-tools.offsetWidth/2
   tools.style.left=Math.max(0,Math.min(left,w-tools.offsetWidth))+'px';
   tools.style.top=Math.max(0,Math.min(beside?y:y+side,h-tools.offsetHeight))+'px';
  }
 }
 const observer=new ResizeObserver(entries=>{
  placeBody();
  // Opening voice details reduces the chat height without changing the
  // horizontal inset. Keep following the reply only for readers at the end.
  if(follow&&entries.some(e=>e.target===view))view.scrollTop=view.scrollHeight;
 });
 observer.observe($('petBadge'));observer.observe(space);observer.observe(view,{box:'border-box'});observer.observe(view.parentElement);
 const pointer={down:false,part:'',lift:false,velocity:0,event:null}
 const livePanel=$('liveControls'),storageKey='strataLiveControls2'
 let options=null,n=0,repeats=0,lastTap=-1000,hotUntil=0,lastPart='',patDistance=0,lastPat=0
 const bounded=(v,a,b)=>Math.min(b,Math.max(a,v))
 function loadControls(api){
  options={...api.defaults,roll:0}
  try{
   const saved=JSON.parse(localStorage.getItem(storageKey))
   for(const [key,val] of Object.entries(options)){
    const v=saved?.[key],el=livePanel.querySelector('[data-control="'+key+'"]')
    if(typeof v!==typeof val)continue
    if(typeof v==='number')options[key]=bounded(v,+el.min,+el.max)
    else if(typeof v==='boolean')options[key]=v
   }
   // Recall manual angles without applying them to a new appearance.
   if(saved?.mode&&saved.mode!==options.mode)saveControls()
  }catch{}
  refreshControls()
 }
 function refreshControls(){
  if(live?.multi){
   const fixed=reduceMotion.matches||opts.liveMotion==='off'||!options.power
   for(const id of ['multiWave','multiClasp']){
    $(id).disabled=fixed
    $(id).title=fixed?'動きを減らす設定、待機モーション、動きの強さを確認してください。':''
   }
  }
  for(const el of livePanel.querySelectorAll('[data-control]')){
   const key=el.dataset.control,v=options[key]
   if(el.type==='checkbox')el.checked=v
   else{
    el.value=v
    if(el.type==='range')el.nextElementSibling.value=v+(key==='power'?'%':'°')
   }
  }
 }
 function saveControls(){localStorage.setItem(storageKey,JSON.stringify(options))}
 livePanel.oninput=e=>{
  const el=e.target,k=el.dataset.control
  if(!k||!options)return
  options[k]=el.type==='checkbox'?el.checked:el.type==='range'?+el.value:el.value
  if(['yaw','pitch','body','roll'].includes(k))options.mode='fixed'
  refreshControls();saveControls();hotUntil=performance.now()+280
  if(live?.multi&&live.renderer)sync(true)
 }
 $('liveReset').onclick=()=>{
  options={...window.StrataLive.defaults,roll:0};refreshControls();saveControls()
  pointer.event=null;patDistance=0;if(live)live.motion=null;sync(true)
 }
 for(const [id,move] of [['multiWave',12],['multiClasp',13]]){
  $(id).onclick=()=>{
   if(!live?.multi||!live.renderer)return
   tools.hidden=true
   pointer.event={n:++n,id:move,side:-1}
   sync(true)
  }
 }
 function trigger(part,side=1){
  const key=part.replace(/[RL]$/,''),api=window.StrataLive,pool=api?.reactions[key]
  if(!pool||!live?.renderer)return
  const index=Math.floor(Math.random()*pool.length)
  const pick=pool[index]===pointer.event?.id?pool[(index+1)%pool.length]:pool[index]
  pointer.event={n:++n,id:pick,side}
  live.canvas.dataset.touch=part
 }
 function locate(e){
  const r=canvas.getBoundingClientRect(),size=upperStyle()?990:1448
  const x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height
  return [543+(x-.5)*size,y*size]
 }
 // Hover never drives the face. Only the explicit head-stroking gesture
 // needs pointer movement on the avatar itself.
 canvas.addEventListener('pointermove',e=>{
  if(!live?.renderer||!tools.hidden||!options.pat||drag||e.buttons){patDistance=0;return}
  const [x,y]=locate(e),now=performance.now()
  if(y<74||y>482||x<188||x>842){patDistance=0;return}
  if(now-lastPat>320)patDistance=0
  lastPat=now;patDistance+=Math.min(Math.abs(e.movementX),32)
  if(patDistance>=Math.max(22,canvas.clientWidth*.19)&&now-(pointer.patAt||-2000)>1300){
   patDistance=0;pointer.patAt=now;trigger('pat',x<550?-1:1)
  }
 },{passive:true})
 canvas.addEventListener('pointerleave',()=>{patDistance=0})
 function release(e,cancel=false){
  if(!drag||drag.id!==e.pointerId)return
  const d=drag;drag=null;clearTimeout(d.hold);pointer.down=pointer.lift=false;pointer.velocity=0
  if(d.angle)saveControls()
  else if(d.moving){localStorage.setItem('chatPetPosition',JSON.stringify(anchor));placeBody()}
  else if(!cancel&&!d.held&&d.part&&options?.taps&&live?.renderer){
   const now=performance.now()
   repeats=now-lastTap<420&&lastPart===d.part?repeats+1:1
   lastPart=d.part;lastTap=now
   trigger(repeats>=3?'rapid':repeats===2?'double':d.part,d.side)
  }
  if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId)
 }
 canvas.onpointerdown=e=>{
  if(e.button!==0||drag)return
  tools.hidden=true
  if(!full)return
  const r=canvas.getBoundingClientRect(),[x,y]=locate(e),angle=!!(e.shiftKey&&live?.renderer)
  const part=angle?'':live?.renderer?.hit(x,y)||''
  const d=drag={id:e.pointerId,x:e.clientX,y:e.clientY,off:[e.clientX-r.left,e.clientY-r.top],angle,part,side:part.endsWith('R')?-1:part.endsWith('L')?1:x<550?-1:1,
   size:r.width,yaw:(live?.u||0)*35,pitch:(live?.v||0)*20,lastX:e.clientX}
  pointer.part=part;pointer.down=true;hotUntil=performance.now()+350
  if(part&&options.taps)d.hold=setTimeout(()=>{if(d===drag&&!d.moving){d.held=true;trigger('hold',d.side)}},550)
  canvas.setPointerCapture(e.pointerId)
 }
 canvas.onpointermove=e=>{
  const d=drag
  if(!d||d.id!==e.pointerId||!canvas.hasPointerCapture(d.id))return
  const dx=e.clientX-d.x,dy=e.clientY-d.y
  if(!d.moving&&Math.hypot(dx,dy)<5)return
  d.moving=true;clearTimeout(d.hold)
  const r=area.getBoundingClientRect(),side=canvas.getBoundingClientRect().width
  if(d.angle){
   options.mode='fixed';options.yaw=bounded(Math.round(d.yaw+dx*110/side),-35,35)
   options.pitch=bounded(Math.round(d.pitch+dy*72/side),-20,20)
   options.body=Math.round(options.yaw*.58);refreshControls();return
  }
  pointer.lift=true;pointer.velocity=(e.clientX-d.lastX)/8;d.lastX=e.clientX
  const pad=Math.min(12,r.width/8,r.height/8)
  ;[r.width,r.height].forEach((length,i)=>{
   const span=length-side-2*pad
   if(span>.5)anchor[i]=bounded(((i?e.clientY-r.top:e.clientX-r.left)-d.off[i]-pad)/span,0,1)
  })
  placeBody()
 }
 canvas.onpointerup=e=>release(e)
 canvas.onpointercancel=canvas.onlostpointercapture=e=>release(e,true)
 canvas.ondblclick=e=>{
  if(!e.shiftKey&&live?.renderer&&options.taps&&repeats<3&&live.renderer.hit(...locate(e)))trigger('double',locate(e)[0]<552?-1:1)
 }
 canvas.addEventListener('wheel',e=>{
  if(!live?.renderer||!full||e.ctrlKey||!e.deltaY)return
  e.preventDefault()
  updateFull(bounded(opts.fullSize-Math.sign(e.deltaY)*16,72,640))
  localStorage.setItem('prefs',JSON.stringify(opts));scale.value=opts.fullSize
  tools.querySelector('output').value=scale.value+' px';sync(true);placeBody()
 },{passive:false})
 canvas.oncontextmenu=e=>{
  e.preventDefault();tools.hidden=!tools.hidden
  livePanel.hidden=!live?.renderer
  if(!livePanel.hidden)refreshControls()
  scale.max=full?'640':'300';scale.value=full?opts.fullSize:opts.avatarSize
  scale.setAttribute('aria-label',full?'全身の大きさ':'丸型の大きさ')
  $('bodySmall').hidden=false
  $('bodySmall').textContent=full?'丸型':'全身';tools.querySelector('output').value=scale.value+' px';placeBody()
 }
 $('liveDone').onclick=()=>{tools.hidden=true}
 document.addEventListener('pointerdown',e=>{if(!area.contains(e.target))tools.hidden=true},true);
 window.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!tools.hidden){e.preventDefault();e.stopImmediatePropagation();tools.hidden=true}
 },true);
 scale.oninput=()=>{(full?updateFull:updateSize)(+scale.value);sync();tools.querySelector('output').value=scale.value+' px';placeBody()};
 scale.onchange=()=>{
  localStorage.setItem('prefs',JSON.stringify(opts));

 };
 $('bodySmall').onclick=()=>{choice.value=full?'small':'multiFull';choice.onchange()};
 $('bodyHide').onclick=()=>hide();
 const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
 let pictures,images={},lastCharacter;
 function portraitFor(id){
  const next=desk.presets[id]?.portraits;
  if(pictures!==next){
   pictures=next;images={};
   for(const [pose,url] of Object.entries(next||{})){
    const image=new Image();image.src=url;images[pose]=image;
   }
  }
  return !!pictures?.normal;
 }
 function draw(t,phase,face,lip){
  const surface=canvas;
  if(!surface?.isConnected)return;
  const ctx=surface.getContext('2d'),n=surface.width,s=n/418;
  if(pictures?.normal){
   const pose=lip&&images.talk?'talk':({laugh:'joy',warm:'joy',shy:'joy',care:'sad',troubled:'sad'})[face]||face;
   const use=images[pose]?.naturalWidth?pose:'normal',img=images[use];
   if(surface.dataset.portrait!==use)surface.dataset.portrait=use;
   ctx.clearRect(0,0,n,n);
   if(img.naturalWidth){
    const scale=n/(full?Math.max:Math.min)(img.naturalWidth,img.naturalHeight);
    const w=img.naturalWidth*scale,h=img.naturalHeight*scale;
    ctx.drawImage(img,(n-w)/2,(n-h)/2,w,h);
   }
   return;
  }
  if(surface.dataset.portrait)delete surface.dataset.portrait;
  if(!full&&!sprite?.naturalWidth)return;
  if(phase!==miniPhase||face!==shownFace){
   greet=!face&&phase==='listening'&&(!miniPhase||miniPhase==='paused');
   miniPhase=phase;shownFace=face;since=t;
  }
  const action=companion.animation(t);
  const expressive=opts.reactions!=='off'&&!reduceMotion.matches;
  const subtle=opts.reactions==='quiet'||opts.dailyMood&&dayScene.current().quiet;
  const active=phase==='speaking'||phase==='hearing'||phase==='muted';
  const reading=action==='read'&&!active;
  const listening=phase==='hearing'&&t-since>.18;
  if(!full&&expressive&&!actions&&(reading||phase==='hearing'))actions=sheet('/avatar-actions.png');
  if(!full&&expressive&&actions?.naturalWidth&&(reading||listening)){
   const w=actions.naturalWidth/2,h=actions.naturalHeight/2;
   const beat=(t-since)%(subtle?4.6:2.9);
   const alternate=reading?beat>1.95:beat>1.12&&beat<1.42;
   ctx.fillStyle='#102629';ctx.fillRect(0,0,n,n);
   ctx.drawImage(actions,alternate?w:0,reading?h:0,w,h*.962,0,n*.025,n,n*.99);
   surface.dataset.pose=reading?'read':'listen';
   return;
  }
  if(surface.dataset.pose)delete surface.dataset.pose;
  const work=!active&&(phase==='preparing'||phase==='waiting'||action==='work'||action==='long');
  if(full||work){
   prepareDesk();
   if(!fullReady)return;
   const e=t-since,loop=(frames,ms)=>frames[Math.floor(e*1000/ms)%frames.length];
   let tile=work?(!expressive?18:action==='found'?19:action==='long'?loop([18,18,16,17,16,18,18,19],470):loop([16,17,18,18,18],330)):
    phase==='speaking'?(!lip?4:(face==='joy'||face==='laugh')&&e%4<.65?12:face==='surprise'&&e<.5?13:lip===3||lip===5?5:6):
    expressive&&face&&(face===resting||phase==='idle')?({joy:11,laugh:11,warm:11,sleepy:2,surprise:7,troubled:7,shy:4,care:4,sad:4}[face]??0):
    phase==='paused'||phase==='muted'?15:!expressive?0:action==='bye'?14:action==='error'?7:action==='smile'?11:
    greet&&e<.85?14:e%4.2>4.06?2:
    phase==='hearing'?loop([7,0,8,4],subtle?1150:650):subtle?loop([0,1,3,4],1500):loop([0,1,3,7,4,11,0,9,10],800);
   if(!expressive&&phase==='speaking')tile=!lip?4:lip===3||lip===5?5:6;
   ctx.clearRect(0,0,n,n);
   const nod=expressive&&!active&&action==='nod'?Math.sin(Math.min(1,e/.55)*Math.PI)*.035*n:0;
   if(full)ctx.drawImage(fullImage,tile%4*512,Math.floor(tile/4)*512,512,512,0,nod,n,n);
   else{
    ctx.fillStyle='#102629';ctx.fillRect(0,0,n,n);
    ctx.drawImage(fullImage,tile%4*512+42,Math.floor(tile/4)*512,428,428,0,nod,n,n);
    for(let i=0;i<3;i++){
     const lit=Math.floor(e*5)%3===i;
     ctx.fillStyle=lit?'#86efd4':'#416261';ctx.beginPath();
     ctx.arc(n*(.42+.08*i),n*.9,n*(lit?.026:.015),0,2*Math.PI);ctx.fill();
    }
   }
   return;
  }
  const elapsed=t-since,cycle=elapsed%22,nod=elapsed%4.8;
  let tile=phase==='muted'||t%4.1<.13?3:phase==='waiting'||phase==='preparing'?(t%5<2?0:2):
   phase==='hearing'?6:face==='joy'?4:face==='surprise'?7:face==='shy'||face==='care'||face==='sad'?8:face==='serious'?5:1;
  if(!expressive&&phase!=='muted')tile=t%4.1<.13?3:1;
  if(expressive){
   const normal=tile;
   if(!active&&action==='bye')tile=10;
   else if(!active&&action==='error')tile=8;
   else if(!active&&action==='smile')tile=4;
   else if(greet&&elapsed<1.12)tile=[9,10,11,10,11,10,9][Math.floor(elapsed*6.25)%7];
   else if(phase==='muted'&&elapsed%9>1)tile=17;
   else if(phase==='hearing'&&nod>1.08&&nod<1.52)tile=nod>1.16&&nod<1.40?15:3;
   else if(['waiting','preparing'].includes(phase)&&elapsed%4.6>.32&&elapsed%4.6<3.25)tile=12;
   else if(face==='sleepy')tile=17;
   else if(face==='troubled')tile=12;
   else if(face==='laugh')tile=14;
   else if(face==='warm'&&(face===resting||phase==='idle'))tile=14;
   else if(!subtle&&phase==='listening'&&cycle>3.3&&cycle<4.1)tile=16;
   else if(!subtle&&phase==='listening'&&cycle>8&&cycle<8.6)tile=14;
   else if(phase==='listening'&&cycle>13&&cycle<13.9)tile=12;
   else if(phase==='speaking'&&face==='joy'&&elapsed%4<1.3)tile=14;
   else if(phase==='speaking'&&face==='surprise'&&elapsed<.48&&lip)tile=13;
   else if(phase==='speaking'&&face==='warm'&&elapsed%5>.8&&elapsed%5<1.45)tile=16;
   if(tile>=9){
    gestures??=sheet('/avatar-gestures.png');
    if(!gestures.naturalWidth)tile=normal;
   }
  }
  const [x,y]=coords[tile];
  ctx.save();ctx.scale(s,s);ctx.fillStyle='#102629';ctx.fillRect(0,0,418,418);
  ctx.translate(209,329+(expressive?Math.sin(t*2)*3:0));ctx.rotate(expressive?(phase==='hearing'?.05:.024)*Math.sin(t*1.6):0);ctx.translate(-209,-320);
  ctx.drawImage(tile>=9?gestures:sprite,tile%3*418,Math.floor((tile%9)/3)*418,418,404,0,0,418,419);
  if(lip){
   const [w,h]=[[0,0],[12,5],[14,9],[15,15],[17,6],[11,14]][lip];
   ctx.fillStyle='#743a33';ctx.beginPath();ctx.ellipse(x,y*419/404+3,w,h,0,0,Math.PI*2);ctx.fill();
   ctx.fillStyle='#d78178';ctx.beginPath();ctx.ellipse(x,y*419/404+3+h*.5,w*.65,h*.3,0,0,Math.PI*2);ctx.fill();
  }
  ctx.restore();
 }

 function manualChat(){return opts.avatarWhen==='talk'&&!window.voiceTalk?.active?.()}
 function hide(){
  manual=false;
  if(manualChat()){sync(true);return}
  opts.voicePet='off';$('voicePet').checked=false;
  localStorage.setItem('prefs',JSON.stringify(opts));sync(true);
 }
 function sync(force=false){
  // Manual display in text chat lasts until the next voice session or reload.
  const textChat=manualChat();
  if(!textChat)manual=false;
  const on=textChat?manual:opts.voicePet!=='off';
  if(toggle.getAttribute('aria-pressed')!==String(on)||toggle.textContent==='アバター'){toggle.setAttribute('aria-pressed',String(on));toggle.textContent='アバター '+(on?'オン':'オフ')}
  const task=speech&&(speech.index>=0||speech.backchannel||speech.index===-5)&&speech.playing&&speech.audible&&!speech.held&&!speech.audio.paused?speech:null;
  const who=task?.character??opts.ttsCharacter;
  if(lastCharacter!==who){lastCharacter=who;resting='';mood=''}
  let phase=on&&!leaving&&!document.hidden?(task?'speaking':status||'idle'):'';
  const title=on?'アバターを隠す':textChat?'アバターを一時的に表示':'アバターを表示';
  if(toggle.title!==title){toggle.title=title;toggle.setAttribute('aria-label',title)}
  if(resting&&(performance.now()>=restUntil||speech||!phase||!opts.petEmotion||
     !['idle','listening','speaking'].includes(phase)))resting='';
  const scene=opts.dailyMood&&phase==='idle'&&opts.reactions!=='off'&&!reduceMotion.matches&&dayScene.current();
  const face=opts.petEmotion?(task?task.face:resting||(phase==='speaking'?'':mood)||(scene?scene.face:'')):'';
  if(scene){if(area.dataset.season!==scene.season)area.dataset.season=scene.season}
  else if(area.dataset.season)delete area.dataset.season;
  const track=task?.lips||'',position=task?.audio.currentTime||0,rate=task?.audio.playbackRate||1;
  const useLive=opts.avatarStyle==='full'||opts.avatarStyle==='liveUpper'||multiStyle()
  const choiceValue=opts.avatarStyle
  if(choice.value!==choiceValue)choice.value=choiceValue;
  const thinking=window.voiceTalk?.thinking?.()&&!task;
  full=!!(!leaving&&(useLive||window.voiceTalk?.active?.()&&opts.avatarStyle==='classicFull'));
  if(phase==='waiting'&&!thinking)phase='hearing';
  const px=full?opts.fullSize:opts.avatarSize;
  const mode=!phase?'off':full?'full':'round';
  if(area.dataset.mode!==mode||area.dataset.size!==String(px)){
   if(area.dataset.mode!==mode){tools.hidden=true;if(drag)release({pointerId:drag.id},true);miniPhase=''}
   area.dataset.mode=mode;area.dataset.size=px;
   area.hidden=!phase;area.classList.toggle('round',!full);
   space.hidden=mode!=='round';
   space.style.setProperty('--portrait-height',(px+12)+'px');
   canvas.title=useLive?'クリックで反応・ドラッグで移動・Shift＋ドラッグで角度・右クリックで設定':full?'ドラッグで移動・右クリックで設定':'右クリックで設定';
   canvas.setAttribute('aria-label',full?'全身アバター':'丸型アバター');
   placeBody();companion.update();
  }
  clearTimeout(timer);
  // Hiding or leaving the live avatar ends a manual pose. A background
  // tab only suspends it, and the saved angles remain available.
  if((!on||!useLive)&&options?.mode==='fixed'){options.mode='auto';saveControls();refreshControls()}
  if(!phase){
   if(!on||leaving)sprite=gestures=actions=null;
   if(!leaving&&on&&document.hidden&&live?.multi&&live.motion)resumeMotion={who:live.who,motion:live.motion}
   if(leaving||!on)resumeMotion=null
   endLive();return
  }
  const custom=portraitFor(who);
  if(!useLive||custom){resumeMotion=null;endLive()}
  if(full&&!custom)prepareDesk();
  if(!custom&&!full){
   sprite??=sheet('/avatar.png');
   if(phase==='listening'&&opts.reactions!=='off'&&!reduceMotion.matches)gestures??=sheet('/avatar-gestures.png');
  }
  const lip=Number(track[Math.floor(position*25)]||0);
  area.dataset.phase=phase;area.dataset.face=face;area.dataset.lip=lip;
  if(useLive&&!custom&&liveFrame(phase,who,face,task,lip)){
   const still=opts.liveMotion==='off'||reduceMotion.matches||options?.power===0
   if(task||!still||!$('songAudio').paused){
    const interactive=!still&&(pointer.down||performance.now()<hotUntil)
    speechStep=1000/(interactive?60:live?.relaxed?15:30)
    if(speechFrame===null){
     if(!speechDue)speechDue=performance.now()+speechStep
     speechFrame=requestAnimationFrame(tickSpeech)
    }
   }else{
    stopSpeechFrames()
    timer=setTimeout(sync,220)
   }
   return
  }
  draw(performance.now()/1000,phase,face,lip);
  timer=setTimeout(sync,task?40:opts.reactions==='off'||reduceMotion.matches?220:opts.reactions==='normal'&&phase!=='idle'?80:140);
 }
 toggle.onclick=()=>{
  if(toggle.getAttribute('aria-pressed')==='true'){hide();return}
  if(manualChat()){manual=true;sync(true);return}
  opts.voicePet='plush';$('voicePet').checked=true;
  localStorage.setItem('prefs',JSON.stringify(opts));sync(true);
 };
 return {sync,hide,envelope,afterSpeech,manual:()=>manual,state(phase,face){status=phase;mood=face;sync()}};
})();
