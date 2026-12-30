'use strict';
// Optional Edge integration test. Uses the existing isolated fixture and no training data or microphone.
const {chromium}=require('playwright-core');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {once}=require('node:events');
const {resolve}=require('node:path');
const {mkdirSync,writeFileSync}=require('node:fs');
const assert=require('node:assert/strict');
const root=resolve(__dirname,'..');
process.chdir(root);
const name=process.argv[2]||'creation-ui';
if(!/^[a-z0-9_-]+$/i.test(name))throw Error('Invalid run name');
const output=resolve('tests/results',name,'ui');
mkdirSync(output,{recursive:true});
(async()=>{
 const app=spawn(resolve('runtime/python.exe'),['-I','-B','-X','utf8','tests/fixture.py',name,'--switch'],
       {windowsHide:true,stdio:['pipe','pipe','inherit']});
 const end=once(app,'exit');
 let browser;
 try {
  const [line]=await Promise.race([once(createInterface({input:app.stdout}),'line'),
    end.then(()=>{throw Error('Fixture stopped')})]);
  const {url,api}=JSON.parse(line);
  browser=await chromium.launch({channel:'msedge',headless:true,args:['--mute-audio','--disable-gpu',
      '--use-fake-device-for-media-stream','--disable-background-networking','--autoplay-policy=no-user-gesture-required']});
  const p=await browser.newPage({viewport:{width:1280,height:800},locale:'ja-JP'});
  p.setDefaultTimeout(10000);
  const errors=[],outside=[];
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  await p.route('**/*',r=>{const a=r.request().url();if(a.startsWith(url)||a.startsWith('blob:'))return r.continue();outside.push(a.split('/')[2]);return r.abort()});
  await p.addInitScript(()=>{Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{throw Error('No microphone')}})});
  await p.goto(url);
  const click=id=>p.locator('#'+id).click();
  const shot=async key=>{await p.screenshot({path:resolve(output,key+'.png')})};
  const visible=id=>p.locator('#'+id).waitFor({state:'visible'});
  const enabled=id=>p.waitForFunction(n=>!document.getElementById(n).disabled,id);
  const status=async value=>p.locator('#studioState').filter({hasText:new RegExp('^'+value+'。?$')}).waitFor({state:'visible',timeout:240000});
  const close=async()=>{await p.locator('#studio [data-close]').click();await p.locator('#studio').waitFor({state:'hidden'})};
  await enabled('quickVoice');
  assert.equal(await p.inputValue('#quickVoice'),'miu');
  for(const id of ['quickVoice','voice']){
    assert.deepEqual(await p.locator('#'+id+' optgroup').evaluateAll(gs=>gs.map(g=>[g.label,...Array.from(g.children,o=>o.value)])),[['女性','miu','yui','little','nanoda','rin','emma','hakata','osaka'],['男性','kei','nobunaga']]);
  }
  await p.selectOption('#quickVoice','kei');await enabled('settings');
  await p.reload();await enabled('quickVoice');
  assert.equal(await p.inputValue('#quickVoice'),'kei');
  await click('settings');await click('tabInput');assert.equal(await p.inputValue('#barge'),'interrupt');
  await click('tabVoice');assert.equal(await p.inputValue('#voice'),'kei');
  await p.selectOption('#voice','yui');await click('save');await p.locator('#preferences').waitFor({state:'hidden'});await enabled('settings');
  assert.equal(await p.inputValue('#quickVoice'),'yui');
  await click('startupSettings');
  assert.equal(await p.inputValue('#startupRoute'),'ask');
  await p.selectOption('#startupRoute','auto');await click('save');
  await p.locator('#preferences').waitFor({state:'hidden'});
  await p.evaluate(async url=>{
    const t=await call('connect',{protocol:'lmstudio',url,lan:false,preview:true});
    const a=await call('activate',{connection:t.connection,model:'Test 4B'});
    await call('disconnect',{connection:a.selection.connection});
  },api);
  await p.reload();await p.waitForFunction(()=>selection?.model==='Test 4B');
  await click('connect');
  await p.waitForFunction(()=>document.querySelector('#model').value==='Test 4B');
  assert.match(await p.locator('#model option:checked').innerText(),/読み込み済み/);
  await p.keyboard.press('Escape');
  await click('settings');await click('tabMemory');await p.selectOption('#startupRoute','ask');await click('save');
  await p.locator('#preferences').waitFor({state:'hidden'});
  await p.evaluate(()=>call('disconnect',{connection:selection.connection}));
  await p.reload();await visible('resumeSetup');
  await click('chooseRemote');await click('registered');
  await p.waitForFunction(()=>document.querySelector('#model option[value="sample-gguf"]'));
  await p.selectOption('#model','sample-gguf');await p.evaluate(()=>writingChoice);
  await p.keyboard.press('Escape');await p.reload();await visible('resumeSetup');
  await click('chooseRemote');
  await p.waitForFunction(()=>document.querySelector('#model').value==='sample-gguf');
  assert.match(await p.locator('#model option:checked').innerText(),/未読込/);
  assert.equal(await p.inputValue('#key'),'');
  assert.match(await p.inputValue('#url'),/^http:/);
  await click('use');await click('accept');
  await p.waitForFunction(()=>selection?.model==='active-42');
  await click('connect');await p.waitForFunction(()=>document.querySelector('#model').value==='active-42');
  await p.selectOption('#model','other-gguf');assert.equal(await p.innerText('#use'),'切り替えて使う');
  const failed=[];
  const rejectRelease=async route=>{
    const op=route.request().postDataJSON().operation;
    failed.push(op);
    return route.fulfill({status:409,json:{error:'解放失敗の試験'}});
  };
  await p.route('**/api/control',rejectRelease);
  await click('use');await click('accept');
  await p.waitForFunction(()=>document.querySelector('#networkNote').textContent.includes('解放失敗の試験'));
  assert.deepEqual(failed,['unload']);
  assert.equal(await p.evaluate(()=>selection.model),'active-42');
  await p.unroute('**/api/control',rejectRelease);
  await click('discover');await p.waitForFunction(()=>document.querySelector('#model').value==='active-42');
  await p.selectOption('#model','other-gguf');
  await click('use');await click('accept');
  await p.waitForFunction(()=>selection?.model==='active-99');
  await click('connect');await p.waitForFunction(()=>document.querySelector('#model').value==='active-99');
  await p.selectOption('#model','sample-gguf');assert.equal(await p.locator('#keepLoaded').count(),0);
  await click('use');await p.evaluate(()=>{const b=document.querySelector('#accept');b.click();b.click()});
  await p.waitForFunction(()=>selection?.model==='active-42');
  await click('connect');await p.waitForFunction(()=>document.querySelector('#model').value==='active-42');
  assert.deepEqual(await p.evaluate(()=>candidate.active.map(x=>x.instance)),['active-42']);
  await click('releaseSelected');await p.waitForFunction(()=>!selection&&candidate?.active?.length===0);
  await p.keyboard.press('Escape');await click('choose');await p.waitForFunction(()=>document.querySelector('#model').value==='Test 4B');
  await click('use');
  await p.waitForFunction(()=>selection?.model==='Test 4B');
  await click('settings');await click('tabMemory');await p.selectOption('#startupRoute','off');await click('save');
  await p.locator('#preferences').waitFor({state:'hidden'});
  await p.evaluate(()=>call('disconnect',{connection:selection.connection}));
  await p.reload();await enabled('settings');assert(await p.isHidden('#resumeSetup'));
  const layout=[];
  async function fit(page){
    const data=await p.evaluate(()=>{
     const h=document.querySelector('header'),d=document.querySelector('#studio .studioBody'),b=document.querySelector('#studio .actions');
     return [innerWidth,h.scrollWidth-h.clientWidth,d.scrollWidth-d.clientWidth,b.scrollWidth-b.clientWidth]});
    layout.push([page,...data]);assert(data.slice(1).every(x=>x<3),String(data));
  }
  await enabled('settings');await click('openStudio');await enabled('imageEnabled');
  assert(!await p.isChecked('#imageEnabled'));assert(!await p.isChecked('#songEnabled'));
  assert.equal(await p.inputValue('#artDevice'),'auto');
  await shot('opt-in');await click('imageEnabled');await enabled('checkWork');
  for(const device of ['cpu','gpu','vulkan','auto']){
    await p.selectOption('#artDevice',device);await enabled('checkWork');
    assert.equal(await p.inputValue('#artDevice'),device);
  }
  if(process.env.STANDARD_TEST_CREATION_REAL!=='1'){
    await p.selectOption('#artDevice','cpu');await enabled('checkWork');
  }
  await p.fill('#pictureText','Red flowers in a garden');await enabled('makeWork');
  await shot('image');await fit('image');await click('checkWork');
  await p.waitForFunction(()=>!document.querySelector('#prepReview').hidden||document.querySelector('#studioState').textContent.includes('画像を作成できます'),null,{timeout:45000});
  if(await p.isVisible('#prepReview')){
    assert(await p.isDisabled('#getComponents'));
    await p.locator('#termsView summary').click();
    await p.locator('#studioNotices h3').first().waitFor();
  }
  await shot('prepare');await click('showSong');await click('songEnabled');
  await enabled('checkWork');await p.selectOption('#songStyle','piano');await enabled('checkWork');
  await click('verifySong');await enabled('checkWork');await close();await p.reload();await enabled('settings');
  await click('openStudio');await enabled('imageEnabled');await click('showSong');await enabled('checkWork');
  assert.equal(await p.inputValue('#songStyle'),'piano');assert(!await p.isChecked('#verifySong'));
  await click('verifySong');await enabled('checkWork');await p.selectOption('#composition','lyrics');
  await p.fill('#songText','朝の窓辺に\n白い雲ひとつ\nそっと手を振る');
  await enabled('makeWork');await fit('song');await shot('music');
  for(const width of [960,760,560,390,320]){
   await p.setViewportSize({width,height:740});await fit('song');
   if(width===390)await shot('music-small');
  }
  await p.setViewportSize({width:1280,height:800});
  if(process.env.STANDARD_TEST_CREATION_REAL==='1'){
   await p.selectOption('#songKeep','-1');await enabled('makeWork');
   await click('makeWork');await status('作品に保存しました');await visible('songOutput');
   await p.waitForFunction(()=>document.querySelector('#songOutput').duration>9.9);
   await shot('song-result');
   const download= p.waitForEvent('download');await click('saveWork');const out=await download;
   await out.saveAs(resolve(output,'original.opus'));
   await p.locator('#songOutput').evaluate(a=>a.play());await click('showWorks');
   await p.locator('#artifacts button').first().click();await visible('songOutput');
   await click('showImage');await p.selectOption('#artKeepDays','-1');await enabled('checkWork');await p.locator('#engineBox summary').click();
   await p.fill('#artFolder',process.env.STANDARD_ANIMA_FOLDER);
   await click('checkWork');await status('.*画像を作成できます');
   await p.fill('#pictureText','A scarlet cylindrical Japanese post box on a stone path surrounded by blue hydrangeas, lush foliage, warm light, watercolor illustration, front view.');
   await p.fill('#artWidth','384');await p.fill('#artHeight','384');
   await click('makeWork');await visible('stopCreation');await click('stopCreation');await status('中止しました');
   await click('makeWork');await status('作品に保存しました');await visible('pictureOutput');
   await p.waitForFunction(()=>document.querySelector('#pictureOutput').naturalWidth===384);
   assert(await p.evaluate(()=>{
     const rect=id=>document.getElementById(id).getBoundingClientRect();
     const frame=rect('workPreview'),image=rect('pictureOutput');
     document.getElementById('studioInputs').scrollTop=100000;
     return image.top>=frame.top&&image.bottom<=frame.bottom&&
       Math.abs(rect('pictureOutput').top-image.top)<1&&document.getElementById('workTitle').hidden;
   }),'the image must stay visible when editing the settings');
   const save=p.waitForEvent('download');await click('saveWork');await(await save).saveAs(resolve(output,'original.webp'));
   await shot('image-result');await click('showWorks');assert.equal(await p.locator('#artifacts button').count(),2);
   await shot('works');await click('showImage');await click('freeArt');await status('画像エンジンを解放しました');
  }
  await close();await click('settings');await click('tabStudy');assert(await p.isVisible('#studyStage'));await click('tabStudio');await click('musicFromPrefs');await enabled('songEnabled');await close();await click('studioFromPrefs');await enabled('imageEnabled');
  assert(await p.isChecked('#imageEnabled'));assert(await p.isChecked('#songEnabled'));
  await close();await p.keyboard.press('Escape');await p.reload();await enabled('settings');
  await click('openStudio');await enabled('imageEnabled');assert(await p.isChecked('#imageEnabled'));
  await click('imageEnabled');await enabled('imageEnabled');assert(!await p.isChecked('#imageEnabled'));
  assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
  console.log(JSON.stringify({layout,networkOutside:outside.length,real:process.env.STANDARD_TEST_CREATION_REAL==='1'}));
  writeFileSync(resolve(output,'verified.json'),JSON.stringify({layout,errors,outside,real:process.env.STANDARD_TEST_CREATION_REAL==='1'}));
 }catch(e){
  if(browser){const p=browser.contexts()[0]?.pages()[0];if(p){
   await p.screenshot({path:resolve(output,'error.png')}).catch(()=>{});
   console.log('status',await p.locator('#studioState').textContent({timeout:2000}).catch(()=>''))}}
  throw e;
 }finally{if(browser)await browser.close();app.stdin.end('\n');assert.equal((await end)[0],0)}
})().catch(e=>{console.error(e);process.exitCode=1});
