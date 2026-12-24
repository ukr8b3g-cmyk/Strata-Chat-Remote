const assert=require('node:assert/strict'),fs=require('node:fs');
module.exports=async(p,click,feed)=>{
 const dir='tests/results/eco/proactive/';
 fs.mkdirSync(dir,{recursive:true});
 const wav=fs.readFileSync(process.env.TEST_SPEECH_WAV).toString('base64');
 const spoken=[],questions=[],asides=[],stops=[];
 let real=false,slow=false;
 await p.route('**/proactive.js',async r=>{
  const f=await r.fetch();
  await r.fulfill({response:f,body:(await f.text()).replace('\n sync();render();','window.proTest={cfg,quiet,tick,deliver,similar,spoken,flush:()=>{clearTimeout(timer);blockedUntil=0;if(idea)idea.due=0;queue.forEach(q=>q.due=0);return tick()},snapshot:()=>({queue,idea:!!idea,ticket,recent})};sync();render();')});
 });
 await p.route('**/chat',r=>{questions.push(r.request().postDataJSON());return r.fulfill({body:'{"text":"映画なら海辺の場面が印象に残りました。"}\n{"done":true}\n'})});
 await p.route('**/eco-aside',async r=>{
  asides.push(r.request().postDataJSON());if(slow)await p.waitForTimeout(450);
  return r.fulfill({json:{line:'あの映画の波の音、まだ耳に残っています。'}});
 });
 await p.route('**/tts',r=>{spoken.push(r.request().postDataJSON());return real?r.continue():r.fulfill({body:(JSON.stringify({wav})+'\n').repeat(3)+'{"done":true}\n'})});
 await p.route('**/tts-stop',r=>{stops.push(1);return real?r.continue():r.fulfill({json:{}})});
 await p.route('**/audio',r=>r.fulfill({json:{text:'ストップ'}}));
 await p.reload();await p.waitForFunction(()=>config?.saved&&window.proTest&&$('model').value);
 const profiles=await p.evaluate(()=>['miu','little','nanoda','ai'].map((who,i)=>{
  const o={...opts,ttsCharacter:who,ttsEnding:['','nya','nanoda','plain'][i],ttsTone:true};
  return {who,style:voiceProfile(o,true).prompt};
 }));
 fs.writeFileSync(dir+'voices.json',JSON.stringify(profiles,null,1));
 assert.equal(await p.evaluate(()=>proTest.cfg.On),false);
 if(fs.existsSync(dir+'live-tuned.json')){
  const out=await p.evaluate(rows=>rows.filter(x=>x.line).map(x=>{
   const profile=voiceProfile({...opts,ttsCharacter:x.who,ttsTone:true,ttsEnding:({little:'nya',nanoda:'nanoda',ai:'plain'})[x.who]||''});
   const text=readingText(proTest.spoken({kind:'aside',text:x.line},profile),profile);
   return {who:x.who,text};
  }),JSON.parse(fs.readFileSync(dir+'live-tuned.json')));
  for(const {who,text} of out){
   assert.doesNotMatch(text,/ににゃ|たなのだ|ねなのだ|るなのだ|ですにゃ|なのだなのだ/);
   assert.equal((text.match(/にゃ/g)||[]).length,Number(who==='little'),text);
   assert.equal((text.match(/のだ/g)||[]).length,Number(who==='nanoda'),text);
  }
  fs.writeFileSync(dir+'spoken.json',JSON.stringify(out,null,1));
 }
 const perf=await p.evaluate(()=>{
  const times=[],clock=()=>performance.now(),chat={messages:[{role:'user',content:'好きな映画を見ました'},{role:'assistant',content:'海辺の映画ですね。'}]};
  const batch=enabled=>{
   const t=clock();for(let i=0;i<500;i++)if(enabled)proactive.conversation(chat,chat.messages[1]);
   return (clock()-t)*1000/500;
  };
  for(let j=0;j<20;j++)times.push(batch(false));
  const median=f=>Array.from({length:25},f).sort((a,b)=>a-b)[12];
  const before=median(()=>batch(false)),off=median(()=>batch(true));
  const orig=opts.eco;opts.eco=proTest.cfg.On=proTest.cfg.Chat=true;
  const on=median(()=>batch(true));
  opts.eco=orig;proTest.cfg.On=proTest.cfg.Chat=false;proactive.sync();
  return {before,off,on};
 });
 fs.writeFileSync(dir+'hook-us.json',JSON.stringify(perf));
 console.log('hook us',perf);

 await p.evaluate(()=>ecoUI.toggle(true));
 const open=()=>p.evaluate(()=>ecoUI.open('initiative'));
 await open();await click('#proOn');await click('#proChat');await p.selectOption('#proMode','text');
 for(const w of [1280,375]){
  await p.setViewportSize({width:w,height:820});
  assert(await p.evaluate(()=>$('ecoDialog').scrollWidth<=$('ecoDialog').clientWidth+1));
  await p.locator('#ecoDialog').screenshot({path:dir+'panel-'+w+'.png'});
 }
 await p.setViewportSize({width:1280,height:820});await click('#ecoClose');await p.reload();
 await p.waitForFunction(()=>config?.saved&&$('model').value);
 assert(await p.evaluate(()=>opts.eco&&proTest.cfg.On&&proTest.cfg.Chat&&proTest.cfg.Mode==='text'));
 await p.evaluate(async()=>{
  Object.assign(opts,{memoryMode:'manual',memRemote:true,ttsCharacter:'little',ttsTone:true,ttsEnding:'nya',webDefault:'off',autoName:false});
  input('海の映画が好きです。映画の話を続けよう。');await send();
 });
 assert(await p.evaluate(()=>proTest.snapshot().idea));
 await p.evaluate(()=>proTest.flush());
 assert.equal(asides.length,1);assert.equal(asides[0].spec.speaker,'little');
 assert.match(await p.innerText('#proToast'),/にゃ/);
 assert.equal(await p.evaluate(()=>current.messages.length),2);
 assert.equal(spoken.length,0);
 await p.evaluate(()=>{proactive.conversation(current,current.messages.at(-1));return proTest.flush()});
 assert.equal(asides.length,1);
 console.log('PASS defaults, widths, persisted, real send, tone, idle limit, separate history');
 await p.evaluate(()=>{
  const fake=Date.now;let t=fake()+1800000;Date.now=()=>t;
  const {cfg,quiet}=proTest;
  cfg.Quiet=true;if(!quiet(new Date(2026,1,1,23))||quiet(new Date(2026,1,1,7))||!quiet(new Date(2026,1,1,0,5)))throw Error('hours');
  cfg.Quiet=false;current.memoryPrivate=true;proactive.conversation(current,current.messages.at(-1));
  if(proTest.snapshot().idea)throw Error('private');
  current.memoryPrivate=false;proactive.conversation(current,current.messages.at(-1));
  Date.now=fake;
 });
 slow=true;
 await p.evaluate(()=>{void proTest.flush()});await p.waitForTimeout(100);await p.fill('#prompt','書きかけ');
 await p.waitForTimeout(550);
 assert.equal(asides.length,2);assert(await p.isHidden('#proToast'));
 await p.fill('#prompt','');
 await p.evaluate(()=>{
  const {cfg,snapshot}=proTest;cfg.Gpu=true;
  const clock=Date.now;let t=clock();Date.now=()=>t;
  const read=(free,gpuUsage=40)=>{t+=15000;proactive.sample({free,gpuUsage})};
  read(6000);read(1700);read(5500);read(5600);if(snapshot().queue.length)throw Error('spike');
  read(1500);read(1500);read(1500);if(snapshot().queue.length!==1||!snapshot().queue[0].text.includes('2ギガ'))throw Error('low');
  for(let i=0;i<12;i++)read(3200);read(5600);read(5500);if(!snapshot().queue[0].text.includes('4ギガ'))throw Error('recovery');
  t+=180000;read(6000,95);read(6000,95);read(6000,1);read(6000,1);if(!snapshot().queue[0].text.includes('負荷'))throw Error('busy');
  Date.now=clock;cfg.Gpu=false;proactive.sync();
  proactive.finished('image');proactive.finished('search');proactive.finished('model');
  if(snapshot().queue.length!==3)throw Error('completion');
 });
 await p.evaluate(()=>{$('ecoToast').hidden=false;$('ecoToast').firstElementChild.textContent='前の通知';return proTest.flush()});
 assert.match(await p.innerText('#proToast'),/画像/);
 assert(await p.evaluate(()=>$('proToast').offsetWidth>0&&$('proToast').getBoundingClientRect().bottom<=$('ecoToast').getBoundingClientRect().top));
 await click('#ecoHide');
 console.log('PASS privacy, quiet time, interruption of pending model response, GPU transitions, completion');
 await p.evaluate(()=>{
  proTest.cfg.Mode='both';proactive.sync();
  Object.assign(opts,{holdVoice:true,voiceEngine:'haas15_q4',ttsEngine:'cpu_balance',ttsMode:'fixed',talkMode:'interrupt',earlySpeech:false,backchannel:'off'});
 });
 real=true;p.setDefaultTimeout(30000);
 await click('#voiceTalk');await p.waitForFunction(()=>window.feed&&$('voiceTalk').dataset.phase==='listening');
 await p.evaluate(()=>api('eco',{op:'alarm',body:'休憩の時間です',due:Date.now()+650}));
 await p.waitForTimeout(950);
 await p.evaluate(async()=>{await ecoUI.toggle(true);void proTest.flush()});
 await p.waitForFunction(()=>speech?.playing&&speech.index===-4&&speech.audio.currentTime>0);
 await feed(80,.022);await feed(40);await feed(100,.022);
 assert(!await p.evaluate(()=>!!speech));await feed(1700);
 await p.waitForFunction(()=>!speech&&!job&&$('voiceTalk').dataset.phase==='listening');
 assert(spoken.some(s=>s.text.includes('休憩')&&s.mode==='fixed'));assert(stops.length>0);
 assert.equal(questions.length,1);
 await click('#voiceTalk');
 await p.evaluate(async()=>{await ecoUI.toggle(false);proactive.finished('image');if(proTest.snapshot().queue.length)throw Error('off')});
 console.log('PASS real CPU voice, timer, interruption, no extra turns, Eco disabled',spoken.map(x=>[x.text,x.mode,x.speaker]));
};
