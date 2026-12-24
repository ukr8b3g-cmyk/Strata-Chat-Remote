const fs=require('node:fs'),assert=require('node:assert/strict');
module.exports=async(p,click,feed)=>{
 const wav=fs.readFileSync(process.env.TEST_SPEECH_WAV).toString('base64');
 const questions=[],tts=[],stops=[];
 p.setDefaultTimeout(12000);
 let realASR=false,slow=false,realTTS=false;
 let transcript='最初の質問',count=0;
 await p.route('**/audio',r=>{count++;if(realASR)return r.continue();return r.fulfill({json:{text:transcript}})});
 await p.route('**/tts-stop',r=>{stops.push(r.request().postDataJSON().job);if(realTTS)return r.continue();return r.fulfill({json:{}})});
 await p.route('**/chat',async r=>{
  questions.push(r.request().postDataJSON());
  if(slow){slow=false;await p.waitForTimeout(1400)}
  if(realTTS&&process.env.TEST_LINK_DELAY)await p.waitForTimeout(Number(process.env.TEST_LINK_DELAY));
  if(realTTS)return r.fulfill({body:JSON.stringify({text:'今日は、地球と月についてお話をしましょう。月は地球の周りを回っています。夜空を見上げてみてください。'})+'\n{"done":true}\n'});
  return r.fulfill({body:'{"text":"回答を続けます。"}\n{"done":true}\n'});
 });
 await p.route('**/tts',r=>{tts.push(r.request().postDataJSON());if(realTTS)return r.continue();return r.fulfill({body:(JSON.stringify({wav})+'\n').repeat(4)+'{"done":true}\n'})});
 await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value);
 if(process.env.TEST_LINK_BARGE)await p.evaluate(mode=>{opts.voiceContinuity=mode;opts.ttsCharacter='yui';opts.backchannel='off'},process.env.TEST_LINK_BARGE);
 if(process.env.TEST_ECO_BARGE)await p.evaluate(()=>ecoUI.toggle(true));
 if(process.env.TEST_MEMORY_BARGE)await p.evaluate(()=>{opts.memoryMode='auto';opts.memRemote=true;memoryUI.refresh()});
 if(process.env.TEST_BARGE_STAMPS)await p.evaluate(()=>{opts.stampEnabled=true});
 await p.fill('#prompt','保存中の下書き');
 await click('#voiceTalk');
 const listen=()=>p.waitForFunction(()=>window.feed&&!speech&&!job&&$('voiceTalk').dataset.phase==='listening');
 const speak=()=>p.waitForFunction(()=>speech?.playing&&speech.audio.currentTime>0&&!speech.held);
 const held=()=>p.evaluate(()=>!!(speech?.held&&speech.audio.paused));
 await listen();
 await feed(480,.1);await feed(1600);await speak();
 const original=await p.evaluate(()=>speech.id);
 await feed(360,.006);await feed(60,.09);await feed(240);assert(!await held());
 transcript='もうそれいいわ。';
 await feed(80,.022);await feed(40);await feed(100,.022);
 console.log('soft speech 80 + 40 gap + 100 ms, paused:',await held());
 assert(await held());await feed(1600);await listen();
 assert.equal(questions.length,1);assert(stops.includes(original));
 const type=async text=>{await p.fill('#talkText',text);await p.press('#talkText','Enter')};
 const check=async text=>{
  await speak();assert.equal(await p.evaluate(()=>current.messages.at(-2).content),text);
  assert(await p.isVisible('#talkEntry'));
 };
 if(process.env.TEST_ECO_BARGE){
  transcript='30分後に休憩を知らせて。';
  await feed(480,.1);await feed(1600);await speak();
  const alarmSpeech=await p.evaluate(()=>speech.id);
  assert.equal(questions.length,1);
  assert.equal(await p.evaluate(async()=>(await api('eco',{op:'list'})).items.filter(i=>i.body==='休憩').length),1);
  transcript='ストップ';await feed(240,.07);assert(await held());await feed(1600);await listen();
  assert(stops.includes(alarmSpeech));assert.equal(questions.length,1);
  console.log('PASS voice alarm, zero inference, spoken notice interrupt');
 }
 const url='https://example.org/test?q=1';
 await p.fill('#talkText',url);assert(await p.isVisible('#talkUrlHint'));
 await p.dispatchEvent('#talkText','keydown',{key:'Enter',isComposing:true});
 assert.equal(questions.length,1);
 await click('#talkSend');await check(url);assert(!questions.at(-1).web);
 await p.fill('#talkText',url);await click('#web');assert(!await p.isVisible('#talkUrlHint'));
 const old=await p.evaluate(()=>speech.id);
 await type(url+' を要約して');await check(url+' を要約して');
 assert.deepEqual(questions.at(-1).web.urls,[url]);assert(stops.includes(old));
 await click('#web');
 const paused=await p.evaluate(()=>speech.id);
 await type('ちょっと待って');assert(await held());
 await type('続けて');await speak();
 assert.equal(await p.evaluate(()=>speech.id),paused);
 assert.equal(questions.length,3);
 transcript='';await feed(220,.02);assert(await held());await feed(1600);await speak();
 assert.equal(await p.evaluate(()=>speech.id),paused);
 transcript='違います。次は気温を教えて。';await feed(160,.018);assert(await held());await feed(1600);
 await p.waitForFunction(id=>speech&&speech.id!==id,paused);await check(transcript);
 await click('#talkCut');await listen();assert.equal(await p.inputValue('#prompt'),'保存中の下書き');
 await click('#talkMute');slow=true;await type('遅い応答');
 await p.waitForFunction(()=>!!job);await type('ミュートのままで質問');await check('ミュートのままで質問');
 assert.equal(await p.getAttribute('#talkMute','aria-pressed'),'true');
 await click('#talkMute');
 await p.waitForTimeout(1500); // A late, cancelled reply must not replace the new turn.
 await check('ミュートのままで質問');assert.equal(tts.length,5+(process.env.TEST_ECO_BARGE?1:0)); // Extra alarm acknowledgement.
 assert.equal(count,4+(process.env.TEST_ECO_BARGE?2:0)); // Alarm request and stop.
 const n=questions.length;
 await type('短く言って');await check('直前の質問に一文で短く答えてください。');
 assert.equal(questions.length,n+1);
 await type('一時停止');assert(await held());
 await type('もういい');await listen();assert.equal(questions.length,n+1);
 await type('次の質問');await check('次の質問');
 // Use real 1024-sample worklet blocks, capped so the old 0.032 gate cannot fire.
 if(process.env.TEST_BARGE_CPU){
  p.setDefaultTimeout(45000);
  await click('#talkCut');await listen();realTTS=true;
  if(process.env.TEST_LINK_BARGE==='linked'){
   await type('月の話をしてください');await check('月の話をしてください');await listen();
  }
  await type('長い話をしてください');await check('長い話をしてください');
  if(process.env.TEST_LINK_BARGE==='linked'){
   assert.equal(tts.at(-1).preceding,true);
   assert.ok(await p.evaluate(()=>speech.metrics.continued>0));
   console.log('PASS real cross-turn prefix',await p.evaluate(()=>({continued:speech.metrics.continued,primed:speech.metrics.primed,first:speech.metrics.playAt-speech.metrics.start})));
   if(process.env.TEST_LINK_DELAY&&process.env.STRATA_LINK_ENGINE!=='0')
    assert.ok(await p.evaluate(()=>speech.metrics.primed>0));
  }
  assert.equal(tts.at(-1).engine,'cpu_balance');
 }
 const interrupted=await p.evaluate(()=>speech.id);
 realASR=true;
 const before=questions.length;
 const pausedAt=await p.evaluate(async wav=>{
  const ctx=new AudioContext();
  const data=(await ctx.decodeAudioData(Uint8Array.from(atob(wav),c=>c.charCodeAt(0)).buffer)).getChannelData(0);
  let time=null,firstBlock=null;
  for(let i=0;i<data.length;i+=1024){
   const pcm=data.slice(i,i+1024);
   const rms=Math.sqrt(pcm.reduce((n,x)=>n+x*x,0)/pcm.length);
   const gain=Math.min(1,.029/(rms||1));
   if(firstBlock===null&&rms*gain>=.014)firstBlock=Math.round(i*1000/ctx.sampleRate);
   window.block(pcm.map(x=>x*gain));
   if(time===null&&speech?.held)time=Math.round((i+pcm.length)*1000/ctx.sampleRate);
  }
  await ctx.close();return {time,firstBlock,lag:time-firstBlock};
 },wav);
 console.log('recorded sample pause (audio timeline ms)',pausedAt);
 assert(pausedAt.time!==null&&pausedAt.firstBlock!==null&&await held());
 assert(pausedAt.lag>0&&pausedAt.lag<=200,'interrupt target exceeded: '+pausedAt.lag);
 await feed(1700);
 await p.waitForFunction(()=>current.messages.at(-2)?.content.includes('東京'));await speak();
 assert(stops.includes(interrupted));
 if(process.env.TEST_LINK_BARGE)assert.ok(!tts.at(-1).preceding,'stale prefix on interruption');
 assert.equal(questions.length,before+1);console.log('Haas Q4',await p.evaluate(()=>current.messages.at(-2).content));
 await click('#talkCut');await listen();
 await click('#voiceTalk');if(realTTS){
  const states=await p.evaluate(async()=>{
   await stoppingSpeech;
   const states=[];
   for(let attempt=0;attempt<100;attempt++){
    const {phase}=await api('tts-status',{});
    states.push(phase);
    if(['ready','idle'].includes(phase))return states;
    await new Promise(r=>setTimeout(r,100));
   }
   throw Error('worker did not stop: '+states.at(-1));
  });
  console.log('CPU worker after interrupt',states);
  await p.evaluate(()=>api('tts-release',{}));
 }
 assert.equal(await p.inputValue('#prompt'),'保存中の下書き');
 assert.equal(await p.locator('#talkMini').count(),0);
 console.log('PASS stop phrase, empty resume, interrupt, muted text, draft, URL on/off, IME, real ASR, requests',questions.length);

};
