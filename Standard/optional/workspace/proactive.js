// Background remarks never enter the transcript, memory extraction or tool routing.
window.proactive=(()=>{
 const defaults={On:false,Chat:false,Pace:'normal',Done:true,Gpu:false,Alarm:true,Mode:'both',Tone:true,Quiet:false,Start:'22:00',End:'07:00'};
 const delays=ecoRules.delays;
 const key='eco.proactive.v1',cfg={...defaults};
 const el=k=>$('pro'+k);
 const active=()=>opts.eco&&cfg.On;
 try{
  const saved=JSON.parse(localStorage.getItem(key)||'{}');
  for(const k of Object.keys(cfg)){
   const x=saved[k];
   if(typeof x==='boolean'&&typeof cfg[k]==='boolean')cfg[k]=x;
   else if(typeof x==='string'&&[...el(k).options||[]].some(o=>o.value===x))cfg[k]=x;
   else if(['Start','End'].includes(k)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(x))cfg[k]=x;
  }
 }catch{}
 function quiet(d){return ecoRules.quiet(cfg,d)}
 function snapshot(){return {...cfg}}
 function restore(values){
  if(!values)return;
  for(const k of fields){
    const v=values[k];
    if(typeof cfg[k]==='boolean'&&typeof v==='boolean'||
      typeof v==='string'&&([...el(k).options||[]].some(o=>o.value===v)||
      ['Start','End'].includes(k)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v)))cfg[k]=v;
  }
  sync();render()
 }
 const fields=Object.keys(cfg);
 function render(){
  for(const k of fields)el(k)[typeof cfg[k]==='boolean'?'checked':'value']=cfg[k];
  el('Options').disabled=!cfg.On;
  el('ChatOptions').hidden=!cfg.Chat;el('GpuOptions').hidden=!cfg.Gpu;el('Hours').hidden=!cfg.Quiet;
  const [delay,gap]=delays[cfg.Pace];
  el('Delay').textContent='会話から約'+delay+'分後に一度。前の独り言から最低'+gap+'分空けます。';
  el('Alarm').disabled=cfg.Mode==='text';
  el('State').textContent=!active()?'自発行動はオフです。':quiet()?'静かな時間です。予定は文字でお知らせします。':'入力中・会話中は待ち、独り言は同じやり取りに一度だけです。';
 }
 for(const k of fields)el(k).onchange=()=>{
  const input=el(k);
  if(!input.checkValidity()){render();return}
  cfg[k]=typeof cfg[k]==='boolean'?input.checked:input.value;
  localStorage.setItem(key,JSON.stringify(cfg));sync();render();
 };
 let queue=[],timer,hideTimer,monitor,idea,ticket,version=0,lastAside=0,blockedUntil=0,playing=null;
 let gpu={},recent=[];
 const settings=()=>({...opts,ttsTone:cfg.Tone&&opts.ttsTone});
 function canSpeak(){
  return !job&&!mediaBusy&&!switching&&!changingServer&&!remotePending&&!speech&&!desk.hasQueue()&&
   !songUI.busy()&&voiceTalk.available()&&!document.querySelector('dialog[open]')&&
   !$('talkText').value.trim()&&!$('prompt').value.trim()&&$('capture').hidden&&
   (!document.hidden||opts.backgroundTalk&&voiceTalk.active());
 }
 function hide(){clearTimeout(hideTimer);el('Toast').hidden=true;el('Toast').firstElementChild.textContent=''}
 function stop(){
  if(speech?.index===-4)endSpeech();
  hide();
 }
 function cancelIdea(){
  idea=null;
  if(ticket){const id=ticket;ticket=null;void api('eco-aside-stop',{ticket:id}).catch(()=>{})}
 }
 function user(){
  if(!active())return;
  cancelIdea();stop();blockedUntil=Date.now()+2500;
  arm();
 }
 function sync(){
  ++version;cancelIdea();queue=[];stop();clearTimeout(timer);clearInterval(monitor);gpu={};
  el('Usage').textContent='';
  if(active()&&cfg.Gpu){
   el('Usage').textContent='このPCのGPUを確認中…';
   const read=()=>{if(!document.hidden&&!opts.monitor)void desk.measure()};
   read();monitor=setInterval(read,15000);
  }
  arm();
 }
 function arm(){
  clearTimeout(timer);
  if(!active()||!queue.length&&!idea)return;
  const now=Date.now(),next=queue.length?queue[0].due:idea.due;
  timer=setTimeout(tick,Math.max(30,next-now,blockedUntil-now));
 }
 // A failed switch leaves the old model selected. Its queued success is still obsolete.
 function cancelModel(){
  if(queue.some(item=>item.kind==='model')){
   queue=queue.filter(item=>item.kind!=='model');
   arm();
  }
  if(playing?.kind==='model')stop();
 }
 function enqueue(kind,text,ids){
  const now=Date.now();
  if(kind!=='alarm')queue=queue.filter(x=>x.kind!==kind);
  const item={kind,text,ids,due:now+(ids?0:700),expires:now+(ids?120000:45000)};
  if(kind==='model'){
   item.server=modelKey();
   item.model=$('model').value;
  }
  if(ids)queue.unshift(item);else queue.push(item);
  arm();
 }
 function alarm(summary,ids){
  if(!active()||!cfg.Alarm||quiet()||cfg.Mode==='text')return false;
  cancelIdea();enqueue('alarm','お知らせです。'+summary,ids);
  return cfg.Mode==='voice'&&config?.tts&&canSpeak();
 }
 function retainAlarms(ids){
  if(!queue.length)return;
  queue=queue.filter(x=>!x.ids||x.ids.every(id=>ids.includes(id)));arm();
 }
 function finished(kind){
  if(!active()||!cfg.Done||quiet())return;
  enqueue(kind,{image:'画像ができました。',search:'調べ終わりました。出典も確認できます。',model:'モデルの準備ができました。'}[kind]);
 }
 function sample(r){
  if(!active()||!cfg.Gpu)return;
  const free=r.free/1024,usage=r.gpuUsage;
  el('Usage').textContent=Number.isFinite(free)?'空き '+free.toFixed(1)+' GiB'+(Number.isFinite(usage)?'　GPU使用率 '+usage+'%':''):'GPUの状態を取得できません。';
  if(!Number.isFinite(free)){gpu={};return}
  const now=Date.now();
  if(gpu.at&&now-gpu.at<4000)return;
  if(!gpu.at||now-gpu.at>60000)gpu={low:false,busy:false};
  gpu.at=now;
  gpu.stressed=usage>=90?(gpu.stressed||0)+1:0;
  if(gpu.stressed>=2)gpu.busy=true;
  gpu.idle=usage<=20?(gpu.idle||0)+1:0;
  gpu.short=free<2?(gpu.short||0)+1:0;
  gpu.enough=free>=4?(gpu.enough||0)+1:0;
  gpu.below=free<4?(gpu.below||0)+1:0;
  if(gpu.below>=2)gpu.low=true;
  let line='';
  if(gpu.short>=2&&!gpu.warned){
   gpu.warned=true;line='このPCのビデオメモリの空きが2ギガを下回っています。';
  }else if(gpu.enough>=2&&gpu.low){
   gpu.low=false;gpu.warned=false;line='このPCのビデオメモリの空きが4ギガ以上に戻りました。';
  }
  if(gpu.busy&&gpu.idle>=2){gpu.busy=false;line||='このPCのGPUの負荷が落ち着きました。'}
  if(line){
   queue=queue.filter(x=>x.kind!=='gpu');
   if(!quiet()&&now>=(gpu.next?.[line]||0)){
    gpu.next??={};gpu.next[line]=now+180000;enqueue('gpu',line);
   }
  }
 }
 function conversation(chat,answer){
  if(!active()||!cfg.Chat||quiet()||!chat||!answer||!config?.saved||opts.turns===0||opts.contextMode==='off')return;
  const question=chat.messages.at(-2);
  if(!question||question.role!=='user'||question.memorySkipped||question.images?.length||chat.memoryPrivate||answer!==chat.messages.at(-1))return;
  const [delay,gap]=delays[cfg.Pace];
  const due=Math.max(Date.now()+delay*60000,lastAside+gap*60000);
  if(due>Date.now()+(delay+5)*60000)return;
  idea={chat,question,answer,model:$('model').value,endpoint:config.endpoint,who:opts.ttsCharacter,due,expires:due+120000};
  arm();
 }
 function valid(x){
  return active()&&cfg.Chat&&!quiet()&&current===x.chat&&current.messages.at(-1)===x.answer&&
   current.messages.at(-2)===x.question&&!current.memoryPrivate&&!memoryUI.once()&&!pendingTopic(current)&&
   config.endpoint===x.endpoint&&$('model').value===x.model&&opts.ttsCharacter===x.who&&
   opts.turns!==0&&opts.contextMode!=='off';
 }
 function similar(a,b){
  const grams=s=>{
   const t=s.normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu,'');
   return new Set(Array.from(t.slice(1),(_,i)=>t.slice(i,i+2)));
  };
  const x=grams(a),y=grams(b);
  return [...x].filter(g=>y.has(g)).length>=.65*Math.min(x.size,y.size);
 }
 function asideStyle(){
  const o=settings(),scene=opts.dailyMood&&dayScene.current(),name=callName(o);
  const tone=voiceProfile(o,true).prompt.split('言語指定がない')[0];
  return tone+(name?'\n相手の呼び名は'+JSON.stringify(name)+'。必要なときだけ使う。':'')+
   (scene?'\n今は'+scene.season+'の'+scene.time+'。時間帯に合った雰囲気で、天候や相手の状況は推測しない。':'');
 }
 async function reflect(x){
  if(!valid(x))return;
  const id=ticket=crypto.randomUUID(),question=x.question.content.slice(0,240);
  const style=asideStyle();
  const spec=memoryUI.spec(question);
  try{
   const r=await api('eco-aside',{ticket:id,model:x.model,endpoint:x.endpoint,question,answer:x.answer.content.slice(0,220),style,spec});
   if(ticket!==id||!r.line||!valid(x)||!canSpeak()||queue.length||Date.now()>x.expires||
      style!==asideStyle()||JSON.stringify(spec)!==JSON.stringify(memoryUI.spec(question)))return;
   if([x.answer.content,question,...recent].some(s=>similar(s,r.line)))return;
   recent=[r.line,...recent].slice(0,6);lastAside=Date.now();
   await deliver({kind:'aside',text:r.line});
  }finally{if(ticket===id)ticket=null}
 }
 function spoken(item,profile){
  if(item.kind==='alarm')return item.text.replace(/^お知らせです。/,'お知らせ、');
  const line=acting.spokenLine(item.text,profile,'');
  if(item.kind!=='aside')return line;
  // The short remark has no quoted user text. Resolve stray model suffixes once.
  const tail=profile.readEnding;
  let base=line.replace(/に、(?=にゃ)/u,'').replace(/[、。\s]*にゃ[ー〜～]*[ねよ]?[。！!]*$/u,'。')
   .replace(/([いたるう])(?:ね|よ)?なのだ([。！!]*$)/u,'$1のだ$2')
   .replace(/([いたるう])のです(?:ね|よ)?([。！!]*$)/u,tail==='nanoda'?'$1のだ$2':'$1のです$2');
  if(tail!=='nanoda')base=base.replace(/な?のだ[よね]?([。！!]*$)/u,'$1');
  if(tail==='nya'){
   base=base.replace(/[、。！!]+$/u,'');
   if(!readingText(base,profile).includes('にゃ'))base=base.replace(/[ねよな]$/u,'')+'にゃー';
  }
  if(tail==='nanoda'&&!/のだ/.test(readingText(base,profile))){
   base=base.replace(/[ねよな]?[。！!]*$/u,'');
   base+=(/[いたるうくむす]$/u.test(base)?'のだ':'なのだ');
  }
  return base;
 }
 async function deliver(item){
  const o=settings(),profile=voiceProfile(o),isAlarm=item.kind==='alarm';
  const line=spoken(item,profile);
  const display=()=>{
   if(isAlarm&&!$('ecoToast').hidden)return;
   el('Toast').firstElementChild.textContent=isAlarm?item.text:readingText(line,profile);
   el('Toast').hidden=false;clearTimeout(hideTimer);hideTimer=setTimeout(hide,12000);
  };
  if(cfg.Mode!=='voice'||!config?.tts)display();
  if(cfg.Mode!=='text'&&config?.tts){
   const rev=version;
   const ok=await voiceTalk.interject(line,o);
   if(!ok&&rev===version&&cfg.Mode==='voice'&&isAlarm&&active())display();
  }
 }
 async function tick(){
  if(!active())return;
  const now=Date.now(),rev=version;
  queue=queue.filter(x=>x.expires>now);
  if(idea&&idea.expires<=now)idea=null;
  if(quiet()){queue=[];cancelIdea();return}
  if(!queue.length&&!idea)return;
  if(!canSpeak()||playing||(queue[0]?.kind==='model'&&$('reloadModels').disabled)){
   timer=setTimeout(tick,2000);return;
  }
  if(now<(queue[0]||idea).due||now<blockedUntil){arm();return}
  try{
   if(queue.length){
    const next=queue.shift();
    if(next.kind==='model'&&(!config?.saved||!$('signal').classList.contains('ok')||
       next.server!==modelKey()||!next.model||next.model!==$('model').value||
       (usingLM()&&!lmLive.has(next.model))))return;
    playing=next;await deliver(next);
   }else{
    const next=idea;idea=null;
    await reflect(next);
   }
  }catch{if(rev===version)el('State').textContent='今回は話しかけを見送りました。'}
  finally{
   playing=null;
   if(rev===version){blockedUntil=Math.max(blockedUntil,Date.now()+5000);arm()}
  }
 }
 el('Dismiss').onclick=user;
 for(const event of ['keydown','input','pointerdown'])document.addEventListener(event,e=>{
  if(!active()||!ticket&&!idea&&!queue.length&&speech?.index!==-4&&el('Toast').hidden)return;
  if(e.target.closest?.('#talkCut,#stopReading,#proDismiss'))return;
  if(e.target.closest?.('#ecoDialog')&&e.type!=='input')return;
  user();
 },true);
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&active()&&!(opts.backgroundTalk&&voiceTalk.active()))user();
 });
 window.addEventListener('pagehide',()=>{cancelIdea();stop();clearInterval(monitor);clearTimeout(timer)});
 sync();render();
 function shareAlert(){
  if(active()&&cfg.Done&&!quiet()){cancelIdea();enqueue('share','共有中の画面で、指定した変化を確認しました。')}
 }
 function endShare(){
  queue=queue.filter(x=>x.kind!=='share');
  if(playing?.kind==='share')stop();
 }
 return {snapshot,restore,guideQuiet:()=>active()&&quiet(),guideVoice:()=>!active()||cfg.Mode!=='text',
  shareAlert,endShare,sync,render,alarm,retainAlarms,conversation,sample,user,finished,cancelModel};
})();

