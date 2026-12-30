'use strict';
const referenceVoices=(()=>{
 const dialog=$('references'),file=$('refFiles'),line=$('refLine'),name=$('refName'),rows=$('refRows');
 const note=t=>$('refNote').textContent=t;
 const hz=48000,limit=30*hz;
 let group=null,items=[],selected=null,controller=null,audio=null,playing=null,version=0;
 function profile(id,title,item,personal){
  const settings={ttsCharacter:id,ttsMode:'fixed',ttsTone:true,ttsEnding:'',ttsPreset:'none',ttsGender:personal?'female':'auto',
   ttsCustom:'',ttsStyle:'none',ttsStyleCustom:'',ttsRate:1,ttsDialect:'auto',ttsAccent:'auto',
   ttsPersonality:personal?'親しみやすく、少しお茶目に、自然な標準語で話す。':''};
  return {name:title,base:'',settings,reference:item.reference,seed:42,source:'file',emotion:{
   emotionLevel:'natural',actingLevel:'natural',manualEmotion:'calm',autoEmotion:true,personalActing:true,petEmotion:true}};
 }
 function init(set){
  if(!set)return;
  const entry=set.items.find(v=>v.label===set.default);
  if(!entry)return;
  if(!desk.presets[set.id]){
   desk.presets[set.id]=profile(set.id,set.name,entry,true);
   desk.library(opts.ttsCharacter);$('voiceStoreInfo').textContent='';localStorage.setItem('installed:'+set.id,'1');
  }
  // Upgrade only the previous reference once. A later manual choice always wins.
  const upgrade='voiceRevision:'+set.id,stored=desk.presets[set.id];
  if(stored.name==='ミュウ'){
   stored.name=set.name;
   desk.library(opts.ttsCharacter);$('voiceStoreInfo').textContent='';
  }
  if(set.previous&&localStorage.getItem(upgrade)!==entry.reference){
   if(stored?.source==='file'&&stored.reference===set.items.find(v=>v.label===set.previous)?.reference){
    stored.reference=entry.reference;
    desk.library(opts.ttsCharacter);$('voiceStoreInfo').textContent='';
   }
   localStorage.setItem(upgrade,entry.reference);
  }
  const b=$('openSamples');b.hidden=false;b.textContent=set.name+'を聴き比べる';b.onclick=()=>open(set);
 }
 function pause(){
  if(audio){audio.onended=null;audio.pause();URL.revokeObjectURL(audio.src);audio.removeAttribute('src');audio=null}
  if(playing){playing.textContent=playing.dataset.label;playing.setAttribute('aria-pressed','false');playing=null}
 }
 function halt(){
  pause();
  if(controller){
   controller.abort();if(controller.id)api('tts-stop',{job:controller.id}).catch(()=>{});
   controller=null;
  }
 }
 function play(data,control){
  const same=playing===control;pause();if(same)return;
  playing=control;control.dataset.label=control.textContent;control.textContent='再生を停止';control.setAttribute('aria-pressed','true');
  const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(data):Uint8Array.from(atob(data),v=>v.charCodeAt(0));
  const player=audio=new Audio(URL.createObjectURL(new Blob([bytes],{type:'audio/wav'})));
  player.onended=pause;
  player.play().catch(e=>{if(audio===player&&e.name!=='AbortError'){pause();note('音声を再生できません。')}});
 }
 function busy(on){
  $('refStop').hidden=!on;$('refGenerate').disabled=on||!items.length;
  file.disabled=line.disabled=on;
  $('refSave').disabled=on||!selected;
 }
 function draw(){
  pause();rows.replaceChildren();
  for(const item of items){
   const row=node('div','refClip');
   const label=node('label'),pick=node('input');
   pick.type='radio';pick.name='refPick';pick.checked=item===selected;
   pick.onchange=()=>{selected=item;$('refSave').disabled=!!controller};
   label.append(pick,node('strong','',item.label+'　'+item.title),node('small','',item.seconds.toFixed(1)+' 秒'));
   const ref=button('見本を聴く',null,()=>play(item.wav,ref));
   const sample=button('合成音を聴く',null,()=>play(item.preview,sample));sample.disabled=!item.preview;
   const actions=node('div','row');actions.append(ref,sample);
   row.append(label,actions);rows.append(row);
  }
  busy(!!controller);
 }
 function reset(){
  ++version;halt();items=[];selected=null;draw();note('');
 }
 async function open(set){
  reset();group=set;const epoch=version;
  $('refInputs').hidden=$('refMake').hidden=!!set;
  line.readOnly=name.readOnly=!!set;file.value='';
  $('referenceTitle').textContent=set?set.name+'の聴き比べ':'音声ファイルから声を作る';
  $('refSave').textContent=set?'この見本を選ぶ':'マイボイスに登録';
  line.value=set?.line||line.defaultValue;name.value=set?.name||'';
  dialog.showModal();dialog.querySelector('.fields').scrollTop=0;
  if(!set)return;
  note('見本を読み込んでいます…');
  try{
   const result=await api('voice-set');if(epoch!==version)return;
   items=result.items.map((v,i)=>({...v,title:v.title||['音声①','音声②','①＋②・無音を短縮'][i]}));
   selected=items.find(v=>v.reference===desk.presets[set.id]?.reference)||items.find(v=>v.label===set.default);
   draw();note('同じ文章・同じシードで生成しました。選んだ見本を声の固定に使います。');
  }catch(e){if(epoch===version)note(e.message)}
 }
 $('openReference').onclick=()=>open(null);
 dialog.onclose=reset;
 // Web Audio decodes locally. Keep pauses between phrases but reduce long gaps.
 function compact(src){
  const dst=new Float32Array(src.length);
  let start=0,used=0,quiet=-1;
  for(let i=0;i<=src.length;i++){
   if(i<src.length&&Math.abs(src[i])<.008){if(quiet<0)quiet=i;continue}
   if(quiet>=0&&i-quiet>=hz*.35){
    const end=quiet+Math.round(hz*.11);
    dst.set(src.subarray(start,end),used);used+=end-start;
    start=i-Math.round(hz*.11);
   }
   quiet=-1;
  }
  dst.set(src.subarray(start),used);return dst.subarray(0,used+src.length-start);
 }
 function encode(pcm){
  const bytes=new Uint8Array(44+pcm.length*2),v=new DataView(bytes.buffer);
  const tag=(at,s)=>bytes.set(new TextEncoder().encode(s),at);
  tag(0,'RIFF');v.setUint32(4,bytes.length-8,true);tag(8,'WAVEfmt ');v.setUint32(16,16,true);
  v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,hz,true);v.setUint32(28,2*hz,true);
  v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,'data');v.setUint32(40,bytes.length-44,true);
  for(let i=0;i<pcm.length;i++)v.setInt16(44+i*2,Math.max(-32768,Math.min(32767,Math.round(pcm[i]*32768))),true);
  let binary='';for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(binary);
 }
 file.onchange=async()=>{
  reset();const epoch=version,files=[...file.files];if(!files.length)return;
  if(!name.value.trim())name.value=files[0].name.replace(/\.[^.]+$/,'').slice(0,36);
  note('音声を確認しています…');
  try{
   const parts=[],choices=[];
   if(files.reduce((sum,f)=>sum+f.size,0)>64*1024*1024)throw Error('合計64 MB以内の短い音声を選んでください。');
   let clipped=false;
   for(const f of files){
    if(!/\.(wav|mp3)$/i.test(f.name))throw Error('MP3かWAVを選んでください。');
    const ctx=new OfflineAudioContext(1,1,hz);
    const data=await ctx.decodeAudioData(await f.arrayBuffer());
    if(epoch!==version)return;
    const pcm=new Float32Array(Math.min(limit,data.length));
    clipped||=data.length>limit;
    for(let ch=0;ch<data.numberOfChannels;ch++){
     const src=data.getChannelData(ch);
     for(let i=0;i<pcm.length;i++)pcm[i]+=src[i]/data.numberOfChannels;
    }
    if(pcm.length<hz||!pcm.some(x=>Math.abs(x)>.008))throw Error(f.name+' は1秒以上の声が入った音声にしてください。');
    parts.push(compact(pcm));choices.push({title:f.name,pcm});
   }
   if(parts.length>1){
    const space=Math.min(Math.round(hz*.22),Math.floor(limit/(4*parts.length)));
    const budget=Math.floor((limit-space*(parts.length-1))/parts.length);
    const joined=new Float32Array(limit);let n=0;
    for(const p of parts){
     if(n)n+=space;
     const slice=p.subarray(0,budget);joined.set(slice,n);n+=slice.length;clipped||=slice.length<p.length;
    }
    choices.push({title:'すべて結合・無音を短縮',pcm:joined.subarray(0,n)});
   }
   items=choices.map(({title,pcm},i)=>({title,label:i<26?String.fromCharCode(65+i):String(i+1),seconds:pcm.length/hz,wav:encode(pcm)}));
   selected=items.length===1?items[0]:null;draw();
   note('見本を選んで登録できます。'+(clipped?'30秒に収まるよう先頭から切り出しました。':''));
  }catch(e){if(epoch===version)note(e.name==='EncodingError'?'音声を開けません。別のMP3かWAVを選んでください。':e.message)}
 };
 async function cache(item){
  if(!item.reference)item.reference=(await api('voice-cache',{wav:item.wav})).reference;
  return item.reference;
 }
 line.oninput=()=>{for(const i of items)delete i.preview;draw();note('この文章で試聴音声を作り直せます。')};
 $('refStop').onclick=()=>{halt();busy(false);note('停止しました。')};
 $('refGenerate').onclick=async()=>{
  if(controller||!items.length)return;
  if(speech||window.voiceTalk?.active()){note('音声会話・読み上げを止めてからお試しください。');return}
  const text=line.value.trim();if(!text){note('試聴する文章を入力してください。');return}
  halt();const c=controller=new AbortController();busy(true);
  try{
   let engine=$('ttsEngine').value;if(engine==='auto')engine=(await api('tts-choice')).engine;
   for(const [i,item] of items.entries()){
    if(c!==controller)return;
    note('試聴音声を作成中　'+(i+1)+' / '+items.length);
    const reference=await cache(item);if(c!==controller)return;
    c.id=crypto.randomUUID();
    const reading=jaReading.snapshot({...opts,...jaReading.draft(),...acting.read(),readMode:$('readMode').value});
    const res=await post('tts',{job:c.id,engine,mode:'fixed',reference,seed:42,preview:true,text,...jaReading.payload(text,reading)},c.signal);
    const chunks=[];await stream(res,e=>{if(e.wav)chunks.push(e.wav)});
    if(c!==controller)return;
    if(chunks.length!==1)throw Error('文章を短くしてお試しください。');
    item.preview=chunks[0];draw();
   }
   note('「見本を聴く」と「合成音を聴く」で比べ、固定する声を選んでください。');
  }catch(e){if(c===controller)note(e.message)}
  finally{if(c===controller){controller=null;busy(false)}}
 };
 $('refSave').onclick=async()=>{
  const choice=selected,title=name.value.trim(),epoch=version;
  if(!choice||controller)return;
  if(!title){note('声の名前を入力してください。');name.focus();return}
  $('refSave').disabled=true;
  try{
   await cache(choice);if(epoch!==version||choice!==selected||!dialog.open)return;
   const id=group?.id||'saved-'+crypto.randomUUID(),prev=desk.presets[id];
   const entry=prev?{...prev,reference:choice.reference,seed:42}:profile(id,title,choice,!!group);
   desk.presets[id]=entry;desk.library(id);$('ttsCharacter').onchange();dialog.close();
   $('voiceStoreInfo').textContent=title+(group?'の見本を選びました。':' を登録しました。')+'下の「保存」で会話に適用します。';
  }catch(e){if(epoch===version){note(e.message);$('refSave').disabled=false}}
 };
 return {init};
})();
