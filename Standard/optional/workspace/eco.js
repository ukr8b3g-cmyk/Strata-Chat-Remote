'use strict';
window.ecoUI=(()=>{
 const dlg=$('ecoDialog'),toast=$('ecoToast'),btn=$('ecoOpen');
 let state={items:[],folders:[]},page='alarm',timer,seq=0,preview=0,seen=new Set(JSON.parse(localStorage.getItem('ecoSeen')||'[]')),history=[],ready;
 const fmt=ms=>new Date(ms).toLocaleString('ja-JP',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});
 const plan=()=>ecoRules.plan($('model').value);
 const notes=()=>state.items.filter(x=>x.kind==='note'),alarms=()=>state.items.filter(x=>x.kind==='alarm');
 const warn=e=>{$('ecoMsg').textContent=message(e);if(!dlg.open)notice(message(e))};
 function safe(f){return async e=>{e?.preventDefault();try{await f(e)}catch(err){warn(err)}}}
 const empty=(area,t)=>area.append(node('p','ecoEmpty',t));
 function notify(text,where){
  toast.firstElementChild.textContent=text;toast.hidden=false;
  $('ecoDetails').onclick=()=>{toast.hidden=true;open(where)};
 }
 $('ecoHide').onclick=()=>{toast.hidden=true;render()};
 function log(t){history.unshift(fmt(Date.now())+'　'+t);history.length=Math.min(history.length,50)}
 function render(){
  const p=plan(),on=!!opts.eco;
  btn.setAttribute('aria-pressed',String(on));
  btn.textContent=on&&!toast.hidden&&alarms().some(x=>x.fired)?'Eco ●':'Eco';
  btn.title='Eco Agent '+(on?'オン・'+p.label:'オフ')+'　通知・自発行動・メモ・画像履歴・ファイル';
  $('ecoArea').hidden=!on;$('ecoSwitch').checked=on;
  const memory=opts.memoryMode==='off'?'長期記憶はオフ':'長期記憶は最大'+(opts.memAmount==='light'?2:p.count)+'件';
  $('ecoPlan').textContent=on?p.label+'設定　ループ調査は最大'+Math.min(opts.loopSteps,p.steps)+'回、'+memory+'。選択中のモデルだけを使います。':'通知、メモ、画像履歴、登録したフォルダーの検索をこのPCで処理します。オフの間は通知を休止し、保存済みの内容は残します。';
  if(!dlg.open||!on)return;
  for(const tab of $('ecoTabs').children)tab.setAttribute('aria-pressed',String(tab.dataset.page===page));
  for(const s of dlg.querySelectorAll('[data-eco]'))s.hidden=s.dataset.eco!==page;
  if(page==='alarm'||page==='note'){
   const alarm=page==='alarm',list=alarm?alarms().sort((a,b)=>a.due-b.due):notes().filter(x=>x.body.includes($('ecoFind').value.trim()));
   const area=$(alarm?'ecoAlarms':'ecoNotes');area.replaceChildren();
   if(!list.length)empty(area,alarm?'登録した通知はありません。':'メモはありません。');
   for(const x of list){
    const row=node('div','ecoItem'),label=alarm?(x.fired?'通知済み　':'予定　')+fmt(x.due):fmt(x.created);
    row.append(node('small','',label),node('div','',x.body));
    if(!alarm)row.append(button('長期記憶に登録',null,safe(()=>{
     if(opts.memoryMode==='off'||memoryUI.privateNow())throw Error('先に「チャット設定 → 記憶」で長期記憶を有効にしてください。');
     if(x.body.length>240)throw Error('長期記憶は240文字以内です。要点を手動で追加してください。');
     dlg.close();memoryUI.addDraft(x.body);
    })));
    row.append(button(alarm&&!x.fired?'取り消す':'削除',null,safe(async()=>{
     if(confirm('この'+(alarm?'通知':'メモ')+'を削除しますか？'))await sync('delete',{id:x.id});
    })));area.append(row);
   }
  }else if(page==='files'){
   const sel=$('ecoFolder'),old=sel.value;sel.replaceChildren();
   for(const x of state.folders)sel.add(new Option(x.path,x.id));
   if(state.folders.some(x=>x.id===old))sel.value=old;
   if(!sel.value)sel.add(new Option('登録なし',''));
   $('ecoRemove').disabled=!sel.value;
  }else if(page==='initiative')window.proactive?.render();
  else if(page==='images')gallery();
  else $('ecoLog').textContent=history.join('\n')||'まだ操作はありません。';
 }
 async function sync(op='list',args={}){
  const id=++seq;
  const r=await api('eco',{op,...args});
  if(!opts.eco||r.cancelled)return;
  if(id!==seq){if(op!=='list')await sync();return}
  state=r;clearTimeout(timer);
  window.proactive?.retainAlarms(alarms().map(x=>x.id));
  const upcoming=alarms().filter(x=>!x.fired);
  if(upcoming.length)timer=setTimeout(()=>sync().catch(warn),Math.min(60000,Math.max(100,upcoming.reduce((n,x)=>Math.min(n,x.due),Infinity)-Date.now()+50)));
  if(!alarms().some(x=>x.fired)){render();return}
  const {due:unseen}=await api('eco',{op:'pending'});
  if(!opts.eco||id!==seq)return;
  const due=unseen.filter(x=>!seen.has(x.id));
  if(due.length){
   due.forEach(x=>seen.add(x.id));
   localStorage.setItem('ecoSeen',JSON.stringify(alarms().filter(x=>x.fired).map(x=>x.id)));
   const summary=due[0].body.slice(0,80)+(due.length>1?' ほか'+(due.length-1)+'件':'');
   if(!window.proactive?.alarm(summary,due.map(x=>x.id)))notify('通知　'+summary,'alarm');
   log('通知 '+due.length+'件');
  }
  if(unseen.length)await api('eco',{op:'received',ids:unseen.map(x=>x.id)});
  render();
 }
 async function toggle(on){
  const previous=opts.eco;
  $('ecoSwitch').disabled=true;
  try{
   opts.eco=on;
   window.proactive?.sync();
   if(on)memoryUI.cancel();
   if(on)await (ready=sync('enable'));
   else{
    window.voiceTalk?.cancelLocalWork?.();
    ++seq;++preview;clearTimeout(timer);await api('eco',{op:'disable'});
    toast.hidden=true;$('ecoDetails').onclick=null;state={items:[],folders:[]};history=[];$('ecoResults').replaceChildren();
   }
   localStorage.setItem('prefs',JSON.stringify(opts));render();updateQuery();
  }catch(err){opts.eco=previous;window.proactive?.sync();render();throw err}
  finally{$('ecoSwitch').disabled=false}
 }
 function open(next='alarm'){
  page=next;$('ecoMsg').textContent='';
  if(!dlg.open)dlg.showModal();
  render();
 }
 btn.onclick=$('ecoPrefs').onclick=()=>open();
 $('ecoClose').onclick=()=>dlg.close();
 dlg.onclose=()=>{++preview;$('ecoResults').replaceChildren();clearGallery()};
 $('ecoSwitch').onchange=safe(()=>toggle($('ecoSwitch').checked));
 for(const tab of $('ecoTabs').children)tab.onclick=()=>open(tab.dataset.page);
 $('ecoSet').onsubmit=safe(async()=>{
  await sync('alarm',{due:new Date($('ecoWhen').value).getTime(),body:$('ecoAbout').value.trim()||'リマインダー'});
  $('ecoSet').reset();log('通知を登録');$('ecoMsg').textContent='通知を登録しました。';
 });
 $('ecoWrite').onsubmit=safe(async()=>{await sync('note',{body:$('ecoBody').value});$('ecoBody').value='';$('ecoFind').value='';log('メモを保存');render()});
 $('ecoFind').oninput=render;
 function clearGallery(){
  for(const img of $('ecoGallery').querySelectorAll('img'))historyImages.unobserve(img);
  $('ecoGallery').replaceChildren();
 }
 function images(filter){
  const day=new Date();if(filter==='yesterday')day.setDate(day.getDate()-1);
  const items=[];
  for(const c of chats)for(const m of c.messages){
   const a=m.art,pic=m.images?.[0];
   if(!a||!pic||a.expired||(!a.favorite&&a.expiresAt&&a.expiresAt<=Date.now())||(!pic.digest&&!pic.url))continue;
   const date=a.createdAt||(a.expiresAt&&a.keepDays>0?a.expiresAt-a.keepDays*86400000:0);
   if(filter==='favorite'&&!a.favorite)continue;
   if(['yesterday','today'].includes(filter)&&(!date||new Date(date).toDateString()!==day.toDateString()))continue;
   items.push({pic,date,title:String(a.source||a.prompt||pic.name||'生成画像')});
  }
  return items.sort((a,b)=>b.date-a.date);
 }
 function gallery(){
  clearGallery();
  const area=$('ecoGallery'),q=$('ecoSubject').value.trim().toLowerCase();
  const list=images($('ecoPeriod').value).filter(x=>x.title.toLowerCase().includes(q));
  if(!list.length)empty(area,'条件に合う画像がありません。');
  for(const x of list){
   const part=node('div');thumbnail(part,x.pic);part.append(node('small','',(x.date?fmt(x.date)+'　':'')+x.title.slice(0,48)));area.append(part);
  }
 }
 $('ecoPeriod').onchange=$('ecoSubject').oninput=gallery;
 $('ecoChoose').onclick=safe(async()=>{
  const first=state.folders.length;
  await sync('choose');
  if(state.folders.length>first){$('ecoFolder').value=state.folders.at(-1).id;$('ecoResults').replaceChildren();log('フォルダーを登録')}
 });
 $('ecoRemove').onclick=safe(async()=>{
  ++preview;await sync('remove',{id:$('ecoFolder').value});$('ecoResults').replaceChildren();log('登録解除');
 });
 $('ecoFolder').onchange=()=>{++preview;$('ecoResults').replaceChildren()};
 async function showFiles(name='',read=false,id=$('ecoFolder').value){
  if(!id)throw Error('Ecoの「ファイル」からフォルダーを登録してください。');
  const ticket=++preview,area=$('ecoResults');
  area.replaceChildren();$('ecoMsg').textContent='';
  const result=await api('eco',{op:read?'read':'files',id,query:name,name});
  if(job?.eco&&job.controller.signal.aborted)return;
  if(ticket!==preview||!opts.eco||!dlg.open)return;
  if(read){
   area.append(button('一覧に戻る',null,safe(()=>showFiles($('ecoPattern').value))),node('strong','',name),node('pre','',result.content));
   log('テキストを表示');return 'ファイルを表示しました。';
  }
  for(const f of result.files){
   const b=button(f.name,null,safe(()=>showFiles(f.name,true,id)));b.disabled=!f.readable;area.append(b);
  }
  if(!result.files.length)empty(area,'該当するファイルがありません。');
  if(result.more)empty(area,'最初の100件です。名前で絞り込めます。');
  log('ファイルを検索');return result.files.length+'件表示しました。';
 }
 $('ecoSearch').onsubmit=safe(()=>showFiles($('ecoPattern').value));

 // Return counts only. File contents and the words used to search this PC
 // never enter a chat request, the web queue, or spoken output.
 function validSearch(w){
  return opts.eco&&(w.kind==='notes'||w.kind==='files'&&(!w.folder||state.folders.some(x=>x.id===w.folder)));
 }
 const matches=term=>notes().filter(x=>x.body.includes(term)).length;
 async function searchLocal(w){
  await ready;
  const signal=w.controller.signal;
  signal.throwIfAborted();
  if(!validSearch(w))throw Error('Ecoの設定が変更されました。');
  if(!w.term)throw Error('検索語を指定してください。');
  if(w.kind==='notes')return {count:matches(w.term)};
  if(state.folders.length!==1)throw Error(state.folders.length?'Ecoの「ファイル」で対象フォルダーを選んでください。':'Ecoの「ファイル」でフォルダーを登録してください。');
  w.folder=state.folders[0].id;
  const data=await (await post('eco',{op:'files',id:w.folder,query:w.term},signal)).json();
  if(data.error)throw Error(data.error);
  return {count:data.files.length,more:data.more};
 }
 function finishSearch(w){
  if(!validSearch(w))return;
  const note=w.kind==='notes',term=w.term,id=w.folder;
  const count=note?matches(term):w.result.count;
  const label=(note?'該当するメモは':'該当するファイルは')+count+'件'+(w.result.more?'以上':'')+'です。';
  if(!toast.hidden)notice(label,true);
  else{
   notify(label,note?'note':'files');
   $('ecoDetails').onclick=()=>{
    toast.hidden=true;
    if(!opts.eco)return;
    if(note){$('ecoFind').value=term;open('note');return}
    if(!state.folders.some(x=>x.id===id))return;
    $('ecoPattern').value=term;open('files');$('ecoFolder').value=id;
    void showFiles(term,false,id).catch(warn);
   };
  }
  return label;
 }

 function handle(text,turn){
  if(typeof text!=='string')return;
  const local=typeof StrataJobs!=='undefined'&&StrataJobs.localRequest(text);
  if(!opts.eco){
   if(local){notice('このPCの検索には「Eco」をオンにしてください。Webには送りません。');return Promise.resolve()}
   return;
  }
  const a=local?{kind:local.kind,name:local.term}:ecoRules.route(text);
  if(!a)return;
  return (async()=>{
   const task={id:crypto.randomUUID(),controller:new AbortController(),voiceOwner:turn?.owner,eco:true};
   const stopped=()=>task.controller.signal.aborted||!opts.eco;
   job=task;busy(true);
   let ok=false;
   try{
    companion.start(task.id,{},null,task.controller.signal);
    companion.stage(task.id,({alarm:'ecoAlarm',note:'ecoNote',conversation:'ecoNote',images:'ecoImages',files:'ecoFiles',read:'ecoFiles'})[a.kind]||'ecoList');
    await ready;if(stopped())return;
    let label;
    if(a.kind==='invalid')throw Error('これからの日時を指定してください。');
    if(a.kind==='conversation'){
     if(memoryUI.privateNow()||memoryUI.once())throw Error('記憶を休止中です。必要な内容だけ「メモ：内容」で保存してください。');
     const rows=pendingTopic(current)?[]:topic.section(current?.messages||[]).filter(m=>m.content&&!m.cancelled&&['user','assistant'].includes(m.role));
     const index=rows.findLastIndex(m=>m.role==='user');
     if(index<0)throw Error('メモにする直前の会話がありません。');
     a.body=rows.slice(index).map(m=>m.content).join('\n');a.kind='note';
    }
    if(a.kind==='decisions'){
     if(opts.memoryMode==='off'||memoryUI.privateNow()||memoryUI.takeOnce())throw Error('今回は長期記憶を参照できません。記憶の設定を確認してください。');
     const who=(turn?.voiceSettings||opts).ttsCharacter||'anonymous';
     const result=await api('memory',{action:'list',decisionDay:a.day,sharedScope:opts.memShare==='individual'?who:'*',speakerScope:opts.memShare==='shared'?'*':who});
     if(stopped()||memoryUI.privateNow()||opts.memoryMode==='off')return;
     const when=a.day==='today'?'今日':'昨日';
     label=when+'更新された決定事項は'+result.count+'件です。';
     if(result.count)memoryUI.open(result.items.slice(0,plan().count).map(x=>x.id));
     notice(label+(result.count>plan().count?' 固定・新着順で先頭の'+plan().count+'件を表示します。':''),true);
     log('決定事項を確認');
    }else if(a.kind==='note'||a.kind==='alarm'){
     const alarm=a.kind==='alarm';
     await sync(a.kind,{body:a.body,due:a.due});
     label=alarm?fmt(a.due)+' に通知します。':'メモを保存しました。';
     log(alarm?'通知を登録':'メモを保存');$('ecoFind').value='';
     if(opts.eco)notify(label,a.kind);
    }else if(a.kind==='notes'||a.kind==='alarms'){
     $('ecoFind').value=a.name||'';open(a.kind==='notes'?'note':'alarm');
     label=a.kind==='notes'?'メモは'+matches(a.name||'')+'件です。':'通知予定は'+alarms().filter(x=>!x.fired).length+'件です。';
    }else if(a.kind==='images'){
     const list=images(a.filter);
     if(a.last&&list.length){
      const pic=list[0].pic,url=pic.url||(await api('image',{digest:pic.digest})).url;
      const decoded=new Image();decoded.src=url;await decoded.decode();
      if(stopped())return;
      $('largePic').src=url;$('picName').textContent=pic.name;$('viewer').showModal();
     }else{
      $('ecoPeriod').value=a.filter;$('ecoSubject').value='';open('images');
     }
     label=list.length?'画像を表示しました。':'条件に合う画像がありません。';log('画像履歴を確認');
    }else{
     $('ecoPattern').value=a.name;open('files');
     label=!state.folders.length?'フォルダーを登録してください。':state.folders.length>1?'対象のフォルダーを選んで検索してください。':await showFiles(a.name,a.kind==='read');
     $('ecoMsg').textContent=label||'';
    }
    if(stopped()||!label)return;
    if(!turn&&$('prompt').value===text)input('');
    ok=true;return {artNotice:true,content:label};
   }catch(e){if(!stopped()){warn(e);return {artNotice:true,content:message(e)}}}
   finally{
    companion.finish(task.id,ok,stopped());
    if(job===task){job=null;busy(false);desk.drain()}
   }
  })();
 }
 if(opts.eco&&window.parent===window)ready=sync('enable').catch(warn);
 async function restore(saved){
   if(typeof saved?.eco==='boolean')opts.eco=saved.eco;
   window.proactive?.restore(saved);
   if(opts.eco)await (ready=sync('enable')).catch(warn);
   else render()
 }
 render();
 return {toggle,restore,handle,plan,open,render,images,validSearch,searchLocal,finishSearch};
})();
