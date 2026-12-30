'use strict';
window.memoryUI=(()=>{
 const dlg=$('memoryDialog'),keys=['memoryMode','memAmount','memShare'],flags=['instant','memArt','memSong','memRemote','memConfirm'];
 const modes={off:'オフの間は保存も参照もしません。登録済みの内容は管理画面で削除できます。',manual:'「猫の名前はミント。覚えておいて」と話すか、画面上部の「記憶」から登録します。',auto:'手動登録に加え、会話の切れ目に、明確な好みや決定事項をこのPCで整理します。それ以外は音声会話の終了後に扱います。出来事は90日、趣味・使用環境・プロジェクトは180日、その他は無期限です。'};
 const on=()=>['manual','auto'].includes(opts.memoryMode);
 let draftPrivate=false,queue=[],timer,running=false,epoch=0,editingRow,offset=0,ids,serial=0;
 const privateNow=()=>current?!!current.memoryPrivate:draftPrivate;
 const speaker=o=>o?.ttsCharacter||'anonymous';
 const scope=(o=opts)=>o.memShare==='individual'||o.memShare==='hybrid'&&o.memByVoice?.[speaker(o)]==='personal'?speaker(o):'*';
 let targets={},selectedSpeaker='';
 function showTarget(){
  selectedSpeaker=speaker({ttsCharacter:$('ttsCharacter').value});
  $('memCharacterRow').hidden=$('memShare').value!=='hybrid';
  $('memTarget').value=targets[selectedSpeaker]||'shared';
  $('memTargetHelp').textContent=character(selectedSpeaker)+' の設定です。例「好きな色は青。この子だけに覚えて」。過去の登録やチャット履歴は変わりません。';
 }
 $('memTarget').onchange=()=>{targets[selectedSpeaker]=$('memTarget').value};
 $('memShare').onchange=showTarget;
 let hold=false,undoToken='',pending=[];
 const once=()=>on()&&!privateNow()&&hold;
 function takeOnce(){
  if(!once())return false;
  hold=false;refresh();return true;
 }
 async function call(action,data={}){
  const r=await api('memory',{...data,action});
  if(r.undoToken||['undo','forgetAll','import'].includes(action)){
   undoToken=r.undoToken||'';$('memUndo').hidden=!undoToken;
  }
  return r;
 }
 function propose(item,auto){
  pending=pending.filter(x=>x.item.body!==item.body||x.item.scope!==item.scope);
  pending.push({item,auto});
  review();refresh();
 }
 function review(){
  const list=$('memReview');list.replaceChildren();
  list.hidden=!pending.length||!on()||privateNow();
  if(list.hidden)return;
  list.append(node('strong','','保存する候補 · '+pending.length),node('small','','　未保存の候補は終了時に消えます。'));
  for(const entry of pending){
   const {item,auto}=entry,row=node('div','memBar');
   const drop=()=>{pending=pending.filter(x=>x!==entry);review();refresh()};
   const keep=button('保存',null,safe(async()=>{
    if(!on()||privateNow()||!pending.includes(entry))return;
    keep.disabled=true;
    try{
     if(item.chat&&!chats.some(c=>c.id===item.chat&&!c.memoryPrivate&&c.messages[item.turn]?.content===item.body)){
      drop();$('memInfo').textContent='元の会話が変わったので候補を取り下げました。';return;
     }
     if(auto){
      const r=await call('auto',{items:[item]});
      if(!r.items.length){drop();$('memInfo').textContent='登録済みの内容は変更しませんでした。';return}
     }else if(!await store(item))return;
     drop();ids=null;offset=0;await load();
    }finally{keep.disabled=false}
   }));
   keep.classList.add('primary');
   row.append(node('span','',character(item.scope)+' · '+item.body),keep,button('見送り',null,drop));
   list.append(row);
  }
 }
 function spec(question,usage='chat',owner){
  if(!on()||privateNow()||usage==='chat'&&current?.messages.at(-2)?.memorySkipped||!config||!opts.memRemote&&!['lm-local','strata-local'].includes(config.endpoint)||
    usage==='art'&&!opts.memArt||usage==='song'&&!opts.memSong)return;
  const prev=usage==='chat'&&opts.turns!==0&&opts.contextMode!=='off'&&current?.messages.at(-3)?.memoryRefs;
  return {question,ecoLimit:opts.eco?window.ecoUI?.plan().count:undefined,previous:prev||undefined,mode:opts.memoryMode,speaker:speaker(owner?.voiceSettings||opts),
    share:opts.memShare,amount:opts.memAmount,remote:opts.memRemote,endpoint:config.endpoint,
    art:opts.memArt,song:opts.memSong,reset:!!current?.messages.at(-2)?.topicStart||pendingTopic(current)};
 }
 function display(){
  $('memHelp').textContent=modes[$('memoryMode').value];$('memOptions').hidden=$('memoryMode').value==='off';
 }
 $('memoryMode').onchange=display;
 function fill(o){for(const k of keys)$(k).value=o[k];for(const k of flags)$(k).checked=o[k];targets={...o.memByVoice};display();showTarget()}
 function commit(){
  const policy=()=>JSON.stringify([opts.memoryMode,opts.memConfirm,opts.memRemote,opts.memShare,opts.memByVoice||{}]);
  const previous=policy();
  opts.memByVoice=targets;
  for(const k of keys)opts[k]=$(k).value;for(const k of flags)opts[k]=$(k).checked;
  if(!on()||!opts.memConfirm)pending=[];
  if(!on())hold=false;
  if(policy()!==previous)cancel(true);
  refresh();
 }
 function state(){return opts.instant&&opts.turns!==0&&!pendingTopic(current)&&focus.inspect(current?.messages||[])}
 let shown;
 function refresh(){
  $('memoryOpen').hidden=!on();
  $('memoryOpen').textContent=privateNow()?'記憶 休止':hold?'次は休止':pending.length?'記憶候補 '+pending.length:'記憶';
  const s=state(),row=$('focusRow'),pick=$('focusPick');
  row.hidden=!s?.list?.length;
  if(row.hidden){shown=null;return}
  if(shown!==s.anchor){
   shown=s.anchor;pick.replaceChildren();
   if(s.list.length>1)pick.add(new Option('番号で選択','-1'));
   s.list.forEach((t,i)=>pick.add(new Option((i+1)+' · '+t,i)));
  }
  pick.value=String(s.index);pick.title=s.list[s.index]||'画像の候補を選択';
 }
 function apply(plan,rows){
  if(!plan||!(plan.cancelFocus||Number.isInteger(plan.pick)))return;
  const s=focus.inspect(rows);
  if(!s)return;
  if(plan.cancelFocus)focus.dismiss(s);else focus.choose(s,plan.pick);
  refresh();
 }
 function rememberChoice(){
  if(current&&!job&&chats.some(c=>c.id===current.id))save(current).catch(e=>notice(message(e)));
 }
 $('focusPick').onchange=e=>{const s=state();if(s){focus.choose(s,+e.target.value);refresh();rememberChoice()}};
 $('focusDrop').onclick=()=>{focus.dismiss(state());refresh();rememberChoice()};
 function schedule(ms=window.voiceTalk?.active()?900:15000){
  clearTimeout(timer);
  if(queue.length&&(!window.voiceTalk?.active()||queue.some(x=>!x.deferred)))timer=setTimeout(flush,ms);
 }
 function cancel(drop=false){
  epoch++;
  if(running)void api('memory-stop').catch(()=>{});
  if(drop)queue=[];
  schedule();
 }
 function observe(chat,body,source=opts){
  if(opts.memoryMode!=='auto'||chat.memoryPrivate||chat.messages.at(-2)?.memorySkipped||body.length>240||/[?？]|覚えて|忘れて|検索して|記憶しない|しないで/.test(body))return;
  const item={body,chat:chat.id,turn:chat.messages.length-2,scope:scope(source),endpoint:config.endpoint,model:$('model').value};
  queue.push(item);schedule();
 }
 async function flush(){
  const voice=!!window.voiceTalk?.active();
  if(running||job||switching||changingServer||speech||voice&&!voiceTalk.available()){schedule();return}
  if(opts.memoryMode!=='auto'){queue=[];return}
  const stamp=epoch,batch=(voice?queue.filter(x=>!x.deferred):queue).slice(0,8);
  if(!batch.length)return;
  const valid=x=>chats.some(c=>c.id===x.chat&&!c.memoryPrivate&&!c.messages[x.turn]?.memorySkipped&&c.messages[x.turn]?.content===x.body);
  const items=batch.filter(valid),drop=new Set(batch);
  const finish=()=>{queue=queue.filter(x=>!drop.has(x))};
  if(!items.length){finish();schedule();return}
  running=true;
  try{
   const model=$('model').value,same=items.every(x=>x.endpoint===config.endpoint&&x.model===model&&(x.scope==='*'||x.scope===speaker(opts)));
   // During an active call the server only extracts self-contained fields.
   // All other eligible remarks wait for the existing idle-time classifier.
   const data=await api('memory-assist',{items,duringVoice:voice,spec:!voice&&same&&!opts.eco?spec(''):undefined,model});
   if(stamp!==epoch||job||opts.memoryMode!=='auto'||voice&&!voiceTalk.available())return;
   if(voice)for(const i of data.defer||[]){
    if(items[i]){items[i].deferred=true;drop.delete(items[i])}
   }
   const saved=data.items.filter(valid);
   if(opts.memConfirm){
    for(const item of saved)propose(item,true);
   }else if(saved.length){
    const changes=await call('auto',{items:saved});
    // The user can open the list after the reply, while auto-save is in
    // flight. Refresh the current filters without closing an open edit.
    if(stamp===epoch&&dlg.open&&changes.items?.length)await load();
   }
   if(stamp===epoch)finish();
  }catch(e){
   if(stamp===epoch){
    if(voice)for(const x of batch)x.deferred=true;
    else finish();
    notice('記憶を整理できませんでした。'+message(e));
   }
  }finally{running=false;schedule(window.voiceTalk?.active()?1200:4000)}
 }
 async function store(data){
  let r=await call('save',data);
  if(r.conflict){
   const c=r.conflict;
   if(data.id)throw Error('同じ項目が登録されています。一覧から該当する記憶を編集してください。');
   if(!confirm('保存済みの内容を更新しますか？\n'+c.body+'\n→ '+data.body))return;
   r=await call('save',{...data,id:c.id,revision:c.revision,pinned:data.pinned??!!c.pinned});
  }
  return r;
 }
 function handle(text,turn){
  const o=turn?.voiceSettings||opts;
  const raw=text.trim().replace(/[。、！! ]+$/u,'');
  const personal=/(?:この子|あなた|君)だけに(?:覚えて|記憶して|忘れて)/u.test(raw);
  const q=personal?raw.replace(/(?:この子|あなた|君)だけに(?=覚えて|記憶して|忘れて)/u,''):raw;
  const target=personal?speaker(o):scope(o);
  const put=q.match(/^(.*?)(?:と|を|って|ことを|[、。 ]+)?(?:覚えて(?:おいて)?|記憶して)(?:ください|ね)?$/u);
  if((!on()&&!put)||/^(?:今の(?:話|指示)|前の(?:話|指示)|さっきの(?:話|指示))/.test(q)&&q.includes('忘れて'))return;
  const del=q.match(/^(.{1,100}?)(?:のこと)?(?:は|を|、)?忘れて(?:ください|ね)?$/u);
  if(!put&&!del||/と言って|翻訳して|を英訳|という(?:台詞|セリフ)|の意味/.test(q))return;
  return (async()=>{
   let label;
   try{
    if(!on())label='長期記憶はオフです。チャット設定の「記憶」で変更できます。';
    else if(privateNow())label='このチャットでは長期記憶を休止しています。画面上部の「記憶」から再開できます。';
    else if(takeOnce())label='今回は長期記憶を変更しませんでした。次から通常どおり使えます。';
    else if(personal&&o.memShare==='shared')label='共有範囲が「全員で共有」のため、個別の記憶は変更しませんでした。';
    else if(put){
     let body=put[1],source;
     if(!body||/^(これ|それ|今の|さっきの|このこと)$/.test(body)){
      const m=!pendingTopic(current)&&topic.section(current?.messages||[]).findLast(x=>x.role==='user'&&!x.artRequest);
      body=m&&!m.memorySkipped?m.content:null;source=body&&{chat:current.id,turn:current.messages.indexOf(m)};
     }
     if(!body)label='覚えておく内容を教えてください。';
     else if(opts.memConfirm){
      propose({body,scope:target,...source},false);
      label='画面上部の「記憶候補」で内容を確認して保存してください。';
     }else label=await store({body,scope:target,...source})?(target==='*'?'長期記憶に登録しました。':character(target)+' 専用の記憶に登録しました。'):'更新を取り消しました。';
    }else{
     const query=del[1],r=await call('list',{query,scope:target});
     if(r.count===1&&confirm('長期記憶から削除しますか？ 元の会話は残ります。\n'+r.items[0].body)){
      cancel(true);await call('delete',r.items[0]);label='記憶を削除しました。';
     }else{label=r.count?'「記憶」から削除する項目を選べます。':'該当する記憶が見つかりません。';if(r.count>1)open(null,query)}
    }
    if(!turn&&$('prompt').value===text&&on()&&!privateNow())input('');
   }catch(e){label=message(e)}
   notice(label,true);return {artNotice:true,content:label};
  })();
 }
 const cats=['プロフィール','好み','趣味','使用環境','プロジェクト','決定事項','出来事'];
 function options(id,first,values){
  const s=$(id);s.replaceChildren();if(first)s.add(new Option(first,''));
  for(const [v,label] of values)s.add(new Option(label,v));
 }
 function character(id){return id==='*'?'共通':id==='anonymous'?'声の指定なし':desk.presets[id]?.name||namedVoices[id]?.[0]||id}
 function open(filter=null,q=''){
  const list=[...new Set(['*',speaker(opts),...Object.keys(namedVoices),...Object.keys(desk.presets)])].map(v=>[v,character(v)]);
  options('memScope',null,list);options('memScopeFilter','全員',list);
  options('memCategory','自動分類',cats.map(c=>[c,c]));options('memFilter','すべての分類',cats.map(c=>[c,c]));
  $('memPrivate').checked=privateNow();$('privateRow').hidden=!on()||$('settings').open;
  $('memOnce').checked=once();$('onceRow').hidden=$('privateRow').hidden||privateNow();
  review();
  $('memPrefs').hidden=$('settings').open;$('memAdd').hidden=!on()||privateNow();
  $('memForm').hidden=true;$('memFind').value=q;ids=filter;offset=0;
  if(!dlg.open)dlg.showModal();load();
 }
 function edit(r){
  editingRow=r;$('memForm').hidden=false;$('memBody').value=r?.body||'';
  $('memCategory').value=r?.category||'';$('memScope').value=r?.scope||scope();
  if(!$('memScope').value)$('memScope').add(new Option(r.scope,r.scope,true,true));
  $('memDays').value=r?.expires?Math.max(1,Math.ceil((r.expires-Date.now()/1000)/86400)):0;
  $('memPin').checked=!!r?.pinned;$('memPin').onchange();$('memBody').focus();
 }
 function safe(fn){return async e=>{e?.preventDefault();try{await fn(e)}catch(err){$('memInfo').textContent=message(err)}}}
 const load=safe(async()=>{
  const n=++serial,data=await call('list',{query:$('memFind').value,scope:$('memScopeFilter').value,category:$('memFilter').value,skip:offset,ids});
  if(n!==serial)return;
  $('memRows').replaceChildren();$('memPrev').disabled=!offset;$('memNext').disabled=offset+50>=data.count;
  $('memInfo').textContent=(ids?'この回答で参照した記憶　':'')+data.count+'件　'+(data.bytes/1048576).toFixed(2)+' MiB';
  for(const r of data.items){
   const row=node('section'),bar=node('div','memBar');
   const until=r.expires?'期限 '+new Date(r.expires*1000).toLocaleDateString('ja-JP'):'無期限';
   row.append(node('div','',r.body),bar);
   if(window.copyStandardMemo)bar.append(button('通常画面の記憶に追加',null,()=>{
    const until=r.expires?new Date(r.expires*1000).toLocaleDateString('sv-SE'):'';
    window.copyStandardMemo({text:r.body.replace(/[\r\n]+/g,' '),category:r.category,pin:!!r.pinned,until})
   }));
   const when=r.updated?'更新 '+new Date(r.updated*1000).toLocaleString('ja-JP',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
   bar.append(node('small','',[r.pinned?'固定':'',character(r.scope),r.category,r.origin==='auto'?'自動':'手動',when,until].filter(Boolean).join(' · ')));
   const source=chats.find(c=>c.id===r.chat);
   if(source&&!$('settings').open)bar.append(button('元の会話',null,()=>{if(!job){dlg.close();select(source);$('messages').children[r.turn]?.scrollIntoView({block:'center'})}}));
   bar.append(button('編集',null,()=>edit(r)),button('削除',null,safe(async()=>{
    if(confirm('長期記憶から削除しますか？ 元の会話は残ります。\n'+r.body)){cancel(true);await call('delete',r);$('memForm').hidden=true;load()}
   })));
   $('memRows').append(row);
  }
 });
 $('memOnce').onchange=()=>{hold=$('memOnce').checked;refresh()};
 $('memUndo').onclick=safe(async()=>{
  if(!undoToken)return;
  cancel(true);await call('undo',{token:undoToken});
  $('memForm').hidden=true;ids=null;offset=0;await load();
  $('memInfo').textContent+='　変更を取り消しました。';
 });
 $('memPrivate').onchange=safe(async()=>{
  cancel(true);const value=$('memPrivate').checked;
  if(current){current.memoryPrivate=value;await save(current)}else draftPrivate=value;
  hold=false;$('memOnce').checked=false;$('onceRow').hidden=value;
  if(value&&current)pending=pending.filter(x=>x.item.chat!==current.id);
  review();
  $('memAdd').hidden=value;$('memForm').hidden=true;refresh();
 });
 $('memoryOpen').onclick=$('manageMemory').onclick=()=>open();
 $('memClose').onclick=()=>dlg.close();
 $('memPrefs').onclick=()=>{if(!$('prefs').disabled){dlg.close();$('prefs').click();settingsPages.reveal($('memoryMode'))}};
 $('memPin').onchange=()=>{const pin=$('memPin').checked;$('memDays').disabled=pin;if(pin)$('memDays').value=0};
 $('memAdd').onclick=()=>edit(null);$('memCancel').onclick=()=>{$('memForm').hidden=true};
 $('memForm').onsubmit=safe(async()=>{
  const r=editingRow;
  if(await store({id:r?.id,revision:r?.revision,body:$('memBody').value,category:$('memCategory').value,scope:$('memScope').value,days:+$('memDays').value,pinned:$('memPin').checked})){
   $('memForm').hidden=true;ids=null;offset=0;load();
  }
 });
 for(const k of ['memFind','memFilter','memScopeFilter'])$(k).oninput=()=>{ids=null;offset=0;load()};
 $('memPrev').onclick=()=>{offset=Math.max(0,offset-50);load()};$('memNext').onclick=()=>{offset+=50;load()};
 $('memWipe').onclick=safe(async()=>{
  if(!confirm('全員分の長期記憶をすべて削除します。会話履歴は残ります。よろしいですか？'))return;
  cancel(true);await call('forgetAll',{confirm:true});pending=[];refresh();open();
 });
 $('memBackup').onclick=safe(async()=>{
  const {items}=await call('export');
  const a=node('a');a.download='Strata-memory.json';
  a.href=URL.createObjectURL(new Blob([JSON.stringify({format:'strata-memory-1',items},null,2)],{type:'application/json'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
 });
 $('memRestore').onclick=()=>$('memFile').click();
 $('memFile').onchange=safe(async e=>{
  const f=e.target.files[0];e.target.value='';if(!f||!confirm('重複は上書きせず、記憶を追加しますか？'))return;
  const data=JSON.parse(await f.text()),r=await call('import',{format:data.format,items:data.items});
  await load();$('memInfo').textContent+='　追加 '+r.added+'件、スキップ '+r.skipped+'件';
 });
 return {showTarget,addDraft(body){open();edit();$('memBody').value=body},fill,commit,spec,handle,observe,refresh,apply,cancel,schedule,flush,open,privateNow,once,takeOnce,deleted(ids){
  pending=pending.filter(x=>!ids.includes(x.item.chat));undoToken='';$('memUndo').hidden=true;refresh();
 },resetDraft(){hold=false;draftPrivate=false;schedule(4000)}};
})();
