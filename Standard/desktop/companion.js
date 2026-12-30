'use strict';
(()=>{
 const dlg=$('utilities'),body=$('utilityBody'),note=$('utilityNote'),panel=$('extended'),frame=$('toolPane');
 const el=(tag,label='')=>{const n=document.createElement(tag);n.textContent=label;return n};
 const safe=f=>async e=>{try{await f(e)}catch(err){if(!dlg.open&&!panel.open)return warning(err.message);(panel.open?$('toolState'):note).textContent=err.message}};
 function button(label,fn){const n=el('button',label);n.type='button';n.onclick=safe(fn);return n}
 function field(label,value='',type='text'){
  const n=el('input');n.type=type;n.placeholder=label;n.setAttribute('aria-label',label);n.value=value;return n
 }
 function page(title,...nodes){
  $('utilityName').textContent=title;body.dataset.view=title;body.replaceChildren(...nodes);note.textContent='';
  if(title!=='機能一覧'){
    const back=button('← 機能一覧',home);back.className='goHome';body.prepend(back)
  }
  body.scrollTop=0;
  if(!dlg.open)dlg.showModal()
 }
 const books=(action,data={})=>call('books',{...selection,action,...data});
 function saveFile(type,value){
  const a=el('a');a.download='Strata-'+type+'.json';a.href=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
 }
 function restore(title,fn){
  return button(title,()=>{const f=field('JSON','','file');f.accept='.json';
   f.onchange=safe(async()=>{if(f.files.length&&confirm(title+'を実行しますか？ 信頼できるファイルを選んでください。'))await fn(JSON.parse(await f.files[0].text()))});f.click()})
 }
 const sync=async()=>{info=await call('init');settings=info.settings;apply()};
 const idleOnly=()=>{if(current||saving||audio.input?.voice)throw Error('応答または入力が終わってから操作してください。')};
 async function change(action,data,draft=''){
  idleOnly();if(($('text').value||pictures.length)&&!confirm('未送信の入力を破棄して切り替えますか？'))return;
  await deliveryQueue;
  const result=await books(action,data);showHistory(result.rows);pictures=[];drawAttachments();$('text').value=draft;dlg.close();$('text').dispatchEvent(new Event('input'));$('text').focus()
 }
 function historyExcerpt(book,query){
   const view=el('details'),lines=el('div');
   view.className='historyExcerpt';
   const caption=book.match?'一致した発言　'+book.match:'直近80往復より前の発言';
   const summary=el('summary',caption);
   summary.title='会話を切り替えずに、端末内で発言を読み返します';
   let before=book.earlier,loaded=false,loading=false;
   const more=button('さらに前の発言',()=>read(true));more.hidden=true;
   async function read(append){
     if(loading)return;
     loading=true;more.disabled=true;note.textContent='';
     try{
       const page=await books('page',{id:book.id,query,before});
       if(!view.isConnected)return;
       const chunks=page.turns.map(turn=>{
         const slot=el('div');slot.className='historyTurn';
         const draft=button('ここから分岐',()=>change('branch',{id:book.id,turn:turn.turn},turn.question));
         draft.title='この発言の直前までを別の会話に引き継ぎ、発言を入力欄に戻します。元の会話は残ります';
         const date=new Date(turn.created.replace(' ','T')+'Z');
         const stamp=Number.isFinite(date.getTime())?date.toLocaleString('ja-JP',{dateStyle:'short',timeStyle:'short'}):'';
         slot.append(el('small','あなた　'+stamp),el('p',turn.question),
           el('small',turn.delivery?'返答 · 読み上げ未完了':'返答'),el('p',turn.answer),draft);
         return slot
       });
       if(!append)lines.replaceChildren();
       lines.append(...chunks);
       if(!lines.childElementCount)lines.textContent='表示できる発言がありません。';
       before=page.before;more.hidden=before==null;loaded=true;
       if(append&&chunks.length){
         const start=chunks[0];start.tabIndex=-1;start.focus({preventScroll:true});start.scrollIntoView({block:'nearest'})
       }
     }finally{loading=false;more.disabled=false}
   }
   view.append(summary,lines,more);
   view.ontoggle=safe(async()=>{if(view.open&&!loaded)await read(false)});
   return view
 }
 async function historyPage(){
  if(!selection)throw Error('先に会話モデルを選択してください。');
  const search=field('タイトル・本文で検索','','search'),list=el('section');
  list.className='historyResults';
  let revision=0,pending;
  const load=async()=>{
   const id=++revision,query=search.value.trim();
   let result;
   try{result=await books('index',{query})}
   catch(error){
     if(id!==revision||!list.isConnected)return;
     list.replaceChildren();throw error
   }finally{
     if(id===revision){list.inert=false;list.removeAttribute('aria-busy')}
   }
   if(id!==revision||!list.isConnected)return;
   const entry=b=>{
     const choose=button((result.id===b.id?'使用中　':'')+b.title,()=>change('select',{id:b.id}));
     choose.className='historySelect';
     if(!b.match&&!b.earlier)return choose;
     const block=el('div');block.className='historyBook';block.append(choose,historyExcerpt(b,query));return block
   };
   list.replaceChildren(...result.books.map(entry));list.scrollTop=0;
   if(!result.books.length)list.textContent='一致する会話がありません。'
  };
  search.oninput=()=>{
    clearTimeout(pending);revision++;
    list.inert=true;list.setAttribute('aria-busy','true');
    pending=setTimeout(()=>{if(search.isConnected&&dlg.open)safe(load)()},110);
  };
  page('会話履歴',button('＋ 新しい会話',()=>change('new')),search,list,
   button('このモデルの履歴を保存',async()=>saveFile('history',await books('export'))),
   restore('履歴の追加復元',data=>change('restore',{data})),button('発言を編集して分岐',async()=>{
    const {rows}=await books('list');if(!rows.length)throw Error('分岐できる会話がありません。');
    page('分岐する発言を選択',...rows.flatMap((r,i)=>r.role==='user'?[button(r.content,()=>change('branch',{turn:rows[i+1].turn},r.content))]:[]).reverse())
   }));await load()
 }
 async function memos(){
  const data=await call('memos'),list=el('section'),q=field('内容・分類を検索');
  const update=async items=>{await call('memos',{items,previous:data.previous});await sync();await memos()};
  const editor=(m={})=>{
    const text=field('記憶する内容',m.text),cat=field('分類',m.category),until=field('期限',m.until,'date'),pin=field('固定','','checkbox');pin.checked=!!m.pin;
    const line=el('label','上に固定 ');line.append(pin);
    page('記憶の編集',text,cat,el('small','有効期限（空欄は無期限）'),until,line,
     button('保存',()=>update([...data.items.filter(x=>x!==m),{text:text.value,category:cat.value,until:until.value,pin:pin.checked}])),
     button('戻る',memos));
    if(m.text)body.append(button('この記憶を削除',()=>confirm('この記憶を削除しますか？')&&update(data.items.filter(x=>x!==m))))
  };
  q.oninput=()=>list.replaceChildren(...data.items.filter(x=>(x.text+(x.category||'')).includes(q.value)).sort((a,b)=>Number(!!b.pin)-Number(!!a.pin)).map(x=>button((x.pin?'★ ':'')+(x.category||'一般')+'　'+x.text+(x.until?'　期限 '+x.until:''),()=>editor(x))));
  page('記憶',button('＋ 記憶を追加',()=>editor()),q,list,button('記憶を保存',()=>saveFile('notes',{format:'notes1',items:data.items})),
    restore('記憶の追加復元',d=>{if(d.format!=='notes1')throw Error('記憶ファイルを選んでください。');return update([...data.items,...d.items.filter(x=>!data.items.some(m=>m.text===x.text))])}));q.oninput()
 }
 async function applySettings(next){
  await call('configure',{settings:next,picture:''});await sync();note.textContent='保存しました。'
 }
 async function components(){
  const r=await call('desktop-tools',{}),p=r.prefs,inputs={};
  function option(key,title,entries){
   const n=inputs[key]=el(entries?'select':'input'),l=el('label',title+'　');
   if(entries){for(const [id,name] of entries)n.add(new Option(name,id));n.value=p[key]??entries[0][0]}
   else{
    n.type='checkbox';n.checked=!!p[key];n.disabled=!info.desktop;
    if(key==='startup'&&info.desktop&&['unknown','other'].includes(r.startupState))n.disabled=true;
    l.title=key==='startup'?'Windows のスタートアップフォルダーに、このフォルダーの起動用ショートカットを登録します。':'ブラウザーを閉じた後も、通知領域からこの画面を開けます。'
   }
   l.append(n);return l
  }
  const go=id=>{dlg.close();$(id).click()};
  page('モデル・部品管理',button('接続・モデルの取得と削除',()=>go('connect')),button('音声認識と読み上げ',()=>{go('settings');$('tabVoice').click()}),button('追加学習',()=>{go('settings');$('tabStudy').click()}),button('画像・音楽の準備',()=>go('openStudio')),
   el('h3','次の内蔵モデル起動時に適用'),
   option('flash','Flash Attention',[['auto','自動'],['on','オン'],['off','オフ']]),
   option('cache','KVキャッシュ',[['auto','自動'],['cpu','CPUに置く']]),
   option('adapter','追加学習（HauhauCS 4B）',[['','適用しない'],...r.adapters.map(a=>[a,a])]),
   el('h3','Windows の起動設定'),
   option('tray','通知領域に表示'),option('startup','サインイン時に起動'),
   ...(!info.desktop?[el('small','Windows の専用アイコンから起動すると変更できます。')]:
     r.startupState==='other'?[el('small','別の起動先が登録されています。この画面からは変更できません。')]:
     r.startupState==='unknown'?[el('small','スタートアップの登録を確認できませんでした。フォルダーのアクセス権を確認してください。')]:[]),
   button('保存',async e=>{
    const b=e.currentTarget;b.disabled=true;
    try{
     const values=Object.fromEntries(Object.entries(inputs).map(([k,n])=>[k,n.type==='checkbox'?n.checked:n.value]));
     const updated=await call('desktop-tools',{save:true,startupSeen:r.startupState,traySeen:!!p.tray,...values});
     r.startupState=updated.startupState;p.tray=updated.prefs.tray;
     if(body.contains(b))note.textContent='保存しました。'
    }finally{b.disabled=false}
   }),
   el('h3','ファイルの状態'),...r.parts.map(f=>el('small',f.name+'　'+(f.bytes?(f.bytes/1048576).toFixed(1)+' MiB':'未取得'))),
   el('h3','追加部品の検出'),el('small','data/workspace-components.json の指定と標準フォルダーを確認します。'),
   ...r.components.map(c=>el('small',c.name+'（'+c.key+'）　'+(c.found?'検出':'未検出'))))
 }
 function home(){
  page('機能一覧',button('会話履歴・分岐',historyPage),button('記憶',memos),button('作業一覧',jobs),button('声でできること',guide),button('モデル・部品管理',components),button('画像・LoRA',images),
    button('設定を保存',()=>saveFile('preferences',{format:'prefs1',settings:{...settings,tuning:{...prefs(),searchFolder:'',notes:''}}})),
    restore('設定の復元',d=>{if(d.format!=='prefs1')throw Error('設定ファイルを選んでください。');return applySettings({...d.settings,tuning:{...d.settings.tuning,notes:prefs().notes,searchFolder:prefs().searchFolder,remoteNotes:prefs().remoteNotes}})}),
    el('h3','詳細ツール'),...Object.entries(tools).map(([id,name])=>button(name,()=>openTool(id))))
 }
 function guide(){
   const examples=StandardSkills.examples.map(([label,sample,hint])=>{
     if(label==='Web検索の切り替え'&&!settings.web){
       sample='Web検索をオンにして。';hint='検索時には検索語を外部へ送ります'
     }
     const entry=button('',()=>{
       const draft=$('text');
       if(draft.value&&draft.value.trim()!==sample&&!confirm('入力中の内容を例文に置き換えますか？'))return;
       draft.value=sample;draft.dispatchEvent(new Event('input'));dlg.close();draft.focus()
     });
     const example=el('span',sample),info=el('small',hint);
     entry.title='例文を入力欄に入れます。送信はしません。';entry.className='skillExample';
     entry.append(el('strong',label),example,info);return entry
   });
   const search=field('例を絞り込む　例　メモ、検索、音声','','search');
   const bar=el('div'),total=el('output'),empty=el('small','該当する例がありません。短い言葉でもう一度探してください。');
   bar.className='skillFilter';total.setAttribute('aria-live','polite');total.setAttribute('aria-atomic','true');
   search.autocomplete='off';bar.append(search,total);
   const normalize=s=>s.normalize('NFKC').toLowerCase()
     .replace(/[ァ-ヶ]/gu,c=>String.fromCharCode(c.charCodeAt(0)-96)).replace(/う[えぇ]ぶ/gu,'web');
   const keys=examples.map(e=>normalize(e.textContent));
   function filter(){
     const words=normalize(search.value).split(/[\s、,]+/u).filter(Boolean);
     let count=0;
     examples.forEach((e,i)=>{
       e.hidden=!words.every(w=>keys[i].includes(w));
       if(!e.hidden)count++;
     });
     empty.hidden=!!count;total.textContent=count+'件';body.scrollTop=0
   }
   search.oninput=filter;
   search.onkeydown=e=>{
     if(e.isComposing||e.keyCode===229)return;
     if(e.key==='Escape'&&search.value){e.preventDefault();search.value='';filter()}
     if(e.key==='Enter'){e.preventDefault();examples.find(entry=>!entry.hidden)?.focus()}
   };
   page('声でできること',el('small','例を選ぶと入力欄に入ります。送信する前に書き換えられます。'),bar,empty,...examples);
   filter()
 }
 window.showSkillGuide=guide;
 window.showStrataTasks=jobs;
 $('quickTasks').onclick=jobs;
 let queued=false;
 window.refreshStrataTasks=()=>{
   const current=VoiceActions.tasks().length,last=VoiceActions.completed().length;
   // pagehide still releases jobs after the main panel has been removed.
   const trigger=$('quickTasks');
   if(!trigger)return;
   trigger.hidden=!(current||last);
   trigger.querySelector('span').textContent=current?'作業一覧':'作業結果 '+last+'件';
   if(queued||!dlg.open||body.dataset.view!=='作業一覧')return;
   queued=true;queueMicrotask(()=>{
     queued=false;
     if(!dlg.open||body.dataset.view!=='作業一覧')return;
     const scroll=body.scrollTop,focus=document.activeElement?.dataset?.taskKey;
     const saved=body.querySelector('.savedResearchList');
     jobs(false,saved);
     if(focus)Array.from(body.querySelectorAll('[data-task-key]')).find(b=>b.dataset.taskKey===focus)?.focus({preventScroll:true});
     body.scrollTop=scroll
   })
 };
 const savedRequests=new WeakMap();
 async function savedResearch(host,focus,topic=''){
   const selected=selection;
   if(!selected)return;
   const request={};savedRequests.set(host,request);
   const live=()=>savedRequests.get(host)===request&&host.isConnected&&dlg.open&&body.dataset.view==='作業一覧'&&selected===selection;
   try{
     const current=await books('researchList');
     if(!live())return;
     const expanded=new Set([...host.querySelectorAll(':scope > .savedResearch[open]')].map(e=>e.dataset.itemKey));
     const cursor=host.contains(document.activeElement)&&document.activeElement?.dataset?.taskKey;
     const previous=host.querySelector('input[type="search"]');
     const top=body.scrollTop;
     host.replaceChildren();
     if(!current.items.length){
       if(focus)host.append(el('small','この会話に残した調査はありません。調査後に「出典ごと残す」を押してください。'));
       return
     }
     host.append(el('h3','この会話に残した調査　'+current.items.length+'件'),
       el('small','保存した時点の回答です。下の出典は、リンクを開いたときだけアクセスします。'));
     const filter=previous||field('検索語・出典名で絞り込み',topic,'search');
     filter.dataset.taskKey='saved-filter';
     const count=el('small');count.setAttribute('role','status');
     const pairs=[];
     let includeOthers=previous?.dataset.related==='1';
     const also=button('',()=>{includeOthers=!includeOthers;apply()});
     const apply=()=>{
       const {primary,related}=StandardSkills.researchHits(current.items,filter.value);
       const visible=new Set(includeOthers?[...primary,...related]:primary);
       for(const [row,item] of pairs)row.hidden=!visible.has(item);
       count.hidden=!filter.value.trim();
       count.textContent=visible.size?'該当する調査　'+visible.size+'件':'一致する調査はありません。';
       filter.dataset.related=includeOthers?'1':'0';
       also.hidden=!related.length;
       also.textContent=includeOthers?'検索語が一致するものに戻す':'出典名だけが一致する'+related.length+'件も表示'
     };
     filter.oninput=()=>{includeOthers=false;apply()};
     if(current.items.length>1||filter.value)host.append(filter,count,also);
     for(const item of current.items){
       const row=el('details');row.className='savedResearch';pairs.push([row,item]);
       const heading=el('summary','検索語「'+item.web.query+'」　'+item.web.at);
       const remove=button('この保存を削除',async()=>{
         if(!live()||!confirm('この調査の保存を削除しますか？ 元の会話は残ります。'))return;
         await books('researchRemove',{id:current.id,key:item.key});
         if(live())await savedResearch(host,true)
       });
       row.dataset.itemKey=item.key;
       row.open=expanded.has(item.key);
       heading.dataset.taskKey='saved-'+item.key;
       remove.dataset.taskKey='remove-'+item.key;
       row.append(heading,el('p',item.answer),searchReferences(item.web,true),remove);host.append(row)
     }
     apply();
     if(focus&&!filter.value)host.querySelector('.savedResearch').open=true;
     if(cursor)Array.from(host.querySelectorAll('[data-task-key]')).find(x=>x.dataset.taskKey===cursor)?.focus({preventScroll:true});
     body.scrollTop=top;
   }catch(e){if(live())host.replaceChildren(el('small',e.message))}
 }
 function jobs(savedFirst=false,existing=null,topic=''){
   const tasks=VoiceActions.tasks(),done=VoiceActions.completed();
   const list=done.map(w=>{
     const row=el('section');row.className='finishedJob';
     const source=w.web?.confirmedPages;
     const info=w.number+'番　'+w.ended+'　'+new Date(w.at).toLocaleTimeString('ja-JP')+'　'+w.term;
     const summary=el('strong',info);row.append(summary);
     if(w.text)row.append(el('span',w.text));
     if(w.web?.sources?.length){
       row.append(el('small','本文 '+(source||0)+'件　検索抜粋 '+(w.web.sources.length-(source||0))+'件'));
       for(const doc of w.web.sources)if(/^https?:\/\//i.test(doc.url)){
         const a=el('a',doc.title);a.href=doc.url;a.rel='noopener noreferrer';a.target='_blank';a.title=doc.url;row.append(a)
       }
     }
     const again=button('もう一度探す',()=>VoiceActions.rerun(w));
     again.dataset.taskKey='retry'+w.number;
     again.disabled=!selection||w.kind==='web'&&!settings.web;
     again.title=again.disabled?'接続先とWeb検索の設定を確認してください。':'同じ条件で再検索します。';
     row.append(again);return row
   });
   const active=tasks.map(w=>{
     const row=el('section'),stop=button('中止',()=>VoiceActions.stopTask(w));
     row.className='activeJob';stop.dataset.taskKey='stop'+w.number;
     stop.setAttribute('aria-label',w.number+'番の作業を中止');
     row.append(el('strong',StrataJobs.label(w)),el('span',w.display),stop);return row
   });
   const saved=existing||el('div');saved.className='savedResearchList';
   page('作業一覧',el('small',tasks.length?'進行中の作業　結果は自動で更新されます。':'進行中の作業はありません。'),
     ...active,saved,
     ...(done.length?[el('h3','この会話での作業'),el('small','最新10件。会話を切り替えると消えます。'),...list]:[]));
   void savedResearch(saved,savedFirst===true,topic)
 }
 async function images(){
  const {options:o,loras}=await call('creation',{op:'info'});
  const change=async loraOne=>{await call('creation',{op:'save',options:{...o,loraOne}});await images()};
  page('画像・LoRA',button('画像作成の設定',()=>{dlg.close();$('openStudio').click()}),el('small',o.image?'LoRA 1　強度 '+o.strengthOne:'画像作成を有効にすると一覧が表示されます。'),button('使わない',()=>change('')),
     ...loras.map(n=>button((o.loraOne===n?'✓ ':'')+n,()=>change(n))),button('詳細画像設定',()=>openTool('artSettings')))
 }
 const sharedKeys=['voiceEngine','transcriptMode','boostTerms','voiceTerms','holdVoice','ttsPurgeEnabled','ttsPurgeSeconds','ttsEngine','ttsDialect','ttsTone','ttsAccent','ttsReadingMode','readTerms','useTerms',
   'readingNumbers','readingContext','readingTech','readingPersonal','emotionLevel','actingLevel','autoEmotion','manualEmotion','backchannel','imageDetail','webLoop','loopSteps','initiative'];
 const tools={main:'会話と添付',openShare:'画面監視・Edge本文',ttsDialect:'方言・語尾',autoEmotion:'感情と表情',ttsReadingMode:'読み方',ttsEngine:'音声合成・GPU',voiceReview:'認識の確認',backchannel:'相づち',proQuiet:'静かな時間',memoryOpen:'長期記憶の詳細',fullSize:'全身アバター',voiceSingle:'マイボイス管理',ttsMode:'演技・朗読',voiceEngine:'音声エンジン',voiceTerms:'認識補正',voiceDiagnostics:'音声診断',proOn:'自発行動',ecoOpen:'Eco',loopSteps:'反復検索',imageDetail:'画像の読み取り',modelSettings:'モデル詳細',historyBackup:'詳細履歴の復元',configExport:'詳細設定の移行'};
 let origin='',bridge=null,resume=false,closing=Promise.resolve();
 async function openTool(tool,files=[]){
  idleOnly();
  if(selection?.lan&&!confirm('詳細ツールでも選択中の別PCを利用します。送信した質問と参照する履歴が別PCに渡ります。開きますか？'))return;
  await closing;
  const data=selection?await books('list'):null;
  const result=await call('workspace',{shared:true});
  origin=new URL(result.url).origin;
  bridge={tool,files,id:data?.id,rows:contextRows(data?.rows||[]),connection:selection?.connection,model:selection?.model,
    url:result.url,linked:false,opened:false,attempt:0};
  if(audio.input&&!audio.input.paused){audio.pauseInput(true);resume=true}
  window.StandardEco?.suspend();
  dlg.close();$('toolState').textContent='準備中…';panel.showModal();frame.inert=true;frame.src=result.url;
  const opening=bridge;
  opening.deadline=setTimeout(()=>{
    if(bridge===opening&&!opening.opened)$('toolState').textContent='準備に時間がかかっています。会話に戻って開き直せます。';
  },15000)
 }
 frame.addEventListener('load',()=>{
   const b=bridge;if(!b||b.linked||!panel.open)return;
   clearTimeout(b.retry);
   b.retry=setTimeout(()=>{
     if(bridge!==b||b.linked||!panel.open)return;
     if(!b.attempt++){frame.src=b.url;return}
     clearTimeout(b.deadline);
     $('toolState').textContent='詳細ツールを読み込めませんでした。「会話に戻る」で開き直してください。';
   },500)
 });
 function post(message){frame.contentWindow.postMessage(message,origin)}
 window.addEventListener('message',safe(async e=>{
   if(!bridge||e.source!==frame.contentWindow||e.origin!==origin)return;
   const d=e.data;
   if(d.type==='linked'){bridge.linked=true;clearTimeout(bridge.retry);return}
   if(d.type==='available'&&!bridge.opened){
    bridge.linked=true;bridge.opened=true;clearTimeout(bridge.retry);clearTimeout(bridge.deadline);
    frame.inert=false;
    const t=prefs();
    post({type:'open',sharedKeys,files:bridge.files,draft:$('text').value,tool:bridge.tool,rows:bridge.rows.map(r=>({role:r.role,content:r.heard??r.content})),prefs:{ttsReadingMode:'auto',...t.detail,ttsEnding:t.talkEnding==='auto'?'':t.talkEnding,userName:t.userName,userReading:t.userReading,system:t.systemPrompt,ttsRate:t.ttsRate,ttsVolume:t.volume,ttsCharacter:settings.voice,temp:t.temperature,top:t.topP,topK:t.topK,limit:t.maxTokens,samplingAuto:t.samplingAuto,webDefault:settings.web?'always':'off'},notes:selection?.lan&&!t.remoteNotes?'':t.notes});
    $('toolState').textContent=tools[bridge.tool]||'詳細ツール'
   }
   if(d.type==='memo-copy'){
     const m=d.item;
     if(!confirm('通常画面の記憶に追加しますか？ キャラクター全員で共有します。\n'+m.text))return;
     const data=await call('memos');
     if(!data.items.some(r=>r.text===m.text))await call('memos',{previous:data.previous,items:[...data.items,m]});
     await sync();$('toolState').textContent='通常画面の記憶に保存しました。';return
   }
   if(d.type==='busy')$('toolState').textContent='処理を終了してから戻ってください。';
   if(d.type==='return'){
    if(bridge.tool==='voiceReview'&&typeof d.draft==='string'){
      $('text').value=d.draft;$('text').dispatchEvent(new Event('input'))
    }
    if(bridge.id&&d.pairs.length&&selection?.connection===bridge.connection&&selection.model===bridge.model){
      const changed=await books('append',{id:bridge.id,pairs:d.pairs});bridge.id=null;if(bridge.files.length)$('text').value='';showHistory(changed.rows)
    }
    const t=d.prefs;if(t&&Object.keys(t).length){
     const next={...settings,tuning:{...prefs()}};
     for(const [k,v] of Object.entries({userName:'userName',system:'systemPrompt',ttsRate:'ttsRate',ttsVolume:'volume',temp:'temperature',top:'topP',topK:'topK',limit:'maxTokens',samplingAuto:'samplingAuto'}))if(k in t)next.tuning[v]=t[k];
     const detail={...next.tuning.detail};
     for(const key of sharedKeys)if(key in t)detail[key]=t[key];
     next.tuning.detail=detail;
     if('ttsEnding' in t)next.tuning.talkEnding=t.ttsEnding||'auto';
     if('userReading' in t)next.tuning.userReading=t.userReading;
     if(info.voices.some(v=>v.id===t.ttsCharacter))next.voice=t.ttsCharacter;
     if(t.webDefault)next.web=t.webDefault!=='off';
     try{await applySettings(next)}catch(error){panel.close();warning('共通設定の反映に失敗しました。'+error.message);return}
    }
    panel.close()
   }
 }));
 panel.oncancel=e=>{e.preventDefault();$('returnStandard').click()};
 $('returnStandard').onclick=()=>{if(bridge){if(!bridge.opened)panel.close();else post({type:'finish'})}};
 window.openEcoPanel=()=>openTool('ecoOpen');
 window.openDocuments=files=>openTool('main',files);
 panel.onclose=()=>{clearTimeout(bridge?.retry);clearTimeout(bridge?.deadline);closing=call('close-tool',{}).catch(e=>warning(e.message));bridge=null;frame.removeAttribute('src');if(resume&&audio.input){audio.pauseInput(false);primeVoice(true)}resume=false;window.StandardEco?.sync()};
 $('workspace').onclick=home;
 const quick=button('履歴',historyPage);quick.id='quickHistory';$('shareTab').before(quick);
})()

