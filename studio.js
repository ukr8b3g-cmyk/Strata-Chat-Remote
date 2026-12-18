'use strict';
(()=>{
 const preset=$('ttsCharacter'),note=t=>$('designNote').textContent=t;
 const emotions=['emotionLevel','actingLevel','autoEmotion','manualEmotion','personalActing','petEmotion'];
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
  if(p?.reference&&(!cached||JSON.stringify({...cached,name:''})===JSON.stringify({...p.design,name:''}))){selected={reference:p.reference,seed:p.seed};note('保存した見本を使用中です。')}
  if(cached)note('前回の下書きを復元しました。');
  $('designUpdate').hidden=!p;
  dialog.showModal();dialog.querySelector('.fields').scrollTop=0;
 }
 $('designVoice').onclick=()=>open(false);$('editDesign').onclick=()=>open(true);
 dialog.onclose=stop;
 dialog.addEventListener('input',e=>{
  if(e.target.id!=='designName')invalidate();
  refresh();localStorage.setItem(key(),JSON.stringify(read()));
 });
 $('designClear').onclick=()=>{if(confirm('作成中の下書きを初期化しますか？')){localStorage.removeItem(key());populate({})}};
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
  if(active||speech||window.voiceTalk?.active())throw Error('会話・読み上げを停止してから試してください。');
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
    const r=await post('tts',{...tts,seed,engine,job:controller.id,preview:true,text:d.line.trim()},controller.signal);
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
  const d=read(),custom=validate();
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
  Object.assign(settings,custom,{ttsCharacter:id,ttsMode:reference?'fixed':'direct'});
  desk.presets[id]={name:d.name,base,settings,emotion:voiceDrafts.emotion(),design:d,reference,seed:choice?.seed};
  localStorage.removeItem(key());delete drafts[id];remember();
  desk.library(id);preset.onchange();dialog.close();
  $('voiceStoreInfo').textContent=d.name+' を登録しました。設定画面の「保存」で会話に適用します。';
 }
 $('designSave').onclick=guard(()=>save(false));$('designUpdate').onclick=guard(()=>save(true));
 const zipNote=t=>$('zipNote').textContent=t;
 async function backup(single){
  const voices=Object.entries(desk.presets).filter(([k])=>!single||k===preset.value).map(([id,v])=>({...v,star:desk.stars.has(id)}));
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
   additions[id]={source,name:v.name+'（復元）',base:v.base,settings,emotion,reference:v.reference,seed:v.seed,design:v.design,star:v.star};
  }
  for(const [id,item] of Object.entries(additions)){desk.presets[id]=item;if(item.star)desk.stars.add(id)}
  desk.library(preset.value);zipNote(voices.length+' 件を別名で復元しました。');
 },zipNote);
})();
window.avatar=(()=>{
 const toggle=$('avatarToggle');
 let leaving=false;
 window.addEventListener('pagehide',()=>{leaving=true;sync(true)});
 window.addEventListener('pageshow',e=>{if(e.persisted){leaving=false;sync(true)}});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync(true)});
 const size=$('avatarSize');
 size.oninput=()=>{$('sizeLabel').value=size.value+' px'};
 function updateSize(px){
  if(!Number.isInteger(px)||px<72||px>640)return;
  opts.avatarSize=px;
  if(!$('settings').open){size.value=px;size.oninput()}
 }
 $('prefs').addEventListener('click',async()=>{
  if(!config?.desktop)return;
  const before=size.value;
  try{
   const r=await api('avatar-size');
   if(r.size&&$('settings').open&&size.value===before){updateSize(r.size);size.value=r.size;size.oninput()}
  }catch{}
 });
 let status='',mood='',mini=null,last='',sentAt=0,timer=0,latest=0;
 let sprite=null,gestures=null,timerWindow=window,miniPhase='',since=0,greet=false;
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
 function draw(t,phase,face,lip){
  if(!mini||!mini.isConnected||!sprite?.naturalWidth)return;
  const ctx=mini.getContext('2d'),n=mini.width,s=n/418;
  if(phase!==miniPhase){greet=phase==='listening'&&(!miniPhase||miniPhase==='paused');miniPhase=phase;since=t}
  const elapsed=t-since,cycle=elapsed%22,nod=elapsed%4.8;
  let tile=phase==='muted'||t%4.1<.13?3:phase==='waiting'||phase==='preparing'?(t%5<2?0:2):
   phase==='hearing'?6:face==='joy'?4:face==='surprise'?7:face==='shy'||face==='care'||face==='sad'?8:face==='serious'?5:1;
  if(gestures?.naturalWidth){
   if(greet&&elapsed<1.12)tile=[9,10,11,10,11,10,9][Math.floor(elapsed*6.25)%7];
   else if(phase==='muted'&&elapsed%9>1)tile=17;
   else if(phase==='hearing'&&nod>1.08&&nod<1.52)tile=nod>1.16&&nod<1.40?15:3;
   else if(['waiting','preparing'].includes(phase)&&elapsed%4.6>.32&&elapsed%4.6<3.25)tile=12;
   else if(phase==='listening'&&cycle>3.3&&cycle<4.1)tile=16;
   else if(phase==='listening'&&cycle>8&&cycle<8.6)tile=14;
   else if(phase==='listening'&&cycle>13&&cycle<13.9)tile=12;
   else if(phase==='speaking'&&face==='joy'&&elapsed%4<1.3)tile=14;
   else if(phase==='speaking'&&face==='surprise'&&elapsed<.48&&lip)tile=13;
   else if(phase==='speaking'&&face==='warm'&&elapsed%5>.8&&elapsed%5<1.45)tile=16;
  }
  const [x,y]=coords[tile];
  ctx.save();ctx.scale(s,s);ctx.fillStyle='#102629';ctx.fillRect(0,0,418,418);
  ctx.translate(209,320+Math.sin(t*2)*3+9);ctx.rotate((phase==='hearing'?.05:.024)*Math.sin(t*1.6));ctx.translate(-209,-320);
  ctx.drawImage(tile>=9?gestures:sprite,tile%3*418,Math.floor((tile%9)/3)*418,418,404,0,0,418,419);
  if(lip){
   const [w,h]=[[0,0],[12,5],[14,9],[15,15],[17,6],[11,14]][lip];
   ctx.fillStyle='#743a33';ctx.beginPath();ctx.ellipse(x,y*419/404+3,w,h,0,0,Math.PI*2);ctx.fill();
   ctx.fillStyle='#d78178';ctx.beginPath();ctx.ellipse(x,y*419/404+3+h*.5,w*.65,h*.3,0,0,Math.PI*2);ctx.fill();
  }
  ctx.restore();
 }
 let watching=false,manual=false;
 function manualChat(){return opts.avatarWhen==='talk'&&!window.voiceTalk?.active?.()}
 function hide(){
  manual=false;
  if(manualChat()){sync(true);return}
  opts.voicePet='off';$('voicePet').checked=false;
  localStorage.setItem('prefs',JSON.stringify(opts));sync(true);
 }
 async function watchHidden(){
  if(watching)return;
  watching=true;
  try{
   while(toggle.getAttribute('aria-pressed')==='true'&&!leaving){
    const result=await api('avatar-hidden');
    if(result.hidden===true){hide();return}
    if(result.hidden!==false)return;
   }
  }catch{}finally{watching=false}
 }
 function sync(force=false){
  // Manual display in text chat lasts until the next voice session or reload.
  const textChat=manualChat();
  if(!textChat)manual=false;
  const on=textChat?manual:opts.voicePet!=='off';
  const reveal=on&&toggle.getAttribute('aria-pressed')==='false'&&toggle.textContent!=='アバター';
  if(toggle.getAttribute('aria-pressed')!==String(on)||toggle.textContent==='アバター'){toggle.setAttribute('aria-pressed',String(on));toggle.textContent='アバター '+(on?'オン':'オフ')}
  const task=speech&&speech.index>=0&&speech.playing&&!speech.held&&!speech.audio.paused?speech:null;
  const always=opts.avatarWhen!=='talk';
  const phase=!on?'':leaving?((always||manual)&&opts.closeTray&&opts.avatarMinimized?'idle':''):task?'speaking':status||(config?.desktop?'idle':'');
  const title=on?'アバターを隠す':textChat?'アバターを一時的に表示':'アバターを表示';
  if(toggle.title!==title){toggle.title=title;toggle.setAttribute('aria-label',title)}
  const face=opts.petEmotion?(task?.face||mood):'';
  const track=task?.lips||'',position=task?.audio.currentTime||0,rate=task?.audio.playbackRate||1;
  const popup=!leaving&&mini?.isConnected;
  if(popup){mini.hidden=!phase;if(!phase)mini.nextSibling.hidden=true}
  if(popup&&phase)draw(performance.now()/1000,phase,face,Number(track[Math.floor(position*25)]||0));
  const active=phase&&!popup,skin=active?'plush':'off';
  const key=[skin,phase,face,task?.url,rate,opts.avatarSize,opts.avatarTop,opts.avatarMinimized].join('|');
  if(timer){timerWindow.clearTimeout(timer);timer=0}
  // Keep animation on the visible window's clock while the main page is hidden.
  timerWindow=popup?mini.ownerDocument.defaultView:window;
  if(phase&&(popup||phase!=='idle'))timer=timerWindow.setTimeout(()=>sync(),popup?50:task?800:6000);
  if(!config?.desktop||!force&&!reveal&&last===key&&Date.now()-sentAt<(task?700:5500))return;
  if(!force&&!reveal&&!last&&!phase){last=key;return}
  last=key;sentAt=Date.now();
  const seq=++latest;
  const data={skin,phase:active?phase:'',face,track,position,rate,size:opts.avatarSize,top:opts.avatarTop,showMinimized:opts.avatarMinimized,reveal,seq,epoch:performance.timeOrigin};
  fetch('/pet',{method:'POST',headers:{'Content-Type':'application/json','X-Session':session},body:JSON.stringify(data),keepalive:true})
   .then(r=>r.json()).then(r=>{if(seq===latest&&r.size)updateSize(r.size);if(active&&r.ok&&seq===latest)void watchHidden();if((r.error||r.ok===false)&&seq===latest)notice('アバターを表示できません。')}).catch(()=>{if(seq===latest){last='';if(active)notice('アバターを表示できません。アプリを開き直してください。')}});
 }
 toggle.onclick=()=>{
  if(toggle.getAttribute('aria-pressed')==='true'){hide();return}
  if(manualChat()){manual=true;sync(true);return}
  opts.voicePet='plush';$('voicePet').checked=true;
  localStorage.setItem('prefs',JSON.stringify(opts));sync(true);
 };
 return {sync,hide,envelope,manual:()=>manual,state(phase,face){status=phase;mood=face;sync()},mount(doc){
  // The desktop renderer reads its own atlas. Decode a browser copy only in mini view.
  miniPhase='';gestures=new Image();gestures.src='/avatar-gestures.png';
  sprite=new Image();
  sprite.onload=()=>{if(mini?.isConnected)sync(true)};
  sprite.onerror=()=>notice('アバター画像を読み込めません。ミニ表示を開き直してください。');
  sprite.src='/avatar.png';
  mini=doc.createElement('canvas');mini.width=mini.height=360;mini.className='miniAvatar';mini.setAttribute('aria-label','会話アバター');doc.body.prepend(mini);
  const slider=doc.createElement('input');
  Object.assign(slider,{type:'range',min:'72',max:'640',value:String(opts.avatarSize),step:'1',hidden:true});
  slider.setAttribute('aria-label','アバターの大きさ');slider.className='miniSlider';mini.after(slider);
  const adjust=()=>{mini.style.width='min('+slider.value+'px, 86vw, calc(100dvh - 132px))';slider.title=slider.value+' px'};
  slider.oninput=adjust;adjust();
  slider.onchange=()=>{updateSize(+slider.value);if(config.desktop)api('avatar-size',{size:+slider.value}).catch(()=>{})};
  mini.tabIndex=0;mini.setAttribute('role','button');mini.title='大きさを調整';
  mini.onclick=()=>{slider.hidden=!slider.hidden;if(!slider.hidden)slider.focus()};
  mini.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();mini.click()}};
  sync(true);
 },unmount(){
  if(sprite)sprite.onload=sprite.onerror=null;
  sprite=null;gestures=null;mini=null;sync(true);
 }};
})();
