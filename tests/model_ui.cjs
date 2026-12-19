const assert=require('node:assert/strict'),fs=require('node:fs');
module.exports=async(p,click,save)=>{
 const goSettings=require("./settings_nav.cjs")(p);
 const dir='tests/results/model-control';
 fs.mkdirSync(dir,{recursive:true});
 const snap=async n=>p.screenshot({path:dir+'/'+n+'.png',animations:'disabled'});
 const settings=async()=>{
  await click('#prefs');await goSettings('model');await p.locator('#exclusive').scrollIntoViewIfNeeded();
 };
 const values=()=>p.evaluate(()=>['temp','top','topK'].map(id=>$(id).valueAsNumber));
 const profile=await p.evaluate(()=>{config.profiles['lm-lan'].host='192.168.10.52';return config.profiles});
 const [q2,q4,g]=['qwen3.5-2b','qwen3.5-4b','gemma-4-e4b-uncensored-hauhaucs-aggressive'];
 const lfm='LiquidAI/LFM3-1.7B-Q4_K_M.gguf';
 const sample='lfm3-1.7b-uncensored';
 const models=[sample,g,q4,q2];
 let mode='';
 const actions=[];
 let busy=false;
 let current='',instance='',ctx=0;
 await p.route('**/verify',r=>{
  const a=r.request().postDataJSON();
  if((a.endpoint||current)==='strata')return r.continue();
  current=a.endpoint||current;
  return r.fulfill({json:{models,port:1234,host:profile[current].host,endpoint:current,profiles:profile,model:a.model||q2,instances:instance?{instance}: {},
   contexts:instance?{[instance]:ctx}:{},live:instance?[instance]:[],reasoning:Object.fromEntries(models.map(m=>[m,['on','off']]))}});
 });
 await p.route('**/model-action',async r=>{
  const a=r.request().postDataJSON();actions.push(a);
  if(a.action==='prepare'&&a.loadNow){
   const state=await p.evaluate(()=>[$('chooseModel').getAttribute('aria-busy'),$('connection').disabled,$('send').disabled,$('model').value]);
   if(state[0]!=='true'||!state[1]||!state[2])return r.fulfill({json:{error:'busy state missing'}});
   if(actions.length===1){
    await p.locator('#chatLoading').waitFor({state:'visible'});
    assert.match(await p.innerText('#chatLoading'),/モデルを読み込み中/);
    assert.equal(await p.isVisible('#welcome'),false);
    await snap('model-loading');
   }
   if(mode==='cancel')return r.fulfill({json:{confirm:[[current,instance,'instance']]}});
   if(mode==='error')return r.fulfill({json:{error:'読み込み失敗'}});
   instance=mode==='missing'?'':a.model;ctx=a.options.context_length||4096;
  }
  if(a.action==='load'){
   busy=await p.evaluate(()=>$('lmLoad').getAttribute('aria-busy')==='true'&&$('lmLoad').disabled&&$('lmReset').disabled);
   instance=a.model;ctx=a.options.context_length;
  }
  if(a.action==='unload'){
   if(!a.approved)return r.fulfill({json:{confirm:[[current,a.model,a.instance]]}});
   instance='';
  }
  return r.fulfill({json:{done:true}});
 });
 await settings();assert.deepEqual(await values(),[.7,.8,20]);
 assert.equal(await p.inputValue('#preset'),'auto');
 await p.selectOption('#configEffort','medium');assert.deepEqual(await values(),[1,.95,20]);
 await p.selectOption('#configEffort','none');await save();
 await click('#connection');await p.locator('#serverList button').nth(2).click();
 await p.waitForFunction(()=>config.endpoint==='lm-lan'&&!changingServer);
 await settings();assert.deepEqual(await values(),[1,1,20]);
 await p.fill('#temp','0.42');await p.fill('#top','0.75');await p.fill('#topK','31');
 assert.equal(await p.inputValue('#preset'),'');
 await goSettings('presets');await p.fill('#configName','手動テスト');await click('#configSave');
 assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('chat.configPresets.v1'))[0].settings.topK),31);
 await goSettings('chat');await p.uncheck('#autoName');await save();
 const choose=async id=>{
  await click('#chooseModel');
  await p.locator('#quickModels .menuChoice').nth(models.indexOf(id)).click();
  await p.waitForFunction(()=>!switching);
  assert.equal(await p.isVisible('#chatLoading'),false);
 };
 const select=async id=>{
  await choose(id);
  assert.equal(await p.inputValue('#model'),id);
  assert.equal(instance,id);
  assert.equal(await p.evaluate(()=>localStorage.getItem(modelKey())),id);
  assert.equal(await p.textContent('#chooseModel small'),'使用中');
 };
 assert.equal(actions.length,0);
 await select(q2);assert.equal(actions.length,1);
 await select(q2);assert.equal(actions.length,1);
 await select(sample);
 if(process.env.UPDATE_MODEL_DOCS){
  await p.setViewportSize({width:1280,height:900});
  await settings();
  const shot=tag=>p.locator('#settings').screenshot({path:'docs/images/'+tag+'.png',animations:'disabled'});
  await p.mouse.move(2,2);
  await shot('model-defaults');
  await goSettings('voice');await p.fill('#prefQuery','アンロード');
  await p.waitForSelector('#prefResults button');
  assert.match(await p.innerText('#prefResults'),/接続先・モデルの切り替え時に自動解放/);
  await shot('settings-search');
  await click('#prefResults button');assert.ok(await p.isVisible('#exclusive'));
  await click('#settings [data-close]');
  await p.setViewportSize({width:1280,height:800});
 }
 const originalSize=p.viewportSize();
 const label=await p.textContent('#modelLabel');
 await click('#avatarToggle');
 for(const [width,size] of [[1920,131],[1920,300],[1440,131],[1280,131],[1024,300],[780,131],[480,131]]){
  await p.setViewportSize({width,height:900});
  await p.evaluate(size=>{
   $('modelLabel').textContent='Gemma 4 E4B · Uncensored · HauhauCS Aggressive';
   opts.avatarSize=size;avatar.sync();
  },size);
  await p.waitForFunction(()=>{
   const a=$('bodySprite').getBoundingClientRect(),v=$('viewport').getBoundingClientRect();
   return a.width>0&&Math.abs(a.left+a.width/2-v.left-v.width/2)<1&&a.bottom<=v.top+1&&a.top>=document.querySelector('header').getBoundingClientRect().bottom;
  });
 }
 await click('#avatarToggle');
 await p.evaluate(label=>{$('modelLabel').textContent=label;opts.avatarSize=131},label);
 await p.setViewportSize(originalSize);
 await click('#chooseModel');
 const menu=p.locator('#modelMenu');
 assert.match(await menu.innerText(),/LFM3 1\.7B/);
 assert.match(await menu.innerText(),/Gemma 4 E4B/);
 await menu.screenshot({path:dir+'/quick-models.png',animations:'disabled'});
 await p.keyboard.press('Escape');
 models.push('other',lfm);
 for(const failure of ['cancel','error','missing']){
  mode=failure;
  if(mode==='cancel')p.once('dialog',d=>d.dismiss());
  await choose(q4);
  assert.equal(await p.inputValue('#model'),sample);
  assert.equal(await p.evaluate(()=>localStorage.getItem(modelKey())),sample);
  assert.match(await p.textContent('#notice'),failure==='cancel'?/キャンセル/:/切り替えられません/);
  assert.equal(await p.textContent('#chooseModel small'),failure==='missing'?'未読み込み':'使用中');
 }
 mode='';
 assert.equal(await p.locator('.assistant').count(),0);
 console.log('PASS quick switch, active reuse, cancel, failed load and missing instance');
 for(const [m,v] of [[q4,[.7,.8,20]],[g,[1,.95,64]],['other',[.7,.9,0]],[q2,[.42,.75,31]]]){
  await select(m);await settings();assert.deepEqual(await values(),v);
  if(m===g){await goSettings('model');await p.locator('#temp').scrollIntoViewIfNeeded();await snap('auto')}
  await save();
 }
 const requests=[];
 await p.route('**/chat',r=>{requests.push(r.request().postDataJSON());return r.fulfill({body:'{"text":"確認"}\n{"done":true}\n'})});
 await p.fill('#prompt','確認');await click('#send');await p.waitForFunction(()=>!job&&document.querySelector('.assistant')).catch(async e=>{console.log(actions,requests.length,await p.evaluate(()=>[!!job,switching,$('notice').textContent,$('prompt').value,$('model').value,$('send').disabled]));throw e});
 assert.deepEqual([requests[0].temperature,requests[0].top_p,requests[0].top_k],[.42,.75,31]);
 const open=async()=>{await click('#chooseModel');await click('#modelSettings');await p.waitForFunction(()=>!$('model').disabled)};
 instance=''; // Simulate a server-side idle unload.
 await open();
 assert.equal(await p.textContent('#lmLoad'),'モデルを読み込む');
 await p.selectOption('#lmContext','16384');await p.selectOption('#lmKV','off');
 await click('#lmLoad');await p.waitForFunction(()=>!switching&&!$('reloadModels').disabled&&$('residents').querySelector('button'));
 assert.equal(busy,true);assert.equal(actions.at(-1).options.offload_kv_cache_to_gpu,false);
 assert.equal(await p.textContent('#lmLoad'),'モデルを再読み込み');await snap('load');
 await p.setViewportSize({width:390,height:800});await snap('load-small');
 assert.ok(await p.evaluate(()=>$('picker').scrollWidth<=$('picker').clientWidth+1));
 await click('#lmReset');
 assert.deepEqual(await p.evaluate(()=>readLoadSettings()),{context_length:8192,eval_batch_size:512});
 assert.equal(await p.evaluate(()=>storedLoad($('model').value).context_length),16384);
 p.once('dialog',d=>d.dismiss());await click('#residents button');await p.waitForFunction(()=>!switching&&!$('reloadModels').disabled);
 assert.equal(instance,q2);assert.equal(await p.inputValue('#lmContext'),'8192');
 p.once('dialog',d=>d.accept());await click('#residents button');await p.waitForFunction(()=>!switching&&!$('reloadModels').disabled);
 assert.equal(instance,'');assert.equal(await p.textContent('#lmLoad'),'モデルを読み込む');
 assert.equal(await p.inputValue('#lmContext'),'16384');await click('#picker .primary');
 await select(q2);assert.equal(actions.at(-1).options.context_length,16384);
 await settings();assert.deepEqual(await values(),[.42,.75,31]);
 await p.selectOption('#preset','auto');assert.deepEqual(await values(),[1,1,20]);await snap('settings-small');
 assert.ok(await p.evaluate(()=>$('params').querySelector('.fields').scrollWidth<=$('params').querySelector('.fields').clientWidth+1));
 await save();
 await p.setViewportSize({width:1280,height:800});
 await select(lfm);await settings();
 assert.deepEqual(await values(),[.1,1,50]);
 assert.match(await p.textContent('#samplingHint'),/1\.1/);
 await p.locator('#restoreSampling').scrollIntoViewIfNeeded();await snap('lfm3');
 const matrix=[
  ['lfm3-1.7b',.1,1,50],['LiquidAI/LFM2.5-1.2B-Instruct',.1,1,50],
  ['lfm3-1.7b-base',.7,.9,0],['lfm3-1.7b0',.7,.9,0],['LFM3-1.7B-Audio',.7,.9,0],
  ['Qwen3-8B',.7,.8,20],['Qwen3-30B-A3B-Thinking-2507',.6,.95,20],
  ['Qwen3-VL-8B',.7,.9,0],['qwen3.8-27b',.7,.8,20],['Qwen3.5-35B-A3B',.7,.8,20],
  ['Qwen3.5-0.8B',1,1,20],['qwen3.5-9b',.7,.8,20],['Qwen4-35B-A3B',.7,.8,20],
  ['gemma-4-12b',1,.95,64],['Qwen3-Coder-30B-A3B',.7,.9,0]];
 for(const [name,...expected] of matrix)
  assert.deepEqual(await p.evaluate(n=>{const r=modelSampling(n,'none');return [r.temp,r.top,r.topK]},name),expected,name);
 await save();
 const checkRequest=async expected=>{
  const count=requests.length;
  await p.fill('#prompt','送信テスト');
  await Promise.all([p.waitForResponse('**/chat',{timeout:7000}),click('#send')]);
  await p.waitForFunction(()=>!job);
  assert.equal(requests.length,count+1);
  const a=requests.at(-1);assert.equal(a.model,lfm);
  assert.deepEqual([a.temperature,a.top_p,a.top_k,a.repeat_penalty],expected);
 };
 await checkRequest([.1,1,50,1.1]);
 await settings();await p.fill('#temp','0.37');await save();await checkRequest([.37,1,50,undefined]);
 await settings();
 const keep=()=>p.evaluate(()=>['userName','system','ttsCharacter'].map(id=>$(id).value));
 const before=await keep();
 await p.selectOption('#configEffort','medium');await p.selectOption('#limit','custom');await p.fill('#customLimit','1234');
 await click('#restoreAuto');assert.deepEqual(await values(),[.1,1,50]);
 assert.equal(await p.inputValue('#customLimit'),'1234');assert.equal(await p.inputValue('#configEffort'),'medium');
 await click('#restoreSampling');assert.deepEqual(await values(),[.7,.9,0]);
 assert.equal(await p.inputValue('#limit'),'0');assert.equal(await p.inputValue('#configEffort'),'none');
 assert.deepEqual(await keep(),before);await save();await checkRequest([.7,.9,0,undefined]);
 await select(q2);await settings();assert.deepEqual(await values(),[1,1,20]);await save();
 await select(lfm);await settings();assert.deepEqual(await values(),[.7,.9,0]);await click('#restoreAuto');await save();
 await checkRequest([.1,1,50,1.1]);
 // Simulate two services on one machine. Inspect the request order from the real header.
 const sameHost='192.168.10.52';
 const servers=await p.evaluate(host=>{
  config.paired=true;opts.exclusive=true;
  Object.assign(config.profiles.strata,{host,hasKey:true,port:47832});
  Object.assign(config.profiles['lm-lan'],{host,port:1234});
  config.host=host;
  return config.profiles;
 },sameHost);
 const sequence=[];
 let loaded='lm-lan';
 await p.unroute('**/verify');
 await p.unroute('**/model-action');
 await p.route('**/verify',r=>{
  const a=r.request().postDataJSON(),name=a.endpoint;
  sequence.push([a.save?'save':'preview',name]);
  const id=name==='strata'?'qwen4-35b-a3b-compact':lfm;
  const ready=loaded===name;
  return r.fulfill({json:{endpoint:name,profiles:servers,...servers[name],paired:true,
   models:ready||name!=='strata'?[id]:[],model:ready||name!=='strata'?id:'',
   live:ready?[id]:[],instances:ready?{[id]:id}:{},contexts:{}}});
 });
 await p.route('**/model-action',r=>{
  const a=r.request().postDataJSON();
  sequence.push([a.action,a.from,a.endpoint,a.exclusive]);
  loaded=a.endpoint;
  return r.fulfill({json:{done:true}});
 });
 const pick=async index=>{
  await click('#connection');await p.locator('#serverList button').nth(index).click();
  await p.waitForFunction(()=>!changingServer);
 };
 for(const [index,from,to] of [[0,'lm-lan','strata'],[2,'strata','lm-lan']]){
  sequence.length=0;
  await pick(index);
  assert.deepEqual(sequence,[['preview',to],['prepare',from,to,true],['save',to]]);
  assert.equal(await p.evaluate(()=>config.endpoint),to);
 }
 await settings();await p.uncheck('#exclusive');await save();
 sequence.length=0;await pick(0);
 assert.deepEqual(sequence,[['save','strata']]);
 assert.equal(loaded,'lm-lan');
 // Departing from this PC must not require pairing or unload anything on the LAN.
 await p.unroute('**/verify');await p.unroute('**/model-action');
 let failNext=false,releaseError=false;
 await p.route('**/verify',r=>{
  const a=r.request().postDataJSON(),name=a.endpoint;
  sequence.push([a.save?'save':'preview',name]);
  if(failNext)return r.fulfill({json:{error:'offline'}});
  const leftLocal=loaded==='lm-local'&&name!==loaded;
  if(a.save)loaded=name;
  return r.fulfill({json:{endpoint:name,profiles:servers,...servers[name],paired:false,leftLocal,
   models:[q4],model:q4,live:[q4],instances:{only:q4},contexts:{}}});
 });
 await p.route('**/model-action',r=>{
  const a=r.request().postDataJSON();
  sequence.push([a.action,a.endpoint,a.host,a.model,a.to]);
  return r.fulfill({json:releaseError?{error:'local busy'}:{done:true,released:true}});
 });
 await pick(1);sequence.length=0;
 await pick(2);assert.deepEqual(sequence,[['save','lm-lan']]);
 await pick(1);await settings();await p.check('#exclusive');await save();
 sequence.length=0;failNext=true;await pick(2);failNext=false;
 assert.deepEqual(sequence,[['save','lm-lan']]);
 assert.equal(await p.evaluate(()=>config.endpoint),'lm-local');
 sequence.length=0;await pick(2);
 assert.deepEqual(sequence,[['save','lm-lan'],['leave-local','lm-local','127.0.0.1',q4,'lm-lan']]);
 assert.match(await p.innerText('#notice'),/解放しました/);
 await pick(1);sequence.length=0;releaseError=true;
 await click('#connection');await click('#editConnection');await p.selectOption('#endpoint','strata');
 await click('#check');await p.waitForFunction(()=>!$('saveKey').disabled);
 assert.deepEqual(sequence,[['preview','strata']]);
 await click('#saveKey');await p.waitForFunction(()=>!$('network').open);
 assert.deepEqual(sequence.slice(1),[['save','strata'],['leave-local','lm-local','127.0.0.1',q4,'strata']]);
 assert.equal(await p.evaluate(()=>config.endpoint),'strata');
 assert.match(await p.innerText('#notice'),/local busy/);
 console.log('PASS local exit on header and settings switches, failed login, release error and disabled mode');
 console.log('PASS header switch in both directions, preview before release, disabled mode');
 console.log('PASS 15 model IDs, LM auto/manual/default request fields, per-model restore, load settings, cancellation, unload and narrow layout');
};
