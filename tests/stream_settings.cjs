// Run from the app directory. The mock uses a temporary profile and no real model.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const mock=require('node:child_process').spawn('python',['-B','tests/mock.py'],{stdio:['pipe','pipe','inherit']});
let browser;
(async()=>{
 const url=await new Promise((ok,bad)=>{mock.stdout.once('data',d=>ok(d.toString().trim()));mock.on('exit',()=>bad(Error('mock exited')))});
 browser=await chromium.launch({channel:process.env.TEST_BROWSER_CHANNEL||'msedge',args:['--disable-gpu','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']});
 const p=await browser.newPage(),errors=[];
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 p.setDefaultTimeout(6500);
 const page=require('./settings_nav.cjs')(p);
 const click=id=>p.locator('#'+id).first().click();
 await p.route('**/tts-prepare',r=>r.fulfill({json:{ready:true}}));
 await p.route('**/audio',r=>r.fulfill({json:{text:'会話テスト'}}));
 await p.addInitScript(()=>{
  const Worklet=window.AudioWorkletNode;
  window.AudioWorkletNode=class extends Worklet{
   constructor(...args){
    super(...args);
    Object.defineProperty(this.port,'onmessage',{set(fn){
     window.feed=(ms,value=0)=>{for(let i=0;i<ms;i+=20)fn({data:new Float32Array(args[0].sampleRate/50).fill(value)})};
    }});
   }
  };
 });
 await p.goto(url);await p.waitForFunction(()=>!!config);
 if(!await p.isVisible('#network'))await click('setup');
 await p.fill('#secret','mock-12345');await click('saveKey');
 await p.waitForFunction(()=>config.saved&&!$('network').open&&$('model').value);
 await click('prefs');await page('presets');
 assert.equal(await p.inputValue('#readScope'),'voice');
 await p.selectOption('#configPreset','b4');
 assert.equal(await p.inputValue('#readScope'),'off');
 await page('talk');await p.selectOption('#readScope','all');
 await page('model');await p.fill('#temp','0.43');await p.fill('#top','0.77');
 await p.selectOption('#limit','custom');await p.fill('#customLimit','12345');
 await p.selectOption('#configEffort','high');await p.fill('#system','検証用。');
 await page('voice');await p.selectOption('#ttsCharacter','yui');await p.selectOption('#ttsRate','1.1');
 await p.uncheck('#ttsTone');await page('presets');await p.fill('#configName','テスト');
 await click('configSave');
 assert.equal(await p.inputValue('#configPreset'),'s0',await p.textContent('#configNote'));
 await p.selectOption('#configPreset','b1');
 await p.selectOption('#configPreset','s0');
 assert.equal(await p.inputValue('#customLimit'),'12345');
 const [dl]=await Promise.all([p.waitForEvent('download'),click('configExport')]);
 const bytes=fs.readFileSync(await dl.path()),data=JSON.parse(bytes);
 assert.ok(!/mock-12345|apiKey|secret|voiceTerms|reference|userName|webDefault/i.test(bytes.toString()));
 const upload=async value=>p.setInputFiles('#configFile',{name:'prefs.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
 await page('model');await p.fill('#temp','1.5');
 await page('presets');await upload({...data,settings:{...data.settings,top:99}});
 await p.waitForFunction(()=>$('configNote').textContent.includes('確認してください'));
 assert.equal(await p.inputValue('#temp'),'1.5');
 await upload(data);await p.waitForFunction(()=>$('temp').value==='0.43');
 await p.evaluate(()=>{$("params").querySelector(".fields").scrollTop=0});
 for(const width of [390,1200]){
  await p.setViewportSize({width,height:820});
  assert.ok(await p.evaluate(()=>$('params').scrollWidth<=$('params').clientWidth+1));
  if(process.env.TEST_UI_DIR)await p.screenshot({path:path.join(process.env.TEST_UI_DIR,'settings-'+width+'.png')});
 }
 await p.click('#params .primary');await p.waitForSelector('#settings',{state:'hidden'});
 await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value);
 assert.deepEqual(await p.evaluate(()=>[opts.temp,opts.top,opts.limit,opts.system,opts.effort,opts.ttsRate,opts.ttsCharacter,opts.earlySpeech,opts.autoReadText]),[.43,.77,12345,'検証用。','high',1.1,'yui',true,true]);
 await click('prefs');await page('presets');await p.selectOption('#configPreset','s0');
 p.once('dialog',d=>d.accept());await click('configDelete');
 assert.equal(await p.locator('#configPreset option[value=s0]').count(),0);
 await p.keyboard.press('Escape');
 console.log('PASS preset roundtrip, invalid JSON fields, privacy, persistence, 390/1200');
 await p.evaluate(()=>{
  opts.autoName=false;opts.ttsTone=false;opts.webDefault='off';
  const orig=fetch;
  window.chunks=[];window.played=[];
  const proto=HTMLMediaElement.prototype,play=proto.play;
  proto.play=function(){if(this===speech?.audio)played.push(this.src);return play.call(this)};
  // Short valid silence makes the TTS queue drain before the next token arrives.
  const pcm=new Uint8Array(44+9600),view=new DataView(pcm.buffer);
  for(const [i,t] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])pcm.set(new TextEncoder().encode(t),i);
  for(const [i,n] of [[4,pcm.length-8],[16,16],[24,48000],[28,96000],[40,pcm.length-44]])view.setUint32(i,n,true);
  for(const [i,n] of [[20,1],[22,1],[32,2],[34,16]])view.setUint16(i,n,true);
  const wav=btoa(String.fromCharCode(...pcm));
  window.fetch=(u,init)=>{
   if(u==='/tts'){
    const body=JSON.parse(init.body);chunks.push(body.text);
    return Promise.resolve(new Response(JSON.stringify({wav})+'\n{"done":true}\n'));
   }
   if(u==='/chat'){
    return Promise.resolve(new Response(new ReadableStream({start(c){
     const emit=o=>c.enqueue(new TextEncoder().encode(JSON.stringify(o)+'\n'));
     window.more=text=>emit({text});window.finish=()=>{emit({done:true});c.close()};
     init.signal.addEventListener('abort',()=>{try{c.error(new DOMException('aborted','AbortError'))}catch{}});
     emit({thinking:'非公開の思考。'});
    }})));
   }
   return orig(u,init);
  };
 });
 async function begin(){
  await p.evaluate(()=>{window.more=null;chunks.length=played.length=0});
  await p.fill('#prompt','テスト');await click('send');await p.waitForFunction(()=>!!window.more);
 }
 const push=str=>p.evaluate(t=>more(t),str);
 const finish=async()=>{await p.evaluate(()=>window.finish());await p.waitForFunction(()=>!job&&!speech)};
 const spoken=()=>p.evaluate(()=>chunks.join(''));
 await begin();await push('一番目です。');await p.waitForFunction(()=>played.length===1&&!speech.playing);
 await push('二番');await p.waitForTimeout(90);assert.equal(await spoken(),'一番目です。');
 await push('目です[1]。');await p.waitForFunction(()=>played.length===2&&!speech.playing);
 await push('\n\x60\x60\x60js\nコード。');await p.waitForTimeout(80);await push('\n\x60\x60\x60\n三番目です。');
 await p.waitForFunction(()=>played.length===3);await push('最後の一言');await finish();
 assert.equal(await spoken(),'一番目です。二番目です。三番目です。最後の一言');
 assert.deepEqual(await p.evaluate(()=>[chunks.length,played.length,new Set(played).size]),[4,4,4]);
 await begin();
 const long=Array.from({length:70},(_,i)=>'確認'+i+'です。').join('')+'終端';
 for(let i=0;i<long.length;i+=29)await push(long.slice(i,i+29));
 await finish();assert.equal(await spoken(),long);
 await begin();await push('ここまで。');await p.waitForFunction(()=>chunks.length===1);
 await click('stopReading');await push('停止後は表示だけ。');await finish();
 assert.equal(await spoken(),'ここまで。');assert.ok(await p.evaluate(()=>current.messages.at(-1).content.endsWith('表示だけ。')));
 await begin();await push('中断テスト。');await p.waitForFunction(()=>chunks.length===1);
 await click('send');await p.waitForFunction(()=>!job&&!speech);
 await begin();await push('予約の前の文。');
 await p.fill('#prompt','次の質問');await p.evaluate(()=>desk.enqueue());
 await p.evaluate(()=>{const done=window.finish;window.finish=null;done()});
 await p.waitForFunction(()=>typeof window.finish==='function');
 assert.equal(await spoken(),'予約の前の文。');assert.equal(await p.evaluate(()=>played.length),1);
 await push('予約の後の文。');await finish();
 assert.equal(await spoken(),'予約の前の文。予約の後の文。');assert.equal(await p.evaluate(()=>played.length),2);
 for(const mode of ['voice','off']){
  await p.evaluate(mode=>{opts.autoReadText=false;opts.earlySpeech=mode==='voice'},mode);
  await begin();await push('自動で読みません。');await finish();assert.equal(await spoken(),'');
 }
 await p.evaluate(()=>{window.more=null;chunks.length=played.length=0;opts.earlySpeech=true});
 await click('voiceTalk');
 await p.waitForFunction(()=>window.feed&&$('voiceTalk').dataset.phase==='listening');
 await p.evaluate(()=>{feed(900,.18);feed(2300)});
 await p.waitForFunction(()=>!!window.more);
 for(const [i,t] of ['最初の文。','同じ文。','同じ文。','途切れず続きます。'].entries()){
  await push(t);
  await p.waitForFunction(n=>played.length===n&&!!job&&!speech.playing,i+1);
 }
 await push('ここで終わり');await finish();
 assert.equal(await spoken(),'最初の文。同じ文。同じ文。途切れず続きます。ここで終わり');
 assert.equal(await p.evaluate(()=>played.length),5);
 await click('voiceTalk');
 console.log('PASS voice mode, 4 sentences before completion including intentional repeat, 5 audio starts');
 assert.deepEqual(errors,[]);console.log('PASS streaming, pauses, citations, fences, 70 sentences, playback count, final tail, stop, abort, off');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{mock.stdin.end();await browser?.close()});
