'use strict';
// Only the current, literal user input may start a local tool. Never parse model output.
const ecoRules=(()=>{
 function plan(name){
  const s=String(name).toLowerCase();
  const b=Number(s.match(/(?:^|[^0-9.])(\d+(?:\.\d+)?)\s*b(?![a-z0-9])/)?.[1]);
  if(b>0&&b<=2||!b&&/lfm3/.test(s))return {label:'軽量',steps:2,count:2};
  if(b>=12||!b&&/qwen4|a3b/.test(s))return {label:'高性能',steps:5,count:6};
  return {label:'標準',steps:3,count:4};
 }
 function route(text,now=Date.now()){
  const s=text.trim().replace(/[。！!、\s]+$/u,'').replace(/(?:ください|下さい|お願い(?:します)?|ね)$/u,'').trim();
  const q=s.normalize('NFKC').replace(/^じゃあ[、 ]*/,'');
  if(/^(昨日|今日)(?:に)?(?:決めたこと|の決定事項)(?:は|を教えて|を見せて)?\??$/.test(q))return {kind:'decisions',day:q.startsWith('昨日')?'yesterday':'today'};
  if(/^(?:この|登録した|登録済みの|登録|作業)フォルダー?(?:の中)?に(?:何|なに)がある\??$/.test(q))return {kind:'files',name:''};
  if(!s||/\?|^(?:\d+(?:分|秒|時間)後の)|しないで|しなくて|いらない|やめて|キャンセル|という(?:例|セリフ|意味)|のやり方|どうやって/.test(q))return;
  if(/^(?:この|今の|さっきの|直前の)(?:話|会話|内容|答え|回答|やり取り)(?:を|、)?メモ(?:して|に残して|しておいて)$/.test(q))return {kind:'conversation'};
  if(/^(?:保存した|前の)?メモ(?:の一覧|一覧)?(?:を)?(?:見せて|表示して|開いて|確認して)$/.test(q))return {kind:'notes'};
  let m=s.match(/^(?:メモ[：:、 ]+(.+)|「([^「」]+)」(?:と|を)?メモして|(.+?)をメモして(?:おいて)?)$/u);
  if(m)return {kind:'note',body:(m[1]||m[2]||m[3]).trim()};
  if(/^(?:通知|リマインダー|タイマー|アラーム)(?:の一覧|一覧)?(?:を)?(?:見せて|表示して|開いて|確認して)$/.test(q))return {kind:'alarms'};
  m=q.match(/^(?:(?:今から)?(?:(\d+)時間)?(?:(\d+)分)?(?:(\d+)秒)?(?:後に?|のタイマー|タイマー)|(?:(今日|明日|明後日)の?)?(朝|午前|午後|夜|夕方)?(\d{1,2})(?:時(?:(\d{1,2})分|(半))?|:(\d{2}))に?)[、\s]*(.*)$/);
  if(m){
   const timer=/タイマー/.test(q)&&/^\d+(?:時間|分|秒)/.test(q);
   const what=m[10].match(/^(.*?)(?:を|と|の)?(?:知らせて|お知らせして|教えて|リマインドして|通知して|アラームをセットして|タイマーをセットして|起こして|声をかけて|タイマー)(?:ほしい)?$/);
   if(!what&&!(timer&&/^(?:を)?(?:かけて|セットして|設定して)?$/.test(m[10])))return;
   let due;
   if(m[6]){
    let h=+m[6],min=+(m[7]||m[9]||0);
    if(m[8])min=30;
    if(h>23||min>59||m[5]&&h>12)return {kind:'invalid'};
    if(m[5])h=h%12+(/午後|夜|夕方/.test(m[5])?12:0);
    const d=new Date(now);
    d.setDate(d.getDate()+({今日:0,明日:1,明後日:2}[m[4]]||0));
    due=d.setHours(h,min,0,0);
    if(due<=now&&!m[4])due=d.setDate(d.getDate()+1);
   }else if(m[1]||m[2]||m[3])due=now+1000*((+m[1]||0)*3600+(+m[2]||0)*60+(+m[3]||0));
   else return;
   return due>now&&Number.isSafeInteger(due)?{kind:'alarm',due,body:what?.[1].trim()||'タイマー'}:{kind:'invalid'};
  }
  m=q.match(/^(昨日|今日|お気に入り|さっき|直前|最後|最新)?(?:に|の)?(?:作った|生成した|保存した)?(?:画像|イラスト|絵)(?:の履歴|履歴|一覧)?(?:を)?(?:開いて|見せて|表示して|探して)$/);
  if(m)return {kind:'images',filter:({昨日:'yesterday',今日:'today',お気に入り:'favorite'})[m[1]]||'all',last:/さっき|直前|最後|最新/.test(m[1])};
  m=s.match(/^(?:この|登録した|登録済みの|登録|作業)フォルダー?(?:内|の中)?(?:で|から|にある|の)?(.*?)(?:を)?(見せて|開いて|探して|検索して|読んで|読み取って|表示して)$/);
  if(m){
   const name=m[1].replace(/^(?:中身|ファイル|一覧|ファイル一覧)$/,'').replace(/^「(.+)」$/,'$1').trim();
   return {kind:name&&/読んで|読み取って|開いて/.test(m[2])?'read':'files',name};
  }

 }
 function needsWeb(q){
  return /https?:\/\/|web|検索|調べ|ネット|ウェブ|出典|最新|公式|天気|予報|ニュース|相場|価格|時刻表|運行|速報|現在の|今日の|明日の|調査|情報源|裏付け|比較|確認して|ファクトチェック|根拠|ソース|リンク/i.test(q);
 }
 return {plan,route,needsWeb};
})();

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
  const due=alarms().filter(x=>x.fired&&!seen.has(x.id));
  if(due.length){
   due.forEach(x=>seen.add(x.id));
   localStorage.setItem('ecoSeen',JSON.stringify(alarms().filter(x=>x.fired).map(x=>x.id)));
   const summary=due[0].body.slice(0,80)+(due.length>1?' ほか'+(due.length-1)+'件':'');
   if(!window.proactive?.alarm(summary,due.map(x=>x.id)))notify('通知　'+summary,'alarm');
   log('通知 '+due.length+'件');
  }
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
    ++seq;++preview;clearTimeout(timer);await api('eco',{op:'disable'});
    toast.hidden=true;state={items:[],folders:[]};history=[];$('ecoResults').replaceChildren();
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

 function handle(text,turn){
  if(!opts.eco||typeof text!=='string')return;
  const a=ecoRules.route(text);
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
     const who=turn?.voiceSettings?.ttsCharacter||opts.ttsCharacter;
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
     $('ecoFind').value='';open(a.kind==='notes'?'note':'alarm');
     label=a.kind==='notes'?'メモは'+notes().length+'件です。':'通知予定は'+alarms().filter(x=>!x.fired).length+'件です。';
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
 if(opts.eco)ready=sync('enable').catch(warn);
 render();
 return {toggle,handle,plan,open,render,images};
})();
