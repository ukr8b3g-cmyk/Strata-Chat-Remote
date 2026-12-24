const fs=require('node:fs'),assert=require('node:assert/strict');
module.exports=async(p,click,feed,go,save)=>{
 const out=process.env.TEST_STAMPS;
 const wav=fs.readFileSync(process.env.TEST_SPEECH_WAV).toString('base64');
 const src='data:image/webp;base64,'+fs.readFileSync('docs/images/stamps/joy.webp').toString('base64');
 p.setDefaultTimeout(12000);
 let reply='こんにちは！',draws=0,requests=0;
 const real=!!process.env.TEST_STAMPS_CPU, gpu=!!process.env.TEST_STAMPS_GPU;
 const spoken=[];
 await p.route('**/audio',r=>r.fulfill({json:{text:'こんにちは。'}}));
 await p.route('**/chat',r=>{requests++;return r.fulfill({body:JSON.stringify({text:reply})+'\n{"done":true}\n'})});
 await p.route('**/tts-stop',r=>r.fulfill({json:{}}));
 await p.route('**/tts',r=>{spoken.push(r.request().postDataJSON());if(real)return r.continue();return r.fulfill({body:JSON.stringify({wav})+'\n{"done":true}\n'})});
 await p.route('**/art',r=>{draws++;const x=r.request().postDataJSON();assert.equal(x.tags,'');if(gpu)return r.continue();return r.fulfill({body:JSON.stringify({done:true,url:src,art:{...x,engine:'Anima',seed:111,method:'test',prompt:'fox'}})+'\n'})});
 await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value);
 assert.deepEqual(await p.evaluate(()=>[opts.stampEnabled,opts.artKeepDays,opts.artTagMode]),[false,0,'off']);
 const results=await p.evaluate(()=>{
  const q=['こんにちは！','どういたしまして','やったね！','びっくり！','おやすみ','応援してるよ','おつかれさま','またね','こんにちは。GPUのエラーです','ごめんね、ありがとう','長'.repeat(250)];
  const keys=q.map(t=>artUI.stampFor(t)||null);
  const times=[];
  for(let j=0;j<7;j++){
   const t=performance.now();for(let n=0;n<10000;n++)artUI.stampFor(q[n%q.length],'お願い');times.push((performance.now()-t)/10);
  }
  return {keys,us:times.sort((a,b)=>a-b)[3]};
 });
 console.log('selection',results);
 assert.deepEqual(results.keys,['hello','thanks','joy','wow','rest','cheer','warm','bye',null,null,null]);
 await click('#voiceTalk');
 const listen=()=>p.waitForFunction(()=>window.feed&&!speech&&!job&&$('voiceTalk').dataset.phase==='listening');
 const speak=()=>p.waitForFunction(()=>speech?.playing&&speech.audio.currentTime>0&&!speech.held);
 await listen();
 await p.evaluate(()=>{
  window.timings=[];
  const orig=window.fetch; window.fetch=(url,...rest)=>{
   if(url==='/chat')timings.push({on:opts.stampEnabled,start:performance.now()});
   if(url==='/tts')timings.at(-1).tts=performance.now()-timings.at(-1).start;
   return orig(url,...rest);
  };
 });
 await click('#talkDetails');
 await click('#talkStampSettings');assert(await p.isVisible('#stampEnabled'));
 assert(!await p.isVisible('#stampStock'));await p.check('#stampEnabled');
 assert.equal(await p.locator('#stampStock img').count(),8);
 await p.locator('#stampStock img').evaluateAll(list=>Promise.all(list.map(i=>i.decode())));
 await p.locator('#settings').screenshot({path:out+'/settings-stamp.png'});
 await p.uncheck('#stampEnabled');await save();
 await listen();
 const turn=async(on,i)=>{
  reply=i%2?'おめでとう！':'こんにちは！';
  await feed(480,.1);await feed(1600);await speak();
  await p.waitForFunction(()=>!job);
  await p.evaluate(()=>{timings.at(-1).playing=performance.now()-timings.at(-1).start});
  const last=p.locator('#messages > :last-child .chatStamp');
  assert.equal(await last.count(),on?1:0);
  if(on)await last.evaluate(i=>i.decode());
  if(on&&i===1)await p.screenshot({path:out+'/stamp-voice.png'});
  await listen();
 };
 await turn(false,0);
 await click('#talkStampSettings');await p.check('#stampEnabled');await save();
 await listen();
 for(let i=1;i<=8;i++){
  await p.evaluate(v=>{opts.stampEnabled=v},[1,4,5,8].includes(i));
  await turn([1,4,5,8].includes(i),i);
 }
 console.log('speech',await p.evaluate(()=>timings.map(t=>[t.on,t.tts,t.playing])),spoken.length);
 assert.equal(requests,9);assert.equal(draws,0);assert.equal(spoken.length,9);
 assert(!JSON.stringify(spoken).includes('/stamps/'));
 await click('#voiceTalk');
 if(real){
  assert(spoken.every(x=>x.engine==='cpu_balance'));
  await p.evaluate(()=>api('tts-release',{}));
 }
 await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value);
 assert(await p.evaluate(()=>opts.stampEnabled));
 await click('#prefs');await go('art');await p.selectOption('#artKeepDays','7');await p.check('#artAuto');await p.selectOption('#artKeepDays','0');
 assert(await p.isDisabled('#artAuto'));assert(!await p.isChecked('#artAuto'));await save();
 await click('#artToggle');await p.fill('#prompt','cute white rabbit holding a heart, simple sticker, no text');await click('#send');
 await p.waitForSelector('.favorite');
 assert(await p.evaluate(()=>!!current.messages.at(-1).images[0].url));
 assert(await p.evaluate(async()=>!(await api('init')).chats[0].messages.at(-1).images));
 await click('.artModify');assert(await p.isVisible('#artEdit'));await click('#artExit');
 await click('.favorite');await p.waitForSelector('.favorite[aria-pressed=true]');
 assert(await p.evaluate(async()=>!!(await api('init')).chats[0].messages.at(-1).images[0].digest));
 await click('.artDetails summary');await click('.artDetails button');assert(await p.isVisible('#artKeepDays'));
 await p.selectOption('#artKeepDays','7');
 if(gpu){await p.fill('#artFolder',out);await p.check('#artAuto')}
 await save();
 await click('#artToggle');await p.fill('#prompt','cute orange kitten waving, simple sticker, no text');await click('#send');
 await p.waitForFunction(()=>!job&&current.messages.at(-1).art?.keepDays===7);
 if(gpu){
  assert(fs.readdirSync(out).some(n=>/^Anima-.*\.webp$/.test(n)));
  console.log('Anima UI',await p.evaluate(()=>current.messages.filter(m=>m.art).map(m=>[m.art.keepDays,m.art.device,m.art.drawing,m.art.tags])));
 }
 await p.screenshot({path:out+'/favorite.png'});
 assert.equal(draws,2);
 await p.fill('#search','★');assert.equal(await p.locator('#history h3').count(),1);
 console.log('PASS voice, no GPU requests, save, settings, timed, favorite');
};
