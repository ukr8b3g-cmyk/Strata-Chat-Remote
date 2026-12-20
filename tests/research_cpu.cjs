const fs=require('node:fs'),assert=require('node:assert/strict');
module.exports=async(p,click,feed)=>{
 fs.mkdirSync('tests/results',{recursive:true});
 const wav=fs.readFileSync(process.env.TEST_SPEECH_WAV).toString('base64');
 p.setDefaultTimeout(40000);
 const speechCalls=[],profiles=[],pairs=[];
 p.on('request',r=>{
  if(!r.url().endsWith('/tts'))return;
  const {text,mode,speaker,engine,acting_event}=r.postDataJSON();
  speechCalls.push(text);profiles.push({mode,speaker,engine,acting_event,text});
 });
 await p.addInitScript(()=>{
  const audio=HTMLMediaElement.prototype.play;
  window.times=[];
  new MutationObserver(()=>{
    if(!window.zero||window.firstUpdate)return;
    const msg=document.querySelector('#messages .assistant:last-child');
    if(msg)window.firstUpdate=performance.now()-window.zero;
  }).observe(document,{childList:true,subtree:true});
  HTMLMediaElement.prototype.play=function(){
   this.addEventListener('playing',()=>times.push([speech?.guide?'guide':'answer',Math.round(performance.now()-window.zero)]),{once:true});
   return audio.call(this)
  };
 });
 await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value);
 await p.click('#webLoop');
 const warming=['asr-warm','tts-prepare'].map(x=>p.waitForResponse('**/'+x));
 await click('#voiceTalk');await Promise.all(warming);
 const listen=()=>p.waitForFunction(()=>window.feed&&!speech&&!job&&$('voiceTalk').dataset.phase==='listening');
 await listen();
 const enter=async q=>{await p.fill('#talkText',q);await p.press('#talkText','Enter')};
 const speak=async()=>p.evaluate(async wav=>{
  const ctx=new AudioContext();
  const pcm=(await ctx.decodeAudioData(Uint8Array.from(atob(wav),c=>c.charCodeAt(0)).buffer)).getChannelData(0);
  for(let i=0;i<pcm.length;i+=1024)window.block(pcm.slice(i,i+1024));
  window.zero=performance.now();window.feed(1800,0);await ctx.close();
 },wav);
 await speak();
 await p.waitForFunction(()=>times.some(x=>x[0]==='answer'));await listen();
 const first=await p.evaluate(()=>({times,firstUpdate,current:current.messages.at(-1),q:current.messages.at(-2).content}));
 console.log('CPU',first.times,first.q,first.current.content,first.current.web.note,speechCalls);
 assert(first.q.includes('東京')&&first.current.content==='今日は晴れです。[1]');
 assert.equal(first.current.web.pages,1);assert.equal(first.current.web.searches,1);
 assert(first.current.web.note.includes('除きました'));
 assert.deepEqual(first.times.map(x=>x[0]),['guide','answer']);
 assert.deepEqual(speechCalls,['調べてみますね。','今日は晴れです。']);
 await enter('東京の天気を調べて');
 await p.waitForFunction(()=>speech?.guide&&speech.audio.currentTime>0);
 await speak();
 await p.waitForFunction(()=>times.length>=4);await listen();
 const second=await p.evaluate(()=>({times,answers:current.messages.filter(m=>m.role==='assistant').length}));
 console.log('CPU recorded interruption',second,speechCalls);
 assert.equal(second.answers,2);
 assert.equal(speechCalls.filter(t=>t.includes('晴れ')).length,2);
 await click('#talkDetails');
 for(const id of ['miu','little','maid','nanoda','osaka','hakata']){
  await p.selectOption('#talkVoice',id);
  await p.selectOption('#talkModeVoice','fixed');
  const n=profiles.length;
  const start=await p.evaluate(()=>times.length);
  await enter('東京の天気を調べて');
  await p.waitForFunction(n=>times.length>n,start,{timeout:14000}).catch(async e=>{
   console.log(id,profiles.slice(n),await p.evaluate(()=>[times,current.messages.at(-1),$('talkText').value,$('voiceTalk').dataset.phase]));throw e
  });await listen();
  console.log('PROFILE',id,profiles.slice(n),await p.evaluate(n=>times.slice(n),start));
  const rows=profiles.slice(n);
  assert.deepEqual(rows.map(r=>r.speaker),[id,id]);
  assert(rows.every(r=>r.mode==='fixed'&&r.engine==='cpu_balance'&&!r.text.includes('[')));
  assert(!rows[0].acting_event);
  if(id==='little')assert(rows.every(r=>r.text.includes('にゃ')));
  if(id==='nanoda')assert(rows.every(r=>r.text.includes('のだ')));
  const played=await p.evaluate(n=>times.slice(n).map(x=>x[0]),start);
  assert.deepEqual(played,['guide','answer']);
  console.log('PLAYED',id,rows.map(r=>r.text));
  pairs.push({id,rows,played});
 }
 await click('#voiceTalk');await p.evaluate(()=>api('tts-release',{}));
 fs.writeFileSync('tests/results/research-cpu.json',JSON.stringify({first,second,speechCalls,pairs},null,2));
};
