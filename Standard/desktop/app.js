'use strict';
const $=id=>document.getElementById(id);
const token=document.querySelector('meta[name=strata]').content;
let info,settings,picture='',selection=null,candidate=null,rows=[],current=null,lookup=0;
let opening=false,closed=false,saving=false,photoRequest=0;
const capHeaders={'X-Strata':token};
async function call(path,data={},signal){
  const wav=data instanceof ArrayBuffer;
  const spoken=wav&&path==='asr'&&selection?.connection&&prefs().asrContext!==false
    ?{'X-Strata-Conversation':selection.connection}:{};
  const response=await fetch('/api/'+path,{method:'POST',headers:{...capHeaders,...spoken,
    'Content-Type':wav?'audio/wav':'application/json'},body:wav?data:JSON.stringify(data),signal});
  if(!response.ok)throw Error((await response.json()).error||'アプリを開き直してください。');
  if(path==='chat')return response;
  if(path==='tts')return response.arrayBuffer();
  return response.json();
}
const warning=text=>{$('warning').textContent=text;$('warning').hidden=!text};
let phaseLabel='待機中',gpuPreparing=false,prepareNotice=0;
function phase(t){
  phaseLabel=t;
  const gpu=gpuPreparing&&settings?.speech&&prefs().detail?.holdVoice!==false&&/^pdd[24]$/.test(prefs().detail?.ttsEngine);
  $('phase').textContent=gpu&&t==='聞いています'?'聞いています · GPU音声を準備中':
    gpu&&t==='声を準備中'?'GPU音声を準備中':t;
}
function clearPreparation(){
  clearTimeout(prepareNotice);
  if(gpuPreparing){gpuPreparing=false;phase(phaseLabel)}
}
const interim=t=>{$('interim').textContent=t;$('interim').hidden=!t};
function idle(){
  if(!current&&!audio.input?.voice)phase(audio.input?.paused?'聞き取りを一時停止中':audio.input?'聞いています':'待機中');
}
const prefs=()=>settings?.tuning||info?.tuning||{};
// A spoken context break keeps history visible. It also applies to local
// shortcuts, pinned evidence and the optional detailed workspace.
function contextRows(transcript=rows){
  const {contextMode,turns}=prefs();
  if(contextMode==='off'||(contextMode==='recent'&&!turns))return [];
  const i=transcript.findLastIndex(r=>r.role==='user'&&r.breakContext===true);
  const start=i<0?0:i+2;
  return transcript.slice(contextMode==='recent'?Math.max(start,transcript.length-2*turns):start);
}
const known=()=>contextRows().map(m=>m.heard===undefined?m:{...m,content:m.heard});
let queuedSpeech='';
let voicePriming=null,primeAfter=0,primeTimer=0;
function endPrime(){
  clearTimeout(primeTimer);primeAfter=0;clearPreparation();
  if(audio.input&&selection&&!closed){
    void call('voice-ready',{connection:selection.connection,model:selection.model,active:false}).catch(()=>{});
  }
}
function primeVoice(force=false){
  const now=performance.now();
  if(!selection||!audio.input||closed||(!force&&now<primeAfter))return;
  if(voicePriming){
    if(force){clearTimeout(primeTimer);primeTimer=setTimeout(()=>primeVoice(true),1500)}
    return
  }
  if(prefs().detail?.holdVoice===false){if(force)endPrime();return}
  clearTimeout(primeTimer);
  primeTimer=setTimeout(()=>primeVoice(true),40000);
  if(audio.input.paused)return;
  primeAfter=now+19500;
  // This request is local. It contains no recording and makes no call to the LLM.
  if(settings.speech&&/^pdd[24]$/.test(prefs().detail?.ttsEngine)){
    // Only a slow preparation needs a notice. Keep recording, paused and
    // interruption states visible, and do not claim speech is ready on failure.
    prepareNotice=setTimeout(()=>{gpuPreparing=true;phase(phaseLabel)},950);
  }
  voicePriming=call('voice-ready',{connection:selection.connection,model:selection.model})
    .catch(()=>{}).finally(()=>{voicePriming=null;clearPreparation()});
}
const audio=new AudioSession({phase,preview:interim,idle,history:known,tuning:()=>settings?.tuning||info?.tuning,
  onPlayback:markSpokenSentence,onVoice:()=>primeVoice(),
  playId:()=>current?.signal,
  yieldSpeech:capture=>{
    if(!capture.playId||capture.playId!==current?.signal||audio.input?.voice!==capture)return;
    cancel(capture);phase('聞き取り中');
  },
  busy:()=>!!current,stop:q=>{cancel();window.VoiceActions?.cancelPrompt(q)},end:()=>endVoice(),song:()=>window.StrataCreate?.playing(),
  error:warning,submit:q=>send(q,true),queue:q=>{
    queuedSpeech=[queuedSpeech,q].filter(Boolean).join(' ').slice(0,6000);
    interim('返答後に送信　'+queuedSpeech);
  },asr:(wav,signal)=>{primeAfter=performance.now()+19500;return call('asr',wav,signal)}});
