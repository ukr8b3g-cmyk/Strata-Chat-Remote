const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const mock=require('node:child_process').spawn('python',['-B','tests/mock.py'],{stdio:['pipe','pipe','inherit']});
let browser;
(async()=>{
 const url=await new Promise((ok,bad)=>{mock.stdout.once('data',d=>ok(d.toString().trim()));mock.on('exit',()=>bad(Error('mock exited')))});
 browser=await chromium.launch({channel:process.env.TEST_BROWSER_CHANNEL||'msedge',args:['--disable-gpu']});
 const p=await browser.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5000);
 await p.goto(url);await p.waitForFunction(()=>!!config);
 if(!await p.isVisible('#network'))await p.click('#setup');
 await p.fill('#secret','mock-12345');await p.click('#saveKey');
 await p.waitForFunction(()=>config.saved&&!$('network').open&&$('model').value);
 const b=p.locator('#emojiToggle');
 assert.equal(await b.innerText(),'絵文字 オフ');
 assert.equal(await b.getAttribute('aria-pressed'),'false');
 for(const enabled of [true,false]){
  await b.click();await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value);
  assert.equal(await b.getAttribute('aria-pressed'),String(enabled));
  assert.equal(await b.innerText(),enabled?'絵文字 オン':'絵文字 オフ');
 }
 for(const width of [390,780,1099,1280]){
  await p.setViewportSize({width,height:790});
  assert(await p.evaluate(()=>['emojiToggle','send','web','mic'].every(id=>{
   const el=$(id),r=el.getBoundingClientRect();
   return r.width>0&&r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  })),String(width));
 }
 const code='\x60x="😊"\x60\n\x60\x60\x60js\nconst s="🎉";\n\x60\x60\x60';
 const sample='はじめ😊✨👩🏽‍💻🇯🇵❤️1️⃣おわり！1 # © → 3.14 𠮷野家 '+code;
 const plain='はじめおわり！1 # © → 3.14 𠮷野家 '+code;
 assert.equal(await p.evaluate(t=>replyProse(t),sample),plain);
 assert.equal(await p.evaluate(()=>spokenProse('一つ😊。二つ✨。')),'一つ。二つ。');
 await p.evaluate(()=>{
  opts.autoName=false;opts.webDefault='off';opts.autoReadText=false;
  const orig=window.fetch;
  window.fetch=(u,init)=>{
   if(u!=='/chat')return orig(u,init);
   window.sent=JSON.parse(init.body).messages;
   return Promise.resolve(new Response(new ReadableStream({start(c){
    const emit=o=>c.enqueue(new TextEncoder().encode(JSON.stringify(o)+'\n'));
    window.more=t=>emit({text:t});window.finish=()=>{emit({done:true});c.close()};
   }})));
  };
 });
 await p.fill('#prompt','こんにちは😊');await p.click('#send');await p.waitForFunction(()=>!!window.more);
 assert(await p.evaluate(()=>sent[0].role==='system'&&sent[0].content.includes('絵文字')&&sent.at(-1).content==='こんにちは😊'));
 const txt='.msg.assistant .text';
 for(const [chunk,want] of [['一。😊👩','一。'],['🏽‍','一。'],['💻二。✨','一。二。']]){
  await p.evaluate(t=>more(t),chunk);
  await p.waitForFunction(t=>current.messages.at(-1).content.endsWith(t),chunk);
  await p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok()))));
  assert.equal(await p.textContent(txt),want);
 }
 await p.evaluate(()=>window.finish());await p.waitForFunction(()=>!job);
 assert.equal(await p.textContent(txt),'一。二。');
 assert.equal(await p.textContent('.msg.user .text'),'こんにちは😊');
 await b.click();assert.equal(await p.textContent(txt),'一。😊👩🏽‍💻二。✨');
 await b.click();assert.equal(await p.textContent(txt),'一。二。');
 assert.equal(await p.evaluate(()=>current.messages.at(-1).content),'一。😊👩🏽‍💻二。✨');
 await b.click();
 await p.evaluate(()=>{window.more=null});
 await p.fill('#prompt','もう一度');await p.click('#send');await p.waitForFunction(()=>!!window.more);
 assert(await p.evaluate(()=>sent[0].role==='system'&&sent[0].content.includes('内容に合う絵文字')&&!sent[0].content.includes('回答の文章には絵文字')));
 await p.evaluate(()=>{more('✨');window.finish()});await p.waitForFunction(()=>!job);
 assert.equal(await p.locator(txt).last().textContent(),'✨');
 await b.click();
 assert.match(await p.locator(txt).last().innerText(),/絵文字のみ/);
 assert.equal(await p.locator(txt).first().textContent(),'一。二。');
 await b.click();assert.equal(await p.locator(txt).first().textContent(),'一。😊👩🏽‍💻二。✨');
 await p.evaluate(()=>{window.more=null});
 await p.fill('#prompt','こんにちは');await p.click('#send');await p.waitForFunction(()=>!!window.more);
 await p.evaluate(()=>more('こんにちは！'));await p.waitForFunction(()=>current.messages.at(-1).content==='こんにちは！');
 assert.equal(await p.locator('.reply-emoji').count(),0);
 await p.evaluate(()=>window.finish());await p.waitForFunction(()=>!job);
 assert.equal(await p.locator(txt).last().textContent(),'こんにちは！ 👋');
 assert.equal(await p.locator('.reply-emoji').count(),1);
 assert.deepEqual(await p.evaluate(()=>{const m=current.messages.at(-1);return [m.content,messageText(m),spokenProse(m.content)]}),Array(3).fill('こんにちは！'));
 await b.click();assert.equal(await p.locator(txt).last().textContent(),'こんにちは！');
 await b.click();assert.equal(await p.locator(txt).last().textContent(),'こんにちは！ 👋');
 assert.equal(await p.evaluate(()=>replyAccent('絵文字をつけて挨拶して','こんにちは')),'👋');
 assert.equal(await p.evaluate(()=>replyAccent('話そう','いいよ')),'💬');
 for(const pair of [['テスト','こんにちは😊'],['こんにちは','\x60x\x60です。'],['翻訳して','Hello!'],['絵文字なしで','いいですよ。'],['病気でつらい','大変ですね。'],['出力','{"x":"こんにちは"}']]){
  assert.equal(await p.evaluate(args=>replyAccent(...args),pair),'');
 }
 assert.deepEqual(errors,[]);
 console.log('PASS emoji: toolbar, persistence, request, stream, history, Unicode, code, speech text');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await browser?.close();mock.stdin.end()});
