// A greeting can be generated. Facts about jobs always come from the owning UI.
window.meguruGuide=(()=>{
 const toast=$('miniToast');
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const lines={
  start:['今日もよろしくね。','何から始めましょうか。','気軽に話しかけてください。'],
  exit:['またね。','またお話ししましょう。','お疲れさまでした。'],
  load:['モデルを読み込んでいます。','今、モデルを準備しています。'],
  change:['モデルを切り替えています。','次のモデルを準備しています。'],
  vision:['画像の読み取りを準備しています。','画像を読めるように準備中です。'],
  compose:['今、歌詞とメロディーを考えています。','どんな曲になるか、楽しみですね。','歌詞と曲を作っています。'],
  vocal:['歌声を準備しています。','今、歌う準備をしています。'],
  harmony:['ハーモニーを重ねています。','メロディーとハーモニーを合わせています。'],
  check:['歌詞と歌声を確認しています。','伴奏に合わせて歌詞を確認中です。'],
  retake:['歌い方を調整しています。','歌声を整えています。'],
  mix:['伴奏と音量を調整中です。','歌と伴奏のバランスを整えています。']
 };
 let active=null,lastAt=-Infinity;
 const enabled=()=>opts.meguru===true&&opts.meguruGuide!=='off';
 const visible=()=>!document.hidden&&!window.proactive?.guideQuiet();
 function pick(kind){
  const formal=opts.ttsTone&&['gent','butler','kei'].includes(opts.ttsCharacter);
  const polite={start:['本日もよろしくお願いします。','今日は何から始めましょうか。'],
   exit:['お疲れさまでした。','またお会いしましょう。']};
  const pool=formal&&polite[kind]||lines[kind],key='meguru.last.'+kind;
  const others=pool.filter(x=>x!==localStorage.getItem(key));
  const result=others[Math.floor(Math.random()*others.length)];
  localStorage.setItem(key,result);
  return result;
 }
 function silence(){
  if(speech?.index===-5)endSpeech();
  toast.hidden=true;toast.firstElementChild.textContent='';
 }
 function stop(task=active){
  if(!task||task!==active)return;
  active=null;task.abort.abort();clearTimeout(task.timer);clearTimeout(task.hide);
  silence();
 }
 function begin(kind){
  stop();
  const task={kind,abort:new AbortController()};
  active=task;
  return task;
 }
 const clear=()=>{if(active)stop()};
 function free(task){
  return task===active&&enabled()&&visible()&&!speech&&!mediaBusy&&!songUI.busy()&&
   !document.querySelector('dialog[open]:not(#picker)')&&$('capture').hidden&&
   $('ecoToast').hidden&&$('proToast').hidden&&
   (task.kind==='exit'||(!$('talkText').value.trim()&&!$('prompt').value.trim()));
 }
 function say(task,line,owner=null){
  if(!free(task)||!voiceTalk.guideAllowed(owner))return;
  const settings={...opts,guide:true};
  lastAt=performance.now();
  toast.firstElementChild.textContent=readingText(line,voiceProfile(settings));
  toast.hidden=false;
  clearTimeout(task.hide);
  task.hide=setTimeout(()=>{if(task===active)silence()},5200);
  if(opts.meguruGuide==='text'||!config.tts||window.proactive?.guideVoice()===false)return;
  // Use the current voice session without replacing its pending answer or song.
  return voiceTalk.guideLine(line,settings,owner);
 }
 async function greeting(){
  if(!enabled()||(config.window?.startup||opts.startup)==='tray'||!visible()||performance.getEntriesByType('navigation')[0]?.type==='reload')return;
  const task=begin('start'),h=new Date().getHours();
  const hello=h>=5&&h<11?'おはよう！':h>=11&&h<18?'こんにちは。':'こんばんは。';
  // No main model, no history, and no blocking startup to get a greeting.
  const deadline=setTimeout(()=>task.abort.abort(),3200);
  let phrase='';
  try{phrase=await meguruUI.fallback(hello,{...opts,ttsTone:false},task.abort.signal)}
  catch{}finally{clearTimeout(deadline)}
  if(task!==active)return;
  if(!free(task)||job||switching||changingServer||voiceTalk.active())return stop(task);
  const welcome=phrase||hello;
  const line=welcome+pick('start');
  void say(task,line);
  task.timer=setTimeout(()=>stop(task),5400);
 }
 async function goodbye(){
  if(!enabled()||!visible()||job||mediaBusy||switching||changingServer||songUI.busy())return;
  const task=begin('exit');
  try{
   if(!free(task))return;
   const played=say(task,pick('exit'));
   const skip=new Promise(resolve=>task.abort.signal.addEventListener('abort',resolve,{once:true}));
   await Promise.race([played||pause(600),pause(2800),skip]);
  }finally{stop(task)}
 }
 function loading(kind,owner=null){
  if(!enabled())return ()=>{};
  const task=begin('load');
  task.timer=setTimeout(()=>{
   if(!free(task)||owner?.output?.guide||owner?.output?.cuePlayed||performance.now()-lastAt<4500)return;
   void say(task,pick(kind),owner);
  },1800);
  return ()=>stop(task);
 }
 function phase(text){
  if(text.endsWith('で作詞・作曲中'))return 'compose';
  if(text.startsWith('歌声を準備中'))return 'vocal';
  if(text==='メロディーとハーモニーを合成中')return 'harmony';
  if(text==='伴奏と合わせて歌詞を照合中')return 'check';
  if(/^(歌い方を調整中|一部を歌い直しています)/.test(text))return 'retake';
  if(text==='伴奏と音量を調整中')return 'mix';
 }
 function song(id,owner,signal){
  if(!enabled())return;
  const task=begin('song');
  let stage,last='',count=0;
  const close=()=>stop(task);
  signal.addEventListener('abort',close,{once:true});
  function tick(){
   if(task!==active||signal.aborted||job?.id!==id)return close();
   if(stage&&stage!==last&&free(task)&&performance.now()-lastAt>=5500&&voiceTalk.guideAllowed(owner)){
    last=stage;count++;
    void say(task,pick(stage),owner);
   }
   if(count<2)task.timer=setTimeout(tick,count?11500:2000);
  }
  task.timer=setTimeout(tick,2600);
  return {update(text){
   if(task!==active)return;
   const next=phase(text);
   if(next!==stage&&last===stage&&!speech?.started)silence();
   stage=next;
  },close};
 }
 $('miniDismiss').onclick=clear;
 for(const name of ['pointerdown','keydown','input'])document.addEventListener(name,e=>{
  if(active&&!e.target.closest?.('#miniDismiss'))clear();
 },true);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)clear()});
 window.addEventListener('pagehide',clear);
 return {greeting,goodbye,loading,song,stop:clear,enabled};
})();
