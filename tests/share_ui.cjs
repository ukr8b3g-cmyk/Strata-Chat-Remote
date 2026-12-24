const assert=require('node:assert/strict'),fs=require('node:fs'),{spawn}=require('node:child_process');
module.exports=async(p,click)=>{
 const tx=[],stops=[],spoken=[];
 await p.addInitScript(()=>{
  const Base=window.AudioWorkletNode;
  window.AudioWorkletNode=class extends Base{
   constructor(...args){super(...args);
    Object.defineProperty(this.port,'onmessage',{set(fn){window.feed=(ms,v=0)=>{for(let i=0;i<ms;i+=20)fn({data:new Float32Array(args[0].sampleRate/50).fill(v)})}}});
   }
  };
 });
 await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value);
 const wav=fs.readFileSync('voices/yui.wav').toString('base64');
 let recognized=0;
 await p.route('**/audio',r=>{recognized++;return r.fulfill({json:{text:'ストップ'}})});
 await p.route('**/tts-stop',r=>r.fulfill({json:{}}));
 let slow=false;
 const wait=expr=>p.waitForFunction(expr,null,{timeout:7500});
 await p.route('**/asr-warm',r=>r.fulfill({json:{ready:true}}));
 await p.route('**/tts-prepare',r=>r.fulfill({json:{ready:true}}));
 await p.route('**/tts',r=>{spoken.push(r.request().postDataJSON().text);return r.fulfill({body:(JSON.stringify({wav})+'\n').repeat(2)+'{"done":true}\n'})});
 await p.route('**/stop',r=>{stops.push(r.request().postDataJSON().job);return r.fulfill({json:{done:true}})});
 await p.route('**/chat',async r=>{
  tx.push(r.request().postDataJSON());
  if(slow)await new Promise(res=>setTimeout(res,1600));
  await r.fulfill({body:'{"text":"設定は右下です。'+(tx.at(-1).messages.at(-1).images.length?'[BOX 720 800 960 960]':'[ID 1]')+'"}\n{"done":true}\n'}).catch(()=>{});
 });
 await p.evaluate(()=>{
  window.testCount=0;
  Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{value:async constraints=>{
   if(constraints.audio!==false)throw Error('audio');
   testCount++;
   const c=window.source=document.createElement('canvas');c.width=1300;c.height=733;
   const ctx=c.getContext('2d');ctx.fillStyle='#285284';ctx.fillRect(0,0,c.width,c.height);
   ctx.fillStyle='white';ctx.font='40px sans-serif';ctx.fillText('準備中 25%',120,120);
   return window.fakeStream=c.captureStream(5);
  }});
  opts.holdVoice=true;opts.voiceEngine='haas15_q4';opts.backchannel='off';
 });
 const start=async id=>{
  await click('#openShare');
  if(await p.locator('#shareConfirm').isVisible()){
   await click(id);assert.equal(await p.locator('#shareDialog').isVisible(),true);await p.check('#shareAllow');
  }
  await click(id);
  try{await wait(()=>!!shareUI.id())}catch(e){console.log(await p.evaluate(()=>[$('notice').textContent,$('shareHint').textContent,config.endpoint,$('model').value]));throw e}
 };
 const ask=async text=>{
  await p.fill('#shareQuestion',text);
  await click('#shareAsk');await wait(()=>!job);
  if(!await p.innerText('#shareLog'))console.log(await p.evaluate(()=>[$('notice').textContent,$('shareHint').textContent,shareUI.id()]));
  assert.match(await p.innerText('#shareLog'),/設定は右下/);
 };
 const history=()=>p.evaluate(()=>JSON.stringify(current));
 const orig=await history();
 assert.equal(await p.evaluate(()=>testCount),0);
 await p.fill('#prompt','元の下書き');
 await start('#shareShot');
 assert.equal(await p.evaluate(()=>fakeStream.active),false);
 await ask('設定はどこ？');
 await ask('設定はどこ？');assert.equal(tx.length,1);
 await ask('その続きは？');assert.equal(tx[1].messages[1].content,'設定はどこ？');
 assert.ok(tx[0].messages.at(-1).images[0].screen.startsWith('data:image/webp;'));
 assert.equal(tx[0].agent.enabled,false);assert.ok(!tx[0].recall&&!tx[0].web);
 await click('#shareEnd');assert.equal(await history(),orig);
 assert.equal(await p.inputValue('#prompt'),'元の下書き');
 await p.fill('#prompt','');
 for(const width of [1280,850,540,390]){
  await p.setViewportSize({width,height:820});
  assert.ok(await p.evaluate(()=>$('compose').scrollWidth<=$('compose').clientWidth+1),'compose '+width);
 }
 await p.setViewportSize({width:1280,height:800});
 await start('#shareLive');
 const box=await p.locator('#shareCanvas').boundingBox();
 await p.mouse.move(box.x+20,box.y+20);await p.mouse.down();await p.mouse.move(box.x+150,box.y+80);await p.mouse.up();
 assert.ok(await p.locator('#shareReset').isVisible());
 await ask('範囲だけ見て');
 assert.ok(tx.at(-1).messages.at(-1).images[0].screen.length<tx[0].messages.at(-1).images[0].screen.length);
 await click('#shareReset');
 const samples=await p.evaluate(async()=>{
  const ms=[];
  for(let i=0;i<12;i++){
   const t=performance.now();await $('shareRefresh').onclick();ms.push(performance.now()-t);
  }
  return ms.sort((a,b)=>a-b);
 });
 console.log('1300x733 unchanged manual refresh median ms',samples[6],'p95',samples[11]);
 await p.evaluate(()=>{const x=source.getContext('2d');x.fillStyle='green';x.fillRect(0,0,600,600)});
 await p.waitForTimeout(500);
 await ask('さっきと比較');
 assert.equal(tx.at(-1).messages.at(-1).images.length,2);
 await click('#sharePrev');await click('#shareLatest');
 await click('#shareWatch');await click('#watchStart');
 const before=tx.length;
 await p.evaluate(()=>{const c=source.getContext('2d');c.fillStyle='orange';c.fillRect(0,0,500,500)});
 await wait(()=>$('shareStatus').textContent.includes('指定した変化'));
 assert.equal(tx.length,before);assert.ok(await p.locator('#proToast').isHidden());
 console.log('PASS visual monitor only on demand with Eco off');
 await p.evaluate(()=>fakeStream.getVideoTracks()[0].dispatchEvent(new Event('ended')));
 await wait(()=>!shareUI.id());
 assert.equal(await p.evaluate(()=>fakeStream.active),false);
 console.log('PASS off, consent, one-shot, reuse, history, crop, diff, track ended');
 const web=await p.context().browser().newPage();
 await web.setContent('<main><h1>転送センター</h1><table><tr><td>動画</td><td id="progress">23%</td></tr></table><input type="password" value="NEVER"><textarea>NEVER</textarea><div contenteditable>NEVER</div><div hidden>NEVER</div><a href="https://example.org/help?secret=NEVER">設定</a><div id="late"></div></main>');
 await web.addScriptTag({path:'edge-share/extract.js'});
 const page=await web.evaluate(()=>{document.getElementById('late').textContent='後から表示';return extractPage()});
 assert.doesNotMatch(JSON.stringify(page),/NEVER/);assert.match(page.text,/後から表示/);
 assert.equal(await web.evaluate(()=>{getSelection().selectAllChildren(document.querySelector('td'));return extractPage().text}),'動画');
 const host=spawn(require('node:path').resolve(process.env.TEST_INSTALL_ROOT||'build','native/EdgeShare.exe'),['chrome-extension://kmgglphkflilekohfkccbkggkoobmdij/'],{windowsHide:true});
 function put(data){const b=Buffer.from(JSON.stringify(data)),h=Buffer.alloc(4);h.writeUInt32LE(b.length);host.stdin.write(Buffer.concat([h,b]))}
 let changed=false;
 try{
  put(page);
  host.on('exit',code=>console.log('native host exit',code));
  let bytes=Buffer.alloc(0);
  host.stdout.on('data',b=>{bytes=Buffer.concat([bytes,b]);if(bytes.length>=4&&bytes.length===4+bytes.readUInt32LE(0)){
   bytes=Buffer.alloc(0);put({...page,text:page.text+(changed?' 完了':'')});
  }});
  await start('#shareEdge');
  await ask('設定はどこ？');
  assert.match(tx.at(-1).messages.at(-1).content,/動画/);
  assert.ok(await p.locator('#shareCanvas').isVisible());
  await p.evaluate(()=>{ecoUI.toggle(true);$('proOn').checked=true;$('proOn').dispatchEvent(new Event('change'));$('proMode').value='text';$('proMode').dispatchEvent(new Event('change'))});
  await click('#shareWatch');await p.selectOption('#watchKind','word');await p.fill('#watchWord','完了');await click('#watchStart');
  const count=tx.length;changed=true;
  await wait(()=>$('shareStatus').textContent.includes('指定した変化'));
  assert.equal(tx.length,count);
  await wait(()=>!$('proToast').hidden);
  await click('#shareEnd');await wait(()=>$('sharePage').textContent==='');
  console.log('PASS Edge DOM, live native mailbox, selection, privacy, auto notification without LLM');
 }finally{host.stdin.end();await web.close()}
 await click('#voiceTalk');await wait(()=>voiceTalk.active()&&!$('talkEntry').hidden);
 await start('#shareShot');
 slow=true;
 await p.fill('#talkText','共有の秘密 13579');await click('#talkSend');
 await wait(()=>job?.shared&&!!job.voiceOwner);
 await click('#talkCut');await wait(()=>!job);
 assert.ok(stops.length);
 slow=false;
 await p.fill('#talkText','次はどこ？');await click('#talkSend');
 await wait(()=>!job&&$('shareLog').textContent.includes('設定は右下'));
 await wait(()=>speech?.playing&&!!window.feed);
 await p.evaluate(()=>{feed(260,.05);feed(1900)});
 await wait(()=>!speech&&!job&&$('voiceTalk').dataset.phase==='listening');
 assert.equal(recognized,1);assert.equal(spoken.length,1);
 assert.equal(await p.evaluate(()=>!!shareUI.id()),true);
 console.log('PASS VAD playback stop and resume');
 await click('#voiceTalk');await wait(()=>!shareUI.id());
 assert.equal(await history(),orig);assert.equal(await p.evaluate(()=>JSON.stringify(localStorage).includes('共有の秘密')),false);
 assert.equal(await p.innerText('#shareLog'),'');
 await start('#shareLive');
 await p.evaluate(()=>shareUI.validate('new-model'));
 assert.equal(await p.evaluate(()=>fakeStream.active||!!shareUI.id()),false);
 await p.evaluate(()=>{const timer=window.setTimeout;window.setTimeout=(fn,ms,...args)=>timer(fn,ms===60000?650:ms,...args);$('shareTime').value='1'});
 await start('#shareLive');
 await wait(()=>!shareUI.id()&&!fakeStream.active);
 assert.equal(await p.evaluate(()=>JSON.stringify(localStorage).includes('共有の秘密')),false);
 console.log('PASS timeout and model switch');
 console.log('PASS voice interruption, resume, stop, history isolation',stops.length,'TTS',spoken.length);
};
