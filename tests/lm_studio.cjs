/* Optional end-to-end LM Studio test. Each run uses an empty, temporary chat database. */
const {spawn,execFileSync}=require('node:child_process');
const {chromium}=require('playwright-core');
const {resolve,join}=require('node:path'),fs=require('node:fs'), assert=require('node:assert/strict');
const root=resolve(process.env.TEST_INSTALL_ROOT||'.');
const out=resolve(process.env.TEST_UI_DIR||'build/lm-check');
fs.mkdirSync(out,{recursive:true});
const fixture=spawn(process.env.TEST_INSTALL_ROOT?join(root,'runtime','python.exe'):'python',
 ['-B','-X','utf8','-c',"import app,runpy,sys;runpy.run_path(sys.argv[1])",resolve('tests/mock.py')],
 {cwd:root,env:{...process.env,LOCALAPPDATA:out},stdio:['pipe','pipe','inherit']});
const api='http://127.0.0.1:1234/api/v1/models';
const instances=async()=> (await (await fetch(api)).json()).models.flatMap(x=>x.loaded_instances);
let browser;
(async()=>{
 const url=await new Promise((ok,bad)=>{fixture.stdout.once('data',x=>ok(x.toString().trim()));fixture.on('exit',()=>bad(Error('server exited')))});
 browser=await chromium.launch({channel:'msedge',args:['--disable-gpu']});
 const p=await browser.newPage({viewport:{width:1280,height:800},locale:'ja-JP'});
 p.setDefaultTimeout(12000);
 const errors=[];p.on('pageerror',err=>errors.push(err.message));
 const snap=name=>p.screenshot({path:join(out,name+'.png'),animations:'disabled'});
 await p.goto(url);
 await p.waitForFunction(()=>window.document.getElementById('state').textContent==='キー未設定');
 await p.click('#setup');await p.selectOption('#endpoint','lm-local');
 assert.equal(await p.isVisible('#scan'),false);
 assert.equal(await p.inputValue('#address'),'127.0.0.1');
 await p.click('#check');await p.waitForFunction(()=>$('result').textContent.includes('接続できました'));
 await p.click('#saveKey');await p.waitForFunction(()=>config.endpoint==='lm-local'&&!$('network').open);
 await p.reload();await p.waitForFunction(()=>$('state').textContent==='接続済み');
 assert.equal(await p.inputValue('#model'),'qwen3.5-2b');
 assert.equal(await p.locator('#model option[value*="embedding"]').count(),0);
 await p.evaluate(()=>{$('exitApp').hidden=false;opts.autoName=false;apply();$('prompt').blur()});
 await snap('chat-home');
 await p.click('#connection');await p.click('#editConnection');
 await snap('chat-connection');await p.click('#network [data-close]');
 await p.click('#prefs');await require('./settings_nav.cjs')(p)('voice');await p.evaluate(()=>$('ttsEngine').closest('.row').previousElementSibling.scrollIntoView({block:'start'}));await snap('chat-voices');await p.click('#settings [data-close]');
 if(process.env.TEST_LM_LAN){
  await p.click('#connection');await p.locator('#serverList button').nth(2).click();
  await p.fill('#address',process.env.TEST_LM_LAN);await p.click('#saveKey');
  await p.waitForFunction(()=>config.endpoint==='lm-lan'&&!$('network').open);
  assert.deepEqual((await p.locator('#model option').evaluateAll(arr=>arr.map(o=>o.value))).filter(id=>/^qwen3\.5-[24]b$/.test(id)).sort(),['qwen3.5-2b','qwen3.5-4b']);
  await p.click('#connection');await p.locator('#serverList button').nth(1).click();
  await p.waitForFunction(()=>config.endpoint==='lm-local'&&!changingServer);
  console.log('PASS LAN model list and return');
 }
 if(process.env.TEST_LM_GENERATE){
  for(const id of ['qwen3.5-2b','qwen3.5-4b']){
   if((await instances()).length)throw Error('Other LM Studio model in use');
   const free=Number(execFileSync('nvidia-smi',['--query-gpu=memory.free','--format=csv,noheader,nounits'],{encoding:'utf8'}).trim());
   if(!(free>=9500))throw Error('Insufficient VRAM headroom');
   let owned;
   try{
    await p.click('#chooseModel');
    const response=p.waitForResponse(r=>r.url().endsWith('/model-action')&&r.request().postDataJSON().model===id,{timeout:180000});
    await p.getByRole('menuitemradio',{name:id.endsWith('2b')?'Qwen3.5 2B':'Qwen3.5 4B'}).click();
    assert.equal((await (await response).json()).done,true);
    await p.waitForFunction(id=>!switching&&$('model').value===id&&lmLive.has(id),id);
    const loaded=await instances();
    assert.deepEqual(loaded.map(m=>m.id),[id]);
    owned=loaded[0];
    await p.click('#new');await p.fill('#prompt','日本の首都はどこですか。地名だけで答えてください。');
    await p.click('#send');await p.waitForFunction(()=>current&&!job&&current.messages.length===2,null,{timeout:90000});
    const a=await p.evaluate(()=>current.messages.at(-1));assert.equal(a.model,id);assert.match(a.content,/東京/);assert.ok(!a.thinking);
    console.log('PASS streamed Japanese reply, reasoning off',id,a.content.slice(0,15));
   }finally{
    const mine=owned&&(await instances()).find(m=>m.id===owned.id&&JSON.stringify(m.config)===JSON.stringify(owned.config));
    if(mine){const r=await fetch(api+'/unload',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({instance_id:id})});assert.ok(r.ok)}
   }
  }
  assert.equal((await instances()).length,0);
 }
 assert.deepEqual(errors,[]);console.log('PASS temporary local LM Studio, saved profile and UI capture');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{fixture.stdin.end();await browser?.close()});
