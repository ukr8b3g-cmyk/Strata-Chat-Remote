'use strict';
((windowSession)=>{
 const button=$('voiceTalk'),state=$('voiceTalkState'),label=button.querySelector('span');
 const lengthMenu=$('voiceLength');
 const details=$('talkDetails'),panel=$('voicePanel');
 function expandTalk(open){
  details.setAttribute('aria-expanded',String(open));
  $('talkOptions').hidden=!open;
  panel.scrollTop=0;
 }
 expandTalk(localStorage.getItem('talkDetailsOpen')==='1');
 details.onclick=()=>{
  const open=$('talkOptions').hidden;
  expandTalk(open);
  localStorage.setItem('talkDetailsOpen',open?'1':'0');
  void refreshEngine();
 };
 const entry=$('talkText'),sendText=$('talkSend'),draw=$('talkArt');
 const textHint=entry.placeholder,drawHint=draw.title;
 function armDrawing(on){
  const attached=!$('pictures').hidden;
  if(attached)on=false;
  draw.setAttribute('aria-pressed',String(on));
  draw.querySelector('span').textContent=attached?'画像を解析':on?'作成を解除':'画像作成';
  $('talkArtSettings').hidden=attached;
  draw.title=attached?'添付した画像を解析します':on?'画像作成を解除して通常の会話に戻ります':drawHint;
  draw.setAttribute('aria-label',draw.title);
  entry.placeholder=window.shareUI?.id()?'共有内容について質問…':attached?'画像について質問…':on?'描きたい内容を話すか、ここに入力…':textHint;
  sendText.textContent=on?'生成':'送信';
  artUI.syncQuick();
 }
 let draftChat;
 function updateEntry(){
  const text=entry.value.trim();
  sendText.disabled=!text&&$('pictures').hidden;
  sendText.title=opts.ctrl?'Ctrl + Enter で送信':'Enter で送信';
  $('talkUrlHint').hidden=!session||webEnabled()||!messageUrls(text).length;
 }
 function showPanel(on){
  if(on&&draftChat!==current)entry.value='';
  draftChat=current;
  armDrawing(false);
  $('talkEntry').hidden=!on;
  previewDraft();updateEntry();
  if(!on)resize();
  if(on){
   $('talkMute').before(state);
   $('talkStrip').append(button);
   $('talkTiming').prepend($('voiceLengthLabel'));
   $('count').before($('talkBackchannelLabel'),$('openShare'),$('openSong'));
   label.textContent='終了';
   button.setAttribute('aria-label','音声会話を終了');
  }else{
   $('voiceTalkRow').append($('openShare'),$('openSong'),$('talkBackchannelLabel'),$('voiceLengthLabel'),button,state);
   button.removeAttribute('aria-label');
  }
  panel.hidden=!on;
  syncEffort();
  panel.scrollTop=0;
 }
 const lengths={
  one:{hint:'ひとこと（1文、30字程度）',request:'結論だけを短い1文、30字程度で返してください。'},
  short:{hint:'短め（1〜2文、40〜50トークン目安）',request:'結論から短い1〜2文、目安は40〜50トークン。相づちや簡単な質問は一言か一文だけ。長さを無理に埋めず、必要なときだけ理由を一つ添えてください。'},
  normal:{hint:'標準（3〜4文、120字程度）',request:'要点と理由を、長くても3〜4文、合計120字程度で返してください。経緯が必要なら60〜120トークン程度を目安に、順を追って説明します。'},
  detail:{hint:'詳しく（5〜8文、250字程度）',request:'必要な理由や具体例も含め、長くても5〜8文、合計250字程度で説明してください。'},
  free:{hint:'指定なし（通常のチャットと同じ）'}
 };
 const saved=localStorage.getItem('voiceReplyLength');
 lengthMenu.value=Object.hasOwn(lengths,saved)?saved:'normal';
 function updateLength(){
  const current=lengths[lengthMenu.value];
  lengthMenu.title='音声会話の次の返答から適用 · '+current.hint;
  for(const option of lengthMenu.options)option.title=lengths[option.value].hint;
 }
 lengthMenu.onchange=()=>{localStorage.setItem('voiceReplyLength',lengthMenu.value);updateLength()};
 updateLength();
 function replyStyle(){
  const {request}=lengths[lengthMenu.value];
  const instruction=request?'音声会話用の返答です。'+request+' 耳で聞きやすい自然な話し言葉で、前置き、質問の復唱、見出し、表、長い列挙は省きます。重要な注意点は先に伝え、要点を伝えたらそこで終えます。':'';
  return {instruction,length:lengthMenu.value};
 }
 const preRollMs=480;
 function wav(parts,rate,leadingSilence=0,trailingSilence=0){
  const count=parts.reduce((n,a)=>n+a.length,leadingSilence+trailingSilence);
  const bytes=new ArrayBuffer(44+count*2),v=new DataView(bytes);
  const ascii=(off,text)=>{for(let i=0;i<text.length;i++)v.setUint8(off+i,text.charCodeAt(i))};
  ascii(0,'RIFF');v.setUint32(4,36+2*count,true);ascii(8,'WAVE');
  ascii(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
  v.setUint32(24,rate,true);v.setUint32(28,2*rate,true);v.setUint16(32,2,true);v.setUint16(34,16,true);
  ascii(36,'data');v.setUint32(40,2*count,true);
  let at=44+leadingSilence*2;
  for(let k=0;k<parts.length;k++){
   const part=parts[k];
   for(let i=0;i<part.length;i++,at+=2){
    // A Float32 times 2^15 has enough spare bits in double precision for
    // rounding in the Int16 range. Retain asymmetric PCM saturation.
    const x=part[i]*32768;
    v.setInt16(at,x<=-32768?-32768:x>=32767?32767:Math.floor(x+.5),true);
   }
  }
  return new Blob([bytes],{type:'audio/wav'});
 }
 let session=null;
 // Show the most recent microphone turn while queued, during image generation,
 // and when the answer has pushed its bubble above the visible chat.
 const heard=$('heardText');
 let heardBubble;
 const watchHeard=new IntersectionObserver(entries=>{
  for(const e of entries)if(e.target===heardBubble)heard.hidden=e.intersectionRatio>=.99;
 },{root:$('viewport'),threshold:[0,.99]});
 function showHeard(text='',interim=false){
  watchHeard.disconnect();heardBubble=null;
  heard.toggleAttribute('data-interim',interim);
  heard.setAttribute('aria-live',interim?'off':'polite');
  heard.textContent=text;heard.hidden=!text;heard.scrollTop=0;
  if(interim)heard.scrollTop=heard.scrollHeight;
 }
 function syncHeard(){
  const turn=session?.heardTurn;
  if(!turn?.message||!heard.textContent)return;
  const i=current?.messages.lastIndexOf(turn.message);
  const bubble=$('messages').children[i]?.querySelector('.text');
  if(!bubble||bubble===heardBubble)return;
  watchHeard.disconnect();heardBubble=bubble;watchHeard.observe(bubble);
 }
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const elapsed=start=>((performance.now()-start)/1000).toFixed(1)+'秒';
 const log=[];
 function trace(text){
  log.unshift(new Date().toLocaleTimeString('ja-JP')+'　'+text);
  log.length=Math.min(60,log.length);$('talkLog').textContent=log.join('\n');
 }
 // Keep numerical diagnostics only. The last session stays visible until the next start.
 let stats;
 const rounded=n=>Number.isFinite(n)?Math.round(n):null;
 function metrics(){
  const times=stats.rows.map(r=>r.firstAudioMs).sort((a,b)=>a-b),n=times.length;
  const median=n?Math.round((times[(n-1)>>1]+times[n>>1])/2):null;
  return {count:stats.total,sample:n,median,p95:n?times[Math.ceil(.95*n)-1]:null,
   last:n?{...stats.rows.at(-1)}:null,asrErrors:stats.asrErrors,failed:stats.failed,
   repeats:stats.retries,rechecks:stats.rechecks,unconfirmed:stats.unconfirmed,discarded:stats.discarded,interrupts:stats.interrupts,
   prediction:window.StrataTurn?.summary(session?.turnMetrics||stats.prediction),
   echoMs:rounded(stats.echoMs),echoes:stats.echoes,assents:stats.assents,breaks:stats.breaks,resumed:stats.resumed,nods:stats.nods,adaptedPause:session?.habit?.pauseMs||0};
 }
 function resetMetrics(){
  stats={rows:[],total:0,asrErrors:0,failed:0,retries:0,rechecks:0,unconfirmed:0,discarded:0,interrupts:0,echoMs:0,echoes:0,assents:0,breaks:0,resumed:0,nods:0};
  $('talkLatency').hidden=true;$('talkStats').textContent='';
 }
 resetMetrics();
 function renderMetrics(){
  const m=metrics(),row=m.last,lines=[];
  if(row){
   const seconds=ms=>(ms/1000).toFixed(2)+'秒';
   $('talkLatency').textContent='直近の返答 '+seconds(row.firstAudioMs);
   $('talkLatency').title='最後に声を検出してから、相づちを除いた回答の再生開始まで。詳細は設定の「音声会話の診断ログ」で確認できます。';
   $('talkLatency').hidden=false;
   lines.push('発話終了から回答の再生まで · 直近 '+m.sample+'件',
    '今回 '+seconds(row.firstAudioMs)+'　中央値 '+seconds(m.median)+'　95%点 '+seconds(m.p95),
    '送信確定 '+row.commitMs+' ms　認識 '+(row.asrMs??'—')+' ms　先読み '+row.leadMs+' ms',
    '回答の最初の文字 '+(row.firstTextMs??'—')+' ms　音声準備 '+(row.synthesisMs??'—')+' ms',
    '途中認識 '+row.previews+'回　声の高さ '+(row.hz?row.hz+' Hz':'判定なし')+'　話速の目安 '+row.pace+'倍',
    '思考 '+({none:'オフ',low:'軽め',medium:'標準',high:'深め'}[row.effort]||'—')+'　Web '+(row.web?'使用':'なし')+'　入力の音割れ候補 '+row.clippedPct+'%');
  }
  lines.push('回り込み抑制 '+m.echoMs+' ms　相づちを検出 '+m.assents+'回　中断 '+m.interrupts+'回',
   '短い声の再確認 '+m.rechecks+'回　聞き取れず保留 '+m.unconfirmed+'回　認識失敗 '+m.asrErrors+'回',
   '再生の再試行 '+m.repeats+'回　再生失敗 '+m.failed+'回　音声の途切れ候補 '+m.breaks+'回',
   'うなずき '+m.nods+'回　中断からの続き '+m.resumed+'回　話し終わりの調整 '+(m.adaptedPause>0?'+':'')+m.adaptedPause+' ms',
   '先読み破棄 '+m.discarded+'回。各処理は一部重なります。音声と発言内容は診断に保存しません。');
  const v=m.prediction;
  if(v)lines.push('MaAI '+v.frames+'回　予測時間の95%点 '+(v.frameP95??'—')+' ms　受け渡し込み '+(v.availableP95??'—')+' ms',
   '延長 '+v.shortHolds+'回（候補 '+v.wouldHold+'回）　相づちの見送り '+v.silent+'回（候補 '+v.wouldSilence+'回）',
   '予測の再同期 '+v.gaps+'回　未処理 '+v.dropped+'件　期限切れ '+v.stale+'件　操作によるリセット '+v.resets+'回　休止 '+v.failed+'回');
  if(v?.restarts)lines.push('予測の再準備 '+v.restarts+'回　自動復帰 '+v.recovered+'回');
  $('talkStats').textContent=lines.join('\n');
 }
 function firstAudio(s,out){
  const t=out.input;
  if(!t||out.diagnosed||out.cancelled||out.song||out.proactive||s!==session)return;
  out.diagnosed=true;
  const now=performance.now();
  const row={firstAudioMs:rounded(now-t.end),commitMs:rounded(t.commit-t.end),asrMs:rounded(out.asr),
   firstTextMs:rounded(out.start+out.firstText-t.end),synthesisMs:rounded(now-out.ttsStart),
   previews:t.previews,windows:t.windows||0,partialMs:rounded(t.partialAt-t.start),leadMs:rounded(out.savedLead||0),
   hz:t.sound?.hz||0,pace:+(t.tempo||1).toFixed(2),span:t.sound?.span||0,
   web:!!out.web,effort:out.effort||'',clippedPct:+(100*(t.clipped||0)/Math.max(1,t.samples||0)).toFixed(2)};
  stats.rows.push(row);if(stats.rows.length>50)stats.rows.shift();
  stats.total++;renderMetrics();
 }
 const adaptive=()=>opts.talkPace==='auto'&&typeof StrataDuplex!=='undefined';
 const acoustic=()=>adaptive()||opts.talkMode==='duplex'&&typeof StrataDuplex!=='undefined';
 function adaptControls(){
  $('talkIntelligence').hidden=!adaptive();
  $('voiceLookahead').value=opts.voiceLookahead;
  $('lookaheadHelp').textContent=opts.voiceLookahead==='connected'?'確定前の発言と会話の文脈も、選択中のモデルに送ります。':
   opts.voiceLookahead==='off'?'発言の確定後に回答を生成します。':'確定前の発言は、このPC内だけで処理します。';
 }
 $('voiceLookahead').onchange=()=>{
  opts.voiceLookahead=$('voiceLookahead').value;
  if(session)cancelAhead(session);
  adaptControls();apply();
 };
 // Retrieval runs independently from 'job'. The model is claimed only at a
 // quiet turn boundary. The server attaches its own sources exactly once.
 const target=()=>[config?.endpoint,config?.host,config?.port,$('model').value];
 const workPick=$('talkWork'),editRow=$('talkWorkEdit'),editTerm=$('talkWorkTerm');
 const selectedWork=s=>s?.work.items().find(w=>w.number===Number(workPick.value));
 function endEdit(s){
  if(s)s.editing=null;
  editRow.hidden=true;editTerm.value='';
 }
 function researchStatus(s){
  if(s!==session)return;
  const list=s.work.items(),panel=$('talkResearch');
  if(s.editing&&!s.work.current(s.editing))endEdit(s);
  const selected=selectedWork(s)||list[0];
  // Keep the open menu and keyboard focus in place during status updates.
  for(const [i,w] of list.entries()){
   if(!workPick.options[i])workPick.add(new Option());
   const o=workPick.options[i],title=StrataJobs.label(w)+'　'+w.display;
   if(o.text!==title)o.text=title;
   o.value=String(w.number);o.title=title;
  }
  workPick.length=list.length;
  workPick.hidden=list.length<2;
  workPick.value=selected?String(selected.number):'';
  panel.hidden=!selected;
  const ready=list.filter(w=>w.state==='ready').length;
  const label=list.length>1?'作業 '+list.length+'件'+(ready?'　完了 '+ready+'件':''):selected?StrataJobs.label(selected):'';
  if($('talkResearchLabel').textContent!==label)$('talkResearchLabel').textContent=label;
  $('talkResearchTopic').textContent=selected?.display||'';
  $('talkResearchTopic').title=selected?.display||'';
  $('talkResearchTopic').hidden=list.length>1;
  $('talkWorkChange').hidden=!selected||!!selected.url;
  $('talkResearchCancel').textContent=selected?.kind==='web'?'調査を中止':'作業を中止';
  $('talkWorkCancelAll').hidden=list.length<2;
 }
 function validJob(s,w){
  return s===session&&s.work.current(w)&&w.topic===voiceTopic&&
   (!w.chat||current?.id===w.chat)&&target().every((v,i)=>v===w.target[i])&&!window.shareUI?.id()&&
   (w.kind==='web'?w.epoch===webEpoch&&webEnabled()&&(!w.loop||opts.webLoop):opts.eco&&ecoUI.validSearch(w));
 }
 function abandon(s,select=()=>true){
  if(!s)return;
  for(const w of s.work.items())if(select(w))s.work.close(w,'cancelled');
  s.queue=s.queue.filter(t=>!t.lookup||s.work.current(t.lookup));
  if(!s.work.size)clearTimeout(s.lookTimer);
  researchStatus(s);
 }
 function beginWork(s,request,prior){
  const w=s.work.begin({...request,topic:voiceTopic,chat:current?.id||null,target:target()},prior);
  if(!w)return;
  w.controller.signal.addEventListener('abort',()=>{
   if(w.kind==='web')void api('voice-lookup-stop',{job:w.id}).catch(()=>{});
   if(s===session&&s.output?.lookup===w&&w.state!=='complete'&&!s.output.cancelled){
    // Do not offer an abandoned answer as a continuation.
    s.output.point=null;s.resumeNote=null;
    cut(s);configure();
   }
  },{once:true});
  researchStatus(s);
  return w;
 }
 function deliver(s){
  clearTimeout(s.lookTimer);
  if(s!==session||!s.work.size)return;
  const size=s.work.size;
  for(const w of s.work.items())if(!validJob(s,w))s.work.close(w,'cancelled');
  if(size!==s.work.size)researchStatus(s);
  if(!s.work.size)return;
  if(available()&&!speech&&!job&&!mediaBusy&&!switching&&!changingServer&&!s.recognizing&&
     !s.manualPause&&!entry.value.trim()&&!s.pieces.length&&!s.ahead&&!s.editing&&!document.querySelector('dialog[open]')){
   const w=s.work.claim();
   if(w){
    clearTimeout(w.expiry);researchStatus(s);
    // respond() takes ownership synchronously. A second completion cannot
    // claim this work, even if the first lookup was started much earlier.
    s.queue.push({text:w.question,images:[],allowWeb:w.kind==='web',epoch:w.epoch,loop:w.loop,max:w.max,lookup:w});
    void respond(s);
   }
  }
  if(s.work.items().some(w=>w.state==='ready'))s.lookTimer=setTimeout(()=>deliver(s),180);
 }
 function readyWork(s,w,expires){
  if(!s.work.ready(w))return;
  researchStatus(s);
  if(expires>0)w.expiry=setTimeout(()=>{
   if(!s.work.current(w)||w.state!=='ready')return;
   s.work.close(w,'expired');researchStatus(s);notice(w.number+'番の調査結果は期限が切れました。',true);
  },expires);
 }
 function launchLocal(s,local,prior){
  if(!opts.eco||!window.ecoUI||window.shareUI?.id()){
   notice('メモやファイル名を探すには、画面共有を終了して「Eco」をオンにしてください。Webには送りません。');return;
  }
  const w=beginWork(s,{kind:local.kind,term:local.term,display:local.term,question:'',
   status:local.kind==='notes'?'メモを検索中':'ファイル名を検索中'},prior);
  if(!w)return;
  void ecoUI.searchLocal(w).then(result=>{
   if(!validJob(s,w))return s.work.close(w,'cancelled');
   w.result=result;readyWork(s,w);
  }).catch(error=>{
   if(s.work.current(w))notice('このPCでの検索　'+message(error));
   s.work.close(w,'failed');
  }).finally(()=>{researchStatus(s);deliver(s)});
 }
 function launchLookup(s,next,prior){
  if(!adaptive()||next.draw||next.shareId||next.images?.length||next.resumeFrom||next.lookup||next.song||
     !next.allowWeb||!webEnabled()||next.epoch!==webEpoch||!config?.saved||!$('model').value||
     memoryUI.once()||pendingTopic(current)||opts.eco&&!ecoRules.needsWeb(next.text))return false;
  if(StrataFlow.voiceDirective(next.text))return false;
  const q=next.text,explicit=StrataFlow.wantsResearch(q);
  if(!explicit&&(!opts.parallelSearch||!/(?:検索して|調べて|調査して|リサーチして|ウェブで|ネットで|Webで|速報|ニュース|天気|予報|為替|最新)/i.test(q)))return false;
  const scope=webScope(q),user=callName(opts);
  if(scope==='none'||!voiceWebNeeded(q)||user&&q.includes(user)||chatClock.parse(q,'')||
     window.songUI?.intent(q)||localWebOnly(q)||autoSkipped)return false;
  const urls=messageUrls(q);
  if(urls.some(u=>skippedUrls.has(u))||urls.some(u=>/\.(?:png|jpe?g|webp|gif|bmp|avif)(?:$|[?#])/i.test(u)))return false;
  const permit=webPermission(),loop=!!(permit.loop&&next.loop);
  const max=loop?Math.min(permit.max,next.max??permit.max):1;
  if(urls.length>max)return false;
  const term=urls.length?'':automaticSearch(StrataFlow.topic(q)).replace(/[?？。！!、,\s]+$/,'').trim();
  if(!urls.length&&(!term||term.length>180||scope==='urls_only'||!q.includes(term)))return false;
  const w=beginWork(s,{kind:'web',question:q,display:term||urls[0],url:!!urls.length,
   scope,loop,max,epoch:next.epoch,status:loop?'調査中 · 会話できます':'検索中 · 会話できます'},prior);
  if(!w)return false;
  void (async()=>{
   try{
    const request=await post('voice-lookup',{job:w.id,target:w.target,chat:w.chat,question:q,term,urls,allowWeb:true,scope,loop,max},w.controller.signal);
    let done;
    await stream(request,e=>{
     if(!validJob(s,w))return false;
     if(e.agentProgress){
      w.status=(e.agentProgress.phase==='fetch'?'本文を確認中':e.agentProgress.phase==='review'?'出典を確認中':'検索中')+' · 会話できます';
      researchStatus(s);
     }
     if(e.error)throw Error(e.error);
     if(e.done)done=e;
    });
    if(!validJob(s,w))return s.work.close(w,'cancelled');
    if(!done)throw Error('結果を取得できませんでした。');
    readyWork(s,w,done.validForMs);
   }catch(error){
    if(validJob(s,w))notice('並行調査　'+message(error));
    s.work.close(w,'failed');
   }finally{researchStatus(s);deliver(s)}
  })();
  return true;
 }
 function changeWork(s,w,term){
  if(!validJob(s,w)||w.url)return;
  const value=term.trim();
  if(w.kind!=='web'){
   if(value)launchLocal(s,{term:value,kind:w.kind},w);
   return;
  }
  const text=value+'を裏で調べておいて。';
  if(!value||messageUrls(value).length||!launchLookup(s,{text,...webPermission(),loop:w.loop,max:w.max},w)){
   s.work.close(w,'cancelled');researchStatus(s);
   notice('以前の調査を中止しました。新しい調査には検索可能な公開情報を指定してください。');
  }
 }
 function handleWork(s,op){
  if(op.summary){
   notice(op.summary,true);
   // Read counts only when there is a quiet gap. Do not interrupt an answer.
   if(available()&&!job&&!speech)void guideLine(op.summary,{...opts,guide:true}).catch(()=>{});
  }else if(op.notice)notice(op.notice,true);
  else if(op.all){abandon(s);notice('すべての作業を中止しました。',true)}
  else if(op.stop){
   abandon(s,w=>w===op.w);
   notice(op.w.number+'番の作業を中止しました。',true);
  }else if(op.review){
   if(s.editing||!validJob(s,op.w))return;
   workPick.value=String(op.w.number);
   $('talkWorkChange').click();editTerm.value=op.term;editTerm.select();
   notice('調査を変更するには「再検索して」と言うか、「Webで再検索」を押してください。「戻る」で元の調査を続けます。',true);
  }else changeWork(s,op.w,op.term);
 }
 workPick.onchange=()=>{if(session){endEdit(session);researchStatus(session)}};
 $('talkResearchCancel').onclick=()=>{
  const w=selectedWork(session);if(w)handleWork(session,{w,stop:true});
 };
 $('talkWorkCancelAll').onclick=()=>{if(session)handleWork(session,{all:true})};
 $('talkWorkChange').onclick=()=>{
  const w=selectedWork(session);if(!w||w.url)return;
  session.editing=w;editRow.hidden=false;
  editTerm.value=w.display;editTerm.focus();editTerm.select();
  $('talkWorkApply').textContent=w.kind==='web'?'Webで再検索':'このPCで再検索';
 };
 $('talkWorkApply').onclick=()=>{
  const s=session,w=s?.editing,term=editTerm.value.trim();
  if(!term){editTerm.focus();return}
  if(!w||!s.work.current(w))return;
  endEdit(s);changeWork(s,w,term);entry.focus();deliver(s);
 };
 $('talkWorkUndo').onclick=()=>{if(session){endEdit(session);entry.focus();deliver(session)}};
 editTerm.onkeydown=e=>{
  if(e.isComposing||e.keyCode===229)return;
  if(e.key==='Enter'||e.key==='Escape'){
   e.preventDefault();e.stopPropagation();
   if(!e.repeat)$(e.key==='Enter'?'talkWorkApply':'talkWorkUndo').click();
  }
 };
 $('parallelSearch').onchange=()=>{
  opts.parallelSearch=$('parallelSearch').checked;
  if(!opts.parallelSearch)abandon(session,w=>w.kind==='web');
  apply();
 };
 // One action, with a reversible snapshot of the affected preferences only.
 // Keep model, persona, dictionary, mic, Web, archive and sharing choices intact.
 const naturalSettings={talkPace:'auto',talkMode:'duplex',voiceReason:'auto',meguru:true,
  backchannel:'natural',earlySpeech:true,holdVoice:true,voiceLookahead:'local',parallelSearch:true,
  autoEmotion:true,emotionLevel:'natural',actingLevel:'natural',petEmotion:true};
 const presetButton=$('talkNatural'),presetNote=$('talkNaturalNote'),undoKey='priorVoicePreferencesV1';
 function undoable(){
  try{
   const previous=JSON.parse(localStorage.getItem(undoKey));
   if(previous&&Object.keys(naturalSettings).every(k=>Object.hasOwn(previous,k)&&
      typeof previous[k]===typeof naturalSettings[k]))return previous;
  }catch{}
 }
 function presetDisplay(){
  const matches=Object.entries(naturalSettings).every(([k,v])=>opts[k]===v);
  presetButton.setAttribute('aria-pressed',String(matches));
  $('talkUndo').hidden=!undoable();
  $('parallelSearch').checked=!!opts.parallelSearch;
  presetNote.textContent=matches?'適用中':'';
 }
 function usePreset(saved){
  if(session)cancelAhead(session);
  if(saved){
   for(const [key,value] of Object.entries(naturalSettings))if(opts[key]===value)opts[key]=saved[key];
   localStorage.removeItem(undoKey);
   if(!opts.parallelSearch)abandon(session,w=>w.kind==='web');
  }else{
   const prior=undoable()||{};
   for(const key of Object.keys(naturalSettings))if(!(key in prior)||opts[key]!==naturalSettings[key])prior[key]=opts[key]??defaults[key];
   localStorage.setItem(undoKey,JSON.stringify(prior));
   Object.assign(opts,naturalSettings);
  }
  adaptControls();apply();presetDisplay();
  if(session){keep(session);configure()}
  presetNote.textContent=saved?'元に戻しました':'適用しました';
 }
 presetButton.onclick=()=>usePreset();
 $('talkUndo').onclick=()=>{const saved=undoable();if(saved)usePreset(saved)};
 presetDisplay();
 function syncPet(){
  const phase=!session?'':session.muted?'muted':session.frames&&button.dataset.phase==='listening'?'hearing':button.dataset.phase||'listening';
  companion.voice(session,button.dataset.phase);
  const listening=phase==='hearing'||phase==='waiting'&&session?.frames;
  const face=listening?session.inputTurn?.face:phase==='speaking'?session?.output?.face:'';
  avatar.state(phase,opts.petEmotion?face||'':'');
 }
 function show(s,text,phase){
  if(s!==session)return;
  if(s.muted)text='ミュート中 · '+text;
  state.textContent=text;state.hidden=!text;button.dataset.phase=phase;syncPet();
 }
 function keep(s){
  if(s!==session)return;
  const enabled=!!s&&opts.holdVoice&&(opts.ttsEngine.startsWith('cpu_')||!s.low);
  if(s&&s.lastHold!==undefined&&(enabled?s.lastHold&&Date.now()-s.lastHold<15000:!s.lastHold))return;
  if(s)s.lastHold=enabled?Date.now():0;
  fetch('/conversation',{method:'POST',headers:{'Content-Type':'application/json','X-Session':windowSession},
   body:JSON.stringify({active:enabled}),keepalive:true}).then(r=>r.arrayBuffer()).catch(()=>{});
 }
 const cpuASR=engine=>engine==='haas15_q4'||engine==='haas15_q8';
 function warmASR(s){
  const engine=opts.voiceEngine;
  if(s!==session||!s.stream||s.muted||!opts.holdVoice||s.warmingASR)return;
  if(!cpuASR(engine)&&engine!=='haas15_q8_gpu')return;
  if(s.warmEngine===engine&&performance.now()-s.lastASR<30000)return;
  s.warmEngine=engine;s.lastASR=performance.now();
  s.warmingASR=api('asr-warm',{engine}).catch(()=>{}).finally(()=>{s.warmingASR=null;if(session===s)companion.update()});
 }
 // Session-only clips. Never queue speculative synthesis behind a real response.
 const ackInterval=StrataAck.interval;
 const maxAckSeconds=1.5;
 function settledBoundary(q,o){return StrataAck.boundary(q,StrataDuplex.endpoint(q,o),o)}
 function ackPhrase(o,v,n){return StrataAck.phrase(o,v,n,endings)}
 function ackSpec(o,n,cue=null){
  if(!Object.hasOwn(ackInterval,o.backchannel)||!o.holdVoice)return;
  const v=voiceProfile(o),id=o.ttsTone?o.ttsCharacter:'';
  const text=cue?.line||ackPhrase(o,v,n);
  const args={engine:o.ttsEngine,...v.tts,text,delivery:'',acting_event:'',manual:false,preview:false,low_memory:!!o.lowMemory};
  return {key:JSON.stringify([id,o.backchannel,v.readEnding,args,cue?.type]),args,motion:'nod',meguru:cue?.line};
 }
 function cancelWarm(s){
  clearTimeout(s.ackTimer);
  const active=s.ackWarm;
  if(!active)return;
  s.ackWarm=null;
  active.controller.abort();
  const stop=stoppingSpeech=api('tts-stop',{job:active.id}).catch(()=>{});
  stop.then(()=>{if(stoppingSpeech===stop)stoppingSpeech=null});
 }
 function idleAck(s){
  const neutral=ackSpec(opts,s.ackCount||0);
  // Six slots including the ordinary acknowledgement. Retire an old
  // voice/intent before prewarming so the queue cannot evict itself.
  const wanted=neutral?[neutral]:[];
  if(opts.meguru&&neutral){
   for(const cue of meguruUI.voiceCues(opts,s.preferredCue)){
    if(wanted.length===6)break;
    wanted.push(ackSpec(opts,0,cue));
   }
  }
  const spec=wanted.find(x=>!s.ackCache?.has(x.key));
  if(!spec||s.low||s.preparing||!config.tts){cancelWarm(s);return}
  if(s.ackWarm?.key===spec.key)return;
  cancelWarm(s);
  if(s.ackCache?.has(spec.key))return;
  s.ackTimer=setTimeout(async()=>{
   s.ackTimer=null;
   if(session!==s||s.output||s.frames||s.partial||s.recognizing||s.queue.length||speech||job||s.muted||s.voiced||stoppingSpeech)return;
   const active=s.ackWarm={key:spec.key,id:crypto.randomUUID(),controller:new AbortController()};
   try{
    const args={...spec.args,job:active.id};
    if(args.engine==='auto')args.engine=(await api('tts-choice',{})).engine;
    if(s.ackWarm!==active)return;
    const chunks=[];
    const reply=await post('tts',args,active.controller.signal);
    await stream(reply,e=>{
     if(!e.wav||s.ackWarm!==active)return;
     const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(e.wav):Uint8Array.from(atob(e.wav),c=>c.charCodeAt(0));
     chunks.push({bytes});
    });
    if(s.ackWarm!==active||!chunks.length)return;
    const line=args.mode==='direct'&&chunks.length===1?args.text:'';
    for(const c of chunks){
     c.bytes=speechLevel.cueBytes(c.bytes,line);
     c.lips=avatar.envelope(c.bytes);
    }
    const cache=s.ackCache??=new Map();
    if(cache.size>=6){
     const old=Array.from(cache.keys()).find(k=>!wanted.some(v=>v.key===k));
     if(old===undefined)return;
     cache.delete(old);
    }
    // Lip envelopes sample every 40 ms. Skip long clips, including at slow playback rates.
    const seconds=chunks.reduce((total,c)=>total+c.lips.length/25,0);
    cache.set(spec.key,seconds>0&&seconds<=maxAckSeconds?{chunks,motion:spec.motion,seconds,meguru:spec.meguru}:null);
   }catch{ /* The first spoken block can still include the cue. */ }
   finally{if(s.ackWarm===active){s.ackWarm=null;if(opts.meguru&&s.ackCache?.has(spec.key))idleAck(s)}}
  },450);
 }
 function canAck(s,o){
  const out=s.output;
  return s===session&&out&&!out.cancelled&&!out.cuePlayed&&!s.muted&&!s.queue.length&&
   Object.hasOwn(ackInterval,o.backchannel)&&opts.backchannel===o.backchannel&&
   (!adaptive()||StrataFlow.cue(out.question,s.habit,StrataDuplex.attitude(out.question),performance.now()-(s.lastAck??-Infinity),'answer')==='voice')&&
   performance.now()-(s.lastAck??-Infinity)>=ackInterval[o.backchannel]&&
   !['care','serious','sad','warm'].includes(acting.detect(out.question,'',o))&&
   !/死に|苦し|緊急|助けて|痛い|黙って|(?:相づち|相槌|あいづち)(?:は|を)?(?:なし|不要|やめ)|結論だけ|回答だけ|そのまま読|復唱/.test(out.question);
 }
 function countAck(s,line){
  if(s.output)s.output.audibleAck=true;
  if(line){if(s.output)s.output.miniCue=line;meguruUI.remember(line)}
  s.ackCount=(s.ackCount||0)+1;s.lastAck=performance.now();
 }
 function expectsReply(){
  const last=current?.messages?.at(-1);
  return last?.role==='assistant'&&(StrataDuplex.requestsAnswer(last.content)||
     /(?:教えて|聞かせて|選んで|挙げて|お知らせ|答えて|言って)(?:ください|下さい|ね|くださいね)?$/u.test(StrataDuplex.clean(last.content)));
 }
 function turnAdvice(s,decision,text=''){
  if(!s.turn||!adaptive()||s.muted||s.output?.song||s.hold||s.manualPause||
     s.inputTurn?.overlap||s.inputTurn?.impact||performance.now()-s.lastEcho<360)return 0;
  if(decision&&expectsReply())return 0;
  const pair=window.StrataTurn.snapshot(s),extra=StrataDuplex.turnAdvice(pair,decision,false,text);
  if(!extra)return 0;
  const m=s.turnMetrics;
  if(decision)m.wouldHold++;else m.wouldSilence++;
  if(pair.mode!=='assist')return 0;
  if(decision)m.shortHolds++;else m.silent++;
  return extra;
 }
 function listenNod(s,input){
  if(!input||!opts.petEmotion||opts.reactions==='off'||opts.voicePet==='off'||opts.liveMotion==='off'||
     document.hidden||matchMedia('(prefers-reduced-motion: reduce)').matches||s.muted||
     performance.now()-(s.lastNod??-Infinity)<1700||performance.now()-(s.lastAck??-Infinity)<1500)return;
  if(companion.react('nod')){stats.nods++;s.lastNod=performance.now()}
 }
 // In a pause inside a long story, use only short clips that are already in RAM.
 function socialCue(s,o,type){
  if(!type||!opts.meguru||!o.meguru)return;
  const preferred=meguruUI.voiceType(type);
  if(preferred&&preferred!=='tired')s.preferredCue=preferred;
  return meguruUI.voiceCue(o,type);
 }
 function listenCue(s,text){
  const input=s.inputTurn;
  if(!input||input.cue||StrataAck.quietReply(text)||s.output||s.queue.length||s.muted||s.hold||s.recognizing||s.low||!s.ackCache||
     !opts.holdVoice||opts.backchannel==='off'||speech||job||s.recorded-s.quiet<1900||s.quiet<530||
     performance.now()-(s.lastAck??-Infinity)<7000||s.muted||!$('pictures').hidden||window.shareUI?.id()||
     /(?:病気|事故|悲し|亡く|死|困っ|怖い|つらい|辛い|苦し|緊急|助け|痛い|黙って|相[槌づ]|あいづち|結論だけ|回答だけ|そのまま|検索|予約|止めて|描いて|入力中|考え中|ダメ|失敗|残念|のに|なくて|じゃない)/.test(text))return;
  if(adaptive()&&StrataFlow.cue(text,s.habit,StrataDuplex.attitude(text),performance.now()-(s.lastAck??-Infinity),'listening')!=='voice')return;
  const kind=opts.meguru&&window.StrataSocial?.during(text);
  const cue=socialCue(s,opts,kind);
  let spec=ackSpec(opts,s.ackCount||0,cue||null);
  let item=s.ackCache.get(spec?.key);
  if(cue&&(!item||item.seconds/opts.ttsRate>1.25)){
   spec=ackSpec(opts,s.ackCount||0);
   item=s.ackCache.get(spec?.key);
  }
  if(!item||item.seconds/opts.ttsRate>1.25)return;
  if(turnAdvice(s,null)){listenNod(s,input);return}
  input.cue=true;
  input.cueText=spec.args.text;
  trace(item.meguru?'Meguru · 話の途中で相づち':'話の途中で相づち');
  void readAnswer({currentTarget:document.createElement('button')},-3,spec.args.text,
   {...opts,guide:true,backchannelClip:item,miniCue:item.meguru},s);
 }
 function preferNod(text,streak,since){
  if(/(?:一言|ひと言|一語|単語|数字|名前)(?:だけで|で)(?:答え|教え|言っ|お願い)|(?:場所|曜日|人数|時間|色|それ)だけ(?:を|で)?(?:教え|聞かせ|言っ|答え|お願い)/u.test(text))return true;
  return streak>=2&&since<24000;
 }
 function acknowledge(s,o,signal){
  if(!canAck(s,o)||StrataAck.quietReply(s.output?.question))return;
  const out=s.output,n=s.ackCount||0,profile=voiceProfile(o),spec=ackSpec(o,n);
  const play=()=>{
   clearTimeout(out.ackWait);
   if(signal.aborted||s.output!==out||!canAck(s,o)||out.guide||speech||
      s.hold||s.frames||s.recognizing||job?.voiceOwner!==s)return;
   const type=o.meguru&&opts.meguru&&!job.researching&&meguruUI.kind(out.question);
   const cue=socialCue(s,o,type);
   const extra=cue&&spec&&s.ackCache?.get(ackSpec(o,n,cue).key);
   const cached=extra&&extra.seconds/o.ttsRate<=maxAckSeconds?extra:s.ackCache?.get(spec?.key);
   const clip=cached&&cached.seconds/o.ttsRate<=maxAckSeconds?cached:null;
   // Natural cues only fill a gap. Never start cold synthesis ahead of the answer.
   if(o.backchannel==='natural'&&(!clip||out.firstText||out.ttsStart))return;
   // Count actual playback, not scheduled clips that a fast answer cancelled.
   if(o.backchannel==='natural'&&!job.researching&&preferNod(out.question,s.ackStreak,performance.now()-s.lastAck)){
    listenNod(s,out.input);return;
   }
   if(turnAdvice(s,null)){listenNod(s,out.input);return;}
   const generated=clip?.meguru||(!spec&&cue?.line);
   out.guide=readAnswer({currentTarget:document.createElement('button')},-3,generated||ackPhrase(o,profile,n),
    {...o,guide:true,backchannelClip:clip,miniCue:generated,lowMemory:!!s.low},s);
  };
  out.playCue=play;
  if(job.researching&&o.loopGuide!=='off'){
   out.ackWait=setTimeout(play,650);return;
  }
  if(o.backchannel==='before')play();
  else{
   // Let a quick reply stand on its own. Keep a prompt acknowledgement
   // for a story, but leave more room for a direct or repeated question.
   const now=performance.now(),recent=now-(s.lastAck??-Infinity)<12000;
   const delay=adaptive()?StrataDuplex.cueDelay(out.question,now-(out.input?.end??now),recent):350;
   out.ackWait=setTimeout(play,delay);
  }
 }
 function prepareVoice(){
  const s=session;
  if(!s?.stream||s.output||s.preparing)return;
  const args={engine:opts.ttsEngine,...voiceProfile(opts).tts};
  const key=JSON.stringify([args.engine,args.speaker,args.reference,args.seed,args.mode,args.gender,args.preset,args.custom,args.anchor_style]);
  if(!opts.holdVoice){
   cancelWarm(s);
   s.voiceKey='';keep(s);void refreshEngine();
   if(s.checkedEngine!==args.engine&&!args.engine.startsWith('cpu_')){
    void desk.measure().then(r=>{if(s===session&&args.engine===opts.ttsEngine&&!opts.holdVoice)s.low=r.free<5000});
   }
   s.checkedEngine=args.engine;return;
  }
  s.checkedEngine=null;
  if(s.voiceKey===key){if(opts.backchannel!=='off'||s.ackWarm||s.ackTimer)idleAck(s);return}
  cancelWarm(s);
  s.voiceKey=key;s.preparing=true;s.low=false;
  keep(s);
  const started=performance.now(),name=engineNames[args.engine];
  trace(name+'の先読み開始');
  companion.update();
  const ready=api('tts-prepare',args);
  jaReading.warm(opts);
  void refreshEngine();
  ready.then(result=>{
   if(s!==session)return;
   s.low=!!result.low;
   if(s.low)keep(s);
   trace(result.ready?name+'の先読み完了 '+elapsed(started):s.low?'GPUの空きが少ないため先読みを見送りました':'音声エンジンは処理中です');
  }).catch(()=>{if(s===session)trace('先読みできませんでした。返答時に再試行します')})
  .finally(()=>{s.preparing=false;if(s===session){companion.update();void refreshEngine();prepareVoice()}});
 }
 function configure(){
  const s=session;if(!s)return;
  if(s.boundary&&!validProbe(s,s.boundary)||s.preview&&!validProbe(s,s.preview)){
   cancelPreview(s);cancelAhead(s);
  }
  if(s.duck&&opts.talkMode!=='duplex'){
   if(s.output&&s.frames&&songCommands())holdAnswer(s);else unduck(s);
  }
  if(!acoustic())clearReference(s);
  adaptControls();
  warmASR(s);
  const controls=s.output?.song&&!s.hold;
  const listen=(!controls||songCommands())&&!s.muted&&(!s.recognizing||!s.manualCommit)&&(!s.output||s.output.proactive||opts.talkMode!=='wait');
  if(!listen)clearSongInput(s);
  s.listening=listen;
  s.stream?.getAudioTracks().forEach(track=>track.enabled=listen);
  window.StrataTurn?.sync(s);
  $('talkCommit').disabled=controls?!songReady(s.songInput):s.recognizing||(!s.frames&&!s.partial);
  if(!s.output&&!s.recognizing&&!s.frames)show(s,s.partial?'続きをどうぞ':'聞き取り中','listening');
  if(s.output&&!s.frames&&!s.recognizing){
   if(s.manualPause){show(s,'一時停止中 · 「続けて」で再開','paused');return}
   const pending=s.queue.length?' · 予約 '+s.queue.length+'件':'';
   show(s,s.output.stage+(listen?(controls?' · 停止指示のみ':' · 聞き取り中'):' · マイク停止')+pending,s.output.played?'speaking':'preparing');
  }
 }
 function resume(s){
  unduck(s);
  if(s.manualPause)return;
  window.songUI?.resume(s);
  if(s.hold)holdResearch(s,false);
  s.hold=false;
  if(speech?.voiceOwner===s&&speech.held){
   const task=speech;task.held=false;
   if(task.playing)task.audio.play().catch(()=>{if(speech===task&&!task.held)endSpeech(task,true,'error')});
   else playNext(task);
  }
 }
 function clearFrames(s){
  cancelTrial(s);
  cancelPreview(s);
  clearSongInput(s);
  Object.assign(s,{before:[],beforeMs:0,voiced:0,breakMs:0,quiet:0,recorded:0,frames:null,tried:false,zeros:0});
 }
 function discard(s){
  window.StrataTurn?.reset(s);
  cancelAhead(s);unduck(s);s.inputTurn=null;s.thinking=false;
  s.pitchBuffer=null;
  clearTimeout(s.timer);s.timer=null;s.partial='';s.pieces=[];s.asr?.abort();s.asrMs=undefined;
  s.epoch++;s.recognizing=false;clearFrames(s);$('talkDraft').textContent='';
  s.heardTurn=null;showHeard();
 }
 function markPlayback(s){
  if(s!==session||s.output?.song||!adaptive()||!s.output?.point||pendingTopic(current)||window.shareUI?.id())return;
  const state=StrataFlow.bookmark(s.output);
  if(state&&current?.messages.includes(state.index)){
   s.resumeNote={state,chat:current.id,topic:voiceTopic};
  }
 }
 function continuation(s,text){
  const b=s.resumeNote;
  if(!b||!adaptive()||!StrataFlow.wantsMore(text)||!current||b.chat!==current.id||b.topic!==voiceTopic||
    pendingTopic(current)||opts.contextMode==='off'||!opts.contextRefs||opts.turns===0||window.shareUI?.id())return;
  const latest=topic.select([...current.messages,{role:'user',content:text}],opts).history;
  if(!latest.includes(b.state.index)||latest.slice(latest.indexOf(b.state.index)+1).some(m=>m.role==='user'&&/忘れ|消して|記憶しな|内緒|秘密|別の話|話題を変|話を変/.test(m.content)))return;
  const result=StrataFlow.resume(text,b.state);
  if(result){s.resumeNote=null;stats.resumed++}
  return result;
 }
 function cut(s){
  if(!s.output?.lookup||s.work.current(s.output.lookup))markPlayback(s);
  unduck(s);cancelAhead(s);
  if(s.output&&!s.output.cancelled)stats.interrupts++;
  avatar.afterSpeech('');
  window.meguruGuide?.stop();s.voiceLink=null;
  window.songUI?.stop(s);
  s.manualPause=false;
  if(s.output){s.output.cancelled=true;s.output.narration?.close()}
  if(job?.voiceOwner===s)cancelTask(job);
  if(speech?.voiceOwner===s)endSpeech();
  s.hold=false;
 }
 function releaseMicBuffer(node){
  node.onprocessorerror=null;
  node.port.onmessage=null;
  node.port.postMessage('release');
  node.port.close();
  node.disconnect();
}
 function stop(reason='',explicit=false){
  const s=session;if(!s)return;
  abandon(s);endEdit(s);window.shareUI?.stop();
  stats.prediction=s.turnMetrics;
  window.StrataTurn?.close(s);
  clearReference(s);cancelWarm(s);session=null;s.windowWatch?.abort();syncPet();discard(s);cut(s);keep(null);
  clearInterval(s.watch);
  if(s.node)releaseMicBuffer(s.node);
  s.source?.disconnect();s.stream?.getTracks().forEach(track=>track.stop());
  s.context?.close().catch(()=>{});
  showPanel(false);
  button.setAttribute('aria-pressed','false');button.dataset.phase='';
  label.textContent='音声会話';state.textContent=reason;state.hidden=!reason;
  if(!mediaBusy&&!job)$('mic').disabled=false;
  trace('会話終了');renderMetrics();
  conversationReport.finish(s,explicit);window.memoryUI?.schedule(4000);
  if(explicit)companion.goodbye();
 }
 function onTrackEnd(s){
  if(session===s)stop('マイクが切断されました。接続後に音声会話を再開してください。');
 }
 function recover(s,reason){
  if(session!==s)return;
  trace(reason);configure();show(s,reason+' · 聞き取りを再開','recovery');
 }
 async function respond(s){
  if(s!==session||s.output||!s.queue.length||s.frames||s.recognizing||s.partial)return;
  const next=s.queue.shift(),out={stage:'回答を生成中'};
  if(launchLookup(s,next)){
   if(next.ahead)void next.ahead.cancel();
   configure();if(s.queue.length)void respond(s);return;
  }
  if(next.lookup&&!validJob(s,next.lookup)){s.work.close(next.lookup,'cancelled');researchStatus(s);void respond(s);return}
  out.lookup=next.lookup;
  cancelWarm(s);s.output=out;configure();keep(s);
  const start=performance.now();
  Object.assign(out,{start,question:next.text,asr:next.asr,input:next.inputTurn});
  if(next.inputTurn?.cue){out.cuePlayed=true;out.miniCue=next.inputTurn.cueText}
  try{
   if(next.song){await next.song(s);return}
   if(next.lookup&&next.lookup.kind!=='web'){
    const line=ecoUI.finishSearch(next.lookup);
    if(line&&!s.muted&&validJob(s,next.lookup)){
     out.stage='検索結果をお知らせします';configure();
     await readAnswer({currentTarget:document.createElement('button')},-5,line,{...opts,guide:true},s);
    }
    return;
   }
   // Don't wait on a known-offline LAN before a local greeting.
   const miniNow=opts.meguru&&!$('model').value&&!next.draw&&!next.images?.length&&meguruUI.kind(next.text);
   const clockNow=!next.draw&&!next.images?.length&&chatClock.parse(next.text,current?.messages.slice(-2).map(m=>m.content).join('\n'));
   if(s.reconnect&&config.saved&&!miniNow&&!clockNow&&!StrataFlow.voiceDirective(next.text)){
    try{
     const data=await api('verify',{model:$('model').value});
     if(s!==session||out.cancelled)return;
     setModels(data);s.reconnect=false;
     if(opts.meguru)status(data.model?'接続済み':'モデル未読込',!!data.model);
    }catch(error){
     if(!opts.meguru||s!==session||out.cancelled)throw error;
     status('未接続');$('model').replaceChildren();displayModel();
    }
   }
   // Resolve once when the queued turn starts. The text prompt and its audio must agree.
   const voiceSettings={...opts},style=replyStyle(),profile=voiceProfile(voiceSettings);
   // Character-specific transient state belongs to this session, not SQLite.
   if(s.lastCharacter!==voiceSettings.ttsCharacter){
    s.voiceLink=null;s.lastAct=null;s.lastCharacter=voiceSettings.ttsCharacter;
   }
   // Only while a real follow-up is waiting for the LLM. Never delay sending the question.
   if(voiceSettings.voiceContinuity==='linked'&&s.voiceLink&&s.voiceLink.chat===current?.id
      &&s.voiceLink.topic===voiceTopic&&s.voiceLink.character===s.lastCharacter&&!s.muted&&!next.draw){
    void api('tts-prime',{continuity:s.voiceLink.id}).catch(()=>{});
   }
   const spokenText=text=>acting.spokenLine(spokenProse(text),profile,next.text);
   const onText=()=>{out.firstText??=performance.now()-start};
   const onUserMessage=message=>{if(s.heardTurn===next)next.message=message};
   if(job?.autoShare&&next.shareId)await window.shareUI?.pauseAnalysis();
   if(s.abortPreview)await s.abortPreview;
   if(s!==session||out.cancelled)return;
   const answer=await send(false,{text:next.text,images:next.images,draw:next.draw,owner:s,style,voiceSettings,permission:next,onText,onUserMessage,ahead:next.ahead,resumeFrom:next.resumeFrom});
   out.llm=performance.now()-start;
   trace('回答生成 '+elapsed(start));
   if(s!==session||out.cancelled)return;
   if(answer?.artNotice){
    s.chat=current;
    if(answer.content&&!s.muted){
     out.stage='結果をお知らせします';configure();
     await readAnswer({currentTarget:document.createElement('button')},-2,spokenText(answer.content),{...voiceSettings,guide:true},s);
    }
    return;
   }
   if(!answer?.content?.trim()){
    s.reconnect=true;
    recover(s,'回答を取得できません。次の発話で再接続します');return;
   }
   s.chat=current;
   if(out.narration?.playback){
    const result=await out.narration.playback;
    if(result!=='error'||out.cancelled||s!==session)return;
    if(out.narration.started||out.played){
     recover(s,'続きの再生ができません。回答は画面で確認できます');return;
    }
   }
   const spoken=spokenText(answer.content);
   if(!spoken)return;
   for(let attempt=0;attempt<2;attempt++){
    if(s!==session||out.cancelled)return;
    const index=current.messages.indexOf(answer);
    const control=$('messages').children[index]?.querySelector('[data-read-answer]');
    if(!control)throw Error('回答がありません');
    out.stage=attempt?'音声を再試行中':'音声を準備中';configure();
    out.ttsStart=performance.now();
    const result=await readAnswer({currentTarget:control},index,spoken,{...voiceSettings,ttsRate:opts.ttsRate,lowMemory:(!voiceSettings.ttsEngine.startsWith('cpu_')&&s.low)||attempt>0},s);
    if(s!==session||out.cancelled||result==='ended'||result==='stopped')return;
    if(attempt===0&&!out.played){
     stats.retries++;
     trace('音声生成を再試行');await pause(800);
    }else{stats.failed++;recover(s,'再生できません。回答は画面で確認できます');return}
   }
  }catch{
   if(s===session&&!out.cancelled){s.reconnect=true;recover(s,'接続を確認してください')}
  }finally{
   if(next.lookup){s.work.close(next.lookup,out.cancelled?'cancelled':'complete');researchStatus(s)}
   if(next.ahead){
    if(!next.ahead.used)void next.ahead.cancel();
    if(out.previewFailed)stats.discarded++;
    delete next.ahead;
   }
   clearTimeout(out.ackWait);out.narration?.close();
   if(out.narration&&speech?.voiceOwner===s)endSpeech();
   if(session===s&&s.output===out){
    if(out.song){
     clearSongInput(s);
     s.songTail=performance.now()+320;
     s.manualPause=false;s.hold=false;
    }
    if(!out.cancelled&&out.input&&!out.song)
     s.ackStreak=out.audibleAck||out.input.cue?(s.ackStreak||0)+1:0;
    s.output=null;configure();prepareVoice();
    if(opts.memoryMode==='auto')window.memoryUI?.schedule(350);
    if(!s.frames&&!s.recognizing&&!s.partial)void respond(s);
   }
  }
 }
 // Typed questions follow the same voice settings and response policy as microphone turns.
 entry.oninput=updateEntry;
 entry.onkeydown=e=>{
  if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229&&!e.shiftKey&&(!opts.ctrl||e.ctrlKey)){
   e.preventDefault();if(!e.repeat)sendText.click();
  }
 };
 draw.onclick=()=>{
  if(!session)return;
  if(!$('pictures').hidden)return sendEntry();
  const on=draw.getAttribute('aria-pressed')!=='true';
  armDrawing(on);
  if(on&&entry.value.trim())return sendEntry();
  entry.focus();
 };
 sendText.onclick=sendEntry;
 function sendEntry(){
  const s=session,text=entry.value.trim()||(!$('pictures').hidden?'この画像の内容を説明してください。':'');
  if(!$('pictures').hidden&&!$('visionHelp').hidden){$('visionSetup').click();return}
  if(!s||!text)return;
  if(current!==s.chat||(!s.output&&(job&&!job.autoShare||mediaBusy||switching||changingServer))){
   notice('処理が終わってからもう一度送信してください。');return;
  }
  // A typed correction replaces any still-pending recognition, including its timer.
  discard(s);s.partial=text;entry.value='';updateEntry();
  submit(s,true);configure();entry.focus();
 }
 function songStop(text){
  const words=String(text||'').normalize('NFKC').replace(/[\s。、，,.！!？?…]/g,'');
  return /^(?:はい|あ|もう)?(?:歌唱|歌|音楽|曲|再生|サーバー)?(?:を|は)?(?:ストッ[プブ]|すとっぷ|stop|止めて|とめて|やめて|停止|中断)(?:して|ください|下さい|ね|よ|くれる|くれ)?$/i.test(words);
 }
 // Speaker leakage must never enter the ordinary turn buffer or submit a chat.
 function songCommands(){return ['interrupt','duplex','revise'].includes(opts.talkMode)}
 function songReady(input){return !!input&&!input.probe&&!input.long&&input.voiced>=90}
 function clearSongInput(s){
  if(s.songInput?.probe)s.songInput.probe.cancelled=true;
  s.songInput=null;
 }
 const pauseCommand=/^(?:ちょっと待って|待って|一旦停止|一時停止)(?:ください)?$/;
 const requestPause=text=>pauseCommand.test(StrataDuplex.clean(text))||StrataDuplex.interruption(text,{overlap:true})==='pause';
 const requestResume=text=>/^(?:(?:続けて|つづけて)(?:ね)?|(?:再開|再生)(?:して)?)(?:ください|下さい)?ー*$/u.test(StrataDuplex.clean(text).replace(/[、,。\s]/gu,''));
 const controlBoundary=(s,text)=>s.output&&(requestPause(text)||s.manualPause&&requestResume(text));
 function checkSongControl(s){
  const input=s.songInput,out=s.output;
  if(!songReady(input)||!window.songUI?.playing(s))return;
  const probe=input.probe={song:true};
  $('talkCommit').disabled=true;
  chunk(s,input.frames,probe);
  probe.promise.then(result=>{
   if(session!==s||s.output!==out||s.songInput!==input||probe.cancelled)return;
   clearSongInput(s);
   if(!s.listening||!songCommands()||!window.songUI?.playing(s)||!result?.text)return;
   const compact=t=>t.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,'');
   const reading=t=>t.replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96)).replaceAll('止めて','とめて');
   const cmd=compact(result.text);
   if(!songStop(cmd)&&!pauseCommand.test(cmd))return;
   if(reading(compact($('songLyrics').textContent)).includes(reading(cmd)))return;
   discard(s);
   if(pauseCommand.test(cmd)){
    s.manualPause=s.hold=true;window.songUI.hold(s);
    s.songTail=performance.now()+320;configure();return;
   }
   s.queue=[];cut(s);configure();show(s,'歌を停止しました · 聞き取り中','listening');
  });
 }
 function songInput(s,samples,ms,loud){
  if(!songCommands())return;
  if(s.songInput?.probe){
   if(!loud)return;
   clearSongInput(s); // New input invalidates an earlier, unfinished command.
  }
  if(!s.songInput&&!loud)return;
  const input=s.songInput??={frames:[],duration:0,quiet:0,voiced:0};
  if(!loud&&input.quiet>=280&&opts.talkPace==='manual')return;
  input.duration+=ms;
  input.quiet=loud?0:input.quiet+ms;
  if(loud)input.voiced+=ms;
  if(input.duration>=3800){
   input.long=true;input.frames.length=0;
  }else input.frames.push(samples);
  const disabled=!songReady(input);
  if($('talkCommit').disabled!==disabled)$('talkCommit').disabled=disabled;
  if(input.quiet<280)return;
  if(input.long||input.voiced<90){clearSongInput(s);return}
  if(opts.talkPace!=='manual')checkSongControl(s);
 }
 function contextualSpeech(text,input){
  // A replacement explicitly requested in the voice dictionary wins.
  if(/東大|何日月/u.test(text)&&opts.voiceTerms&&typeof terms==='function'){
   for(const replacement of terms(opts.voiceTerms).values())
    if(/東大|何日月/u.test(replacement)&&text.includes(replacement))return text;
  }
  if(input?.variants?.length&&opts.contextMode==='auto'&&opts.contextSpeech&&opts.contextRefs&&
     opts.turns!==0&&current?.messages?.length&&!input.overlap&&opts.transcriptMode==='verbatim'){
   const rows=topic.select(current.messages,opts).history.slice(-16);
   const candidate=StrataDuplex.consistentSpelling(text,input.variants,rows);
   if(candidate!==text&&(!opts.voiceTerms||![...terms(opts.voiceTerms).values()].some(v=>text.includes(v))))text=candidate;
  }
  return StrataDuplex.spokenContext(text);
 }
 function submit(s,typed=false){
  if(s!==session||!s.partial)return;
  const drawing=draw.getAttribute('aria-pressed')==='true';
  clearTimeout(s.timer);s.timer=null;
  const spoken=typed||drawing||!$('pictures').hidden||window.shareUI?.id()?s.partial:contextualSpeech(s.partial,s.inputTurn);
  if(spoken!==s.partial)trace('音声認識 · 文脈から表記を補正');
  const inputTurn=typed?null:s.inputTurn;
  if(inputTurn)inputTurn.commit=performance.now();
  s.inputTurn=null;s.thinking=false;
  let text=spoken;s.partial='';$('talkDraft').textContent='';
  const cmd=text.replace(/[\s。！？、!?，,.…]/g,'');
  if(inputTurn&&acoustic()){
   const heardBack=inputTurn.echoHint&&StrataDuplex.echoText(spoken,inputTurn.echoText);
   inputTurn.intent=StrataDuplex.interruption(spoken,{...inputTurn,manual:s.manualCommit});
   const assent=inputTurn.intent==='ack'&&['interrupt','duplex'].includes(opts.talkMode)&&!s.manualPause;
   if(!drawing&&(assent||heardBack)){
    trace(heardBack?'再生音の回り込みを除外':'相づち · 回答を継続');
    if(heardBack)stats.echoes++;
    else{
     stats.assents++;
     if(s.output)s.output.lastAssentEnd=inputTurn.end;
    }
    cancelAhead(s);s.asrMs=undefined;showHeard();resume(s);configure();void respond(s);return;
   }
   inputTurn.sound=StrataDuplex.sound(inputTurn,s.baseline);
   if(inputTurn.n>=4){
    const {level,hz}=inputTurn.sound,b=s.baseline;
    s.baseline=b?{level:.78*b.level+.22*level,hz:.78*b.hz+.22*hz}:{level,hz};
   }
   if(adaptive()){
    s.tempo=StrataDuplex.pace(text,inputTurn,s.tempo);
    inputTurn.tempo=s.tempo;
   }
   unduck(s);
  }
  if(job?.art&&!job.song&&job.voiceOwner===s&&artUI.request(text,[])?.pending){
   resume(s);configure();notice('画像を準備しています。できあがったらここに表示します。',true);return;
  }
  if(s.editing&&!drawing&&$('pictures').hidden&&/^(?:(?:この内容で|その内容で)?再検索して|戻る|変更を取り消して)$/.test(cmd)){
   cancelAhead(s);s.asrMs=undefined;
   $(cmd.endsWith('再検索して')?'talkWorkApply':'talkWorkUndo').click();
   resume(s);configure();return;
  }
  const directive=!drawing&&$('pictures').hidden&&!window.shareUI?.id()&&StrataFlow.voiceDirective(text);
  const local=!directive&&!drawing&&$('pictures').hidden&&StrataJobs.localRequest(text);
  const change=!directive&&!drawing&&$('pictures').hidden&&StrataJobs.command(StrataDuplex.withoutFillers(text),s.work.items());
  const all=cmd==='全部止めて';
  if(local||change||s.work.size&&(all||StrataFlow.cancelResearch(text))){
   cancelAhead(s);s.asrMs=undefined;
   if(local)launchLocal(s,local);
   else if(change)handleWork(s,change);
   else if(all)abandon(s);
   else if(s.work.size===1)handleWork(s,{w:s.work.items()[0],stop:true});
   else notice('作業が複数あります。中止する作業の番号を指定してください。',true);
   if(!all){resume(s);configure();return}
  }
  if(window.shareUI?.id()&&/^(?:画面)?共有(?:を)?(?:終了|停止|やめて|止めて)(?:して)?$/.test(cmd)){window.shareUI.stop();return}
  const stopNow=/^(?:ストップ|すとっぷ|読み上げ停止|全部止めて)$/.test(cmd)||((s.output?.song||job?.song)&&songStop(cmd));
  if(s.output&&(requestPause(cmd)||inputTurn?.intent==='pause')){
   window.songUI?.hold(s);
   s.manualPause=true;s.hold=true;clearTimeout(s.output.ackWait);holdResearch(s,true);
   if(speech?.voiceOwner===s){speech.held=true;speech.audio.pause()}
   configure();return;
  }
  if(s.manualPause){
   s.manualPause=false;
   if(requestResume(cmd)){
    resume(s);configure();return;
   }
   cut(s);
  }
  const enough=/^(?:もう(?:それ(?:は|で)?|そこまで(?:で)?)?(?:いい|良い)(?:わ|よ|です|ですから)?|そこまで|中断(?:して)?|(?:読み上げを?)?(?:止めて|とめて|やめて)(?:ください)?)$/.test(cmd);
  if(stopNow||(s.output&&(enough||inputTurn?.intent==='stop'))){
   s.queue=[];s.asrMs=undefined;cut(s);configure();show(s,'中断しました · 聞き取り中','listening');return;
  }
  if(!drawing&&s.output&&/^(?:短く|簡潔に|要点だけ)(?:言って|話して|して|教えて)?$/.test(cmd)){
   text='直前の質問に一文で短く答えてください。';cut(s);
  }else if(!directive&&!drawing&&opts.talkMode==='revise'&&s.output)text='直前の依頼を次の内容で補足・訂正して回答を作り直してください。\n'+text;
  if(s.output&&songCommands())cut(s);else resume(s);
  if(!drawing&&!$('pictures').hidden&&!$('visionHelp').hidden){
   if(!entry.value)entry.value=text;
   updateEntry();show(s,'画像読み取りの設定を確認してください','listening');return;
  }
  if(adaptive()&&!drawing&&!window.shareUI?.id())StrataFlow.adapt(s.habit??={},text,inputTurn);
  const resumeFrom=!directive&&!drawing&&$('pictures').hidden?continuation(s,text):null;
  const turn={text,resumeFrom,shareId:window.shareUI?.id(),images:!drawing&&!$('pictures').hidden?draftImages().slice():[],draw:drawing,...webPermission(),asr:s.asrMs,inputTurn};
  if(s.ahead){
   if(!drawing&&!turn.shareId&&!turn.images.length&&s.ahead.text===text&&!s.output&&!s.queue.length){
    turn.ahead=s.ahead;s.ahead=null;
   }else cancelAhead(s);
  }
  if(!typed){s.heardTurn=turn;showHeard(spoken)}
  s.queue.push(turn);s.asrMs=undefined;
  if(s.output)show(s,'次の発言を予約しました','waiting');
  void respond(s);
 }
 function chunk(s,frames,trial=null){
  const epoch=s.epoch;
  const promise=s.chain.then(async()=>{
   if(session!==s||s.epoch!==epoch||trial?.cancelled)return '';
   s.asr=new AbortController();
   const start=performance.now();
   try{
    const turn={};
    // In intended mode the raw ending costs a second pass. A display-only
    // hypothesis cannot decide the pause, so request it only on real probes.
    const tail=trial?.interim&&opts.transcriptMode==='intended'?null:turn;
    const text=replaceTerms(await extract('audio',wav(frames,s.context.sampleRate,trial?.leadingSilence,trial?.trailingSilence),s.asr.signal,tail)).trim();
    if(trial?.cancelled||s.epoch!==epoch)return '';
    const ms=performance.now()-start;
    if(!trial?.song&&!trial?.interim)s.asrMs=(s.asrMs||0)+ms;
    if(!trial?.interim)trace('文字起こし '+elapsed(start));
    return {text,tail:turn.tail,ms};
   }catch(e){if(epoch===s.epoch&&!e.message.includes('声を検出できませんでした')){
    return {error:e.message.startsWith('GPU認識')?e.message:'認識に失敗したため送信しませんでした'};
   }return ''}
  });
  s.chain=promise;
  if(trial)trial.promise=promise;else s.pieces.push(promise);
 }
 function cancelTrial(s){
  if(s.trial)s.trial.cancelled=true;
  s.trial=null;
 }
 function cancelPreview(s){
  if(s.preview)s.preview.cancelled=true;
  if(s.boundary)s.boundary.cancelled=true;
  s.preview=s.boundary=null;
 }
 function cancelAhead(s){
  const draft=s.ahead;s.ahead=null;
  if(draft){
   stats.discarded++;
   const pending=s.abortPreview=draft.cancel();
   pending?.finally(()=>{if(s.abortPreview===pending)s.abortPreview=null});
  }
 }
 function startAhead(s,text){
  if(s.editing||StrataJobs.localRequest(text)||StrataJobs.command(StrataDuplex.withoutFillers(text),s.work.items()))return;
  if(StrataFlow.wantsMore(text)||StrataFlow.wantsResearch(text)||s.output||s.hold||s.muted||s.reconnect||s.ahead||s.abortPreview||s.queue.length||s.low||
     s.chat!==current||!$('pictures').hidden||draw.getAttribute('aria-pressed')==='true'||s.inputTurn?.overlap)return;
  try{
   if(!window.shareUI?.id())text=contextualSpeech(text,s.inputTurn);
   const draft=previewReply(s,text,replyStyle());
   if(draft){s.ahead=draft;draft.text=text}
  }catch{ /* Always allow matching the confirmed text through the normal path. */ }
 }
 function validProbe(s,probe){
  return session===s&&!probe.cancelled&&s.frames&&probe.epoch===s.epoch&&
   trialKey().every((x,i)=>x===probe.key[i]);
 }
 function showInterim(s,text){
  if(s.recognizing||s.muted||!s.inputTurn)return;
  const part=(s.inputTurn.prefix||'')+(text||'');
  if(!part)return;
  if(!s.partial&&!s.inputTurn.windows&&part.length<=48){
   const variants=s.inputTurn.variants??=[];
   if(variants.at(-1)!==part&&variants.length<8)variants.push(part);
  }
  s.heardTurn=null;
  if(!s.inputTurn.partialAt)s.inputTurn.partialAt=performance.now();
  showHeard(s.partial+part,true);
  listenFace(s,part,true);
 }
 function boundaryProbe(s,recheck=false,trailingSilence=0){
  const probe=s.boundary={epoch:s.epoch,key:trialKey(),recheck,trailingSilence};
  // Consecutive short interjections can start before the 480 ms pre-roll
  // refills. Zero-fill only the missing prefix, without delaying a stop or
  // reusing any sound from the previous utterance.
  const input=s.inputTurn;
  if(input?.overlap&&input.voiceMs<550&&!s.pieces.length&&cpuASR(opts.voiceEngine))
   probe.leadingSilence=input.missingLead;
  // Supply the recognizer with right context without waiting for more
  // samples. Do not alter short controls, double talk or live playback.
  if(!recheck&&input?.voiceMs>=900&&input.n>=4&&input.hz>=200&&!input.overlap&&opts.voiceEngine==='haas15_q4'&&
     opts.transcriptMode==='verbatim'&&!input.windows&&s.recorded<8000)
   probe.trailingSilence+=Math.round(.16*s.context.sampleRate);
  chunk(s,s.frames.slice(),probe);
  probe.promise.then(part=>{
   if(!validProbe(s,probe))return;
   probe.result=part||{};decideBoundary(s,probe);
  });
 }
 // Only one rolling hypothesis can be in flight. It is displayed, never submitted.
 // Use increasingly wide steps on long utterances so the recognizer stays available.
 function previewSpeech(s){
  const input=s.inputTurn;
  if(!input||s.preview||!cpuASR(opts.voiceEngine)||s.recognizing||
     s.recorded<(input.nextPreview||1550)||s.quiet||s.recorded>18500||s.output?.song)return;
  const probe=s.preview={interim:true,epoch:s.epoch,key:trialKey()};
  input.nextPreview=s.recorded+1800;
  chunk(s,s.frames.slice(),probe);
  probe.promise.then(part=>{
   if(s.preview!==probe)return;
   s.preview=null;
   if(!validProbe(s,probe)||s.boundary||s.inputTurn!==input)return;
   input.nextPreview=Math.max(input.nextPreview,s.recorded+Math.max((part?.ms||250)*4,s.recorded*.24));
   if(part?.text){input.previews++;showInterim(s,part.text)}
  });
 }
 function decideBoundary(s,probe){
  if(!validProbe(s,probe)||s.boundary!==probe||s.recognizing||!probe.result)return;
  const {text,tail}=probe.result;
  const input=s.inputTurn;
  if(!input||input.impact)return;
  // If a second short syllable follows an acknowledgement in the same
  // answer, a clipped nasal or guttural sound can be a split recognition. Give
  // that audio one more chance; never turn a fragment into a command.
  const afterAssent=input.start-s.output?.lastAssentEnd;
  const clipped=afterAssent>=0&&afterAssent<950&&input.voiceMs<360&&!StrataDuplex.isListenerWord(text)&&
   // A glottal cutoff can leave a kana fragment after a split nod.
   // Questions, corrections, genuine replies and commands always take priority.
   /^(?:[うぅんウゥン]?[んうぅむくぐンウゥムクグ][っッ]?|[んン][なぬねのナヌネノ]|[ぁ-ゖァ-ヶ]{1,2}[っッ])$/u.test(StrataDuplex.clean(text))&&
   StrataDuplex.interruption(text,input)==='turn';
  // A single clipped syllable during playback is not a new question.
  // Give the same PCM more right context once. Never infer a stop from a
  // prefix or enroll a tentative word in the chat.
  if(input.overlap&&['duplex','interrupt'].includes(opts.talkMode)&&!s.partial&&!s.pieces.length&&
     !probe.result.error&&input.voiceMs<550&&!/[?？]/.test(text||'')&&
     (clipped||/^(?:[あえうんすま]|すとっ?|ストッ?|まっ|とめ)?$/.test(StrataDuplex.clean(text)))){
   // A blank result already resumes the current answer. Only an actual
   // fragment can benefit from extending the trailing context once.
   if(!probe.recheck&&cpuASR(opts.voiceEngine)&&StrataDuplex.clean(text)){
    // A second 「うん」 can arrive before the first clipped 「う」 has
    // been decoded again. Give that local decode its usual right-hand
    // silence immediately. Actual speech still cancels the pending probe.
    const nasal=StrataDuplex.clean(text)==='う'&&!input.replying&&input.voiceMs<400;
    if(s.quiet>=585||nasal&&s.quiet>=300){
     const width=s.frames.at(-1).length;
     const extra=Math.max(0,Math.ceil((585-s.quiet)*s.context.sampleRate/1000/width))*width;
     stats.rechecks++;probe.cancelled=true;boundaryProbe(s,true,extra);
    }
    return;
   }
   stats.unconfirmed++;clearFrames(s);s.asrMs=undefined;s.inputTurn=null;
   trace('短い声を確認できず、返答を継続');showHeard();resume(s);configure();renderMetrics();void respond(s);
   return;
  }
  if(!probe.decision){
   const whole=s.partial+(input.prefix||'')+(text||'');
   const decision=probe.decision=whole?settledBoundary(whole,{tail,reply:expectsReply(),narrating:(input.windows||0)>0||s.recorded>=10500,speed:s.tempo,pauseMs:s.habit?.pauseMs,breathMs:input.breathMs,rising:input.rising,overlap:input.overlap}):{state:'uncertain',wait:950};
   if(controlBoundary(s,whole))Object.assign(decision,{state:'end',wait:315});
   input.state=decision.state;input.decodeAt=performance.now();
   showInterim(s,text);
   if(decision.state==='thinking')show(s,'考え中 · 続きをどうぞ','waiting');
   else if(decision.state==='continue')show(s,'続きをどうぞ','waiting');
   // A complete multi-window turn may use the same cancellable local
   // preview as a short question. Never preview a missing window or send
   // an extra long-form draft to a remote provider.
   const closed=config.host==='127.0.0.1'&&!s.partial&&input.windows===s.pieces.length&&
    input.decoded===input.windows&&!!text&&!probe.result.error;
   if(decision.state==='end'&&decision.wait>s.quiet+25&&(!s.pieces.length||closed))startAhead(s,whole);
  }
  const decision=probe.decision;
  if(decision.state==='continue'&&s.quiet>=530&&!input.cueChecked){
   input.cueChecked=true;listenCue(s,s.partial+(input.prefix||'')+(text||''));
  }
  // One bounded extension at the existing commit point. New speech
  // invalidates this probe. Manual commands never go through this delay.
  if(s.turn&&s.quiet>=decision.wait&&!probe.checkedTurn&&text&&!s.output&&!s.partial&&!s.pieces.length&&
     (decision.state==='uncertain'||decision.state==='continue')){
   probe.checkedTurn=true;
   const extra=turnAdvice(s,decision,text);
   if(extra){
    probe.holdUntil=decision.wait+extra;
    probe.nextCheck=decision.wait+160;
    probe.holdOwner=s.turn;
    probe.holdGeneration=s.turn.generation;
   }
  }
  if(probe.holdUntil&&s.quiet<probe.holdUntil&&s.turn?.mode==='assist'&&
     s.turn===probe.holdOwner&&probe.holdGeneration===s.turn.generation){
   if(s.quiet<probe.nextCheck)return;
   // Confirm each longer breath against fresh samples. A gap, mode change,
   // stale result or resumption of speech invalidates the remaining hold.
   const extra=StrataDuplex.turnAdvice(window.StrataTurn.snapshot(s),decision,false,text);
   if(decision.wait+extra>s.quiet){probe.nextCheck+=160;return}
  }
  if(s.quiet>=decision.wait||decision.state==='thinking'&&s.quiet>=950){
   trace('区切り '+Math.round(s.quiet)+' ms');
   void finish(s);
  }
 }
 function rollWindow(s,kept=[],duration=0){
  const input=s.inputTurn,epoch=s.epoch;
  cancelAhead(s);
  finishChunk(s);
  // Display the prefix, but commit only the ordered recognizer results.
  s.pieces.at(-1).then(part=>{
   if(session!==s||epoch!==s.epoch||s.inputTurn!==input||!part?.text||!s.frames||s.recognizing)return;
   input.prefix=(input.prefix||'')+part.text;
   if(!part.error)input.decoded=(input.decoded||0)+1;
   showInterim(s,'');
  });
  if(input){input.nextPreview=1550;input.windows=(input.windows||0)+1}
  s.frames=kept;s.recorded=duration;cancelPreview(s);
 }
 function adaptiveInput(s,ms,loud){
  if(s.boundary&&(loud||!validProbe(s,s.boundary))){
   s.boundary.cancelled=true;s.boundary=null;cancelAhead(s);
  }
  if(loud){
   if(speech?.backchannel&&speech.voiceOwner===s)endSpeech();
   sampleVoice(s,s.frames.at(-1),ms);
   if(s.duck&&(s.inputTurn?.voiceMs||0)>=610)holdAnswer(s);
   previewSpeech(s);
  }
  // Very short words are sensitive to the right-hand context in Haas.
  // Keep an extra tenth of a second for the final consonant, especially
  // for control words. The playback duck/pause itself remains immediate.
  const input=s.inputTurn;
  const firm=input?.voiceMs>=900&&!input.overlap&&!s.partial&&!s.pieces.length&&!s.preview;
  // For a clean stop, start a reversible local decode after three quiet
  // worklet blocks. Top up the recognizer's context with silence without
  // changing the source, the endpoint timer, or the stored audio.
  if(input)input.still=!loud&&s.level<.0045?(input.still||0)+ms:0;
  const fast=firm&&opts.voiceEngine==='haas15_q4'&&input.still>=60&&
   !input.impact&&s.recorded-(input.lastTrial??-1000)>430&&s.recorded<8000;
  const rightContext=cpuASR(opts.voiceEngine)?((input?.voiceMs||0)<550?250:firm?105:145):280;
  if(!s.boundary&&(s.quiet>=rightContext||fast)&&!s.recognizing){
   if(s.preview){s.preview.cancelled=true;s.preview=null}
   let pad=0;
   if(fast&&s.quiet<rightContext){
    pad=Math.ceil((rightContext-s.quiet)/ms)*s.frames.at(-1).length;
    input.lastTrial=s.recorded;
   }
   boundaryProbe(s,false,pad);
  }
  if(s.boundary?.result)decideBoundary(s,s.boundary);
  // Keep the original PCM until the boundary is classified. Closing early
  // separates a slow recognizer's unfinished phrase from its continuation.
  else if(!s.boundary&&s.quiet>=1500&&!s.recognizing)void finish(s);
  if(!s.frames)return;
  if(s.quiet>=300&&s.quiet-ms<300&&!s.boundary?.result)show(s,'区切りを確認中','waiting');
  if(loud&&button.dataset.phase==='waiting')show(s,'話しています','listening');
  // Do not start a fresh window of silence halfway through classifying
  // a pause at 20 s. A continuous utterance still has a bounded buffer.
  if(!s.recognizing&&s.recorded>=20000&&(loud||s.recorded>=25000))rollWindow(s);
 }
 function trialKey(){
  return [opts.voiceEngine,opts.transcriptMode,opts.boostTerms,opts.voiceTerms,gap(),opts.talkPace];
 }
 function finishChunk(s){
  // A pause probe contains the full utterance plus trailing quiet. Any new
  // voiced block, changed setting or session invalidates it before reuse.
  if(s.boundary&&validProbe(s,s.boundary)){
   s.pieces.push(s.boundary.promise);s.boundary=null;return;
  }
  const trial=s.trial;
  if(trial&&trial.count===s.frames.length&&trialKey().every((x,i)=>x===trial.key[i])){
   s.trial=null;s.pieces.push(trial.promise);
  }else{
   cancelTrial(s);chunk(s,s.frames);
  }
 }
 async function finish(s,manual=false){
  if(s!==session||s.recognizing)return;
  if(!s.frames&&!s.pieces.length){submit(s);return}
  const epoch=s.epoch;
  const waited=s.quiet,decision=s.boundary?.decision,input=s.inputTurn;
  if(s.frames?.length&&!s.trailing)finishChunk(s);
  const pending=s.pieces;s.pieces=[];
  // The ordered result below now owns every closed window, including a
  // continuation that arrives before the last decode has completed.
  if(input)input.prefix='';
  clearFrames(s);s.recognizing=true;s.manualCommit=manual;configure();show(s,'文字起こし中','waiting');
  const parts=(await Promise.all(pending)).filter(Boolean);
  const text=parts.map(p=>p.text).join('');
  if(session!==s||s.epoch!==epoch)return;
  s.recognizing=false;
  const reason=parts.find(p=>p.error)?.error;
  if(reason){
   stats.asrErrors++;renderMetrics();
   discard(s);resume(s);recover(s,reason);void respond(s);return;
  }
  if(/[\p{L}\p{N}]/u.test(text))s.partial+=text;
  // A new phrase may have started while the previous request was still decoding.
  if(s.frames){configure();if(s.quiet>=gap())void finish(s);return}
  if(!s.partial){s.asrMs=undefined;s.inputTurn=null;cancelAhead(s);showHeard();resume(s);configure();void respond(s);return}
  if(!manual&&adaptive()){
   const end=decision&&pending.length===1?decision:settledBoundary(s.partial,{reply:expectsReply(),tail:parts.at(-1)?.tail,narrating:(input?.windows||0)>0||pending.length>1,speed:s.tempo,pauseMs:s.habit?.pauseMs,breathMs:input?.breathMs,rising:input?.rising,overlap:input?.overlap});
   const control=controlBoundary(s,s.partial);
   if(!control&&end.state==='thinking'){
    cancelAhead(s);s.thinking=true;resume(s);
    showHeard(s.partial,true);$('talkDraft').textContent='考え中 · 自動送信せずに待ちます';
    configure();return;
   }
   if(!control&&end.wait>waited+5){
    s.heardTurn=null;showHeard(s.partial,true);$('talkDraft').textContent='続きを待っています';configure();
    s.timer=setTimeout(()=>{if(session===s&&!s.frames&&!s.recognizing&&s.epoch===epoch&&adaptive())submit(s)},end.wait-waited);
    return;
   }
   submit(s);configure();return;
  }
  const unfinished=/(?:えーっ?と|えっと|あの|それで|それから|なんですけども?|ですけど|なので|つまり|たとえば|例えば|[一-龯ァ-ヶA-Za-z0-9]は|については|に関しては)[、。…\s]*$/;
  if(!manual&&(unfinished.test(parts.at(-1)?.tail||'')||unfinished.test(s.partial))){
   s.heardTurn=null;showHeard(s.partial);
   $('talkDraft').textContent='続きを待っています';configure();
   s.timer=setTimeout(()=>{if(!s.frames&&!s.recognizing)submit(s)},1800);return;
  }
  submit(s);configure();
 }
 function gap(){
  return opts.talkPace==='manual'?Infinity:opts.talkPace==='auto'?1500:opts.talkPace==='custom'?Number(opts.gapSeconds)*1000:Number(opts.talkPace);
 }
 const canvas=$('voiceWave'),pen=canvas.getContext('2d');
 function sampleVoice(s,frame,ms){
  const input=s.inputTurn;
  if(!input)return;
  StrataDuplex.observe(input,frame,s.context.sampleRate,s.level,ms,s.pitchBuffer??=new Float32Array(384));
  listenFace(s,'',false);
 }
 function listenFace(s,text,immediate){
  const input=s.inputTurn;
  if(!input||!opts.petEmotion||opts.reactions==='off'||opts.voicePet==='off')return;
  if(text)input.words=text;
  if(!immediate&&input.voiceMs<(input.nextFace||380))return;
  input.nextFace=input.voiceMs+450;
  const face=StrataDuplex.listener(input.words,StrataDuplex.sound(input,s.baseline));
  if(input.voiceMs>1300&&input.voiceMs>=(input.nodAt||0)){
   const response=StrataFlow.cue(input.words,s.habit,face,performance.now()-(s.lastAck??-Infinity),'listening');
   input.nodAt=input.voiceMs+Math.round((response==='care'?4900:3500)/(s.tempo||1));
   if(response!=='care'&&!input.cue)listenNod(s,input);
  }
  if(input.face!==face){input.face=face;syncPet()}
 }
 function unduck(s){
  if(!s.duck)return;
  s.duck.audio.volume=s.duck.volume;s.duck=null;
 }
 function holdAnswer(s){
  unduck(s);window.songUI?.hold(s);s.hold=true;holdResearch(s,true);
  if(speech?.voiceOwner===s){speech.held=true;speech.audio.pause()}
 }
 function clearReference(s){
  s.reference?.release?.();s.reference=null;
 }
 // The element performs pitch correction after decoding. Tap only its
 // outgoing track, independently of the optional turn-prediction worker.
 // A browser without captureStream keeps the decoded PCM fallback.
 function watchRate(s,r){
  const a=r.audio;
  if(!a.captureStream)return;
  const events=new AbortController(),opts={signal:events.signal};
  let stream,node,input;
  function close(){
   events.abort();
   if(node){releaseMicBuffer(node);node=null}
   input?.disconnect();
   r.stream?.getTracks().forEach(track=>track.stop());
   r.capture=null;r.stream=null;r.release=null;
  }
  function attach(){
   if(node||s.reference!==r||events.signal.aborted)return;
   const voice=stream?.getAudioTracks().find(t=>t.readyState==='live');
   if(!voice)return;
   try{
    input=s.context.createMediaStreamSource(new MediaStream([voice]));
    node=new AudioWorkletNode(s.context,'strata-mic-buffer');
    node.port.onmessage=e=>{
     if(session!==s||s.reference!==r||a.src!==r.src||a.paused||a.ended||voice.muted)return;
     const block=e.data;
     if(!r.live&&!block.some(x=>x!==0))return;
     r.live=StrataDuplex.feedPlayback(r.live,block,s.context.sampleRate);
     r.ref=r.live;r.tapped=performance.now();
    };
    node.onprocessorerror=close;
    input.connect(node).connect(s.context.destination);
   }catch{close()}
  }
  function tap(){
   if(stream||a.playbackRate===1||s.reference!==r||a.src!==r.src)return;
   try{
    stream=r.capture();
    stream.addEventListener('addtrack',attach,opts);attach();
   }catch{close()}
  }
  // Two separate captureStream calls can mute the first track in Edge.
  // The segment owns one player stream, shared with the optional VAP input.
  r.release=close;r.capture=()=>r.stream??=a.captureStream();
  a.addEventListener('ratechange',tap,opts);
  for(const name of ['pause','ended','emptied','error'])a.addEventListener(name,close,opts);
  return tap;
 }
 function reference(s,task,item){
  if(session!==s||!acoustic()||!s.listening||s.output?.song)return;
  clearReference(s);
  const pcm=item.playedPCM||speechLevel.samples(item.bytes);
  if(!pcm){window.StrataTurn?.playback(s,task.audio);return}
  s.reference={ref:StrataDuplex.echoReference(pcm,s.context.sampleRate),audio:task.audio,src:task.audio.src,
   text:item.words||s.inputTurn?.cueText||'',last:performance.now(),position:0};
  const known=s.lastPath;
  if(known&&known.src===task.audio.src&&known.rate===task.audio.playbackRate&&known.rate===1)
   s.reference.ref.priorRoom=known.path;
  s.lastPath=null;
  s.reference.decoded=s.reference.ref;
  const tap=watchRate(s,s.reference);
  window.StrataTurn?.playback(s,task.audio);
  tap?.();
 }
 function leakage(s,frame){
  const r=s.reference;
  if(!r)return false;
  const audio=r.audio,now=performance.now();
  if(audio.src===r.src&&!audio.paused&&!audio.ended){
   r.last=now;r.position=audio.currentTime;
  }else if(now-r.last>330){clearReference(s);return false}
  if(r.live&&now-r.tapped>330){r.live=null;r.ref=r.decoded}
  r.ref.level=audio.volume;
  const rate=s.context.sampleRate;
  const time=r.live?r.live.filled/rate:r.position+(now-r.last)/1000;
  const hit=StrataDuplex.echoFrame(r.ref,frame,rate,time,r.live?1:audio.playbackRate);
  if(hit){
   if(r.ref.room?.fixed&&s.lastPath?.path!==r.ref.room)
    s.lastPath={src:r.src,rate:audio.playbackRate,path:r.ref.room};
   stats.echoMs+=1000*frame.length/s.context.sampleRate;
   s.lastEcho=now;
  }
  return hit;
 }
 function accept(s,samples){
  if(s!==session||!s.listening||!samples.length)return;
  if(current!==s.chat){stop('チャットが切り替わりました。');return}
  const ms=samples.length/s.context.sampleRate*1000;
  let power=0,clipped=0;
  for(let i=0;i<samples.length;i++){const v=samples[i];power+=v*v;if(v>=.999||v<=-.999)clipped++}
  if(s.inputTurn){s.inputTurn.samples=(s.inputTurn.samples||0)+samples.length;s.inputTurn.clipped=(s.inputTurn.clipped||0)+clipped}
  const rms=Math.sqrt(power/samples.length);
  const playback=window.songUI?.playing(s)||(speech?.voiceOwner===s&&speech.playing&&!speech.held);
  const interrupting=s.output&&(s.output.proactive||songCommands());
  const song=!!s.output?.song&&!s.hold;
  const floor=song&&interrupting ? .006 :playback?(interrupting ? .014 : .032):.012;
  const threshold=Math.max(floor,song&&interrupting ? Math.min(.018,2.1*s.noise):(playback&&!interrupting?5:3)*s.noise);
  const signal=rms>=threshold;
  if(s.reference?.audio.paused&&performance.now()-s.reference.last>330&&!s.hold)clearReference(s);
  // Quiet playback can still confuse recognition of a brief interjection.
  // Keep the pre-roll, including consonants. Zero only verified reflections.
  // Learn the delay from the quiet onset, before it crosses the speech floor.
  const check=signal||!!s.reference&&rms>.003;
  const echo=!song&&check&&acoustic()&&leakage(s,samples);
  if(!check&&s.reference)StrataDuplex.advanceEcho(s.reference.ref,samples.length);
  // During double talk our wake-up threshold applies to the near-end
  // signal. Do not trigger an interruption on the outgoing voice's energy.
  const mixed=check&&!echo&&!song&&acoustic()&&s.reference?.ref.cleaned?s.reference.ref:null;
  if(mixed){
   samples=mixed.cleaned;mixed.cleaned=null;
   power=mixed.residualPower;
  }
  let loud=signal&&!echo&&(!mixed||power>=samples.length*threshold*threshold);
  // Preserve impacts in the transcription buffer. If normal speech follows
  // the attack (including plosives), invalidate the draft in the usual way.
  const active=s.inputTurn;
  if(active&&s.frames&&adaptive()){
   if(loud&&!playback&&!song&&!active.overlap&&s.quiet>=75&&active.voiceMs>=550&&
      (active.impact||0)<2&&StrataDuplex.impact(samples,s.context.sampleRate,power)){
    active.impact=(active.impact||0)+1;loud=false;
   }else active.impact=0;
  }
  if(echo){
   if(!s.blank||s.blank.length!==samples.length)s.blank=new Float32Array(samples.length);
   samples=s.blank;
  }
  s.level=mixed?Math.sqrt(Math.max(0,power)/samples.length):rms;
  pen.drawImage(canvas,-3,0);pen.clearRect(177,0,3,30);
  const height=Math.max(2,Math.min(30,rms*360));
  pen.fillStyle=loud?'#76e1c7':'#7188a1';pen.fillRect(177,15-height/2,2,height);
  if(song){
   if(window.songUI?.playing(s))songInput(s,samples,ms,loud);
   return;
  }
  if(performance.now()<s.songTail)return;
  if(!s.frames){
   if(!signal&&!playback)s.noise=.97*s.noise+.03*rms;
   s.before.push(samples);s.beforeMs+=ms;
   while(s.beforeMs>preRollMs&&s.before.length>1)s.beforeMs-=s.before.shift().length/s.context.sampleRate*1000;
   // Accumulate syllables across short dips, with decay so isolated clicks cannot add up.
   s.breakMs=loud?0:s.breakMs+ms;
   if(loud)s.voiced+=ms;
   else s.voiced=interrupting&&s.breakMs<=80?Math.max(0,s.voiced-ms*.5):0;
   // Six 1024-sample blocks at 48 kHz (four at 32 kHz) make 128 ms.
   // A short「ストップ」can have exactly that much voiced audio before a gap.
   if(s.voiced+1e-6<(interrupting?128:playback?340:s.output?220:110))return;
   clearTimeout(s.timer);s.timer=null;
   cancelAhead(s);
   if(s.thinking){s.partial='';s.asrMs=undefined;s.inputTurn=null;s.thinking=false;showHeard()}
   $('talkDraft').textContent='';
   const now=performance.now();
   s.inputTurn??={start:now-s.voiced,previews:0};
   s.inputTurn.end=now;s.inputTurn.overlap||=!!s.output;
   if(acoustic()){
    const input=s.inputTurn;
    if(input.overlap){
     const capacity=Math.floor(preRollMs/ms+1e-6)*samples.length;
     input.missingLead=Math.max(0,capacity-Math.round(s.beforeMs*s.context.sampleRate/1000));
    }
    input.voiceMs=(input.voiceMs||0)+Math.max(0,s.voiced-ms);
    input.energy=(input.energy||0)+rms*Math.max(0,s.voiced-ms);
    input.echoHint=!!s.reference&&(now-s.lastEcho<440||s.reference.ref.score>.48);
    input.echoText=s.reference?.text||'';
    // A short yes at the end of a question is an actual reply, even when
    // the tail of the last syllable is still playing.
    const player=s.reference?.audio;
    if(player&&s.output?.played&&StrataDuplex.requestsAnswer(input.echoText)&&
       (player.ended||player.duration-player.currentTime<.95))input.replying=true;
    sampleVoice(s,samples,ms);
   }
   cancelWarm(s);
   if(s.output)clearTimeout(s.output.ackWait);
   if(speech?.backchannel&&speech.voiceOwner===s)endSpeech();
   window.meguruGuide?.stop();window.proactive?.user();
   if(job?.autoShare)void window.shareUI?.pauseAnalysis();
   s.trailing=false;s.frames=s.before;s.recorded=s.beforeMs;s.before=[];s.beforeMs=0;s.quiet=0;
   if(s.output&&!s.output.proactive&&opts.talkMode!=='queue'){
    if(acoustic()&&opts.talkMode==='duplex'&&speech?.voiceOwner===s&&speech.playing&&
       !speech.guide&&!speech.held&&!s.manualPause){
     // Keep both streams running for a short spoken acknowledgment.
     const audio=speech.audio;
     s.duck={audio,volume:audio.volume};audio.volume*=.26;
    }else holdAnswer(s);
   }
   keep(s);$('talkCommit').disabled=s.recognizing;
   show(s,s.hold?'返答を一時停止 · 聞き取り中':'話しています','listening');return;
  }
  if(loud&&s.quiet>=240&&adaptive()&&s.inputTurn&&!s.inputTurn.overlap&&!s.inputTurn.echoHint){
   StrataDuplex.observePause(s.habit??={},s.quiet,s.inputTurn.voiceMs);
   if(s.inputTurn.voiceMs>=420)s.inputTurn.breathMs=Math.max(s.inputTurn.breathMs||0,s.quiet);
  }
  // Close a long recognition window in a real breath instead of slicing
  // through a word at 20 seconds. Retain quiet onset audio for the next
  // phrase. No chat request is made until the user finishes the whole turn.
  if(loud&&adaptive()&&s.recorded>=10000&&s.quiet>=275&&!s.recognizing&&
     s.inputTurn&&!s.inputTurn.overlap&&s.boundary&&validProbe(s,s.boundary)&&
     !s.boundary.result?.error&&!s.partial&&!s.output){
   const keep=Math.floor(Math.min(220,s.quiet-110)/ms);
   if(keep>0)rollWindow(s,s.frames.slice(-keep),keep*ms);
  }
  s.frames.push(samples);s.recorded+=ms;s.quiet=loud?0:s.quiet+ms;
  if(loud&&s.inputTurn)s.inputTurn.end=performance.now();
  if(adaptive()){adaptiveInput(s,ms,loud);return}
  if(loud&&acoustic()){
   sampleVoice(s,samples,ms);
   if(s.duck&&(s.inputTurn?.voiceMs||0)>=610)holdAnswer(s);
  }
  if(s.boundary||s.preview||s.ahead){cancelPreview(s);cancelAhead(s)}
  // Short gaps: keep every frame until commit. If speech resumes, discard
  // the speculative text and recognize the complete phrase including the pause.
  // Predict only literal digital silence (e.g. after browser noise suppression).
  // Any different PCM, even below the speech threshold, invalidates the prediction.
  s.zeros=rms===0?(s.zeros||0)+ms:0;
  if(s.trial&&(rms!==0||gap()!==s.trial.key[4]||samples.length!==s.trial.size))cancelTrial(s);
  if(!s.trailing&&cpuASR(opts.voiceEngine)&&gap()===800&&s.zeros>=100&&
     s.quiet>=500&&s.quiet<650&&s.recorded<19000&&!s.tried){
   s.tried=true;
   // Match the exact length finish() would see, including the last worklet block.
   let blocks=0;
   for(let q=s.quiet;q<gap();q+=ms)blocks++;
   s.trial={key:trialKey(),size:samples.length,count:s.frames.length+blocks};
   chunk(s,[...s.frames,new Float32Array(blocks*samples.length)],s.trial);
  }
  // Overlap local transcription with the remaining pause. No chat request until the full gap.
  if(s.quiet>=750&&s.quiet-ms<750&&gap()>1000&&s.frames.length){
   chunk(s,s.frames);s.frames=[];s.recorded=0;s.trailing=true;
  }
  if(s.trailing&&loud)s.trailing=false;
  if(s.trailing&&s.frames.length>12)s.frames.shift();
  if(s.quiet>=gap()){
   trace('無音待ち '+(s.quiet/1000).toFixed(1)+'秒');void finish(s);return;
  }
  if(s.quiet>=300&&s.quiet-ms<300)show(s,opts.talkPace==='manual'?'送信ボタンで確定':'続きを待っています','waiting');
  if(loud&&button.dataset.phase==='waiting')show(s,'話しています','listening');
  // Bound audio buffers, but never treat a chunk boundary as a send command.
  if(s.recorded>=20000){
   if(!s.trailing&&s.quiet<19500)finishChunk(s);
   s.frames=[];s.recorded=0;
  }
 }
 async function startTalk(){
  window.meguruGuide?.stop();
  window.memoryUI?.cancel();
  if(!session)window.songUI?.stop();
  if(session){stop('',true);return;}
  if(job||mediaBusy||speech||!config?.tts||(!opts.meguru&&(!config.saved||!$('model').value))){
   state.hidden=false;state.textContent='モデルの接続と読み上げの準備を確認し、進行中の処理が終わってから開始してください。';return;
  }
  const s={work:new StrataJobs.WorkList(),chat:current,reconnect:!!opts.meguru&&!$('model').value,listening:false,chain:Promise.resolve(),epoch:0,queue:[],pieces:[],partial:'',noise:.003};
  clearFrames(s);
  resetMetrics();session=s;conversationReport.begin(s);
  checkBackground();if(s!==session)return;
  button.setAttribute('aria-pressed','true');label.textContent='音声会話を停止';
  $('mic').disabled=true;
  show(s,'マイクの許可を確認中…','paused');
  try{
   s.stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}});
   if(s!==session){s.stream.getTracks().forEach(track=>track.stop());return;}
   s.stream.getAudioTracks().forEach(t=>t.enabled=false);
   s.stream.getAudioTracks().forEach(track=>track.addEventListener('ended',()=>onTrackEnd(s),{once:true}));
   warmASR(s);
   if(opts.holdVoice)prepareVoice(); // Overlap model warmup with audio device setup.
   s.context=new AudioContext();
   await s.context.resume();
   if(s!==session)return;
   // Retry only a lost local module request. Keep one media stream and
   // never repeat a device request or resume after the session is closed.
   try{await s.context.audioWorklet.addModule('/voice_mic.js')}
   catch(err){
    if(!['AbortError','NetworkError'].includes(err?.name))throw err;
    await new Promise(resolve=>setTimeout(resolve,120));
    if(s!==session||s.context.state==='closed')return;
    await s.context.audioWorklet.addModule('/voice_mic.js#retry');
   }
   if(s!==session)return;
   s.source=s.context.createMediaStreamSource(s.stream);
   s.node=new AudioWorkletNode(s.context,'strata-mic-buffer');
   s.node.port.onmessage=e=>accept(s,e.data);
   s.node.onprocessorerror=()=>{if(s===session)stop('マイク処理を続けられませんでした。再度、音声会話を押してください。')};
   s.source.connect(s.node).connect(s.context.destination);
   pen.clearRect(0,0,180,30);showPanel(true);
   $('talkMute').textContent='ミュート';$('talkMute').setAttribute('aria-pressed','false');
   trace('会話開始');configure();
   prepareVoice();
   s.watch=setInterval(()=>{
    if(session!==s)return;
    checkBackground();if(s!==session)return;
    if(s.context.state==='suspended')s.context.resume().catch(()=>recover(s,'マイクの再開に失敗しました'));
    syncPet();
    warmASR(s);
    if(s.output||s.frames&&s.quiet<1000)keep(s);
    if(s.stream.getAudioTracks().some(t=>t.readyState==='ended'))onTrackEnd(s);
   },3000);
  }catch(e){
   if(s===session)stop(e.name==='NotAllowedError'?'マイクの使用が許可されていません。':'マイクを開けません。EdgeとWindowsの入力設定を確認してください。');
  }
 }
 $('talkMute').onclick=()=>{
  const s=session;if(!s)return;
  s.muted=!s.muted;
  if(s.muted){window.meguruGuide?.stop();window.proactive?.user()}
  if(s.muted){
   cancelWarm(s);
   if(s.output)clearTimeout(s.output.ackWait);
   if(speech?.backchannel&&speech.voiceOwner===s)endSpeech();
  }else prepareVoice();
  if(s.muted){discard(s);resume(s);pen.clearRect(0,0,180,30)}
  $('talkMute').setAttribute('aria-pressed',String(s.muted));
  syncPet();
  $('talkMute').textContent=s.muted?'ミュート解除':'ミュート';
  configure();
 };
 $('talkCut').onclick=()=>{
  const s=session;if(!s)return;
  discard(s);s.queue=[];cut(s);configure();show(s,'中断しました','listening');
 };
 $('talkCommit').onclick=()=>{
  if(!session)return;
  if(session.output?.song&&!session.hold)checkSongControl(session);
  else void finish(session,true);
 };
 $('pace').onchange=()=>{
  if($('pace').value==='custom'&&job){$('pace').value=opts.talkPace;notice('カスタム秒数は回答の生成後に変更できます。');return}
  if(session){cancelAhead(session);cancelPreview(session);clearTimeout(session.timer);session.timer=null}
  opts.talkPace=$('pace').value;adaptControls();apply();
  if(opts.talkPace==='custom'){
   $('prefs').click();settingsPages.reveal($('gapSeconds'));$('gapSeconds').focus();
  }
 };
 $('barge').onchange=()=>{
  opts.talkMode=$('barge').value;apply();
  if(session){if(session.output&&opts.talkMode==='wait'){discard(session);resume(session)}configure()}
 };
 const foregroundOnly=()=>!opts.backgroundTalk;
 function checkBackground(){
  const s=session;
  if(!s||!foregroundOnly())return;
  if(document.hidden){stop('画面を離れたため、音声会話を終了しました。');return}
  if(config?.desktop&&!s.windowWatch)void watchWindow(s);
 }
 async function watchWindow(s){
  const controller=s.windowWatch=new AbortController();
  try{
   while(s===session&&foregroundOnly()){
    const result=await (await post('voice-window',{},controller.signal)).json();
    if(s!==session||!foregroundOnly()||typeof result.minimized!=='boolean')return;
    if(result.minimized){stop('最小化したため、音声会話を終了しました。');return}
   }
  }catch(e){
   if(s===session&&foregroundOnly())stop('画面の状態を確認できないため、音声会話を終了しました。');
  }finally{s.windowWatch=null}
 }
 function available(){
  const s=session;
  return !s||!!(s.listening&&!s.muted&&!s.output&&!s.frames&&!s.recognizing&&!s.partial&&!s.queue.length&&!s.voiced&&!s.hold);
 }
 async function interject(text,settings){
  if(!available()||speech||job||!config?.tts)return false;
  const s=session,out={stage:'声をかけています',ttsStart:performance.now(),proactive:true,screenAlert:!!settings.shareAlert};
  if(s){cancelWarm(s);s.output=out;configure()}
  try{
   const result=readAnswer({currentTarget:document.createElement('button')},-4,text,settings,s);
   if(!s&&speech?.index===-4)$('stopReading').hidden=false;
   return await result==='ended';
  }finally{
   if(s&&session===s&&s.output===out){
    s.output=null;configure();prepareVoice();
    if(s.queue.length)void respond(s);
   }
  }
 }
 function guideAllowed(owner){
  if(!owner)return available();
  return owner===session&&owner.output&&!owner.output.cancelled&&!owner.muted&&!owner.hold&&
   !owner.voiced&&!owner.frames&&!owner.partial&&!owner.recognizing&&!owner.queue.length;
 }
 function guideLine(line,settings,owner){
  if(speech||!guideAllowed(owner))return;
  if(session)cancelWarm(session);
  return readAnswer({currentTarget:document.createElement('button')},-5,line,settings,session)
   .finally(()=>{if(session&&!session.output)prepareVoice()});
 }
 window.voiceTalk={
  refreshTurns:()=>window.StrataTurn?.sync(session),
  guideAllowed,guideLine,reference,metrics,presetDisplay,cancelLookups:(webOnly=false)=>abandon(session,w=>!webOnly||w.kind==='web'),
  cancelLocalWork:()=>abandon(session,w=>w.kind!=='web'),cancelPreview:()=>{if(session)cancelAhead(session)},
  audioGap:(s,ms)=>{if(s===session&&ms>300&&!s.hold&&!s.manualPause&&!s.output?.cancelled)stats.breaks++},
  available,interject,syncHeard,cancelScreenAlert:()=>{if(session?.output?.screenAlert)cut(session)},
  queueSong:song=>{
   const s=session;
   if(!s)return;
   if(s.output||s.frames||s.recognizing||s.partial||s.queue.length){
    notice('会話がひと区切りついてから、もう一度「歌う」を押してください。');return;
   }
   s.queue.push({song,text:'歌って'});void respond(s);return true;
  },
  acknowledge,countAck,attachmentsChanged:()=>{if(session){armDrawing(draw.getAttribute('aria-pressed')==='true');updateEntry()}},
  cancelResearch:s=>{
   if(s!==session)return;
   cut(s);configure();show(s,'調査を中断しました · 聞き取り中','listening');
  },
  shareBoundary(){
   if(!session)return;
   abandon(session);discard(session);session.queue=[];cut(session);session.resumeNote=null;entry.value='';updateEntry();configure();
  },
  active:()=>!!session,updateEntry,thinking:()=>!!session?.output&&!session.output.played&&!session.muted,stop,prepare:prepareVoice,configure:()=>{checkBackground();if(session){
   if(session.ahead&&(opts.voiceLookahead==='off'||!adaptive()))cancelAhead(session);
   if(opts.talkMode==='wait'&&session.output){discard(session);resume(session)}
   configure();syncPet();keep(session);
  }},
  progress:text=>{
   const s=session;
   if(!s?.output||s.output.cancelled||s.output.played)return;
   s.output.stage=text;
   if(!s.frames&&!s.recognizing)show(s,text+(s.listening?' · 聞き取り中':' · マイク停止'),'preparing');
  },
  singing:s=>{if(session===s&&s.output){
   if(!s.frames&&!s.recognizing)clearFrames(s);
   s.output.played=true;s.output.song=true;s.output.stage='歌唱中';configure();
  }},
  playing:(s,face)=>{
   if(session!==s||!s.output)return;
   firstAudio(s,s.output);
   if(!s.output.played)trace('音声準備 '+elapsed(s.output.ttsStart));
   s.output.face=face;s.output.played=true;s.output.stage='読み上げ中';configure();
  }
 };

 button.onclick=startTalk;
 document.addEventListener('visibilitychange',()=>{checkBackground();});
 window.addEventListener('pagehide',()=>stop());
 document.addEventListener('keydown',e=>{
  if(session&&e.key==='Escape'&&!e.isComposing&&!document.querySelector('dialog[open]')){e.preventDefault();stop('',true);}
 });
})(session);
