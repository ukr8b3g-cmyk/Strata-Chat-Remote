const assert=require('node:assert/strict'),fs=require('node:fs');
module.exports=async(p,click,save)=>{
 const dir='tests/results/recall/';
 p.setDefaultTimeout(8000);
 const art=[],chat=[],url='data:image/webp;base64,'+fs.readFileSync('docs/images/stamps/hello.webp').toString('base64');
 p.on('request',r=>{if(r.url().endsWith('/chat'))chat.push(r.postDataJSON())});
 p.on('dialog',d=>d.accept());
 await p.route('**/art',r=>{
  const x=r.request().postDataJSON();art.push(x);
  return r.fulfill({body:JSON.stringify({done:true,url,art:{...x,engine:'Anima',seed:38,prompt:'white cat',method:'test',drawing:1,conversion:.1}})+'\n'});
 });
 await p.waitForFunction(()=>config?.saved&&$('model').value);
 await click('#prefs');await click('[aria-controls="pref-memory"]');
 assert.equal(await p.inputValue('#memoryMode'),'off');
 await p.selectOption('#memoryMode','manual');await save();
 await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value);
 const sendText=t=>p.evaluate(async t=>{opts.autoName=false;opts.autoReadText=false;input(t);await send()},t);
 await sendText('メインPCのグラボはRTX 4060。覚えておいて');
 assert.equal(chat.length,0);
 await click('#memoryOpen');await p.waitForSelector('#memRows section');
 assert.match(await p.innerText('#memRows'),/4060/);
 assert.equal(await p.evaluate(()=>memoryUI.spec('GPUは？')),undefined);
 await click('#memRows button:has-text("編集")');await p.fill('#memBody','メインPCのGPUはRTX 5060です');await p.check('#memPin');
 await click('#memForm .primary');await p.waitForFunction(()=>$('memRows').innerText.includes('5060'));
 await p.screenshot({path:dir+'manage-phase2.png'});await click('#memPrefs');await p.check('#memRemote');await save();
 await sendText('このPCのグラボの型番は？');
 assert.ok(chat.at(-1).recall?.remote);assert(!JSON.stringify(chat.at(-1)).includes('5060'));
 await p.waitForFunction(()=>current?.messages.at(-1)?.memoryIds?.length===1);
 await click('#messages button:has-text("記憶 1")');await p.waitForFunction(()=>$('memInfo').innerText.includes('参照'));
 await p.check('#memPrivate');await p.waitForFunction(()=>current.memoryPrivate);
 await click('#memClose');await sendText('グラボの型番は？');assert(!chat.at(-1).recall);
 assert(!JSON.stringify(chat.at(-1)).includes('回答の前半'));
 // Restore the real backup via the settings page, then inspect the next chat request.
 const originalId=await p.evaluate(()=>current.id);
 await click('#prefs');await require('./settings_nav.cjs')(p)('backup');
 const [download]=await Promise.all([p.waitForEvent('download'),click('#historyBackup')]);
 const [picker]=await Promise.all([p.waitForEvent('filechooser'),click('#historyRestore')]);
 await picker.setFiles(await download.path());
 await p.waitForFunction(()=>$('backupStatus').textContent.includes('追加しました'));
 await save();
 const restored=await p.evaluate(()=>{select(chats[0]);return current});
 assert.notEqual(restored.id,originalId);
 assert.ok(restored.memoryPrivate&&restored.messages[1].memoryUsed);
 assert(!restored.messages[1].memoryIds&&!restored.messages[1].memoryRefs);
 assert.equal(await p.locator('#messages button:has-text("記憶 1")').count(),0);
 const sent=chat.length;
 await sendText('続きについて説明してください');
 assert.equal(chat.length,sent+1);
 assert(!chat.at(-1).recall);
 assert(!JSON.stringify(chat.at(-1).messages).includes('このPCのグラボの型番は？'));
 assert(chat.at(-1).messages.some(m=>m.content.includes('グラボの型番は？')));
 await p.evaluate(()=>select(null));await click('#memoryOpen');
 await p.check('#memOnce');await click('#memClose');
 await sendText('このPCのグラボの型番は？');assert(!chat.at(-1).recall);
 assert(await p.evaluate(()=>current.messages.at(-2).memorySkipped&&!memoryUI.once()));
 await sendText('次にこのPCのグラボの型番は？');assert(chat.at(-1).recall?.remote);
 const retryWithPause=async label=>{
  await click('#memoryOpen');await p.check('#memOnce');await click('#memClose');
  const before=chat.length;
  await p.locator('#messages').getByRole('button',{name:label,exact:true}).click();
  await p.waitForFunction(()=>!job&&current.messages.at(-1)?.role==='assistant');
  assert.equal(chat.length,before+1);
  assert(!chat.at(-1).recall);
  assert(await p.evaluate(()=>current.messages.findLast(m=>m.role==='user').memorySkipped&&!memoryUI.once()&&!current.messages.at(-1).memoryIds?.length));
 };
 const beforeRetry=await p.evaluate(()=>current.id);
 await retryWithPause('再生成');
 assert(await p.evaluate(id=>current.id!==id&&!chats.find(c=>c.id===id).messages.at(-2).memorySkipped,beforeRetry));
 // Regenerating the skipped branch again must respect its saved flag.
 const beforeRepeat=chat.length;
 await p.locator('#messages').getByRole('button',{name:'再生成',exact:true}).click();
 await p.waitForFunction(()=>!job);
 assert.equal(chat.length,beforeRepeat+1);
 assert(!chat.at(-1).recall);
 // Restored histories can contain two consecutive replies to the same question.
 await p.evaluate(async()=>{
  const messages=[{role:'user',content:'このPCのグラボの型番は？'},
   {role:'assistant',content:'回答'},{role:'assistant',content:'補足'}];
  const {chats:[restored]}=await api('restore',{format:'strata-history-1',chats:[{title:'連続回答',messages}]});
  select(restored);
 });
 await retryWithPause('再生成');
 assert(await p.evaluate(()=>current.messages[0].memorySkipped&&!current.messages[1].memorySkipped));
 const beforeRestoredRetry=chat.length;
 await p.locator('#messages').getByRole('button',{name:'再生成',exact:true}).click();
 await p.waitForFunction(()=>!job);
 assert.equal(chat.length,beforeRestoredRetry+1);
 assert(!chat.at(-1).recall);
 await p.evaluate(async()=>{
  const c={id:crypto.randomUUID(),title:'再送',messages:[{role:'user',content:'このPCのグラボの型番は？'}]};
  await save(c);select(c);
 });
 await retryWithPause('再送');
 assert(await p.evaluate(async()=>(await api('backup')).chats.find(c=>c.id===current.id).messages[0].memorySkipped));
 await sendText('次にこのPCのグラボの型番は？');assert(chat.at(-1).recall?.remote);
 await click('#memoryOpen');await click('#memPrefs');await p.check('#memConfirm');await save();
 await sendText('飼い猫の名前はミミ。覚えておいて');
 await click('#memoryOpen');await p.waitForSelector('#memReview button');
 await p.waitForFunction(()=>$('memInfo').innerText.startsWith('1件'));
 assert(!(await p.innerText('#memRows')).includes('ミミ'));
 await p.screenshot({path:dir+'review.png'});
 await click('#memReview button:has-text("保存")');await p.waitForFunction(()=>$('memRows').innerText.includes('ミミ'));
 await click('#memUndo');await p.waitForFunction(()=>$('memInfo').innerText.includes('取り消し'));
 assert(!(await p.innerText('#memRows')).includes('ミミ'));
 await click('#memClose');await sendText('好きな色は青。覚えておいて');
 await click('#memoryOpen');await click('#memReview button:has-text("見送り")');
 assert(await p.isHidden('#memReview'));
 await click('#memClose');
 const idea=()=>p.evaluate(()=>select({id:crypto.randomUUID(),title:'画像',messages:[{role:'user',content:'画像の案を出して'},{role:'assistant',model:'A',artDialogue:'suggest',content:'「水色の猫」と「白い犬」はどうですか？'}]}));
 await idea();await sendText('それを生成して');assert.equal(art.length,0);
 await p.waitForSelector('#focusPick');await p.selectOption('#focusPick','1');
 await sendText('それを生成して');assert.equal(art.at(-1)?.source,'白い犬');
 await p.waitForFunction(()=>current.messages.at(-1).images?.length===1);
 await sendText('背景だけを夜にして');assert.equal(art.at(-1).base,'white cat');
 let song;
 await p.route('**/sing',r=>{song=r.request().postDataJSON();return r.fulfill({body:'{"error":"isolated song fixture"}\n'})});
 await sendText('この画像に合う曲を作って');assert.match(song.context,/絵の題材 white cat/);
 await sendText('もう一枚');assert.equal(art.at(-1).exact,'white cat');assert.equal(art.at(-1).seed,null);
 await idea();await click('#focusDrop');
 assert.equal(await p.evaluate(()=>!!artUI.request('それを生成して',current.messages)?.source),false);
 await p.evaluate(()=>{opts.memArt=true;opts.memSong=true});
 const skip=async()=>{await click('#memoryOpen');await p.check('#memOnce');await click('#memClose')};
 await skip();await sendText('赤い鳥を描いて');assert.equal(art.at(-1).source,'赤い鳥');
 assert(!art.at(-1).recall);assert(!await p.evaluate(()=>memoryUI.once()));
 await p.evaluate(()=>select(null));await sendText('白い花を描いて');assert(art.at(-1).recall?.art);
 await skip();song=null;await sendText('この画像に合う曲を作って');assert(song&&!song.recall);
 assert(!await p.evaluate(()=>memoryUI.once()));
 song=null;await sendText('この画像に合う曲を作って');assert(song?.recall?.song);
 await p.evaluate(()=>{select(null);opts.memoryMode='auto';opts.memRemote=false});
 await click('#memoryOpen');await p.check('#memOnce');await click('#memClose');
 await sendText('私の趣味は油絵です。');await p.evaluate(()=>memoryUI.flush());
 await click('#memoryOpen');await p.waitForFunction(()=>$('memInfo').innerText.startsWith('1件'));
 assert(await p.isHidden('#memReview'));await click('#memClose');
 await sendText('私の趣味は水彩画です。');await p.evaluate(()=>memoryUI.flush());
 await click('#memoryOpen');await p.waitForSelector('#memReview button');
 assert.match(await p.innerText('#memReview'),/水彩画/);assert(!/油絵/.test(await p.innerText('#memReview')));
 await click('#memReview button:has-text("保存")');await p.waitForFunction(()=>$('memRows').innerText.includes('水彩画'));
 await click('#memClose');
 await click('#memoryOpen');await p.waitForFunction(()=>$('memRows').innerText.includes('水彩画'));
 await p.setViewportSize({width:600,height:700});
 await p.screenshot({path:dir+'narrow-phase2.png'});
 assert(await p.evaluate(()=>$('memoryDialog').scrollWidth<=$('memoryDialog').clientWidth+1));
 await click('#memWipe');await p.waitForFunction(()=>$('memInfo').innerText.startsWith('0件'));
 await checkMemoryDates(p);
 await click('#memClose');
 await checkPrivacySave(p);
 await checkDeleteRetry(p);
 console.log('PASS memory controls, reload, save & edit, remote gate, real SQLite + mock Strata, one-turn pause, review, reject, undo, private chat, choice, edit, repeat, dismiss, auto, wipe, narrow');
};

