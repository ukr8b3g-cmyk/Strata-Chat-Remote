const {spawn}=require('node:child_process'),assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const path=require('node:path'),root=process.env.TEST_INSTALL_ROOT;
const command=root ? path.resolve(root,'runtime','python.exe') : 'python';
const args=root ? ['-B','-X','utf8','-c',"import app,runpy,pathlib,sys;assert pathlib.Path(app.__file__).parent==pathlib.Path.cwd();runpy.run_path(sys.argv[1])",path.resolve('tests/mock.py')] : ['-B','tests/mock.py'];
const mock=spawn(command,args,{cwd:root,stdio:["pipe","pipe","inherit"]});
let browser;
(async()=>{
 const url=await new Promise((resolve,reject)=>{mock.stdout.once('data',d=>resolve(d.toString().trim()));mock.on('exit',()=>reject(Error('mock exited')))});
 const flags=['--disable-gpu','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'];
 if(process.env.TEST_WAV)flags.push('--use-file-for-fake-audio-capture='+process.env.TEST_WAV);
 browser=await chromium.launch({args:flags,headless:!process.env.TEST_BACKGROUND,ignoreDefaultArgs:process.env.TEST_BACKGROUND?['--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling']:undefined,channel:process.env.TEST_BROWSER_CHANNEL});
 const p=await browser.newPage({viewport:{width:1280,height:800}});
 p.setDefaultTimeout(4500);
 const errors=[];p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)});
 const click=s=>p.locator(s).first().click(),has=t=>p.getByText(t,{exact:false}).first().waitFor();
 const goSettings=require("./settings_nav.cjs")(p);
 const saveSettings=async()=>{
  await click('#params .primary');
  await p.locator('#settings').waitFor({state:'hidden'});
 };
 await p.goto(url);
 assert.equal((await fetch(url+'/init',{method:'POST',body:'{}'})).status,403);
 await has('キー未設定');
 if(process.env.PREVIEW)await p.screenshot({path:'tests/desktop.png'});
 if(!await p.isVisible('#network'))await click('#setup');await p.fill('#secret','wrong');await click('#saveKey');await has('401');
 await p.reload();await has('キー未設定');
 if(!await p.isVisible('#network'))await click('#setup');await p.fill('#secret','mock-12345');await click('#saveKey');await has('接続済み');
 await p.reload();await has('接続済み');
 if(process.env.TEST_CONTINUITY){await require('./continuity.cjs')(p,click,goSettings,saveSettings);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_SHARE){await require('./share_ui.cjs')(p,click);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_RECALL){await require('./memory_ui.cjs')(p,click,saveSettings);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_ECO){await require('./eco_ui.cjs')(p,click,saveSettings);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_DIALOGUE){await require('./dialogue_guard.cjs')(p);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_HAAS15){await require('./haas_ui.cjs')(p,click,saveSettings,has);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_SETTINGS_PAGES){await require('./settings_pages.cjs')(p,click,saveSettings);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_RELOAD){
  const failed=[],loads={};
  p.on('requestfailed',r=>{if(r.resourceType()==='script')failed.push([r.url(),r.failure()])});
  p.on('response',r=>{if(r.request().resourceType()==='script'){
   const key=new URL(r.url()).pathname;
   if(!r.ok())failed.push([key,r.status()]);
   loads[key]=(loads[key]||0)+1;
  }});
  for(let i=0;i<Number(process.env.TEST_RELOAD);i++){
   if(i%2===0){
    await click('#chooseModel');await click('#modelSettings');await has('配信中のモデルは1件');
    await click('#picker .primary');
   }
   await p.reload();
   assert.deepEqual(failed,[]);assert.deepEqual(errors,[]);
   await has('接続済み');
   assert.equal(await p.evaluate(()=>typeof saveConnection),'function');
  }
  assert.equal(loads['/app.js'],Number(process.env.TEST_RELOAD));
  console.log('PASS reload',loads);return;
 }
 if(process.env.TEST_MODEL_UI){await require('./model_ui.cjs')(p,click,saveSettings);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_CONTINUITY){await require('./continuity.cjs')(p,click,goSettings,saveSettings);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_SHARE){await require('./share_ui.cjs')(p,click);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_RECALL){await require('./memory_ui.cjs')(p,click,saveSettings);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_ECO){await require('./eco_ui.cjs')(p,click,saveSettings);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_DIALOGUE){await require('./dialogue_guard.cjs')(p);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_HAAS15){await require('./haas_ui.cjs')(p,click,saveSettings,has);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_HEADER){
  const snap=process.env.TEST_HEADER;
  const capture=tag=>p.screenshot({path:snap+'-'+tag+'.png',animations:'disabled'});
  await p.evaluate(()=>$('exitApp').hidden=false);
  const profiles=await p.evaluate(()=>{config.profiles['lm-lan'].host='192.168.1.20';return config.profiles});
  const long='qwen4-35b-a3b-gsq-rco-iq3_xxs-abliterated-extra-long-variant';
  let fail=true,live=['qwen3.5-4b'];
  await p.route('**/model-action',route=>{
   const a=route.request().postDataJSON();
   if(a.action==='prepare'&&a.loadNow)live=[a.model];
   return route.fulfill({json:{done:true}});
  });
  await p.route('**/verify',async route=>{
   const {endpoint,model}=route.request().postDataJSON();
   if(endpoint==='strata')return route.continue();
   if(endpoint==='lm-lan'&&fail)return route.fulfill({json:{error:'テスト用接続失敗'}});
   const models=['qwen3.5-2b','qwen3.5-4b',long];
   return route.fulfill({json:{endpoint,profiles,models,model:model||models[0],port:1234,live,reasoning:{'qwen3.5-2b':['off','on'],'qwen3.5-4b':['off','on']}}});
  });
  const pickServer=async n=>{await click('#connection');await p.locator('#serverList button').nth(n).click();await p.waitForFunction(()=>!changingServer)};
  await click('#connection');await click('#connection');assert.ok(!await p.isVisible('#serverMenu'));
  await pickServer(2);await has('テスト用接続失敗');
  assert.equal(await p.evaluate(()=>config.endpoint),'strata');
  assert.match(await p.innerText('#host'),/Strata/);
  assert.match(await p.innerText('#modelLabel'),/Compact/);
  await pickServer(1);await has('Qwen3.5 2B');
  await click('#connection');await capture('server');
  await p.keyboard.press('Escape');assert.ok(await p.evaluate(()=>document.activeElement===$('connection')));
  await click('#chooseModel');await capture('model');
  await p.keyboard.press('ArrowDown');await p.keyboard.press('Enter');
  await p.waitForFunction(()=>!switching);
  assert.equal(await p.inputValue('#model'),'qwen3.5-4b');
  await click('#connection');await click('#editConnection');await capture('settings');
  await p.click('#endpoint');await capture('options');await p.keyboard.press('Escape');
  await click('#network [data-close]');
  fail=false;await pickServer(2);assert.equal(await p.inputValue('#model'),'qwen3.5-2b');
  await pickServer(1);assert.equal(await p.inputValue('#model'),'qwen3.5-4b');
  await click('#chooseModel');await p.locator('#quickModels button').last().click();
  await p.waitForFunction(()=>!switching);assert.equal(await p.inputValue('#model'),long);
  await p.evaluate(()=>{busy(true)});
  for(const id of ['connection','chooseModel','refresh'])assert.ok(await p.isDisabled('#'+id));
  await p.evaluate(()=>{busy(false)});
  for(const width of [1440,1024,901,800,621,620,490,390,340,320]){
   await p.setViewportSize({width,height:760});
   await p.evaluate(w=>{collapse(w<=900);document.documentElement.classList.toggle('light',w===901||w===390)},width);
   const row=await p.evaluate(()=>{const h=document.querySelector('header');return [h.scrollWidth,h.clientWidth,$('chooseModel').clientWidth,$('modelLabel').clientWidth]});
   console.log(width,row);
   assert.ok(row[0]<=row[1]&&row[3]>15);
   await click('#chooseModel');
   assert.ok(await p.locator('#modelMenu').evaluate(el=>el.getBoundingClientRect().right<=innerWidth&&el.scrollWidth<=el.clientWidth));
   if([901,390].includes(width))await capture(width);
   await p.keyboard.press('Escape');
  }
  assert.deepEqual(errors,[]);console.log('PASS header menus, failure recovery, per-host choices, key navigation, 10 widths');return;
 }
 if(process.env.TEST_MIU){
  const result=await p.evaluate(async()=>{
   const profile=voiceProfile(opts);
   const fresh=await api('init');
   const event=acting.decide({...opts,actingLevel:'rich'},profile,'合格おめでとう！');
   if(!fresh.miuReady||!config.miuReady||profile.tts.speaker!=='miu'||profile.tts.mode!=='fixed'||event.event==='chuckle')throw Error('Miu not initialized '+JSON.stringify([fresh.miuReady,config.miuReady,profile.tts.speaker,profile.tts.mode,event.event]));
   return profile.tts;
  });
  await click('#prefs');await goSettings('voice');
  assert.match(await p.locator('#ttsCharacter option:checked').textContent(),/^ミュー/);
  await p.locator('#ttsCharacter').evaluate(e=>e.scrollIntoView({block:'center'}));
  await p.screenshot({path:process.env.TEST_MIU+'/default.png'});
  await p.selectOption('#ttsCharacter','yui');await saveSettings();
  await p.reload();await has('接続済み');
  assert.equal(await p.evaluate(()=>opts.ttsCharacter),'yui');
  assert.deepEqual(errors,[]);console.log('PASS fresh MP3 decode and cache, default Miu, preserved Yui',result.speaker);return;
 }
 if(process.env.TEST_LOGIN){
  const root=process.env.TEST_LOGIN;
  let windows=[],loads=[],deny=false;
  await p.route('**/window',route=>{
   windows.push(route.request().postDataJSON());
   return route.fulfill({json:deny?{error:'テスト登録エラー'}:{}});
  });
  await p.route('**/model-action',route=>{
   loads.push(route.request().postDataJSON());
   return route.fulfill({json:{error:'テスト中断'}});
  });
  await p.evaluate(()=>{config.desktop='test';config.autoLaunch=false});
  await click('#prefs');
  assert.equal(await p.inputValue('#ttsMode'),'fixed');
  assert.equal(await p.isChecked('#autoLaunch'),false);
  await goSettings('display');await p.check('#autoLaunch');await p.selectOption('#startup','tray');
  await p.locator('#autoLaunch').evaluate(el=>el.scrollIntoView({block:'center'}));
  await p.screenshot({path:root+'-startup.png'});
  await saveSettings();
  assert.equal(windows.at(-1).autoLaunch,true);assert.equal(windows.at(-1).startup,'tray');
  await click('#prefs');assert.ok(await p.isChecked('#autoLaunch'));
  await goSettings('display');await p.uncheck('#autoLaunch');deny=true;await click('#params .primary');
  await has('テスト登録エラー');assert.ok(await p.isVisible('#settings'));deny=false;
  await goSettings('voice');await p.selectOption('#ttsMode','fixed');await saveSettings();
  assert.equal(windows.at(-1).autoLaunch,false);
  await p.reload();await has('接続済み');
  assert.equal(await p.evaluate(()=>opts.ttsMode),'fixed');
  await click('#prefs');await goSettings('voice');await p.selectOption('#ttsCharacter','gent');
  assert.equal(await p.inputValue('#ttsMode'),'fixed');
  await click('#reset');assert.equal(await p.inputValue('#ttsMode'),'fixed');
  await saveSettings();
  assert.equal(await p.inputValue('#talkModeVoice'),'fixed');
  await click('#chooseModel');await click('#modelSettings');await click('#enableRemote');await click('#seeNumber');await click('#pairButton');
  await has('2件のモデルを確認しました');
  await p.waitForFunction(()=>!$('reloadModels').disabled);
  await p.selectOption('#installed',{index:0});
  for(const width of [1280,390]){
   await p.setViewportSize({width,height:780});await click('#loadInstalled');
   await p.locator('#confirmLoad').waitFor();
   assert.match(await p.textContent('#loadTarget'),/GSQ/);
   assert.ok(await p.evaluate(()=>Math.abs($('confirmLoad').getBoundingClientRect().y+$('confirmLoad').offsetHeight/2-innerHeight/2)<2));
   await p.screenshot({path:root+'-dialog-'+width+'.png'});
   if(width===390)await click('#confirmLoad .icon');else await p.keyboard.press('Escape');
   assert.equal(loads.length,0);assert.ok(await p.isVisible('#picker'));
  }
  await click('#loadInstalled');await click('#acceptLoad');await has('テスト中断');
  assert.equal(loads.length,1);
  assert.deepEqual(errors,[]);console.log('PASS startup, fixed voice, fixed retention, app confirmation, Escape/X, one POST');return;
 }
 if(process.env.TEST_VOICE_MATRIX){
  const result=await p.evaluate(()=>{
   const ids=[...featuredVoices],cases=[],failures={};
   const check=(cond,what)=>{if(!cond)failures[what]=(failures[what]||0)+1};
   const select=id=>{
    const sel=$('talkVoice');sel.value=id;sel.dispatchEvent(new Event('change'));
    return voiceProfile(opts);
   };
   const sample=(label,o,text)=>{
    const v=voiceProfile(o);
    cases.push({label,tts:v.tts,text:readingText(text||v.sample,v),prompt:v.prompt,key:v.key});
   };
   const initial={...opts,ttsTone:true,ttsEnding:'',ttsGender:'auto',ttsPreset:'character',ttsMode:'fixed',ttsStyle:'character',ttsDialect:'auto'};
   const currentVoice=voiceProfile({...initial,ttsCharacter:'kei'});
   const combined=voiceProfile({...initial,ttsCharacter:'nanoda',ttsDialect:'博多弁'});
   check(readingText('今日はよか天気ばい。行きたくなるばい！「よか天気ばい。」',combined)==='今日はよか天気なのだ。行きたくなるのだ！よか天気ばい。','combined inflection');
   check(readingText('ほんまにええ朝やにゃー。',voiceProfile({...initial,ttsCharacter:'osaka',ttsEnding:'nya'}))==='ほんまにええ朝にゃー。','double ending');
   const nya=voiceProfile({...initial,ttsCharacter:'osaka',ttsEnding:'nya'});
   check(readingText('ほんまに最高の朝やなあ、さんぽいこ！',nya)==='ほんまに最高の朝にゃー、さんぽいこ！','drawn out ending');
   const reiHistory=priorVoiceStyles([{role:'assistant',voicePersona:'osaka|大阪弁'},{role:'assistant',voicePersona:'hakata|博多弁'}],currentVoice);
   check(reiHistory({role:'assistant',voicePersona:'kei'},'スマホくらいやの。持っていってもええで。')==='スマホくらいです。持っていってもいいですよ。','Osaka via Hakata');
   const koharu=voiceProfile({...initial,ttsCharacter:'hakata'});
   check(readingText('今日はええ天気やで。「いい天気やで。」',koharu)==='今日はよか天気ばい。いい天気やで。','Hakata transfer');
   check(readingText('今日はよか天気ばい。',voiceProfile({...initial,ttsCharacter:'osaka'}))==='今日はええ天気やで。','Osaka transfer');
   const records=[['hakata|博多弁','よか天気ばい。'],['osaka|大阪弁','何でも聞くで。'],['ai|京都弁','ほんまにおおきに。'],['ai|広島弁','ほいじゃ、心配いらんけえね。'],['ai|江戸弁','てやんでい！任せときな。'],['maid','ご主人様。'],['nanoda','お答えなのだ。'],...Object.entries(endings).map(([key,[suffix]])=>['ai|end:'+key,'準備万端'+suffix+'。'])];
   for(const [voicePersona,text] of records){
    const old={role:'assistant',voicePersona},next={role:'assistant',voicePersona:'kei'};
    const clean=priorVoiceStyles([old],currentVoice);
    check(clean(next,text)!==text,'history '+voicePersona);
    check(clean({role:'user'},text)===text&&clean(next,'「'+text+'」')==='「'+text+'」','protected');
    check(priorVoiceStyles([],currentVoice)(next,text)===text,'unrelated');
   }
   const regular='やばい。ぜったい。もったいない。';
   check(priorVoiceStyles([{role:'assistant',voicePersona:'hakata|博多弁'}],currentVoice)({role:'assistant',voicePersona:'kei'},regular)===regular,'unrelated words');
   const lord=voiceProfile({...initial,ttsCharacter:'nobunaga'});
   check(readingText('はい、準備万端です。',lord)==='であるか。準備万端であるか。','ack');
   check(readingText('であるか。',lord)==='であるか。','single ack');
   for(const k of ['aru','aruyo','ne','yo','dearu']){
    const label=endings[k][0],v=voiceProfile({...initial,ttsEnding:k});
    check(readingText('「例です。」準備万端'+label+label+'。',v)==='例です。準備万端'+label+'。','repeated '+k);
    check(!neutralHistory({role:'assistant',voicePersona:v.key},'準備万端'+label+'。').includes(label),'history '+k);
   }
   let switches=0,settings=0;
   for(const id of ids){
    const base={...initial,ttsCharacter:id};
    sample(id,base);
    for(const ttsAccent of ['auto','ja','en']){
     const a=voiceProfile({...base,ttsAccent}).tts;
     check(a.english_accent===(ttsAccent==='auto'?['emma','kei'].includes(id):ttsAccent==='en')&&a.speaker===id,'accent');
    }
    for(const to of ids){
     if(id===to)continue;
     select(id);
     Object.assign(opts,{ttsGender:'male',ttsMode:'direct',ttsDialect:'京都弁',ttsAccent:'en',ttsEnding:'gesu',ttsPersonality:'以前の指定',ttsCustom:'旧声',ttsStyle:'custom',ttsStyleCustom:'前の話し方'});
     const target=select(to);
     check(JSON.stringify(target)===JSON.stringify(voiceProfile({...initial,ttsCharacter:to,ttsMode:'direct'})),'switch');
     check($('talkVoice').value===to&&$('talkGender').value==='auto'&&$('talkEnding').value===(namedVoices[to]?.[2]||''),'panel');
     switches++;
    }
    for(const ttsStyle of ['character',...Object.keys(speakingMoods)])for(const ttsGender of ['auto','female','male'])
    for(const ttsTone of [false,true])for(const ttsDialect of ['auto','standard',...Object.keys(dialectSamples)])
    for(const ttsEnding of ['','plain',...Object.keys(endings)])for(const ttsMode of ['fixed','direct']){
     const o={...base,ttsStyle,ttsGender,ttsTone,ttsDialect,ttsEnding,ttsMode};
     const c=characters.get(id),v=voiceProfile(o),actual=v.tts;
     const gender=ttsGender==='auto'?c.gender:ttsGender;
     const d=ttsTone?(ttsDialect==='auto'?c.dialect||'':ttsDialect==='standard'?'':ttsDialect):'';
     const e=ttsTone?ttsEnding||({little:'nya',nanoda:'nanoda',rin:'aru',nobunaga:'dearu'})[id]||'':'';
     const source=gender===c.gender&&ttsMode==='fixed'?id:null;
     check(actual.speaker===source&&gender===actual.gender&&actual.mode===ttsMode,'voice');
     check(v.readEnding===e&&actual.dialect===d,'selection');
     if(!ttsTone)check(!v.prompt&&!v.key&&!v.readEnding&&!actual.dialect,'off');
     if(d)check(v.prompt.includes(d)&&!v.prompt.includes('標準語'),'dialect');
     if(ttsTone&&ttsEnding==='plain')check(!/にゃー|なのだ|でゲス/.test(v.prompt),'plain');
     if(ttsTone&&ttsEnding&&endings[ttsEnding]){
      const expected=endings[ttsEnding][0];
      check(v.prompt.includes(expected)&&readingText('準備万端です。',v).includes(expected),'ending');
     }
     if(d&&d!==c.dialect&&c.dialect)check(!v.prompt.includes(c.dialect),'stale dialect');
     if(d&&e)check(v.prompt.includes(v.sample)&&(!endings[e]||v.sample.includes(endings[e][0])),'mixed example');
     if(dialectCue(d,e))check(v.sample.includes(dialectCue(d,e)),'dialect sample');
     settings++;
    }
   }
   function dialectCue(d,e){return d&&e&&({'大阪弁':'ほんま','博多弁':'よか','京都弁':'ほんま','広島弁':'ぶち','江戸弁':'てやんでい'})[d]}
   for(const [key,d] of Object.entries({osaka:'大阪弁',hakata:'博多弁',kyoto:'京都弁',hiroshima:'広島弁',edo:'江戸弁'})){
    sample('rei-'+key,{...initial,ttsCharacter:'kei',ttsDialect:d});
   }
   for(const k of Object.keys(endings))sample('suffix-'+k,{...initial,ttsCharacter:'kei',ttsEnding:k},'準備は万端です。');
   sample('rei-male',{...initial,ttsCharacter:'kei',ttsGender:'male'});
   sample('ren-female',{...initial,ttsCharacter:'butler',ttsGender:'female'});
   sample('suzu-male',{...initial,ttsCharacter:'nanoda',ttsGender:'male'});
   sample('osaka-nya',{...initial,ttsCharacter:'osaka',ttsEnding:'nya',ttsStyle:'bright'});
   sample('hakata-nanoda',{...initial,ttsCharacter:'hakata',ttsEnding:'nanoda'});
   sample('suzu-hakata',{...initial,ttsCharacter:'nanoda',ttsDialect:'博多弁'});
   sample('akari-off',{...initial,ttsCharacter:'osaka',ttsTone:false});
   sample('rei-direct',{...initial,ttsCharacter:'kei',ttsMode:'direct'});
   sample('rei-return',{...initial,ttsCharacter:'kei'});
   return {switches,settings,failures,cases};
  });
  if(process.env.TEST_VOICE_OUT)require('node:fs').writeFileSync(process.env.TEST_VOICE_OUT,JSON.stringify(result,null,2));
  console.log('Voice transitions',result.switches,'combinations',result.settings,result.failures);
  assert.deepEqual(result.failures,{});assert.deepEqual(errors,[]);return;
 }
 if(process.env.TEST_DIALECT){
  const chats=[];
  let reply='準備できたで。';
  await p.route('**/chat',route=>{
   chats.push(route.request().postDataJSON().messages);
   return route.fulfill({body:JSON.stringify({text:reply})+'\n{"done":true}\n'});
  });
  await click('#prefs');await goSettings('chat');await p.uncheck('#autoName');await goSettings('voice');await p.check('#ttsTone');await p.selectOption('#ttsMode','fixed');await saveSettings();
  const select=id=>p.evaluate(id=>{
   $('talkVoice').value=id;$('talkVoice').dispatchEvent(new Event('change'));
   return voiceProfile(opts).tts;
  },id);
  const talk=text=>p.evaluate(async text=>{await send(false,{owner:{output:{}},text,voiceSettings:{...opts},style:{instruction:'音声会話用の返答です。要点と理由を、長くても3〜4文、合計120字程度で返してください。耳で聞きやすい自然な話し言葉で、前置き、質問の復唱、見出し、表、長い列挙は省きます。'}})},text);
  assert.equal((await select('osaka')).speaker,'osaka');
  reply='合言葉は青い風船やで。いつでも聞くで。';await talk('合言葉は青い風船です。覚えてね。');
  assert.match(chats.at(-1)[0].content,/大阪弁/);
  assert.equal((await select('kei')).speaker,'kei');
  await p.evaluate(()=>{$('talkGender').value='female';$('talkGender').dispatchEvent(new Event('change'))});
  const mixed=['もちろんやん。何でも聞くで。','今の話、覚えてるねん。','そうなんちゃう？いつでも聞くで。','お話なら聞くで。','気分が変わるやん。','何か話したいことある？いつでも聞くで。','ザ・ワールド！ 時間止まるで。かっこいいやろ！'];
  for(const line of mixed){reply=line;await talk('ほかには？')}
  assert.equal(await p.evaluate(()=>withoutOsakaEcho('「聞くで。」 \x60やん\x60 いつでも聞くで。')),'「聞くで。」 \x60やん\x60 いつでも聞きます。');
  const original=await p.evaluate(()=>JSON.stringify(current.messages));
  reply='覚えています。';await talk('合言葉は何だった？');
  if(process.env.TEST_DIALECT_OUT)require('node:fs').writeFileSync(process.env.TEST_DIALECT_OUT,JSON.stringify(chats.at(-1)));
  const last=chats.at(-1);
  console.log('Dialect traces in assistant history',last.filter(m=>m.role==='assistant'&&/聞くで|やん|やろ|ねん|ちゃう|止まるで/.test(m.content)).length);
  for(const msgs of chats.slice(1)){
   assert.match(msgs[0].content,/レイ/);assert.match(msgs[0].content,/標準語/);
   assert.doesNotMatch(JSON.stringify(msgs),/大阪弁|アカリ|聞くで|やん|やろ|ねん|ちゃう|止まるで/);
   assert.match(msgs[2].content,/青い風船/);
  }
  assert.equal(await p.evaluate(()=>JSON.stringify(current.messages.slice(0,-2))),original);
  await p.evaluate(()=>{opts.turns=3});
  await talk('引用の「聞くで」は何の意味？');
  assert.equal(chats.at(-1).at(-1).content,'引用の「聞くで」は何の意味？');
  assert.doesNotMatch(JSON.stringify(chats.at(-1).slice(0,-1)),/止まるで|聞くで|やろ/);
  assert.equal((await select('hakata')).dialect,'博多弁');await talk('続きは？');
  assert.match(chats.at(-1)[0].content,/博多弁/);assert.doesNotMatch(chats.at(-1)[0].content,/標準語/);
  assert.equal((await select('osaka')).dialect,'大阪弁');await talk('こんにちは');
  assert.match(chats.at(-1)[0].content,/大阪弁/);assert.doesNotMatch(chats.at(-1)[0].content,/標準語/);
  assert.deepEqual(errors,[]);console.log('PASS Osaka to Rei, seven contaminated replies, limited history, Hakata and Osaka');return;
 }
 if(process.env.TEST_ADDRESS){
  await click('#prefs');await goSettings('voice');await p.selectOption('#ttsCharacter','little');await saveSettings();
  let reply='やあヒナ、今日も元気に会えて嬉しいにゃー！';
  const calls=[],spoken=[];
  await p.route('**/chat',r=>{
   calls.push(r.request().postDataJSON().messages);
   const chunks=Array.from(reply,text=>JSON.stringify({text})).join('\n');
   return r.fulfill({body:chunks+'\n{"done":true}\n'});
  });
  await p.route('**/tts',r=>{
   spoken.push(r.request().postDataJSON().text);
   return r.fulfill({body:'{"done":true}\n'});
  });
  const talk=()=>p.evaluate(async()=>{
   await send(false,{owner:{output:{}},text:'こんにちは',voiceSettings:{...opts}});
   return current.messages.at(-1).content;
  });
  await click('#prefs');await goSettings('chat');await p.uncheck('#autoName');
  assert.equal(await p.inputValue('#userName'),'');await saveSettings();
  assert.equal(await talk(),'やあ、今日も元気に会えて嬉しいにゃー！');
  assert.match(calls.at(-1)[0].content,/あなた自身の名前は「ヒナ」/);
  assert.match(calls.at(-1)[0].content,/ユーザーの名前は未設定/);
  await click('[data-read-answer]');await p.waitForFunction(()=>!speech);
  assert.doesNotMatch(spoken[0],/ヒナ/);
  await p.evaluate(()=>{current.messages.at(-1).content='やあヒナ、またね！'});
  await click('#prefs');
  await goSettings('chat');await p.fill('#userName',' タカさん ');
  await saveSettings();
  reply='やあ、ヒナちゃん！';
  assert.equal(await talk(),'やあ、タカさん！');
  const last=calls.at(-1);
  assert.match(last[0].content,/"タカさん"/);
  assert.equal(last[2].content,'やあ、またね！');
  assert.equal(await p.evaluate(()=>current.messages[1].content),'やあヒナ、またね！');
  await p.reload();await has('接続済み');await click('#prefs');
  assert.equal(await p.inputValue('#userName'),'タカさん');
  await goSettings('voice');await p.selectOption('#ttsCharacter','kei');await saveSettings();
  reply='レイさん、こんにちは。';
  assert.equal(await talk(),'タカさん、こんにちは。');
  assert.match(calls.at(-1)[0].content,/あなた自身の名前は「レイ」/);
  reply='「やあレイ、こんにちは」は例文です。';
  assert.equal(await talk(),reply);
  await p.fill('#prompt','質問');await click('#send');await p.waitForFunction(()=>!job);
  assert.match(calls.at(-1)[0].content,/"タカさん"/);
  assert.doesNotMatch(calls.at(-1)[0].content,/あなた自身の名前は/);
  await click('#prefs');await goSettings('chat');await p.fill('#userName','');await saveSettings();
  reply='私はレイです。';
  assert.equal(await talk(),reply);
  assert.doesNotMatch(calls.at(-1)[0].content,/タカさん/);
  assert.deepEqual(await p.evaluate(()=>[...featuredVoices].filter(id=>{
   const name=characters.get(id).name;
   return voiceAddress('やあ'+name+'、元気？',id,'')!=='やあ、元気？'||
          voiceAddress(name+'の設定',id,'')!==name+'の設定'||
          voiceAddress('やあ'+name+'！',id,name)!=='やあ'+name+'！';
  })),[]);
  for(const width of [1280,390]){
   await p.setViewportSize({width,height:760});await click('#prefs');
   for(const [section,key] of [['chat','userName'],['avatar','voicePet']]){
    await goSettings(section);
    await p.locator('#'+key).scrollIntoViewIfNeeded();
    assert.ok(await p.locator('#params .fields').evaluate(el=>el.scrollWidth<=el.clientWidth));
    if(process.env.TEST_UI_DIR)await p.screenshot({path:process.env.TEST_UI_DIR+'/'+key+'-'+width+'.png'});
   }
   await click('#settings [data-close]');
  }
  assert.deepEqual(errors,[]);console.log('PASS names, voice vs text, greeting stream, history, playback, persistence and layouts');return;
 }
 if(process.env.TEST_TEXT_VOICE){
  const sent=[];
  await p.route('**/chat',route=>{
   sent.push(route.request().postDataJSON().messages);
   return route.fulfill({body:'{"text":"返答です。"}\n{"done":true}\n'});
  });
  await click('#prefs');await goSettings('chat');await p.uncheck('#autoName');await goSettings('model');await p.fill('#system','指定された形式で回答');
  await goSettings('voice');await p.selectOption('#ttsCharacter','little');await p.check('#ttsTone');await saveSettings();
  const question='図書館の特徴を5つ挙げて';
  await p.fill('#prompt',question);await p.press('#prompt','Enter');
  await p.waitForFunction(()=>!job&&current?.messages.length===2);
  assert.deepEqual(sent[0].map(m=>m.content),['指定された形式で回答\n回答の文章には絵文字を使わないでください。コードやURLは原文を保ってください。',question]);
  await p.evaluate(async()=>{
   await send(false,{owner:{output:{}},text:'続きを教えて',voiceSettings:opts});
   const answer=current.messages.at(-1);
   answer.content='1. 集中しやすい空間が広がるにゃー。\n2. 景色を眺めて過ごせるにゃー。\n3. 利用できるんだにゃー。\n4. 支えているにゃー。\n5. 出会いが生まれるんだにゃー。';
   await save(current);
  });
  assert.match(sent[1][0].content,/ヒナ.*|にゃー/);
  await p.fill('#prompt','その5つを要約');await p.press('#prompt','Enter');
  await p.waitForFunction(()=>!job&&current.messages.length===6);
  await p.evaluate(async()=>{await send(true)});
  await p.evaluate(async()=>{await send(false,{queued:true,text:'予約した文字メッセージ'})});
  assert.equal(sent.length,5);
  for(const msgs of sent.slice(2)){
   assert.doesNotMatch(JSON.stringify(msgs),/ヒナ|にゃ|音声会話用の返答/);
   assert.match(msgs[0].content,/指定された形式で回答/);
   assert.match(msgs[4].content,/出会いが生まれる/);
  }
  assert.match(await p.evaluate(()=>current.messages[3].content),/にゃー/);
  assert.equal(await p.evaluate(()=>current.messages.at(-1).voicePersona),undefined);
  assert.equal(await p.evaluate(()=>neutralHistory({role:'assistant',voicePersona:'little|end:nya'},'「例にゃー。」、`にゃー`。了解にゃー。')),'「例にゃー。」、`にゃー`。了解。');
  assert.deepEqual(errors,[]);console.log('PASS Hina voice isolation, fresh text, same chat, regenerate, queue, preserved original and quotes');return;
 }
 if(process.env.TEST_READINGS){
  const text='ドーパミンは、やる気や集中力、快感などを司る神経伝達物質です [1]。脳の報酬系に関わり、目標を達成したときに出ます [2][5]。運動の調整にも関係しています [4]。';
  const spoken=[];
  await p.route('**/chat',route=>route.fulfill({body:JSON.stringify({text})+'\n{"done":true}\n'}));
  await p.route('**/tts',route=>{
   const body=route.request().postDataJSON();
   if(!spoken.length&&process.env.TEST_READING_JSON)require('node:fs').writeFileSync(process.env.TEST_READING_JSON,JSON.stringify(body));
   spoken.push(body.text);
   return route.fulfill({body:'{"done":true}\n'});
  });
  await click('#prefs');await goSettings('chat');await p.uncheck('#autoName');
  assert.deepEqual(await p.evaluate(()=>[opts.ttsCharacter,opts.ttsEnding,opts.ttsGender,opts.ttsMode,opts.ttsEngine,opts.talkPace,opts.talkMode,opts.ttsRate,opts.ttsTone,$('voiceLength').value]),
    ['miu','','auto','fixed','cpu_balance','1500','interrupt',1,true,'normal']);
  await goSettings('voice');await p.selectOption('#ttsMode','fixed');
  const featured=await p.evaluate(()=>Array.from(featuredVoices,id=>[id,characters.get(id).name]));
  assert.deepEqual(featured.map(x=>x[1]),['ミュー','ユイ','ヒナ','ミレイ','スズ','カエデ','アカリ','コハル','レイ','レン','シュウ','リン','エマ','ケイ','ノブナガ']);
  for(const [id] of featured){
   await p.selectOption('#ttsEnding','gesu');await p.selectOption('#ttsGender','male');
   await p.selectOption('#ttsCharacter',id);
   const result=await p.evaluate(()=>{
    const o=speechOptions();
    const refs=new Set();
    for(const ttsTone of [false,true])for(const ttsEnding of ['','plain',...Object.keys(endings)])
     for(const ttsStyle of ['character',...Object.keys(speakingMoods)])refs.add(voiceProfile({...o,ttsTone,ttsEnding,ttsStyle}).tts.speaker);
    return [o.ttsEnding,o.ttsGender,o.ttsMode,...refs];
   });
   assert.deepEqual(result,[({little:'nya',rin:'aru',nobunaga:'dearu'})[id]||'','auto','fixed',id]);
  }
  await p.selectOption('#ttsEnding','plain');await p.selectOption('#ttsCharacter','nanoda');
  assert.equal(await p.inputValue('#ttsEnding'),'');
  assert.equal(await p.locator('#ttsCharacter option:not([value=""])').count(),13);
  assert.equal(await p.locator('#talkVoice option:not([value=""])').count(),13);
  await saveSettings();await p.fill('#prompt','ちょっと教えて');await click('#send');await has('再生成');
  const read=async()=>{await click('[data-read-answer]');await p.waitForFunction(()=>!speech);return spoken.at(-1)};
  assert.equal(await read(),'ドーパミンは、やる気や集中力、快感などを司る神経伝達物質なのだ。脳の報酬系に関わり、目標を達成したときに出るのだ。運動の調整にも関係しているのだ。');
  assert.equal(await p.evaluate(()=>current.messages.at(-1).content),text);
  await click('#prefs');await goSettings('voice');await p.uncheck('#ttsTone');await saveSettings();
  assert.equal(await read(),text.replace(/ *\[\d+\]/g,''));
  assert.deepEqual(await p.evaluate(()=>[
   readingText('了解なのだ。こんにちは！準備できたにゃーにゃー。',{readEnding:'nya'}),
   readingText('了解にゃー！大丈夫です。',{readEnding:'nanoda'}),
   readingText('「了解にゃー！」だ。',{readEnding:'nanoda'}),
   readingText('順調でやんす。',{readEnding:'plain'})
  ]),['了解にゃー。こんにちはにゃー！準備できたにゃー。','了解なのだ！大丈夫なのだ。','了解にゃー！だ。','順調です。']);
  for(const override of ['plain','nya']){
   const profile=await p.evaluate(ttsEnding=>voiceProfile({...opts,ttsTone:true,ttsCharacter:'nanoda',ttsEnding}),override);
   assert.equal(profile.tts.speaker,'nanoda');
   assert.doesNotMatch(profile.prompt,/ずんだもん|なのだ/);
   assert.equal(profile.readEnding,override);
  }
  const cases=await p.evaluate(()=>{
   const profile=voiceProfile({...opts,ttsTone:true,ttsCharacter:'nanoda',ttsEnding:''});
   const say=t=>readingText(spokenProse(t),profile);
   return [say('了解なのだ！ 確認します。元気です。'),say('**元気です** ［１，２］。本当ですか [3](https://example.org)？'),
    say('「引用です。」と書いてあります【４】。'),spokenProse('値は 42 [1–3]。［注意］（2026年） [注] '+String.fromCharCode(96)+'a[1]'+String.fromCharCode(96)),
    ...Object.keys(endings).map(ttsEnding=>readingText('準備万端です。',voiceProfile({...opts,ttsTone:true,ttsEnding})))];
  });
  assert.deepEqual(cases,['了解なのだ！ 確認するのだ。元気なのだ。','**元気なのだ**。本当なのだ？','引用です。と書いてあるのだ。','値は 42。［注意］（2026年） [注] '+String.fromCharCode(96)+'a[1]'+String.fromCharCode(96),
   ...['にゃー','でやんす','でゲス','なのだ','のじゃ','ですわ','でござる','アル','アルヨ','ですネ','ですヨ','であるか'].map(e=>'準備万端'+e+'。')]);
  await p.evaluate(()=>{
   localStorage.setItem('prefs',JSON.stringify({...opts,ttsTone:true,ttsCharacter:'elf'}));
   localStorage.setItem('voiceStars',JSON.stringify(['sage']));
   localStorage.setItem('voiceLibrary',JSON.stringify({'saved-example':{name:'保存した声',base:'miko',settings:{ttsCharacter:'saved-example',ttsTone:true,ttsPreset:'character'}}}));
  });
  await p.reload();await has('接続済み');await click('#prefs');
  assert.equal(await p.inputValue('#ttsCharacter'),'elf');
  await goSettings('voice');for(const id of ['sage','saved-example','nanoda'])await p.selectOption('#ttsCharacter',id);
  assert.deepEqual(errors,[]);console.log('PASS citations, tone toggle, 12 endings, 15 choices, old settings/favorites/user presets');return;
 }
 if(process.env.TEST_ENDINGS){
  const speechCalls=[],chats=[];
  let output='';
  await p.route('**/tts',route=>{
   speechCalls.push(route.request().postDataJSON());return route.fulfill({body:'{"done":true}\n'});
  });
  await p.route('**/chat',route=>{
   chats.push(route.request().postDataJSON().messages);
   return route.fulfill({body:JSON.stringify({text:output})+'\n{"done":true}\n'});
  });
  await click('#prefs');await goSettings('chat');await p.uncheck('#autoName');
  assert.doesNotMatch(await p.innerText('#settings'),/性格/);
  const count=await p.evaluate(()=>{
   let n=0;
   for(const id of characters.keys())for(const g of ['auto','female','male']){
    let ref;
    for(const mode of ['fixed','direct'])for(const d of ['auto','standard',...Object.keys(dialectSamples)])
    for(const e of ['','plain',...Object.keys(endings)])for(const tone of [true,false]){
     const v=voiceProfile({...opts,ttsCharacter:id,ttsPreset:'character',ttsStyle:'character',ttsGender:g,ttsEnding:e,ttsTone:tone,ttsMode:mode,ttsDialect:d});
     const {gender,preset,custom,anchor_style}=v.tts;
     const refId=featuredVoices.has(id)&&mode==='fixed'&&gender===characters.get(id).gender?id:null;
     if(v.tts.speaker!==refId)throw Error('unexpected fixed voice '+[id,g,e,tone,d,mode]);
     const sig=JSON.stringify([gender,preset,custom,anchor_style]);
     ref??=sig;
     const expected=!tone||d==='standard'?'':d==='auto'?characters.get(id).dialect||'':d;
     if(v.tts.mode!==mode||v.tts.dialect!==expected||(!tone&&v.key))throw Error([id,g,e,tone,d,mode]);
     if(sig!==ref||gender!==(g==='auto'?characters.get(id).gender:g)||(!tone&&(v.prompt||v.ending))||(tone&&v.ending!==(e||(({little:'nya',rin:'aru',nobunaga:'dearu'})[id]||''))))throw Error([id,g,e,tone]);
     n++;
    }
   }
   return n;
  });
  console.log('voice matrix',count);assert.equal(count,65*3*2*7*14*2); // voices × genders × modes × dialects × endings × tone
  const conflicts=await p.evaluate(()=>{
   const profile=extra=>voiceProfile({...opts,ttsEnding:'',ttsGender:'male',ttsCharacter:'osaka',ttsStyle:'character',ttsPreset:'character',...extra});
   return [profile({}),profile({ttsStyle:'custom',ttsStyleCustom:'女性の声、京都弁でやさしく',ttsDialect:'standard'}),
    profile({ttsCharacter:'nanoda',ttsDialect:'博多弁'}),...['natural','cheerful','quiet','guide'].map(ttsStyle=>profile({ttsStyle,ttsCharacter:''}))];
  });
  assert.doesNotMatch(conflicts[0].prompt,/女性|うちに/);
  assert.match(conflicts[0].prompt,/男性/);
  assert.equal(conflicts[1].tts.style_custom,'やさしく');
  assert.doesNotMatch(conflicts[1].prompt,/女性|京都弁|大阪弁/);
  assert.match(conflicts[2].prompt,/博多弁.*なのだ/);
  for(const profile of conflicts.slice(3))assert.match(profile.prompt,/返事の話し方/);
  for(const [g,type] of [['female','man_calm'],['male','woman_soft'],['male','cute_pop']]){
   await goSettings('voice');await p.selectOption('#ttsGender','auto');
   await p.selectOption('#ttsPreset',type);
   await p.selectOption('#ttsGender',g);
   assert.equal(await p.inputValue('#ttsPreset'),'none');
   assert.equal(await p.evaluate(()=>voiceProfile(speechOptions()).tts.gender),g);
  }
  await p.selectOption('#ttsGender','auto');
  const combination=await p.evaluate(()=>{
   const profile=(extra)=>voiceProfile({...opts,ttsEnding:'',ttsCharacter:'osaka',ttsStyle:'character',ttsPreset:'character',...extra});
   return [profile({ttsEnding:'nya'}),profile({ttsEnding:'plain'}),profile({ttsTone:false}),
     profile({ttsCharacter:'noja',ttsEnding:'gesu'}),profile({ttsDialect:'standard',ttsStyle:'custom',ttsStyleCustom:'京都弁で明るく'}),
     profile({ttsCharacter:'lady',ttsDialect:'博多弁'})];
  });
  assert.match(combination[0].prompt,/大阪弁.*文末/);
  assert.doesNotMatch(combination[0].prompt,/語尾も自然|任しとき/);
  assert.doesNotMatch(combination[1].sample,/任しとき/);
  assert.doesNotMatch(JSON.stringify(combination[2]),/大阪|関西|任しとき/);
  assert.doesNotMatch(combination[3].prompt,/のじゃ/);
  assert.doesNotMatch(JSON.stringify(combination[4]),/京都|大阪|関西/);
  assert.doesNotMatch(combination[5].prompt,/ですわ/);
  await p.selectOption('#ttsCharacter','nanoda');
  for(const id of ['bright','kind','friend','fun','sweet','calm','brisk']){
   await p.selectOption('#ttsStyle',id);
   assert.ok(await p.evaluate(()=>voiceProfile(speechOptions()).tts.style_custom));
  }
  await p.selectOption('#ttsStyle','bright');
  const items=await p.evaluate(()=>Object.entries(endings).map(([id,[label]])=>[id,label]));
  assert.equal(items.length,12);
  for(const [id,label] of items){
   await p.selectOption('#ttsEnding',id);
   assert.ok((await p.innerText('#ttsExample')).includes(label));
   await click('#ttsPreview');await p.waitForFunction(()=>!speech);
   const call=speechCalls.at(-1);
   assert.ok(call.text.includes(label));assert.match(call.style_custom,/元気/);
   if(id!=='nanoda')assert.doesNotMatch(call.text,/なのだ/);
   await saveSettings();
   output='準備万端'+label+'！';
   await p.evaluate(async()=>{await send(false,{owner:{output:{}},text:'今日はどう？',voiceSettings:opts})});
   await p.waitForFunction(n=>!job&&current?.messages.length===n,2*chats.length).catch(async e=>{
    console.log(id,speechCalls.length,chats.length,errors,await p.evaluate(()=>[current?.messages.length,$('notice').textContent,$('prompt').value]));throw e;
   });
   const msgs=chats.at(-1);
   assert.match(msgs[0].content,/明るく元気/);assert.ok(msgs[0].content.includes(label));
   assert.doesNotMatch(JSON.stringify(msgs.slice(1)),/にゃー|でやんす|でゲス|なのだ|のじゃ|ですわ|でござる/);
   await click('#prefs');
  }
  await goSettings('voice');await p.selectOption('#ttsEnding','gesu');
  p.once('dialog',d=>d.accept('てすと'));await goSettings('library');await click('#storeVoice');await saveSettings();
  await p.reload();await has('接続済み');await click('#prefs');
  assert.equal(await p.inputValue('#ttsEnding'),'gesu');
  assert.equal(await p.inputValue('#ttsStyle'),'bright');
  for(const width of [1200,390]){
   await p.setViewportSize({width,height:820});
   await p.locator('#ttsEnding').evaluate(el=>el.scrollIntoView({block:'center'}));
   assert.ok(await p.locator('#params .fields').evaluate(el=>el.scrollWidth<=el.clientWidth));
   if(process.env.TEST_UI_DIR)await p.screenshot({path:process.env.TEST_UI_DIR+'/ending-'+width+'.png'});
  }
  await goSettings('voice');await p.uncheck('#ttsTone');assert.ok(await p.isDisabled('#ttsEnding'));
  assert.equal(await p.evaluate(()=>voiceProfile(speechOptions()).prompt),'');
  await p.check('#ttsTone');await p.selectOption('#ttsEnding','plain');
  assert.doesNotMatch(await p.evaluate(()=>voiceProfile(speechOptions()).prompt),/なのだ|でゲス/);
  assert.deepEqual(errors,[]);console.log('PASS 12 endings, 7 moods, cross-turn reset, preview, save and off');return;
 }
 if(process.env.TEST_HEADING){
  const label='【以前の回答の記録・内容のみ参照】',reply='先ほどの「今日は何する？」は、あいさつです。';
  const spoken=[],sent=[];
  await p.route('**/chat',route=>{
   sent.push(route.request().postDataJSON().messages);
   const chunks=[label.slice(0,4),label.slice(4),'\n',reply].map(text=>JSON.stringify({text}));
   return route.fulfill({body:chunks.join('\n')+'\n{"done":true}\n'});
  });
  await p.route('**/tts',route=>{
   const body=route.request().postDataJSON();
   if(!spoken.length&&process.env.TEST_READING_JSON)require('node:fs').writeFileSync(process.env.TEST_READING_JSON,JSON.stringify(body));
   spoken.push(body.text);
   return route.fulfill({body:'{"done":true}\n'});
  });
  await click('#prefs');await goSettings('chat');await p.uncheck('#autoName');await goSettings('voice');await p.selectOption('#ttsCharacter','maid');await saveSettings();
  await p.fill('#prompt','質問です');await click('#send');await has('再生成');
  assert.equal(await p.evaluate(()=>current.messages.at(-1).content),reply);
  await p.evaluate(label=>{
   const m=current.messages.at(-1);m.content=label+'\n'+m.content;
   render();
  },label);
  await click('#prefs');await goSettings('voice');await p.selectOption('#ttsCharacter','');await saveSettings();
  assert.equal(await p.innerText('.assistant .text'),reply);
  await click('[data-read-answer]');await p.waitForFunction(()=>!speech);
  assert.deepEqual(spoken,['先ほどの今日は何する？は、あいさつです。']);
  await p.fill('#prompt',label+'の意味は？');await click('#send');
  await p.waitForFunction(()=>!job&&current.messages.length===4);
  assert.equal(sent[1].find(m=>m.role==='assistant').content,reply);
  assert.equal(sent[1].at(-1).content,label+'の意味は？');
  assert.equal(await p.evaluate(()=>messageText({role:'assistant',content:'【注意】本文'})),'【注意】本文');
  assert.deepEqual(errors,[]);console.log('PASS legacy heading, split stream, replay, user text and voice switch');return;
 }
 const prepares=[];
 await p.route('**/tts-prepare',route=>{
  prepares.push(route.request().postDataJSON());
  return process.env.TEST_CPU?route.continue():route.fulfill({json:{ready:true}});
 });
 if(process.env.TEST_SPEECH_WAV){
  await p.addInitScript(()=>{
   const Worklet=window.AudioWorkletNode;
   window.AudioWorkletNode=class extends Worklet{
    constructor(...args){
     super(...args);
     // Drive the real VAD callback with reproducible blocks, not room audio.
     const port=this.port;
     Object.defineProperty(port,'onmessage',{set(fn){window.block=data=>fn({data});window.feed=(ms,value)=>{for(let i=0;i<ms;i+=20)fn({data:new Float32Array(args[0].sampleRate/50).fill(value)})}}});
    }
   };
  });
 }
 const feed=(ms,value=0)=>p.evaluate(([ms,value])=>window.feed(ms,value),[ms,value]);
 if(process.env.TEST_GUIDE){await require('./guide.cjs')(p,click,goSettings,feed);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_SOCIAL){await require('./social.cjs')(p,click);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_ART_SCENE){await require('./art_scene.cjs')(p,click,feed,saveSettings);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_ART_TALK){await require('./art_talk.cjs')(p,click,feed);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_STAMPS){await require('./stamps.cjs')(p,click,feed,goSettings,saveSettings);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_GUIDES){await require('./meguru_guides.cjs')(p,click,feed,goSettings,saveSettings);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_MEGURU){await require('./meguru.cjs')(p,click,feed,goSettings,saveSettings);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_PROACTIVE){await require('./proactive.cjs')(p,click,feed);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_ACK){await require('./ack.cjs')(p,click,feed,goSettings,saveSettings);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_LOOP_CPU){await require('./research_cpu.cjs')(p,click,feed);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_RESEARCH){await require('./research.cjs')(p,click,saveSettings,goSettings,feed);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_BARGE){await require('./barge.cjs')(p,click,feed);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_COMPANION){await require('./companion.cjs')(p,click,saveSettings,goSettings,feed);assert.deepEqual(errors,[]);return}
 if(process.env.TEST_REFERENCE){
  const fs=require('node:fs'),folder=process.env.TEST_REFERENCE,posted=[];
  p.setDefaultTimeout(65000);
  const wav=fs.readFileSync(process.env.TEST_SPEECH_WAV).toString('base64');
  await p.route('**/tts',r=>{posted.push(r.request().postDataJSON());return process.env.REAL_REFERENCE?r.continue():r.fulfill({body:JSON.stringify({wav})+'\n{"done":true}\n'})});
  await click('#prefs');await goSettings('library');await click('#openReference');
  const attach=files=>p.setInputFiles('#refFiles',files);
  await attach([{name:'broken.mp3',mimeType:'audio/mpeg',buffer:Buffer.from('bad')}]);await has('音声を開けません');
  await attach(process.env.TEST_SPEECH_WAV);await p.waitForFunction(()=>$('refRows').children.length===1);
  await attach(process.env.REF_INPUTS.split(';'));await p.waitForFunction(()=>$('refRows').children.length===3);
  await p.fill('#refName','テストボイス');
  await click('#refGenerate');
  await p.waitForFunction(()=>$('refGenerate').disabled===false);
  assert.equal(posted.length,3,await p.innerText('#refNote'));
  assert.equal(new Set(posted.map(v=>v.reference)).size,3);
  assert.ok(posted.every(v=>v.mode==='fixed'&&v.seed===42&&v.text===posted[0].text));
  for(const width of [420,1050]){
   await p.setViewportSize({width,height:800});
   assert.ok(await p.evaluate(()=>$('references').scrollWidth<=$('references').clientWidth+1));
   await p.screenshot({path:folder+'/import-'+width+'.png'});
  }
  await p.locator('.refClip input').nth(1).check();
  const listenPreview=p.locator('.refClip').nth(1).locator('button').nth(1);
  await listenPreview.click();await p.waitForTimeout(160);
  assert.equal(await listenPreview.getAttribute('aria-pressed'),'true',await p.innerText('#refNote'));
  await click('#refSave');await p.locator('#references').waitFor({state:'hidden'});
  assert.ok(await p.isDisabled('#ttsMode')&&await p.isDisabled('#ttsGender'));
  await saveSettings();await p.reload();await has('接続済み');
  const result=await p.evaluate(()=>{
   let n=0;const ref=voiceProfile(opts).tts.reference;
   for(const emotionLevel of ['off','subtle','natural','rich','anime'])for(const actingLevel of ['off','subtle','natural','rich'])
    for(const manualEmotion of Object.keys(acting.moods))for(const ttsEnding of Object.keys(endings))
    for(const ttsTone of [false,true])for(const personalActing of [false,true]){
     const o={...opts,emotionLevel,actingLevel,manualEmotion,autoEmotion:false,personalActing,ttsEnding,ttsTone};
     const v=voiceProfile(o),d=acting.decide(o,v,'やった！今日は楽しい日だね！');
     if(!ref||v.tts.reference!==ref||v.tts.speaker||v.tts.seed!==42||v.tts.mode!=='fixed'||d.mood!==manualEmotion||
       (emotionLevel==='off'&&d.delivery)||(actingLevel==='off'&&d.event)||v.readEnding!==(ttsTone?ttsEnding:''))throw Error('reference conflict '+n);
     n++;
    }
   return {ref,n};
  });
  assert.equal(result.ref,posted[1].reference);
  await click('#prefs');await goSettings('voice');await p.selectOption('#ttsCharacter','little');
  assert.ok(!await p.isDisabled('#ttsMode'));assert.ok(!await p.evaluate(()=>voiceProfile(speechOptions()).tts.reference));
  await p.selectOption('#ttsCharacter',await p.evaluate(()=>opts.ttsCharacter));
  assert.equal(await p.evaluate(()=>voiceProfile(speechOptions()).tts.reference),result.ref);
  const dl=p.waitForEvent('download');await goSettings('library');await click('#voiceSingle');const zip=await dl;
  const file=await zip.path();await p.setInputFiles('#voiceZip',file);await has('別名で復元しました');
  assert.ok(await p.evaluate(()=>Object.values(desk.presets).filter(v=>v.source==='file'&&v.reference===voiceProfile(opts).tts.reference).length===2));
  assert.deepEqual(errors,[]);console.log('PASS MP3/WAV, 3 generated previews, selection, ZIP, reload and switch, combinations',result.n);return;
 }
 if(process.env.TEST_BACKGROUND){
  // Only the isolated test browser uses a synthetic mic and mock model.
  await p.addInitScript(()=>{
   const capture=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
   navigator.mediaDevices.getUserMedia=async args=>{
    const stream=await capture(args);window.testTrack=stream.getAudioTracks()[0];return stream;
   };
   const play=Audio.prototype.play;
   Audio.prototype.play=function(){
    this.addEventListener('ended',()=>window.testAudioEnded=true,{once:true});
    return play.call(this);
   };
  });
  const wav=require('node:fs').readFileSync(process.env.TEST_SPEECH_WAV).toString('base64');
  let turns=0;
  await p.route('**/audio',route=>route.fulfill({json:{text:'今日の予定は？'}}));
  await p.route('**/chat',route=>{turns++;return route.fulfill({body:'{"text":"今日は晴れです。"}\n{"done":true}\n'})});
  await p.route('**/tts',route=>route.fulfill({body:JSON.stringify({wav})+'\n{"done":true}\n'}));
  await p.route('**/tts-prepare',route=>route.fulfill({json:{ready:true}}));
  const reload=async()=>{await p.reload();await has('接続済み')};
  await reload();
  const cdp=await p.context().newCDPSession(p);
  await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:false});
  const {windowId}=await cdp.send('Browser.getWindowForTarget');
  const changeWindow=async windowState=>{
   await cdp.send('Browser.setWindowBounds',{windowId,bounds:{windowState}});
   assert.equal((await cdp.send('Browser.getWindowBounds',{windowId})).bounds.windowState,windowState);
  };
  const startMic=async()=>{
   await click('#voiceTalk');
   await p.waitForFunction(()=>window.feed&&window.testTrack?.enabled&&$('voiceTalk').dataset.phase==='listening');
  };
  assert.deepEqual(await p.evaluate(()=>[opts.ttsCharacter,opts.ttsEnding,opts.backgroundTalk]),['miu','',false]);
  await p.waitForFunction(()=>document.title==='Strata Chat Remote');
  await startMic();await changeWindow('minimized');
  await p.waitForFunction(()=>!voiceTalk.active(),null,{polling:100,timeout:5000});
  assert.deepEqual(await p.evaluate(()=>[voiceTalk.active(),testTrack.readyState]),[false,'ended']);
  await changeWindow('normal');await click('#prefs');
  await goSettings('display');await p.uncheck('#tray');await goSettings('talk');await p.check('#backgroundTalk');await goSettings('avatar');assert.equal(await p.locator('#avatarMinimized,#avatarTop').count(),0);await saveSettings();
  await reload();
  assert.deepEqual(await p.evaluate(()=>[opts.backgroundTalk,voiceTalk.active(),!!window.testTrack]),[true,false,false]);
  await startMic();await changeWindow('minimized');
  assert.deepEqual(await p.evaluate(()=>[voiceTalk.active(),testTrack.readyState,testTrack.enabled]),[true,'live',true]);
  await feed(1000,.19);await feed(1950);
  await p.waitForFunction(()=>window.testAudioEnded&&$('voiceTalk').dataset.phase==='listening',null,{polling:150,timeout:16000});
  assert.equal(turns,1);
  assert.equal((await cdp.send('Browser.getWindowBounds',{windowId})).bounds.windowState,'minimized');
  await changeWindow('normal');await click('#voiceTalk');
  assert.deepEqual(await p.evaluate(()=>[voiceTalk.active(),testTrack.readyState]),[false,'ended']);
  await p.evaluate(()=>{const old={...opts,ttsCharacter:'little',ttsEnding:'nya'};delete old.yuiDefaultV1;localStorage.setItem('prefs',JSON.stringify(old))});
  await reload();assert.deepEqual(await p.evaluate(()=>[opts.ttsCharacter,opts.ttsEnding]),['miu','']);
  await click('#prefs');await goSettings('voice');await p.selectOption('#ttsCharacter','little');await saveSettings();await reload();
  assert.deepEqual(await p.evaluate(()=>[opts.ttsCharacter,opts.ttsEnding]),['little','nya']);
  assert.deepEqual(errors,[]);
  console.log('PASS Edge minimize, microphone off/on, hidden turn with audio end, restore, Yui and user choice');return;
 }
 if(process.env.TEST_STUDIO){
  const folder=process.env.TEST_STUDIO;
  const fs=require('node:fs'),sample=fs.readFileSync(process.env.TEST_SPEECH_WAV).toString('base64');
  p.setDefaultTimeout(65000);
  p.on('pageerror',e=>console.log(e.message));
  const posted=[],pets=[];
  await traceAvatar(p,pets);
  await p.route('**/window',r=>r.fulfill({json:{}}));
  await p.route('**/tts',r=>{
   posted.push(r.request().postDataJSON());
   return process.env.TEST_REAL_STUDIO?r.continue():r.fulfill({body:JSON.stringify({wav:sample})+'\n{"done":true}\n'});
  });
  await p.reload();await has('接続済み');
  await click('#prefs');assert.equal(await p.inputValue('#avatarSize'),'131');
  assert.equal(await p.evaluate(async()=>(await api('tts-status',{})).selected),'cpu_balance');
  await goSettings('voice');await p.selectOption('#ttsCharacter','yui');
  await p.selectOption('#ttsPreset','custom');await p.fill('#ttsCustom','透明感のある女性の声');
  await p.selectOption('#ttsStyle','custom');await p.fill('#ttsStyleCustom','お茶目に');
  await p.fill('#ttsPersonality','時々冗談を言う');
  await p.selectOption('#ttsEnding','nya');await p.selectOption('#ttsEnding','');
  await p.selectOption('#ttsCharacter','kei');assert.equal(await p.inputValue('#ttsPersonality'),'');
  await p.selectOption('#ttsCharacter','yui');assert.equal(await p.inputValue('#ttsCustom'),'透明感のある女性の声');
  await click('#settings [data-close]');await p.reload();await has('接続済み');await click('#prefs');
  await goSettings('voice');await p.selectOption('#ttsCharacter','yui');assert.equal(await p.inputValue('#ttsStyleCustom'),'お茶目に');
  assert.equal(await p.inputValue('#ttsPersonality'),'時々冗談を言う');
  await goSettings('library');await click('#designVoice');await p.fill('#designName','テスト音声');
  await p.selectOption('#designMethod','mix');await p.fill('#designVoiceText','優しい声');
  await p.selectOption('#designMethod','auto');await p.selectOption('#designMethod','mix');
  assert.equal(await p.inputValue('#designVoiceText'),'優しい声');
  for(const width of [390,1280]){
   await p.setViewportSize({width,height:820});await p.screenshot({path:folder+'/studio-'+width+'.png'});
   assert.ok(await p.evaluate(()=>$('designer').scrollWidth<=$('designer').clientWidth+1));
  }
  await click('#designCandidates');
  await p.waitForFunction(()=>$('designChoices').children.length===3||/失敗|できません|必要/.test($('designNote').textContent),null,{timeout:65000});
  assert.equal(await p.locator('#designChoices .row').count(),3,await p.innerText('#designNote'));
  assert.equal(new Set(posted.map(a=>a.seed)).size,3);
  await p.locator('#designChoices .row').nth(1).locator('button').last().click();await click('#designSave');
  await p.waitForFunction(()=>!$('designer').open);
  const id=await p.inputValue('#ttsCharacter');
  assert.match(id,/^saved-/);
  const download=p.waitForEvent('download');await click('#voiceAll');
  const zip=folder+'/voices.zip';await (await download).saveAs(zip);
  await p.setInputFiles('#voiceZip',zip);await p.waitForFunction(()=>$('zipNote').textContent.includes('復元しました'));
  assert.equal(await p.evaluate(()=>Object.keys(desk.presets).length),2);
  await goSettings('voice');await p.uncheck('#ttsTone');await goSettings('chat');await p.uncheck('#autoName');await saveSettings();
  await p.reload();await has('接続済み');
  const profile=await p.evaluate(()=>voiceProfile(opts).tts);assert.match(profile.reference,/^[a-f0-9]{64}$/);
  assert.equal(profile.seed,posted[1].seed);
  await click('#prefs');await goSettings('voice');await p.fill('#ttsCustom','再調整した澄んだ声');await saveSettings();
  await click('#prefs');await goSettings('voice');await p.selectOption('#ttsCharacter','kei');await p.selectOption('#ttsCharacter',id);
  assert.equal(await p.inputValue('#ttsCustom'),'再調整した澄んだ声');
  await p.fill('#ttsCustom',await p.evaluate(id=>desk.presets[id].settings.ttsCustom,id));await saveSettings();
  const pron=await p.evaluate(()=>['auto','native','terms','ja'].map(readMode=>acting.pronunciation({...opts,readMode,readTerms:'ABC → エービーシー'})('GitHub と 128GB ABC')));
  assert.match(pron[0],/ギットハブ.*128ギガバイト.*エービーシー/);assert.equal(pron[1],'GitHub と 128GB ABC');assert.match(pron[2],/^GitHub.*エービーシー/);
  console.log('PASS drafts, user voice, 3 seeds, fixed reference, ZIP, restore, dictionary');
  await p.evaluate(()=>{config.desktop='test';window.finishes=0;const play=Audio.prototype.play;const seen=new WeakSet();
   Audio.prototype.play=function(){if(!seen.has(this)){seen.add(this);this.addEventListener('ended',()=>window.finishes++)}return play.call(this)};});
  const tail='一つ目です。二つ目です。三つ目です。四つ目です。五つ目です。最後の合言葉は青い空です。';
  await p.route('**/audio',r=>r.fulfill({json:{text:'質問です。'}}));
  await p.route('**/chat',r=>r.fulfill({body:JSON.stringify({text:tail})+'\n{"done":true}\n'}));
  await p.selectOption('#voiceLength','one');await click('#voiceTalk');
  await p.waitForFunction(()=>window.feed&&$('voiceTalk').dataset.phase==='listening');
  assert.equal(await p.locator('#talkMini').count(),0);
  await p.locator('#bodySprite').screenshot({path:folder+'/portrait.png'});
  await feed(900,.15);await feed(2400);
  await p.waitForFunction(()=>speech?.voiceOwner&&speech.audio.currentTime>0);
  await p.waitForFunction(()=>!speech&&!job&&$('voiceTalk').dataset.phase==='listening');
  assert.equal(posted.at(-1).reference,profile.reference);assert.equal(posted.at(-1).text,tail);
  assert.ok(pets.some(e=>e.phase==='speaking'&&Number(e.lip)>0)&&pets.some(e=>e.phase==='speaking'&&e.lip==='0'));
  assert.equal(await p.evaluate(()=>current.messages.at(-1).content),tail);
  assert.ok(await p.evaluate(()=>window.finishes>=1));
  await click('#avatarToggle');assert.equal(await p.getAttribute('#avatarToggle','aria-pressed'),'false');
  await click('#voiceTalk');
  if(!process.env.TEST_REAL_STUDIO){
   const before=posted.length,played=await p.evaluate(()=>window.finishes);
   const long='今日はいい天気です。'.repeat(410)+'最後の合言葉は青い空です。';
   await p.evaluate(async text=>{
    const index=current.messages.length-1;
    const result=await readAnswer({currentTarget:document.createElement('button')},index,text,opts);
    if(result!=='ended')throw Error('Playback '+result);
   },long);
   assert.equal(posted.slice(before).map(a=>a.text).join(''),long);
   assert.equal(await p.evaluate(()=>window.finishes)-played,posted.length-before);
   console.log('PASS long playback',long.length,'chars',posted.length-before,'audio ended events');
  }
  assert.deepEqual(errors,[]);console.log('PASS mini, lip envelope, complete playback including 6th sentence on one-sentence setting');return;
 }
 if(process.env.TEST_ACTING){
  p.setDefaultTimeout(10000);
  const voices=[],pets=[];
  const wav=require('node:fs').readFileSync(process.env.TEST_SPEECH_WAV).toString('base64');
  await p.route('**/tts',route=>{
   voices.push(route.request().postDataJSON());
   return route.fulfill({body:JSON.stringify({wav,timing:{sampling_ms:230,codec_ms:90,text_ms:50,audio_ms:1200,wall_ms:400}})+'\n{"done":true}\n'});
  });
  await p.route('**/tts-prepare',route=>route.fulfill({json:{ready:true}}));
  await p.route('**/audio',route=>route.fulfill({json:{text:'合格したよ'}}));
  await traceAvatar(p,pets);
  await p.reload();await has('接続済み');
  await click('#prefs');
  const count=await p.evaluate(()=>{
   const check=(x,msg)=>{if(!x)throw Error(msg)};
   const v=acting.pronunciation({...opts,userName:'一郎',userReading:'イチロウ',voiceTerms:'エー → A\nえい → A\nエイ → A\nエービー → A B',readTerms:'Codex → コーデックス'});
   check(v('一郎のA B、A codex myCodex https://abc/Codex')==='イチロウのエービー、エイ コーデックス myCodex https://abc/Codex','辞書');
   let count=0;
   for(const id of featuredVoices){
    const base={...opts,ttsTone:true,ttsStyle:'character',ttsCharacter:id,ttsEnding:'',ttsGender:'auto',ttsMode:'fixed',ttsPreset:'character'};
    const profile=voiceProfile(base);
    check(acting.people[id]&&profile.tts.speaker===id,id);
    for(const emotionLevel of ['off','subtle','natural','rich','anime'])for(const actingLevel of ['off','subtle','natural','rich'])
     for(const manualEmotion of Object.keys(acting.moods))for(const personalActing of [false,true]){
      const o={...base,emotionLevel,actingLevel,manualEmotion,autoEmotion:false,personalActing};
      const d=acting.decide(o,profile,'やった！ 一緒に行こう！');
      check(voiceProfile(o).tts.speaker===id&&d.mood===manualEmotion,id);
      check(emotionLevel!=='off'||!d.delivery,'感情オフ');
      check(actingLevel!=='off'||!d.event,'演技オフ');
      check(id!=='nobunaga'||!d.event,'間の重複');
      check(!d.event||!acting.decide(o,profile,'やった！ 一緒に行こう！','',d.event).event,'同じ演技');
      check(!acting.decide(o,profile,'よかった！','つらい').event,'深刻');
      const t=acting.decide(o,profile,'GPUの測定が完了しました！');check(!t.delivery&&!t.event,'技術');
      count++;
     }
   }
   return count;
  });
  assert.equal(count,4200);
  const actors=await p.evaluate(()=>{
   const rows=acting.cast([...featuredVoices].map(id=>namedVoices[id][0]+'：やった！ 今日は楽しい日だね！').join('\n'),opts);
   return rows.map(({text,settings,profile})=>{
    const d=acting.decide(settings,profile,text);
    return {text,...profile.tts,...d.style,delivery:d.delivery,acting_event:d.event};
   });
  });
  require('node:fs').writeFileSync(process.env.TEST_ACTING+'-cast.json',JSON.stringify(actors,null,2));
  await goSettings('dictionary');await p.fill('#readTerms','Strata → ストラータ');
  await p.fill('#readExample','Strata と Codex');
  for(const [id,field] of [['readingTest',''],['actingTest',''],['castPlay','ヒナ：やった！ 楽しい！\nレイ：こんにちは。{voice:default}その後。']]){
   await goSettings({readingTest:'dictionary',actingTest:'acting',castPlay:'library'}[id]);
   if(field)await p.fill('#castText',field);
   const before=voices.length;
   await click('#'+id);
   await p.waitForFunction(n=>speech?.metrics?.count===n,field?3:1);
   await p.waitForFunction(()=>speech?.audio.currentTime>0);
   await click('#'+id);
   assert.equal(voices.length-before,field?3:1);
  }
  assert.match(voices[0].text,/ストラータ と コデックス/);
  assert.match(voices[1].delivery,/happy/);assert.equal(voices[1].acting_event,'');
  assert.deepEqual(voices.slice(2).map(v=>v.speaker),['little','kei','miu']);
  assert.equal(voices.at(-1).mode,'fixed');
  assert.deepEqual(voices.slice(2).map(v=>v.text),['やった！ 楽しい！','こんにちは。','その後。']);
  await goSettings('acting');await p.selectOption('#emotionLevel','rich');await p.selectOption('#actingLevel','rich');
  await p.uncheck('#autoEmotion');await p.selectOption('#manualEmotion','joy');
  for(const width of [390,1280]){
   await p.setViewportSize({width,height:800});
   await p.locator('#actingHint').evaluate(el=>el.scrollIntoView({block:'center'}));
   assert.ok(await p.evaluate(()=>$('params').scrollWidth<=$('params').clientWidth+1));
   await p.screenshot({path:process.env.TEST_ACTING+'-'+width+'.png'});
  }
  await saveSettings();await p.reload();await has('接続済み');
  await p.evaluate(()=>{
   if(opts.manualEmotion!=='joy'||opts.autoEmotion||opts.emotionLevel!=='rich')throw Error('保存できません');
   config.desktop='test';
   const fetchOrig=window.fetch;
   window.fetch=(url,...rest)=>{
    if(url!=='/chat')return fetchOrig(url,...rest);
    window.complete=false;
    return Promise.resolve(new Response(new ReadableStream({start(controller){
     const send=data=>controller.enqueue(new TextEncoder().encode(JSON.stringify(data)+'\n'));
     send({text:'合格おめでとう！'});
     window.finishAnswer=()=>{send({text:'本当によかったね。'});send({done:true});window.complete=true;controller.close()};
    }})));
   };
  });
  await click('#voiceTalk');await p.waitForFunction(()=>window.feed&&$('voiceTalk').dataset.phase==='listening');
  await feed(900,.18);await feed(2100);
  await p.waitForFunction(()=>speech?.audio.currentTime>0);
  assert.ok(await p.evaluate(()=>!window.complete&&!!job));
  assert.equal(await p.getAttribute('#petBadge','data-state'),'speak');
  assert.match(await p.textContent('#voiceReport'),/文字起こし/);
  await p.evaluate(()=>window.finishAnswer());
  await p.waitForFunction(()=>speech?.metrics?.count===2&&speech.done);
  assert.equal(voices.length,7);
  assert.match(voices[5].text,/合格/);assert.doesNotMatch(voices[6].text,/合格/);
  assert.match(voices[6].text,/本当/);assert.equal(voices[6].acting_event,'');
  assert.ok(pets.some(x=>x.phase==='speaking'&&x.face==='joy'));
  assert.ok(await p.evaluate(()=>!JSON.stringify(current.messages).includes('excited')));
  assert.match(await p.textContent('#voiceReport'),/波形への変換　180 ms/);
  if(!await p.isVisible('#talkCut'))await click('#talkDetails');await click('#talkCut');
  await p.waitForFunction(()=>!speech&&!job&&$('voiceTalk').dataset.phase==='listening');
  await feed(900,.18);await feed(2100);
  await p.waitForFunction(()=>speech?.audio.currentTime>0);
  if(!await p.isVisible('#talkCut'))await click('#talkDetails');await click('#talkCut');await p.evaluate(()=>window.finishAnswer());
  await p.waitForFunction(()=>!speech&&!job);
  assert.equal(voices.length,8);
  await p.evaluate(()=>{opts.earlySpeech=false;opts.emotionLevel='off';opts.actingLevel='off';window.finishAnswer=null});
  await feed(900,.18);await feed(2100);
  await p.waitForFunction(()=>!!window.finishAnswer);
  await p.waitForTimeout(180);
  assert.equal(voices.length,8);
  await p.evaluate(()=>window.finishAnswer());
  await p.waitForFunction(()=>speech?.audio.currentTime>0);
  assert.equal(voices.length,9);
  assert.match(voices[8].text,/合格.*本当/);
  assert.equal(voices[8].delivery,'');assert.equal(voices[8].acting_event,'');
  await click('#voiceTalk');
  assert.deepEqual(errors,[]);console.log('PASS acting',count,'readings, cast, early audio, interrupt, pet, diagnostics');return;
 }
 if(process.env.TEST_COMPACT){
  for(const open of [false,true,false]){
   await p.reload();await has('接続済み');await click('#voiceTalk');await p.waitForSelector('#talkDetails');
   assert.equal(await p.isVisible('#talkOptions'),open);
   for(const width of [1280,390,820]){
    await p.setViewportSize({width,height:810});
    const field=p.locator('#talkText');
    assert.equal(await p.locator('#talkMini').count(),0);
    assert.ok(await p.isVisible('#talkCut')&&await field.isVisible()&&!await p.isVisible('#prompt'));
    await field.fill('https://example.org/');
    assert.ok(await p.isVisible('#talkUrlHint'));
    assert.ok(await field.evaluate(e=>e.clientHeight<=33&&e.closest('#talkEntry').scrollWidth<=e.closest('#talkEntry').clientWidth));
    await field.fill('');
    const size=await p.locator('#voicePanel').evaluate(e=>[e.clientWidth,e.scrollWidth,e.clientHeight,document.getElementById('compose').clientHeight]);
    console.log(width,open,size);assert.equal(size[0],size[1]);
    if(width===1280){
     await p.locator('#compose').screenshot({path:process.env.TEST_COMPACT+'/'+(open?'expanded':'compact')+'.png'});
     if(!open)assert.ok(size[2]<65);
    }
   }
   await click('#talkMute');await click('#talkMute');
   if(!open&&await p.evaluate(()=>localStorage.getItem('talkDetailsOpen')==='0')){await click('#voiceTalk');break}
   await click('#talkDetails');await click('#voiceTalk');assert.ok(await p.isVisible('#voiceLength'));
  }
  assert.deepEqual(errors,[]);return;
 }
 if(process.env.TEST_PET){
  const pets=[],voices=[];
  assert.equal(await p.evaluate(()=>opts.voicePet),'plush');
  for(const [before,adopted,expected] of [['white',false,'plush'],['white',true,'plush'],['off',false,'off'],['plush',false,'plush']]){
   await p.evaluate(([voicePet,beretDefault])=>localStorage.setItem('prefs',JSON.stringify({...opts,voicePet,beretDefault})),[before,adopted]);
   await p.reload();await has('接続済み');
   assert.equal(await p.evaluate(()=>opts.voicePet),expected);
  }
  await traceAvatar(p,pets);
  await p.route('**/audio',route=>route.fulfill({json:{text:'次は？'}}));
  await p.route('**/chat',route=>route.fulfill({body:'{"text":"はい、次は何ですか？"}\n{"done":true}\n'}));
  const wav=require('node:fs').readFileSync(process.env.TEST_SPEECH_WAV).toString('base64');
  await p.route('**/tts',route=>{
   voices.push(route.request().postDataJSON());
   return route.fulfill({body:(JSON.stringify({wav})+'\n').repeat(2)+'{"done":true}\n'});
  });
  await click('#prefs');await goSettings('voice');await p.selectOption('#ttsCharacter','nobunaga');
  assert.equal(await p.inputValue('#avatarWhen'),'talk');
  await goSettings('avatar');await p.selectOption('#avatarWhen','always');
  await goSettings('voice');await p.selectOption('#ttsMode','fixed');await p.selectOption('#ttsEngine','cpu_fast');await saveSettings();
  await p.reload();await has('接続済み');
  await p.evaluate(()=>config.desktop='test');
  const native=[];
  p.on('request',r=>{if(r.url().endsWith('/pet'))native.push(r.url())});
  await p.evaluate(()=>{
   const area=$('chatPet');
   window.states=[];
   new MutationObserver(()=>states.push([area.dataset.mode,area.dataset.phase])).observe(area,{attributes:true,attributeFilter:['data-phase','data-mode']});
  });
  const pet=async(selector,value,skin,phase)=>{
   if(value)await p.selectOption(selector,value);else await click(selector);
   await p.waitForFunction(([skin,phase])=>{
    const d=$('chatPet').dataset;
    return d.mode===skin&&(!phase||d.phase===phase);
   },[skin==='plush'?'round':skin,phase]);
   return {size:await p.evaluate(()=>Number($('chatPet').dataset.size))};
  };
  await pet('#avatarToggle',null,'off','');
  await pet('#avatarToggle',null,'plush','idle');
  assert.equal(await p.getAttribute('#avatarToggle','aria-pressed'),'true');
  assert.equal(await p.evaluate(()=>voiceTalk.active()),false);
  await pet('#voiceTalk',null,'plush','listening');
  assert.equal(await p.locator('#talkPet').count(),0);
  assert.equal(await p.isVisible('#talkOptions'),false);
  assert.ok(await p.isVisible('#talkVoice')&&await p.isVisible('#talkRate'));
  await click('#talkDetails');
  assert.ok(await p.isVisible('#voiceLength'));
  assert.equal(await p.inputValue('#talkSprite'),'small');
  assert.deepEqual(await p.locator('#talkSprite option').allTextContents(),['丸型','全身']);
  await pet('#talkSprite','full','full','listening');
  await p.waitForFunction(()=>document.querySelector('#bodySprite').getContext('2d').getImageData(256,200,1,1).data[3]>0);
  const inside=()=>p.evaluate(()=>{
   const box=document.querySelector('#bodySprite').getBoundingClientRect(),v=document.querySelector('#viewport').getBoundingClientRect();
   return box.width>0&&box.left>=v.left&&box.right<=v.right&&box.top>=v.top&&box.bottom<=v.bottom;
  });
  assert.ok(await inside());
  const original=p.viewportSize();
  await p.setViewportSize({width:1450,height:1050});
  await p.waitForFunction(()=>document.querySelector('#bodySprite').offsetHeight===320&&document.querySelector('#chatPet').offsetHeight>350);
  await p.waitForFunction(()=>{
   const a=$('chatPet'),b=$('bodySprite').getBoundingClientRect();
   return a.offsetWidth===$('viewport').offsetWidth&&document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)===$('bodySprite');
  });
  const body=p.locator('#bodySprite'),r=await body.boundingBox();
  await p.mouse.move(r.x+r.width/2,r.y+r.height/2);
  await p.mouse.down();await p.mouse.move(1,1,{steps:5});await p.mouse.up();
  await p.waitForFunction(()=>!!localStorage.chatPetPosition);
  assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.chatPetPosition)),[0,0]);
  await body.click({button:'right'});
  await p.locator('#bodyTools input').press('End');
  await p.waitForFunction(()=>opts.fullSize===640);
  await p.setViewportSize({width:720,height:610});
  await p.waitForFunction(()=>document.querySelector('#bodySprite').offsetHeight<=document.querySelector('#viewport').clientHeight);
  assert.ok(await inside());
  await p.setViewportSize(original);
  await p.keyboard.press('Escape');
  assert.equal(await p.evaluate(()=>voiceTalk.active()),true);
  assert.deepEqual(native,[]);
  assert.equal((await pet('#talkSprite','small','plush','listening')).size,131);
  await p.route('**/window',r=>r.fulfill({json:{}}));
  const togglePet=async on=>{
   await click('#prefs');
   await goSettings('avatar');await p.locator('#voicePet').setChecked(on);
   await saveSettings();
   assert.equal(await p.isVisible('#bodySprite'),on);
  };
  assert.equal(await p.inputValue('#talkEnding'),'dearu');
  await togglePet(false);await togglePet(true);
  await pet('#talkMute',null,'plush','muted');await pet('#talkMute',null,'plush','listening');
  await p.selectOption('#talkDialect','広島弁');
  await p.selectOption('#talkAccent','en');
  await feed(1100,.18);await feed(1900);
  await p.waitForFunction(()=>speech?.audio.currentTime>0);
  const a=voices.at(-1);
  assert.equal(a.engine,'cpu_fast');assert.equal(a.speaker,'nobunaga');
  assert.equal(a.english_accent,true);assert.equal(a.dialect,'広島弁');
  assert.equal(a.ack_pause,true);assert.equal(a.text,'であるか。次は何であるか？');
  const clipMs=await p.evaluate(()=>Math.ceil(speech.audio.duration*1000));
  assert.ok(Number.isFinite(clipMs));
  await p.waitForFunction(()=>speech?.gap,null,{timeout:clipMs+4500});const start=Date.now();
  await p.waitForFunction(()=>speech?.playing&&speech?.audio.currentTime>0);assert.ok(Date.now()-start>=420);
  const states=await p.evaluate(()=>window.states);
  for(const phase of ['hearing','speaking','preparing'])assert.ok(states.some(([mode,state])=>mode==='round'&&state===phase),phase);
  if(!await p.isVisible('#talkCut'))await click('#talkDetails');await click('#talkCut');await togglePet(false);
  await p.selectOption('#talkVoice','kei');
  assert.deepEqual(await p.evaluate(()=>[opts.ttsAccent,opts.ttsDialect,opts.ttsEnding,opts.voicePet]),['auto','auto','','off']);
  await togglePet(true);
  await pet('#talkSprite','full','full','listening');
  assert.ok(await p.isVisible('#bodySprite'));
  await pet('#voiceTalk',null,'plush','idle');
  assert.equal(await p.getAttribute('#chatPet','data-mode'),'round');
  await click('#prefs');await goSettings('avatar');await p.selectOption('#avatarWhen','talk');
  assert.equal(await p.inputValue('#avatarStyle'),'full');
  await p.selectOption('#avatarStyle','small');
  await saveSettings();
  assert.ok(!await p.isVisible('#bodySprite'));
  const pressed=()=>p.getAttribute('#avatarToggle','aria-pressed');
  assert.equal(await pressed(),'false');
  await pet('#avatarToggle',null,'plush','idle');
  assert.equal(await pressed(),'true');
  assert.ok(await p.isVisible('#bodySprite'));
  await pet('#avatarToggle',null,'off','');
  assert.deepEqual(await p.evaluate(()=>[opts.voicePet,opts.avatarWhen,voiceTalk.active()]),['plush','talk',false]);
  await pet('#voiceTalk',null,'plush','listening');
  assert.equal(await pressed(),'true');
  await pet('#voiceTalk',null,'off','');
  assert.equal(await pressed(),'false');
  await pet('#avatarToggle',null,'plush','idle');
  await pet('#voiceTalk',null,'plush','listening');
  await pet('#voiceTalk',null,'off','');
  await pet('#avatarToggle',null,'plush','idle');
  await p.evaluate(()=>avatar.hide());
  assert.equal(await pressed(),'false');
  await click('#prefs');await goSettings('avatar');await p.uncheck('#voicePet');await saveSettings();
  await pet('#avatarToggle',null,'plush','idle');
  assert.equal(await p.evaluate(()=>opts.voicePet),'off');
  await pet('#avatarToggle',null,'off','');
  await click('#prefs');await goSettings('avatar');await p.check('#voicePet');await saveSettings();
  await pet('#voiceTalk',null,'plush','listening');
  await pet('#voiceTalk',null,'off','');
  await pet('#avatarToggle',null,'plush','idle');
  await p.reload();await has('接続済み');
  assert.equal(await p.getAttribute('#avatarToggle','aria-pressed'),'false');
  assert.deepEqual(native,[]);assert.deepEqual(errors,[]);console.log('PASS CPU Fast, pause, voice controls, embedded avatars and mute');return;
 }
 if(process.env.TEST_TALK_CONTROLS){
  p.setDefaultTimeout(process.env.TEST_CPU?45000:10000);
  const wav=require('node:fs').readFileSync(process.env.TEST_SPEECH_WAV).toString('base64');
  const requests=[],voices=[];let transcript='最初の質問',reads=0,fail=false;
  await p.route('**/audio',route=>route.fulfill({json:{text:transcript}}));
  await p.route('**/tts',route=>{
   voices.push(route.request().postDataJSON());reads++;
   if(process.env.TEST_CPU){
    if(voices.at(-1).engine!=='cpu_balance')throw Error('unexpected GPU request');
    return route.continue();
   }
   if(fail){fail=false;return route.fulfill({body:'{"error":"テスト用エラー"}\n'})}
   return route.fulfill({body:JSON.stringify({wav})+'\n{"done":true}\n'});
  });
  await p.route('**/chat',route=>{
   requests.push(route.request().postDataJSON());
   return route.fulfill({body:'{"text":"短い回答です。"}\n{"done":true}\n'});
  });
  const speaking=()=>p.waitForFunction(()=>speech?.audio.currentTime>0);
  const listen=()=>p.waitForFunction(()=>document.querySelector('#voiceTalk').dataset.phase==='listening');
  await click('#prefs');
  assert.equal(await p.inputValue('#ttsEngine'),'cpu_balance');
  for(const engine of ['cpu_fast','pdd4','pdd2']){
   await goSettings('voice');await p.selectOption('#ttsEngine',engine);await saveSettings();
   await p.reload();await has('接続済み');
   assert.equal(await p.evaluate(()=>opts.ttsEngine),engine);
   if(engine!=='pdd2')await click('#prefs');
  }
  await p.evaluate(()=>{delete opts.cpuBalanceDefault;localStorage.setItem('prefs',JSON.stringify(opts))});
  await p.reload();await has('接続済み');await click('#prefs');
  assert.equal(await p.inputValue('#ttsEngine'),'cpu_balance');
  assert.ok(await p.isVisible('#cpuHint'));
  await goSettings('voice');await p.selectOption('#ttsCharacter','maid');
  await p.selectOption('#ttsGender','female');
  await p.selectOption('#ttsEnding','nya');
  assert.equal(await p.inputValue('#ttsGender'),'female');
  assert.equal(await p.inputValue('#ttsEnding'),'nya');
  await click('#ttsPreview');await p.waitForFunction(()=>speech?.audio.currentTime>0);
  const preview=voices.pop();reads--;assert.equal(preview.engine,'cpu_balance');await click('#ttsPreview');
  if(process.env.TEST_CPU)await p.evaluate(()=>api('tts-release',{}));
  await saveSettings();
  const prepared=p.waitForResponse('**/tts-prepare');
  await click('#voiceTalk');await listen();
  const ready=await prepared;
  assert.equal((await ready.json()).ready,true);
  assert.equal(prepares.length,1);
  for(const k of ['speaker','gender','preset','custom','style','style_custom','anchor_style','engine','mode'])
   assert.equal(prepares[0][k],preview[k],k);
  assert.equal(reads,0);
  assert.equal(await p.inputValue('#talkModeVoice'),'fixed');
  assert.equal(await p.inputValue('#talkVoice'),'maid');
  assert.equal(await p.inputValue('#talkGender'),'female');
  assert.equal(await p.inputValue('#talkEnding'),'nya');
  assert.match(await p.innerText('#talkProfile'),/女性.*ミレイ.*にゃー/);
  if(!await p.isVisible('#talkModeVoice'))await click('#talkDetails');
  assert.equal(await p.locator('#talkMini').count(),0);
  await feed(1200,.12);await feed(1100);assert.equal(requests.length,0);
  await feed(21000,.12);await feed(1200);assert.equal(requests.length,0);
  await feed(400);await speaking();
  for(const k of ['speaker','gender','preset','custom','style','style_custom','anchor_style','engine','mode'])
   assert.equal(voices[0][k],preview[k],k);
  assert.match(requests[0].messages[0].content,/メイド/);
  assert.match(requests[0].messages[0].content,/にゃー/);
  if(process.env.TEST_CPU){
   await click('#voiceTalk');await p.waitForFunction(()=>!speech);
   await click('[data-read-answer]');await speaking();await click('[data-read-answer]');
   assert.equal(voices.at(-1).engine,'cpu_balance');
   await click('#prefs');await goSettings('performance');await click('#ttsRelease');await has('読み上げ用のメモリを解放しました。');
   assert.deepEqual(errors,[]);console.log('PASS real CPU preview, voice conversation, manual replay and release');return;
  }
  await p.selectOption('#talkModeVoice','direct');
  assert.equal(await p.evaluate(()=>opts.ttsMode),'direct');
  await p.selectOption('#talkModeVoice','fixed');
  await p.selectOption('#talkRate','0.95');
  assert.equal(await p.evaluate(()=>speech.audio.playbackRate),.95);
  await p.selectOption('#talkRate','1');
  assert.equal(requests.length,1);assert.match(requests[0].messages[0].content,/120字/);
  transcript='訂正の質問';
  await feed(600,.14);assert.ok(await p.evaluate(()=>speech.held&&speech.audio.paused));
  await feed(2600);await p.waitForFunction(()=>current.messages.filter(m=>m.role==='user').length===2);
  await speaking();assert.equal(requests[1].messages.at(-1).content,transcript);
  transcript='ストップ';await feed(500,.12);await feed(2600);await listen();
  assert.equal(requests.length,2);assert.equal(await p.evaluate(()=>!!speech),false);
  await p.selectOption('#pace','manual');await click('#talkMute');await feed(800,.12);
  assert.ok(await p.isDisabled('#talkCommit'));await click('#talkMute');
  transcript='手動です';fail=true;await feed(700,.12);await feed(4700);assert.equal(requests.length,2);
  await click('#talkCommit');await speaking();assert.equal(reads,4);assert.equal(requests.length,3);
  await p.selectOption('#barge','queue');transcript='次の質問';await feed(700,.12);await click('#talkCommit');
  await p.waitForFunction(()=>document.querySelector('#voiceTalkState').textContent.includes('予約'));
  assert.equal(requests.length,3);
  await p.selectOption('#talkVoice','kind');
  assert.equal(await p.inputValue('#talkGender'),'auto');
  assert.equal(await p.inputValue('#talkEnding'),'');
  await p.selectOption('#talkEnding','yansu');
  await p.waitForFunction(()=>current.messages.filter(m=>m.role==='user').length===4,{},{timeout:16000});
  await speaking();
  assert.match(requests.at(-1).messages[0].content,/優しいお姉さん/);
  assert.match(requests.at(-1).messages[0].content,/でやんす/);
  assert.equal(voices.at(-1).custom,'温かく柔らかな中音');
  assert.equal(voices.at(-1).gender,'female');
  if(!await p.isVisible('#talkCut'))await click('#talkDetails');await click('#talkCut');await listen();
  await p.selectOption('#pace','1500');transcript='それで';await feed(700,.12);await feed(1600);
  await p.waitForFunction(()=>document.querySelector('#talkDraft').textContent.includes('続きを'));
  assert.equal(requests.length,4);
  transcript='続きです';await feed(700,.12);await feed(1600);await speaking();
  assert.equal(requests.at(-1).messages.at(-1).content,'それで続きです');
  await p.selectOption('#barge','wait');await feed(700,.12);await feed(1600);
  assert.equal(await p.evaluate(()=>speech.held),false);
  await p.selectOption('#barge','revise');transcript='もっと短く';await feed(700,.12);await feed(1600);
  await p.waitForFunction(()=>current.messages.filter(m=>m.role==='user').length===6);
  await speaking();assert.match(requests.at(-1).messages.at(-1).content,/補足・訂正/);
  if(!await p.isVisible('#talkCut'))await click('#talkDetails');await click('#talkCut');await listen();await click('#voiceTalk');
  await p.fill('#prompt','図書館の特徴を5つ挙げて');await p.press('#prompt','Enter');
  await p.waitForFunction(()=>!job&&current.messages.at(-1).role==='assistant');
  assert.doesNotMatch(JSON.stringify(requests.at(-1).messages),/カエデ|でやんす|にゃー|音声会話用の返答/);
  assert.equal(await p.evaluate(()=>current.messages.at(-1).voicePersona),undefined);
  await p.unroute('**/chat');
  await click('#prefs');
  assert.equal(await p.inputValue('#ttsCharacter'),'kind');
  assert.equal(await p.inputValue('#ttsEnding'),'yansu');
  assert.equal(await p.inputValue('#ttsGender'),'auto');
  await goSettings('voice');await p.selectOption('#ttsCharacter','little');await p.selectOption('#ttsGender','female');await p.selectOption('#ttsEnding','yansu');await goSettings('library');await click('#favorite');
  p.once('dialog',d=>d.accept('試作の声'));await click('#storeVoice');
  await p.waitForFunction(()=>document.querySelector('#ttsCharacter').value.startsWith('saved-'));
  const myVoice=await p.inputValue('#ttsCharacter');
  await goSettings('voice');await p.selectOption('#ttsCharacter','kind');await p.selectOption('#ttsGender','male');await p.selectOption('#ttsEnding','nya');
  await p.evaluate(id=>{desk.presets[id].settings.ttsEngine='pdd4'},myVoice);
  await p.selectOption('#ttsCharacter',myVoice);
  assert.equal(await p.inputValue('#ttsEngine'),'cpu_balance');
  assert.equal(await p.inputValue('#ttsGender'),'female');
  assert.equal(await p.inputValue('#ttsEnding'),'yansu');
  await goSettings('model');await p.check('#modelPrefs');await goSettings('chat');await p.check('#summarize');await goSettings('display');await p.selectOption('#accent','blue');
  await saveSettings();
  assert.equal(await p.evaluate(()=>voiceProfile(opts).tts.gender),'female');
  await p.evaluate(()=>{
   const messages=Array.from({length:24},(_,i)=>[{role:'user',content:'質問'+i},{role:'assistant',content:'回答'+i}]).flat();
   desk.compact(messages);if(messages.length!==24||!messages[0].content.includes('抜粋'))throw Error('summary');
  });
  await click('.item .icon');await p.fill('#folderName','確認用');await click('#rename .primary');
  await p.locator('#folderFilter').waitFor();await p.selectOption('#folderFilter','f確認用');
  assert.equal(await p.locator('.item').count(),1);
  const data=await p.evaluate(()=>api('backup',{}));assert.equal(data.chats[0].folder,'確認用');
  const restored=await p.evaluate(data=>api('restore',data),data);
  assert.notEqual(data.chats[0].id,restored.chats[0].id);
  await p.reload();await has('接続済み');
  assert.equal(await p.evaluate(()=>voiceProfile(opts).tts.gender),'female');
  await p.fill('#prompt','停止');await click('#send');await has('回答の前半');
  await p.fill('#prompt','次の入力');await p.press('#prompt','Enter');await has('送信予約中');
  await p.waitForFunction(()=>!job&&current?.messages.length===4,{},{timeout:16000});
  assert.equal(await p.evaluate(()=>current.messages[2].content),'次の入力');
  for(const width of [1280,390]){
   await p.setViewportSize({width,height:760});await click('#prefs');
   await goSettings('talk');
   await p.screenshot({path:process.env.TEST_TALK_CONTROLS+'/settings-'+width+'.png'});
   await click('#settings [data-close]');await click('#voiceTalk');await listen();
   await p.screenshot({path:process.env.TEST_TALK_CONTROLS+'/talk-'+width+'.png'});
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);await click('#voiceTalk');
  }
  assert.deepEqual(errors,[]);console.log('PASS conversation controls, history restore, profiles, queue and narrow layout');return;
 }
 if(process.env.TEST_SPEECH_WAV){
  await p.reload();await has('接続済み');
  p.setDefaultTimeout(20000);
  const wav=require('node:fs').readFileSync(process.env.TEST_SPEECH_WAV).toString('base64'),calls=[];
  await p.route('**/tts',route=>{
   calls.push(route.request().postDataJSON());
   return route.fulfill({body:JSON.stringify({wav})+'\n{"done":true}\n'});
  });
  await p.route('**/audio',route=>route.fulfill({json:{text:'短い質問です。'}}));
  await click('#prefs');
  await goSettings('voice');
  for(const preset of ['cute_sweet','cute_pop','cute_bell','nanoda']){
   await p.selectOption(preset==='nanoda'?'#ttsCharacter':'#ttsPreset',preset);await goSettings('voice');await click('#ttsPreview');
   await p.waitForFunction(()=>speech?.audio.currentTime>0);
   if(preset==='nanoda'){
    assert.equal(calls.at(-1).preset,'custom');assert.match(calls.at(-1).text,/ボクの出番なのだ！/);
    assert.match(await p.innerText('#ttsExample'),/なのだ/);
    assert.equal(await p.evaluate(()=>nanodaReading('了解なのだ！ 確認します。元気です。')),'了解なのだ！ 確認するのだ。元気なのだ。');
   }else assert.equal(calls.at(-1).preset,preset);
   await click('#ttsPreview');
  }
  await p.selectOption('#ttsCharacter','');
  calls.length=0;
  await p.selectOption('#ttsEngine','pdd2');
  await p.selectOption('#ttsPreset','cute_bell');
  await p.selectOption('#ttsStyle','cheerful');await click('#ttsPreview');
  await p.waitForFunction(()=>speech?.audio.currentTime>0);
  await p.selectOption('#ttsRate','1.25');
  assert.equal(await p.evaluate(()=>speech.audio.playbackRate),1.25);
  await p.selectOption('#ttsRate','1');await click('#ttsPreview');
  await saveSettings();
  assert.equal(await p.inputValue('#voiceLength'),'normal');
  await p.selectOption('#voiceLength','short');
  const transcript='結論です。理由です。補足です。';
  const voiceRequests=[];
  await p.route('**/chat',route=>{
   voiceRequests.push(route.request().postDataJSON());
   return route.fulfill({body:JSON.stringify({text:transcript})+'\n{"done":true}\n'});
  });
  const askByVoice=async()=>{
   await click('#voiceTalk');
   await p.waitForFunction(()=>document.querySelector('#voiceTalk').dataset.phase==='listening');
   await feed(1200,.12);await feed(4200);
  };
  await askByVoice();
  await p.waitForFunction(()=>speech?.voiceOwner&&speech.audio.currentTime>0);
  await p.waitForFunction(()=>!speech&&document.querySelector('#voiceTalk').dataset.phase==='listening');
  await click('#voiceTalk');
  await click('[data-read-answer]');await p.waitForFunction(()=>speech?.audio.currentTime>0);
  await click('[data-read-answer]');await p.waitForFunction(()=>!speech);
  assert.equal(calls.length,3);
  assert.equal(prepares.length,1);assert.equal(prepares[0].engine,'pdd2');
  for(const c of calls)assert.deepEqual([c.engine,c.preset,c.style],['pdd2','cute_bell','cheerful']);
  assert.equal(calls[1].text,transcript);
  assert.equal(calls[2].text,transcript);
  assert.match(voiceRequests[0].messages[0].content,/1〜2文/);
  for(const [key,hint,expected] of [['one','30字',transcript],['normal','120字',transcript],['detail','250字',transcript],['free','',transcript]]){
   await p.selectOption('#voiceLength',key);await askByVoice();
   await p.waitForFunction(()=>speech?.voiceOwner&&speech.audio.currentTime>0);
   const req=voiceRequests.at(-1);
   assert.equal(calls.at(-1).text,expected);
   if(hint)assert.ok(req.messages[0].content.includes(hint));
   else assert.ok(!JSON.stringify(req.messages).includes('音声会話用の返答'));
   await click('#voiceTalk');await p.waitForFunction(()=>!speech);
  }
  await p.unroute('**/chat');
  await p.selectOption('#voiceLength','one');
  await p.reload();await has('接続済み');assert.equal(await p.inputValue('#voiceLength'),'one');
  for(const preset of ['nanoda','custom','cute_pop']){
   if(preset!=='custom')await click('#new');
   await click('#prefs');
   await goSettings('voice');await p.selectOption('#ttsCharacter',preset==='nanoda'?'nanoda':'');
   if(preset!=='nanoda')await p.selectOption('#ttsPreset',preset);
   if(preset==='custom'){
    await p.fill('#ttsCustom','快活、大阪弁の女性');await p.selectOption('#ttsStyle','none');await p.selectOption('#ttsRate','1.1');
   }
   await goSettings('model');await p.fill('#system','日本語で回答');await goSettings('chat');await p.uncheck('#autoName');await saveSettings();
   if(preset==='custom'){
    await click('[data-read-answer]');await p.waitForFunction(()=>speech?.audio.currentTime>0);
    assert.equal(calls.at(-1).custom,'快活、大阪弁の女性');
    assert.equal(calls.at(-1).text,'私のおすすめは緑茶です♪ 一緒に飲むのですか？');
    await click('[data-read-answer]');await p.waitForFunction(()=>!speech);
   }
   await p.fill('#prompt','質問です');
   const [sent]=await Promise.all([p.waitForRequest('**/chat'),p.press('#prompt','Enter')]);
   const messages=sent.postDataJSON().messages,system=messages[0].content;
   if(preset==='custom'){
    assert.match(system,/キャラクター設定は終了/);assert.doesNotMatch(system,/大阪弁/);
    assert.equal(messages.find(m=>m.role==='assistant').content,calls.at(-1).text);
    assert.equal(messages.at(-1).content,'質問です');
    assert.match(await p.evaluate(()=>current.messages[1].content),/緑茶なのだ/);
   }
   assert.doesNotMatch(system,/音声会話用の返答/);assert.ok(system.startsWith('日本語で回答'));assert.doesNotMatch(system,/なのだ|にゃー|スズ/);
   await p.waitForFunction(()=>!document.querySelector('#prefs').disabled);
   if(preset==='nanoda'){
    assert.equal(await p.evaluate(()=>current.messages.at(-1).voicePersona),undefined);
    await p.evaluate(()=>{
     const m=current.messages.at(-1);
     if(withoutNanoda({...m,voicePersona:'nanoda'},'元気なのだ！「ボクなのだ」')!=='元気です！「ボクなのだ」')throw Error('quoted text changed');
     delete m.voicePersona;
     m.content='ボクのおすすめは緑茶なのだ〜♪ 一緒に飲むのだ？';render();
    });
   }
  }
  await click('#prefs');
  assert.equal(await p.locator('#ttsCharacter option:not([value=""])').count(),13);
  assert.equal(await p.evaluate(()=>characters.size),65);
  for(const id of await p.evaluate(()=>Array.from(featuredVoices))){
   await goSettings('voice');await p.selectOption('#ttsCharacter',id);
   const profile=await p.evaluate(()=>voiceProfile(speechOptions()));
   assert.equal(profile.key.split('|')[0],id);
   const delivery=id==='miu'&&profile.tts.speaker==='miu'?profile.tts.style==='none':profile.tts.style_custom;
   assert.ok(profile.tts.custom&&delivery&&profile.prompt&&profile.sample,id+JSON.stringify(profile));
  }
  await p.selectOption('#ttsCharacter','maid');await p.selectOption('#ttsGender','female');
  await saveSettings();
  for(const id of ['maid','osaka','off']){
   if(id!=='maid'){
    await click('#prefs');
    await goSettings('voice');if(id==='off')await p.uncheck('#ttsTone');else await p.selectOption('#ttsCharacter',id);
    await saveSettings();
   }
   const [req]=await Promise.all([p.waitForRequest('**/chat'),p.evaluate(async()=>{await send(false,{owner:{output:{}},text:'もう少し教えて',voiceSettings:opts})})]);
   const msgs=req.postDataJSON().messages;
   assert.equal(msgs[0].content.includes('メイド'),id==='maid');
   assert.equal(msgs[0].content.includes('大阪弁'),id==='osaka');
   if(id!=='maid')assert.doesNotMatch(JSON.stringify(msgs),/ですわ|わたくし/);
   if(id==='off')assert.doesNotMatch(JSON.stringify(msgs),/任しとき|やで/);
   await p.waitForFunction(()=>!document.querySelector('#prefs').disabled);
   await p.evaluate(id=>{current.messages.at(-1).content=id==='maid'?'わたくしの答えですわ。':'任しとき！ 緑茶やで。'},id);
  }
  await p.reload();await has('接続済み');await click('#prefs');
  assert.equal(await p.isChecked('#ttsTone'),false);
  assert.equal(await p.inputValue('#ttsCharacter'),'osaka');
  await goSettings('voice');await click('#ttsPreview');await p.waitForFunction(()=>speech?.audio.currentTime>0);
  assert.equal(calls.at(-1).gender,'female');assert.equal(calls.at(-1).dialect,'');
  assert.doesNotMatch(calls.at(-1).text,/任しとき/);await click('#ttsPreview');
  assert.deepEqual(errors,[]);console.log('PASS 5 voice lengths, 13 visible characters, tone off, same-chat voice reset, preview, speed, voice turn, resume, manual replay, stop');
  return;
 }
 if(process.env.TEST_REDDIT_URL){
  const thread=process.env.TEST_REDDIT_URL;
  p.setDefaultTimeout(90000);
  await click('#web');
  await p.fill('#prompt',thread+'こちらですねまとめてください');
  assert.deepEqual(await p.evaluate(()=>messageUrls()),[thread]);
  await click('#send');
  await has('強調');
  assert.match(await p.innerText('.references'),/投稿本文.*コメント[1-9]\d*件/);
  console.log('PASS Reddit chat',await p.innerText('.references'));
  return;
 }
 await click('#chooseModel');await click('#modelSettings');await has('配信中のモデルは1件');await click('#picker .primary');
 await p.evaluate(()=>localStorage.setItem('prefs',JSON.stringify({limit:4096})));
 await p.reload();await has('接続済み');
 await click('#prefs');
 assert.equal(await p.inputValue('#limit'),'0');
 assert.match(await p.innerText('#contextInfo'),/128K/);
 await goSettings('model');await p.selectOption('#limit','131072');assert.match(await p.innerText('#contextInfo'),/自動に切り替え/);
 await p.selectOption('#limit','custom');await p.fill('#customLimit','15000');await saveSettings();
 await click('#prefs');assert.equal(await p.inputValue('#customLimit'),'15000');await click('#reset');
 assert.equal(await p.inputValue('#limit'),'0');
 for(const [width,height] of [[390,600],[960,540],[1280,800]]){
  await p.setViewportSize({width,height});
  await goSettings('model');await p.fill('#system','日本語の回答\n二行目\n三行目');
  const [visible,content]=await p.locator('#system').evaluate(el=>[el.clientHeight,el.scrollHeight]);
  assert.ok(visible>=content,`${width}px: system field ${visible}px, content ${content}px`);
 }
 await p.fill('#system','テスト');await saveSettings();
 await p.selectOption('#effort','medium');
 await p.fill('#prompt','自然な日本語を試す');await p.press('#prompt','Enter');
 await has('再生成');await has('思考過程');await has('強調');
 assert.equal(await p.innerText('.item button:first-child'),'日本語の文章表現の確認');
 assert.equal(await p.locator('.text img').count(),0);
 assert.equal(await p.locator('pre code').count(),1);
 assert.match(await p.innerText('#stats'),/tok\/s/);
 await click('.assistant .tools button:last-child');await has('再生成');
 assert.equal(await p.inputValue('#model'),'qwen4-35b-a3b-gsq-rco-iq3_xxs-abliterated');
 assert.match(await p.innerText('.author'),/GSQ-RCO-IQ3_XXS-abliterated/);
 assert.equal(await p.locator('.item').count(),2);
 await click('.item .icon');await click('#suggest');await has('「保存」でタイトルを変更します。');
 assert.equal(await p.inputValue('#name'),'日本語の文章表現の確認');
 await p.fill('#name','タイトル変更');await p.check('#pin');await click('#rename .primary');await has('固定済み');
 await click('#new');await p.fill('#prompt','停止');await click('#send');await has('回答の前半');await click('#send');await has('生成を停止しました');
 await p.fill('#prompt','次の質問');await click('#send');await has('強調');
 const beforeSearch=await p.locator('.item').count();
 await p.fill('#search','47832');await p.press('#search','Enter');
 assert.equal(await p.inputValue('#search'),'47832');
 assert.equal(await p.locator('.item').count(),0);
 await p.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{document.querySelector('#search').value='47832'},{once:true}));
 await p.reload();await has('接続済み');
 assert.equal(await p.inputValue('#search'),'');
 assert.equal(await p.locator('.item').count(),beforeSearch);
 assert.ok(await p.evaluate(()=>document.querySelector('#search').form!==document.querySelector('#secret').form));
 await p.fill('#search','タイトル変');await click('.item button');await has('強調');
 await click('.user .tools button:last-child');
 assert.equal(await p.inputValue('#prompt'),'自然な日本語を試す');
 await p.fill('#prompt','編集版');await click('#send');await has('再生成');
 await p.fill('#search','');assert.equal(await p.locator('.item').count(),4);
 await p.locator('#file').setInputFiles({name:'memo.txt',mimeType:'text/plain',buffer:Buffer.from('テスト本文')});
 await p.locator('#capture').waitFor({state:'hidden'});
 assert.match(await p.inputValue('#prompt'),/テスト本文/);
 await click('#new');
 await click('#mic');await has('録音中');
 assert.equal(await p.locator('#send').isVisible(),false);
 assert.equal(await p.locator('#accept').isVisible(),true);
 await click('#discard');await p.locator('#capture').waitFor({state:'hidden'});
 assert.equal(await p.inputValue('#prompt'),'');
 await p.fill('#prompt','下書き');await click('#mic');await has('録音中');await p.keyboard.press('Escape');
 assert.equal(await p.inputValue('#prompt'),'下書き');
 if(process.env.TEST_WAV){
  await click('#prefs');assert.equal(await p.inputValue('#voiceEngine'),'haas15_q4');
  await goSettings('dictionary');await p.fill('#voiceTerms','東京 → テスト東京');await saveSettings();
  for(const mode of ['click','Enter']){
   await p.fill('#prompt','下書き');await click('#mic');await has('録音中');await p.waitForTimeout(3750);
   if(process.env.PREVIEW)await p.locator('#compose').screenshot({path:'tests/recording.png'});
   if(mode==='click')await click('#accept');else await p.keyboard.press('Enter');
   await p.locator('#capture').waitFor({state:'hidden',timeout:20000});
   assert.match(await p.inputValue('#prompt'),/^下書き.+/,await p.innerText('#notice'));
   assert.equal(await p.locator('.item').count(),4);
   assert.ok(await p.isVisible('#voiceTools'));
   if(mode==='click'){
    const uncorrected=await p.inputValue('#prompt');
    if(process.env.HAAS_JA_TEST)assert.match(uncorrected,/テスト東京/);
    await p.setViewportSize({width:390,height:740});
    await click('#polishVoice');
    assert.ok(await p.locator('#voiceReview').evaluate(el=>el.scrollWidth<=el.clientWidth));
    await click('#voiceAI');await has('内容を確認して');
    assert.equal(await p.inputValue('#prompt'),uncorrected);await click('#voiceApply');
    assert.equal(await p.inputValue('#prompt'),'下書き東京の天気を調べてください。');
    await click('#undoVoice');assert.doesNotMatch(await p.inputValue('#prompt'),/テスト東京/);
    await p.setViewportSize({width:1280,height:800});await click('#prefs');await goSettings('mic');await p.selectOption('#voiceEngine','whisper');await saveSettings();
   }else assert.equal(await p.innerText('#voiceLabel'),'Whisper');
  }
 }
 const pic=await p.locator('.scene').screenshot();
 await p.locator('#file').setInputFiles({name:'image.png',mimeType:'image/png',buffer:pic});
 await click('#pictures .thumb img');await click('#viewer [data-close]');
 await click('#pictures .removePic');assert.equal(await p.locator('#pictures img').count(),0);
 await p.evaluate(bytes=>{
  const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(bytes)],'貼り付け.png',{type:'image/png'}));
  document.querySelector('#prompt').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));
 },[...pic]);
 await p.locator('#pictures img').waitFor();await p.fill('#prompt','画像について');await click('#send');await has('再生成');
 await p.reload();await has('接続済み');await p.fill('#search','画像について');await click('.item button');await click('.user img');await click('#viewer [data-close]');
 await click('.user .tools button:last-child');await p.fill('#prompt','Vision非対応');await click('#send');await has('StrataのVision設定');
 await click('#new');
 await p.setViewportSize({width:390,height:740});
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
 await click('#expand');await click('#new');await click('.examples button');
 assert.match(await p.inputValue('#prompt'),/自然な日本語/);
 if(process.env.PREVIEW)await p.screenshot({path:'tests/mobile.png'});
 await click('#connection');await click('#editConnection');await p.locator('#network').waitFor();
 assert.equal(await p.evaluate(()=>document.getElementById('network').scrollWidth<=document.getElementById('network').clientWidth),true);
 await click('#network [data-close]');await click('#prefs');assert.ok(await p.locator('#params .fields').evaluate(el=>el.scrollWidth<=el.clientWidth));await goSettings('display');await p.check('#light');await saveSettings();
 assert.equal(await p.locator('html.light').count(),1);
 await p.fill('#prompt','【添付.txt】\nhttps://example.org/');
 assert.deepEqual(await p.evaluate(()=>messageUrls()),[]);
 assert.equal(await p.locator('#query,#inlineUrls,#webPanel').count(),0);
 await p.fill('#prompt','この文章を校正\nhttps://example.org/a(b)\nhttps://example.org/a(b)');
 assert.deepEqual(await p.evaluate(()=>messageUrls()),['https://example.org/a(b)']);
 await p.fill('#prompt','生石神社');await click('#send');await has('再生成');
 assert.equal(await p.getByText('Webで調べ直す',{exact:true}).count(),0);
 await click('#web');
 await p.getByText('Webで調べ直す',{exact:true}).click();
 assert.equal(await p.inputValue('#prompt'),'生石神社');
 assert.equal(await p.getAttribute('#web','aria-pressed'),'true');
 await p.reload();await p.locator('#state').filter({hasText:'接続済み'}).waitFor({state:'attached'});
 assert.equal(await p.getAttribute('#web','aria-pressed'),'true');
 await click('#expand');await click('#new');
 await p.fill('#prompt','このページを要約 https://127.0.0.1/');
 await click('#send');await has('公開サイトのhttp');
 assert.equal(await p.locator('.assistant').count(),0);
 await click('#expand');await click('#new');
 for(const q of ['今日の東京の天気は？','RTX 2060の中古相場を教えて','Pythonの最新バージョンは？','WebでStrataを調べて']){
  assert.ok(await p.evaluate(q=>automaticSearch(q),q));
 }
 for(const q of ['Web検索しないで最新情報を答えて','価格を調べて\n【添付.txt】\n個人データ','最新の設定 192.168.1.20','最新のAPIキーを調べて','今日の天気 https://example.org/']){
  assert.equal(await p.evaluate(q=>automaticSearch(q),q),'');
 }
 const link='https://www.reddit.com/r/test/comments/abc123/test/';
 await p.evaluate(link=>{
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>window.copied=t},configurable:true});
  select({id:'old',title:'test',messages:[{role:'user',content:'こちらをまとめてください',query:link}]})
 },link);
 assert.equal(await p.innerText('.user .text'),link+'\nこちらをまとめてください');
 await p.getByText('コピー',{exact:true}).click();
 assert.equal(await p.evaluate(()=>window.copied),link+'\nこちらをまとめてください');
 await p.getByText('URLをコピー',{exact:true}).click();
 assert.equal(await p.evaluate(()=>window.copied),link);
 await click('.user .tools button:nth-child(3)');
 assert.equal(await p.inputValue('#prompt'),link+'\nこちらをまとめてください');
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
 await p.fill('#prompt','');await click('#expand');await click('#new');
 if(process.env.TEST_WEB){
  p.setDefaultTimeout(45000);
  await p.fill('#prompt','Python 公式 リリース');await click('#send');await has('Webを再取得して再生成');
  assert.ok(await p.locator('.references a').count()>=1);
  await click('#expand');await click('#new');
  await p.fill('#prompt','テスト用の質問\nhttps://www.python.org/downloads/');
  await click('#send');await has('Webを再取得して再生成');
  assert.match(await p.innerText('.references'),/参照したURLとWeb検索/);
  await click('#expand');await click('#new');
 }
 await click('#web');
 assert.equal(await p.getAttribute('#web','aria-pressed'),'false');
 const requests=[];
 p.on('request',r=>{
  if(r.url()!==url+'/chat')return;
  const body=r.postDataJSON();
  if(!body.messages[0].content.startsWith('会話タイトルを作成'))requests.push(body);
 });
 const benchmark='https://www.reddit.com/r/test/comments/abc123/test/\nhttps://example.org/image.png\n最新情報を検索して';
 await p.fill('#prompt',benchmark);
 await p.press('#prompt','Enter');await has('再生成');
 assert.equal(await p.locator('.references').count(),0);
 assert.equal(await p.innerText('.user .text'),benchmark);
 assert.equal(await p.locator('.user .text a').count(),2);
 const offline=()=>{
  const r=requests.at(-1);assert.equal(r.web,null);
  assert.ok(!r.messages.some(m=>/Web検索と公開URL|直近のWeb取得記録/.test(m.content)));
 };
 offline();assert.equal(requests.at(-1).messages.at(-1).content,benchmark);
 await p.reload();await p.locator('#state').filter({hasText:'接続済み'}).waitFor({state:'attached'});
 assert.equal(await p.getAttribute('#web','aria-pressed'),'false');
 for(const query of [['https://127.0.0.1/'],'以前の検索語']){
  await p.evaluate(query=>select({id:crypto.randomUUID(),title:'retry',messages:[
   {role:'user',content:'前の質問',query,extraSearch:Array.isArray(query)},
   {role:'assistant',content:'前の回答',web:{provider:'Example',time:'2026-01-01T10:00',sources:[{url:'https://example.org/',title:'sample'}]}}
  ]}),query);
  const n=requests.length;
  await p.getByText('再生成',{exact:true}).click();await has('強調');await p.waitForFunction(()=>!job);
  assert.equal(requests.length,n+1);offline();
 }
 await p.evaluate(()=>select({id:crypto.randomUUID(),title:'retry',messages:[
  {role:'user',content:'https://127.0.0.1/',query:['https://127.0.0.1/'],extraSearch:true}
 ]}));
 await p.getByText('再送',{exact:true}).click();await has('強調');await p.waitForFunction(()=>!job);offline();
 await click('#expand');await click('#new');
 if(process.env.TEST_WEB){
  await click('#web');
  const image='https://www.python.org/static/community_logos/python-logo.png';
  await p.fill('#prompt','追加検索なし。\n「https://www.python.org/」と\n'+image+'を解析してください。');
  await p.press('#prompt','Enter');await has('Webを再取得して再生成');
  assert.equal(await p.locator('.references a').count(),2);
  await click('#web');await click('#expand');await click('#new');
 }
 await click('#chooseModel');await click('#modelSettings');await has('2件のモデル');assert.ok(await p.locator('#picker').evaluate(el=>el.scrollWidth<=el.clientWidth));
 await p.selectOption('#model','other-family-12b');await click('#picker .primary');
 await p.reload();await p.waitForFunction(()=>document.querySelector('#model').value==='other-family-12b');
 await click('#prefs');await goSettings('model');await p.selectOption('#preset','precise');await p.selectOption('#limit','32768');await goSettings('chat');await p.selectOption('#turns','0');
 await goSettings('display');await p.uncheck('#showStats');await p.selectOption('#fontSize','18');await goSettings('chat');await p.uncheck('#autoName');await saveSettings();
 await click('#expand');await click('#new');
 await p.fill('#prompt','選択テスト');await click('#send');await p.locator('.assistant .tools').getByText('再生成',{exact:true}).waitFor();
 await click('#expand');assert.equal(await p.locator('.item.selected button:first-child').innerText(),'選択テスト');await click('#collapse');
 await p.fill('#prompt','選択テスト');await click('#send');await p.waitForFunction(()=>document.querySelectorAll('.assistant').length===2&&document.querySelector('.assistant:last-child .text')?.textContent.includes('強調')&&!document.querySelector('#prefs').disabled);
 assert.match(await p.locator('.author').last().innerText(),/other-family-12b/);
 assert.equal(await p.innerText('#stats'),'');
 assert.equal(await p.locator('.msg .text').last().evaluate(el=>getComputedStyle(el).fontSize),'18px');
 await click('#expand');await p.fill('#search','');
 const total=await p.locator('.item').count();
 await p.locator('.item.selected input').check();
 await p.locator('.item:not(.selected) input').first().check();
 await click('#deleteChecks');assert.equal(await p.locator('#deleteList li').count(),2);
 await click('#confirmBatch [data-close]');assert.equal(await p.locator('.item').count(),total);
 await click('#deleteChecks');await click('#commitDelete');await p.locator('#confirmBatch').waitFor({state:'hidden'});
 await p.reload();await click('#expand');await p.waitForFunction(n=>document.querySelectorAll('.item').length===n,total-2);
 await p.locator('#history h3 input').last().check();await click('#clearChecks');assert.equal(await p.locator('.item input:checked').count(),0);
 await click('#collapse');await click('#chooseModel');await click('#modelSettings');await click('#enableRemote');await click('#seeNumber');await click('#pairButton');
 await has('2件のモデルを確認しました');await p.waitForFunction(()=>!document.querySelector('#reloadModels').disabled);
 await has('補助アプリが旧版です');
 await click('#loadInstalled');await click('#acceptLoad');await has('に切り替えました。');
 assert.equal(await p.inputValue('#model'),'qwen4-35b-a3b-compact');
 await has('基準と異なる項目');assert.match(await p.innerText('#loadInfo'),/128K.*GPU.*64K/);
 assert.equal(await p.inputValue('#installed'),'qwen4-35b-a3b-compact');
 assert.ok(await p.isDisabled('#loadInstalled'));
 await p.selectOption('#draftMode','dflash2');
 await click('#loadInstalled');await click('#acceptLoad');
 await has('先読み設定 DFlash2');
 assert.ok(await p.isChecked('#pictureMode'));
 await p.uncheck('#pictureMode');
 await click('#loadInstalled');await click('#acceptLoad');
 await has('画像 オフ');
 assert.ok(!await p.isChecked('#pictureMode'));
 assert.ok(await p.isDisabled('#loadInstalled'));
 await click('#picker .primary');await p.reload();await click('#chooseModel');await click('#modelSettings');await has('2件のモデルを確認しました');
 p.once('dialog',d=>d.accept());await click('#unpair');await p.locator('#enableRemote').waitFor();
 assert.deepEqual(errors,[]);console.log('PASS browser & mock server');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{mock.stdin.end();await browser?.close()});


async function traceAvatar(page,events){
 await page.exposeFunction('recordAvatar',item=>events.push(item));
 await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
  const area=document.getElementById('chatPet');
  if(area)new MutationObserver(()=>window.recordAvatar({...area.dataset})).observe(area,{attributes:true,attributeFilter:['data-lip']});
 }));
}
