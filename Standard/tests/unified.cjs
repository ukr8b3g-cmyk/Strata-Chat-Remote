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
 const app=spawn(resolve('runtime/python.exe'),['-I','-B','-X','utf8','tests/fixture.py',name],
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
  await p.addInitScript(()=>{Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{throw Error('No mic')}})});
  await p.goto(url);await p.waitForFunction(()=>info&&settings);
  await p.evaluate(async url=>{
    const t=await call('connect',{protocol:'lmstudio',url,lan:false,preview:true});
    const a=await call('activate',{connection:t.connection,model:'Test 4B'});
    selection=a.selection;settings.speech=false;settings.web=false;await call('configure',{settings});showHistory(a.rows);showActive();
  },api);
  const btn=t=>p.getByRole('button',{name:t,exact:true}).click({timeout:3000}),click=id=>p.locator('#'+id).click({timeout:3000});
  const say=async t=>{await p.waitForFunction(()=>!$('utilities').open);await p.fill('#text',t);await click('send');await p.waitForFunction(()=>!current)};
  await say('First');await click('quickHistory');await btn('＋ 新しい会話');await say('Second');
  await click('quickHistory');await p.getByPlaceholder('タイトル・本文で検索').fill('First');await btn('First');
  await p.waitForFunction(()=>!$('utilities').open);await btn('履歴');await btn('発言を編集して分岐');await btn('First');
  await p.waitForFunction(()=>!$('utilities').open);assert.equal(await p.inputValue('#text'),'First');await p.fill('#text','');await say('Third');
  await click('workspace');await btn('記憶');await btn('＋ 記憶を追加');await p.getByPlaceholder('記憶する内容').fill('猫の名前はミント');await btn('保存');
  await p.waitForFunction(()=>prefs().notes.includes('ミント'));
  await btn('← 機能一覧');await btn('会話と添付');
  p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,180))});
  await p.waitForFunction(()=>$('toolState').textContent==='会話と添付');
  const f=p.frameLocator('#toolPane');await f.locator('#prompt').waitFor();await p.waitForTimeout(1100);
  console.log('details',await f.locator('body').innerText().then(s=>s.slice(0,280)));
  await f.locator('#prompt').fill('Fourth');await f.locator('#send').click({timeout:3000});await p.waitForTimeout(2200);
  console.log('msgs',(await f.locator('#messages').innerText()).slice(-200));
  await click('returnStandard');await p.waitForFunction(()=>!$('extended').open);
  console.log('chat',await p.innerText('#log'));assert.match(await p.innerText('#log'),/Fourth/);
  await click('workspace');await btn('モデル・部品管理');await p.getByText('ファイルの状態').waitFor({timeout:4000});
  await btn('保存');await p.waitForFunction(()=>$('utilityNote').textContent.includes('保存しました'));
  await p.keyboard.press('Escape');
  for(const key of ['fullSize','ttsDialect','voiceEngine','voiceDiagnostics','loopSteps','imageDetail','backchannel','proOn','voiceSingle','historyBackup','configExport','openShare','proQuiet','autoEmotion','ttsReadingMode','ttsEngine','voiceReview','voiceTerms','ttsMode','modelSettings','memoryOpen','ecoOpen']){
    await click('workspace');await p.locator('#utilityBody h3 ~ button').evaluateAll((nodes,key)=>nodes[key].click(),['main','openShare','ttsDialect','autoEmotion','ttsReadingMode','ttsEngine','voiceReview','backchannel','proQuiet','memoryOpen','fullSize','voiceSingle','ttsMode','voiceEngine','voiceTerms','voiceDiagnostics','proOn','ecoOpen','loopSteps','imageDetail','modelSettings','historyBackup','configExport'].indexOf(key));
    await p.waitForFunction(()=>$('toolState').textContent!=='準備中…'&&$('extended').open);
    await p.waitForTimeout(310);
    const target={proOn:'ecoSwitch',proQuiet:'ecoSwitch',memoryOpen:'memoryDialog',modelSettings:'picker',ecoOpen:'ecoDialog',openShare:'shareDialog'}[key]||key;
    await f.locator('#'+target).waitFor({timeout:3000});
    if(key==='proOn'){
      if(!await f.locator('#ecoSwitch').isChecked())await f.locator('#ecoSwitch').click();
      await f.locator('#proOn').waitFor({timeout:3000})
    }
    console.log(key,'OK');
    await click('returnStandard');await p.waitForFunction(()=>!$('extended').open)
  }
  await p.setInputFiles('#pickImages',{name:'test.txt',mimeType:'text/plain',buffer:Buffer.from('文書の添付確認')});
  await p.waitForFunction(()=>$('extended').open);
  await f.locator('#prompt').waitFor({timeout:4000});await p.waitForTimeout(750);
  assert.match(await f.locator('#prompt').inputValue(),/文書の添付確認/);
  await click('returnStandard');await p.waitForFunction(()=>!$('extended').open);
  if(process.argv.includes('--audio')){
   await p.setInputFiles('#pickImages',['kei1','yui1'].map(name=>resolve('tests/results/voice98',name+'.wav')));
   await p.waitForFunction(()=>$('extended').open);
   const input=f.locator('#prompt');
   await input.waitFor({timeout:4500});
   for(let i=0;i<40&&!((await input.inputValue()).includes('yui1.wav'));i++)await p.waitForTimeout(350);
   const transcript=await input.inputValue();console.log('WAV',transcript.slice(-200));
   assert.match(transcript,/kei1\.wav】\s*[^\s【]+[\s\S]*yui1\.wav】\s*\S+/);
   await click('returnStandard');await p.waitForFunction(()=>!$('extended').open)
  }
  assert.deepEqual(errors,[]);
 }finally{if(browser)await browser.close();app.stdin.end('\n');assert.equal((await end)[0],0)}
})().catch(e=>{console.error(e);process.exitCode=1});