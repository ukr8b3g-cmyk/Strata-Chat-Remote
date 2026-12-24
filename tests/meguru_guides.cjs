const assert=require('node:assert/strict');
module.exports=async(p,click,feed,go,save)=>{
 const spoken=[],exits=[],events=[];
 p.setDefaultTimeout(14000);
 p.on('request',r=>{
  if(r.url().endsWith('/tts'))spoken.push(r.postDataJSON().text);
  if(r.url().endsWith('/meguru'))events.push(r.postDataJSON().op);
 });
 await p.route('**/init',async r=>{
  const response=await r.fetch();
  await r.fulfill({response,json:{...await response.json(),desktop:'Meguru test'}});
 });
 await p.route('**/attach-window',r=>r.fulfill({json:{attached:true}}));
 await p.route('**/window',r=>r.fulfill({json:{}}));
 await p.route('**/exit',r=>{exits.push(Date.now());return r.fulfill({json:{error:'テストでは終了しません'}})});
 await p.route('**/asr-warm',r=>r.fulfill({json:{ready:true}}));
 await p.route('**/tts-prepare',r=>r.fulfill({json:{ready:true}}));
 await p.route('**/audio',r=>r.fulfill({json:{text:'ストップ。'}}));
 await p.route('**/stop',r=>r.fulfill({json:{}}));
 await p.route('**/model-action',r=>r.fulfill({json:{done:true}}));
 await p.reload();
 await p.waitForFunction(()=>config?.desktop&&$('model').value);
 await click('#prefs');await go('talk');
 assert(!await p.isVisible('#meguruGuide'));
 await p.check('#meguru');
 assert.equal(await p.inputValue('#meguruGuide'),'both');
 await save();
 await p.waitForFunction(()=>meguruUI.cues(opts).length===3);
 assert(!spoken.length);
 await p.evaluate(()=>{Object.assign(opts,{startup:'normal',holdVoice:false,ttsCharacter:'miu',ttsMode:'fixed',ttsEngine:'cpu_balance',autoName:false,ttsTone:true,ttsEnding:'',songIntent:true,backchannel:'off'});apply()});
 const url=p.url();
 await p.goto('about:blank');await p.goto(url);
 const waitPlay=()=>p.waitForFunction(()=>speech?.index===-5&&speech.playing&&!speech.audio.paused&&speech.audio.currentTime>0);
 await waitPlay();assert(await p.isVisible('#miniToast'));
 console.log('startup',spoken);
 assert.equal(await p.evaluate(()=>current?.messages.length||0),0);
 await click('#prompt');await p.waitForFunction(()=>!speech&&$('miniToast').hidden);
 await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value);
 await p.waitForTimeout(850);assert.equal(spoken.length,1);
 if(process.env.TEST_GUIDE_SONG){
  await p.evaluate(()=>{opts.songGenre='idol';opts.songKeep=0;opts.songSeconds=10;opts.songCheck=true;apply();$('songAudio').muted=true});
  await p.fill('#prompt','朝の歌を作って');const started=Date.now();await click('#send');
  await p.waitForFunction(()=>job?.song||!$('notice').hidden);
  const stages=[];
  while(await p.evaluate(()=>!!job?.song)){
   const status=await p.innerText('#songTitle');
   if(stages.at(-1)?.[1]!==status)stages.push([Date.now()-started,status]);
   assert(Date.now()-started<100000);await p.waitForTimeout(120);
  }
  console.log('CPU song',stages,spoken,await p.innerText('#notice'));
  assert.equal(await p.innerText('#songTitle'),'朝の光');
  await p.waitForFunction(()=>$('songAudio').currentTime>0&&!$('songAudio').paused);
  assert(await p.evaluate(()=>!speech&&$('miniToast').hidden&&Math.abs($('songAudio').duration-10)<.05));
  await click('#songStop');console.log('PASS CPU song, no overlap');return;
 }
 await p.evaluate(()=>{
  const orig=post;
  post=async(path,args,signal)=>{
   if(path!=='sing')return orig(path,args,signal);
   return new Response(new ReadableStream({start(c){
    const emit=x=>c.enqueue(new TextEncoder().encode(JSON.stringify(x)+'\n'));
    signal.addEventListener('abort',()=>c.error(new DOMException('stopped','AbortError')));
    window.progress=status=>emit({status});
    window.finishSong=()=>{emit({error:'試験用の停止'});c.close()};
    progress('かわいいポップで作詞・作曲中');
   }}));
  };
 });
 await p.fill('#prompt','春の歌を作って');await click('#send');
 await p.waitForFunction(()=>window.progress&&job?.song);
 await waitPlay();console.log('song',spoken.at(-1));
 assert.match(spoken.at(-1),/歌詞|曲/);
 await p.evaluate(()=>progress('歌声を準備中　1 / 3'));
 await p.waitForFunction(()=>!speech);
 await p.evaluate(()=>progress('歌声を準備中　2 / 3'));
 await waitPlay();assert.match(spoken.at(-1),/歌声|歌う/);
 await p.evaluate(()=>finishSong());
 await p.waitForFunction(()=>!job&&!speech&&$('miniToast').hidden);
 assert.equal(spoken.length,3);
 console.log('PASS stages, no stale speech',spoken);
 await p.evaluate(()=>{window.finishLoad=chatLoading('モデルを読み込み中','テスト');finishLoad()});
 await p.waitForTimeout(2100);assert.equal(spoken.length,3);
 await p.waitForTimeout(1800);
 await p.evaluate(()=>{window.finishLoad=chatLoading('モデルを読み込み中','テスト')});
 await waitPlay();assert.match(spoken.at(-1),/モデル/);
 await p.evaluate(()=>finishLoad());
 await p.waitForFunction(()=>!speech&&$('miniToast').hidden);
 console.log('PASS model',spoken.at(-1));
 await click('#voiceTalk');await p.waitForFunction(()=>voiceTalk.available()&&voiceTalk.active());
 await p.fill('#talkText','夜空の歌を作って');await click('#talkSend');
 await p.waitForFunction(()=>job?.song);
 await waitPlay();const n=spoken.length;
 await feed(300,.1);await feed(2000);
 await p.waitForFunction(()=>!job&&!speech&&$('miniToast').hidden);
 assert.equal(spoken.length,n);await click('#voiceTalk');
 console.log('PASS voice interrupt');
 await p.evaluate(()=>{opts.meguruGuide='text';apply()});
 await click('#exitApp');await p.waitForFunction(()=>!$('miniToast').hidden);
 await p.waitForTimeout(770);assert.equal(spoken.length,n);assert.equal(exits.length,1);
 await p.evaluate(()=>{opts.meguruGuide='both';apply()});
 const t=Date.now();await click('#exitApp');await waitPlay();
 for(let i=0;i<40&&exits.length<2;i++)await p.waitForTimeout(100);
 assert.equal(exits.length,2);assert(exits[1]-t<3350);
 console.log('PASS exit',spoken.at(-1),exits[1]-t);
 await p.evaluate(()=>{opts.meguru=false;apply()});
 await click('#exitApp');await p.waitForTimeout(150);assert.equal(exits.length,3);
 assert.equal(spoken.length,n+1);assert.equal(events.at(-1),'close');
 console.log('PASS disabled');
};
