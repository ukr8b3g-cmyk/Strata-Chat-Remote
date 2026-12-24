const assert=require('node:assert/strict'),fs=require('node:fs');
module.exports=async(p,click,feed,go,save)=>{
 const real=!!process.env.TEST_CPU,requests=[],data=[];
 let delay=100,slowWarm=false,tooLong=false,reply='春は桜が咲きます。',transcript='もうそれいいわ。';
 const source=fs.readFileSync(process.env.TEST_SPEECH_WAV),header=source.indexOf('data')+8;
 const sample=source.subarray(0,header+24000);
 sample.writeUInt32LE(sample.length-8,4);sample.writeUInt32LE(sample.length-header,header-4);
 const wav=sample.toString('base64');
 const longCue=Buffer.from(source.subarray(0,header+Math.floor(source.readUInt32LE(28)*1.48)));
 longCue.writeUInt32LE(longCue.length-8,4);longCue.writeUInt32LE(longCue.length-header,header-4);
 let cue=wav;
 p.setDefaultTimeout(16000);
 await p.route('**/asr-warm',r=>r.fulfill({json:{ready:true}}));
 await p.route('**/audio',r=>r.fulfill({json:{text:transcript}}));
 await p.route('**/chat',async r=>{
  if(process.env.TEST_ACK_LIVE){
   const child=require('node:child_process').spawn('python',['-B','-X','utf8','tests/social_live.py']);
   let output='';child.stdout.on('data',d=>output+=d);child.stderr.pipe(process.stderr);
   child.stdin.end(JSON.stringify(r.request().postDataJSON())+'\n');
   await new Promise(ok=>child.on('close',ok));
   const result=JSON.parse(output);
   assert(result.done&&result.text);
   console.log('LAN LFM3',result.first,result.ms,result.text.slice(0,32));
   return r.fulfill({body:JSON.stringify({text:result.text})+'\n{"done":true}\n'});
  }
  await new Promise(resolve=>setTimeout(resolve,delay));
  await r.fulfill({body:JSON.stringify({text:reply})+'\n{"done":true}\n'}).catch(()=>{});
 });
 await p.route('**/tts',async r=>{
  const a=r.request().postDataJSON();requests.push(a);
  if(real&&process.env.TEST_ACK_LIVE&&['あ、はい。','はい。','なるほど。'].includes(a.text)){
   const res=await r.fetch();
   const event=(await res.text()).trim().split('\n').map(line=>JSON.parse(line)).find(x=>x.wav);
   assert(event);
   fs.writeFileSync('tests/results/ack-live-'+process.env.TEST_ACK_LIVE+'-'+requests.length+'.wav',Buffer.from(event.wav,'base64'));
   return r.fulfill({response:res});
  }
  if(real)return r.continue();
  if(slowWarm)await new Promise(resolve=>setTimeout(resolve,1300));
  return r.fulfill({body:JSON.stringify({wav:tooLong?fs.readFileSync(process.env.TEST_SPEECH_WAV).toString('base64'):cue})+'\n{"done":true}\n'});
 });
 if(!real)await p.route('**/voice_talk.js',async r=>{
  const response=await r.fetch();
  await r.fulfill({response,body:(await response.text()).replace('window.voiceTalk={','window.inspectAck=ackSpec;window.voiceTalk={')});
 });
 await p.addInitScript(()=>{
  const play=HTMLMediaElement.prototype.play;
  window.plays=[];
  HTMLMediaElement.prototype.play=function(){
   this.addEventListener('playing',()=>plays.push([speech?.backchannel?'ack':'answer',Math.round(performance.now()-window.t0)]),{once:true});
   return play.call(this)
  }
 });
 await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value);
 await click('#prefs');await go('talk');
 assert.equal(await p.inputValue('#backchannel'),'off');
 await p.selectOption('#backchannel','natural');await save();
 await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value);
 assert.equal(await p.evaluate(()=>opts.backchannel),'natural');
 assert.equal(await p.inputValue('#talkBackchannel'),'natural');
 await p.selectOption('#talkBackchannel','before');
 await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value);
 await click('#prefs');await go('talk');
 assert.equal(await p.inputValue('#backchannel'),'before');
 await click('#settings [data-close]');
 await p.selectOption('#talkBackchannel','natural');
 if(!real){
  const count=await p.evaluate(()=>{
   let n=0;
   for(const id of featuredVoices)for(const ending of ['',...Object.keys(endings)])for(const mode of ['direct','fixed'])
   for(const level of ['off','subtle','natural','rich','anime'])for(const act of ['off','subtle','natural','rich']){
    const o={...opts,ttsCharacter:id,ttsEnding:ending,ttsMode:mode,emotionLevel:level,actingLevel:act,backchannel:'before'};
    const v=voiceProfile(o),before=acting.decide(o,v,'うれしい！','');
    const a=inspectAck(o,0).args,b=inspectAck(o,1).args;
    for(const key of Object.keys(v.tts))if(a[key]!==v.tts[key]||b[key]!==v.tts[key])throw Error(id+key);
    if(mode==='fixed'&&a.speaker!==id||a.acting_event||a.delivery||(a.text===b.text&&v.readEnding!=='dearu'&&id!=='nobunaga')||
       JSON.stringify(before)!==JSON.stringify(acting.decide(o,v,'うれしい！','')))throw Error(id+ending);
    if(inspectAck({...o,backchannel:'off'},0)||inspectAck({...o,holdVoice:false},0))throw Error('disabled');
    n++;
   }
   const custom='saved-test-ack',reference='a'.repeat(64);
   const o={...opts,ttsMode:'fixed',ttsCharacter:custom,ttsPreset:'custom',ttsCustom:'軽い声',ttsGender:'female'};
   desk.presets[custom]={base:'maid',name:'確認用',reference,seed:1234,settings:o};
   try{
    const customSpec=inspectAck(o,0);
    if(customSpec.args.reference!==reference||customSpec.args.seed!==1234||customSpec.args.speaker)throw Error('custom voice');
    if(inspectAck({...o,ttsCustom:'別の声'},0).key===customSpec.key)throw Error('old cache');
   }finally{delete desk.presets[custom]}
   return n;
  });
  console.log('matrix',count);
  for(const width of [390,1280]){
   await p.setViewportSize({width,height:820});
   assert(await p.evaluate(()=>{const r=$('talkBackchannel').getBoundingClientRect();return r.width>0&&r.right<=innerWidth&&r.left>=0}));
   await click('#prefs');await go('talk');
   assert(await p.evaluate(()=>{const r=$('backchannel').getBoundingClientRect();return r.width>0&&r.right<=innerWidth}));
   await click('#settings [data-close]');
  }
 }
 const listen=()=>p.waitForFunction(()=>window.feed&&!job&&!speech&&$('voiceTalk').dataset.phase==='listening');
 const ask=async(d,q='春の季節について教えて')=>{
  delay=d;
  await p.fill('#talkText',q);
  await p.evaluate(()=>{window.t0=performance.now();plays.length=0});
  await p.press('#talkText','Enter');
 };
 const start=async(mode,id)=>{
  await p.evaluate(([mode,id])=>{Object.assign(opts,{backchannel:mode,ttsCharacter:id,ttsMode:'fixed',ttsEnding:'',autoName:false});apply()},[mode,id]);
  const n=requests.length;
  await click('#voiceTalk');await listen();
  if(mode!=='off'){
   for(let i=0;i<150&&requests.length===n;i++)await p.waitForTimeout(100);
   assert(requests.length>n,'No clip '+id);
   const a=requests.at(-1);assert.equal(a.speaker,id);assert.equal(a.mode,'fixed');assert(!a.acting_event&&!a.delivery);
   await p.waitForTimeout(real?1700:120);
  }else await p.waitForTimeout(real?2200:650);
  assert.equal(requests.length-n,mode==='off'?0:1);
 };
 const run=async(mode,id,d,ack)=>{
  await start(mode,id);const n=requests.length;
  await ask(d);
  await p.waitForFunction(()=>plays.some(x=>x[0]==='answer'));await listen();
  const times=await p.evaluate(()=>plays.slice());
  console.log(mode,id,d,times,requests.slice(Math.max(0,n-1)).map(x=>x.text));
  data.push({mode,id,d,times,spoken:requests[n].text});
  assert.equal(times.some(t=>t[0]==='ack'),ack);
  if(id==='miu')assert.equal(requests[n].text,reply);
  assert.equal(requests[n].speaker,id);assert.equal(requests[n].mode,'fixed');
  assert.equal(await p.evaluate(()=>current.messages.at(-1).content),'春は桜が咲きます。');
  await click('#voiceTalk');
 };
 if(real&&process.env.TEST_ACK_LIVE){
  await p.evaluate(()=>{Object.assign(opts,{holdVoice:false,ttsCharacter:'miu',ttsMode:'fixed',autoName:false});apply()});
  await click('#voiceTalk');await listen();
  for(const [mode,q] of [['before','こんにちは。'],['before','春に咲く花を一つだけ教えて。'],['natural','別の花を一つだけ教えて。']]){
   await p.selectOption('#talkBackchannel',mode);
   const n=requests.length;
   await ask(0,q);await p.waitForFunction(()=>plays.some(x=>x[0]==='answer'));await listen();
   const row={mode,q,times:await p.evaluate(()=>plays.slice()),texts:requests.slice(n).map(x=>x.text)};
   console.log(row);data.push(row);
   assert.equal(row.times[0][0],'ack');
   assert.equal(row.times.filter(t=>t[0]==='ack').length,1);
   assert(!row.texts.at(-1).startsWith('ミュー（配布版）：'));
   assert(requests.slice(n).every(x=>x.speaker==='miu'&&x.mode==='fixed'));
  }
  await click('#voiceTalk');await p.evaluate(()=>api('tts-release',{}));
  fs.writeFileSync('tests/results/ack-lfm-'+process.env.TEST_ACK_LIVE+'.json',JSON.stringify(data,null,2));
 }else if(real&&process.env.TEST_ACK_ALL){
  for(const id of await p.evaluate(()=>[...featuredVoices])){
   await start('natural',id);
   const n=requests.length;
   await ask(1400);
   await p.waitForFunction(()=>plays.some(x=>x[0]==='answer'));await listen();
   const times=await p.evaluate(()=>plays.slice());
   assert.equal(requests[n].speaker,id);assert.equal(requests[n].mode,'fixed');
   assert.deepEqual(times.map(t=>t[0]),['ack','answer']);
   const ending={little:'咲くにゃー。',nanoda:'咲くのだ。',rin:'咲くアル。',nobunaga:'咲くのであるか。'}[id];
   if(ending)assert(requests[n].text.endsWith(ending),requests[n].text);
   console.log(id,times,requests[n-1].text,requests[n].text);
   data.push({id,times,ack:requests[n-1].text,answer:requests[n].text});
   await click('#voiceTalk');
  }
  await p.evaluate(()=>api('tts-release',{}));
  fs.writeFileSync('tests/results/ack-before-voices.json',JSON.stringify(data,null,2));
 }else if(real){
  for(const mode of ['off','natural','natural','off'])await run(mode,'miu',1500,mode!=='off');
  await run('before','little',1300,true);
  await run('natural','miu',70,false);
  await p.selectOption('#talkBackchannel','before');
  await click('#voiceTalk');await listen();
  transcript='春の花を教えて。';
  const n=requests.length;
  await p.evaluate(()=>{window.t0=performance.now();plays.length=0});
  await feed(480,.1);await feed(1650);
  await p.waitForFunction(()=>plays.some(x=>x[0]==='answer'));await listen();
  assert.deepEqual(requests.slice(n).map(x=>x.text),['あ、はい。',reply]);
  assert.deepEqual(await p.evaluate(()=>current.messages.slice(-2).map(x=>x.content)),[transcript,reply]);
  data.push({mode:'before',id:'miu',source:'simulated mic',times:await p.evaluate(()=>plays.slice()),spoken:requests[n].text});
  console.log('mic',data.at(-1));
  await click('#voiceTalk');
  await p.evaluate(()=>api('tts-release',{}));
  fs.writeFileSync('tests/results/ack-separate-cpu.json',JSON.stringify(data,null,2));
 }else{
  await run('off','miu',1200,false);
  await run('natural','miu',100,false);
  await run('natural','little',2050,true);
  await start('before','osaka');await ask(3500);
  await p.waitForFunction(()=>speech?.backchannel&&speech.audio.currentTime>0);
  const ms=await p.evaluate(()=>{const t=performance.now();window.feed(180,.12);if(speech)throw Error('not interrupted');return performance.now()-t});
  await feed(1650);await listen();console.log('ack pause ms',ms);
  await click('#voiceTalk');
  // Mute and serious requests bypass a ready clip. No cue can leak into history.
  await start('before','little');
  for(const q of ['とても悲しいことがありました','楽しい春の話をして']){
   if(q.startsWith('楽'))await click('#talkMute');
   await ask(950,q);await p.waitForFunction(()=>plays.some(x=>x[0]==='answer'));await listen();
   assert.deepEqual(await p.evaluate(()=>plays.map(x=>x[0])),['answer']);
  }
  await click('#voiceTalk');
  // The default Nobunaga cue can take 1.48 seconds. Keep it at 1x but skip slow playback over the limit.
  cue=longCue.toString('base64');
  await run('natural','nobunaga',1500,true);
  await start('natural','nobunaga');await p.evaluate(()=>{opts.ttsRate=.8});
  await ask(1300);await p.waitForFunction(()=>plays.some(x=>x[0]==='answer'));await listen();
  assert.deepEqual(await p.evaluate(()=>plays.map(x=>x[0])),['answer']);
  await p.evaluate(()=>{opts.ttsRate=1});await click('#voiceTalk');cue=wav;
  tooLong=true;await start('natural','miu');tooLong=false;await ask(1300);
  await p.waitForFunction(()=>plays.some(x=>x[0]==='answer'));await listen();
  assert.deepEqual(await p.evaluate(()=>plays.map(x=>x[0])),['answer']);
  await click('#voiceTalk');
  slowWarm=true;await start('natural','little');slowWarm=false;
  const old=requests.at(-1).job;
  const stopped=p.waitForRequest(r=>r.url().endsWith('/tts-stop')&&r.postDataJSON().job===old);
  await ask(150);await stopped;await p.waitForFunction(()=>plays.some(x=>x[0]==='answer'));await listen();
  assert.deepEqual(await p.evaluate(()=>plays.map(x=>x[0])),['answer']);
  await click('#voiceTalk');
  await start('natural','miu');
  await click('#talkDetails');const at=requests.length;
  await p.selectOption('#talkVoice','little');await p.waitForTimeout(750);
  assert.equal(requests[at].speaker,'little');
  await ask(1280);await p.waitForFunction(()=>plays.some(x=>x[0]==='answer'));await listen();
  assert.deepEqual(await p.evaluate(()=>plays.map(x=>x[0])),['ack','answer']);
  assert.equal(requests[at+1].speaker,'little');assert(requests[at+1].text.endsWith('にゃー。'));
  await click('#talkDetails');await click('#voiceTalk');
  await start('natural','miu');await p.click('#webLoop');
  await ask(1350,'春の花について調べて');await p.waitForFunction(()=>plays.some(x=>x[0]==='answer'));await listen();
  assert.deepEqual(await p.evaluate(()=>plays.map(x=>x[0])),['ack','answer']);
  assert.equal(requests.at(-1).text,reply);
  assert.equal(await p.evaluate(()=>current.messages.some(m=>['ああ。','うん。','あっ。'].includes(m.content))),false);
  await click('#voiceTalk');
  await p.evaluate(()=>{opts.holdVoice=false;opts.earlySpeech=false;apply()});
  await click('#voiceTalk');await listen();
  for(const [mode,answer,expected] of [
   ['natural','春です。',['春です。']],
   ['before','桜です。',['あ、はい。','桜です。']],
   ['before','はい、わかりました。',['はい。','わかりました。']],
   ['before','いいえ、違います。',['なるほど。','いいえ、違います。']],
   ['off','夏です。',['夏です。']]
  ]){
   await p.selectOption('#talkBackchannel',mode);
   reply=answer;
   const n=requests.length;
   await ask(80,'何？');await p.waitForFunction(()=>plays.some(x=>x[0]==='answer'));await listen();
   assert.deepEqual(requests.slice(n).map(x=>x.text),expected);
   assert.equal(await p.evaluate(()=>current.messages.at(-1).content),answer);
  }
  await click('#voiceTalk');
  await p.unrouteAll({behavior:'wait'});
  console.log('PASS serious, mute, long clip, cancel warming, web, no prewarm, before, dedup, history');
 }
};
