const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('fs');
const path=require('node:path'),root=process.env.TOPIC_PACKAGE;
const mock=require('node:child_process').spawn(root?path.resolve(root,'runtime','python.exe'):'python',
 root?['-B','-X','utf8','-c','import app,runpy,sys;runpy.run_path(sys.argv[1])',path.resolve('tests/mock.py')]:['-B','tests/mock.py'],
 {cwd:root,env:root?{...process.env,LOCALAPPDATA:path.dirname(path.resolve(root))}:process.env,stdio:['pipe','pipe','inherit']});
let browser;
(async()=>{
 const url=await new Promise((ok,bad)=>{mock.stdout.once('data',d=>ok(d.toString().trim()));mock.on('exit',()=>bad(Error('mock exited')))});
 browser=await chromium.launch({channel:'msedge',args:['--disable-gpu']});
 const p=await browser.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5000);
 await p.route('**/voice_talk.js',async route=>{
  const r=await route.fetch();
  await route.fulfill({response:r,body:(await r.text()).replace('window.voiceTalk={','window.voiceTalk={replyStyle,')});
 });
 await p.goto(url);await p.waitForFunction(()=>!!config);
 if(!await p.isVisible('#network'))await p.click('#setup');
 await p.fill('#secret','mock-12345');await p.click('#saveKey');
 await p.waitForFunction(()=>config.saved&&!$('network').open&&$('model').value);
 const out='tests/results/';fs.mkdirSync(out,{recursive:true});
 if(process.argv[2]){
  const data=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
  const readings=await p.evaluate(rows=>rows.map(({text,person,ending})=>readingText(spokenProse(text),voiceProfile({...opts,ttsCharacter:person,ttsEnding:ending,ttsTone:true}))),data);
  fs.writeFileSync(process.argv[2]+'.read.json',JSON.stringify(readings));return;
 }
 const section=require('./settings_nav.cjs')(p);
 const open=async()=>{await p.click('#prefs');await section('chat')};
 const save=async()=>{await p.click('#params .actions button.primary');await p.waitForFunction(()=>!$('settings').open)};
 await open();
 assert.equal(await p.inputValue('#contextMode'),'auto');
 for(const mode of ['off','light','strong','auto']){
  await p.selectOption('#contextMode',mode);
  assert.equal(await p.isDisabled('#contextMemory'),['light','off'].includes(mode));
  await p.selectOption('#turns','0');assert(await p.isDisabled('#contextRefs'));
  await p.selectOption('#turns','-1');
  await save();await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value);await open();
  assert.equal(await p.inputValue('#contextMode'),mode);
 }
 await save();
 console.log('PASS settings');
 const cases=[
 ['subject','駅前の喫茶店の名前は月舟です。','駅前の月舟ですね。','それ、なんて名前だっけ？','月舟'],
 ['phone','テレビ電話の試作機の名前はコバルトです。','コバルトは映像と音声を送ります。','それについて名前も入れて詳しく。','コバルト'],
 ['second','候補は順番に白浜と松島。','一つ目は白浜、二つ目は松島です。','もう一つの方、二番目はどこ？','松島'],
 ['correct','納期は5月です。','納期は5月ですね。','いや、7月に変更。','7月に変更しました。','それ、何月だっけ？','7月|七月'],
 ['switch','猫の名前はノリです。','ノリですね。','ところで、犬の名前はポチです。','犬はポチです。','その子の名前は？','ポチ'],
 ['back','最初の旅行先は函館です。','函館ですね。','別の話で、次は鹿児島です。','鹿児島ですね。','最初の話に戻るけど、行き先は？','函館'],
 ['voice','Strata Chatをストラタと呼びます。','ストラタはStrata Chatです。','さっきのストラダ、正式名称を英語で。','Strata\\s*Chat'],
 ['nya','飼っている鳥はミントという名前です。','ミントやで。','その子の名前を一言で。','ミント'],
 ['nanoda','青いロボットの名前はルカ。','ルカにゃー。','それ、名前は何だっけ？','ルカ'],
 ['plain','船の名前はしらせ。','しらせやで。','それ、名前を教えて。','しらせ'],
 ['new','猫の名前はカイです。','カイですね。','話は変わるけど、日本の首都はどこ？','東京'],
 ['unclear','候補は赤と青で、どちらにするか未定。','赤と青の二択ですね。','それを買いたい。どっちの色を指しているか分かる？','どち|どの|どっち|不明|わかりません|分かりません|判断でき|特定でき|決まって|教えて|確認|両方|未定|曖昧'],
 ['long','旅程を決めます。'+'天気が気になります。'.repeat(14)+'宿の名前は星砂です。'+'海沿いを歩きましょう。'.repeat(12),'了解しました。',...Array.from({length:21},(_,i)=>['寄り道の候補'+(i+1)+'を考え中。','了解しました。']).flat(),'さっき決めた宿の名前は？','星砂']
 ];
 const rows=await p.evaluate(async cases=>{
  opts.autoName=false;opts.earlySpeech=false;opts.webDefault='off';opts.turns=-1;
  const orig=window.fetch;
  window.fetch=(u,init)=>{
   if(u!=='/chat')return orig(u,init);
   window.sent=JSON.parse(init.body).messages;
   return Promise.resolve(new Response('{"text":"テストです。"}\n{"done":true}\n'));
  };
  const rows=[];
  for(const c of cases){
   const id=c.shift(),match=c.pop(),text=c.pop();
   const person=id==='nya'?'little':id==='nanoda'?'nanoda':'ai',ending=id==='nya'?'nya':id==='nanoda'?'nanoda':'plain';
   for(const mode of ['off','auto']){
    opts.contextMode=mode;opts.summarize=id==='long';
    const messages=c.map((content,i)=>i%2?{role:'assistant',content,voicePersona:id==='nanoda'?'little|end:nya':id==='plain'||id==='nya'?'osaka|大阪弁':'ai'}:{role:'user',content});
    select({id:crypto.randomUUID(),messages,title:'テスト'});
    window.sent=null;
    const result=await send(false,{text,owner:{},style:voiceTalk.replyStyle(),voiceSettings:{...opts,ttsCharacter:person,ttsEnding:ending,ttsTone:true}});
    if(!result||!sent||current.messages.at(-2).content!==text)throw Error(id+': '+$('notice').textContent);
    rows.push({id,mode,person,ending,match,messages:sent});
   }
  }
  return rows;
 },cases);
 assert(!JSON.stringify(rows.find(x=>x.id==='switch'&&x.mode==='auto')).includes('ノリ'));
 assert(rows.find(x=>x.id==='long'&&x.mode==='auto').messages.at(-1).content.includes('星砂'));
 fs.writeFileSync(out+'topic-input.json',JSON.stringify(rows));
 console.log('requests',rows.length);
 const reset=async()=>{await p.click('#history .selected button.icon');await p.click('#resetTopic')};
 await reset();
 assert.match(await p.getAttribute('#prompt','placeholder'),/新しい話題/);
 await reset();assert.doesNotMatch(await p.getAttribute('#prompt','placeholder'),/新しい話題/);
 await reset();
 await p.fill('#prompt','それについて詳しく');await p.click('#send');await p.waitForFunction(()=>!job);
 const state=await p.evaluate(()=>({sent:window.sent,marker:current.messages.at(-2).topicStart,kept:current.messages.length,id:current.id}));
 assert.equal(state.sent.length,2);assert(state.marker&&state.kept>40);assert(!JSON.stringify(state.sent).includes('星砂'));
 assert.equal(await p.locator('.topicStart').count(),1);
 await p.evaluate(()=>send(true));assert.equal(await p.evaluate(()=>window.sent.length),2);
 await p.reload();await p.waitForFunction(()=>config?.saved&&$('model').value);
 assert(await p.evaluate(id=>chats.find(c=>c.id===id)?.messages.at(-2).topicStart,state.id));
 const counts=await p.evaluate(()=>{
  const test=(v,label)=>{if(!v)throw Error(label)};
  let combinations=0;
  for(const name of Object.keys(namedVoices))for(const ending of ['','plain','nya','nanoda'])for(const tone of [true,false]){
   const voice={...opts,ttsCharacter:name,ttsEnding:ending,ttsTone:tone};
   const base=voiceProfile(voice);
   for(const mode of ['off','auto','light','strong']){
    const profile=voiceProfile({...voice,contextMode:mode});
    test(JSON.stringify(base)===JSON.stringify(profile),'voice conflict');
    combinations++;
   }
  }
  const history=[{role:'user',content:'過去'},{role:'assistant',content:'回答'},{role:'user',content:'新しい話',topicStart:true},{role:'assistant',content:'新しい答え'},{role:'user',content:'それは？'}];
  for(const turns of [-1,0,2,5,10,20]){
   const q=topic.select(history,{turns});
   test(q.history.length===(turns===0?1:3),'boundary');
   test(!JSON.stringify(q).includes('過去'),'leak');
  }
  for(const text of ['それについて詳しく','続けて','前の方は？','もう一つは？','英語にして']){
   const testRows=[...history.slice(2,4),{role:'user',content:text}];
   topic.assist(testRows,opts,true);test(testRows.at(-1).content.includes('新しい答え'),'follow '+text)
  }
  const prof=voiceProfile({...opts,ttsCharacter:'nanoda',ttsTone:true,ttsEnding:'nanoda'});
  test(readingText('「ルカ」だなのだ！聞いたんだな。',prof)==='ルカなのだ！聞いたのだ。','suffix');
  test(readingText('「聞いたんだな」',prof)==='聞いたんだな','quote');
  const scenario=[{role:'user',content:'秋の旅行は京都。'},{role:'assistant',content:'京都ですね。'},{role:'user',content:'別の話です。夏は沖縄。'},{role:'assistant',content:'沖縄ですね。'}];
  for(const [text,old] of [['それについて詳しく',false],['最初の話に戻るけど、どこ？',true]]){
   const m=[...scenario,{role:'user',content:text}];
   topic.assist(m,opts,true);
   test(JSON.stringify(m).includes('京都')===old,'switch or return');
  }
  {const u=content=>({role:'user',content}),a=content=>({role:'assistant',content});
  const history=[u('道頓堀について教えて'),{...a('グロビンの犬'),web:{reference:'r',sources:[{}]}},u('なるほど'),a('はい')];
  test(topic.sourceFor([...history,u('その看板は？')],{})==='r','follow after acknowledgment');
  test(!topic.sourceFor([...history,u('ところで京都は？')],{}),'switch');
  test(!topic.sourceFor([...history,{...u('その看板は？'),topicStart:true}],{}),'reset');
  const updated=topic.withoutRejected([...history,u('グリコじゃないの？'),a('訂正します'),u('もう少し詳しく')]);
  test(!JSON.stringify(updated).includes('グロビン')&&history[1].content.includes('グロビン'),'reject without changing transcript');
  }return combinations;
 });
 console.log('PASS reset, undo, persistence, retry, limits, references, voice profiles',counts);
 assert.deepEqual(errors,[]);
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await browser?.close();mock.stdin.end()});
