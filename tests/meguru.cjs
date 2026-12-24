const assert=require('node:assert/strict'),fs=require('node:fs');
module.exports=async(p,click,feed,go,save)=>{
 p.setDefaultTimeout(12000);
 const tts=[],calls=[],chats=[];const real=!!process.env.TEST_MEGURU_REAL;
 let error=false,delay=0;
 const wave=fs.readFileSync(process.env.TEST_SPEECH_WAV),h=wave.indexOf('data')+8;
 const a=wave.subarray(0,h+Math.round(wave.readUInt32LE(28)*.60));
 a.writeUInt32LE(a.length-8,4);a.writeUInt32LE(a.length-h,h-4);
 p.on('request',r=>{if(r.url().endsWith('/meguru'))calls.push(r.postDataJSON().op)});
 await p.route('**/asr-warm',r=>r.fulfill({json:{ready:true}}));
 await p.route('**/audio',r=>r.fulfill({json:{text:'ストップ。'}}));
 await p.route('**/tts-prepare',r=>r.fulfill({json:{ready:true}}));
 await p.route('**/tts-stop',r=>r.fulfill({json:{}}));
 await p.route('**/tts',r=>{tts.push(r.request().postDataJSON());if(real)return r.continue();return r.fulfill({body:JSON.stringify({wav:a.toString('base64')})+'\n{"done":true}\n'})});
 await p.route('**/chat',async r=>{
  const req=r.request().postDataJSON();chats.push(req);
  await new Promise(res=>setTimeout(res,delay));
  if(error)return r.fulfill({body:'{"error":"モデルに接続できません。"}\n'});
  return r.fulfill({body:'{"text":"お話を聞かせてください。"}\n{"done":true}\n'});
 });
 await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value);
 const send=async q=>p.evaluate(async q=>{input(q);const t=performance.now();const r=await send();return {line:r?.content,model:r?.model,ms:performance.now()-t}},q);
 await p.evaluate(()=>{opts.autoName=false;opts.webDefault='off';apply()});
 assert.equal(await p.evaluate(()=>opts.meguru),false);
 const speed=async()=>{const a=[];for(let i=0;i<8;i++)a.push(Math.round((await send('短く返事して。')).ms));return a};
 const off=await speed();assert.deepEqual(calls,[]);
 await click('#prefs');await go('talk');await p.check('#meguru');await save();
 await p.waitForFunction(()=>$('meguruState').textContent.includes('準備済み'));
 await p.waitForFunction(()=>meguruUI.cues(opts).length===3);
 console.log('options',await p.evaluate(()=>meguruUI.cues(opts)));
 const on=await speed();assert.equal(calls.length,4);console.log('regular',JSON.stringify({off,on}));
 await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value&&meguruUI.cues(opts).length===3);
 const matrix=await p.evaluate(()=>{
  const samples={};let count=0;
  for(const id of featuredVoices)for(const ending of ['',...Object.keys(endings)])for(const tone of [true,false]){
   const o={...opts,ttsCharacter:id,ttsMode:'fixed',ttsTone:tone,ttsEnding:ending};
   const v=voiceProfile(o),c=meguruUI.cues(o);count++;
   if(c.length!==3||v.tts.speaker!==id||c.some(x=>/にゃ.*にゃ|なのだ.*なのだ|ですです|ねね|のだなのだ/.test(x.line)))throw Error(id+' '+ending+' '+JSON.stringify(c));
   if(tone&&id==='miu')samples[ending]=c.map(x=>x.line);
  }
  for(const q of ['メール送った？','今日は雨？','もうモデルの準備できた？','調べて','優勝できなかった。','合格したけど落ち込んだ','ストップ。','猫の画像を生成して','こんにちは、よろしく。'])if(meguruUI.kind(q))throw Error(q);
  return {count,samples};
 });
 console.log('voices',JSON.stringify(matrix));
 const assessment=await p.evaluate(async()=>{
  const request=window.fetch;let tries=0;
  window.fetch=async(url,...rest)=>{
   if(url==='/meguru')tries++;
   return request(url,...rest);
  };
  const trials=[];
  for(let i=0;i<6;i++)for(const text of ['おはよう！','こんにちは。','こんばんは！','やっと試験に合格したんだ！','無事に仕事が終わったよ。','今日はちょっと疲れました。','おやすみなさい。','猫ってかわいいよね。','今日はすごく寒いね。','おつかれさま！','話してもいいですか？','じゃあ、また明日ね。']){
   tries=0;
   const t=performance.now(),line=await meguruUI.fallback(text,{...opts,ttsTone:false},new AbortController().signal);
   trials.push({text,line,tries,ms:Math.round(performance.now()-t)});
  }
  window.fetch=request;return trials;
 });
 fs.writeFileSync('tests/results/meguru-chat.json',JSON.stringify({assessment,off,on,matrix},null,1));
 console.log('accepted',assessment.filter(x=>x.line).length);
 error=true;
 const fail=await send('おはよう！');console.log('failure',fail);
 assert.match(fail.model,/Meguru/);assert.match(fail.line,/おはよう/);
 assert.equal((await send('おはよう。')).line,undefined);
 error=false;
 const main=await send('お昼の話をしよう。');
 assert(!main.model.includes('Meguru'));assert(JSON.stringify(chats.at(-1)).includes('おはよう'));
 const before=chats.length;
 await p.route('**/verify',r=>r.fulfill({json:{error:'接続できません。'}}));
 await p.evaluate(()=>{$('model').replaceChildren();status('未接続')});
 const local=await send('こんばんは！');assert.match(local.line,/こんばんは/);
 await p.waitForFunction(()=>!$('reloadModels').disabled);
 assert.equal((await send('もう送った？')).line,undefined);
 await p.unroute('**/verify');
 assert.equal(chats.length,before);
 const restored=await send('季節のお話を続けて。');assert(restored.model&&!restored.model.includes('Meguru'));
 assert(JSON.stringify(chats.at(-1)).includes('こんばんは'));
 console.log('offline and restore',local);
 await p.evaluate(()=>{
  Object.assign(opts,{backchannel:'natural',ttsMode:'fixed',ttsCharacter:'miu',ttsEnding:'',ttsTone:true,holdVoice:true,ttsEngine:'cpu_balance',earlySpeech:false,talkMode:'interrupt'});
  apply();
  window.plays=[];
  const play=HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play=function(){this.addEventListener('playing',()=>plays.push(speech?.backchannel?.meguru|| (speech?.backchannel?'ordinary':'answer')),{once:true});return play.call(this)};
 });
 const listen=()=>p.waitForFunction(()=>window.feed&&!job&&!speech&&$('voiceTalk').dataset.phase==='listening');
 await click('#voiceTalk');await listen();
 await p.waitForTimeout(real?7500:2600);console.log('warm',tts.map(x=>x.text));
 assert(tts.length>=4&&tts.every(x=>x.speaker==='miu'&&!x.delivery&&!x.acting_event));
 const ask=async q=>{await p.fill('#talkText',q);await p.press('#talkText','Enter')};
 delay=1400;await ask('大会で優勝したよ！');
 await p.waitForFunction(()=>speech?.backchannel?.meguru&&speech.playing&&plays.length===1);
 await feed(300,.1);await feed(2000);await listen();
 assert.equal(await p.evaluate(()=>plays.length),1);
 console.log('interrupt',await p.evaluate(()=>plays));
 await p.waitForTimeout(2000);
 await ask('大会で優勝したよ！');await p.waitForFunction(()=>plays.length>=3);await listen();
 assert.deepEqual(await p.evaluate(()=>plays.slice(1)),['ordinary','answer']);
 await p.waitForTimeout(1950);delay=0;
 await ask('無事に仕事が終わったよ。');await p.waitForFunction(()=>plays.length>=4);await listen();
 assert.equal(await p.evaluate(()=>plays[3]),'answer');
 await p.waitForTimeout(1900);
 // LM Studio sends its inventory before the first text delta on a cold turn.
 await p.evaluate(()=>{
  config.endpoint='lm-local';config.host='127.0.0.1';config.port=1234;
  opts.exclusive=false;opts.earlySpeech=true;
  const postReal=post;window.restorePost=()=>{post=postReal};
  post=async(path,...args)=>{
   if(path!=='chat')return postReal(path,...args);
   const model=$('model').value;
   return new Response(new ReadableStream({start(controller){
    const push=v=>controller.enqueue(new TextEncoder().encode(JSON.stringify(v)+'\n'));
    push({model,models:[model],live:[]});
    setTimeout(()=>{push({text:'よかったです！一息つきましょう。'});push({done:true});controller.close()},1550);
   }}));
  };
 });
 await ask('無事に仕事が終わったよ。');
 await p.waitForFunction(()=>$('state').textContent==='読み込み中');
 await p.waitForFunction(()=>plays.length>=6);await listen();
 assert.deepEqual(await p.evaluate(()=>plays.slice(4)),['よかったです！','answer']);
 assert(!tts.at(-1).text.includes('よかった'),tts.at(-1).text);
 assert.equal(await p.evaluate(()=>$('state').textContent),'接続済み');
 console.log('PASS loading, no echo',tts.at(-1).text);
 await p.evaluate(()=>{restorePost();Object.assign(opts,{holdVoice:false,backchannel:'before'});apply()});
 delay=1300;await ask('今日はすごく寒いね。');
 await p.waitForFunction(()=>plays.length>=7);
 assert.equal(await p.evaluate(()=>plays[6]),'そうですね。');
 await click('#talkCut');await listen();
 console.log('PASS prewarm off, active cue with old cache');
 await click('#voiceTalk');
 await p.route('**/verify',r=>r.fulfill({json:{error:'接続できません。'}}));
 await p.evaluate(()=>{$('model').replaceChildren();status('未接続');opts.ttsCharacter='little';opts.ttsEnding='nya';opts.backchannel='off';apply()});
 await click('#voiceTalk');await listen();
 await ask('こんにちは。');await p.waitForFunction(()=>speech?.playing&&speech.index>=0);
 assert.equal(tts.at(-1).speaker,'little');assert.equal(tts.at(-1).text,'こんにちはにゃー！');
 await click('#talkCut');await listen();
 const n=tts.length;
 await p.route('**/meguru',async r=>{
  if(r.request().postDataJSON().op==='reply')await new Promise(resolve=>setTimeout(resolve,400));
  return r.continue();
 });
 await ask('おつかれさま！');await p.waitForFunction(()=>job?.meguru);
 await click('#talkCut');await listen();await p.waitForTimeout(700);
 assert.equal(tts.length,n);
 console.log('PASS offline voice, suffix, stop and stale result');
 await click('#voiceTalk');
 await click('#prefs');await go('talk');await p.uncheck('#meguru');await save();
 await p.waitForTimeout(150);assert.equal(calls.at(-1),'close');
 console.log('PASS Meguru, requests',calls.length);
};
