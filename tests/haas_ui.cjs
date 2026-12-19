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
     window.feed=async(base64,gap)=>{
      const data=base64?new Uint8Array(atob(base64).split('').map(x=>x.charCodeAt(0))):null;
      if(data){
       const pcm=(await ctx.decodeAudioData(data.buffer)).getChannelData(0);
       for(let i=0;i<pcm.length;i+=size)fn({data:pcm.slice(i,i+size)});
      }
      for(let i=0;i<gap;i+=20)fn({data:new Float32Array(size)});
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
  assert.equal(sent.length,count,JSON.stringify({sent,results,state:await p.innerText('#voiceTalkState')}));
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
 for(const [engine,mode] of (devices?[[gpu,'verbatim'],[gpu,'intended'],[cpu,'verbatim']]:[['haas15_q8','verbatim'],['haas15_q4','verbatim'],['haas15_q8','intended'],['haas15_q4','intended']])){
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
  await click('#voiceTalk');await listen();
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
  await click('#voiceTalk');assert.equal(sent.length,7);
  console.log('PASS',engine,mode,sent);report.push({engine,mode,sent,results});
  fs.writeFileSync(output+(devices?'conversation-gpu.json':'conversation.json'),JSON.stringify(report,null,2));
 }
};
