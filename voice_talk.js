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
 };
 function showPanel(on){
  if(on){
   $('talkMute').before(state);
   $('talkStrip').append(button);
   $('talkTiming').prepend($('voiceLengthLabel'));
   label.textContent='停止';
   button.setAttribute('aria-label','音声会話を停止');
  }else{
   $('voiceTalkRow').append($('voiceLengthLabel'),button,state);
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
 let session=null,mini=null;
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const elapsed=start=>((performance.now()-start)/1000).toFixed(1)+'秒';
 const log=[];
 function trace(text){
  log.unshift(new Date().toLocaleTimeString('ja-JP')+'　'+text);
  log.length=Math.min(60,log.length);$('talkLog').textContent=log.join('\n');
 }
 function syncPet(){
  const phase=!session?'':session.muted?'muted':session.frames&&button.dataset.phase==='listening'?'hearing':button.dataset.phase||'listening';
  avatar.state(phase,phase==='speaking'&&opts.petEmotion?session?.output?.face||'':'');
 }
 function show(s,text,phase){
  if(s!==session)return;
  if(s.muted)text='ミュート中 · '+text;
  state.textContent=text;state.hidden=!text;button.dataset.phase=phase;syncPet();
  if(mini&&!mini.closed)mini.document.getElementById('miniState').textContent=text;
 }
 function keep(s){
  if(s!==session)return;
  const enabled=!!s&&opts.holdVoice&&(s.engine.startsWith('cpu_')||!s.low);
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
  s.warmingASR=true;s.warmEngine=engine;s.lastASR=performance.now();
  api('asr-warm',{engine}).catch(()=>{}).finally(()=>{s.warmingASR=false});
 }
 function prepareVoice(){
  const s=session;
  if(!s?.stream||s.output||s.preparing)return;
  if(opts.ttsEngine!=='auto')s.engine=opts.ttsEngine;
  const args={engine:s.engine,...voiceProfile(opts).tts};
  const key=JSON.stringify([args.engine,args.speaker,args.reference,args.seed,args.mode,args.gender,args.preset,args.custom,args.anchor_style]);
  if(!opts.holdVoice){
   s.voiceKey='';keep(s);void refreshEngine();
   if(s.checkedEngine!==args.engine&&!args.engine.startsWith('cpu_')){
    void desk.measure().then(r=>{if(s===session&&args.engine===s.engine&&!opts.holdVoice)s.low=r.free<5000});
   }
   s.checkedEngine=args.engine;return;
  }
  s.checkedEngine=null;
  if(s.voiceKey===key)return;
  s.voiceKey=key;s.preparing=true;s.low=false;
  keep(s);
  const started=performance.now(),name=engineNames[args.engine];
  trace(name+'の先読み開始');
  const ready=api('tts-prepare',args);
  void refreshEngine();
  ready.then(result=>{
   if(s!==session)return;
   s.low=!!result.low;
   if(s.low)keep(s);
   trace(result.ready?name+'の先読み完了 '+elapsed(started):s.low?'GPUの空きが少ないため先読みを見送りました':'音声エンジンは処理中です');
  }).catch(()=>{if(s===session)trace('先読みできませんでした。返答時に再試行します')})
  .finally(()=>{s.preparing=false;if(s===session){void refreshEngine();prepareVoice()}});
 }
 function configure(){
  const s=session;if(!s)return;
  warmASR(s);
  const listen=!s.muted&&(!s.recognizing||!s.manualCommit)&&(!s.output||opts.talkMode!=='wait');
  s.listening=listen;
  s.stream?.getAudioTracks().forEach(track=>track.enabled=listen);
  $('talkCommit').disabled=s.recognizing||(!s.frames&&!s.partial);
  if(!s.output&&!s.recognizing&&!s.frames)show(s,s.partial?'続きをどうぞ':'聞き取り中','listening');
  if(s.output&&!s.frames&&!s.recognizing){
   const pending=s.queue.length?' · 予約 '+s.queue.length+'件':'';
   show(s,s.output.stage+(listen?' · 聞き取り中':' · マイク停止')+pending,s.output.played?'speaking':'preparing');
  }
 }
 function resume(s){
  s.hold=false;
  if(speech?.voiceOwner===s&&speech.held){
   const task=speech;task.held=false;
   if(task.playing)task.audio.play().catch(()=>{if(speech===task&&!task.held)endSpeech(task,true,'error')});
   else playNext(task);
  }
 }
 function clearFrames(s){
  cancelTrial(s);
  Object.assign(s,{before:[],beforeMs:0,voiced:0,quiet:0,recorded:0,frames:null,tried:false,zeros:0});
 }
 function discard(s){
  clearTimeout(s.timer);s.timer=null;s.partial='';s.pieces=[];s.asr?.abort();s.asrMs=undefined;
  s.epoch++;s.recognizing=false;clearFrames(s);$('talkDraft').textContent='';
 }
 function cut(s){
  if(s.output){s.output.cancelled=true;s.output.narration?.close()}
  if(job?.voiceOwner===s)cancelTask(job);
  if(speech?.voiceOwner===s)endSpeech();
  s.hold=false;
 }
 function stop(reason=''){
  const s=session;if(!s)return;
  session=null;s.windowWatch?.abort();syncPet();discard(s);cut(s);keep(null);
  clearInterval(s.watch);
  if(s.node){s.node.port.onmessage=null;s.node.port.close();s.node.disconnect()}
  s.source?.disconnect();s.stream?.getTracks().forEach(track=>track.stop());
  s.context?.close().catch(()=>{});mini?.close();mini=null;
  showPanel(false);
  button.setAttribute('aria-pressed','false');button.dataset.phase='';
  label.textContent='音声会話';state.textContent=reason;state.hidden=!reason;
  if(!mediaBusy&&!job)$('mic').disabled=false;
  trace('会話終了');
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
  s.output=out;configure();keep(s);
  const start=performance.now();
  Object.assign(out,{start,question:next.text,asr:next.asr});
  try{
   if(s.reconnect){
    const data=await api('verify',{model:$('model').value});
    if(s!==session||out.cancelled)return;
    setModels(data);s.reconnect=false;
   }
   // Resolve once when the queued turn starts. The text prompt and its audio must agree.
   const voiceSettings={...opts,ttsEngine:s.engine},style=replyStyle(),profile=voiceProfile(voiceSettings);
   const spokenText=text=>acting.spokenLine(spokenProse(text),profile,next.text);
   const onText=()=>{out.firstText??=performance.now()-start};
   const answer=await send(false,{text:next.text,owner:s,style,voiceSettings,allowWeb:next.allowWeb,onText});
   out.llm=performance.now()-start;
   trace('回答生成 '+elapsed(start));
   if(s!==session||out.cancelled)return;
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
   out.narration?.close();
   if(out.narration&&speech?.voiceOwner===s)endSpeech();
   if(session===s&&s.output===out){
    s.output=null;configure();prepareVoice();
    if(!s.frames&&!s.recognizing&&!s.partial)void respond(s);
   }
  }
 }
 function submit(s){
  if(s!==session||!s.partial)return;
  clearTimeout(s.timer);s.timer=null;
  let text=s.partial;s.partial='';$('talkDraft').textContent='';
  const cmd=text.replace(/[\s。！？、!?]/g,'');
  if(/^(ストップ|すとっぷ|ちょっと待って|一旦停止|読み上げ停止)$/.test(cmd)){
   s.queue=[];s.asrMs=undefined;cut(s);configure();show(s,'中断しました · 聞き取り中','listening');return;
  }
  if(opts.talkMode==='revise'&&s.output)text='直前の依頼を次の内容で補足・訂正して回答を作り直してください。\n'+text;
  if(s.output&&['interrupt','revise'].includes(opts.talkMode))cut(s);else resume(s);
  s.queue.push({text,allowWeb:webEnabled(),asr:s.asrMs});s.asrMs=undefined;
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
  const rms=Math.sqrt(samples.reduce((sum,x)=>sum+x*x,0)/samples.length);
  const playback=speech?.voiceOwner===s&&speech.playing&&!speech.held;
  const loud=rms>=Math.max(playback ? .032 : .012,(playback?5:3)*s.noise);
  pen.drawImage(canvas,-3,0);pen.clearRect(177,0,3,30);
  const height=Math.max(2,Math.min(30,rms*360));
  pen.fillStyle=loud?'#76e1c7':'#7188a1';pen.fillRect(177,15-height/2,2,height);
  if(!s.frames){
   if(!loud&&!playback)s.noise=.97*s.noise+.03*rms;
   s.before.push(samples);s.beforeMs+=ms;
   while(s.beforeMs>480&&s.before.length>1)s.beforeMs-=s.before.shift().length/s.context.sampleRate*1000;
   s.voiced=loud?s.voiced+ms:0;
   if(s.voiced<(playback?340:s.output?220:110))return;
   clearTimeout(s.timer);s.timer=null;
   s.trailing=false;s.frames=s.before;s.recorded=s.beforeMs;s.before=[];s.beforeMs=0;s.quiet=0;
   if(s.output&&opts.talkMode!=='queue'){
    s.hold=true;
    if(speech?.voiceOwner===s){speech.held=true;speech.audio.pause()}
   }
   keep(s);$('talkCommit').disabled=s.recognizing;
   show(s,'話しています','listening');return;
  }
  s.frames.push(samples);s.recorded+=ms;s.quiet=loud?0:s.quiet+ms;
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
  if(session){stop();return;}
  if(job||mediaBusy||speech||!config?.saved||!config.tts||!$('model').value){
   state.hidden=false;state.textContent='モデルの接続と読み上げの準備を確認し、進行中の処理が終わってから開始してください。';return;
  }
  const s={chat:current,listening:false,chain:Promise.resolve(),epoch:0,queue:[],pieces:[],partial:'',noise:.003};
  clearFrames(s);
  session=s;
  checkBackground();if(s!==session)return;
  button.setAttribute('aria-pressed','true');label.textContent='音声会話を停止';
  $('mic').disabled=true;
  show(s,'マイクの許可を確認中…','paused');
  try{
   s.engine=opts.ttsEngine==='auto'?(await api('tts-choice',{})).engine:opts.ttsEngine;
   if(s!==session)return;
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
 $('talkMini').onclick=async()=>{
  if(mini&&!mini.closed){mini.focus();return}
  try{
   const popup=window.documentPictureInPicture?await window.documentPictureInPicture.requestWindow({width:360,height:366}):
    window.open('','strataVoice','popup,width=360,height=366');
   if(!popup)throw Error();
   if(!session){popup.close();return}
   mini=popup;
   const doc=mini.document;doc.title='Strata Chat 音声会話';
   const css=doc.createElement('link');css.rel='stylesheet';css.href=new URL('/style.css',location.href).href;doc.head.append(css);
   doc.body.className='talkMini';
   const style=css.cloneNode();style.href=new URL('/studio.css',location.href).href;doc.head.append(style);
   const line=doc.createElement('p');line.id='miniState';line.textContent=state.textContent;doc.body.append(line);
   const row=node('div','row');doc.body.append(row);
   for(const [id,title] of [['talkMute','ミュート'],['talkCut','中断'],['talkCommit','送信'],['voiceTalk','終了']]){
    const b=doc.createElement('button');b.textContent=title;
    b.onclick=()=>{$(id).click();if(id==='talkMute')b.textContent=$(id).textContent};row.append(b);
   }
   mini.addEventListener('pagehide',()=>{mini=null;checkBackground()},{once:true});
  }catch{notice('ミニ表示を開けませんでした。音声会話はこの画面で続けられます。')}
 };
 const foregroundOnly=()=>!opts.backgroundTalk&&(!mini||mini.closed);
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
 window.voiceTalk={
  active:()=>!!session,thinking:()=>!!session?.output&&!session.output.played&&!session.muted,stop,prepare:prepareVoice,configure:()=>{checkBackground();if(session){
   if(opts.talkMode==='wait'&&session.output){discard(session);resume(session)}
   configure();syncPet();keep(session);
  }},
  progress:text=>{if(session?.output)show(session,text,'waiting')},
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
  if(session&&e.key==='Escape'&&!e.isComposing&&!document.querySelector('dialog[open]')){e.preventDefault();stop();}
 });
})(session);
