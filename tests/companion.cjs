const assert=require('node:assert/strict'),fs=require('node:fs');
module.exports=async(p,click,save,go,feed)=>{
 const folder='tests/results/companion-ui';fs.mkdirSync(folder,{recursive:true});
 const shot=async tag=>p.screenshot({path:folder+'/'+tag+'.png'});
 p.setDefaultTimeout(7500);
 const prefs=async()=>{await click('#prefs');await go('avatar')};
 const stage=async k=>p.waitForFunction(k=>!$('petBadge').hidden&&$('petBadge').dataset.state===k,k).catch(async e=>{console.log('missing',k,await p.evaluate(()=>[$('petBadge').dataset.state,$('voiceTalkState').textContent,$('talkLog').textContent,$('notice').textContent]));throw e});
 const wait=ms=>new Promise(ok=>setTimeout(ok,ms));
 const wav=fs.readFileSync(process.env.TEST_SPEECH_WAV).subarray(0,25644);
 wav.writeUInt32LE(wav.length-8,4);const offset=wav.indexOf('data')+4;wav.writeUInt32LE(wav.length-offset-4,offset);
 let question='喫茶店は月舟です。',delay=450,fail=false;
 const req=[],voices=[],reports=[];
 const body=xs=>xs.concat({done:true}).map(x=>JSON.stringify(x)+'\n').join('');
 await p.route('**/asr-warm',r=>r.fulfill({json:{ready:true}}));
 await p.route('**/audio',async r=>{await wait(480);await r.fulfill({json:{text:question}})});
 await p.route('**/tts',async r=>{
  voices.push(r.request().postDataJSON());await wait(480);await r.fulfill({body:body([{wav:wav.toString('base64')}])});
 });
 await p.route('**/chat',async r=>{
  const q=r.request().postDataJSON();
  if(q.messages[0].content.includes('次のJSONは会話記録')){
   reports.push(q);if(reports.length===2)return r.continue();await r.fulfill({body:body([{text:'話した内容　桜の開花\n決まったこと　なし'}])});return;
  }
  req.push(q);await wait(delay);
  const xs=q.web?[{web:{provider:'テスト',time:'2026-12-20T03:00',sources:[{url:'https://example.org/',title:'テスト用資料'}]}}]:[];
  await r.fulfill({body:body(fail?[{error:'テスト用エラー'}]:[...xs,{text:q.web?'例年は春に開花します。':'月舟は駅前です。'}])});
 });
 await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value);
 const defaults=await p.evaluate(()=>[opts.showActivity,opts.showContext,opts.reactions,opts.roleMode,opts.recapMode]);
 assert.deepEqual(defaults,[true,true,'normal','off','brief']);
 await prefs();await p.selectOption('#roleMode','custom');
 await p.selectOption('#roleVoice','little');await p.selectOption('#roleChoice','research');
 await p.locator('#roleHint').scrollIntoViewIfNeeded();await shot('settings');
 await p.setViewportSize({width:360,height:650});
 await p.locator('#roleHint').scrollIntoViewIfNeeded();await shot('settings-narrow');
 assert(await p.evaluate(()=>$('prefBody').scrollWidth===$('prefBody').clientWidth));
 await p.setViewportSize({width:1280,height:800});await save();
 await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value);
 assert.equal(await p.evaluate(()=>opts.roleAssignments.little),'research');
 const count=await p.evaluate(()=>{
  let n=0;
  for(const id of featuredVoices)for(const mode of ['direct','fixed'])for(const ending of ['',...Object.keys(endings)])for(const tone of [true,false]){
   const o={...opts,ttsCharacter:id,ttsTone:tone,ttsMode:mode,ttsEnding:ending,roleMode:'off'};
   const baseline=voiceProfile(o);
   if(duties.instruction(o))throw Error('off');
   for(const policy of ['auto','custom']){
    const next={...o,roleMode:policy},a=voiceProfile(next);
    if(!duties.instruction(next)||JSON.stringify(a)!==JSON.stringify(baseline)||readingText('おはようございます。',a)!==readingText('おはようございます。',baseline))throw Error(id+ending+policy);
    n++;
   }
  }
  return n;
 }); console.log('role / voice / output matrix',count);
 await prefs();await p.selectOption('#roleMode','off');await p.click('#settings [data-close]');await p.waitForFunction(()=>!$('settings').open);
 assert.equal(await p.evaluate(()=>opts.roleMode),'custom');
 const start=async()=>{await click('#voiceTalk');await p.waitForFunction(()=>window.feed&&$('voiceTalk').dataset.phase==='listening');await stage('listen')};
 const say=async()=>{await feed(720,.16);await stage('hear');
  if(await p.evaluate(()=>opts.avatarStyle!=='full'&&opts.reactions==='normal'&&!$('chatPet').hidden)){
   await p.waitForSelector('canvas[data-pose=listen]');await shot('listen');
  }await feed(360);await stage('pause');await feed(1280);await stage('asr')};
 const listen=async()=>{await stage('speak');await stage('listen')};
 await start();await p.selectOption('#talkVoice','little');
 await click('#talkMute');await stage('mute');await click('#talkMute');
 await say();await stage('waiting');await stage('prepare');await listen();
 assert.match(await p.locator('#talkVoice option:checked').textContent(),/ヒナ.*調査・検討/);
 assert.match(req[0].messages[0].content,/根拠と推測/);assert.match(req[0].messages[0].content,/にゃー/);assert.match(voices[0].text,/にゃー/);
 await p.selectOption('#talkVoice','maid');question='それはどこ？';delay=900;
 await say();await stage('waiting');await shot('round');
 assert(await p.isVisible('#petContext'));await listen();
 assert.doesNotMatch(req.at(-1).messages[0].content,/にゃー/);
 await click('.contextLink');assert.match(await p.innerText('#reportBody'),/月舟/);
 assert.equal(await p.evaluate(()=>JSON.stringify(current.messages).includes('【会話の参考抜粋')),false);
 await shot('context');await click('#reportActions button');
 assert.equal(await p.evaluate(()=>pendingTopic(current)),true);
 await click('#talkDetails');await p.selectOption('#talkSprite','full');
 await click('#web');question='桜の開花を検索して';await say();await stage('search');await shot('full');
 assert.doesNotMatch(JSON.stringify(req.at(-1).messages),/月舟/);await listen();
 assert.equal(await p.locator('.contextLink').count(),1);
 await click('#voiceTalk');assert.match(await p.innerText('#talkCounts'),/3往復.*検索 1回/);
 assert.equal(reports.length,0);await shot('result');
 await click('#makeRecap');await p.waitForSelector('#talkReport[open]');
 assert.equal(reports.length,1);assert.equal(JSON.parse(reports[0].messages[1].content).length,1);
 assert.doesNotMatch(JSON.stringify(reports[0]),/にゃー|月舟|声の名前/);
 assert(!reports[0].web);assert.equal(voices.length,3);
 const file=p.waitForEvent('download');await click('#reportActions button:last-child');const out=await file;
 assert.match(out.suggestedFilename(),/\.md$/);assert.match(fs.readFileSync(await out.path(),'utf8'),/桜の開花/);
 await click('#talkReport [data-close]');await click('#closeResult');await click('#web');
 await prefs();await p.selectOption('#recapMode','auto');await p.selectOption('#roleMode','auto');
 await p.selectOption('#reactions','off');await p.uncheck('#showActivity');await p.uncheck('#showContext');await save();
 await startWithoutBadge();
 async function startWithoutBadge(){await click('#voiceTalk');await p.waitForFunction(()=>window.feed&&$('voiceTalk').dataset.phase==='listening')}
 assert(!await p.isVisible('#petBadge'));assert.equal(await p.locator('.contextLink').count(),0);
 question='それについて詳しく';delay=0;await feed(720,.16);await feed(1600);
 await p.waitForFunction(()=>speech?.audio.currentTime>0);await p.waitForFunction(()=>!job&&!speech&&$('voiceTalk').dataset.phase==='listening');
 await click('#voiceTalk');await p.waitForFunction(()=>$('makeRecap').textContent==='まとめを見る');assert.equal(reports.length,2);
 await click('#makeRecap');await p.waitForSelector('#talkReport[open]');
 assert.match(await p.innerText('#reportBody'),/回答の前半と後半/);
 assert.equal(await p.locator('#reportBody img').count(),0);
 await click('#talkReport [data-close]');
 await prefs();await go('chat');await p.selectOption('#turns','0');await save();
 await startWithoutBadge();await feed(720,.16);await feed(1600);
 await p.waitForFunction(()=>speech?.audio.currentTime>0);await p.waitForFunction(()=>!job&&!speech&&$('voiceTalk').dataset.phase==='listening');
 await click('#voiceTalk');assert.equal(reports.length,2);assert(!await p.isVisible('#makeRecap'));
 assert.equal(req.at(-1).messages.at(-1).content,question);
 assert.equal(req.at(-1).messages.filter(m=>m.role==='user').length,1);
 await prefs();await p.selectOption('#recapMode','off');await p.check('#showActivity');await p.selectOption('#reactions','normal');await save();
 await start();await click('#voiceTalk');assert(!await p.isVisible('#talkResult'));
 await click('#avatarToggle');await p.evaluate(()=>{opts.autoName=false;window.endLoading=chatLoading('モデルを読み込み中')});
 await stage('load');await p.evaluate(()=>window.endLoading());assert(!await p.isVisible('#petBadge'));
 await click('#web');delay=17000;
 await p.fill('#prompt','https://example.org/');await p.press('#prompt','Enter');await stage('url');await p.waitForSelector('canvas[data-pose=read]');await shot('book');
 await p.waitForSelector('#petSeconds',{timeout:10000});assert(!await p.isVisible('#petCancel'));
 await p.waitForSelector('#petCancel',{timeout:11500});await shot('long');
 await click('#petCancel');await p.waitForFunction(()=>!job&&$('petBadge').hidden);
 await click('#web');delay=30;fail=true;
 await p.fill('#prompt','テスト');await p.press('#prompt','Enter');await stage('error');
 assert.doesNotMatch(req.at(-1).messages[0].content,/回答の参考方針/);
 assert.equal(reports.length,2);assert.equal(voices.length,5);
 console.log('PASS chip, roles, reference, reset, brief, Markdown, auto, off, URL, timeout, abort, error');
};
