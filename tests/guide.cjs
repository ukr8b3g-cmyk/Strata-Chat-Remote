// Documentation captures use a temporary profile, a simulated microphone and sample responses.
const assert=require('node:assert/strict');
module.exports=async(p,click,go,feed)=>{
 const snap=async(name,selector)=>{
  await p.waitForTimeout(320);
  const target=selector?p.locator(selector):p;
  await target.screenshot({path:'build/guide/'+name+'.png',animations:'disabled'});
 };
 await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value);
 await p.setViewportSize({width:1240,height:850});
 await p.route('**/asr-warm',r=>r.fulfill({json:{ready:true}}));
 await p.route('**/tts-status',r=>r.fulfill({json:{phase:'ready',loaded:'cpu_balance',selected:'cpu_balance'}}));
 await p.evaluate(()=>{opts.autoName=false;apply();document.activeElement.blur()});
 await snap('chat-home');
 await click('#prefs');await go('voice');
 await snap('chat-voices','#settings');
 await p.fill('#prefQuery','アンロード');
 await p.waitForSelector('#prefResults:not([hidden])');
 await snap('settings-search','#settings');
 await p.fill('#prefQuery','');
 await go('avatar');
 await p.locator('#recapMode').evaluate(el=>el.scrollIntoView({block:'center'}));
 await snap('avatar-settings','#settings');
 await go('chat');
 await p.locator('#loopSetting').evaluate(el=>el.scrollIntoView({block:'center'}));
 await snap('loop-settings','#settings');
 await click('#settings [data-close]');
 await click('#voiceTalk');
 await p.waitForFunction(()=>window.feed&&$('voiceTalk').dataset.phase==='listening');
 assert.equal(await p.inputValue('#talkVoice'),'miu');
 await snap('talk-compact','#compose');
 await click('#talkDetails');await snap('talk-details','#compose');
 await click('#talkDetails');await feed(800,.16);
 await p.waitForSelector('canvas[data-pose=listen]');
 await snap('avatar-listen','#chatPet');
 await click('#voiceTalk');
 await click('#webLoop');
 await p.evaluate(()=>{
  const url='https://github.com/ukr8b3g-cmyk/Strata-Chat-Remote';
  const web={provider:'Web調査',searches:1,pages:1,confirmedPages:1,reason:'調査終了',
   time:new Date().toISOString(),reference:'example',sources:[{title:'Strata Chat Remote',url,kind:'page',scope:'ページ本文'}]};
  select({id:'guide',title:'音声会話',messages:[
   {role:'user',content:'Strata Chat の音声会話では、何人の声を選べますか？',loopAllowed:true},
   {role:'assistant',content:'ミューやヒナなど、15人の声を選べます。[1]',web}
  ]});
 });
 const panel=p.locator('#messages .references');
 if(!await panel.evaluate(e=>e.open))await panel.locator('summary').click();
 await snap('loop-sources','#messages .assistant');
 await click('#new');await click('#avatarToggle');
 await p.evaluate(()=>{
  const orig=window.fetch;
  window.fetch=(path,args)=>{
   if(path!=='/chat')return orig(path,args);
   const req=JSON.parse(args.body);
   return Promise.resolve(new Response(new ReadableStream({start(ctrl){
    const progress={job:req.job,phase:'fetch',label:'ページを確認中',step:2,limit:3,elapsedMs:600};
    ctrl.enqueue(new TextEncoder().encode(JSON.stringify({agentProgress:progress})+'\n'));
    args.signal.addEventListener('abort',()=>ctrl.error(new DOMException('stop','AbortError')));
   }})));
  };
 });
 await p.fill('#prompt','Strata Chat の音声会話について調べて');await click('#send');
 await p.waitForSelector('canvas[data-pose=read]');
 await snap('avatar-read','#chatPet');
 await p.evaluate(()=>cancelTask(job));
 console.log('PASS guide captures');
};
