'use strict';
// Isolate the normal UI's routing. No microphone, model, web or filesystem access by actions.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const path=require('node:path'),root=path.resolve(__dirname,'..');
const portable=fs.existsSync(path.join(root,'portable.layout'));
const read=name=>fs.readFileSync(path.resolve(root,portable&&name.startsWith('optional/')?'..':'.',name),'utf8');
const outputs=[],messages=[],events=[],elements={};
const el=()=>({isConnected:true,addEventListener(){},setAttribute(){},after(){},cloneNode:el});
const ctx={document:{},crypto:require('node:crypto').webcrypto,AbortController,addEventListener(){},setTimeout,clearTimeout,
 $:id=>elements[id]??=el(),settings:{speech:false,web:true},audio:{},rows:[],selection:{lan:false},pictures:[],current:null,
 prefs:()=>ctx.settings.tuning,known:()=>ctx.rows,message:(role,line)=>{messages.push(line);return el()},followLog(){},refresh(){},
 call:async(path,data)=>{events.push(data);return {answer:'ok'}},confirm:()=>false};
ctx.settings.tuning={mediaFacts:false,notes:'猫の名前はミントです\n展示会の会場は大阪に変更'};
ctx.window=ctx;
vm.createContext(ctx);
for(const file of ['core/duplex.js','optional/workspace/focus.js','optional/workspace/voice_jobs.js','optional/workspace/voice_flow.js','desktop/voice_actions.js'])
 vm.runInContext(read(file),ctx);