async function checkMemoryDates(p){
 const noon=new Date();noon.setDate(noon.getDate()-1);noon.setHours(12,0,0,0);
 const updated=noon.getTime()/1000,created=updated-86400,expires=updated+7*86400;
 const item={body:'次回の会議は火曜日に決定',category:'決定事項',scope:'*',created,updated,expires};
 const [chooser]=await Promise.all([p.waitForEvent('filechooser'),p.click('#memRestore')]);
 await chooser.setFiles({name:'Strata-memory.json',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({format:'strata-memory-1',items:[item]}))});
 await p.waitForFunction(()=>$('memInfo').textContent.includes('追加 1件'));
 const counts=await p.evaluate(()=>Promise.all(['yesterday','today'].map(async decisionDay=>
  (await api('memory',{action:'list',decisionDay})).count)));
 assert.deepEqual(counts,[1,0]);
 const [download]=await Promise.all([p.waitForEvent('download'),p.click('#memBackup')]);
 const copy=JSON.parse(fs.readFileSync(await download.path(),'utf8')).items[0];
 assert.deepEqual([copy.created,copy.updated,copy.expires],[created,updated,expires]);
 await p.click('#memWipe');
 await p.waitForFunction(()=>$('memInfo').innerText.startsWith('0件'));
}

async function checkPrivacySave(p){
 const batches=[];
 const assist=route=>{
  batches.push(route.request().postDataJSON().items.map(item=>item.chat));
  return route.fulfill({json:{items:[]}});
 };
 await p.route('**/memory-assist',assist);
 await p.evaluate(async()=>{
  memoryUI.cancel(true);
  Object.assign(opts,{memoryMode:'auto',memRemote:true});
  for(const id of ['privacy-other','privacy-target']){
   const c={id,title:id,memoryPrivate:false,messages:[{role:'user',content:'私は紅茶が好きです。'},{role:'assistant',content:'はい'}]};
   await save(c);
   select(c);
   memoryUI.observe(c,c.messages[0].content);
  }
 });
 await p.click('#memoryOpen');
 await p.waitForFunction(()=>$('memInfo').textContent.includes('MiB'));
 const state=()=>p.evaluate(()=>[$('memPrivate').checked,current.memoryPrivate,!!memoryUI.spec('確認'),$('memoryOpen').textContent]);
 const persisted=()=>p.evaluate(async()=>(await api('init')).chats.find(c=>c.id==='privacy-target').memoryPrivate);
 // A response can arrive after another save has been requested for this chat.
 async function overlap(fail){
  let notify,release;
  const started=new Promise(resolve=>{notify=resolve});
  const gate=new Promise(resolve=>{release=resolve});
  await p.route('**/save',async route=>{
   const response=fail?null:await route.fetch();
   notify();await gate;
   await route.fulfill(fail?{json:{error:'privacy-save-failed'}}:{response});
  },{times:1});
  try{
   await p.click('#memPrivate');await started;
   await p.evaluate(()=>{window.testAutosave=save(current)});
  }finally{release()}
  await p.evaluate(()=>window.testAutosave);
 }
 await overlap(true);
 await p.waitForFunction(()=>$('memInfo').textContent.includes('privacy-save-failed')&&!$('memPrivate').disabled);
 assert.deepEqual(await state(),[false,false,true,'記憶']);
 assert.equal(await persisted(),false);
 await p.evaluate(()=>memoryUI.flush());
 assert.deepEqual(batches,[['privacy-other','privacy-target']]);
 await p.evaluate(()=>{
  for(const c of chats.filter(c=>c.id.startsWith('privacy-')))memoryUI.observe(c,c.messages[0].content);
 });
 await p.check('#memPrivate');
 await p.waitForFunction(()=>$('memoryOpen').textContent==='記憶 休止');
 assert.equal(await persisted(),true);
 await p.evaluate(()=>memoryUI.flush());
 assert.deepEqual(batches[1],['privacy-other']);
 let release;
 const gate=new Promise(resolve=>{release=resolve});
 await p.route('**/save',async route=>{
  await gate;
  await route.fulfill({json:{error:'resume-save-failed'}});
 },{times:1});
 await p.uncheck('#memPrivate');
 try{
  assert.ok(await p.isDisabled('#memPrivate'));
  assert.equal(await p.evaluate(()=>memoryUI.spec('確認')),undefined);
 }finally{release()}
 await p.waitForFunction(()=>$('memInfo').textContent.includes('resume-save-failed')&&!$('memPrivate').disabled);
 assert.deepEqual(await state(),[true,true,false,'記憶 休止']);
 assert.equal(await persisted(),true);
 await overlap(false);
 await p.waitForFunction(()=>$('memoryOpen').textContent==='記憶');
 assert.deepEqual(await state(),[false,false,true,'記憶']);
 assert.equal(await persisted(),false);
 await p.click('#memClose');
 await p.unroute('**/memory-assist',assist);
}

