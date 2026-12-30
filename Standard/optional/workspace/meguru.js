// CPU-only social turns. Never route questions, images, tool calls or model status here.
window.meguruUI=(()=>{
 const label='Meguru · 短い会話';
 const seeds={win:'大会で優勝したよ！',happy:'無事に仕事が終わったよ。',cold:'今日はすごく寒いね。'};
 const social=window.StrataSocial;
 const bank=new Map(),recent=[];
 let pending=0;
 let owner='',ready=null,background=null,available=false;
 const state=text=>{$('meguruState').textContent=text};
 // Compare what people hear, including kana/kanji variants. Keep the
 // spoken line intact and only match the leading, complete sentence.
 const key=s=>s.trim().split(/[。！!]/,1)[0].slice(0,64).normalize('NFKC')
  .replace(/[\s、…]/gu,'').replace(/^(?:はい|お[ーお]|あら)?(?:それは)?/,'')
  .replace(/^おつかれ/,'お疲れ').replace(/^お疲れ様/,'お疲れさま')
  .replace(/^良かった/,'よかった').replace(/^凄い/,'すごい').replace(/^またあした/,'また明日')
  .replace(/^(?:ねこ|ネコ)/,'猫').replace(/可愛い/g,'かわいい')
  .replace(/(?:です)?(?:よ)?ね$|です$|でした$|ございます$|ー$/,'');
 const kind=raw=>social?.kind(raw)||'';
 const matches={
  talk:/^(?:話しましょう|話して(?:も)?いいですよ|ぜひ)$/,thanks:/^お(?:疲|つか)れ(?:さま|様)(?:です|でした)?$/,
  hot:/^(?:そう|暑い)ですね$/,cold:/^(?:そう|寒い)ですね$/,trip:/^旅行ですか、いいですね$/,
  am:/^おはよう(?:ございます)?$/,day:/^こんにちはー?$/,pm:/^こんばんはー?$/,night:/^おやすみ(?:なさい)?$/,
  bye:/^また(?:(?:明日|あした)(?:ですね)?|ね)$/,win:/^(?:すごい|凄い|おめでとう(?:ございます)?|よかった)(?:です)?(?:ね)?$/,
  happy:/^(?:よかった|良かった|いい|素敵)(?:です)?ね?$/,
  tired:/^(?:大変ですね|疲れちゃいますよね|お疲れさまです|お疲れ様です|疲れましたね)$/,
  cat:/^(?:猫|ねこ|ネコ)(?:って|は|が)(?:可愛い|かわいい)(?:です)?(?:よ)?ね?$/
 };
 function clean(type,line){
  if(!line||line.length>30||!/^[ぁ-んァ-ヶ一-龥ー、。！!]+$/.test(line))return '';
  if(social?.lines(type).includes(line))return line;
  const body=line.replace(/[。！!]$/,'').replace(/^(?:お[ーお]?|はい|あら)[、！!]/,'').replace(/^それは、?/,'');
  if(!matches[type]?.test(body))return '';
  if(type==='bye')return body.replace(/ですね$/,'')+'！';
  return body+(['tired','cold','hot','cat'].includes(type)?'。':'！');
 }
 function style(line,o){
  if(!line)return '';
  const v=voiceProfile(o);
  if(v.readEnding&&endings[v.readEnding]){
   const adjective=line.match(/^(すごい|凄い|よかった|良かった|いい)(?:です)?ね?！$/);
   if(adjective){
    const end=v.readEnding;
    const suffix={nanoda:'のだ',noja:'のじゃ',dearu:'のであるか',ne:'ですネ',yo:'ですヨ'}[end]||endings[end][0];
    return adjective[1]+suffix+'！';
   }
   if(v.readEnding==='nanoda'){
    if(/(?:よかった|良かった)(?:です)?ね?[。！]$/.test(line))return line.replace(/(?:です)?ね?([。！])$/,'のだ$1');
    if(line==='ひと息つきましょうか。')return 'ひと息つくのだ。';
    if(line==='やりましたね！')return 'やったのだ！';
   }
   if(line==='そうですね。')return ({noja:'そうなのじゃ。',dearu:'そうであるか。',nya:'そうにゃ。'})[v.readEnding]||readingText(line,v);
   if(v.readEnding==='dearu')return line;
   if(v.readEnding==='nya'&&/^(?:おはよう|こんにちは|こんばんは|おやすみ|また明日)/.test(line))return line.replace(/(?:ございます)?！$/,'にゃー！');
   return readingText(line,v);
  }
  if(o.ttsTone&&o.ttsCharacter==='nobunaga')return line.replace(/すごい(ですね|です)?！/,'見事じゃ！').replace('ございます','');
  if(v.tts.dialect==='大阪弁'||v.tts.dialect==='博多弁'){
   const end=v.tts.dialect==='大阪弁'?'なあ！':'ね！';
   return line.replace(/^(すごい|よかった)(?:です)?ね?！$/,'$1'+end).replace(/^そうですね。$/,'そうやね。');
  }
  if(o.ttsTone&&['butler','gent','kei'].includes(o.ttsCharacter))return line.replace(/^(すごい|よかった)！$/,'$1ですね！');
  return line;
 }
 function remember(line){
  recent.unshift(key(line));recent.length=Math.min(4,recent.length);
 }
 function fresh(line){
  return line&&!recent.includes(key(line))&&!current?.messages.slice(-6).some(m=>m.role==='assistant'&&key(m.content||'')===key(line));
 }
 async function predict(id,text,signal,seed=null){
  const job=crypto.randomUUID(),cancel=()=>void api('meguru',{owner:id,op:'stop',job}).catch(()=>{});
  if(signal.aborted||owner!==id)return '';
  signal.addEventListener('abort',cancel,{once:true});
  try{
   let result=await api('meguru',{owner:id,op:'reply',job,text,seed});
   if(result.busy&&pending){
    await new Promise(r=>setTimeout(r,25));
    if(signal.aborted||owner!==id)return '';
    result=await api('meguru',{owner:id,op:'reply',job,text,seed});
   }
   return !signal.aborted&&id===owner?result.text||'':'';
  }catch{return ''}
  finally{signal.removeEventListener('abort',cancel)}
 }
 function sync(){
  if(!!owner===(opts.meguru===true))return;
  bank.clear();recent.length=0;available=false;background?.abort();
  if(owner){
   const old=owner;owner='';ready=null;state('');
   void api('meguru',{owner:old,op:'close'}).catch(()=>{});
   return;
  }
  const id=owner=crypto.randomUUID();
  state('CPUで準備中…');
  ready=api('meguru',{op:'open',owner:id}).then(result=>{
   if(owner!==id)return false;
   if(!result.ready)throw Error();
   available=true;state('CPUで準備済み');
   return true;
  }).catch(()=>{
   if(owner===id)state('利用できません。モデルと実行環境を確認してください');
   return false;
  });
  ready.then(ok=>{if(ok)void warm(id)});
 }
 async function warm(id){
   if(id!==owner||pending||bank.size===Object.keys(seeds).length)return;
   // Prepare social cues off the critical path. No user audio or history.
   const bg=background=new AbortController();
   for(const [type,text] of Object.entries(seeds)){
    if(bank.has(type))continue;
    const raw=await predict(id,text,bg.signal,0);
    if(id!==owner||bg.signal.aborted)return;
    // A rejected deterministic seed would give the same line on every turn.
    // Keep empty transport responses retryable and clear decisions on close.
    if(raw){
     const vetted=clean(type,raw);
     // A seed may be rejected, or two intents may get the same line.
     // Only substitute a reviewed phrase for that exact intent.
     const used=[...bank.values()].map(key);
     bank.set(type,[vetted,...social.lines(type)].find(x=>x&&!used.includes(key(x)))||'');
    }
   }
   window.voiceTalk?.prepare?.();
 }
 function waitReady(signal){
  if(signal.aborted)return false;
  return new Promise(resolve=>{
   const cancel=()=>resolve(false);
   signal.addEventListener('abort',cancel,{once:true});
   ready.then(ok=>{signal.removeEventListener('abort',cancel);resolve(ok)});
  });
 }
 async function fallback(text,o,signal){
  const type=kind(text),id=owner;
  if(!type||!id)return '';
  pending++;
  let line;
  try{
   background?.abort();
   if(!await waitReady(signal)||signal.aborted||id!==owner)return '';
   // The original reply filters still vet free text. For the additional
   // exchanges only pre-approved phrases are eligible. No second decode.
   if(Object.hasOwn(matches,type))line=clean(type,await predict(id,text.trim(),signal));
   if(type==='bye'&&/(?:明日|あした)/.test(line)&&!/(?:明日|あした)/.test(text))line='';
  }finally{pending--;if(!pending&&id===owner)ready.then(ok=>{if(ok)void warm(id)})}
  if(signal.aborted||owner!==id)return '';
  for(const item of [line,bank.get(type),...social.lines(type)]){
   const spoken=style(item,o);
   if(fresh(spoken))return spoken;
  }
  return '';
 }
 function dropEcho(text,cue){
  const first=text.match(/^([^。！？!、]{1,24})[。！？!、\s]+(?=\S)/u);
  return first&&key(first[1])===key(cue)?text.slice(first[0].length):text;
 }
 const cue=(type,line,o)=>({type,line:style(line,o).replace(/にゃー！$/,'にゃ！')});
 const cues=o=>Array.from(bank,([type,line])=>cue(type,line,o)).filter(x=>x.line);
 // Share an identical acknowledgement across compatible events. These are
 // the only phrases requested in the background, in addition to the neutral
 // recording and three deterministic seeds. The final slot follows usage.
 const family=type=>['finish','exercise','effort'].includes(type)?'tired':type;
 const short=new Set(['home','gratitude','nice','leave','dog','cat','tired','stars','flowers','fun','relax','yum','excited','hobby','trip','hot','rain','sun']);
 function voiceType(type){
  const key=family(type);
  return short.has(key)?key:'';
 }
 function voiceCues(o,preferred){
  if(!available)return [];
  const list=cues(o);
  const choice=voiceType(preferred);
  for(const type of ['tired',choice&&choice!=='tired'?choice:'home']){
   const line=social.lines(type)[0];
   if(line)list.push(cue(type,line,o));
  }
  return list;
 }
 function voiceCue(o,type){
  if(!available||!type)return;
  const group=family(type);
  const line=bank.get(group)||(short.has(group)&&social.lines(group)[0]);
  if(!line)return;
  const item=cue(group,line,o);
  return fresh(item.line)?item:undefined;
 }
 return {sync,kind,fallback,remember,fresh,label,dropEcho,cues,voiceCue,voiceCues,voiceType};
})();
