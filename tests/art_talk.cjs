const assert=require('node:assert/strict'),fs=require('node:fs');
module.exports=async(p,click,feed)=>{
 const url='data:image/webp;base64,'+fs.readFileSync(process.env.TEST_ART_EXAMPLE||'docs/images/stamps/hello.webp').toString('base64');
 const block=fs.readFileSync(process.env.TEST_SPEECH_WAV).subarray(0,25644);
 block.writeUInt32LE(block.length-8,4);const offset=block.indexOf('data')+4;block.writeUInt32LE(block.length-offset-4,offset);
 const wav=block.toString('base64');
 const requests=[],spoken=[];
 let state='ok',question='では、それを作成して。',normal=0;
 await p.route('**/art',async r=>{
  const x=r.request().postDataJSON();requests.push(x);
  const art={...x,engine:'Anima',seed:17,prompt:'cat',method:'test',drawing:1,conversion:.1};
  const result=state==='broken'?{done:true,art,url:'data:image/webp;base64,eA=='}:state==='busy'?{done:true,warning:'GPUが高負荷です',art}:{done:true,art,url};
  await r.fulfill({body:JSON.stringify(result)+'\n'});
 });
 await p.route('**/audio',r=>r.fulfill({json:{text:question}}));
 await p.route('**/tts',r=>{spoken.push(r.request().postDataJSON().text);return r.fulfill({body:JSON.stringify({wav})+'\n{"done":true}\n'})});
 await p.route('**/tts-stop',r=>r.fulfill({json:{}}));
 await p.route('**/chat',r=>{normal++;return r.fulfill({body:'{"text":"はい。例えば「青い空を背景にした猫が本を読む様子」はどうでしょう？"}\n{"done":true}\n'})});
 p.setDefaultTimeout(11000);
 await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value);
 const samples=await p.evaluate(()=>{
  opts.autoName=false;opts.artAuto=false;opts.backchannel='off';opts.autoReadText=false;
  const history=[{role:'user',content:'画像生成はできますか?'},{role:'assistant',content:'例えば「青い空を背景にした猫が本を読む様子」といったように教えてください。'}];
  return ['では、それを作成して。','猫の絵を描いて','青空を背景に猫を描いてください','猫の画像を生成して','それを作成して','画像生成の方法を教えて','猫の画像を生成してほしいと伝えて','画像を生成しないで','「猫の絵を描いて」を英訳して','画像を生成しましたって言われたんですけど、画像が表示されてない。'].map((x,i)=>artUI.request(x,i===0?history:[])?.source||'');
 });
 assert.deepEqual(samples,['青い空を背景にした猫が本を読む様子','猫','青空を背景に猫','猫','','','','','','']);
 const type=async t=>{await p.fill('#prompt',t);await click('#send');await p.waitForFunction(()=>!job)};
 await type('画像先生はどうなりましたか。');
 assert.match(await p.locator('#messages .text').last().innerText(),/ありません/);
 assert.equal(normal,0);
 await type('画像生成の方法を教えて');assert.equal(normal,1);
 await type('画像生成はできますか？');assert.equal(requests.length,0);assert.equal(normal,2);
 const listen=()=>p.waitForFunction(()=>window.feed&&!speech&&!job&&$('voiceTalk').dataset.phase==='listening');
 await p.setViewportSize({width:1280,height:860});
 await click('#voiceTalk');await listen();
 await feed(480,.1);await feed(1600);
 await p.waitForFunction(()=>current?.messages.at(-1).art&&document.querySelector('.gallery img')?.naturalWidth>0);
 await listen();assert.equal(requests[0].source,'青い空を背景にした猫が本を読む様子');
 assert.equal(spoken.filter(v=>v.includes('画像ができました')).length,1);
 await p.waitForFunction(()=>{
  const v=$('viewport').getBoundingClientRect(),img=document.querySelector('.artResult .gallery img').getBoundingClientRect();
  return img.top>=v.top-1&&img.bottom<=v.bottom+1;
 });
 if(process.env.TEST_ART_EXAMPLE)await p.screenshot({path:require('node:path').join(require('node:path').dirname(process.env.TEST_ART_EXAMPLE),'fit.png')});
 const ask=async t=>{await p.fill('#talkText',t);await p.press('#talkText','Enter')};
 await ask('画像先生はどうなりましたか。');await p.waitForSelector('#viewer[open]');
 await click('#largePic');assert(await p.isVisible('#viewer'));
 await p.mouse.click(6,6);await p.waitForSelector('#viewer',{state:'hidden'});
 await listen();assert.equal(requests.length,1);
 await click('.artResult .gallery img');await click('#viewer [data-close]');await listen();
 state='busy';await ask('犬のイラストを作って');await p.waitForSelector('#artRetry[open]');
 question='画像生成はどうなりましたか？';
 await p.waitForFunction(()=>!speech);await feed(480,.1);await feed(1600);
 await p.waitForFunction(()=>$('notice').textContent.includes('できあがったら'));
 assert(await p.isVisible('#artRetry[open]'));
 await p.evaluate(()=>$('talkCut').click());await listen();assert(!await p.isVisible('#artRetry'));
 state='broken';await ask('パンダの絵を描いて');
 await p.waitForFunction(()=>$('notice').textContent.includes('画像データを読み込めません'));
 await listen();
 assert.equal(spoken.filter(v=>v.includes('画像ができました')).length,1);
 assert.equal(await p.locator('#messages .artResult').count(),1);
 await click('#voiceTalk');state='ok';
 await type('ひよこの絵を描いてください');assert.equal(requests.at(-1).source,'ひよこ');
 await p.waitForFunction(()=>document.querySelectorAll('.artResult .gallery img').length===2&&document.querySelector('.artResult:last-child .gallery img')?.naturalWidth>0);
 // Simulate LM Studio reporting a cold model before the first token.
 await p.evaluate(()=>{
  config.endpoint='lm-local';opts.exclusive=false;opts.earlySpeech=true;
  const prev=window.fetch;
  window.fetch=(path,options)=>{
   if(path!=='/chat')return prev(path,options);
   const model=$('model').value;
   return Promise.resolve(new Response(new ReadableStream({start(c){
    const emit=x=>c.enqueue(new TextEncoder().encode(JSON.stringify(x)+'\n'));
    emit({model,models:[model],live:[],instances:{}});
    setTimeout(()=>{emit({text:'今日は晴れです。'});emit({done:true});c.close()},2000);
   }})));
  };
 });
 await click('#voiceTalk');await listen();await ask('明日の予定を聞かせて。');
 await p.waitForFunction(()=>$('voiceTalkState').textContent.includes('モデルを読み込み中'));
 await p.waitForFunction(()=>!job);await listen();
 assert.equal(spoken.filter(t=>t.includes('モデルを読み込んでいます')).length,1);
 assert.equal(spoken.filter(t=>t.includes('今日は晴れ')).length,1);
 await click('#voiceTalk');
 console.log('PASS cold load announcement, intent, actual voice flow with simulated recognition, progress, redisplay, cancel, broken image, typed request',requests.length);
};