async function checkDeleteRetry(p){
 const batches=[];
 await p.route('**/memory-assist',route=>{
  batches.push(route.request().postDataJSON().items.map(item=>item.chat));
  return route.fulfill({json:{items:[]}});
 });
 await p.evaluate(async()=>{
  memoryUI.cancel(true);
  opts.memoryMode='auto';
  for(const id of ['other','target']){
   const chat={id,title:id,messages:[{role:'user',content:'私は犬が好きです。'},{role:'assistant',content:'はい'}]};
   await save(chat);
   memoryUI.observe(chat,chat.messages[0].content);
  }
  document.querySelector('.item button[title="target"]').parentNode.querySelector('button.icon').click();
 });
 let requestId,saveDisabled;
 await p.route('**/delete',async route=>{
  requestId=route.request().postDataJSON().id;
  saveDisabled=await p.isDisabled('#rename .primary');
  await route.fulfill({json:{error:'locked'}});
 },{times:1});
 await p.click('#remove');
 await p.waitForFunction(()=>$('titleStatus').textContent.includes('locked'));
 assert.equal(requestId,'target');
 assert.ok(saveDisabled);
 assert.ok(await p.isEnabled('#rename .primary'));
 await p.evaluate(()=>memoryUI.flush());
 assert.deepEqual(batches,[['other','target']]);
 await p.evaluate(()=>{
  for(const chat of chats.filter(c=>['target','other'].includes(c.id)))memoryUI.observe(chat,chat.messages[0].content);
 });
 let release;
 const gate=new Promise(resolve=>{release=resolve});
 await p.route('**/save',async route=>{await gate;await route.continue()},{times:1});
 await p.evaluate(()=>{window.pendingWrites=Promise.all([save(editing),save(editing)])});
 try{await p.click('#remove')}finally{release()}
 await p.evaluate(()=>window.pendingWrites);
 await p.waitForFunction(()=>!$('manage').open);
 assert.equal(await p.evaluate(async()=>[...chats,...(await api('init')).chats].some(c=>c.id==='target')),false);
 await p.evaluate(()=>memoryUI.flush());
 assert.deepEqual(batches[1],['other']);
}