// Only the main chat presents new reminders when the full workspace is closed.
// Never put notifications, quoted files or model output back through the action parser.
window.StandardEco=(()=>{
 const box=$('localNotice'),body=$('noticeText'),cfg=()=>prefs().detail?.initiative;
 const rpc=(op,data={},signal)=>call('initiative',{op,...data},signal);
 let timer=0,seq=0,later=0,hide=0,idea=null,thinking=null,nextAside=0;
 const active=()=>cfg()?.eco&&!$('extended').open;
 const speaking=()=>current||audio.playing||audio.input?.voice||audio.input?.paused||StrataCreate.playing();
 const idleNow=()=>!document.querySelector('dialog[open]')&&!$('text').value.trim()&&!speaking()&&!saving;
 const quiet=()=>ecoRules.quiet(cfg());
 const stamp=ms=>new Date(ms).toLocaleString('ja-JP',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});
 function dismiss(){
   box.hidden=true;clearTimeout(hide);
   if(current?.aside)cancel()
 }
 $('noticeHide').onclick=dismiss;
 $('noticeOpen').onclick=safeOpen;
 async function safeOpen(){
   dismiss();
   try{await window.openEcoPanel()}catch(e){warning(e.message)}
 }
 function present(kind,text){
   if(!active())return;
   const alarm=kind==='alarm';
   if(!alarm&&(!box.hidden||!idleNow()||quiet()))return;
   const o=cfg(),audible=!!(o.On&&(!alarm||o.Alarm)&&o.Mode!=='text'&&!quiet()&&idleNow()&&settings.speech&&info.tts);
   const show=()=>{body.textContent=(alarm?'通知　':'')+text;box.hidden=false;
     clearTimeout(hide);if(!alarm)hide=setTimeout(dismiss,18000)};
   if(alarm||o.Mode!=='voice'||!audible)show();
   if(audible){
     const run=begin(false);run.aside=true;run.selection=selection;
     void speak(text,run).catch(()=>{if(run===current)show()}).finally(()=>finish(run))
   }
 }
 function suspend(){
   clearTimeout(timer);++seq;
   cancelAside()
 }
 function sync(){
   clearTimeout(timer);
   const version=++seq;
   if(!active()){
     if(!cfg()?.eco){dismiss();cancelAside()}
     return
   }
   async function poll(){
     if(version!==seq||!active())return;
     try{
       const data=await rpc('pending');
       if(version!==seq||!active())return;
       if(data.due?.length){
         const list=data.due;
         present('alarm',list.map(i=>i.body.slice(0,80)).slice(0,2).join(' ／ ')+(list.length>2?' ほか'+(list.length-2)+'件':''));
         await rpc('received',{ids:list.map(i=>i.id)})
       }
       if(data.next&&version===seq)timer=setTimeout(poll,Math.min(60000,Math.max(120,data.next-Date.now()+35)))
     }catch(e){
       if(version===seq&&active()){warning(e.message);timer=setTimeout(poll,30000)}
     }
   }
   void poll()
 }
 function cancelAside(){
   clearTimeout(later);idea=null;
   if(thinking){
     const item=thinking;thinking=null;item.control.abort();
     void call('stop',{job:item.job}).catch(()=>{})
   }
 }
 function conversation(r){
   cancelAside();
   const o=cfg();
   if(!active()||!o.On||!o.Chat||quiet()||!r.saved||r.local||r.muted||r.failed||!r.turn||!prefs().turns||prefs().contextMode==='off')return;
   const [delay,gap]=ecoRules.delays[o.Pace];
   const due=Math.max(Date.now()+delay*60000,nextAside);
   if(due>Date.now()+(delay+5)*60000)return;
   const target=idea={row:r.row,at:due,model:selection,who:settings.voice};
   const valid=()=>active()&&cfg().On&&cfg().Chat&&!quiet()&&idea===target&&target.row===rows.at(-1)&&
     target.model===selection&&target.who===settings.voice&&Date.now()<due+120000;
   async function reflect(){
     if(!valid())return;
     if(!idleNow()||!box.hidden){later=setTimeout(reflect,3000);return}
     const item=thinking={job:crypto.randomUUID(),control:new AbortController()};
     try{
       const out=await rpc('aside',{...selection,job:item.job,turn:r.turn},item.control.signal);
       if(valid()&&out.line&&idleNow()){
         nextAside=Date.now()+gap*60000;
         present('aside',out.line)
       }
     }catch{}finally{if(thinking===item){thinking=null;idea=null}}
   }
   later=setTimeout(reflect,Math.max(0,due-Date.now()))
 }
 async function handle(q,reply){
   if(typeof ecoRules==='undefined')return false;
   const parsed=ecoRules.route(q);
   if(!parsed||!['alarm','alarms','invalid','notes','note'].includes(parsed.kind))return false;
   if(!active()){
     if(parsed.kind==='note')return false;
     reply('通知や一覧を使うには、機能一覧の「Eco」をオンにしてください。');return true
   }
   if(parsed.kind==='invalid'){reply('時刻を確認してください。これからの日時を指定できます。');return true}
   if(parsed.kind==='note'&&!/^(?:Eco|エコ)(?:に|の|で|、|:|：)/i.test(q)&&!/^メモ[：:、 ]/.test(q))return false;
   const start=selection;
   const data=await rpc(parsed.kind,{due:parsed.due,body:parsed.body});
   if(parsed.kind==='alarm')sync();
   if(start!==selection)return true;
   if(parsed.kind==='note')reply('Ecoにメモしました。');
   else if(parsed.kind==='alarm')reply(stamp(parsed.due)+'にお知らせします。');
   else {
     const alerts=parsed.kind==='alarms';
     reply(data.count?data.items.map(i=>(alerts?stamp(i.due)+'　':'')+i.body.slice(0,100)).join('\n')+(data.count>data.items.length?'\nほか'+(data.count-data.items.length)+'件':''):
       alerts?'これからの通知はありません。':'Ecoのメモはまだありません。')
   }
   return true
 }
 document.addEventListener('input',cancelAside,true);
 document.addEventListener('pointerdown',cancelAside,true);
 document.addEventListener('keydown',cancelAside,true);
 window.addEventListener('pagehide',suspend);
 if(settings)sync();
 return {handle,sync,suspend,cancelAside,conversation}
})();
