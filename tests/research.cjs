const fs=require('node:fs'),assert=require('node:assert/strict');
module.exports=async(p,click,save,go,feed)=>{
 const folder='tests/results/research-ui';
 fs.mkdirSync(folder,{recursive:true});
 const shot=async name=>p.screenshot({path:folder+'/'+name+'.png'});
 const wav=fs.readFileSync(process.env.TEST_SPEECH_WAV).subarray(0,25644);
 wav.writeUInt32LE(wav.length-8,4);const offset=wav.indexOf('data')+4;wav.writeUInt32LE(wav.length-offset-4,offset);
 const voices=[],holds=[],stops=[];
 let transcript='次の質問',delay=0;
 await p.route('**/asr-warm',r=>r.fulfill({json:{ready:true}}));
 await p.route('**/audio',r=>r.fulfill({json:{text:transcript}}));
 await p.route('**/tts',async r=>{
  voices.push(r.request().postDataJSON());
  if(delay)await new Promise(ok=>setTimeout(ok,delay));
  return r.fulfill({body:JSON.stringify({wav:wav.toString('base64')})+'\n{"done":true}\n'});
 });
 await p.route('**/research-hold',r=>{holds.push(r.request().postDataJSON());return r.fulfill({json:{}})});
 await p.route('**/stop',r=>{stops.push(r.request().postDataJSON());return r.fulfill({json:{}})});
 await p.addInitScript(()=>{
  const orig=window.fetch;
  window.hist=[];
  window.fetch=(path,args)=>{
   if(path!=='/chat')return orig(path,args);
   const req=JSON.parse(args.body);hist.push(req);
   const phase=window.phase;window.phase=null;
   return Promise.resolve(new Response(new ReadableStream({
    start(ctrl){
     function send(event){if(!args.signal.aborted)ctrl.enqueue(new TextEncoder().encode(JSON.stringify(event)+'\n'))}
     args.signal.addEventListener('abort',()=>ctrl.error(new DOMException('stop','AbortError')));
     const progress=(phase,t=100)=>send({agentProgress:{phase,label:'テスト '+phase,job:req.job,step:1,limit:3,elapsedMs:t}});
     window.pushStep=progress;
     if(phase)progress(phase==='guide'||phase==='fast'?'search':phase);
     window.complete=()=>{
      if(phase)send({web:{provider:'Web調査',searches:2,pages:1,reason:'操作上限',time:'2026-12-20T00:00',reference:'sentinel',sources:[{title:'資料',url:'https://example.org/',scope:'ページ本文'}]}});
      if(phase)progress('answer');
      if(phase==='sources'){window.finishReply=()=>{send({text:'番号なしの回答です。'});send({done:true});ctrl.close()};return}
      send({text:phase?'資料を確認しました。[1]':'次の返事です。'});send({done:true});ctrl.close();
     };
     if(!phase||phase==='fast'||phase==='play')complete();
    }
   })));
  };
 });
 const ready=()=>p.waitForFunction(()=>config?.saved&&$('model').value);
 const reload=async()=>{await p.reload();await ready()};
 await reload();p.setDefaultTimeout(9000);
 const state=()=>p.evaluate(()=>[webEnabled(),opts.webLoop,opts.loopSteps,opts.loopGuide,opts.loopLog]);
 assert.deepEqual(await state(),[false,false,3,'start',false]);
 const loopButton=p.getByRole('button',{name:'ループ',exact:true});
 const checkLoop=async on=>{
  assert.equal(await loopButton.getAttribute('aria-pressed'),String(on));
  assert.equal(await loopButton.textContent(),on?'ループオン':'ループオフ');
 };
 await checkLoop(false);await loopButton.click();await checkLoop(true);
 await reload();await checkLoop(true);
 await loopButton.press('Space');await checkLoop(false);
 await reload();await checkLoop(false);assert.deepEqual(await state(),[true,false,3,'start',false]);
 await loopButton.press('Enter');await checkLoop(true);
 await p.evaluate(()=>{opts.autoName=false});
 for(const effort of ['medium','none']){
  await p.selectOption('#effort',effort);await p.evaluate(()=>{window.phase='sources';window.pushStep=null;window.finishReply=null});
  await p.fill('#prompt','東京タワーについて調べて');await click('#send');
  await p.waitForFunction(()=>window.pushStep&&job);await p.evaluate(()=>window.complete());
  await p.waitForSelector('#messages > :last-child .references summary');
  await p.locator('#messages > :last-child .references:not([open]) summary').count().then(n=>n&&p.locator('#messages > :last-child .references summary').click());
  await p.waitForSelector('#messages > :last-child .references a');
  assert.equal(await p.evaluate(()=>hist.at(-1).agent.fallbackQuery),'東京タワー');
  await p.evaluate(()=>window.finishReply());await p.waitForFunction(()=>!job);
  assert(await p.evaluate(e=>!hist.at(-1).agent.deep&&hist.at(-1).reasoning_effort===e,effort));
  assert.equal(await p.locator('#messages > :last-child .references a').first().getAttribute('href'),'https://example.org/');
 }
 await p.evaluate(()=>window.phase='fast');
 await p.locator('#messages > :last-child .tools').getByText('再生成',{exact:true}).click();
 await p.waitForFunction(()=>!job&&hist.at(-1).agent?.reuse==='sentinel');
 assert.equal(await p.locator('#messages > :last-child .sourceNumber').getAttribute('href'),'https://example.org/');
 await p.evaluate(()=>window.phase='fast');
 await p.locator('#messages > :last-child .tools').getByText('再調査',{exact:true}).click();
 await p.waitForFunction(()=>!job&&hist.at(-1).agent?.refresh);
 assert(!(await p.evaluate(()=>hist.at(-1).agent.reuse)));
 await shot('sources-open');
 await p.locator('#messages > :last-child .references summary').click();
 await shot('sources-compact');
 await click('#web');await checkLoop(false);
 await loopButton.click();await reload();assert.deepEqual(await state(),[true,true,3,'start',false]);
 await loopButton.click();await checkLoop(false);assert.deepEqual(await state(),[true,false,3,'start',false]);
 for(const q of ['こんにちは。','準備って何の準備ですか?','もうちょっと詳しく']){
  await p.fill('#prompt',q);await click('#send');await p.waitForFunction(()=>!job);
  assert.equal(await p.evaluate(()=>!!hist.at(-1).web),false);
 }
 await click('#web');assert.equal((await state())[0],false);
 await click('#prefs');await go('chat');await click('#loopSetting');
 await p.selectOption('#loopSteps','8');await p.selectOption('#loopGuide','both');
 await p.locator('#loopSetting').scrollIntoViewIfNeeded();await shot('settings');await save();await reload();
 assert.deepEqual(await state(),[true,true,8,'both',false]);await checkLoop(true);assert.equal(await p.evaluate(()=>webPermission().max),8);
 await click('#prefs');await go('chat');await click('#reset');await save();
 assert.deepEqual(await state(),[false,false,3,'start',false]);
 await p.click('#webLoop');await p.evaluate(()=>{opts.autoName=false;opts.loopGuide='both'});
 const layout=async mode=>{
  for(const width of [390,820,1280]){
   await p.setViewportSize({width,height:880});await p.waitForTimeout(110);
   const bounds=await p.evaluate(()=>['compose','webLoop','talkCut','voiceTalk','talkText'].map(id=>{
    const el=$(id),r=el.getBoundingClientRect();return [id,r.left,r.right,r.bottom,el.scrollWidth-el.clientWidth];
   }));
   for(const [id,left,right,bottom,overflow] of bounds){
    assert(left>=0&&right<=width+1&&bottom<=881,JSON.stringify(bounds));
    if(id==='compose')assert(overflow<2,JSON.stringify(bounds));
    if(mode!=='normal')assert(right>left,JSON.stringify(bounds));
   }
   await shot(mode+width);
  }
 };
 await layout('normal');
 const text=async s=>{await p.fill('#prompt',s);await click('#send');await p.waitForFunction(()=>!job)};
 const last=()=>p.evaluate(()=>hist.at(-1));
 await text('オフラインで https://example.org/ を調べて');assert(!(await last()).agent&&!(await last()).web);
 await text('このページだけ https://example.org/');assert.equal((await last()).agent.scope,'urls_only');
 await click('#web');await p.evaluate(()=>send(true));assert(!(await last()).agent&&!(await last()).web);
 await text('このページだけ https://example.org/');await p.click('#webLoop');await p.evaluate(()=>send(true));assert(!(await last()).agent&&!(await last()).web);
 await p.evaluate(()=>window.phase='plan');await p.fill('#prompt','検索して');await click('#send');
 await p.waitForFunction(()=>job?.researching&&$('messages').lastElementChild.textContent.includes('テスト plan'));await p.fill('#prompt','Nagi の仕様を調べて');await click('#queueText');assert(await p.evaluate(()=>desk.hasQueue()));
 await click('#web');await p.click('#webLoop');await p.waitForFunction(()=>!job);
 assert(!(await last()).agent&&!(await last()).web);
 await click('#voiceTalk');
 const listen=()=>p.waitForFunction(()=>window.feed&&!speech&&!job&&$('voiceTalk').dataset.phase==='listening');
 const type=async (phase,q='Aの仕様を調べて')=>{await p.evaluate(x=>window.phase=x,phase);await p.fill('#talkText',q);await p.press('#talkText','Enter')};
 await listen();await loopButton.click();await checkLoop(false);await loopButton.click();await checkLoop(true);
 await layout('compact');await click('#talkDetails');await layout('expanded');
 await click('#talkDetails');
 const waitPhase=ph=>p.waitForFunction(ph=>ph==='guide'?speech?.guide&&speech?.playing:ph==='play'?speech?.playing:job&&$('messages').lastElementChild.textContent.includes('テスト '+ph),ph);
 const cuts=[],readyAgain=[];
 for(const ph of ['plan','search','fetch','guide','answer','play']){
  for(let k=0;k<3;k++){
   await type(ph);await waitPhase(ph);assert((await last()).agent.enabled);
   const n=await p.evaluate(()=>hist.length);
   if(k===0){
    const delta=await p.evaluate(()=>{const a=speech?.audio,t=performance.now();window.cutAt=t;$('talkCut').click();if(a&&!a.paused)throw Error('audio playing');return performance.now()-t});
    cuts.push(delta);await listen();readyAgain.push(await p.evaluate(()=>performance.now()-cutAt));await type(null,'次の質問');
   }else if(k===1){
    await type(null,'次の質問');
   }else{
    await feed(300,.06);await feed(1800);
   }
   await p.waitForFunction(n=>hist.length>n,n);await listen();
   assert.equal(await p.evaluate(()=>hist.length),n+1);
   assert((await last()).agent.question==='次の質問');
  }
 }
 console.log('18 interrupts',cuts,holds.length,stops.length);
 fs.writeFileSync('tests/results/research-stops.json',JSON.stringify({handlerMs:cuts,listenObservedMs:readyAgain,holds:holds.length,stops:stops.length},null,2));
 await type('plan');await waitPhase('plan');
 await click('#talkDetails');await p.selectOption('#barge','queue');
 const prior=await p.evaluate(()=>hist.length);
 await type(null,'次の予約');await click('#web');
 await p.waitForFunction(n=>hist.length===n+1,prior);await listen();
 assert(!(await last()).web&&!(await last()).agent);
 await p.click('#webLoop');await p.selectOption('#barge','interrupt');await click('#talkDetails');
 await p.evaluate(()=>opts.loopGuide='off');
 const count=voices.length;
 await type('search');await waitPhase('search');await p.evaluate(()=>complete());await listen();
 assert.equal(voices.length,count+1);
 await p.evaluate(()=>opts.loopGuide='both');
 await type('plan');await waitPhase('plan');transcript='';
 await feed(300,.06);await feed(1650);
 await p.waitForFunction(()=>job&&!job.hold);
 assert.deepEqual(holds.slice(-2).map(h=>h.hold),[true,false]);
 await p.evaluate(()=>complete());await listen();
 await p.selectOption('#talkBackchannel','before');
 for(const id of ['miu','little','maid','nanoda','osaka','hakata']){
  await p.selectOption('#talkVoice',id);
  const start=voices.length;
  await type('guide');await waitPhase('guide');
  await p.evaluate(()=>complete());await listen();
  const pair=voices.slice(start);assert.equal(pair.length,2,JSON.stringify(pair));
  assert(!pair[1].text.startsWith('あ、はい。')&&!pair[1].text.startsWith('はい。'),pair[1].text);
  assert.equal(pair[0].speaker,pair[1].speaker);
  assert.equal(pair[0].reference,pair[1].reference);
  assert(!pair.some(x=>/\[|テスト|https?:/.test(x.text)));
  if(id==='little')for(const x of pair)assert.equal((x.text.match(/にゃ/g)||[]).length,1);
  if(id==='nanoda')for(const x of pair)assert.equal((x.text.match(/のだ/g)||[]).length,1);
  console.log(id,pair.map(x=>x.text));
 }
 const begin=voices.length;
 await type('guide');await waitPhase('guide');await p.waitForFunction(()=>!speech);
 await p.evaluate(()=>pushStep('fetch',8500));await p.waitForFunction(()=>speech?.playing);
 await p.evaluate(()=>complete());await listen();assert.equal(voices.length,begin+3);
 delay=400;await type('fast');await listen();delay=0;
 assert(voices.at(-1).text.includes('資料'));
 await click('#voiceTalk');
 assert(!await p.evaluate(()=>current.messages.some(m=>m.content.includes('調べてみ'))));
 assert((await p.innerText('#talkCounts')).includes('本文確認'));
 console.log('PASS research settings, retries, queue, 9 layouts, interruption & voice guides');
};
