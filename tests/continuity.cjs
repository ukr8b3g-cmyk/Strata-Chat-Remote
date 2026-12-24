const fs=require('node:fs'),assert=require('node:assert/strict');
module.exports=async(p,click,goSettings,saveSettings)=>{
 const dir='tests/results/continuity/';
 fs.mkdirSync(dir,{recursive:true});
 const stage=process.env.TEST_CONTINUITY;
 if(stage==='stream')return streamTest(p,click);
 const rows=await p.evaluate(()=>{
  const base={...opts,voiceContinuity:'linked',readMode:'auto',useTerms:true,ttsTone:true,ttsStyle:'character',ttsGender:'auto',ttsPreset:'character',ttsEngine:'cpu_balance',ttsEnding:'',ttsDialect:'auto',ttsAccent:'auto',emotionLevel:'natural',actingLevel:'natural',autoEmotion:true,personalActing:true};
  const tests=[];
  for(const [who,mode] of [['yui','direct'],['little','fixed'],['miu','fixed']]){
   const o={...base,ttsCharacter:who,ttsMode:mode},v=voiceProfile(o);
   let last='',prior='';
   for(const [i,text] of ['今日は空がきれいですね。','川沿いの道を歩いてみましょう。','やった！桜が満開ですね！','少し休んでから帰りましょう。','今日は空がきれいですね。'].entries()){
    const a=acting.decide(o,v,text,'',last);last=a.event;
    const key=acting.linkKey(o,v,a,o.ttsEngine);
    const allow=!!key&&key===prior;prior=key;
    tests.push({who,i,allow,source:text,mood:a.mood,engine:o.ttsEngine,...v.tts,...a.style,text:acting.pronunciation(o)(readingText(text,v)),delivery:a.delivery||'',acting_event:a.event||''});
   }
  }
  const o={...base,ttsCharacter:'miu',ttsMode:'fixed'};
  const corpus=[['読み方は日本橋です。','ニホンバシ'],['明日は枚方市に行きます。','ヒラカタシ'],['ＬＭ　Ｓｔｕｄｉｏを起動します。','エルエムスタジオ'],['Qwenの設定を確認します。','クウェン'],['今日は放出駅で集合です。','ハナテンエキ'],['東京の日本橋に行きます。','ニホンバシ'],['大阪の日本橋に行きます。','ニッポンバシ'],['御徒町で待っています。','オカチマチ'],['GPUとVRAMを調べます。','ブイラム'],['ＵＳＢを接続します。','ユーエスビー']];
  for(const [i,[source,want]] of corpus.entries()){
   const settings={...o,readTerms:'日本橋 → ニホンバシ\n大阪の日本橋 → オオサカノニッポンバシ\n放出駅 → ハナテンエキ\nLM Studio → エルエムスタジオ\nQwen → クウェン\nVRAM → ブイラム\n枚方市 → ヒラカタシ\n御徒町 → オカチマチ'};
   tests.push({who:'dict',i,want,source,engine:o.ttsEngine,...voiceProfile(o).tts,text:acting.pronunciation([3,8,9].includes(i)?{...settings,readTerms:''}:settings)(source)});
  }
  return tests;
 });
 if(stage!=='ui')fs.writeFileSync(dir+stage+'.json',JSON.stringify(rows,null,1));
 console.log(stage,rows.slice(15).map(x=>x.text));
 if(stage!=='ui')return;
 await verify(p,click,goSettings,saveSettings);
};
async function verify(p,click,goSettings,saveSettings){
 p.setDefaultTimeout(10000);
 await click('#prefs');await goSettings('dictionary');
 await p.fill('#readTerms','ＬＭ　Ｓｔｕｄｉｏ → 仮');
 await p.fill('#readWord','LM Studio');await p.fill('#readKana','エルエムスタジオ');
 await click('#putReading');
 assert.equal(await p.inputValue('#readTerms'),'LM Studio → エルエムスタジオ');
 await p.fill('#readExample','ＬＭ　ＳｔｕｄｉｏでＵＳＢ。');
 assert.equal(await p.textContent('#readPreview'),'エルエムスタジオでユーエスビー。');
 await click('#removeReading');assert.equal(await p.inputValue('#readTerms'),'');
 await p.fill('#readWord','枚方市');await p.fill('#readKana','ヒラカタシ');await click('#putReading');
 await p.selectOption('#readMode','native');assert.equal(await p.textContent('#readPreview'),'枚方市');
 await p.selectOption('#readMode','auto');
 assert.equal(await p.textContent('#readPreview'),'ヒラカタシ');
 for(const width of [390,1280]){
  await p.setViewportSize({width,height:820});
  assert.ok(await p.evaluate(()=>$('params').scrollWidth<=$('params').clientWidth+1));
 }
 await goSettings('voice');await p.selectOption('#ttsEngine','pdd4');
 assert.ok(await p.isDisabled('#voiceContinuity'));
 await p.selectOption('#ttsEngine','cpu_balance');
 await p.selectOption('#voiceContinuity','linked');
 await saveSettings();await p.reload();await p.waitForFunction(()=>config?.saved&&opts.voiceContinuity==='linked');
 assert.equal(await p.evaluate(()=>opts.readTerms),'枚方市 → ヒラカタシ');
 const checks=await p.evaluate(()=>{
  const f=acting.pronunciation({...opts,readTerms:'A → B\nB → C\nＧＰＵ → 読み\n特例 → よみ',voiceTerms:'逆 → GPU',userName:'特例',userReading:'名前'});
  return [f('A、B、myGPU、GPU、特例、１２８ＧＢ'),f('https://a.test/GPU abc@GPU.jp \x60GPU\x60 [pause]'),f('See you next time.'),acting.pronunciation({...opts,readMode:'terms'})('GPUと枚方市')];
 });
 assert.deepEqual(checks,['B、C、myGPU、読み、名前、128ギガバイト','https://a.test/GPU abc@GPU.jp `GPU` [pause]','See you next time.','GPUとヒラカタシ']);
 const sent=[],wav=fs.readFileSync('voices/yui.wav').subarray(0,33644);
 wav.writeUInt32LE(wav.length-8,4);wav.writeUInt32LE(wav.length-44,40);
 await p.route('**/tts',r=>{
  const request=r.request().postDataJSON();sent.push(request);
  return r.fulfill({body:JSON.stringify({wav:wav.toString('base64'),timing:{continued:request.preceding}})+'\n{"done":true}\n'});
 });
 await p.evaluate(()=>{
  const owner={};
  window.sayForTest=(voiceContinuity='linked',text='枚方市に行こう。',ttsCharacter='yui',extra=false)=>{
   let part=extra?'今日は空が青いですね。':undefined;
   return readAnswer({currentTarget:document.createElement('button')},0,text,{...opts,ttsCharacter,ttsMode:'fixed',voiceContinuity},owner,extra?{take(){const v=part;part=undefined;return v},close(){}}:null);
  };
 });
 const say=(...args)=>p.evaluate(a=>window.sayForTest(...a),args);
 assert.equal(await say(),'ended');assert.match(sent.at(-1).text,/ヒラカタシ/);
 assert.equal(await say(),'ended');assert.ok(sent.at(-1).preceding);assert.equal(sent[0].continuity,sent[1].continuity);
 await say('linked','やった！桜が満開ですね！');assert.ok(!sent.at(-1).continuity);
 await say();assert.equal(sent.at(-1).preceding,false);
 await say('linked','空が青いですね。','miu');assert.equal(sent.at(-1).preceding,false);
 await p.evaluate(()=>{window.pendingSpeech=window.sayForTest('linked','空が青いですね。','miu')});
 await p.waitForFunction(()=>speech?.audio.currentTime>0);
 await p.evaluate(()=>endSpeech());assert.equal(await p.evaluate(()=>window.pendingSpeech),'stopped');
 await say('linked','空が青いですね。','miu');assert.equal(sent.at(-1).preceding,false);
 await say('auto','空が青いですね。','yui',true);
 assert.equal(sent.at(-2).preceding,false);assert.equal(sent.at(-1).preceding,true);
 await say('auto','空が青いですね。','miu',true);
 assert.ok(!sent.at(-1).continuity);
 await say('off');assert.ok(!sent.at(-1).continuity);
 console.log('PASS dictionary editor, guards, reload, playback, turn, interruption, mood, speaker, modes',sent.length);
}
async function streamTest(p,click){
 p.setDefaultTimeout(24000);
 await p.evaluate(()=>{
  Object.assign(opts,{ttsCharacter:'yui',ttsMode:'direct',ttsEngine:'cpu_balance',voiceContinuity:'auto',earlySpeech:true,autoReadText:true,autoName:true});
  const saved=window.fetch;
  let chats=0;
  window.fetch=(url,...args)=>url!=='/chat'||++chats>1?saved(url,...args):Promise.resolve(new Response(new ReadableStream({start(c){
   const emit=x=>c.enqueue(new TextEncoder().encode(JSON.stringify(x)+'\n'));
   emit({text:'今日は空がきれいですね。川沿いの'});
   window.finishTestSpeech=()=>{emit({text:'道を歩いてみましょう。'});emit({done:true});c.close()};
  }})));
 });
 const primed=p.waitForResponse(r=>r.url().endsWith('/tts-prime'));
 await p.fill('#prompt','散歩の話をして');await click('#send');
 const info=await (await primed).json();assert.equal(info.ready,true);
 await p.evaluate(()=>window.finishTestSpeech());
 await p.waitForFunction(()=>speech?.metrics?.count===2);
 assert.equal(await p.evaluate(()=>speech.metrics.primed),1);
 await p.waitForFunction(()=>!speech&&!job,null,{timeout:12000}).catch(async err=>{
  console.log(await p.evaluate(()=>({job:!!job,count:speech?.metrics.count,done:speech?.done,paused:speech?.audio.paused,playing:speech?.playing,position:speech?.audio.currentTime,queue:speech?.queue.length})));
  throw err;
 });
 console.log('PASS real streamed continuation, exactly two clips with one primed');
}
