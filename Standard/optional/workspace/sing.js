'use strict';
window.songUI=(()=>{
 const genres={random:'おまかせ',future:'かわいいフューチャーベース',idol:'アイドルポップ',piano:'ピアノバラード',box:'オルゴール・ワルツ',rap:'メロディックラップ',swing:'スウィング',bossa:'ボサノバ',chip:'チップチューン',cafe:'カフェポップ'};
 const styles={future:/フューチャー|future bass/i,rap:/ラップ|ヒップホップ/,idol:/アイドル/,piano:/バラード|ピアノ/,box:/ワルツ|オルゴール/,swing:/スウィング|スイング/,bossa:/ボサノ[バヴ]/,chip:/チップチューン|ゲーム音楽/,cafe:/カフェポップ/};
 const dialog=$('songDialog'),player=$('songPlayer'),audio=$('songAudio');
 let item=null,source='',owner=null,held=false,finish=null;
 function hold(s){
  if(owner!==s||audio.paused)return;
  held=true;audio.pause();
 }
 function resume(s){
  if(owner!==s||!held)return;
  held=false;audio.play().catch(()=>stop(s));
 }
 for(const select of [$('songGenre'),$('songStyle')])for(const [value,label] of Object.entries(genres))select.add(new Option(label,value));
 function lengthFor(text=''){
  const match=text.normalize('NFKC').match(/(?:^|[^\d.〇一二三四五六七八九十百千])(10|30|三十|十)秒(?:間)?(?:くらい|ぐらい|ほど|程度)?(?=で|の|だけ|に|歌|うた|曲|[、。!?\s]|$)/u);
  if(match)return ['三十','30'].includes(match[1])?30:10;
  return opts.songSeconds===30?30:10;
 }
 function fill(o){
  $('songSeconds').value=o.songSeconds===30?'30':'10';
  $('songGenre').value=o.songGenre||'random';$('songKeep').value=String(o.songKeep||0);
  $('songCheck').checked=o.songCheck!==false;$('songIntent').checked=o.songIntent!==false;
 }
 function commit(){
  Object.assign(opts,{songGenre:$('songGenre').value,songSeconds:Number($('songSeconds').value),songKeep:Number($('songKeep').value),songCheck:$('songCheck').checked,songIntent:$('songIntent').checked});
 }
 function intent(text){
  const aboutArt=/(?:この|その|今の|さっきの)(?:画像|絵|イラスト)(?:に合う|の|をもとに|を元に|をテーマに|から)/.test(text);
  return opts.songIntent&&(aboutArt||!text?.includes('画像'))&&/(?:歌って|うたって|歌を歌って|(?:歌|曲|一曲|１曲|1曲)(?:を)?(?:作って|つくって|お願い))(?:みて|ほしい|欲しい|ください|下さい|くれる|ちょうだい|よ|ね|な|ますか|くれますか)*[。！？!?、\s]*$/u.test(text||'')&&!/(?:歌詞だけ|翻訳|という言葉|という意味|セリフ|台詞|[「『"])/.test(text);
 }
 function stop(s){
  if(s&&s!==owner)return;
  held=false;finish?.();audio.pause();
  if(audio.src)audio.currentTime=0;
  owner=null;
 }
 // Analyze the already decoded file independently of playback and microphone ownership.
 let motionTrack=null,trackId=0
 async function analyzeMotion(bytes){
  const version=++trackId;motionTrack=null
  if(!window.OfflineAudioContext)return
  try{
   const ctx=new OfflineAudioContext(1,1,12000)
   const decoded=await ctx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))
   if(version!==trackId)return
   const samples=decoded.getChannelData(0),stride=Math.round(decoded.sampleRate/25)
   const size=Math.ceil(samples.length/stride),level=new Float32Array(size),high=new Float32Array(size),onsets=new Float32Array(size)
   let peak=.001
   for(let i=0;i<size;i++){
    let power=0,edges=0
    const end=Math.min((i+1)*stride,samples.length)
    for(let j=i*stride;j<end;j++){
     const v=samples[j];power+=v*v
     if(j&&v*samples[j-1]<0)edges++
    }
    level[i]=Math.sqrt(power/stride);high[i]=Math.min(1,edges/56)
    peak=Math.max(peak,level[i]);onsets[i]=Math.max(0,level[i]-(level[i-1]||0))
   }
   let best=0,period=13,offset=0
   for(let lag=9;lag<=23;lag++){
    let match=0
    for(let i=lag;i<size;i++)match+=onsets[i]*onsets[i-lag]
    if(match>best){best=match;period=lag}
   }
   best=0
   for(let i=0;i<period;i++){
    let energy=0
    for(let j=i;j<size;j+=period)energy+=onsets[j]
    if(energy>best){best=energy;offset=i}
   }
   motionTrack={level,high,period,offset,peak}
  }catch{ /* Decoding can be unavailable for a playable format. */ }
 }
 function motionFrame(){
  if(audio.paused||audio.ended||audio.muted||!audio.volume||!motionTrack)return null
  const {level,high,peak,period,offset}=motionTrack
  const t=audio.currentTime*25,i=Math.floor(t),v=Math.min(1,(level[i]||0)/peak*1.55),h=high[i]||0
  return {level:v,high:h,beat:(t-offset)*2*Math.PI/period,lip:v<.045?0:h>.83?4:v<.22?1:v<.53?2:h<.21?5:3}
 }

 function clear(){
  motionTrack=null;trackId++;
  stop();
  if(source)URL.revokeObjectURL(source);
  source='';audio.removeAttribute('src');audio.load();
  if(item)api('songs',{action:'discard',id:item.id}).catch(()=>{});
  item=null;player.hidden=true;
 }
 function describe(data){
  const status={checked:'歌詞照合済み',off:'照合オフ',unavailable:'Haas未起動・照合なし',interrupted:'照合を途中で中断'};
  return [data.name,data.genre,data.seconds&&data.seconds+'秒',status[data.lyricCheck]].filter(Boolean).join(' · ');
 }
 function starLabel(){
  $('songStar').textContent=item.star?'★ お気に入り':'☆ お気に入り';
  $('songStar').setAttribute('aria-pressed',String(item.star));
 }
 async function followPlayback(s){
  if(!s||audio.paused||finish)return;
  owner=s;
  window.voiceTalk.singing(s);
  await new Promise(resolve=>{
   const events=['pause','ended','error','emptied'];
   const done=()=>{
    if(held&&!audio.ended&&!audio.error)return;
    finish=null;owner=null;held=false;
    for(const e of events)audio.removeEventListener(e,done);
    resolve();
   };
   finish=()=>{held=false;done()};
   for(const e of events)audio.addEventListener(e,done);
   if(s.hold||s.manualPause)hold(s);
  });
 }
 // The built-in audio controls can play a song again after its original turn ended.
 audio.addEventListener('play',()=>{
  if(audio.paused||owner)return;
  if(job?.song&&$('songTools').hidden){audio.pause();return}
  if(!voiceTalk.active())return;
  if(!voiceTalk.queueSong(followPlayback))audio.pause();
 });
 async function show(data,s=null){
  clear();item=data;owner=s;
  const bytes=Uint8Array.from(atob(data.audio),c=>c.charCodeAt(0));
  void analyzeMotion(bytes);
  source=URL.createObjectURL(new Blob([bytes],{type:'audio/ogg; codecs=opus'}));
  audio.src=source;audio.volume=Math.min(1,Math.max(0,Number(opts.ttsVolume??100)/100));
  $('songTitle').textContent=item.title;$('songInfo').textContent=describe(item);
  $('songLyrics').textContent=item.lyrics.join('\n');starLabel();
  player.hidden=$('songClose').hidden=$('songTools').hidden=false;
  if(s?.output?.cancelled){owner=null;return}
  try{
   await audio.play();
   if(s&&!audio.paused)await followPlayback(s);
  }catch{owner=null;notice('歌ができました。再生ボタンで聴けます。')}
 }
 async function library(){
  const list=$('songList');list.replaceChildren();
  try{
   const {songs}=await api('songs',{action:'list'});
   if(!songs.length)list.textContent='保存した曲はありません。';
   for(const m of songs){
    const row=node('div','songLine');
    const play=button((m.star?'★ ':'')+m.title,null,async()=>{
     try{
      const clip=await api('songs',{action:'play',id:m.id});
      if(job)return;
      dialog.close();endSpeech();
      if(voiceTalk.active())voiceTalk.queueSong(s=>show({...m,...clip},s));
      else await show({...m,...clip});
     }catch(e){list.textContent=message(e)}
    });
    row.append(play,node('small','',m.name+' · '+m.genre),button('削除',null,async()=>{
     if(!confirm('「'+m.title+'」を保存した曲から削除しますか？'))return;
     try{
      await api('songs',{action:'delete',id:m.id});
      if(item?.id===m.id)clear();
      await library();
     }catch(e){list.textContent=message(e)}
    }));
    list.append(row);
   }
  }catch(e){list.textContent=message(e)}
 }
 function voiceName(id){return desk.presets[id]?.name||namedVoices[id]?.[0]||characters.get(id)?.name||'ミュー'}
 function currentVoice(){return desk.presets[opts.ttsCharacter]||featuredVoices.has(opts.ttsCharacter)?opts.ttsCharacter:'miu'}
 async function run(topicText,id,genre,rows,seconds,turn=null){
  if(job||mediaBusy||changingServer||switching)return;
  if(!config.saved||!$('model').value)return network();
  const s=turn?.owner,controller=new AbortController(),key=crypto.randomUUID();
  const custom=desk.presets[id];
  const voice=custom?voiceProfile({...opts,...custom.settings,ttsCharacter:id,ttsMode:'fixed'}).tts:{speaker:id,mode:'fixed',seed:42};
  const image=opts.instant&&/(?:この|その|さっきの|今の)(?:絵|画像|イラスト)/.test(topicText)&&focus.inspect(rows)?.image;
  const excerpt=rows.filter(m=>!m.memoryIds?.length&&!m.error&&!m.art&&typeof m.content==='string').slice(-4).map(m=>(m.role==='user'?'質問':'返答')+' '+m.content.slice(0,300)).join('\n').slice(-900);
  const context=image?(excerpt.slice(-360)+'\n絵の題材 '+String(image.art.prompt||image.art.source).slice(0,240)+'\n変更点 '+String(image.art.change||'').slice(0,180)):excerpt;
  const args={job:key,recall:window.memoryUI?.takeOnce()?undefined:window.memoryUI?.spec(topicText,'song',{voiceSettings:{ttsCharacter:id}}),endpoint:config.endpoint,model:$('model').value,host:config.host,port:config.port,
   topic:topicText,context,voice,genre,seconds,name:voiceName(id),keep:opts.songKeep,check:opts.songCheck};
  endSpeech();stop();notice();
  job={id:key,controller,voiceOwner:s,song:true,art:true};busy(true);
  const previous=item,guide=window.meguruGuide?.song(key,s,controller.signal);
  function progress(text){
   guide?.update(text);
   $('songTitle').textContent=text;
   if(s)window.voiceTalk.progress(text);
  }
  $('songTools').hidden=$('songClose').hidden=true;player.hidden=false;
  $('songInfo').textContent=args.name;progress('作曲を準備中');
  let result;
  try{
   await stream(await post('sing',args,controller.signal),event=>{
    if(event.status)progress(event.status);
    if(event.song){guide?.close();result=event.song;}
   });
   if(result&&!controller.signal.aborted)await show(result,s);
  }catch(e){
   if(!controller.signal.aborted)notice(message(e));
  }finally{
   guide?.close();
   if(!result||item!==result){
    if(previous){
     $('songTitle').textContent=previous.title;$('songInfo').textContent=describe(previous);
     $('songClose').hidden=$('songTools').hidden=false;
    }else player.hidden=true;
   }
   if(job?.stopAck)await job.stopAck;
   job=null;$('send').disabled=false;busy(false);desk.drain();
  }
  return {artNotice:true,content:''};
 }
 function request(text,turn,rows){
  const genre=Object.keys(styles).find(k=>styles[k].test(text))||opts.songGenre;
  if(!turn)input('');
  return run(text,currentVoice(),genre,rows,lengthFor(text),turn);
 }
 function showLength(){$('songGo').textContent=$('songLength').value+'秒の曲を作って歌う'}
 $('songLength').onchange=showLength;
 $('openSong').onclick=()=>{
  if(job)return;
  const menu=$('songVoice');menu.replaceChildren();
  for(const id of [...Object.keys(desk.presets),...featuredVoices])menu.add(new Option(voiceName(id),id));
  menu.value=currentVoice();$('songStyle').value=opts.songGenre;
  $('songNote').textContent=opts.songKeep?'自動保存 · '+(opts.songKeep===-1?'すべて':'最新'+opts.songKeep+'曲'):'自動保存オフ · 再生画面から保存できます';
  $('songTopic').value=$('prompt').value.trim().slice(0,500);
  $('songLength').value=String(lengthFor($('songTopic').value));showLength();
  $('songShelf').open=false;dialog.showModal();$('songTopic').focus();
 };
 $('songShelf').ontoggle=()=>{if($('songShelf').open)void library()};
 $('songPrefs').onclick=()=>{dialog.close();$('prefs').click();settingsPages.reveal($('songGenre'))};
 $('songGo').onclick=()=>{
  dialog.close();
  const rows=pendingTopic(current)?[]:topic.section(current?.messages||[]);
  const task=[$('songTopic').value.trim(),$('songVoice').value,$('songStyle').value,rows,Number($('songLength').value)];
  if(voiceTalk.active())voiceTalk.queueSong(s=>run(...task,{owner:s}));
  else void run(...task);
 };
 $('songTopic').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$('songGo').click()}};
 $('songStop').onclick=()=>{if(job?.song)cancelTask(job);stop()};
 $('songClose').onclick=clear;
 $('songStar').onclick=async()=>{
  const currentItem=item;
  try{
   const result=await api('songs',{id:item.id,action:item.star?'unstar':'star'});
   if(item===currentItem){item.star=result.star;starLabel()}
  }catch(e){notice(message(e))}
 };
 $('songSave').onclick=()=>{
  const a=document.createElement('a');a.href=source;a.download=item.title.replace(/[\\/:*?"<>|]/g,'_')+'.opus';a.click();
 };
 return {motionFrame,fill,commit,request,stop,clear,intent,hold,resume,busy:()=>!!finish||!audio.paused,owns:s=>!!s&&owner===s,playing:s=>owner===s&&!audio.paused};
})();