const script=read('desktop/creation.js');
vm.runInContext(script.slice(script.indexOf('  function request(text)'),script.indexOf('  function readyFields')),ctx);
ctx.StrataCreate={request:ctx.request,playing:()=>false,playbackCommand:()=>false,stopPlayer(){},fromChat:(_,req)=>outputs.push(req)};
const ask=q=>ctx.VoiceActions.handle(q,true,[]);
function image(id,req){
 ctx.VoiceActions.created({feature:'image',id,title:req.source,prompt:'red hair, light sky',seed:27},
   {source:req.source,width:512,height:512},req,el());
}
(async()=>{
 await ask('絵は描ける？');await ask('じゃあ、それを作って');
 assert.match(outputs.at(-1).source,/星空/);
 ctx.rows.push({role:'user',content:'絵の案を出して'},{role:'assistant',content:'1. 湖の朝\n2. 花の小道'});
 await ask('2番目の案を描いて');assert.equal(outputs.at(-1).source,'花の小道');
 image('a',outputs.at(-1));
 for(const q of ['さっきの画像の背景だけ夜にして','髪の色を赤に変えて','もう少し明るくして']){
   const n=outputs.length;await ask(q);assert.equal(outputs.length,n+1,q);
   assert.equal(outputs.at(-1).options.seed,27);assert.equal(outputs.at(-1).options.change,q);
 }
 image('b',outputs.at(-1));await ask('同じ条件でもう一枚');
 assert.equal(outputs.at(-1).options.exactPrompt,'red hair, light sky');assert.equal(outputs.at(-1).options.seed,null);
 await ask('その画像の変更したところも歌詞に入れて');assert.match(outputs.at(-1).options.reference,/明るく/);
 await ask('一つ前の画像に戻して');assert.equal(messages.at(-1),'こちらの画像です。');
 await ask('この画像に似たものを作って');assert.equal(outputs.at(-1).source,'花の小道');
 await ask('さっき作った絵をテーマに歌って');assert.match(outputs.at(-1).options.reference,/花の小道/);
 await ask('今まで話していた内容で歌を作って');assert.match(outputs.at(-1).options.reference,/湖の朝/);
 const n=outputs.length;await ask('絵を作らないで');assert.equal(outputs.length,n);
 ctx.current={feature:'image',reply:{textContent:'30%'}};await ask('画像はもうできた？');assert.equal(messages.at(-1),'30%');ctx.current=null;
 await ask('展示会の会場はどこ？');assert.match(messages.at(-1),/大阪/);
 await ask('ミントの画像を作成');assert.doesNotMatch(outputs.at(-1).source,/猫の名前/);
 ctx.settings.tuning.mediaFacts=true;await ask('ミントの画像を作成');assert.match(outputs.at(-1).source,/猫の名前/);
 await ask('背景を夜に変更した女性の画像を作成');assert.doesNotMatch(outputs.at(-1).source,/展示会/);
 ctx.selection.lan=true;await ask('ミントの画像を作成');assert.doesNotMatch(outputs.at(-1).source,/猫の名前/);
 await ask('登録フォルダーから見積書を探して');assert.equal(events.at(-1).term,'見積書');
 await ask('裏でメモから旅行を探して');assert.equal(events.at(-1).op,'notes');
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(messages.at(-1),/^\d+番、旅行。ok$/);
 ctx.StandardSkills=require('../desktop/skills.js');
 await ask('その番号、メモには残していないよね？');
 assert.equal(events.at(-1).op,'memoStatus');assert.equal(events.at(-1).term,'その番号');
 ctx.StandardSkills={match:()=>({kind:'readMemo',term:'図書館'})};
 await ask('図書館のメモを確認して。');await new Promise(resolve=>setImmediate(resolve));
 assert.equal(messages.at(-1),'ok');
 const priorCall=ctx.call;let release;
 ctx.call=()=>new Promise(resolve=>{release=resolve});
 await ask('図書館のメモを確認して。');ctx.VoiceActions.reset();
 release({answer:'old memo'});await new Promise(resolve=>setImmediate(resolve));
 assert.ok(!messages.includes('old memo'));
 delete ctx.StandardSkills;ctx.call=priorCall;
 ctx.settings.tuning.barge='revise';ctx.current={question:'出発は朝です'};
 assert.match((await ask('訂正、昼からです')).continueHint,/出発は朝です/);
 ctx.current=null;ctx.selection.lan=false;
 ctx.rows.push({role:'user',content:'女性のイラストの案を二つ'},{role:'assistant',content:'1. 森の朝\\n2. 雨の夜\\nどちらも「黒髪」です。'.replaceAll('\\n','\n')});
 await ask('二番目の案を書いて。');assert.equal(outputs.at(-1).source,'雨の夜');
 ctx.rows.push({role:'user',content:'イラストの案を二つ'},{role:'assistant',content:'一つ目は、花。二つ目は、波打ち際。どちらも「黒髪」です。'});
 await ask('2番目の案を描いて。');assert.match(outputs.at(-1).source,/波打ち際/);
 ctx.rows.push({role:'user',content:'画像の候補を二つ'},{role:'assistant',content:'一つ目は、夕焼け。もう一つ目は、走る女性。'});
 await ask('2番目の案を描いて。');assert.match(outputs.at(-1).source,/走る女性/);
 ctx.rows.push({role:'user',content:'イラストの案を2つ、番号付きで出して。'},{role:'assistant',content:'黒髪の女性が公園で読書。\n黒髪の女性が駅で傘をさす。'});
 await ask('2番目の案を描いて。');assert.match(outputs.at(-1).source,/駅で傘/);
 await ask('絵はかける？');await ask('じゃあ、それを作って。');assert.match(outputs.at(-1).source,/星空/);
 ctx.rows.push({role:'user',content:'海の楽しみは？'},{role:'assistant',content:'海に行きたいですね。砂浜の散歩や水泳ができます。'});
 assert.match((await ask('要点だけ')).continueHint,/砂浜/);
 ctx.VoiceActions.reset();
 // A stop can arrive after audio starts but before the final token commits.
 // The model must not get an unplayed fragment, or a stale attachment.
 {
   const q='電車が走る様子を話して',line='線路は海のそばです。',rest='受信途中の断片';
   const play={wav:{id:4},text:line,start:10,src:{playbackRate:{value:1}}};
   const src={question:q,answer:line+rest,track:true,completed:0,segment:{start:0}};
   ctx.info={tts:true};ctx.audio.context={currentTime:11.6};ctx.settings.speech=true;
   ctx.phase=()=>{};ctx.current=null;
   const continuation=()=>ask('さっきの続きから話して。');
   const book=(opts={})=>ctx.VoiceActions.bookmark({...src,...opts},play);
   book();
   const action=await continuation();
   assert.equal(action.interrupted.heard,'');assert.equal(action.interrupted.kind,'continue');
   assert(!JSON.stringify(action.interrupted).includes(rest));
   assert(action.replay,'interrupted clause should finish on the device');
   const rehearsal=()=>ctx.current={track:true,ttsController:new AbortController(),reply:el()};
   let played=0;
   ctx.audio.play=async(wav,text,signal,rate,volume,offset)=>{
     assert.equal(wav,play.wav);assert.equal(text,line);assert(Math.abs(offset-1.52)<1e-6);
     assert.equal(action.interrupted.heard,'');played++
   };
   assert(await ctx.VoiceActions.rejoin(rehearsal(),action));
   assert.equal(played,1);assert.equal(action.interrupted.heard,line);
   assert(!JSON.stringify(action.interrupted).includes(rest));ctx.current=null;
   book();const again=await continuation();
   ctx.audio.play=async()=>{ctx.audio.context.currentTime=12;ctx.VoiceActions.bookmark(ctx.current,play);ctx.current=null};
   assert(!(await ctx.VoiceActions.rejoin(rehearsal(),again)));
   assert.equal(again.interrupted.heard,'');
   const retry=await continuation();assert(Math.abs(retry.replay.point.offset-1.92)<1e-6);
   ctx.settings.speech=false;book({saved:true});await continuation();
   assert.equal(messages.at(-1),line+rest);
   book({attached:true});const hidden=await continuation();
   assert(!hidden?.interrupted&&!hidden?.continueHint);
   assert(!messages.at(-1).includes(rest));
   book({research:true});assert(!(await continuation())?.continueHint);
   ctx.settings.speech=true;book();
   const reduced=await ask('一つだけにして。');
   assert(!reduced?.replay);
 }
 {
 ctx.VoiceActions.reset();
 vm.runInContext(read('desktop/skills.js'),ctx);
 ctx.contextRows=()=>[{role:'user',content:'展示会の会場は東ホール'}];
 const keep='この調査結果を、出展ごと残して。';
 const n=events.length;
 await ask(keep);
 assert.match(messages.at(-1),/結果はありません/);
 assert.equal(events.length,n);
 await ctx.VoiceActions.handle(keep,false,[]);
 assert.equal(events.length,n);
 ctx.VoiceActions.rememberSearch({query:'上野駅からのアクセス',sources:[{title:'公式',url:'https://example.org/'}]},'駅から徒歩5分です。');
 await ask(keep);
 assert.match(messages.at(-1),/作業一覧に残しました/);
 assert.equal(events.length,n+1);
 }
 {
  ctx.VoiceActions.reset();
  ctx.searchReferences=()=>el();
  const test='今の徒歩時間で午後2時に着くには何時に駅を出ればいい？';
  const evidence='今の答えは何を見たの？出典を見せて。';
  const source={query:'駅からの所要時間',provider:'Web調査 · 交通案内の照合',sources:[{kind:'page',url:'https://example.org/'}],
   walk:{destination:'中央科学館',choices:[{origin:'白川駅',minutes:8}]}};
  const remember=()=>ctx.VoiceActions.rememberSearch(source,'徒歩8分です。');
  const n=events.length;
  await ask(test);assert.match(messages.at(-1),/確認できません/);
  ctx.rows.push({role:'assistant',content:'徒歩8分です。'});
  remember();
  const numbers={...source,review:[{excerpt:'別館は18分。本館なら駅から8分。別の路線は10分。'}]};
  ctx.VoiceActions.rememberSearch(numbers,'徒歩8分です。');
  await ask('その数字の出典は？');assert.match(messages.at(-1),/8分.*1番/);
  await ask('その5分の根拠を見せて。');assert.match(messages.at(-1),/見つかりません/);
  ctx.VoiceActions.rememberSearch(numbers,'徒歩8分か10分です。');
  await ask('その時間の出典は？');assert.match(messages.at(-1),/8分、10分/);
  await ask('10分のほう。');assert.match(messages.at(-1),/10分.*1番/);
  remember();
  await ask(evidence);assert.match(messages.at(-1),/本文を確認したページが1件/);
  await ask('最後に調べた内容と出典をもう一度見せて。');assert.match(messages.at(-1),/徒歩8分/);
  await ask(test);assert.match(messages.at(-1),/13時52分/);
  ctx.rows.push({role:'user',content:'別件'},{role:'assistant',content:'いいね。'});
  await ask(evidence);assert.match(messages.at(-1),/出典はありません/);
  const backup=ctx.settings.tuning;
  ctx.settings.tuning={...backup,contextMode:'recent',turns:1};
  await ask(test);assert.match(messages.at(-1),/確認できません/);
  remember();
  await ask(test);assert.match(messages.at(-1),/13時52分/);
  ctx.settings.tuning.contextMode='off';
  await ask(test);assert.match(messages.at(-1),/今の設定/);
  ctx.settings.tuning=backup;
  ctx.VoiceActions.clearGuide();
  await ask(test);assert.match(messages.at(-1),/確認できません/);
  remember();
  ctx.VoiceActions.clearReferences();
  await ask(test);assert.match(messages.at(-1),/確認できません/);
  ctx.rows.length=0;
  assert.equal(events.length,n);
 }
 {
  ctx.VoiceActions.reset();
  const start=events.length,created=outputs.length;
  for(const task of ['Web検索をオンに戻して。','海辺の絵を作って。','3分後に教えて。','名前は夏だとメモして。','富士山の標高を調べて。']){
   assert.equal(vm.runInContext("StrataFlow",ctx).quotedRequest('そのまま復唱して。'+task),task);
   assert((await ask('そのまま復唱して。'+task)).literal);
   await ask('そのまま復唱して。');
   assert.match(messages.at(-1),/次に聞いた/);
   await ask(task);
   assert.equal(messages.at(-1),task);
  }
  await ask('次の文をそのまま読んで。');
  await ask('取り消し。');assert.match(messages.at(-1),/やめました/);
  await ask('そのまま復唱して。');ctx.VoiceActions.cancelPrompt('ストップ。');
  assert.match(messages.at(-1),/やめました/);
  for(const clear of [()=>ctx.VoiceActions.reset(),()=>ctx.VoiceActions.reset(false),()=>ctx.VoiceActions.clearReferences()]){
   await ask('そのまま復唱して。');clear();
   assert((await ask('そのまま復唱して。Web検索をオンにして。')).literal);
  }
  assert.equal(events.length,start);assert.equal(outputs.length,created);
 }
 ctx.VoiceActions.reset();console.log('PASS normal-screen actions, references, notes, consent and revision');
})().catch(e=>{console.error(e);process.exitCode=1});
