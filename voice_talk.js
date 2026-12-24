'use strict';
((windowSession)=>{
 const button=$('voiceTalk'),state=$('voiceTalkState'),label=button.querySelector('span');
 const lengthMenu=$('voiceLength');
 const details=$('talkDetails'),panel=$('voicePanel');
 function expandTalk(open){
  details.setAttribute('aria-expanded',String(open));
  $('talkOptions').hidden=!open;
  panel.scrollTop=0;
 }
 expandTalk(localStorage.getItem('talkDetailsOpen')==='1');
 details.onclick=()=>{
  const open=$('talkOptions').hidden;
  expandTalk(open);
  localStorage.setItem('talkDetailsOpen',open?'1':'0');
  void refreshEngine();
 };
 const entry=$('talkText'),sendText=$('talkSend'),draw=$('talkArt');
 const textHint=entry.placeholder,drawHint=draw.title;
 function armDrawing(on){
  const attached=!$('pictures').hidden;
  if(attached)on=false;
  draw.setAttribute('aria-pressed',String(on));
  draw.querySelector('span').textContent=attached?'画像を解析':on?'作成を解除':'画像作成';
  $('talkArtSettings').hidden=attached;
  draw.title=attached?'添付した画像を解析します':on?'画像作成を解除して通常の会話に戻ります':drawHint;
  draw.setAttribute('aria-label',draw.title);
  entry.placeholder=window.shareUI?.id()?'共有内容について質問…':attached?'画像について質問…':on?'描きたい内容を話すか、ここに入力…':textHint;
  sendText.textContent=on?'生成':'送信';
  artUI.syncQuick();
 }
 let draftChat;
 function updateEntry(){
  const text=entry.value.trim();
  sendText.disabled=!text&&$('pictures').hidden;
  sendText.title=opts.ctrl?'Ctrl + Enter で送信':'Enter で送信';
  $('talkUrlHint').hidden=!session||webEnabled()||!messageUrls(text).length;
 }
 function showPanel(on){
  if(on&&draftChat!==current)entry.value='';
  draftChat=current;
  armDrawing(false);
  $('talkEntry').hidden=!on;
  previewDraft();updateEntry();
  if(!on)resize();
  if(on){
   $('talkMute').before(state);
   $('talkStrip').append(button);
   $('talkTiming').prepend($('voiceLengthLabel'));
   $('count').before($('talkBackchannelLabel'),$('openShare'),$('openSong'));
   label.textContent='終了';
   button.setAttribute('aria-label','音声会話を終了');
  }else{
   $('voiceTalkRow').append($('openShare'),$('openSong'),$('talkBackchannelLabel'),$('voiceLengthLabel'),button,state);
   button.removeAttribute('aria-label');
  }
  panel.hidden=!on;
  panel.scrollTop=0;
 }
 const lengths={
  one:{hint:'ひとこと（1文、30字程度）',request:'結論だけを短い1文、30字程度で返してください。'},
  short:{hint:'短め（1〜2文、40〜50トークン目安）',request:'結論から短い1〜2文、目安は40〜50トークン。相づちや簡単な質問は一言か一文だけ。長さを無理に埋めず、必要なときだけ理由を一つ添えてください。'},
  normal:{hint:'標準（3〜4文、120字程度）',request:'要点と理由を、長くても3〜4文、合計120字程度で返してください。経緯が必要なら60〜120トークン程度を目安に、順を追って説明します。'},
  detail:{hint:'詳しく（5〜8文、250字程度）',request:'必要な理由や具体例も含め、長くても5〜8文、合計250字程度で説明してください。'},
  free:{hint:'指定なし（通常のチャットと同じ）'}
 };
 const saved=localStorage.getItem('voiceReplyLength');
 lengthMenu.value=Object.hasOwn(lengths,saved)?saved:'normal';
 function updateLength(){
  const current=lengths[lengthMenu.value];
  lengthMenu.title='音声会話の次の返答から適用 · '+current.hint;
  for(const option of lengthMenu.options)option.title=lengths[option.value].hint;
 }
 lengthMenu.onchange=()=>{localStorage.setItem('voiceReplyLength',lengthMenu.value);updateLength()};
 updateLength();
 function replyStyle(){
  const {request}=lengths[lengthMenu.value];
  const instruction=request?'音声会話用の返答です。'+request+' 耳で聞きやすい自然な話し言葉で、前置き、質問の復唱、見出し、表、長い列挙は省きます。重要な注意点は先に伝え、要点を伝えたらそこで終えます。':'';
  return {instruction};
 }
 function wav(parts,rate){
  const count=parts.reduce((n,a)=>n+a.length,0);
  const bytes=new ArrayBuffer(44+count*2),v=new DataView(bytes);
  const ascii=(off,text)=>{for(let i=0;i<text.length;i++)v.setUint8(off+i,text.charCodeAt(i))};
  ascii(0,'RIFF');v.setUint32(4,36+2*count,true);ascii(8,'WAVE');
  ascii(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
  v.setUint32(24,rate,true);v.setUint32(28,2*rate,true);v.setUint16(32,2,true);v.setUint16(34,16,true);
  ascii(36,'data');v.setUint32(40,2*count,true);
  let at=44;
  for(const part of parts)for(const n of part){v.setInt16(at,Math.max(-32768,Math.min(32767,Math.round(n*32768))),true);at+=2;}
  return new Blob([bytes],{type:'audio/wav'});
 }
 let session=null;
 // Show the most recent microphone turn while queued, during image generation,
 // and when the answer has pushed its bubble above the visible chat.
 const heard=$('heardText');
 let heardBubble;
 const watchHeard=new IntersectionObserver(entries=>{
  for(const e of entries)if(e.target===heardBubble)heard.hidden=e.intersectionRatio>=.99;
 },{root:$('viewport'),threshold:[0,.99]});
 function showHeard(text=''){
  watchHeard.disconnect();heardBubble=null;
  heard.textContent=text;heard.hidden=!text;heard.scrollTop=0;
 }
 function syncHeard(){
  const turn=session?.heardTurn;
  if(!turn?.message||!heard.textContent)return;
  const i=current?.messages.lastIndexOf(turn.message);
  const bubble=$('messages').children[i]?.querySelector('.text');
  if(!bubble||bubble===heardBubble)return;
  watchHeard.disconnect();heardBubble=bubble;watchHeard.observe(bubble);
 }
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const elapsed=start=>((performance.now()-start)/1000).toFixed(1)+'秒';
 const log=[];
 function trace(text){
  log.unshift(new Date().toLocaleTimeString('ja-JP')+'　'+text);
  log.length=Math.min(60,log.length);$('talkLog').textContent=log.join('\n');
 }
 function syncPet(){
  const phase=!session?'':session.muted?'muted':session.frames&&button.dataset.phase==='listening'?'hearing':button.dataset.phase||'listening';
  companion.voice(session,button.dataset.phase);
  avatar.state(phase,phase==='speaking'&&opts.petEmotion?session?.output?.face||'':'');
 }
 function show(s,text,phase){
  if(s!==session)return;
  if(s.muted)text='ミュート中 · '+text;
  state.textContent=text;state.hidden=!text;button.dataset.phase=phase;syncPet();
 }
 function keep(s){
  if(s!==session)return;
  const enabled=!!s&&opts.holdVoice&&(opts.ttsEngine.startsWith('cpu_')||!s.low);
  if(s&&s.lastHold!==undefined&&(enabled?s.lastHold&&Date.now()-s.lastHold<15000:!s.lastHold))return;
  if(s)s.lastHold=enabled?Date.now():0;
  fetch('/conversation',{method:'POST',headers:{'Content-Type':'application/json','X-Session':windowSession},
   body:JSON.stringify({active:enabled}),keepalive:true}).catch(()=>{});
 }
 const cpuASR=engine=>engine==='haas15_q4'||engine==='haas15_q8';
 function warmASR(s){
  const engine=opts.voiceEngine;
  if(s!==session||!s.stream||s.muted||!opts.holdVoice||s.warmingASR)return;
  if(!cpuASR(engine)&&engine!=='haas15_q8_gpu')return;
  if(s.warmEngine===engine&&performance.now()-s.lastASR<30000)return;
  s.warmEngine=engine;s.lastASR=performance.now();
  s.warmingASR=api('asr-warm',{engine}).catch(()=>{}).finally(()=>{s.warmingASR=null;if(session===s)companion.update()});
 }
 // Session-only clips. Never queue speculative synthesis behind a real response.
 const ackInterval={natural:1800,before:0};
 const maxAckSeconds=1.5;
 function ackPhrase(o,v,n){
  const id=o.ttsTone?o.ttsCharacter:'';
  if(v.readEnding==='dearu')return 'であるか。';
  if(v.readEnding==='nya')return n%2?'なるほどにゃ。':'はいにゃ。';
  if(v.readEnding==='nanoda')return n%2?'なるほどなのだ。':'了解なのだ。';
  if(v.readEnding==='aru'||v.readEnding==='aruyo')return n%2?'なるほどアル。':'了解アル。';
  if(v.readEnding&&endings[v.readEnding])return (n%2?'なるほど':'了解')+endings[v.readEnding][0]+'。';
  if(v.tts.dialect==='大阪弁')return n%2?'なるほどなあ。':'せやね。';
  if(v.tts.dialect==='博多弁')return n%2?'なるほど。':'そうやね。';
  if(id==='nobunaga')return n%2?'ふむ。':'うむ。';
  if(['little','nanoda','rin'].includes(id))return n%2?'うん。':'あ、はい。';
  if(id==='yui')return n%2?'そうですね。':'はい。';
  if(['butler','gent','kei'].includes(id))return n%2?'なるほど。':'はい。';
  return ['あ、はい。','はい。','なるほど。'][n%3];
 }
 function ackSpec(o,n,cue=null){
  if(!Object.hasOwn(ackInterval,o.backchannel)||!o.holdVoice)return;
  const v=voiceProfile(o),id=o.ttsTone?o.ttsCharacter:'';
  const text=cue?.line||ackPhrase(o,v,n);
  const args={engine:o.ttsEngine,...v.tts,text,delivery:'',acting_event:'',manual:false,preview:false,low_memory:!!o.lowMemory};
  return {key:JSON.stringify([id,o.backchannel,v.readEnding,args,cue?.type]),args,motion:'nod',meguru:cue?.line};
 }
 function cancelWarm(s){
  clearTimeout(s.ackTimer);
  const active=s.ackWarm;
  if(!active)return;
  s.ackWarm=null;
  active.controller.abort();
  const stop=stoppingSpeech=api('tts-stop',{job:active.id}).catch(()=>{});
  stop.then(()=>{if(stoppingSpeech===stop)stoppingSpeech=null});
 }
 function idleAck(s){
  let spec=ackSpec(opts,s.ackCount||0);
  // Always give the ordinary, neutral clip first priority.
  if(opts.meguru&&spec&&s.ackCache?.has(spec.key)){
   spec=meguruUI.cues(opts).map(c=>ackSpec(opts,0,c)).find(x=>!s.ackCache.has(x.key));
  }
  if(!spec||s.low||s.preparing||!config.tts){cancelWarm(s);return}
  if(s.ackWarm?.key===spec.key)return;
  cancelWarm(s);
  if(s.ackCache?.has(spec.key))return;
  s.ackTimer=setTimeout(async()=>{
   s.ackTimer=null;
   if(session!==s||s.output||s.frames||s.partial||s.recognizing||s.queue.length||speech||job||s.muted||s.voiced||stoppingSpeech)return;
   const active=s.ackWarm={key:spec.key,id:crypto.randomUUID(),controller:new AbortController()};
   try{
    const args={...spec.args,job:active.id};
    if(args.engine==='auto')args.engine=(await api('tts-choice',{})).engine;
    if(s.ackWarm!==active)return;
    const chunks=[];
    const reply=await post('tts',args,active.controller.signal);
    await stream(reply,e=>{
     if(!e.wav||s.ackWarm!==active)return;
     const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(e.wav):Uint8Array.from(atob(e.wav),c=>c.charCodeAt(0));
     chunks.push({bytes,lips:avatar.envelope(bytes)});
    });
    if(s.ackWarm!==active||!chunks.length)return;
    const cache=s.ackCache??=new Map();
    if(cache.size>=6)cache.delete(cache.keys().next().value);
    // Lip envelopes sample every 40 ms. Skip long clips, including at slow playback rates.
    const seconds=chunks.reduce((total,c)=>total+c.lips.length/25,0);
    cache.set(spec.key,seconds>0&&seconds<=maxAckSeconds?{chunks,motion:spec.motion,seconds,meguru:spec.meguru}:null);
   }catch{ /* The first spoken block can still include the cue. */ }
   finally{if(s.ackWarm===active){s.ackWarm=null;if(opts.meguru&&s.ackCache?.has(spec.key))idleAck(s)}}
  },450);
 }
 function canAck(s,o){
  const out=s.output;
  return s===session&&out&&!out.cancelled&&!out.cuePlayed&&!s.muted&&!s.queue.length&&
   Object.hasOwn(ackInterval,o.backchannel)&&opts.backchannel===o.backchannel&&
   performance.now()-(s.lastAck??-Infinity)>=ackInterval[o.backchannel]&&
   !['care','serious','sad','warm'].includes(acting.detect(out.question,'',o))&&
   !/死に|苦し|緊急|助けて|痛い|黙って|(?:相づち|相槌|あいづち)(?:は|を)?(?:なし|不要|やめ)|結論だけ|回答だけ|そのまま読|復唱/.test(out.question);
 }
 function countAck(s,line){
  if(line){s.output.miniCue=line;meguruUI.remember(line)}
  s.ackCount=(s.ackCount||0)+1;s.lastAck=performance.now();
 }
 function acknowledge(s,o,signal){
  if(!canAck(s,o))return;
  const out=s.output,n=s.ackCount||0,profile=voiceProfile(o),spec=ackSpec(o,n);
  const play=()=>{
   clearTimeout(out.ackWait);
   if(signal.aborted||s.output!==out||!canAck(s,o)||out.guide||speech||
      s.hold||s.frames||s.recognizing||job?.voiceOwner!==s)return;
   const type=o.meguru&&opts.meguru&&!job.researching&&meguruUI.kind(out.question);
   const cue=type&&meguruUI.cues(o).find(c=>c.type===type&&meguruUI.fresh(c.line));
   const extra=cue&&spec&&s.ackCache?.get(ackSpec(o,n,cue).key);
   const cached=extra&&extra.seconds/o.ttsRate<=maxAckSeconds?extra:s.ackCache?.get(spec?.key);
   const clip=cached&&cached.seconds/o.ttsRate<=maxAckSeconds?cached:null;
   // Natural cues only fill a gap. Never start cold synthesis ahead of the answer.
   if(o.backchannel==='natural'&&(!clip||out.firstText||out.ttsStart))return;
   const generated=clip?.meguru||(!spec&&cue?.line);
   out.guide=readAnswer({currentTarget:document.createElement('button')},-3,generated||ackPhrase(o,profile,n),
    {...o,guide:true,backchannelClip:clip,miniCue:generated,lowMemory:!!s.low},s);
  };
  out.playCue=play;
  if(job.researching&&o.loopGuide!=='off'){
   out.ackWait=setTimeout(play,650);return;
  }
  if(o.backchannel==='before')play();
  else out.ackWait=setTimeout(play,350);
 }
 function prepareVoice(){
  const s=session;
  if(!s?.stream||s.output||s.preparing)return;
  const args={engine:opts.ttsEngine,...voiceProfile(opts).tts};
  const key=JSON.stringify([args.engine,args.speaker,args.reference,args.seed,args.mode,args.gender,args.preset,args.custom,args.anchor_style]);
  if(!opts.holdVoice){
   cancelWarm(s);
   s.voiceKey='';keep(s);void refreshEngine();
   if(s.checkedEngine!==args.engine&&!args.engine.startsWith('cpu_')){
    void desk.measure().then(r=>{if(s===session&&args.engine===opts.ttsEngine&&!opts.holdVoice)s.low=r.free<5000});
   }
   s.checkedEngine=args.engine;return;
  }
  s.checkedEngine=null;
  if(s.voiceKey===key){if(opts.backchannel!=='off'||s.ackWarm||s.ackTimer)idleAck(s);return}
  cancelWarm(s);
  s.voiceKey=key;s.preparing=true;s.low=false;
  keep(s);
  const started=performance.now(),name=engineNames[args.engine];
  trace(name+'の先読み開始');
  companion.update();
  const ready=api('tts-prepare',args);
  void refreshEngine();
  ready.then(result=>{
   if(s!==session)return;
   s.low=!!result.low;
   if(s.low)keep(s);
   trace(result.ready?name+'の先読み完了 '+elapsed(started):s.low?'GPUの空きが少ないため先読みを見送りました':'音声エンジンは処理中です');
  }).catch(()=>{if(s===session)trace('先読みできませんでした。返答時に再試行します')})
  .finally(()=>{s.preparing=false;if(s===session){companion.update();void refreshEngine();prepareVoice()}});
 }
 function configure(){
  const s=session;if(!s)return;
  warmASR(s);
  const listen=!s.muted&&(!s.recognizing||!s.manualCommit)&&(!s.output||s.output.proactive||opts.talkMode!=='wait');
  s.listening=listen;
  s.stream?.getAudioTracks().forEach(track=>track.enabled=listen);
  $('talkCommit').disabled=s.recognizing||(!s.frames&&!s.partial);
  if(!s.output&&!s.recognizing&&!s.frames)show(s,s.partial?'続きをどうぞ':'聞き取り中','listening');
  if(s.output&&!s.frames&&!s.recognizing){
   if(s.manualPause){show(s,'一時停止中 · 「続けて」で再開','paused');return}
   const pending=s.queue.length?' · 予約 '+s.queue.length+'件':'';
   show(s,s.output.stage+(listen?' · 聞き取り中':' · マイク停止')+pending,s.output.played?'speaking':'preparing');
  }
 }
 function resume(s){
  if(s.manualPause)return;
  window.songUI?.resume(s);
  if(s.hold)holdResearch(s,false);
  s.hold=false;
  if(speech?.voiceOwner===s&&speech.held){
   const task=speech;task.held=false;
   if(task.playing)task.audio.play().catch(()=>{if(speech===task&&!task.held)endSpeech(task,true,'error')});
   else playNext(task);
  }
 }
 function clearFrames(s){
  cancelTrial(s);
  s.stopProbe=null;
  Object.assign(s,{before:[],beforeMs:0,voiced:0,breakMs:0,quiet:0,recorded:0,frames:null,tried:false,zeros:0});
 }
 function discard(s){
  clearTimeout(s.timer);s.timer=null;s.partial='';s.pieces=[];s.asr?.abort();s.asrMs=undefined;
  s.epoch++;s.recognizing=false;clearFrames(s);$('talkDraft').textContent='';
  s.heardTurn=null;showHeard();
 }
 function cut(s){
  window.meguruGuide?.stop();s.voiceLink=null;
  window.songUI?.stop(s);
  s.manualPause=false;
  if(s.output){s.output.cancelled=true;s.output.narration?.close()}
  if(job?.voiceOwner===s)cancelTask(job);
  if(speech?.voiceOwner===s)endSpeech();
  s.hold=false;
 }
 function stop(reason='',explicit=false){
  const s=session;if(!s)return;
  window.shareUI?.stop();
  cancelWarm(s);session=null;s.windowWatch?.abort();syncPet();discard(s);cut(s);keep(null);
  clearInterval(s.watch);
  if(s.node){s.node.port.onmessage=null;s.node.port.close();s.node.disconnect()}
  s.source?.disconnect();s.stream?.getTracks().forEach(track=>track.stop());
  s.context?.close().catch(()=>{});
  showPanel(false);
  button.setAttribute('aria-pressed','false');button.dataset.phase='';
  label.textContent='音声会話';state.textContent=reason;state.hidden=!reason;
  if(!mediaBusy&&!job)$('mic').disabled=false;
  trace('会話終了');
  conversationReport.finish(s,explicit);window.memoryUI?.schedule(4000);
  if(explicit)companion.goodbye();
 }
 function onTrackEnd(s){
  if(session===s)stop('マイクが切断されました。接続後に音声会話を再開してください。');
 }
 function recover(s,reason){
  if(session!==s)return;
  trace(reason);configure();show(s,reason+' · 聞き取りを再開','recovery');
 }
 async function respond(s){
  if(s!==session||s.output||!s.queue.length||s.frames||s.recognizing||s.partial)return;
  const next=s.queue.shift(),out={stage:'回答を生成中'};
  cancelWarm(s);s.output=out;configure();keep(s);
  const start=performance.now();
  Object.assign(out,{start,question:next.text,asr:next.asr});
  try{
   if(next.song){await next.song(s);return}
   // Don't wait on a known-offline LAN before a local greeting.
   const miniNow=opts.meguru&&!$('model').value&&!next.draw&&!next.images?.length&&meguruUI.kind(next.text);
   if(s.reconnect&&config.saved&&!miniNow){
    try{
     const data=await api('verify',{model:$('model').value});
     if(s!==session||out.cancelled)return;
     setModels(data);s.reconnect=false;
     if(opts.meguru)status(data.model?'接続済み':'モデル未読込',!!data.model);
    }catch(error){
     if(!opts.meguru||s!==session||out.cancelled)throw error;
     status('未接続');$('model').replaceChildren();displayModel();
    }
   }
   // Resolve once when the queued turn starts. The text prompt and its audio must agree.
   const voiceSettings={...opts},style=replyStyle(),profile=voiceProfile(voiceSettings);
   // Only while a real follow-up is waiting for the LLM. Never delay sending the question.
   if(voiceSettings.voiceContinuity==='linked'&&s.voiceLink&&s.voiceLink.chat===current?.id
      &&s.voiceLink.topic===voiceTopic&&!s.muted&&!next.draw){
    void api('tts-prime',{continuity:s.voiceLink.id}).catch(()=>{});
   }
   const spokenText=text=>acting.spokenLine(spokenProse(text),profile,next.text);
   const onText=()=>{out.firstText??=performance.now()-start};
   const onUserMessage=message=>{if(s.heardTurn===next)next.message=message};
   const answer=await send(false,{text:next.text,images:next.images,draw:next.draw,owner:s,style,voiceSettings,permission:next,onText,onUserMessage});
   out.llm=performance.now()-start;
   trace('回答生成 '+elapsed(start));
   if(s!==session||out.cancelled)return;
   if(answer?.artNotice){
    s.chat=current;
    if(answer.content&&!s.muted){
     out.stage='結果をお知らせします';configure();
     await readAnswer({currentTarget:document.createElement('button')},-2,spokenText(answer.content),{...voiceSettings,guide:true},s);
    }
    return;
   }
   if(!answer?.content?.trim()){
    s.reconnect=true;
    recover(s,'回答を取得できません。次の発話で再接続します');return;
   }
   s.chat=current;
   if(out.narration?.playback){
    const result=await out.narration.playback;
    if(result!=='error'||out.cancelled||s!==session)return;
    if(out.narration.started||out.played){
     recover(s,'続きの再生ができません。回答は画面で確認できます');return;
    }
   }
   const spoken=spokenText(answer.content);
   if(!spoken)return;
   for(let attempt=0;attempt<2;attempt++){
    if(s!==session||out.cancelled)return;
    const index=current.messages.indexOf(answer);
    const control=$('messages').children[index]?.querySelector('[data-read-answer]');
    if(!control)throw Error('回答がありません');
    out.stage=attempt?'音声を再試行中':'音声を準備中';configure();
    out.ttsStart=performance.now();
    const result=await readAnswer({currentTarget:control},index,spoken,{...voiceSettings,ttsRate:opts.ttsRate,lowMemory:(!voiceSettings.ttsEngine.startsWith('cpu_')&&s.low)||attempt>0},s);
    if(s!==session||out.cancelled||result==='ended'||result==='stopped')return;
    if(attempt===0&&!out.played){
     trace('音声生成を再試行');await pause(800);
    }else{recover(s,'再生できません。回答は画面で確認できます');return}
   }
  }catch{
   if(s===session&&!out.cancelled){s.reconnect=true;recover(s,'接続を確認してください')}
  }finally{
   clearTimeout(out.ackWait);out.narration?.close();
   if(out.narration&&speech?.voiceOwner===s)endSpeech();
   if(session===s&&s.output===out){
    s.output=null;configure();prepareVoice();
    if(!s.frames&&!s.recognizing&&!s.partial)void respond(s);
   }
  }
 }
 // Typed questions follow the same voice settings and response policy as microphone turns.
 entry.oninput=updateEntry;
 entry.onkeydown=e=>{
  if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229&&!e.shiftKey&&(!opts.ctrl||e.ctrlKey)){
   e.preventDefault();if(!e.repeat)sendText.click();
  }
 };
 draw.onclick=()=>{
  if(!session)return;
  if(!$('pictures').hidden)return sendEntry();
  const on=draw.getAttribute('aria-pressed')!=='true';
  armDrawing(on);
  if(on&&entry.value.trim())return sendEntry();
  entry.focus();
 };
 sendText.onclick=sendEntry;
 function sendEntry(){
  const s=session,text=entry.value.trim()||(!$('pictures').hidden?'この画像の内容を説明してください。':'');
  if(!$('pictures').hidden&&!$('visionHelp').hidden){$('visionSetup').click();return}
  if(!s||!text)return;
  if(current!==s.chat||(!s.output&&(job||mediaBusy||switching||changingServer))){
   notice('処理が終わってからもう一度送信してください。');return;
  }
  // A typed correction replaces any still-pending recognition, including its timer.
  discard(s);s.partial=text;entry.value='';updateEntry();
  submit(s,true);configure();entry.focus();
 }
 function songStop(text){
  const words=String(text||'').normalize('NFKC').replace(/[\s。、，,.！!？?…]/g,'');
  return /^(?:はい|あ|もう)?(?:歌唱|歌|音楽|曲|再生|サーバー)?(?:を|は)?(?:ストッ[プブ]|すとっぷ|stop|止めて|とめて|やめて|停止|中断)(?:して|ください|下さい|ね|よ|くれる|くれ)?$/i.test(words);
 }
 // A candidate can only stop this song. Never submit speculative text to chat.
 function checkSongStop(s){
  const frames=s.frames,out=s.output,probe={};
  s.stopProbe=probe;
  chunk(s,frames.slice(),probe);
  probe.promise.then(result=>{
   if(s!==session||s.output!==out||s.frames!==frames||s.stopProbe!==probe||!s.hold||s.quiet<260||
      !window.songUI?.owns(s)||!songStop(result?.text))return;
   discard(s);s.queue=[];cut(s);configure();show(s,'歌を停止しました · 聞き取り中','listening');
  });
 }
 function submit(s,typed=false){
  if(s!==session||!s.partial)return;
  const drawing=draw.getAttribute('aria-pressed')==='true';
  clearTimeout(s.timer);s.timer=null;
  const spoken=s.partial;
  let text=spoken;s.partial='';$('talkDraft').textContent='';
  const cmd=text.replace(/[\s。！？、!?，,.…]/g,'');
  if(job?.art&&!job.song&&job.voiceOwner===s&&artUI.request(text,[])?.pending){
   resume(s);configure();notice('画像を準備しています。できあがったらここに表示します。',true);return;
  }
  if(window.shareUI?.id()&&/^(?:画面)?共有(?:を)?(?:終了|停止|やめて|止めて)(?:して)?$/.test(cmd)){window.shareUI.stop();return}
  const stopNow=/^(?:ストップ|すとっぷ|読み上げ停止|全部止めて)$/.test(cmd)||((s.output?.song||job?.song)&&songStop(cmd));
  if(s.output&&/^(?:ちょっと待って|待って|一旦停止|一時停止)(?:ください)?$/.test(cmd)){
   window.songUI?.hold(s);
   s.manualPause=true;s.hold=true;clearTimeout(s.output.ackWait);holdResearch(s,true);
   if(speech?.voiceOwner===s){speech.held=true;speech.audio.pause()}
   configure();return;
  }
  if(s.manualPause){
   s.manualPause=false;
   if(/^(?:続けて|つづけて|再開|再生)(?:ください|して)?$/.test(cmd)){
    resume(s);configure();return;
   }
   cut(s);
  }
  const enough=/^(?:もう(?:それ(?:は|で)?|そこまで(?:で)?)?(?:いい|良い)(?:わ|よ|です|ですから)?|そこまで|中断(?:して)?|(?:読み上げを?)?(?:止めて|とめて|やめて)(?:ください)?)$/.test(cmd);
  if(stopNow||(s.output&&enough)){
   s.queue=[];s.asrMs=undefined;cut(s);configure();show(s,'中断しました · 聞き取り中','listening');return;
  }
  if(!drawing&&s.output&&/^(?:短く|簡潔に|要点だけ)(?:言って|話して|して|教えて)?$/.test(cmd)){
   text='直前の質問に一文で短く答えてください。';cut(s);
  }else if(!drawing&&opts.talkMode==='revise'&&s.output)text='直前の依頼を次の内容で補足・訂正して回答を作り直してください。\n'+text;
  if(s.output&&['interrupt','revise'].includes(opts.talkMode))cut(s);else resume(s);
  if(!drawing&&!$('pictures').hidden&&!$('visionHelp').hidden){
   if(!entry.value)entry.value=text;
   updateEntry();show(s,'画像読み取りの設定を確認してください','listening');return;
  }
  const turn={text,shareId:window.shareUI?.id(),images:!drawing&&!$('pictures').hidden?draftImages().slice():[],draw:drawing,...webPermission(),asr:s.asrMs};
  if(!typed){s.heardTurn=turn;showHeard(spoken)}
  s.queue.push(turn);s.asrMs=undefined;
  if(s.output)show(s,'次の発言を予約しました','waiting');
  void respond(s);
 }
 function chunk(s,frames,trial=null){
  const epoch=s.epoch;
  const promise=s.chain.then(async()=>{
   if(session!==s||s.epoch!==epoch||trial?.cancelled)return '';
   s.asr=new AbortController();
   const start=performance.now();
   try{
    const turn={};
    const text=replaceTerms(await extract('audio',wav(frames,s.context.sampleRate),s.asr.signal,turn)).trim();
    if(s.epoch===epoch)s.asrMs=(s.asrMs||0)+performance.now()-start;
    trace('文字起こし '+elapsed(start));return {text,tail:turn.tail};
   }catch(e){if(epoch===s.epoch&&!e.message.includes('声を検出できませんでした')){
    return {error:e.message.startsWith('GPU認識')?e.message:'認識に失敗したため送信しませんでした'};
   }return ''}
  });
  s.chain=promise;
  if(trial)trial.promise=promise;else s.pieces.push(promise);
 }
 function cancelTrial(s){
  if(s.trial)s.trial.cancelled=true;
  s.trial=null;
 }
 function trialKey(){
  return [opts.voiceEngine,opts.transcriptMode,opts.boostTerms,opts.voiceTerms,gap()];
 }
 function finishChunk(s){
  const trial=s.trial;
  if(trial&&trial.count===s.frames.length&&trialKey().every((x,i)=>x===trial.key[i])){
   s.trial=null;s.pieces.push(trial.promise);
  }else{
   cancelTrial(s);chunk(s,s.frames);
  }
 }
 async function finish(s,manual=false){
  if(s!==session||s.recognizing)return;
  if(!s.frames&&!s.pieces.length){submit(s);return}
  const epoch=s.epoch;
  if(s.frames?.length&&!s.trailing)finishChunk(s);
  const pending=s.pieces;s.pieces=[];
  clearFrames(s);s.recognizing=true;s.manualCommit=manual;configure();show(s,'文字起こし中','waiting');
  const parts=(await Promise.all(pending)).filter(Boolean);
  const text=parts.map(p=>p.text).join('');
  if(session!==s||s.epoch!==epoch)return;
  s.recognizing=false;
  const reason=parts.find(p=>p.error)?.error;
  if(reason){
   discard(s);resume(s);recover(s,reason);void respond(s);return;
  }
  if(/[\p{L}\p{N}]/u.test(text))s.partial+=text;
  // A new phrase may have started while the previous request was still decoding.
  if(s.frames){configure();if(s.quiet>=gap())void finish(s);return}
  if(!s.partial){s.asrMs=undefined;resume(s);configure();void respond(s);return}
  const unfinished=/(?:えーっ?と|えっと|あの|それで|それから|なんですけども?|ですけど|なので|つまり|たとえば|例えば|[一-龯ァ-ヶA-Za-z0-9]は|については|に関しては)[、。…\s]*$/;
  if(!manual&&(unfinished.test(parts.at(-1)?.tail||'')||unfinished.test(s.partial))){
   s.heardTurn=null;showHeard(s.partial);
   $('talkDraft').textContent='続きを待っています';configure();
   s.timer=setTimeout(()=>{if(!s.frames&&!s.recognizing)submit(s)},1800);return;
  }
  submit(s);configure();
 }
 function gap(){
  return opts.talkPace==='manual'?Infinity:opts.talkPace==='custom'?Number(opts.gapSeconds)*1000:Number(opts.talkPace);
 }
 const canvas=$('voiceWave'),pen=canvas.getContext('2d');
 function accept(s,samples){
  if(s!==session||!s.listening||!samples.length)return;
  if(current!==s.chat){stop('チャットが切り替わりました。');return}
  const ms=samples.length/s.context.sampleRate*1000;
  let power=0;
  for(let i=0;i<samples.length;i++)power+=samples[i]*samples[i];
  const rms=Math.sqrt(power/samples.length);
  const playback=window.songUI?.playing(s)||(speech?.voiceOwner===s&&speech.playing&&!speech.held);
  const interrupting=s.output&&(s.output.proactive||opts.talkMode==='interrupt'||opts.talkMode==='revise');
  const song=!!s.output?.song&&window.songUI?.owns(s);
  const floor=song&&interrupting ? .006 :playback?(interrupting ? .014 : .032):.012;
  const loud=rms>=Math.max(floor,song&&interrupting ? Math.min(.018,2.1*s.noise):(playback&&!interrupting?5:3)*s.noise);
  pen.drawImage(canvas,-3,0);pen.clearRect(177,0,3,30);
  const height=Math.max(2,Math.min(30,rms*360));
  pen.fillStyle=loud?'#76e1c7':'#7188a1';pen.fillRect(177,15-height/2,2,height);
  if(!s.frames){
   if(!loud&&!playback)s.noise=.97*s.noise+.03*rms;
   s.before.push(samples);s.beforeMs+=ms;
   while(s.beforeMs>480&&s.before.length>1)s.beforeMs-=s.before.shift().length/s.context.sampleRate*1000;
   // Accumulate syllables across short dips, with decay so isolated clicks cannot add up.
   s.breakMs=loud?0:s.breakMs+ms;
   if(loud)s.voiced+=ms;
   else s.voiced=interrupting&&s.breakMs<=80?Math.max(0,s.voiced-ms*.5):0;
   if(s.voiced<(interrupting?(song?90:130):playback?340:s.output?220:110))return;
   clearTimeout(s.timer);s.timer=null;
   cancelWarm(s);
   if(s.output)clearTimeout(s.output.ackWait);
   if(speech?.backchannel&&speech.voiceOwner===s)endSpeech();
   window.meguruGuide?.stop();window.proactive?.user();
   s.trailing=false;s.frames=s.before;s.recorded=s.beforeMs;s.before=[];s.beforeMs=0;s.quiet=0;
   if(s.output&&!s.output.proactive&&opts.talkMode!=='queue'){
    window.songUI?.hold(s);
    s.hold=true;holdResearch(s,true);
    if(speech?.voiceOwner===s){speech.held=true;speech.audio.pause()}
   }
   keep(s);$('talkCommit').disabled=s.recognizing;
   show(s,s.hold?'返答を一時停止 · 聞き取り中':'話しています','listening');return;
  }
  // A later pause must never validate a partial stop command from an earlier gap.
  if(loud&&s.stopProbe){s.stopProbe.cancelled=true;s.stopProbe=null}
  s.frames.push(samples);s.recorded+=ms;s.quiet=loud?0:s.quiet+ms;
  if(song&&interrupting&&s.hold&&!s.manualPause&&s.recorded<3800&&s.quiet>=280&&s.quiet-ms<280&&
     !s.partial&&!s.pieces.length&&!s.recognizing&&opts.talkPace!=='manual')checkSongStop(s);
  // Short gaps: keep every frame until commit. If speech resumes, discard
  // the speculative text and recognize the complete phrase including the pause.
  // Predict only literal digital silence (e.g. after browser noise suppression).
  // Any different PCM, even below the speech threshold, invalidates the prediction.
  s.zeros=rms===0?(s.zeros||0)+ms:0;
  if(s.trial&&(rms!==0||gap()!==s.trial.key[4]||samples.length!==s.trial.size))cancelTrial(s);
  if(!s.trailing&&cpuASR(opts.voiceEngine)&&gap()===800&&s.zeros>=100&&
     s.quiet>=500&&s.quiet<650&&s.recorded<19000&&!s.tried){
   s.tried=true;
   // Match the exact length finish() would see, including the last worklet block.
   let blocks=0;
   for(let q=s.quiet;q<gap();q+=ms)blocks++;
   s.trial={key:trialKey(),size:samples.length,count:s.frames.length+blocks};
   chunk(s,[...s.frames,new Float32Array(blocks*samples.length)],s.trial);
  }
  // Overlap local transcription with the remaining pause. No chat request until the full gap.
  if(s.quiet>=750&&s.quiet-ms<750&&gap()>1000&&s.frames.length){
   chunk(s,s.frames);s.frames=[];s.recorded=0;s.trailing=true;
  }
  if(s.trailing&&loud)s.trailing=false;
  if(s.trailing&&s.frames.length>12)s.frames.shift();
  if(s.quiet>=gap()){
   trace('無音待ち '+(s.quiet/1000).toFixed(1)+'秒');void finish(s);return;
  }
  if(s.quiet>=300&&s.quiet-ms<300)show(s,opts.talkPace==='manual'?'送信ボタンで確定':'続きを待っています','waiting');
  if(loud&&button.dataset.phase==='waiting')show(s,'話しています','listening');
  // Bound audio buffers, but never treat a chunk boundary as a send command.
  if(s.recorded>=20000){
   if(!s.trailing&&s.quiet<19500)finishChunk(s);
   s.frames=[];s.recorded=0;
  }
 }
 async function startTalk(){
  window.meguruGuide?.stop();
  window.memoryUI?.cancel();
  if(!session)window.songUI?.stop();
  if(session){stop('',true);return;}
  if(job||mediaBusy||speech||!config?.tts||(!opts.meguru&&(!config.saved||!$('model').value))){
   state.hidden=false;state.textContent='モデルの接続と読み上げの準備を確認し、進行中の処理が終わってから開始してください。';return;
  }
  const s={chat:current,reconnect:!!opts.meguru&&!$('model').value,listening:false,chain:Promise.resolve(),epoch:0,queue:[],pieces:[],partial:'',noise:.003};
  clearFrames(s);
  session=s;conversationReport.begin(s);
  checkBackground();if(s!==session)return;
  button.setAttribute('aria-pressed','true');label.textContent='音声会話を停止';
  $('mic').disabled=true;
  show(s,'マイクの許可を確認中…','paused');
  try{
   s.stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}});
   if(s!==session){s.stream.getTracks().forEach(track=>track.stop());return;}
   s.stream.getAudioTracks().forEach(t=>t.enabled=false);
   s.stream.getAudioTracks().forEach(track=>track.addEventListener('ended',()=>onTrackEnd(s),{once:true}));
   warmASR(s);
   if(opts.holdVoice)prepareVoice(); // Overlap model warmup with audio device setup.
   s.context=new AudioContext();
   await s.context.resume();
   if(s!==session)return;
   await s.context.audioWorklet.addModule('/voice_mic.js');
   if(s!==session)return;
   s.source=s.context.createMediaStreamSource(s.stream);
   s.node=new AudioWorkletNode(s.context,'strata-mic-buffer');
   s.node.port.onmessage=e=>accept(s,e.data);
   s.node.onprocessorerror=()=>{if(s===session)stop('マイク処理を続けられませんでした。再度、音声会話を押してください。')};
   s.source.connect(s.node).connect(s.context.destination);
   pen.clearRect(0,0,180,30);showPanel(true);
   $('talkMute').textContent='ミュート';$('talkMute').setAttribute('aria-pressed','false');
   trace('会話開始');configure();
   prepareVoice();
   s.watch=setInterval(()=>{
    if(session!==s)return;
    checkBackground();if(s!==session)return;
    if(s.context.state==='suspended')s.context.resume().catch(()=>recover(s,'マイクの再開に失敗しました'));
    syncPet();
    warmASR(s);
    if(s.output||s.frames&&s.quiet<1000)keep(s);
    if(s.stream.getAudioTracks().some(t=>t.readyState==='ended'))onTrackEnd(s);
   },3000);
  }catch(e){
   if(s===session)stop(e.name==='NotAllowedError'?'マイクの使用が許可されていません。':'マイクを開けません。EdgeとWindowsの入力設定を確認してください。');
  }
 }
 $('talkMute').onclick=()=>{
  const s=session;if(!s)return;
  s.muted=!s.muted;
  if(s.muted){window.meguruGuide?.stop();window.proactive?.user()}
  if(s.muted){
   cancelWarm(s);
   if(s.output)clearTimeout(s.output.ackWait);
   if(speech?.backchannel&&speech.voiceOwner===s)endSpeech();
  }else prepareVoice();
  if(s.muted){discard(s);resume(s);pen.clearRect(0,0,180,30)}
  $('talkMute').setAttribute('aria-pressed',String(s.muted));
  syncPet();
  $('talkMute').textContent=s.muted?'ミュート解除':'ミュート';
  configure();
 };
 $('talkCut').onclick=()=>{
  const s=session;if(!s)return;
  discard(s);s.queue=[];cut(s);configure();show(s,'中断しました','listening');
 };
 $('talkCommit').onclick=()=>{if(session)void finish(session,true)};
 $('pace').onchange=()=>{
  if($('pace').value==='custom'&&job){$('pace').value=opts.talkPace;notice('カスタム秒数は回答の生成後に変更できます。');return}
  opts.talkPace=$('pace').value;apply();
  if(opts.talkPace==='custom'){
   $('prefs').click();settingsPages.reveal($('gapSeconds'));$('gapSeconds').focus();
  }
 };
 $('barge').onchange=()=>{
  opts.talkMode=$('barge').value;apply();
  if(session){if(session.output&&opts.talkMode==='wait'){discard(session);resume(session)}configure()}
 };
 const foregroundOnly=()=>!opts.backgroundTalk;
 function checkBackground(){
  const s=session;
  if(!s||!foregroundOnly())return;
  if(document.hidden){stop('画面を離れたため、音声会話を終了しました。');return}
  if(config?.desktop&&!s.windowWatch)void watchWindow(s);
 }
 async function watchWindow(s){
  const controller=s.windowWatch=new AbortController();
  try{
   while(s===session&&foregroundOnly()){
    const result=await (await post('voice-window',{},controller.signal)).json();
    if(s!==session||!foregroundOnly()||typeof result.minimized!=='boolean')return;
    if(result.minimized){stop('最小化したため、音声会話を終了しました。');return}
   }
  }catch(e){
   if(s===session&&foregroundOnly())stop('画面の状態を確認できないため、音声会話を終了しました。');
  }finally{s.windowWatch=null}
 }
 function available(){
  const s=session;
  return !s||!!(s.listening&&!s.muted&&!s.output&&!s.frames&&!s.recognizing&&!s.partial&&!s.queue.length&&!s.voiced&&!s.hold);
 }
 async function interject(text,settings){
  if(!available()||speech||job||!config?.tts)return false;
  const s=session,out={stage:'声をかけています',ttsStart:performance.now(),proactive:true};
  if(s){cancelWarm(s);s.output=out;configure()}
  try{
   const result=readAnswer({currentTarget:document.createElement('button')},-4,text,settings,s);
   if(!s&&speech?.index===-4)$('stopReading').hidden=false;
   return await result==='ended';
  }finally{
   if(s&&session===s&&s.output===out){
    s.output=null;configure();prepareVoice();
    if(s.queue.length)void respond(s);
   }
  }
 }
 function guideAllowed(owner){
  if(!owner)return available();
  return owner===session&&owner.output&&!owner.output.cancelled&&!owner.muted&&!owner.hold&&
   !owner.voiced&&!owner.frames&&!owner.partial&&!owner.recognizing&&!owner.queue.length;
 }
 function guideLine(line,settings,owner){
  if(speech||!guideAllowed(owner))return;
  if(session)cancelWarm(session);
  return readAnswer({currentTarget:document.createElement('button')},-5,line,settings,session)
   .finally(()=>{if(session&&!session.output)prepareVoice()});
 }
 window.voiceTalk={
  guideAllowed,guideLine,
  available,interject,syncHeard,
  queueSong:song=>{
   const s=session;
   if(!s)return;
   if(s.output||s.frames||s.recognizing||s.partial||s.queue.length){
    notice('会話がひと区切りついてから、もう一度「歌う」を押してください。');return;
   }
   s.queue.push({song,text:'歌って'});void respond(s);return true;
  },
  acknowledge,countAck,attachmentsChanged:()=>{if(session){armDrawing(draw.getAttribute('aria-pressed')==='true');updateEntry()}},
  cancelResearch:s=>{
   if(s!==session)return;
   cut(s);configure();show(s,'調査を中断しました · 聞き取り中','listening');
  },
  shareBoundary(){
   if(!session)return;
   discard(session);session.queue=[];cut(session);entry.value='';updateEntry();configure();
  },
  active:()=>!!session,updateEntry,thinking:()=>!!session?.output&&!session.output.played&&!session.muted,stop,prepare:prepareVoice,configure:()=>{checkBackground();if(session){
   if(opts.talkMode==='wait'&&session.output){discard(session);resume(session)}
   configure();syncPet();keep(session);
  }},
  progress:text=>{
   const s=session;
   if(!s?.output||s.output.cancelled||s.output.played)return;
   s.output.stage=text;
   if(!s.frames&&!s.recognizing)show(s,text+(s.listening?' · 聞き取り中':' · マイク停止'),'preparing');
  },
  singing:s=>{if(session===s&&s.output){s.output.played=true;s.output.song=true;s.output.stage='歌唱中';configure()}},
  playing:(s,face)=>{
   if(session!==s||!s.output)return;
   if(!s.output.played)trace('音声準備 '+elapsed(s.output.ttsStart));
   s.output.face=face;s.output.played=true;s.output.stage='読み上げ中';configure();
  }
 };

 button.onclick=startTalk;
 document.addEventListener('visibilitychange',()=>{checkBackground();});
 window.addEventListener('pagehide',()=>stop());
 document.addEventListener('keydown',e=>{
  if(session&&e.key==='Escape'&&!e.isComposing&&!document.querySelector('dialog[open]')){e.preventDefault();stop('',true);}
 });
})(session);