// Paint the current sentence without altering copied text or conversation history.
function markSpokenSentence(playing){
  if(!globalThis.CSS?.highlights||!globalThis.Highlight)return;
  CSS.highlights.delete('speaking');
  const node=current?.reply?.firstChild,span=current?.segment;
  if(!playing||!span||node?.nodeType!==Node.TEXT_NODE||span.end>node.length)return;
  const range=new Range();range.setStart(node,span.start);range.setEnd(node,span.end);
  CSS.highlights.set('speaking',new Highlight(range));
}
const sprite=new Image(),portrait=new Image();
sprite.src='/avatar.png';
const face=$('face').getContext('2d'),bars=$('levels').getContext('2d');
let lastDraw=0,paintedFace=null,paintedBars=null;
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
// Use the server's age once, then advance locally. No polling or accumulated tick drift.
let sessionOrigin=0,displayedSecond=-1;
function drawUptime(ms){
  const seconds=Math.max(0,Math.floor((ms-sessionOrigin)/1000));
  if(seconds===displayedSecond)return;
  displayedSecond=seconds;
  const part=seconds%3600;
  const digits=n=>String(n).padStart(2,'0');
  $('elapsed').textContent=[Math.floor(seconds/3600),Math.floor(part/60),part%60].map(digits).join(':');
  $('elapsed').dateTime='PT'+seconds+'S';
  $('elapsedArc').setAttribute('stroke-dashoffset',3600-part);
  $('elapsedHand').setAttribute('transform','rotate('+(part/10)+' 100 100)');
}
function draw(ms){
  if(closed)return;
  requestAnimationFrame(draw);
  if(ms-lastDraw<(current||audio.input?32:75)||document.hidden)return;
  lastDraw=ms;
  const time=ms/1000,level=audio.level();
  const stage=$('stage');
  const state=audio.input?.voice?'hearing':audio.playing?'speaking':current?'waiting':'idle';
  if(stage.dataset.state!==state)stage.dataset.state=state;
  if(settings?.avatar!=='off'){
    drawUptime(ms);
    const custom=settings?.avatar==='custom',img=custom?portrait:sprite;
    const still=custom||reduced.matches;
    const key=still?state+DisplayPrefs.colors.face+(custom?'custom':'round'):null;
    if(img.naturalWidth&&(!still||key!==paintedFace)){
      paintedFace=key;
      face.save();face.fillStyle=DisplayPrefs.colors.face;face.fillRect(0,0,418,418);
      if(custom)face.drawImage(img,0,0,418,418);
      else{
        const tile=!reduced.matches&&time%4.1<.13?3:audio.input?.voice?6:current&&!audio.playing?2:1;
        if(!reduced.matches){face.translate(209,326+3*Math.sin(time*2));face.rotate(.018*Math.sin(time*1.6));face.translate(-209,-320)}
        face.drawImage(img,tile%3*418,Math.floor(tile/3)*418,418,404,0,0,418,419);
        if(audio.playing&&level>.08&&!reduced.matches){
          const [x,y]=[[262,265],[229,263],[278,263],[230,265],[230,265],[232,267],[260,263]][tile];
          face.fillStyle='#723934';face.beginPath();face.ellipse(x,y*419/404+2,11+level*5,4+level*10,0,0,Math.PI*2);face.fill();
        }
      }
      face.restore();
    }
  }
  if(!level&&paintedBars===DisplayPrefs.colors.quiet)return;
  paintedBars=level?null:DisplayPrefs.colors.quiet;
  bars.clearRect(0,0,300,54);
  for(let i=0;i<31;i++){
    const a=Math.sin(Math.PI*i/30),wave=Math.abs(Math.sin(i*.8+time*7));
    const h=5+a*a*(6+Math.abs(Math.cos(i*1.45))*10+level*28*wave);
    bars.fillStyle=level>.08?DisplayPrefs.colors.active:DisplayPrefs.colors.quiet;
    bars.beginPath();bars.roundRect(13+i*9,27-h/2,4.5,h,2.2);bars.fill();
  }
}
portrait.addEventListener('load',()=>{paintedFace=null});
function refresh(){
  const busy=!!current;
  $('quickVoice').disabled=!settings||saving||!info?.voices.length;
  $('webSearch').disabled=!settings||saving;
  $('stop').hidden=!busy||!!current?.preview;
  $('stop').title='応答を止める（Esc）';
  $('clear').disabled=!selection||busy||!$('log').childElementCount||!!audio.input;
  $('send').disabled=busy||(!$('text').value.trim()&&!pictures.length)||!info;
  $('mic').disabled=opening||!info?.asr||!info?.tts||!!current?.demo;
  $('mic').classList.toggle('on',!!audio.input);
  $('mic').classList.toggle('unlinked',!selection);
  $('mic').title=selection?'': '先に接続設定を開きます。マイクはまだ使いません。';
  $('mic').querySelector('span').textContent=audio.input?'音声会話を終了':'音声会話を始める';
  $('demo').disabled=!info?.tts||busy||!!audio.input;
  $('testVoice').disabled=$('testReading').disabled=!info?.tts||(busy&&!current.preview);
  $('testReading').textContent=current?.preview?'試聴を止める':'読み方を試す';
  $('testVoice').classList.toggle('playing',!!current?.preview);
  $('testVoice').title=current?.preview?'試聴を止める':'選んだ声と速度で挨拶を聞く';
  $('testVoice').querySelector('span').textContent=current?.preview?'止める':'試聴';
  $('testVoice').querySelector('use').setAttribute('href',current?.preview?'#i-stop':'#i-ear');
  $('speak').disabled=saving||!info?.tts||!!current?.demo||!!current?.preview;
  $('speak').checked=!!info?.tts&&!!settings?.speech;
  $('speak').parentElement.title=$('speak').title=!info?.tts?'「設定」→「読み上げ」で音声を準備すると使えます。':busy?(settings?.speech?'読み上げだけを止めて、文字の返答を続けます':'次の返答から読み上げます'):'返答を読み上げます';
  $('settings').disabled=saving||opening||!info||!!current?.demo;
  $('livePref').hidden=!audio.input&&!busy;
  $('connect').disabled=opening||!info||!!current?.demo;
  if($('network').open)switchState();
  $('choose').disabled=$('chooseRemote').disabled=$('chooseBuiltin').disabled=$('tryLocal').disabled=!info||busy||opening;
  $('connect').title=selection?routeText(selection)+'\n'+selection.url+'\n'+selection.model+(selection.fallback?'\n'+selection.fallback:''):'接続先と会話モデルを選ぶ';
  $('route').textContent=selection?routeText(selection):'接続先を選ぶ';
  $('connection').textContent=selection?.model||'未接続';
  $('connect').classList.toggle('connected',!!selection);
  const cpuSwitch=selection?.backend==='cpu'&&!!selection.fallback;
  $('localNote').classList.toggle('cpuFallback',!!cpuSwitch);
  $('localNote').textContent=cpuSwitch?'CPUに自動で切り替えました。'+selection.fallback+'　処理先は上部の接続設定から変更できます。':selection?(selection.lan?'別PCへ会話テキストを送信　':'このPCで処理　')+selection.url+(selection.layers?'　GPU '+selection.layers+'層':'')+(selection.fallback?'　'+selection.fallback:''):'音声と履歴はこのPCで処理';
  $('start').hidden=!!$('log').childElementCount;
  const first=info?.desktop&&!info.previous;
  $('start').querySelector('h2').textContent=selection?'会話を始めましょう':first?'初回セットアップ':'会話を始める';
  $('resumeSetup').hidden=!!selection||!info?.previous;
  if(info?.previous)$('resumeSetup').textContent='前回の接続で再開　'+routeText(info.previous)+'　'+info.previous.model;
  $('startupSettings').disabled=$('settings').disabled;
  $('start').querySelector('p').textContent=selection?'音声または文字で話しかけてください。':info?.desktop&&info.previous?'前回の接続で再開するか、別の方法を選べます。':first?'接続方法を選んでください。モデルは確認後に取得します。':'初めてなら、内蔵の llama.cpp で始められます。';
  $('firstTools').hidden=!!selection;
  $('text').placeholder=selection?'メッセージを入力':'メッセージを下書き';
  $('send').title=selection?'送信':'接続先を選ぶ（下書きは残ります）';
  $('send').setAttribute('aria-label',$('send').title);
  $('start').querySelector('use').setAttribute('href',selection?'#i-chat':'#i-link');
  $('routes').hidden=!!selection;
}
const logView=$('log');
function followLog(){
  logView.scrollTop=logView.scrollHeight;
  $('latest').hidden=true;
}
function checkScroll(){
  if(closed)return;
  $('latest').hidden=logView.scrollHeight-logView.scrollTop-logView.clientHeight<40;
}
logView.addEventListener('scroll',checkScroll,{passive:true});
const logSize=new ResizeObserver(checkScroll);
logSize.observe(logView);
$('latest').onclick=()=>{followLog();logView.focus({preventScroll:true})};
function copyAction(body){
  const btn=document.createElement('button');
  btn.className='copyAnswer';
  btn.innerHTML='<svg aria-hidden="true"><use href="#i-copy"/></svg>';
  const label=s=>{btn.setAttribute('aria-label',s);btn.title=s};
  label('返答をコピー');
  btn.onclick=async()=>{
    try{
      await navigator.clipboard.writeText(body.textContent);
      btn.querySelector('use').setAttribute('href','#i-done');
      label('コピーしました');
      setTimeout(()=>{btn.querySelector('use').setAttribute('href','#i-copy');label('返答をコピー')},1400);
    }catch{warning('コピーできません。返答の本文を選択してコピーしてください。')}
  };
  return btn;
}
function message(role,content,scroll=true){
  const el=document.createElement('div');
  el.className='msg '+role;
  if(role==='assistant'){
    const by=document.createElement('b');by.textContent=$('name').textContent;el.append(by);
  }
  const body=document.createElement('span');body.textContent=content;el.append(body);
  if(role==='assistant')el.append(copyAction(body));
  logView.append(el);if(scroll)followLog();
  return body;
}
function offerResearchSave(links,web,answer){
  if(!links?.isConnected||!web?.book||!web.sources?.length||!answer)return;
  const button=document.createElement('button');button.type='button';button.className='keepResearch';
  button.textContent='出典ごと残す';
  button.title='この会話の作業一覧に、回答・検索語・日時・出典を保存します。共通メモには入りません。';
  button.onclick=async()=>{
    if(button.disabled)return;
    button.disabled=true;
    try{
      const result=await VoiceActions.keepResearch(web,answer);
      if(!button.isConnected)return;
      button.textContent=result.duplicate?'保存済みです':'作業一覧に保存しました';
      setTimeout(()=>{button.textContent='出典ごと残す'},2400);
    }catch(err){if(button.isConnected)warning(err.message)}
    finally{button.disabled=false}
  };
  links.append(button)
}
function searchReferences(web,expanded=false,term=''){
  const links=document.createElement('div');links.className='sourceLinks';
  const pages=web.sources.filter(s=>s.kind==='page').length,abstracts=web.sources.length-pages;
  const summary=document.createElement('small');
  summary.textContent=web.provider+' · '+(pages?'本文 '+pages+'件　':'')+(abstracts?'検索抜粋 '+abstracts+'件　':'')+web.at;
  summary.title='検索語　'+web.query;links.append(summary);
  if(expanded)links.classList.add('recentSources');
  for(const [i,item] of web.sources.entries()){
    let url;
    try{url=new URL(item.url)}catch{continue}
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password)continue;
    const link=document.createElement('a'),kind=item.kind==='page'?'本文':'抜粋';
    link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';
    link.textContent=expanded?kind+'　'+item.title+'　'+url.hostname:'['+(i+1)+'] '+url.hostname;
    link.title=expanded?url.href:(item.kind==='page'?'本文を確認　':'検索結果の抜粋　')+item.title;
    links.append(link)
  }
  if(web.review?.some?.(x=>x.excerpt)){
    // Render untrusted references only as text, separately from the spoken
    // reply. This disclosure makes no requests and is not a history entry.
    const evidence=document.createElement('details');evidence.className='reviewReferences';
    const toggle=document.createElement('summary');toggle.textContent='回答に使った資料を見る';
    const caption=document.createElement('div');caption.textContent='検索語　'+web.query;
    evidence.append(toggle,caption);
    function showEvidence(){
      if(!evidence.open||evidence.dataset.ready)return;
      evidence.dataset.ready='1';
      const field=document.createElement('input'),status=document.createElement('output');
      field.type='search';field.autocomplete='off';field.spellcheck=false;field.maxLength=80;
      field.placeholder='この資料の中を探す';field.setAttribute('aria-label',field.placeholder);
      field.title='回答に使った部分だけを絞り込みます。Webの再検索はしません。';
      status.setAttribute('aria-live','polite');evidence.append(field,status);
      const parts=[];
      web.sources.forEach((item,i)=>{
        const row=web.review[i];if(!row?.excerpt)return;
        const part=document.createElement('section'),title=document.createElement('strong');
        const excerpt=document.createElement('p');
        title.textContent='['+(i+1)+'] '+(item.kind==='page'?'本文の一部':'検索抜粋')+
          (row.subject?'　'+row.subject:'')+'　'+item.title;
        part.append(title,excerpt);evidence.append(part);
        parts.push({index:i+1,part,excerpt,value:row.excerpt});
      });
      const draw=()=>{
        const keyword=field.value.trim(),hits=StandardSkills.inEvidence(web,keyword);
        let occurrences=0;
        for(const {index,part,excerpt,value} of parts){
          const ranges=hits.find(hit=>hit.number===index)?.ranges||[];
          part.hidden=!!keyword&&!ranges.length;
          if(part.hidden)continue;
          if(!keyword){excerpt.textContent=value;continue}
          let start=0;excerpt.replaceChildren();
          for(const [a,b] of ranges){
            const mark=document.createElement('mark');
            mark.textContent=value.slice(a,b);
            excerpt.append(value.slice(start,a),mark);start=b;occurrences++;
          }
          excerpt.append(value.slice(start))
        }
        status.textContent=!keyword?'回答に使った範囲だけを表示しています。':
          hits.length?'出典 '+hits.length+'件に '+occurrences+'か所あります。':'この範囲にはありません。検索欄を空にするとすべて表示します。';
      };
      field.addEventListener('input',draw);
      field.addEventListener('keydown',event=>{
        if(event.isComposing)return;
        if(event.key==='Enter')event.preventDefault();
        if(event.key==='Escape'&&field.value){event.preventDefault();event.stopPropagation();field.value='';draw()}
      });
      field.value=term;draw()
    }
    evidence.addEventListener('toggle',showEvidence);
    if(term){evidence.open=true;showEvidence()}
    links.append(evidence)
  }
  return links
}
function showHistory(next){
  window.VoiceActions?.reset();
  rows=next;
  $('log').replaceChildren();
  for(const row of rows){
    const el=message(row.role,row.content,false);
    if(row.delivery)deliveryLabel(el,row);
  }
  refresh();followLog();window.StrataCreate?.restoreImages?.();
}
function deliveryLabel(el,row){
  const status=document.createElement('small');
  status.className='delivery';
  const where=row.heard?'「'+row.heard.trimEnd().slice(-22)+'」まで再生':'最初の文の再生前または途中';
  status.textContent=(row.delivery==='failed'?'読み上げエラー':row.delivery==='pending'?'再生完了を未確認':'読み上げ中断')+' · '+where;
  status.title='会話の文脈には再生し終えた文だけを使います。';
  el.parentNode.append(status);
  if($('latest').hidden)followLog();
}
let deliveryQueue=Promise.resolve();
function reportPlayback(r,state,partialMs=0){
  if(!r?.saved||!r.track||r.reported)return;
  r.reported=true;
  const heard=state==='complete'?r.answer:r.answer.slice(0,r.completed);
  if(state!=='complete'){
    Object.assign(r.row,{delivery:state,heard,partialMs});
    deliveryLabel(r.reply,r.row);
  }
  const payload={...r.selection,turn:r.row.turn,state,heard,partialMs};
  deliveryQueue=deliveryQueue.then(()=>call('playback',payload)).catch(e=>warning(e.message));
}
const services={lmstudio:'LM Studio',strata:'Strata',ollama:'Ollama',openai:'OpenAI互換 API',builtin:'内蔵 llama.cpp'};
const place=lan=>lan?'リモート（別PC）':'ローカル（このPC）';
const deviceLabel=s=>(s.backend==='vulkan'?'Vulkan':s.backend.toUpperCase())+(s.layers?' · GPU '+s.layers+'層':'')+(s.fallback?'（自動切替）':'');
const routeText=s=>place(s.lan??s.remote)+' · '+services[s.protocol]+(s.backend?' · '+deviceLabel(s):'');
const displayUrl=s=>s.url+(s.protocol==='ollama'?'':'/v1');
let reuse=false,fromProfile=false,committing=false;
function showActive(){
  $('activeModel').hidden=!selection;
  $('activeModel').textContent=selection?'会話の選択　'+routeText(selection)+'　'+selection.url+'\n'+selection.model:'';
  $('disconnect').disabled=!selection;
}
function switchState(){
  $('switchWait').hidden=!current&&!audio.input;
  $('switchState').textContent=current?'応答が終わると切り替えられます。':
    '聞き取りを一時停止中です。閉じると選択中の接続先で再開します。';
  $('stopBeforeSwitch').hidden=!current;
  $('disconnect').disabled=!selection||!!current;
  $('control').disabled=!!current;
  if($('builtinPC').checked&&typeof LocalWizard!=='undefined')LocalWizard.refresh();
  if(candidate)modelChanged(false);
}
$('stopBeforeSwitch').onclick=cancel;
function discard(nonce){
  if(nonce&&nonce!==selection?.connection&&info?.connectionApi===2)
    void call('discard',{connection:nonce}).catch(()=>{});
}
let revealSerial=0;
function concealSaved(){
  ++revealSerial;
  $('shownApi').value='';$('shownApi').hidden=true;
  $('revealSaved').textContent='保存済みAPIキーを表示';
}
$('revealSaved').onclick=async()=>{
  const t=candidate;
  if(!t||!$('shownApi').hidden)return concealSaved();
  const version=++revealSerial;
  try{
    const data=await call('reveal-key',{connection:t.connection,url:$('url').value.trim(),protocol:t.protocol,lan:t.remote});
    if(version!==revealSerial||candidate!==t||!$('network').open)return;
    $('shownApi').value=data.value;$('shownApi').hidden=false;
    $('revealSaved').textContent='非表示';
  }catch(e){if(version===revealSerial)notifyNetwork(e.message)}
};
$('network').addEventListener('close',concealSaved);
window.addEventListener('pagehide',concealSaved);
let servingTimer;
function reset(){
  clearTimeout(servingTimer);
  concealSaved();$('savedApi').hidden=$('pairIdentity').hidden=true;
  ++lookup;
  discard(candidate?.connection);candidate=null;
  $('use').disabled=true;$('use').textContent='このモデルを使う';
  $('discover').disabled=$('registered').disabled=false;
  $('model').replaceChildren(new Option('一覧を取得してください',''));
  $('model').disabled=true;$('networkNote').textContent=$('serverResult').textContent='';
  $('modelCount').textContent=$('modelDetail').textContent='';
  $('discover').textContent=remoteStrata()?'一覧を更新':reuse?'接続中の一覧を取得':'モデル一覧を取得';
  $('firstPair').hidden=true;
  $('releaseSelected').hidden=$('control').hidden=$('pickDefault').hidden=true;
}
function savedChoice(lan,protocol){
  const book=info?.routeChoices,place=lan?'remote':'local';
  const match=t=>t&&t.protocol!=='builtin'&&t.lan===lan&&(!protocol||t.protocol===protocol);
  if(match(selection))return selection;
  const slot=protocol?place+':'+protocol:book?.[place];
  return book?.slots?.[slot]||(match(info?.previous)?info.previous:null);
}
let writingChoice=Promise.resolve();
function saveChoice(model){
  if(!candidate||prefs().startupRoute==='off')return;
  const connection=candidate.connection;
  writingChoice=writingChoice.then(()=>call('route-choice',{connection,model})).then(book=>{
    if(prefs().startupRoute!=='off')info.routeChoices=book;
  }).catch(()=>{if(candidate?.connection===connection)notifyNetwork('選択を保存できませんでした。一覧を更新してください。')});
}
function remoteStrata(){
  return $('lan').checked && $('protocol').value==='strata';
}
let addressRequest=0;
const addressDrafts=new Map();
const addressSlot=()=>($('lan').checked?'remote:':'local:')+$('protocol').value;
function fillRemoteAddress(kind,port){
  const field=$('url'),request=++addressRequest;
  if(field.value)return;
  if(info.remoteDefault){
    try{
      const base=new URL(info.remoteDefault);
      field.value=kind==='strata'?base.origin+'/v1':base.protocol+'//'+base.hostname+':'+port;
      return;
    }catch{}
  }
  if(kind!=='strata')return;
  call('strata-address').then(({url})=>{
    if(request!==addressRequest||!remoteStrata()||field.value||$('key').value||!url)return;
    field.value=url+'/v1';
  }).catch(()=>{if(request===addressRequest)$('sourceHelp').textContent='登録先を取得できません。別PCのアドレスを入力してください。'});
}
function destination(useActive=false){
  reuse=useActive;
  fromProfile=useActive&&selection.registered;
  reset();
  ++addressRequest;showEnteredKey(false);
  const native=$('builtinPC').checked;
  $('external').hidden=$('use').hidden=native;
  $('builtin').hidden=$('nativeStart').hidden=!native;
  if(native){
    $('url').value=$('key').value='';
    void LocalWizard.open();return;
  }
  const lan=$('lan').checked,kind=$('protocol').value;
  const port={ollama:'11434',lmstudio:'1234/v1',openai:'8080/v1',strata:lan?'47832/v1':'47831/v1'}[kind];
  $('urlLabel').textContent=lan?'別PCのIPアドレスまたはURL':'このPCのURL';
  $('url').value=useActive?displayUrl(selection):lan?'':'http://127.0.0.1:'+port;
  $('url').placeholder=lan?'例　192.168.1.20:'+port:'http://127.0.0.1:'+port;
  $('key').value='';$('auth').open=false;$('saveKey').checked=false;$('keyState').textContent='';
  $('lanWarning').hidden=!lan;$('ollamaNote').hidden=kind!=='ollama';
  $('registered').hidden=!['lmstudio','strata'].includes(kind);
  $('registered').textContent=lan?'登録済みの別PCから取得':'このPCの登録を使う';
  $('discover').textContent=useActive?'接続中の一覧を取得':lan?'入力したIPから取得':'モデル一覧を取得';
  const saved=savedChoice(lan,kind);
  $('discover').hidden=false;
  $('sourceHelp').hidden=!remoteStrata();
  $('recommend').closest('.modelTips').hidden=remoteStrata();
  $('key').labels[0].hidden=remoteStrata();
  $('key').setAttribute('aria-label',remoteStrata()?'Strataの共有用APIキー':'APIキー');
  $('auth').open=remoteStrata();
  $('key').placeholder=remoteStrata()?'空欄ならこの接続先の保存キーを使用':'空欄なら保存済みキーまたは登録情報を使用';
  if(saved){
    if(saved.url)$('url').value=displayUrl(saved);
    fromProfile=!!(saved.registered||!saved.url);
    reuse=saved===selection;
  }
  if(addressDrafts.has(addressSlot())){
    $('url').value=addressDrafts.get(addressSlot());
    reuse=fromProfile=false;
  }else if(saved&&!remoteStrata()){
    if(lan&&!$('url').value&&info.remoteDefault)fillRemoteAddress(kind,port);
    void discover(fromProfile,true,true);
  }else if(lan)fillRemoteAddress(kind,port);
  if(remoteStrata()){
    reuse=fromProfile=false;
    $('discover').textContent='一覧を更新';
    $('registered').hidden=true;
    $('sourceHelp').textContent='空欄なら保存済みのキー、次に同じアドレスの常用版の登録を参照します。';

  }
}
function network(lan=selection?.lan??false,builtin=selection?.protocol==='builtin'){
  if(current?.demo||opening||closed||committing||!info)return;
  audio.pauseInput(true);
  $('protocol').value=savedChoice(lan)?.protocol||'lmstudio';
  $('lan').checked=lan;$('localPC').checked=!lan&&!builtin;$('builtinPC').checked=builtin;
  showActive();destination(!!selection&&!builtin&&selection.protocol!=='builtin'&&lan===selection.lan);switchState();
  $('network').showModal();
  $('network').querySelector('.content').scrollTop=0;
}
function lastConnection(){
  const book=info?.routeChoices;
  const saved=info?.previous?.protocol==='builtin'?info.previous:book?.slots?.[book.last]||info?.previous;
  if(!saved||selection)return network();
  network(saved.lan,saved.protocol==='builtin');
}
$('connect').onclick=()=>lastConnection();
$('resumeSetup').onclick=()=>LocalWizard.resume();
$('startupSettings').onclick=()=>{$('settings').click();$('tabMemory').click();$('startupRoute').focus()};
$('makeShortcut').onclick=async()=>{
  $('makeShortcut').disabled=true;
  try{await call('shortcut',{confirmed:true});$('shortcutStatus').textContent='デスクトップの「Strata Chat (Preview)」から起動できます。'}
  catch(e){$('shortcutStatus').textContent=e.message}
  finally{$('makeShortcut').disabled=false}
};
$('choose').onclick=()=>network(false,false);
$('chooseRemote').onclick=()=>network(true,false);
$('chooseBuiltin').onclick=()=>network(false,true);
for(const id of ['protocol','lan','localPC','builtinPC'])$(id).onchange=()=>{
  if(id!=='protocol'&&!$('builtinPC').checked)$('protocol').value=savedChoice($('lan').checked)?.protocol||$('protocol').value;
  destination();
};
function showEnteredKey(visible){
  $('key').type=visible?'text':'password';
  $('toggleKey').textContent=visible?'非表示':'表示';
  $('toggleKey').setAttribute('aria-label',visible?'APIキーを非表示':'APIキーを表示');
}
$('toggleKey').onclick=()=>showEnteredKey($('key').type==='password');
$('auth').addEventListener('toggle',()=>{if(!$('auth').open)showEnteredKey(false)});
$('auth').closest('dialog').addEventListener('close',()=>showEnteredKey(false));
for(const id of ['url','key'])$(id).oninput=()=>{
  if(id==='url'){
    ++addressRequest;addressDrafts.set(addressSlot(),$('url').value);
    showEnteredKey(false);
    $('key').value='';$('saveKey').checked=false;fromProfile=false;
  }
  $('keyState').textContent=$('key').value?'入力済み':'';
  reuse=false;reset();
};
$('forgetKey').onclick=async()=>{
  const url=$('url').value.trim(),protocol=$('protocol').value,lan=$('lan').checked;
  if(!url)return notifyNetwork('削除する接続先のURLを指定してください。');
  confirmAction('保存したAPIキーを削除しますか？',services[protocol]+'　'+url+'　常用版の登録と現在の接続は残ります。','削除',async()=>{
    try{
      await call('forget-key',{url,protocol,lan});
      reuse=false;reset();$('key').value='';$('saveKey').checked=false;
      $('keyState').textContent='Standardの保存なし';
    }catch(e){notifyNetwork(e.message)}
  });
};
$('network').oncancel=e=>{if(committing)e.preventDefault()};
$('network').addEventListener('close',()=>{
  if($('network').open)return;
  ++addressRequest;addressDrafts.clear();reset();$('key').value='';fromProfile=reuse=false;
  audio.pauseInput(false);
});
function labelModel(id,key=id){
  const preset=Object.keys(info.recommendations).find(k=>info.recommendations[k].aliases.includes(key));
  return preset?info.recommendations[preset].label+' · '+preset+'　'+id:id;
}
function notifyNetwork(t){
  $('networkNote').textContent=t;
  if(t&&$('network').open&&!$('remote').open)$('networkNote').scrollIntoView({block:'nearest'});
}
function connected(r){
  const kind=r.protocol||$('protocol').value,ollama=kind==='ollama',lm=kind==='lmstudio';
  const ready=r.models,stored=(r.available||[]).filter(id=>!ready.includes(id)),count=$('modelCount'),list=$('model');
  candidate={...r,protocol:kind,lan:r.remote};
  concealSaved();
  $('savedApi').hidden=!['saved','registered'].includes(r.keySource);
  $('pairIdentity').hidden=!r.pairId;
  $('pairIdentity').textContent=r.pairId?'Model Switch 登録ID　'+r.pairId:'';
  $('networkNote').textContent=$('modelDetail').textContent='';
  $('serverResult').textContent=routeText(candidate)+'　'+r.url+
    (ready.length?'　配信中 '+ready.length+'件':'　接続成功・配信待ち')+(r.management==='own-window'?'　専用画面':'');
  $('discover').textContent='一覧を更新';
  const firstPair=r.control&&kind==='strata'&&r.remote&&!r.paired;
  $('firstPair').hidden=!firstPair;
  $('inlineDigits').textContent='';
  $('acceptDigits').hidden=true;
  $('fetchDigits').disabled=false;
  $('control').hidden=!r.control||firstPair;
  $('control').textContent=kind==='strata'&&r.remote?(r.paired?'詳細設定':'Strata Model Switch を登録'):'モデルの詳細管理';
  $('use').disabled=true;$('use').textContent='このモデルを使う';
  list.replaceChildren(new Option(ready.length+stored.length?'使うモデルを選んでください':'選択できるモデルはありません',''));
  for(const id of ready){
    const tag=ollama?(r.running.includes(id)?'読み込み済み · ':'保存済み · '):
      lm||kind==='strata'?'読み込み済み · ':'';
    list.add(new Option(tag+labelModel(id,r.instances?.[id]||id),id));
  }
  for(const id of stored){
    const opt=new Option('未読込 · '+labelModel(id),id);
    opt.dataset.load='true';list.add(opt);
  }
  $('releaseSelected').hidden=true;
  list.disabled=list.options.length<2;
  count.textContent=ollama?'保存済み '+ready.length+'件　読み込み済み '+r.running.length+'件':
    lm||kind==='strata'?'読み込み済み '+ready.length+'件'+(r.available?'　未読込 '+stored.length+'件':''):ready.length+'件';
  const picks=Array.from(list.options).filter(o=>o.value&&info.recommended.aliases.includes(
    o.dataset.load?o.value:r.instances?.[o.value]||o.value));
  $('pickDefault').hidden=picks.length!==1||!!(picks[0]?.dataset.load&&r.busy);
  const last=savedChoice(r.remote,kind);
  if(selection?.protocol===kind&&selection.url===r.url){
    const using=ready.includes(selection.model)&&(!info.previous?.modelKey||
      (r.instances?.[selection.model]||selection.model)===info.previous.modelKey);
    $('activeModel').textContent=(using?'会話の選択　':'前の選択（現在の一覧にありません）　')+routeText(selection)+'　'+selection.model;
  }
  if(last?.model&&(last.address?last.address===r.address:last.url===r.url||(!last.url&&r.registered))){
    const key=last.modelKey||(last===selection?info.previous?.modelKey:null)||last.model;
    const matches=ready.filter(id=>(r.instances?.[id]||id)===key);
    const id=matches.includes(last.model)?last.model:matches.length===1?matches[0]:stored.includes(key)?key:'';
    if(id){
      list.value=id;modelChanged();
      $('modelDetail').textContent=(last===selection?'会話の選択':'前回の選択')+'　'+key;
    }else $('modelDetail').textContent='前回の選択　'+last.model+'（現在の一覧では特定できません）';
  }
  $('pickDefault').textContent=info.recommended.label+' を選ぶ';
  $('pickDefault').onclick=()=>{list.selectedIndex=picks[0].index;modelChanged();saveChoice(list.value);list.focus()};
  if(remoteStrata()&&list.options.length===2&&!list.value){
    list.selectedIndex=1;modelChanged();
  }
  if(!ready.length&&!stored.length){
    notifyNetwork(kind==='strata'&&r.remote&&!r.paired?'読み込み済みのモデルがありません。Strata Model Switch を登録すると、別PCの保存済みモデルを操作できます。':
      '会話用モデルを取得できませんでした。'+services[kind]+' 側で会話モデルを用意してから一覧を更新してください。');
  }else if(!ready.length&&!list.value){
    $('modelDetail').textContent=r.management==='own-window'?'別PCのStrataでモデルを読み込むと配信状態が反映されます。':'未読込のモデルを選び、「読み込んで使う」を押してください。';
  }
  if(r.disconnected){selection=null;reuse=false;showHistory([]);showActive()}
}
function liveItem(target,id){
  return target?.active?.find(x=>!x.unlisted&&x.instance&&(target.protocol==='lmstudio'?x.instance:x.model)===id);
}
function modelChanged(notice=true){
  const opt=$('model').selectedOptions[0],load=!!opt?.dataset.load;
  const active=candidate?.active||[],item=liveItem(candidate,opt?.value);
  const restricted=load&&candidate?.management==='own-window';
  const blocked=load&&(restricted||candidate?.busy||(active.length&&(active.length!==1||active[0].unlisted||!active[0].instance)));
  $('releaseSelected').hidden=!item||load||candidate?.management==='own-window';
  $('releaseSelected').disabled=!!current||!!candidate?.busy;
  $('releaseSelected').title=item?item.model+' をメモリから解放します。ファイルは残ります。':'';
  $('use').disabled=!!current||!candidate||!opt?.value||!!blocked;
  if(restricted){
    $('use').textContent='配信を確認';
    $('use').disabled=!!current;
    notifyNetwork('別PCのStrataで '+opt.value+' を読み込んでください。配信が始まると、この画面に反映します。');
    return;
  }
  if(!notice)return;
  $('use').textContent=load?(active.length?'切り替えて使う':'読み込んで使う'):'このモデルを使う';
  $('modelDetail').textContent=opt?.value?(load?'保存済み　':'モデルID　')+opt.value:'';
  notifyNetwork(blocked?(candidate.busy?'サーバーが処理中です。完了後に一覧を更新してください。':
     '解放するモデルを一つずつ選んでください。'):load&&active.length?'切り替え時に解放　'+active[0].model:'');
}
$('model').onchange=()=>{modelChanged();if($('model').value)saveChoice($('model').value)};
// Only monitor the explicitly opened dialog. Never activate a model or reconnect at startup.
async function checkServing(target,manual=false){
  clearTimeout(servingTimer);
  if(!target||candidate!==target||!$('network').open||committing||target.checking)return;
  target.checking=true;
  try{
    const view=await call('control',{connection:target.connection,operation:'serving'});
    if(candidate!==target||!$('network').open||committing)return;
    const selected=$('model').value;
    if(view.models.length){
      connected({...target,...view,checking:false});
      if(view.models.includes(selected))$('model').value=selected;
      else if(view.models.length===1)$('model').value=view.models[0];
      modelChanged();
      notifyNetwork('配信を確認しました。会話モデルを選んで「このモデルを使う」を押してください。');
      return;
    }
    if(manual)notifyNetwork('共有APIは応答しています。別PCのStrataでモデルが読み込まれるのを待っています。');
  }catch(e){
    if(candidate===target)notifyNetwork(e.message);
    return;
  }finally{target.checking=false}
  if(candidate===target)servingTimer=setTimeout(()=>checkServing(target),5000);
}
async function discover(registered,again=false,automatic=false){
  if(committing)return;
  reset();
  const generation=lookup,lan=$('lan').checked,protocol=$('protocol').value;
  const prior=savedChoice(lan,protocol);
  if(prior?.model&&!remoteStrata())$('modelDetail').textContent='前回の選択　'+prior.model+'（読み込み状態は未確認）';
  const useMatchingProfile=remoteStrata();
  if(useMatchingProfile)registered=false;
  const same=again&&reuse&&selection&&info.connectionApi===2&&!useMatchingProfile;
  if(!same&&!registered&&!$('url').value.trim()){
    notifyNetwork($('registered').hidden?'サーバーのIPアドレスまたはURLを入力してください。':
      lan?'「登録済みの別PCから取得」を押すか、別PCのIPアドレスを入力してください。':'このPCのサーバーのURLを入力してください。');
    $('url').focus();return;
  }
  if(info.connectionApi!==2&&selection){
    notifyNetwork('旧版のサーバーが動いています。接続先を変更する前に、Standardを終了して Start.cmd から起動し直してください。');
    return;
  }
  $('registered').disabled=$('discover').disabled=true;
  $('serverResult').textContent=place(lan)+' · '+services[protocol]+' を確認中…';
  try{
    let r=await call('connect',{url:same?selection.url:$('url').value,protocol,
      key:same?'':$('key').value.trim(),saveKey:$('saveKey').checked,lan,registered,useMatchingProfile,preview:true,reuse:same?selection.connection:''});
    if(generation!==lookup){discard(r.connection);return}
    r.protocol=protocol;
    if(lan!==r.remote){discard(r.connection);throw Error('指定したPCと接続先が一致しません。')}
    fromProfile=r.registered??registered;
    if(!same)reuse=false;
    $('url').value=displayUrl(r);
    addressDrafts.set(addressSlot(),$('url').value);
    $('keyState').textContent=({saved:'保存済み',registered:'常用版の登録を使用',session:'一時使用',none:'未設定'})[r.keySource]||'';
    showEnteredKey(false);
    if(r.keySource!=='session'){$('key').value='';$('auth').open=false}
    let notice='';
    if(r.control&&(protocol==='lmstudio'||!lan||r.paired)){
      try{r=await call('control',{connection:r.connection,operation:'list'})}
      catch(e){notice='モデルの管理情報を取得できません。'+e.message}
    }
    if(generation!==lookup){discard(r.connection);return}
    connected(r);
    if(lan&&protocol==='strata'&&!r.models.length&&!automatic&&(notice||r.management==='own-window'||!r.paired)){
      const watched=candidate;
      servingTimer=setTimeout(()=>checkServing(watched),5000);
    }
    if(!automatic&&!same)saveChoice('');
    if(notice)notifyNetwork(notice);
    else if(!automatic&&!$('model').disabled&&$('network').open)$('model').focus({preventScroll:true});
  }catch(e){
    if(generation===lookup){
      $('serverResult').textContent='';
      if(/APIキー|認証|401|403/.test(e.message)){
        showEnteredKey(false);
        $('auth').open=true;$('keyState').textContent='認証を確認してください';
        if(remoteStrata()){
          notifyNetwork(/401/.test(e.message)?'認証失敗（401）。別PCのStrataで共有用APIキーを確認し、上の欄に貼り付けてください。Model Switchの登録番号とは別です。':e.message);
          return;
        }
      }
      notifyNetwork(e.message);
    }
  }finally{if(generation===lookup)$('registered').disabled=$('discover').disabled=false}
}
async function pairInline(accept){
  const target=candidate;
  if(!target||target.paired||$('firstPair').hidden)return;
  const digits=$('inlineDigits'),btn=$('acceptDigits'),fetch=$('fetchDigits');
  fetch.disabled=btn.disabled=true;
  notifyNetwork(accept?'別PCで接続元を確認してください。':'登録番号を確認中…');
  try{
    const result=await call('control',{connection:target.connection,operation:accept?'register':'preview',
      number:digits.textContent.replace(/\s/g,''),confirmed:accept});
    if(candidate!==target)return;
    if(accept){
      connected(result);
      const models=await call('control',{connection:result.connection,operation:'list'});
      if(candidate?.connection===result.connection)connected(models);
    }else{
      if(!/^\d{12}$/.test(result.number))throw Error('番号を取得できません。');
      digits.textContent=result.number.match(/.{4}/g).join(' ');
      btn.hidden=false;notifyNetwork('別PCと同じ番号なら登録してください。以前の登録は置き換わります。');
    }
  }catch(e){
    if(candidate?.connection===target.connection){btn.hidden=true;digits.textContent='';notifyNetwork(e.message)}
  }finally{fetch.disabled=btn.disabled=false}
}
$('fetchDigits').onclick=()=>pairInline(false);
$('acceptDigits').onclick=()=>pairInline(true);
$('discover').onclick=()=>discover(fromProfile,true);
$('registered').onclick=()=>discover(true);
$('url').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&!$('discover').disabled)$('discover').click()};
async function commitConnection(action){
  if(committing)return;
  committing=true;
  $('network').inert=true;$('network').setAttribute('aria-busy','true');
  try{await action()}
  catch(e){
    reset();notifyNetwork(e.message+' モデル一覧をもう一度取得してください。');
  }finally{
    committing=false;$('network').inert=false;$('network').removeAttribute('aria-busy');
    if(!$('network').open)$('text').focus();
  }
}
async function releaseOne(target,item,replacement){
  const r=await call('control',{connection:target.connection,operation:'unload',confirmed:true,
    model:item.model,instance:item.instance,revision:target.revision,replacement});
  if(r.disconnected){selection=null;reuse=false;showHistory([]);showActive()}
  return call('control',{connection:target.connection,operation:'list'});
}
$('releaseSelected').onclick=()=>{
  const t=candidate,item=liveItem(t,$('model').value);
  if(!item||current||committing)return;
  const run=()=>commitConnection(async()=>{
    $('modelDetail').textContent='解放中　'+item.model;
    const updated=await releaseOne(t,item);
    connected(updated);
    notifyNetwork('メモリから解放しました。　'+item.model);
  });
  if(selection?.url===t.url&&selection.protocol===t.protocol&&selection.model===$('model').value)return run();
  confirmAction('選択したモデルを解放しますか？',t.url+'　'+item.model+'　他の処理で使用中でないことを確認してください。','解放',run);
};
async function useModel(target,model,load){
  await commitConnection(async()=>{
    const connection=target.connection;
    if(load){
      $('use').textContent='読み込み中…';
      $('modelDetail').textContent='読み込みを確認中　'+model;
      if(target.active?.length){
        if(target.active.length!==1)throw Error('解放するモデルを選択してください。');
        $('modelDetail').textContent='切り替え中　'+target.active[0].model+' → '+model;
        target=await releaseOne(target,target.active[0],model);
        if(target.active.length||!target.available.includes(model))throw Error('モデルの状態が変わりました。');
      }
      let r;
      try{
        r=await call('control',{connection,operation:'load',model,confirmed:true,revision:target.revision});
      }catch(error){
        if(target.protocol!=='strata'||!target.remote)throw error;
        // The load consumes its revision even on failure. Refresh inventory only.
        let latest;
        try{latest=await call('control',{connection,operation:'list'})}
        catch{throw Error('別PCのモデル読み込みを確認できません。'+error.message)}
        connected(latest);
        const loaded=latest.models.includes(model);
        if(loaded||latest.available?.includes(model)){
          $('model').value=model;modelChanged();
        }
        notifyNetwork(loaded?'別PCで読み込みを確認しました。「このモデルを使う」を押してください。':
          latest.management==='owner-local'?'Strata Control　'+error.message:latest.busy?'別PCで処理中です。再度読み込まず、少し待って一覧を更新してください。':
          '別PCの一覧は取得できましたが、モデルの読み込みを確認できません。別PCのStrataで対象モデルを開き、ここで「一覧を更新」を押してください。詳細：'+error.message);
        return;
      }
      if(!r.changed||!r.models.includes(r.changed)||(target.protocol==='lmstudio'&&r.instances[r.changed]!==model))
        throw Error('読み込んだモデルとサーバーの応答を照合できません。再度読み込まず、一覧を更新してください。');
      model=r.changed;
    }
    $('use').textContent='接続を確認中…';
    const next=info.connectionApi===2?await call('activate',{connection,model}):
      {selection:{connection,model,lan:target.remote,url:target.url,protocol:target.protocol},
       ...await call('history',{connection,model})};
    info.previous=next.previous;info.routeChoices=next.routeChoices;selection=next.selection;
    showHistory(next.rows);warning('');
    $('network').close();
  });
}
$('use').onclick=()=>{
  const opt=$('model').selectedOptions[0],target=candidate;
  if(!target||!opt?.value||$('use').disabled||committing)return;
  const name=opt.value;
  if(opt.dataset.load&&target.management==='own-window')return checkServing(target,true);
  if(!opt.dataset.load){
    if(!audio.input)return useModel(target,name,false);
    return confirmAction('この接続先で会話を続けますか？',routeText(target)+'　'+target.url+'\n'+name+
      '\n切り替え後にマイクを再開します。履歴は接続先とモデルごとに分かれます。','切り替えて続ける',()=>useModel(target,name,false));
  }
  const old=target.active?.[0];
  if(!old&&target.protocol==='strata'&&target.remote&&!audio.input)return useModel(target,name,true);
  confirmAction(old?'モデルを切り替えますか？':'このモデルを読み込んで使いますか？',
    routeText(target)+'　'+target.url+'\n'+(old?'解放　'+old.model+'\n読み込み　'+name+'\n読み込みに失敗した場合も前のモデルは解放されます。':name+'\n読み込み前にサーバーの状態を再確認します。'),
    old?'切り替える':'読み込んで使う',()=>useModel(target,name,true));
};
$('disconnect').onclick=()=>commitConnection(async()=>{
  await call('disconnect',{connection:selection?.connection});
  if(audio.input)endVoice();
  selection=null;showHistory([]);warning('');$('network').close();
});
$('quickVoice').onchange=async()=>{
  const next={...settings,voice:$('quickVoice').value};
  saving=true;refresh();
  try{await call('configure',{settings:next});settings=next;apply()}
  catch(e){$('quickVoice').value=settings.voice;warning(e.message)}
  finally{saving=false;refresh()}
};
function fillVoices(select,roles=false){
  const groups=new Map();
  for(const v of info.voices){
    if(roles&&!info.characters.roles[v.id])continue;
    const group=v.gender==='female'?'女性':v.gender==='male'?'男性':'登録した声';
    if(!groups.has(group)){
      const el=document.createElement('optgroup');el.label=group;groups.set(group,el);
    }
    groups.get(group).append(new Option(v.name+(v.hint?'　'+v.hint:''),v.id));
  }
  if(!roles)select.replaceChildren();
  select.append(...groups.values());
}
function apply(){
  window.StandardEco?.sync();
  fillVoices($('quickVoice'));
  $('quickVoice').value=$('voice').value=settings.voice;
  paintedFace=null;
  DisplayPrefs.show(settings.tuning||info.tuning);
  $('name').textContent=prefs().assistantName?.trim()||info.voices.find(x=>x.id===settings.voice).name;
  document.documentElement.classList.toggle('hideSource',prefs().showSource===false);
  $('keyHint').textContent=prefs().sendKey==='ctrl'?'Ctrl + Enter で送信':'Shift + Enter で改行';
  $('demo').title='会話モデルにつながずに、'+$('name').textContent+'の声を確認';
  $('speak').checked=!!info?.tts&&settings.speech;
  $('webSearch').checked=settings.web!==false;
  $('face').parentElement.hidden=settings.avatar==='off';
  if(info.picture&&portrait.src!=='data:image/png;base64,'+info.picture)portrait.src='data:image/png;base64,'+info.picture;
  refresh();
}
function readPreferences(){
  const tuning=DisplayPrefs.read();
  return tuning&&{...settings,voice:$('voice').value,avatar:$('avatar').value,meguru:$('meguru').checked,tuning};
}
$('settings').onclick=()=>{
  ++photoRequest;$('save').disabled=false;$('readingExample').value='';
  $('voice').value=settings.voice;$('avatar').value=settings.avatar;
  $('meguru').checked=settings.meguru;$('file').value='';picture='';$('prefNote').textContent='';
  $('preview').hidden=!info.picture;
  if(info.picture)$('preview').src='data:image/png;base64,'+info.picture;
  $('custom').hidden=settings.avatar!=='custom';
  DisplayPrefs.edit(info.tuning,settings.tuning,selection);
  $('preferences').showModal();
};
$('avatar').onchange=()=>{$('custom').hidden=$('avatar').value!=='custom'};
$('file').onchange=async()=>{
  const file=$('file').files[0];if(!file)return;
  const job=++photoRequest;
  picture='';$('save').disabled=true;
  try{
    if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('画像形式を確認してください。');
    const img=await createImageBitmap(file);
    if(job!==photoRequest){img.close();return}
    const c=document.createElement('canvas');c.width=c.height=640;
    const n=Math.min(img.width,img.height);
    c.getContext('2d').drawImage(img,(img.width-n)/2,(img.height-n)/2,n,n,0,0,640,640);
    img.close();
    $('preview').src=c.toDataURL('image/png');$('preview').hidden=false;
    picture=$('preview').src.split(',')[1];$('prefNote').textContent='';
  }catch(e){
    if(job!==photoRequest)return;
    $('preview').hidden=!info.picture;if(info.picture)$('preview').src='data:image/png;base64,'+info.picture;
    $('file').value='';$('prefNote').textContent='画像を読み込めません。別の画像をお試しください。';
  }finally{if(job===photoRequest)$('save').disabled=false}
};
$('preferences').addEventListener('cancel',e=>{if(saving)e.preventDefault()});
$('preferences').addEventListener('close',()=>{++photoRequest});
$('save').onclick=async()=>{
  if(saving)return;
  stopPreview();
  const next=readPreferences();
  if(!next)return;
  const tuning=next.tuning;
  const changeInput=['echoCancellation','noiseSuppression','autoGainControl'].some(k=>tuning[k]!==prefs()[k]);
  const upload=next.avatar==='custom'?picture:'';
  saving=true;$('preferences').inert=true;
  try{
    const saved=await call('configure',{settings:next,picture:upload});
    info.previous=saved.previous;
    if(tuning.startupRoute==='off')info.routeChoices=null;
    settings=next;if(upload)info.picture=upload;
    DisplayPrefs.commit(tuning);
    apply();$('preferences').close();primeVoice(true);
    if(changeInput&&audio.input){
      try{await audio.applyInput()}catch{warning('設定を保存しました。使用中のマイクでは変更を反映できないため、次の音声会話から適用します。')}
    }
  }catch(e){$('prefNote').textContent=e.message}
  finally{saving=false;$('preferences').inert=false;refresh()}
};
$('webSearch').onchange=()=>setWebSearch($('webSearch').checked);
async function setWebSearch(enabled){
  const previous=settings;
  $('webSearch').checked=enabled;
  settings={...previous,web:enabled};saving=true;
  if(!enabled){
    window.VoiceActions?.stopWeb();
    if(current?.research&&!current.saved)cancel();
  }
  refresh();
  try{await call('configure',{settings})}
  catch(e){settings=previous;$('webSearch').checked=previous.web!==false;warning(e.message)}
  finally{saving=false;refresh();window.refreshStrataTasks?.()}
};
$('speak').onchange=async()=>{
  const next={...settings,speech:$('speak').checked};
  if(!next.speech){nod.abort();window.StrataCreate?.stopPlayer()}
  if(!next.speech&&(current?.track||current?.announcement||current?.aside)&&!current.muted){
    const r=current;
    r.muted=true;
    r.partialMs=audio.playing?Math.max(0,Math.round((audio.context.currentTime-audio.playing.start)*1000)):0;
    r.ttsController?.abort();
    if(r.ttsJob)void call('stop',{job:r.ttsJob}).catch(()=>{});
    audio.stopOutput();
    reportPlayback(r,'interrupted',r.partialMs);
    if(!r.saved)phase('返答中');
  }
  const previous=settings;settings=next;saving=true;refresh();
  try{await call('configure',{settings:next});primeVoice(true);if(next.speech)nod.warm()}
  catch(e){settings=previous;warning(e.message);$('speak').checked=!!info?.tts&&settings.speech}
  finally{saving=false;refresh()}
};
function cancel(capture=null,failed=false){
  queuedSpeech='';
  // A confirmed interruption may belong to the beginning of a longer
  // request. Keep this exact capture alive; buttons and other turns reset it.
  if(!capture||capture!==audio.input?.voice)audio.reset(audio.input);
  const run=current;current=null;
  if(run){
    clearTimeout(run.nodTimer);
    const p=run.nodding?null:audio.playing;
    if(!failed&&!run.nodding)window.VoiceActions?.bookmark(run,p);
    reportPlayback(run,failed?'failed':'interrupted',p?Math.max(0,Math.round((audio.context.currentTime-p.start)*1000)):0);
    run.controller.abort();
    for(const job of run.jobs)void call('stop',{job}).catch(()=>{});
    if(run.reply&&!run.saved){
      run.reply.textContent=(run.answer||'')+'（中止）';run.reply.parentNode.classList.add('pending');
    }
  }
  if(run?.preview)audio.pauseInput(false);
  audio.stopOutput();idle();refresh();
}
function conversationRole(t){
  if(t.characterMode!=='auto')return t.characterMode;
  return t.persona.trim()||t.systemPrompt!==info.tuning.systemPrompt?'plain':settings.voice;
}
// Acknowledgements are short local speech, never history, memories or resumable answers.
// A cold synthesis is opportunistic. Never wait for a cue to become ready during a reply.
const nod=(()=>{
  let previous=-Infinity,index=0,cache=null,preparing=null,alarm=0;
  function config(){
    const {backchannel:mode,ttsDialect,ttsTone,...rest}=prefs().detail||{};
    if(!audio.input||audio.input.paused||!settings?.speech||!info?.tts||rest.holdVoice===false||!Object.hasOwn(StrataAck.interval,mode))return;
    const t=prefs(),role=conversationRole(t);
    const dialect=ttsDialect&&ttsDialect!=='auto'?ttsDialect:({osaka:'大阪弁',hakata:'博多弁'}[role]||'');
    const text=StrataAck.phrase({ttsTone:ttsTone!==false,ttsCharacter:role},{tts:{dialect},readEnding:t.talkEnding},index);
    return {mode,text,key:JSON.stringify([text,settings.voice,role,t.talkEnding,ttsDialect,ttsTone,rest])};
  }
  function abort(){
    clearTimeout(alarm);
    const item=preparing;preparing=null;
    if(item){item.control.abort();void call('stop',{job:item.job}).catch(()=>{})}
  }
  async function prepare(){
    const c=config();
    if(!c||preparing||current||audio.input.voice||cache?.key===c.key)return;
    const item=preparing={control:new AbortController(),job:crypto.randomUUID()};
    try{
      const wav=await call('tts',{job:item.job,text:c.text,voice:settings.voice},item.control.signal);
      if(preparing===item&&c.key===config()?.key&&wav.byteLength<=192044)cache={...c,wav};
    }catch{}finally{if(preparing===item)preparing=null}
  }
  function warm(){clearTimeout(alarm);if(config())alarm=setTimeout(prepare,180)}
  function schedule(r,q){
    const c=config(),elapsed=performance.now()-previous;
    if(!c||cache?.key!==c.key||!StrataAck.eligible(q,audio.input.habit,elapsed,c.mode))return;
    const delay=c.mode==='before'?175:StrataDuplex.cueDelay(q,0,elapsed<20000)+220;
    r.nodTimer=setTimeout(()=>{
      if(r!==current||r.muted||r.signal.aborted||r.answer||r.segment||audio.playing||audio.input?.voice||
          c.key!==config()?.key||c.key!==cache?.key)return;
      const wav=cache.wav;index++;previous=performance.now();r.nodding=true;
      r.nod=audio.play(wav,c.text,r.ttsController.signal,r.rate,r.volume).catch(()=>{}).finally(()=>{r.nodding=false});
    },delay);
  }
  return {warm,schedule,abort};
})();
function endVoice(){endPrime();nod.abort();window.VoiceActions?.reset(false);window.StrataCreate?.stopPlayer();audio.end();cancel()}
$('stop').onclick=cancel;
$('mic').onclick=async()=>{
  if(audio.input){endVoice();return}
  if(!selection){network();return}
  opening=true;refresh();warning('');
  try{await audio.listen();primeVoice(true);nod.warm()}
  catch(e){warning('マイクを開始できません。ブラウザーの許可と入力機器を確認してください。')}
  finally{opening=false;refresh()}
};
function begin(demo){
  if(current)cancel();
  const controller=new AbortController();
  const ttsController=new AbortController();
  controller.signal.addEventListener('abort',()=>ttsController.abort(),{once:true});
  const r=current={controller,signal:controller.signal,ttsController,answer:'',jobs:new Set(),demo};
  warning('');refresh();return r;
}
async function prepareSpeech(text,r){
  if(current!==r||r.muted||r.signal.aborted)return;
  if(r.research){
    if(r.sourceFooter)return;
    if(StandardSkills.sourceHeading(text)){r.sourceFooter=true;return}
    text=StandardSkills.spokenSearch(text);
    if(!/[\p{L}\p{N}]/u.test(text))return
  }
  if(!audio.playing)phase('声を準備中');
  const job=crypto.randomUUID();r.jobs.add(job);
  r.ttsJob=job;
  try{
    const wav=await call('tts',{text,voice:r.preview?.voice??r.voice??settings.voice,previewStyle:r.preview?.style,job},r.ttsController.signal);
    return {wav,text}
  }finally{
    r.jobs.delete(job);r.ttsJob=null;
  }
}
async function playSpeech(prepared,r,started){
  if(!prepared)return;
  if(r.nod)await r.nod;
  if(current!==r||r.muted||r.ttsController.signal.aborted)return;
  phase('話しています');
  await audio.play(prepared.wav,prepared.text,r.ttsController.signal,r.preview?.rate??r.rate,r.preview?.volume??r.volume,0,started);
}
async function speak(text,r){
  await playSpeech(await prepareSpeech(text,r),r)
}
function finish(r){
  clearTimeout(r.nodTimer);
  if(current===r){
    current=null;if(r.preview)audio.pauseInput(false);idle();refresh();
    nod.warm();
    const queued=queuedSpeech;queuedSpeech='';
    if(queued&&selection===r.selection&&audio.input&&!audio.input.paused){
      interim('');void send(queued,true);
    }
  }
}
function stopPreview(){if(current?.preview)cancel()}
$('preferences').addEventListener('close',stopPreview);
for(const id of ['voice','ttsRate','talkEnding','characterMode','ttsTone','ttsDialect'])$(id).addEventListener('input',stopPreview);
$('preferences').addEventListener('endpreview',stopPreview);
$('restoreTuning').addEventListener('click',stopPreview);
async function demo(preview,example=false){
  if(current?.preview){stopPreview();return}
  const sentence=example?$('readingExample').value.trim():'';
  if(example&&!sentence){$('prefNote').textContent='試しに読む文を入力してください。';$('readingExample').focus();return}
  if(example&&!DisplayPrefs.checkVocabulary())return;
  const r=begin(true);
  if(preview){
    audio.pauseInput(true);
    r.preview={voice:$('voice').value,rate:$('ttsRate').valueAsNumber,volume:$('volume').valueAsNumber,
      style:{ttsTone:$('ttsTone').checked,ttsDialect:$('ttsDialect').value,characterMode:$('characterMode').value}};
    if(example)Object.assign(r.preview.style,{ttsReadingMode:$('ttsReadingMode').value,
      readingContext:$('readingContext').checked,readingNumbers:$('readingNumbers').checked,readingTech:$('readingTech').checked,
      pronunciations:$('pronunciations').value,userName:$('userName').value,
      userReading:$('userReading').value,skipLinks:$('skipLinks').checked,voiceTerms:$('voiceTerms').value,useTerms:$('useTerms').checked});
    $('prefNote').textContent='';refresh();
  }
  const c=info.characters,t=settings.tuning||info.tuning;
  const role=conversationRole(t);
  const sample=preview?(sentence||$('characterHint').dataset.sample):DisplayPrefs.speechLabel(c,role,t.talkEnding,t.detail).sample;
  try{await audio.ready();await speak(sample||'こんにちは。今日もよろしくお願いします。',r)}
  catch(e){if(current===r){if(preview)$('prefNote').textContent=e.message;else warning(e.message)}}
  finally{finish(r)}
}
let studyTimer;
async function updateStudy(start=false){
  clearTimeout(studyTimer);$('studyStart').disabled=true;
  try{
    const result=await call('study',{operation:start?'start':'status',stage:$('studyStage').value,confirmed:start});
    $('studyOutput').textContent=result.ready?result.message:'推奨4B・学習用Pythonが必要です。準備方法は docs/llm/OUTPUT_LORA.md を参照してください。';
    $('studyStart').disabled=!result.ready||result.phase==='working';
    if(result.phase==='working'&&$('preferences').open&&!$('panelStudy').hidden)studyTimer=setTimeout(()=>updateStudy(),3000);
  }catch(e){$('studyOutput').textContent=e.message;$('studyStart').disabled=false}
}
$('preferences').addEventListener('readstudy',()=>void updateStudy());
$('studyStart').onclick=()=>{if(confirm('このPCのCPUを使って学習を開始しますか？ 終了まで時間がかかります。'))void updateStudy(true)};
$('speakerAdd').onclick=async()=>{
  const file=$('speakerFile').files[0],name=$('speakerName').value.trim();
  if(!name||!file||file.size>20000000||!$('speakerRights').checked){$('prefNote').textContent='表示名、WAVと利用許可を確認してください。';return}
  $('speakerAdd').disabled=true;$('prefNote').textContent='声の特徴を抽出中…';
  try{
    const data=await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result.split(',')[1]);r.onerror=no;r.readAsDataURL(file)});
    const v=await call('register-voice',{name,wav:data,consent:true});
    info.voices.push(v);fillVoices($('quickVoice'));$('quickVoice').value=settings.voice;fillVoices($('voice'));$('voice').value=v.id;
    $('speakerFile').value='';$('speakerName').value='';$('speakerRights').checked=false;$('registerVoice').open=false;
    $('prefNote').textContent='声を登録しました。試聴して「保存」で切り替えられます。';
  }catch(e){$('prefNote').textContent=e.message}finally{$('speakerAdd').disabled=false}
};
$('demo').onclick=()=>demo(false);
$('testVoice').onclick=()=>demo(true);
$('testReading').onclick=()=>demo(true,true);
$('readingExample').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$('testReading').click()}};
let pictures=[],readingImage=false;
function drawAttachments(){
  $('attachments').replaceChildren(...pictures.map((src,i)=>{
    const b=document.createElement('button'),img=new Image();
    img.src=src;img.alt='添付画像 '+(i+1);b.append(img,' ×');b.title='この画像を外す';
    b.onclick=()=>{pictures=pictures.filter(x=>x!==src);drawAttachments()};return b;
  }));
  $('attachments').hidden=!pictures.length;refresh();
}
async function addPictures(files){
  if(files.some(f=>!f.type.startsWith('image/'))){
    if(pictures.length)return warning('添付済みの画像を送信するか外してから、文書・音声を選んでください。');
    try{await window.openDocuments(files)}catch(e){warning(e.message)}return
  }
  if(readingImage)return;
  readingImage=true;
  try{
    const pending=[];
    if(pictures.length+files.length>4)throw Error('一度に添付できる画像は4枚までです。');
    for(const f of files){
      if(!['image/png','image/jpeg','image/webp'].includes(f.type))throw Error('PNG・JPEG・WebPを選んでください。');
      const bitmap=await createImageBitmap(f),c=document.createElement('canvas');
      const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
      c.width=Math.max(1,Math.round(bitmap.width*scale));c.height=Math.max(1,Math.round(bitmap.height*scale));
      const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);
      ctx.drawImage(bitmap,0,0,c.width,c.height);bitmap.close();pending.push(c.toDataURL('image/jpeg',.92));
    }
    pictures.push(...pending);drawAttachments();warning('');
  }catch(e){warning(e.message)}finally{readingImage=false}
}
$('attachImage').onclick=()=>$('pickImages').click();
$('pickImages').onchange=e=>{void addPictures([...e.target.files]);e.target.value=''};
$('text').onpaste=e=>{if(e.clipboardData.files.length){e.preventDefault();void addPictures([...e.clipboardData.files])}};
$('composer').ondragover=e=>e.preventDefault();
$('composer').ondrop=e=>{e.preventDefault();void addPictures([...e.dataTransfer.files])};
function offerInputRecovery(reply,question,origin){
  if(!reply?.isConnected||!question||origin!==selection)return;
  const button=document.createElement('button');
  button.type='button';button.className='restoreInput';
  button.textContent='質問を入力欄に戻す';
  button.title='内容を確認してから、必要に応じて送り直せます。自動では送信しません。';
  button.onclick=()=>{
    if(!button.isConnected||selection!==origin)return;
    if($('text').value||pictures.length||readingImage){
      warning('入力中の文章や画像があります。入力欄を空にしてから戻してください。');
      return;
    }
    const field=$('text');
    field.value=question;field.dispatchEvent(new Event('input',{bubbles:true}));
    button.remove();warning('');field.focus();
  };
  reply.parentNode.append(button);
  if($('latest').hidden)followLog();
}
async function send(text,spoken=false,images=[]){
  window.StandardEco?.cancelAside();
  if(!selection){network();return}
  const origin=selection;
  let action;
  try{action=await VoiceActions.handle(text,spoken,images)}
  catch(e){if(e.name!=='AbortError')warning(e.message);return}
  if(!action||origin!==selection)return;
  images=action.images;
  window.StrataCreate?.stopPlayer();
  const r=begin(false);r.question=text;r.attached=images.length>0;
  r.voice=settings.voice;r.rate=prefs().ttsRate;r.volume=prefs().volume;
  const stream=prefs().readMode==='stream'||(prefs().readMode==='voice'&&audio.input);
  r.track=!!settings.speech&&!!info.tts;
  r.selection=selection;r.completed=0;
  const job=crypto.randomUUID();r.jobs.add(job);
  const bubble=message('user',text);
  for(const src of images){const img=new Image();img.className='attachedPhoto';img.alt='解析用画像';img.tabIndex=0;img.setAttribute('role','button');img.setAttribute('aria-haspopup','dialog');img.title='クリックで拡大';img.src=src;bubble.before(img)}
  r.reply=message('assistant','…');
  refresh();phase('考えています');
  let pending='',done=false,offset=0,nextSpeechAt=0;
  const active=()=>current===r&&!r.failed&&!r.muted&&!r.signal.aborted;
  const queue=new SpeechQueue(active,e=>{
    r.failed=true;r.ttsController.abort();
    if(r.ttsJob)void call('stop',{job:r.ttsJob}).catch(()=>{});
    warning(e.message)
  });
  function enqueue(segment){
    offset+=segment.length;
    if(!r.track||r.muted)return;
    const end=offset,voiced=/[\p{L}\p{N}]/u.test(segment);
    queue.add(()=>voiced?prepareSpeech(segment,r):null,async(prepared,advance)=>{
      if(prepared){
        r.segment={start:end-segment.length,end};
        const tempo=spoken?audio.input?.habit?.tempo||1:1;
        if(spoken)r.cadence=StrataDuplex.sentenceRate('','',tempo,r.cadence);
        const pace=StrataFlow.phrasing(prepared.text,'',r.cadence,tempo);
        if(spoken)r.rate=Math.min(1.4,Math.max(.75,prefs().ttsRate*pace.rate));
        // Pause after the previous sentence. Any synthesis still in progress
        // counts towards that pause, including late-arriving streamed text.
        const gap=nextSpeechAt-performance.now();
        if(gap>0)await new Promise(resolve=>setTimeout(resolve,gap));
        await playSpeech(prepared,r,advance);
        nextSpeechAt=performance.now()+pace.pause;
      }
      if(active())r.completed=end;
    });
  }
  function flush(all=false){
    if(!all&&!stream)return;
    while(pending){
      const end=pending.search(/[。！？!?\n]/u);
      if(!all&&end<0&&pending.length<110)return;
      const length=end>=0&&end<110?end+1:Math.min(110,pending.length);
      enqueue(pending.slice(0,length));pending=pending.slice(length);
    }
  }
  try{
    await deliveryQueue;
    if(settings.speech)await audio.ready();
    if(current!==r)return;
    if(action.replay&&!(await VoiceActions.rejoin(r,action))){
      if(current===r)r.reply.textContent='読み上げを中断しました。';
      return
    }
    if(current!==r)return;
    const scope=contextRows();
    const quoted=!action.literal&&prefs().contextMode==='auto'&&StrataDuplex.recallQuestion(text)?
      StrataDuplex.recallExcerpts([...scope,{role:'user',content:text}],text):[];
    const evidence=scope.flatMap((m,i)=>m.role==='user'&&quoted.includes(m.content.normalize('NFKC').trim())?[i+rows.length-scope.length]:[]);
    const clock=!action.literal&&prefs().clockMode==='auto'&&StrataDuplex.clockRequest(text,known().slice(-2).map(m=>m.content).join('\n'));
    const local=action.literal?null:clock?{kind:'clock',answer:chatClock.answer(clock)}:StrataDuplex.resolveTurn(text,known());
    if(local)local.last=rows.at(-1)?.turn??null;
    else if(spoken&&r.track&&!images.length&&!action.literal&&!action.continueHint&&!action.interrupted)nod.schedule(r,text);
    const response=await call('chat',{...selection,text,evidence,job,local:action.continueHint||action.interrupted?null:local,continueHint:action.continueHint,interrupted:action.interrupted,spoken,images,permitImages:!!images.length&&!!selection.lan,track:r.track,web:settings.web===true},r.signal);
    const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer='';
    while(current===r){
      const item=await reader.read();
      if(item.done||current!==r)break;
      buffer+=item.value;
      const lines=buffer.split('\n');buffer=lines.pop();
      for(const line of lines){
        if(!line.trim())continue;
        const part=JSON.parse(line);
        if(part.error)throw Error(part.error);
        if(part.imageProgress){phase(part.imageProgress);r.reply.textContent=part.imageProgress;
          if(part.imageProgress.includes('利用できませんでした'))warning(part.imageProgress);
          continue}
        if(part.webProgress){
          VoiceActions.clearGuide();
          r.research=true;
          if(settings.web===false){cancel();return}
          phase(part.webProgress);r.reply.textContent=part.webProgress;continue
        }
        if(part.web){
          r.research=true;r.webResult=part.web;
          const links=r.researchLinks=searchReferences(part.web);
          r.reply.after(links);phase('考えています');continue
        }
        if(part.done){done=true;r.turn=part.turn;r.breakContext=part.breakContext;break}
        if(part.text){
          if(r.answer)r.reply.firstChild.appendData(part.text);
          else r.reply.textContent=part.text;
          r.answer+=part.text;
          const author=r.reply.parentNode.querySelector('b');
          if(part.source!==selection.model||images.length)r.local=true;
          if(author.title!==part.source){
            author.title=part.source;
            if(part.source?.startsWith('Strata Chat · '))author.dataset.origin=part.source.slice('Strata Chat · '.length);
          }
          pending+=part.text;flush();
          if($('latest').hidden)followLog();
        }
      }
      if(done)break;
    }
    if(current!==r)return;
    if(!done)throw Error('回答の受信が中断されました。');
    r.saved=true;r.jobs.delete(job);
    r.row={role:'assistant',content:r.answer,turn:r.turn};
    const request={role:'user',content:text};
    if(r.breakContext){request.breakContext=true;VoiceActions.clearReferences()}
    rows.push(request,r.row);rows=rows.slice(-160);
    if(r.webResult){
      VoiceActions.rememberSearch(r.webResult,r.answer);
      offerResearchSave(r.researchLinks,r.webResult,r.answer);
    }
    flush(true);await queue.done;
    if(current===r)reportPlayback(r,r.muted?'interrupted':r.failed?'failed':'complete',r.partialMs);
    await deliveryQueue;
    if(current===r)window.StandardEco?.conversation(r);
  }catch(e){
    if(current===r){
      cancel(null,true);
      if(!r.saved){
        r.reply.textContent=(r.answer||'')+'（未保存）';
        if(!r.attached)offerInputRecovery(r.reply,text,origin);
      }
      warning(e.message);
    }
  }finally{finish(r)}
}
$('text').oninput=()=>{const el=$('text');el.style.height='auto';el.style.height=el.scrollHeight+'px';refresh()};
$('text').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229&&
  (prefs().sendKey!=='ctrl'||e.ctrlKey||e.metaKey)){e.preventDefault();$('composer').requestSubmit()}};
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!e.isComposing&&e.keyCode!==229&&!document.querySelector('dialog[open]')&&current){
    e.preventDefault();cancel();
  }
});
$('composer').onsubmit=e=>{
  e.preventDefault();if(current||!info)return;
  if(readingImage)return;
  const q=$('text').value.trim()||(pictures.length?'この画像を説明してください。':'');if(!q)return;
  if(pictures.length&&selection?.vision===false)return warning('接続設定で内蔵モデルを解放し、「画像を解析する」をオンにして起動してください。');
  if(pictures.length&&selection?.lan&&!confirm(selection.url+' に画像'+pictures.length+'枚と質問を送りますか？'))return;
  if(!selection){network();return}
  $('text').value='';$('text').oninput();
  const pending=pictures;pictures=[];drawAttachments();audio.reset(audio.input);void send(q,false,pending);
};
for(const el of document.querySelectorAll('[data-close]'))el.onclick=()=>el.closest('dialog').close();
function confirmAction(title,detail,button,fn){
  $('confirmTitle').textContent=title;$('detail').textContent=detail;$('accept').textContent=button;
  $('accept').onclick=async()=>{$('confirm').close();try{await fn()}catch(e){warning(e.message)}};
  $('confirm').showModal();
}
$('clear').onclick=()=>confirmAction('この会話を消去しますか？','この会話と、ここに残した調査結果を削除します。元に戻すことはできません。','消去',async()=>{
  await call('clear',selection);showHistory([]);
});
$('quit').onclick=()=>confirmAction('アプリを終了しますか？','音声と応答を停止して、Standardのローカルサーバーを終了します。','終了',async()=>{
  endVoice();await call('quit');closed=true;
  logSize.disconnect();logView.removeEventListener('scroll',checkScroll);
  document.querySelector('main').replaceChildren('終了しました。このタブを閉じてください。');
  document.querySelector('nav').hidden=true;
});
window.addEventListener('pagehide',()=>{if(!closed)endVoice()});
async function init(){
  // init reads the local settings. Only this read-only operation can
  // be repeated automatically here. Never replay a load, chat or action.
  for(let retry=0;!info;retry++){
    try{info=await call('init')}
    catch(error){
      if(retry>=2||!(error instanceof TypeError))throw error;
      await new Promise(done=>setTimeout(done,retry?550:160));
    }
  }
  settings=info.settings;
  sessionOrigin=Number.isFinite(info.uptimeMs)?performance.now()-info.uptimeMs:0;
  fillVoices($('characterMode'),true);
  const extra=document.createElement('optgroup');extra.label='その他の話し方';
  for(const [key,role] of Object.entries(info.characters?.roles||{})){
    if(!info.voices.some(v=>v.id===key))extra.append(new Option(role.label,key));
  }
  $('characterMode').append(extra);
  for(const [key,end] of Object.entries(info.characters?.endings||{}))$('talkEnding').add(new Option(end.label,key));
  fillVoices($('voice'));
  $('recommend').textContent='Standard　'+info.recommended.label+'（'+info.recommended.variant+'）';
  for(const [title,m] of Object.entries(info.recommendations)){
    if(title==='Standard')continue;
    const line=document.createElement('p');
    line.textContent=title+'　'+m.label+' / '+m.variant;
    $('examples').append(line);
  }
  $('shortcutRow').hidden=!info.desktop;
  $('meguru').disabled=!info.optional;
  $('optional').textContent=info.optional?'挨拶だけをこのPCの小型モデルに渡します。':'追加するには、アプリを終了して 配布ZIPでは tools/Install-Meguru.cmd、ソース版では Install-Meguru.cmd を実行してください。';
  updateEngines();
  if(!info.asr||!info.tts)warning('音声は「設定」→「読み上げ」から準備できます。文字での会話はそのまま使えます。');
  apply();requestAnimationFrame(draw);
  $('openingNotice')?.remove();
  if(info.selection){
    try{
      const active=await call('activate',info.selection);
      selection=active.selection;showHistory(active.rows);
    }catch(e){warning('前の接続を確認できません。'+e.message)}
  }else if(info.previous&&prefs().startupRoute==='auto'){
    await LocalWizard.resume();
  }
}
refresh();init().catch(e=>{
  const box=$('openingNotice');
  if(box){box.querySelector('span').textContent='初期設定を読み込めませんでした。';box.classList.add('immediate')}
  warning(e.message);
});

$('environmentPanel').ontoggle=async()=>{
  if(!$('environmentPanel').open||!info)return;
  updateEngines();
  try{
    const [image,song]=await Promise.all(['image','song'].map(feature=>call('creation',{op:'switches',feature})));
    $('environment').textContent+=' 画像 '+(image.enabled?'オン':'オフ')+' ／ 音楽 '+(song.enabled?'オン':'オフ')+'（設定値）';
  }catch{$('environment').textContent+=' 追加機能の設定を確認できませんでした。'}
};
function updateEngines(){
  $('environment').textContent='Strata Chat '+info.version+' ／ 音声認識 '+(info.asr?'導入済み':'未準備')+' ／ 読み上げ '+(info.tts?'導入済み':'未準備')+' ／ 記憶DB 接続済み。内蔵モデルとGPUは「このPCだけで始める」で確認できます。画像・音楽は任意です。';
  $('engines').textContent='Strata Chat '+info.version+'\n'+info.engines.map((n,i)=>n+([info.asr,info.tts][i]?'':'　未準備')).join('\n')+'\n日本語の読み補正　'+(info.reading?'Mecari':'辞書のみ');
  $('prepareVoiceSettings').hidden=!!(info.asr&&info.tts);
}
