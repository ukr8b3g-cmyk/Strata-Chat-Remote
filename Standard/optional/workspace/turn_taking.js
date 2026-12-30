// Speech timing is advisory. The recorder, echo canceller and audio player
// keep their existing paths. No predicted event can send or stop a message.
'use strict'
window.StrataTurn=(()=>{
 const modes=new Set(['observe','assist'])
 const readyContexts=new WeakMap()
 let closing=Promise.resolve()
 const clock=()=>performance.now()
 const status=text=>{const el=$('turnStatus');if(el&&el.textContent!==text)el.textContent=text}
 const active=t=>!t.dead&&t.owner.turn===t
 const enabled=s=>s.context&&s.source&&s.listening&&!s.muted&&!s.output?.song&&!s.manualPause&&
   opts.talkPace==='auto'&&modes.has(opts.turnPrediction)
 function packet(pcm){
  const a=new Uint8Array(pcm)
  return a.toBase64?a.toBase64():btoa(String.fromCharCode(...a))
 }
 function label(t){
  return t.mode==='assist'?'補助中':'予測のみ'
 }
 async function request(t,op,extra){
  const stop=new AbortController()
  const timer=setTimeout(()=>stop.abort(),op==='open'?8000:op==='close'?2200:950)
  try{
   const r=await post('turn-prediction',{...extra,op,owner:t.id},stop.signal)
   return await r.json()
  }finally{clearTimeout(timer)}
 }
 // Open and close are idempotent for the same owner. A connection loss
 // can happen after the server has acted. Never duplicate a PCM frame,
 // displace someone else's session, or retry an unsupported configuration.
 async function lifecycle(t,op){
  const id=t.id,isOpen=op==='open'
  for(let attempt=0;;attempt++){
   if(attempt){
    await new Promise(resolve=>setTimeout(resolve,isOpen?160:80))
    if(id!==t.id||isOpen&&(!active(t)||!enabled(t.owner)))return
    t.metrics.controlRetries=(t.metrics.controlRetries||0)+1
   }
   try{
    const response=await request(t,op,{})
    if(!attempt&&isOpen&&!response.ready&&response.reason==='busy')continue
    return response
   }catch(err){
    if(attempt||!['TypeError','NetworkError'].includes(err?.name))throw err
   }
  }
 }
 function gap(t,intentional=false,kind='stream'){
  t.last=null;t.prev=null;t.pending=null;t.end=null;t.seq=0;t.generation++;t.history.length=0
  if(intentional)t.metrics.resets++
  else{
   const m=t.metrics;m.gaps++
   m.causes[kind]=(m.causes[kind]||0)+1
  }
 }
 function disconnect(t){
  t.release?.();t.release=null
  if(t.node){
   t.node.port.onmessage=null;t.node.port.close()
   try{t.owner.source.disconnect(t.node)}catch{}
   t.node.disconnect();t.node=null
  }
 }
 function close(s){
  const t=s?.turn
  if(!t)return
  t.dead=true;s.turn=null;t.pending=t.last=t.prev=null;t.history.length=0
  disconnect(t)
  // Drain only the turn-taking worker. Never wait here in the recorder.
  closing=t.opening.catch(()=>{}).then(async()=>{
   if(t.sent)await lifecycle(t,'close').catch(()=>{})
  })
  if(!s.turnFailed)status('')
 }
 function unavailable(t,reason='prepare'){
  if(!active(t))return
  t.metrics.lastFault=reason
  t.owner.turnFailed=true;t.metrics.failed++
  close(t.owner)
  status('予測を休止中。通常の判定を使います。')
 }
 // Keep the recorder independent of MaAI. After a healthy start, a
 // stalled pipe or lost HTTP request may be transient. Recreate only the
 // predictor with a new owner. Never replay buffered audio or an old result.
 function recover(t,reason){
  if(!active(t)||t.restarting)return
  if(!enabled(t.owner))return close(t.owner)
  if(!t.healthy||t.attempts>=2)return unavailable(t,reason)
  t.attempts++;t.restarting=true;t.good=0
  t.metrics.lastFault=reason;t.metrics.restarts++
  gap(t,false,'worker');disconnect(t)
  status('予測を再準備中。通常の判定で会話を続けます。')
  const prior=t.opening
  t.opening=prior.catch(()=>{}).then(async()=>{
   if(!active(t))return
   await lifecycle(t,'close').catch(()=>{})
   if(!active(t)||!enabled(t.owner))return
   t.id=crypto.randomUUID()
   await open(t,Promise.resolve())
   if(active(t)){t.restarting=false;t.recovering=true}
  })
  t.opening.catch(()=>unavailable(t,'reopen'))
 }
 function sample(t,q){
  const a=t.metrics
  t.inFlight=true
  const generation=t.generation,seq=t.seq++
  request(t,'frame',{generation,seq,pcm:packet(q.pcm)}).then(r=>{
   if(!active(t)||generation!==t.generation)return
   if(!r.ready){
    const codes=['closed','timeout','busy','sequence','unavailable']
    return codes.includes(r.reason)?recover(t,r.reason):unavailable(t,'response')
   }
   if(r.generation!==generation||r.seq!==seq||!r.frame||!Number.isFinite(r.ms))return unavailable(t,'response')
   const now=clock(),age=now-q.at
   a.frames++;a.cpuMs.push(r.ms);a.latency.push(age)
   if(a.cpuMs.length>256){a.cpuMs.shift();a.latency.shift()}
   if(age>200){a.stale++;gap(t,false,'expired');return}
   t.healthy=true
   if(t.recovering){t.metrics.recovered++;t.recovering=false}
   // Bound restarts during recurring faults. Re-arm only after a stable run.
   if(++t.good>=32)t.attempts=0
   t.prev=t.last;t.last={at:q.at,end:q.end,frame:r.frame}
   t.history.push(t.last)
   if(t.history.length>30)t.history.shift()
  }).catch(()=>{
   // A reset can invalidate a pending fetch while speech is resuming.
   // An obsolete failure has no authority over the next generation.
   if(generation===t.generation)recover(t,'transport')
  }).finally(()=>{
   t.inFlight=false
   if(!active(t)||!t.pending)return
   const next=t.pending;t.pending=null
   if(clock()-next.at>160){a.dropped++;gap(t,false,'queue');return}
   sample(t,next)
  })
 }
 function accept(t,data){
  if(!active(t)||t.restarting||!enabled(t.owner))return
  if(data.gap){gap(t,false,data.reason||'stream');return}
  const ctx=t.owner.context
  const delay=Math.max(0,(ctx.currentTime-data.end/ctx.sampleRate)*1000)
  if(!Number.isFinite(delay)||delay>160||!(data.pcm instanceof ArrayBuffer)||data.pcm.byteLength!==5120){
   t.metrics.dropped++;gap(t,false,'arrival');return
  }
  if(t.end!=null&&Math.abs(data.end-t.end-ctx.sampleRate*.08)>1.1)gap(t,false,'sequence')
  t.end=data.end
  const entry={pcm:data.pcm,at:clock()-delay,end:data.end}
  if(!t.inFlight)sample(t,entry)
  else if(!t.pending)t.pending=entry
  else{t.metrics.dropped+=2;gap(t,false,'queue')}
 }
 // Tap the media element's actual rendered audio via a separate capture track.
 // Nothing is routed back to the speaker. If it is unavailable, mark the gap
 // instead of predicting from a pre-generated future buffer or false silence.
 function playback(s,audio){
  const t=s?.turn
  if(!t?.node||!active(t)||s.output?.song)return
  t.release?.()
  const events=new AbortController(),opts={signal:events.signal}
  const node=t.node
  const shared=s.reference?.audio===audio&&s.reference.src===audio.src&&s.reference.capture
  let stream,source,track,gain=0,uncertain=false
  const adjust=()=>{
   const playing=!audio.paused&&!audio.ended&&!audio.muted&&audio.volume>0
   const next=!playing?0:uncertain||audio.seeking||!source||track.muted||track.readyState!=='live'?-1:audio.volume
   if(gain===next)return
   if(next<0){t.metrics.unaligned++;gap(t,false,'capture')}
   gain=next;node.port.postMessage({gain})
  }
  function detach(){source?.disconnect();source=null;track=null}
  function attach(){
   const next=stream?.getAudioTracks().find(a=>a.readyState==='live')
   if(next!==track){
    detach()
    if(next)try{
     track=next
     source=s.context.createMediaStreamSource(new MediaStream([track]))
     source.connect(node,0,1)
     for(const name of ['mute','unmute','ended'])track.addEventListener(name,adjust,opts)
     t.metrics.outputs++
    }catch{detach()}
   }
   adjust()
  }
  try{
   stream=shared?shared():audio.captureStream()
   stream.addEventListener('addtrack',attach,opts);stream.addEventListener('removetrack',attach,opts)
  }catch{}
  for(const name of ['pause','ended','volumechange','emptied','error'])audio.addEventListener(name,adjust,opts)
  for(const name of ['waiting','seeking','stalled'])audio.addEventListener(name,()=>{uncertain=true;adjust()},opts)
  for(const name of ['playing','seeked'])audio.addEventListener(name,()=>{uncertain=false;attach()},opts)
  t.release=()=>{
   events.abort();detach()
   if(!shared)stream?.getTracks().forEach(v=>v.stop())
   if(gain)node.port.postMessage({gain:0})
   t.release=null
  }
  attach()
 }
 async function open(t,prior){
  await prior
  if(!active(t))return
  const s=t.owner,ctx=s.context
  // The recorder already owns the input. A transient module fetch failure
  // should not disable prediction for the remainder of a long conversation.
  // A URL fragment gives the worklet a fresh module key without changing the
  // server route. Only retry transport failures, and only once while active.
  for(let attempt=0;attempt<2;attempt++){
   if(!active(t)||!enabled(s)||ctx.state==='closed')return
   if(!readyContexts.has(ctx)){
    const url=attempt?'/turn_audio.js#retry':'/turn_audio.js'
    readyContexts.set(ctx,ctx.audioWorklet.addModule(url))
   }
   const loaded=readyContexts.get(ctx)
   try{await loaded;break}
   catch(err){
    if(readyContexts.get(ctx)===loaded)readyContexts.delete(ctx)
    if(attempt||!['AbortError','NetworkError'].includes(err?.name))throw err
    await new Promise(resolve=>setTimeout(resolve,120))
    if(!active(t))return
    t.metrics.moduleRetries=(t.metrics.moduleRetries||0)+1
   }
  }
  if(!active(t))return
  t.sent=true
  const result=await lifecycle(t,'open')
  if(!active(t)||!enabled(s))return
  if(!result.ready||result.device!=='CPU'||result.frameSamples!==1280){
   const fault=['busy','timeout','unavailable','closed'].includes(result.reason)?result.reason:'response'
   return unavailable(t,fault)
  }
  const n=t.node=new AudioWorkletNode(ctx,'strata-turn-pair',{numberOfInputs:2,numberOfOutputs:1,
    outputChannelCount:[1],channelCount:1,channelCountMode:'explicit'})
  n.port.onmessage=e=>accept(t,e.data)
  n.onprocessorerror=()=>{if(t.node===n)recover(t,'worklet')}
  s.source.connect(n,0,0);n.connect(ctx.destination)
  if(speech?.voiceOwner===s&&speech.audible)playback(s,speech.audio)
  status(label(t)+' · CPU')
 }
 function sync(s){
  if(!s)return
  if(!enabled(s)){
   close(s)
   if(!modes.has(opts.turnPrediction)){s.turnFailed=false;status('')}
   return
  }
  if(s.turnFailed)return
  if(s.turn){
   s.turn.mode=opts.turnPrediction
   if(s.turn.node)status(label(s.turn)+' · CPU')
   return
  }
  const metrics=s.turnMetrics??={frames:0,cpuMs:[],latency:[],outputs:0,unaligned:0,failed:0,stale:0,
    dropped:0,gaps:0,causes:{},resets:0,silent:0,shortHolds:0,wouldHold:0,wouldSilence:0,restarts:0,recovered:0,lastFault:''}
  const t=s.turn={id:crypto.randomUUID(),owner:s,mode:opts.turnPrediction,generation:0,seq:0,metrics,history:[],attempts:0,good:0}
  status('CPUで準備中…')
  t.opening=open(t,closing)
  t.opening.catch(err=>unavailable(t,!t.sent?'module':
   ['TypeError','NetworkError'].includes(err?.name)?'transport':'prepare'))
 }
 function snapshot(s){
  const t=s.turn
  if(!t?.prev||!t.last||!enabled(s)||t.mode!==opts.turnPrediction||s.context.state!=='running')return null
  const now=clock()
  const age=Math.max(now-t.last.at,(s.context.currentTime-t.last.end/s.context.sampleRate)*1000)
  if(age<0||age>200||now-t.prev.at>290||Math.abs(t.last.end-t.prev.end-s.context.sampleRate*.08)>1.1)return null
  const rate=s.context.sampleRate
  const end=(s.context.currentTime-(s.quiet||0)/1000)*rate
  // A few probability values around the last voiced sample retain information
  // about intonation. An audio gap clears all history. No past PCM is kept.
  const tail=s.quiet>=700?t.history.filter(x=>x.end>=end-.08*rate&&x.end<end+.16*rate).map(x=>x.frame):null
  return {recent:t.last.frame,previous:t.prev.frame,age,mode:t.mode,tail}
 }
 function summary(m){
  if(!m)return
  const {latency,cpuMs,...rest}=m
  const p95=v=>v.length?Math.round([...v].sort((a,b)=>a-b)[Math.ceil(v.length*.95)-1]):null
  return {...rest,causes:{...rest.causes},frameP95:p95(cpuMs),availableP95:p95(latency)}
 }
 return {sync,close,playback,snapshot,summary,reset:s=>{if(s?.turn)gap(s.turn,true)}}
})()
