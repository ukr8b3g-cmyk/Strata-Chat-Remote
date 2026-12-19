// TEST_HAAS15=1 runs from test.cjs with an isolated LOCALAPPDATA and TEST_INSTALL_ROOT.
// TEST_HAAS_AUDIO points to the seven Japanese dialogue WAV fixtures (not shipped).
// TEST_HAAS_SETUP starts with an empty test profile. TEST_HAAS_MIC uses dialog1.wav%noloop.
// The default conversation path exercises CPU engines. TEST_HAAS_GPU also checks return to CPU.
const fs=require('node:fs'),assert=require('node:assert/strict');
module.exports=async(p,click,save,has)=>{
 const goSettings=require("./settings_nav.cjs")(p);
 const folder=process.env.TEST_HAAS_AUDIO+'/';
 const output='tests/results/haas15/';fs.mkdirSync(output,{recursive:true});
 const wav=n=>fs.readFileSync(folder+'dialog'+n+'.wav').toString('base64');
 const audio=Array.from({length:7},(_,n)=>wav(n));
 p.setDefaultTimeout(20000);
 await p.addInitScript(()=>{
  const Worklet=window.AudioWorkletNode;
  window.AudioWorkletNode=class extends Worklet{
   constructor(...args){
    super(...args);
    Object.defineProperty(this.port,'onmessage',{set(fn){
     const ctx=args[0],size=ctx.sampleRate/50;
     window.nativeBlocks=async base64=>{
      const data=Uint8Array.from(atob(base64),x=>x.charCodeAt(0));
      const pcm=(await ctx.decodeAudioData(data.buffer)).getChannelData(0);
      const full=new Float32Array(Math.ceil(pcm.length/1024)*1024);
      full.set(pcm);
      for(let i=0;i<full.length;i+=1024)fn({data:full.slice(i,i+1024)});
      window.nativeQuiet=ms=>{
       for(let i=0;i<ctx.sampleRate*ms/1000;i+=1024)fn({data:new Float32Array(1024)});
      };
     };
     window.faint=()=>fn({data:new Float32Array(ctx.sampleRate/50).fill(.001)});
     window.feed=async(base64,gap)=>{
      if(window.trackAudio&&!window.micSamples)window.micSamples=[];
      const emit=data=>{if(window.trackAudio)window.micSamples.push(data);fn({data})};
      const data=base64?new Uint8Array(atob(base64).split('').map(x=>x.charCodeAt(0))):null;
      if(data){
       const pcm=(await ctx.decodeAudioData(data.buffer)).getChannelData(0);
       for(let i=0;i<pcm.length;i+=size)emit(pcm.slice(i,i+size));
      }
      for(let i=0;i<gap;i+=20)emit(new Float32Array(size));
     };
    }});
   }
  };
 });
 let sent=[],results=[];
 await p.route('**/tts-prepare',r=>r.fulfill({json:{ready:true}}));
 await p.route('**/chat',r=>{
  sent.push(r.request().postDataJSON().messages.at(-1).content);
  return r.fulfill({body:'{"text":"了解。"}\n{"done":true}\n'});
 });
 await p.route('**/tts',r=>r.fulfill({body:JSON.stringify({wav:wav(1)})+'\n{"done":true}\n'}));
 await p.exposeFunction('recordASR',t=>results.push(t));
 await p.addInitScript(()=>{
  const real=window.fetch;
  window.fetch=async(...args)=>{
   const response=await real(...args);
   if(args[0]==='/audio')await window.recordASR(await response.clone().json());
   return response;
  };
 });
 const feed=(n,gap)=>p.evaluate(([clip,gap])=>window.feed(clip,gap),[audio[n],gap]);
 const listen=async()=>{
  try{await p.waitForFunction(()=>window.feed&&$('voiceTalk').dataset.phase==='listening')}
  catch(error){
   console.log(await p.evaluate(()=>({phase:$('voiceTalk').dataset.phase,state:$('voiceTalkState').textContent,
    busy:mediaBusy,job:!!job,speaking:!!speech,notice:$('notice').textContent,log:$('talkLog').textContent.slice(0,400)})));
   throw error;
  }
 };
 const stop=async()=>{if(!await p.isVisible('#talkCut'))await click('#talkDetails');await click('#talkCut');await p.waitForFunction(()=>!job&&!speech);await listen()};
 const expectSent=async count=>{
  const limit=Date.now()+22000;
  while(sent.length<count&&Date.now()<limit)await p.waitForTimeout(50);
  if(sent.length!==count)console.error('Unexpected sends',count,sent.length,results.slice(-3),
   await p.evaluate(()=>({phase:$('voiceTalk').dataset.phase,state:$('voiceTalkState').textContent,
    busy:mediaBusy,job:!!job,speaking:!!speech,notice:$('notice').textContent,log:$('talkLog').textContent.slice(0,400)})));
  assert.equal(sent.length,count);
 };
 const report=[];
 const gpu='haas15_q8_gpu',cpu='haas15_q8';
 if(process.env.TEST_HAAS_SETUP){
  // Only run the download test on a new, isolated test profile.
  assert.deepEqual(await p.evaluate(()=>config.asrInstalled),[]);
  assert.deepEqual(await p.evaluate(()=>[opts.voiceEngine,opts.transcriptMode]),['haas15_q4','verbatim']);
  await click('#prefs');await goSettings('voice');await click('#settingsPacks');
  const item=id=>p.locator('#packList input[value="'+id+'"]');
  await item('haas15_q4').check();
  await p.screenshot({path:output+'setup.png'});
  await click('#installPacks');
  await p.waitForFunction(()=>$('packStatus').textContent.includes('準備完了')||$('packStatus').textContent.includes('失敗'),null,{timeout:240000});
  assert.equal(await p.evaluate(()=>opts.voiceEngine),'haas15_q4',await p.innerText('#packStatus'));
  assert.equal(await p.inputValue('#voiceEngine'),'haas15_q4');
  await click('#packs [data-close]');await save();await p.reload();await has('接続済み');
  assert.deepEqual(await p.evaluate(()=>config.asrInstalled),['haas15_q4']);
  await p.setInputFiles('#file',folder+'dialog1.wav');
  await p.waitForFunction(()=>!mediaBusy&&($('prompt').value||$('notice').textContent));
  assert.match(await p.inputValue('#prompt'),/公開しない/,await p.innerText('#notice'));
  console.log('PASS fresh Q4-only download, auto-selection, restart and audio file');
  return;
 }
 if(process.env.TEST_HAAS_RUNTIME_PROMPT){
  await click('#prefs');await goSettings('voice');await click('#settingsPacks');
  await p.waitForSelector('#packList input[value="haas15_q4"]',{state:'attached'});
  const cases=await p.evaluate(()=>{
   const before=[window.confirm,packs,nativeRuntime,haasRuntime];
   const calls=[];
   try{
    packs=(path,{keys})=>calls.push([path,keys]);
    function choose(keys,cpu,asr,accept){
     nativeRuntime=cpu;haasRuntime=asr;
     window.confirm=text=>{calls.push(text.includes('Visual C++ x64'));return accept};
     for(const input of $('packList').querySelectorAll('input'))input.checked=keys.includes(input.value);
     $('installPacks').click();
    }
    choose(['haas15_q4'],true,false,false);
    choose(['haas15_q8'],false,false,true);
    choose(['haas15_q4'],true,true,false);
    choose(['cpu'],false,true,false);
    choose(['cpu','haas15_q4'],false,false,false);
    return calls;
   }finally{[window.confirm,packs,nativeRuntime,haasRuntime]=before}
  });
  assert.deepEqual(cases,[true,true,['components-install',['haas15_q8']],['components-install',['haas15_q4']],true,true]);
  console.log('PASS missing runtime consent, cancellation, combined and installed cases');return;
 }
 if(process.env.TEST_HAAS_DEFAULT){
  assert.deepEqual(await p.evaluate(()=>[opts.voiceEngine,opts.transcriptMode]),['haas15_q4','verbatim']);
  await click('#prefs');
  await goSettings('mic');
  await p.waitForFunction(()=>$('voiceEngine').value==='haas15_q4'&&$('transcriptMode').value==='verbatim');
  const frame=await p.locator('#settings').boundingBox();
  const end=await p.locator('#haasOptions').boundingBox();
  if(process.env.UPDATE_ASR_DOCS){
   fs.mkdirSync('docs/images',{recursive:true});
   await p.screenshot({path:'docs/images/asr-defaults.png',animations:'disabled',clip:{...frame,height:Math.min(frame.height,end.y+end.height-frame.y+14)}});
  }
  await click('#settings [data-close]');
  await p.evaluate(()=>{
   selectAvailableASR(['haas15_q8']);
   if(opts.voiceEngine!=='haas15_q8')throw Error('Q8-only fallback');
   opts.voiceEngine='haas15_q8_gpu';selectAvailableASR(['haas15_q8','haas15_q4']);
   if(opts.voiceEngine!=='haas15_q8_gpu')throw Error('GPU selection lost');
   opts.voiceEngine='whisper';selectAvailableASR(['haas15_q8','haas15_q4']);
   if(opts.voiceEngine!=='haas15_q4')throw Error('Q4 fallback');
  });
  for(const engine of [gpu,'haas15_q4',cpu]){
   await click('#prefs');await goSettings('mic');await p.selectOption('#voiceEngine',engine);
   assert.equal(await p.isVisible('#haasGpuNote'),engine===gpu);
   await save();await p.reload();await has('接続済み');
   assert.equal(await p.evaluate(()=>opts.voiceEngine),engine);
  }
  await click('#prefs');await goSettings('mic');await p.selectOption('#voiceEngine',gpu);await click('#reset');
  assert.equal(await p.inputValue('#voiceEngine'),'haas15_q4');
  assert.equal(await p.inputValue('#transcriptMode'),'verbatim');
  assert.equal(await p.isVisible('#haasGpuNote'),false);
  console.log('PASS Q4_K CPU default, reset, Q4 switch and persisted selection');return;
 }
 const devices=!!process.env.TEST_HAAS_GPU;
 if(process.env.TEST_HAAS_MIC){
  for(const engine of (devices?[cpu,gpu,cpu]:[cpu,'haas15_q4'])){
   await click('#prefs');await goSettings('mic');await p.selectOption('#voiceEngine',engine);await save();
   await p.fill('#prompt','下書き');await click('#mic');await has('録音中');await p.waitForTimeout(4200);
   await click('#accept');await p.locator('#capture').waitFor({state:'hidden'});
   assert.match(await p.inputValue('#prompt'),/^下書きまだ公開しないでください。?$/);
   assert.ok((await p.innerText('#voiceLabel')).includes(engine===gpu?'GPU Q8':engine.slice(-2).toUpperCase()));
   assert.equal(sent.length,0);
   console.log('PASS WebM dictation',engine,await p.inputValue('#prompt'));
  }
  return;
 }
 const compareEngine=process.env.TEST_ASR_ENGINE;
 const perf=compareEngine?'perf-'+compareEngine:null;
 if(perf)assert.ok([cpu,gpu,'haas15_q4'].includes(compareEngine));
 const timings={};
 for(const [engine,mode] of (perf?[[compareEngine,'verbatim'],[compareEngine,'intended']]:devices?[[gpu,'verbatim'],[gpu,'intended'],[cpu,'verbatim']]:[['haas15_q8','verbatim'],['haas15_q4','verbatim'],['haas15_q8','intended'],['haas15_q4','intended']])){
  sent=[];results=[];
  await click('#prefs');
  await goSettings('mic');await p.selectOption('#voiceEngine',engine);
  assert.equal(await p.isVisible('#haasOptions'),engine!=='haas');
  if(engine!=='haas'){
   await p.selectOption('#transcriptMode',mode);
   await p.check('#boostTerms');
   await p.setViewportSize({width:390,height:800});
   await p.locator('#voiceEngine').scrollIntoViewIfNeeded();
   assert.ok(await p.evaluate(()=>$('voiceEngine').getBoundingClientRect().right<=innerWidth));
   await p.setViewportSize({width:1280,height:800});
  }
  await goSettings('talk');await p.selectOption('#talkPace','2500');await save();
  await p.reload();await has('接続済み');
  assert.deepEqual(await p.evaluate(()=>[opts.voiceEngine,opts.transcriptMode,opts.talkPace]),[engine,mode,'2500']);
  if(engine!=='haas'){
   const req=p.waitForRequest('**/audio');
   await p.setInputFiles('#file',folder+'dialog3.wav');
   const h=(await req).headers();
   assert.equal(h['x-voice-engine'],engine);
   assert.equal(h['x-transcript-mode'],mode);
   assert.match(Buffer.from(h['x-voice-keywords'],'base64').toString(),/Codex=コーデックス,コデックス/);
   await p.waitForFunction(()=>!mediaBusy&&($('prompt').value||$('notice').textContent));
   assert.match(await p.inputValue('#prompt'),/Codex/,JSON.stringify([results,await p.textContent('#notice')]));
   await p.fill('#prompt','');
  }
  const warm=perf?p.waitForResponse('**/asr-warm'):null;
  await click('#voiceTalk');await listen();
  if(perf){
   if(warm){
    const response=await warm;
    assert.equal(response.request().postDataJSON().engine,engine);
    assert.equal((await response.json()).ready,true);
   }
   if(!await p.isVisible('#pace'))await click('#talkDetails');
  }
  for(const [n,gap] of [[6,1000],[0,2800],[2,2800],[5,2800]]){
   const old=sent.length;
   const r=p.waitForResponse('**/audio');
   await feed(n,gap);await r;
   if(gap>2500)await p.waitForFunction(()=>$('talkDraft').textContent.includes('続き')||job);
   await p.waitForTimeout(150);
   assert.equal(sent.length,old,engine+' '+mode+' premature '+n);
   await feed(1,2800);await expectSent(old+1);
   assert.match(sent.at(-1),/公開しない/);assert.ok(sent.at(-1).length>14);
   await stop();
  }
  await feed(4,2700);await expectSent(5);assert.match(sent.at(-1),/公開しない/);await stop();
  // Resume immediately before the pending recognition response arrives.
  await feed(6,2700);await feed(1,2800);await expectSent(6);
  assert.match(sent.at(-1),/予定.*公開しない/);await stop();
  await p.selectOption('#pace','manual');
  const r=p.waitForResponse('**/audio');await feed(1,6000);await r;
  assert.equal(sent.length,6);await click('#talkCommit');await expectSent(7);await stop();
  if(perf){
   assert.ok(sent.every(text=>text.split('公開しない').length===2));
   await p.selectOption('#pace','800');
   const times=[];
   for(let i=0;i<3;i++){
    await feed(6,0);
    const start=Date.now();
    for(let j=0;j<8;j++){await feed(-1,100);await p.waitForTimeout(100)}
    await expectSent(8+i);
    assert.match(sent.at(-1),/明日の予定/);
    times.push(Date.now()-start);await stop();
   }
   console.log('800ms replay',mode,times);
   timings[mode]=times;
   fs.writeFileSync(output+perf+'-time.json',JSON.stringify(timings));
   if(engine===gpu){
    // Vulkan uses the normal full-gap path. No second inference on a short pause.
    await feed(6,380);await p.waitForTimeout(150);assert.equal(sent.length,10);
    await feed(1,1100);await expectSent(11);
    assert.match(sent.at(-1),/予定.*公開しない/);await stop();
    await p.selectOption('#pace','1500');
    await feed(6,900);await p.waitForTimeout(450);assert.equal(sent.length,11);
    await feed(1,1800);await expectSent(12);
    assert.match(sent.at(-1),/予定.*公開しない/);await stop();
    await click('#talkMute');await feed(6,2200);await click('#talkMute');
    await feed(6,380);await click('#voiceTalk');await p.waitForTimeout(400);
    assert.equal(sent.length,12);
   }else{
    // Confirm speculative recognition includes exactly the same samples
    // as a normal 800 ms commit, not a shorter utterance.
    await p.evaluate(()=>{window.trackAudio=true});
    const packet=p.waitForRequest('**/audio');
    await feed(6,380);const body=(await packet).postDataBuffer();
    await feed(-1,420);await expectSent(11);
    const same=await p.evaluate(b64=>{
     window.trackAudio=false;
     const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0)),view=new DataView(bytes.buffer);
     const blocks=window.micSamples;
     let quiet=0,j=0;
     for(const block of blocks){
      let power=0;for(const v of block){
       power+=v*v;
       if(view.getInt16(44+2*j++,true)!==Math.max(-32768,Math.min(32767,Math.round(v*32768))))return false;
      }
      quiet=Math.sqrt(power/block.length)>=0.012?0:quiet+20;
      if(quiet>=800)break;
     }
     return 44+j*2===bytes.length;
    },body.toString('base64'));
    assert.ok(same,'PCM differs from complete turn');await stop();
    const trial=p.waitForRequest('**/audio');
    await feed(6,380);await trial;
    assert.equal(sent.length,11);
    await feed(1,1100);await expectSent(12);
    assert.match(sent.at(-1),/予定.*公開しない/);
    assert.equal(sent.at(-1).match(/予定/g).length,1);await stop();
    await p.selectOption('#pace','1500');
    const standard=p.waitForRequest('**/audio');
    await feed(6,900);await standard;
    await p.waitForTimeout(450);assert.equal(sent.length,12);
    await feed(1,1800);await expectSent(13);
    assert.match(sent.at(-1),/予定.*公開しない/);await stop();
    await p.selectOption('#pace','800');
    // A quiet nonzero block must invalidate the anticipated silence.
    const speculative=p.waitForRequest('**/audio');
    await feed(6,380);await speculative;
    const actual=p.waitForRequest('**/audio');
    await p.evaluate(()=>window.faint());await feed(-1,500);
    const corrected=(await actual).postDataBuffer();
    assert.ok(corrected.includes(Buffer.from([33,0,33,0,33,0,33,0])));
    await expectSent(14);assert.match(sent.at(-1),/明日の予定/);await stop();
    // Use the actual 1024-sample worklet size, including fractional milliseconds.
    let calls=0;
    const count=r=>{if(r.url().endsWith('/audio'))calls++};
    p.on('request',count);
    const early=p.waitForResponse('**/audio');
    await p.evaluate(async clip=>{await window.nativeBlocks(clip);window.nativeQuiet(380)},audio[6]);
    await early;assert.equal(sent.length,14);
    await p.evaluate(()=>window.nativeQuiet(550));await expectSent(15);
    p.off('request',count);assert.equal(calls,1);assert.match(sent.at(-1),/明日の予定/);await stop();
    const muted=p.waitForRequest('**/audio');
    await feed(6,380);await muted;await click('#talkMute');
    await feed(-1,1200);await p.waitForTimeout(500);
    assert.equal(sent.length,15);await click('#talkMute');
    const cancelled=p.waitForRequest('**/audio');
    await feed(6,380);await cancelled;
    await click('#voiceTalk');await p.waitForTimeout(400);assert.equal(sent.length,15);
   }
  }else{await click('#voiceTalk');assert.equal(sent.length,7)}
  console.log('PASS',engine,mode,sent);report.push({engine,mode,sent,results});
  fs.writeFileSync(output+(perf?perf+'.json':devices?'conversation-gpu.json':'conversation.json'),JSON.stringify(report,null,2));
 }
};
