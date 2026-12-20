const assert=require('node:assert/strict'),fs=require('node:fs');
module.exports=async(p,click)=>{
 const input=['こんにちは。','めっちゃ気軽に聞きますわ、ほんなら。','で、何の話ですか?こんにちは。','ちょっと、まったくボイシーの話はしていないですけどね、こんにちは。','で。あとですね道頓堀について教えて。','もうちょっと詳しく','道頓堀のランドマークで有名なものは何でしょうか。','ありがとう。'];
 const replies=['こんにちは！アカリだよ。何か聞きたいことある？めっちゃ気軽に聞いてね～','Voicyの配信が50回目です。','Voicyの話です。','こんにちは。','道頓堀は大阪の繁華街です。','グリコサインがあります。','グリコサインです。','どういたしまして。'];
 const requests=[],voices=[],measurements=[];
 const live=process.env.TEST_SOCIAL==='live'?require('node:child_process').spawn('python',['-B','-X','utf8','tests/social_live.py'],{stdio:['pipe','pipe','inherit']}):null;
 if(live){
  p.setDefaultTimeout(70000);
  p.on('close',()=>live.stdin.end());
 }
 const lines=live&&require('node:readline').createInterface({input:live.stdout})[Symbol.asyncIterator]();
 const sample=fs.readFileSync(process.env.TEST_SPEECH_WAV).subarray(0,9000);
 sample.writeUInt32LE(sample.length-8,4);const off=sample.indexOf('data')+4;sample.writeUInt32LE(sample.length-off-4,off);
 await p.route('**/asr-warm',r=>r.fulfill({json:{ready:true}}));
 await p.route('**/tts',r=>{voices.push(r.request().postDataJSON());return r.fulfill({body:JSON.stringify({wav:sample.toString('base64')})+'\n{"done":true}\n'})});
 await p.route('**/chat',async r=>{
  const i=requests.length;requests.push(r.request().postDataJSON());
  if(live){
   live.stdin.write(JSON.stringify(requests[i])+'\n');
   const result=JSON.parse((await lines.next()).value);
   assert(result.done&&result.text);
   const row={i,ms:result.ms,first:result.first,search:result.web?.searches||0,pages:result.web?.confirmedPages||0,reused:!!result.web?.note?.includes('直前の検索結果を再利用'),reply:result.text};
   measurements.push(row);console.log(i,row.ms,row.first,row.search,row.pages,row.reply.slice(0,105));
   return r.fulfill({body:[...(result.web?[{web:result.web}]:[]),{text:result.text},{done:true}].map(e=>JSON.stringify(e)+'\n').join('')});
  }
  return r.fulfill({body:JSON.stringify({text:replies[i]})+'\n{"done":true}\n'});
 });
 await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value);
 const checks=await p.evaluate(()=>{
  const prior=[{role:'user',content:'予算は五千円です。'},{role:'assistant',content:'了解です。'},
   {role:'user',content:'聞いていいですか。'},{role:'assistant',content:'無関係な答え'},
   {role:'user',content:'何の話ですか？'},{role:'assistant',content:'無関係な説明'},
   {role:'user',content:'そんな話はしていません。'}];
  const kept=topic.withoutRejected(prior);
  return [topic.dialogue('聞きますね。','気軽に聞いてね'),topic.dialogue('大阪じゃなくて京都です。'),
   topic.dialogue('こんにちは。京都の天気を調べて。'),topic.dialogue('ありがとう、続いて明日の天気を教えて。'),
   kept[0].content,kept.some(x=>x.content.includes('無関係')),prior.length];
 });
 assert.deepEqual(checks,['social','correct','','','予算は五千円です。',false,7]);
 await p.click('#webLoop');await p.selectOption('#effort','medium');
 await p.evaluate(()=>{Object.assign(opts,{autoName:false,ttsCharacter:'osaka',ttsMode:'fixed',ttsEnding:''});apply()});
 await click('#voiceTalk');await click('#talkDetails');
 const short=live&&process.env.TEST_OPENING;
 for(const [i,q] of (short?input.slice(0,4):input).entries()){
  if(i===1)await p.selectOption('#talkVoice','miu');
  if(i===7)await p.selectOption('#talkVoice','little');
  await p.fill('#talkText',q);await p.press('#talkText','Enter');
  await p.waitForFunction(i=>!job&&!speech&&current?.messages?.length===2*(i+1)&&$('voiceTalk').dataset.phase==='listening',i);
  assert.deepEqual(await p.evaluate(()=>[webEnabled(),opts.webLoop,opts.effort]),[true,true,'medium']);
 }
 await click('#voiceTalk');
 if(live){
  live.stdin.end();fs.writeFileSync(short?'tests/results/social-opening.json':'tests/results/social-live.json',JSON.stringify(measurements,null,2));
  assert(measurements.slice(0,4).every(x=>!x.search&&!/voicy|ボイシー/i.test(x.reply)));
  assert(measurements.slice(4,7).every(x=>(x.search||(x.i===5&&x.reused&&x.pages))&&/道頓堀|グリコ/.test(x.reply)));
 }
 console.log(requests.map(x=>[!!x.agent,x.reasoning_effort]));
 for(const [i,a] of requests.entries()){
  const search=i>=4&&i<=6;
  assert.equal(!!a.agent,search);assert(!a.web);assert.equal(a.reasoning_effort,search?'medium':'none');
  assert.equal(voices[i].speaker,i===0?'osaka':i===7?'little':'miu');
  if(i>=3)assert(!JSON.stringify(a.messages).includes('Voicy'));
 }
 if(!short)assert.match(voices.at(-1).text,/にゃ/);
 console.log('PASS social, denial, follow-up, re-entry, voice');
 if(process.env.TEST_EXPORT_SEARCH&&!live)fs.writeFileSync('tests/results/search-input.json',JSON.stringify(requests.slice(4,7).map(({messages,agent,reasoning_effort})=>({messages,agent,reasoning_effort}))));
};
