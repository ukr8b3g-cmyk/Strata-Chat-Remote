// CPU-only social turns. Never route questions, images, tool calls or model status here.
window.meguruUI=(()=>{
 const label='Meguru · 短い会話';
 const seeds={win:'大会で優勝したよ！',happy:'無事に仕事が終わったよ。',cold:'今日はすごく寒いね。'};
 // A failed short response gets one simpler rephrasing of the same intent.
 const alternate={am:'おはよう！',day:'こんにちは。',pm:'こんばんは。',thanks:'おつかれさま！',night:'おやすみなさい。',bye:'じゃあ、また明日ね。',tired:'今日はなんだか疲れちゃった。',cat:'猫ってかわいいよね。',talk:'話してもいいですか？',hot:'今日はすごく暑いね。',trip:'今度、旅行に行くんだ。'};
 const bank=new Map(),recent=[];
 let pending=0;
 let owner='',ready=null,background=null;
 const state=text=>{$('meguruState').textContent=text};
 const key=s=>s.normalize('NFKC').replace(/[\s、。!！…]/gu,'').replace(/^(?:はい|お[ーお]|あら)?(?:それは)?/,'').replace(/(?:です)?(?:よ)?ね$|です$|ございます$|ー$/,'');
 function kind(raw){
  const s=(raw||'').trim().replace(/[。！!〜~…]+$/u,'');
  if(/^(?:ちょっと)?(?:話してもいいですか|お話ししてもいいですか|話してもいい|お話していい)[?？]?$/.test(s))return 'talk';
  if(!s||s.length>48||/[？?。\n！!]|ない|ダメ|駄目|失敗|残念|けど|のに|でも|やめ|死|事故|病気|苦し|無理|つら|辛い|悲し|痛い|教えて|検索|描いて|お願い|ください|モデル|接続|設定|準備|読み込|生成|送信|保存|予約|調べ|実行|ストップ/.test(s))return '';
  if(/^お(?:疲|つか)れ(?:さま|様)(?:です|でした)?$/.test(s))return 'thanks';
  if(/^(?:今日[はも]?)?(?:すごく|とても)?暑いね$/.test(s))return 'hot';
  if(/^(?:今日[はも]?)?(?:すごく|とても)?寒いね$/.test(s))return 'cold';
  if(/^(?:今度|明日|来週)(?:、)?旅行に行く(?:よ|んだ)$/.test(s))return 'trip';
  if(/^おはよう(?:ございます|さん)?$/.test(s))return 'am';
  if(/^こんにちは$/.test(s))return 'day';
  if(/^こんばんは$/.test(s))return 'pm';
  if(/^(?:もう寝るね、)?おやすみ(?:なさい)?$/.test(s))return 'night';
  if(/^(?:じゃあ?、?)?また(?:明日|あした)ね?$/.test(s))return 'bye';
  if(/(?:合格した|優勝した|初めてできた|成功した|自己ベストを更新した|やっと.{0,10}できた)(?:んだ|よ|ぞ|んだよ)?$/.test(s))return 'win';
  if(/(?:楽しかった|嬉しかった|うれしかった|無事に.{0,8}終わった)(?:よ|ね|んだ)?$/.test(s))return 'happy';
  if(/^(?:今日[はも]?)?(?:なんだか|少し|ちょっと|すごく)?疲れ(?:た|ちゃった|ました)(?:なあ?|よ)?$/.test(s))return 'tired';
  if(/^(?:うちの)?(?:猫|ねこ|ネコ)(?:が|って|は)(?:かわいい|可愛い)(?:よね|ね|んだ)?$/.test(s))return 'cat';
  return '';
 }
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
  bank.clear();recent.length=0;background?.abort();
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
   state('CPUで準備済み');
   return true;
  }).catch(()=>{
   if(owner===id)state('「接続設定 → 音声機能と診断」で Meguru を追加・修復してください');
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
    if(raw)bank.set(type,clean(type,raw));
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
   line=clean(type,await predict(id,text.trim(),signal));
   if(!line&&alternate[type]&&!signal.aborted&&id===owner){
    // Keep the second attempt reproducible. Never use an unchecked reply.
    line=clean(type,await predict(id,alternate[type],signal,type==='bye'?1:0));
   }
  }finally{pending--;if(!pending&&id===owner)ready.then(ok=>{if(ok)void warm(id)})}
  if(signal.aborted||owner!==id)return '';
  for(const item of [line,bank.get(type)]){
   const spoken=style(item,o);
   if(fresh(spoken))return spoken;
  }
  return '';
 }
 function dropEcho(text,cue){
  const first=text.match(/^([^。！？!、]{1,24})[。！？!、\s]+(?=\S)/u);
  return first&&key(first[1])===key(cue)?text.slice(first[0].length):text;
 }
 return {sync,kind,fallback,remember,fresh,label,dropEcho,
  cues:o=>Array.from(bank,([type,line])=>({type,line:style(line,o).replace(/にゃー！$/,'にゃ！')})).filter(x=>x.line)};
})();
