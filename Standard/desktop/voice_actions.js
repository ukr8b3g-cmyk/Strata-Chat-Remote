'use strict';
// The ordinary chat owns the session. The same pure engines drive the full workspace.
window.VoiceActions=(()=>{
 const work=new StrataJobs.WorkList(),recent=[];
 // Retain one ordinary search for local replay, scoped to the displayed
 // conversation. A completed background search also replaces that pointer.
 let lastSearch=null,requestedSearch=null,settingFocus=null,numberFocus=null;
 // One spoken quotation stays local even when the user pauses until
 // the application asks for the words. Clear it on stop, scope or input change.
 let listeningForQuote=false,routeGuide=null;
 async function keepResearch(web,answer){
   const {review,...metadata}=web;
   const result=await call('books',{...selection,action:'researchKeep',id:web.book,web:metadata,answer});
   window.refreshStrataTasks?.();
   return result
 }
 function rememberGuide(web){
   routeGuide=web?.walk&&web.sources?.length&&web.provider?.endsWith('交通案内の照合')?
     {web,anchor:rows.at(-1)}:null;
 }
 function rememberSearch(web,answer){
   rememberGuide(web);
   if(web?.sources?.length&&answer)lastSearch={web,text:answer,kind:'web',term:web.query,anchor:rows.at(-1)}
 }
 function archive(w,ended){
   // A ready result can still be cancelled while waiting for a gap in speech.
   // Its state is useful in the list, its unannounced content is not.
   const result=ended==='中止'?null:w.result;
   recent.unshift({kind:w.kind,number:w.number,term:w.display,ended,at:Date.now(),
     text:result?.web?String(result.answer||''):String(result?.answer||'').slice(0,900),web:result?.web});
   recent.length=Math.min(10,recent.length);
   if(ended==='完了'&&recent[0].web?.sources?.length){lastSearch={...recent[0],anchor:rows.at(-1)};rememberGuide(recent[0].web)}
 }
 let awaitingNote=0,recentMemo,eventFocus,lastField,review, timer, mark, candidate, frame, active, suggestion, latestMedia, epoch=0;
 function status(){
   const el=$('workStatus'),items=work.items();
   if(el)el.textContent=items.length<=1?(items.map(StrataJobs.label)[0]||''):items.length+'件進行中';
   window.refreshStrataTasks?.()
 }
 function close(w,record=true){
   if(requestedSearch===w)requestedSearch=null;
   if(record&&work.current(w))archive(w,w.state==='reporting'?(w.result?.error?'失敗':'完了'):'中止');
   if(w.state==='working')void call('stop',{job:w.id}).catch(()=>{});
   work.close(w,'closed');status();
 }
 function clearReferences(){
   listeningForQuote=false;
   // Do not stop independent jobs, timers or a shared window.
   awaitingNote=0;eventFocus=recentMemo=lastField=settingFocus=numberFocus=null;
   mark=candidate=active=suggestion=latestMedia=null;
   lastSearch=requestedSearch=routeGuide=null;
 }
 function reset(all=true){
   listeningForQuote=false;
   epoch++;review=null;awaitingNote=0;eventFocus=recentMemo=settingFocus=numberFocus=null;lastField=null;clearTimeout(timer);stopShare();
   for(const w of work.items())close(w,false);
   if(all){recent.length=0;lastSearch=routeGuide=null}
   status();
   if(all){mark=candidate=active=suggestion=latestMedia=null}
 }
 function stopShare(){
   frame?.srcObject?.getTracks().forEach(t=>t.stop());frame=null;
   if(!$('shareTab'))return;
   $('shareTab').textContent='画面共有';$('shareTab').setAttribute('aria-pressed','false');
 }
 $('shareTab').onclick=async()=>{
   if(frame)return stopShare();
   if(!selection||selection.vision===false)return warning('画像対応モデルに接続してください。');
   const turn=epoch;
   try{
     const stream=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});
     if(turn!==epoch){stream.getTracks().forEach(t=>t.stop());return}
     frame=document.createElement('video');frame.muted=true;frame.srcObject=stream;
     stream.getVideoTracks()[0].onended=stopShare;
     $('shareTab').textContent='画面共有を停止';$('shareTab').setAttribute('aria-pressed','true');
     await frame.play();
   }catch(e){stopShare();warning('画面を共有できませんでした。共有対象を選んでください。')}
 };
 function capture(){
   if(!frame.videoWidth||frame.srcObject.getVideoTracks()[0]?.readyState!=='live')throw Error('共有画面を取得できません。');
   const c=document.createElement('canvas'),k=Math.min(1,1600/Math.max(frame.videoWidth,frame.videoHeight));
   c.width=frame.videoWidth*k;c.height=frame.videoHeight*k;
   c.getContext('2d').drawImage(frame,0,0,c.width,c.height);
   return c.toDataURL('image/jpeg',.88);
 }
 addEventListener('pagehide',()=>reset());
 function stopWeb(){
   if(review?.w?.kind==='web')review=null;
   for(const w of work.items())if(w.kind==='web')close(w)
 }
 function say(q,line,read=true,spokenLine=line){
   if(q)message('user',q);
   const el=message('assistant',line);refresh();
   if(read&&!current&&settings.speech&&info.tts&&audio.input&&!StrataCreate.playing()){
     const r=begin(false);r.selection=selection;r.announcement=true;
     (async()=>{
       for(const chunk of spokenLine.match(/[\s\S]{1,200}/gu)||[]){
         if(current!==r)break;
         if(/[\p{L}\p{N}]/u.test(chunk))await speak(chunk,r);
       }
     })().catch(e=>{if(current===r)warning(e.message)}).finally(()=>finish(r));
   }
   return el;
 }
 function drain(){
   clearTimeout(timer);
   if(!work.size)return;
   if(!current&&!audio.input?.voice&&!audio.input?.paused&&!StrataCreate.playing()&&!review){
     const w=work.claim();
     if(w){
       const line=w.direct&&work.size===1?w.result.answer:w.number+'番、'+w.display+'。'+w.result.answer;
       const short=w.result.spoken||(w.result.web?StandardSkills.spokenSearch(w.result.answer):w.result.answer);
       const el=say('',line,true,(w.kind==='web'||work.size>1?w.number+'番。':'')+short);
       if(w.result.web){
         const links=searchReferences(w.result.web,true);
         el.after(links);offerResearchSave(links,w.result.web,w.result.answer);
       }
       close(w);
     }
   }
   if(work.size)timer=setTimeout(drain,350);
 }
 function start(q,kind,term,prior,direct=false,readAnchor=null){
   if(kind==='web'&&!settings.web)return say(q,'Web検索はオフです。');
   if(!term)return say(q,'検索する言葉を指定してください。');
   if(prior?.state==='working')void call('stop',{job:prior.id}).catch(()=>{});
   term=term.replace(/(?:を|について)?[、,]+$/,'');
   const w=work.begin({kind,display:term,status:'検索中',direct:direct&&!work.size},prior);
   if(!w)return say(q,'その作業は終了しました。');
   if(kind==='web'){
     routeGuide=null;requestedSearch=w;w.requestedAt=Date.now();
     const lead=prior?'再検索します。':'調べてきます。';
     say(q,w.number+'番、'+term+'を'+(prior?'再検索します。':'調べます。'),true,work.size>1?w.number+'番、'+lead:lead);
   }else if(q)message('user',q);
   status();
   call('actions',{...selection,op:kind,term,job:w.id,...(readAnchor?{readAnchor}:{})},w.controller.signal)
     .catch(e=>({answer:e.message,error:true})).then(result=>{
       if(!work.ready(w))return;
       w.result=result;status();drain();
     });
 }
 function jobs(text,q){
   if(review&&/^(再検索して|戻る|戻って|キャンセル)$/.test(q)){
     const {w,term}=review;review=null;
     if(q==='再検索して')start(text,w.kind,term,w);else say(text,'変更せずに続けます。');
     drain();return true;
   }
   const cmd=StrataJobs.command(q.replace(/^(やっぱり.+に変更)\?$/,'$1'),work.items(),recent);
   let local=StrataJobs.localRequest(q.replace(/(から|で)[、,]+/g,'$1'));
   if(!local&&recent[0]?.kind==='files'&&Date.now()-recent[0].at<60000){
     const next=q.match(/^([^。?「」!]{1,50}?)を(?:探して|検索して)(?:ください)?$/u);
     if(next&&!/ネット|ウェブ|web|画像|曲|ニュース|動画|地図|お店/iu.test(next[1]))local={kind:'files',term:next[1]}
   }
   const plus=work.items().some(w=>w.kind==='web')&&q.match(/^([^。?「」]+?)も(?:調べて|検索して)(?:おいて|ください)?$/);
   if(cmd){
     const {w,term}=cmd;
     if(cmd.summary||cmd.notice)say(text,cmd.summary||cmd.notice);
     else if(cmd.all||cmd.stop){
       review=null;for(const x of cmd.all?work.items():[w])close(x);
       say(text,cmd.all?'すべての作業を中止しました。':w.number+'番を中止しました。');
     }else if(cmd.review){
       review=cmd;say(text,'「'+term+'」に変更しますか？ 「再検索して」または「戻る」と言ってください。');
     }else{review=null;start(text,w.kind,term,w)}
   }else if(local)start(text,local.kind,local.term);
   else if(plus)start(text,'web',plus[1]);
   else if(StrataFlow.wantsResearch(q)&&!/(?:しない|ないで|やめ|と言|という|秘密|メモ|フォルダ|覚えて|禁止|不要|せず)/.test(q))
     start(text,'web',StrataFlow.topic(q));
   else return false;
   return true;
 }
 function bookmark(r,p){
   if(!r?.track||r.muted)return;
   const point=p&&{wav:p.wav,text:p.text,offset:Math.max(0,(audio.context.currentTime-p.start)*p.src.playbackRate.value-.08)};
   if(r.replaying){
     mark={...r.replaying,when:Date.now()};
     if(point&&point.wav===mark.point.wav)mark.point=point;
     return
   }
   if(!r.question)return;
   const n=r.completed||0;
   mark={question:r.question,complete:r.saved,heard:(r.saved?'':r.priorHeard||'')+r.answer.slice(0,n),left:r.answer.slice(n),
     point:r.segment?.start===n?point:null,row:r.row,el:r.reply,research:r.research,
     when:Date.now(),at:rows.at(-1),origin:selection,allowText:!r.attached&&!r.research&&!r.local};
 }
 // Only the clause already playing may be recovered from an uncommitted
 // stream. Finish it locally before adding it to the model's heard prefix.
 async function rejoin(r,action){
   const b=action.replay;
   if(!r.track||!b)return true;
   r.replaying=b;r.question=b.question;
   r.reply.textContent='中断した文を読み上げています…';phase('話しています');
   const {wav,text,offset}=b.point;
   await audio.play(wav,text,r.ttsController.signal,r.rate,r.volume,offset);
   if(current!==r||r.ttsController.signal.aborted||r.muted||b.origin!==selection)return false;
   r.replaying=null;r.reply.textContent='…';phase('考えています');
   r.priorHeard=action.interrupted.heard=(b.heard+text).slice(-450);
   return true;
 }
 async function resume(text,b){
   const r=begin(false);r.question=b.question;r.track=true;r.answer=b.heard+b.left;
   r.completed=b.heard.length;r.saved=true;r.reported=true;r.selection=selection;r.reply=b.el;r.row=b.row;r.research=b.research;r.attached=!b.allowText;
   message('user',text);message('assistant','中断したところから再開します。');
   try{
     let left=b.left;
     if(b.point&&left.startsWith(b.point.text)){
       r.segment={start:r.completed};phase('話しています');
       await audio.play(b.point.wav,b.point.text,r.ttsController.signal,prefs().ttsRate,prefs().volume,b.point.offset);
       if(current!==r||r.muted)return;
       left=left.slice(b.point.text.length);r.completed+=b.point.text.length;
     }
     for(const line of left.match(/[^。！？!?\n]{0,109}[。！？!?\n]|[^。！？!?\n]{1,110}/g)||[]){
       if(current!==r)return;
       r.segment={start:r.completed};
       if(/[\p{L}\p{N}]/u.test(line))await speak(line,r);
       if(current!==r||r.muted)return;
       r.completed+=line.length;
     }
     if(current===r&&b.row){
       await deliveryQueue;
       await call('playback',{...r.selection,turn:b.row.turn,state:'complete',heard:r.answer,partialMs:0,resumed:true});
       delete b.row.delivery;delete b.row.heard;delete b.row.partialMs;b.el.parentNode.querySelector('.delivery')?.remove();
     }
   }finally{finish(r)}
 }
 function remember(text,q){
   if(/覚えないで|という言葉|という例|って言って|と言って|^[「『].*[」』]$/.test(q))return;
   const explicit=/(?:覚えて(?:おいて)?|記憶して|メモして)(?:ください|ね)?$/.test(q);
   const fact=explicit?q.replace(/[、。]*(?:覚えて(?:おいて)?|記憶して|メモして)(?:ください|ね)?$/,'')||candidate||contextRows().findLast(m=>m.role==='user')?.content:q;
   if(!explicit&&!/(?:に|で)(?:決定|確定|変更|訂正)(?:しました|した|します|です)?$|^(?:うちの|私の)?(?:犬|猫|ペット|ねこ|いぬ)の名前は/.test(q))return;
   return {explicit,term:fact};
 }
 async function saveFact(text,fact){
   if(!fact.term||fact.explicit&&/^(?:(?:まず|あの|えっと|では|じゃあ)[、, ]*)*(?:(?:[1一]つ|ひとつ|[1一]件)(?:だけ)?|まず)$/u.test(fact.term)){
     awaitingNote=Date.now()+45000;candidate=lastField=eventFocus=null;
     say(text,'何を覚えておきますか？');return true
   }
   if(saving||$('preferences').open)throw Error('設定の編集後に、もう一度お願いします。');
   const t=epoch;
   const result=await call('actions',{...selection,...fact,previous:prefs().notes,op:'fact'});
   if(t!==epoch)return true;
   if(!result.answer)return false;
   if(result.notes){
     settings={...settings,tuning:{...prefs(),notes:result.notes}};refresh()
   }
   const anchor=result.anchor||fact.term;
   recentMemo=result.notes&&fact.explicit?{anchor,until:Date.now()+90000}:null;
   eventFocus=result.focus?{name:result.focus,anchor,until:Date.now()+90000}:null;
   candidate=result.candidate;
   const field=fact.term.match(/^([^。、?!]{1,30}の(?:会場|日程|開催日|集合場所|担当者|予算))(?:は|を).+に(?:決定|確定|変更|訂正)$/);
   lastField=field?{key:field[1],until:Date.now()+60000}:null;
   say(text,result.answer);return true;
 }

 function created(item,body,req,node){
   latestMedia={at:rows.at(-1),text:item.feature==='image'?body.source:item.title+'（'+item.seconds+'秒）'};
   if(item.feature!=='image')return;
   const {width,height,steps,cfg,style,format,quality,loras,tags}=body;
   active={at:rows.at(-1),role:'assistant',content:item.title,art:{...item,source:body.source,prompt:item.prompt||body.source,parentDigest:active?.images[0].digest},
     images:[{digest:item.id}],node,parent:active,options:{width,height,steps,cfg,style,format,quality,loras,tags}};
   suggestion=null;
 }
 function show(text,img){
   if(!img?.node.isConnected)return say(text,'この会話に戻せる画像がありません。');
   active=img;
   const el=say(text,'こちらの画像です。');
   const copy=img.node.cloneNode();copy.className='attachedPhoto';el.after(copy);followLog();
 }
 function related(q){
   const t=prefs();
   if(!t.mediaFacts||selection.lan&&!t.remoteNotes)return '';
   // Whole subject terms only. Never match a grammatical bigram or an edit verb.
   const terms=s=>s.normalize('NFKC').toLowerCase().match(/[ァ-ヺー]{2,}|[一-龥々]{2,}|[a-z][a-z0-9_-]{2,}/g)||[];
   const generic=/^(変更|決定|確定|訂正|作成|生成|画像|写真|名前|参考|内容|説明|作詞|楽曲|音楽|構図|対象|維持|背景|変更点|条件|場所|予定|会場|テーマ|イラスト|メモ|タイトル|キャラクター)$/;
   const keys=new Set(terms(q).filter(k=>!generic.test(k)));
   return t.notes.split('\n').filter(x=>terms(x).some(k=>keys.has(k))).slice(-3).join('。').slice(0,300);
 }
 function media(text,q,spoken){
   let req=StrataCreate.request(q.replace(/(歌|曲)を作って歌って(ください)?$/,'$1を作って'));
   const context=known().slice(-10);
   // Prefer a numbered list over quoted words inside its descriptions.
   const last=context.at(-1);
   if(last?.role==='assistant'&&/(?:画像|イラスト|絵).*?(?:案|候補)/.test(context.at(-2)?.content||'')){
     const lines=last.content.replace(/[①-⑨]/g,n=>n+'.').normalize('NFKC').replace(/\*\*/g,'')
       .split(/\n|(?<=。)(?=もう(?:一|1)つ|次に、|(?:第|案)?[一二三四五六七八九1-9])/)
       .map(s=>s.trim().replace(/^(?:もう(?:一|1)つ(?:目)?は|まずは?|次に)[、: ]+/,'・').replace(/^(?:第|案)?([一二三四五六七八九1-9])(?:つ目|番目|番|案)(?:は|に)?[、: ]*/,(_,n)=>(Number(n)||'一二三四五六七八九'.indexOf(n)+1)+'. '))
       .filter(s=>/^(?:\d+[.、):]|[-・●])/.test(s));
     if(!lines.length){
       const count=context.at(-2).content.normalize('NFKC').match(/([二三四五2-5])(?:つ|個|案|種類)/)?.[1];
       const plain=last.content.split(/\n/).map(s=>s.trim()).filter(Boolean);
       if(count&&plain.length===(Number(count)||'一二三四五'.indexOf(count)+1)&&
          plain.every(s=>s.length>=6&&!/^(?:はい|どうぞ|いいですね|こちら|例えば|以下|どちら)|[?？]$/.test(s)))
         lines.push(...plain.map((s,i)=>(i+1)+'. '+s));
     }
     if(lines.length>=2)context[context.length-1]={...last,content:lines.join('\n').replace(/[「」『』]/g,''),artDialogue:'suggest',original:last};
   }
   if(/^(?:絵|イラスト|画像(?:生成|作成)?)(?:を|は|って)?(?:描ける|かける|書ける|かけますか|書けますか|描けますか|できる|できますか|作れる|作れますか)\??$/.test(q)){
     const line='たとえば「星空の下の小さな家」はどうですか？ 「それを描いて」で作成できます。';
     suggestion={role:'assistant',artDialogue:'suggest',content:line,at:rows.at(-1)};
     say(text,line);return true;
   }
   if(/^(?:さっきの|この|今の)?(?:画像|絵|イラスト)(?:は|の生成は)?(?:もう)?(?:できた|できましたか|出来た|どうなった|作成中|進捗は)\??$/.test(q)){
     say(text,current?.feature==='image'?current.reply.textContent:active?'作成済みです。':'作成中の画像はありません。');return true;
   }
   if(active&&/^(?:(?:さっき|先ほど|前)の)?(?:画像|イラスト|絵)を?(?:もう一度|もう一回)?(?:見せて|表示して|再表示して)(?:ください)?$/.test(q)){
     show(text,active);return true;
   }
   if(req?.kind!=='song'){
     const candidates=suggestion&&suggestion.at===rows.at(-1)?[suggestion]:context;
     const state=focus.inspect(candidates);
     const newIdeas=state?.list?.length&&(!active||state.anchor===suggestion||rows.indexOf(state.anchor.original||state.anchor)>rows.indexOf(active.at));
     const choice=newIdeas?candidates:active?[active.parent,active].filter(Boolean):candidates;
     const command=q.replace(/^(?:じゃあ|では|えー)[、,]*/,'').replace(/(番目|番|案|枚目)(を)?書いて/,'$1$2描いて');
     const resolved=focus.resolve(command,choice,false);
     if(resolved?.reply){
       if(resolved.pick!=null){focus.choose(state,resolved.pick);if(state.anchor.original)state.anchor.original.focusSelected=resolved.pick}
       if(resolved.cancelFocus)focus.dismiss(focus.inspect(choice));
       if(resolved.show)show(text,resolved.show);else say(text,resolved.reply);
       return true;
     }
     if(resolved?.source){
       req={kind:'image',source:resolved.source};
       if(resolved.edit){
         req.source=active.art.source.slice(-1200)+'。構図と対象を維持し、次の点だけ変更：'+q;
         req.options={...active.options,seed:active.art.seed,editBase:active.art.prompt,change:q};
       }else if(resolved.repeat){
         req.options={...active.options,seed:null,exactPrompt:active.art.prompt};
       }
     }else if(similar(q)){
       if(!active){say(text,'参考にする画像を添付してください。');return true}
       req={kind:'image',source:active.art.source,options:{...active.options,seed:null}};
     }else if(/^(?:じゃあ、?)?(?:それ|これ|その内容|今の話)を(?:描いて|画像にして|絵にして|作って)(?:ください)?$/.test(command)){
       const source=context.at(-1)?.content;
       if(!source||command.includes('作って')){say(text,'描きたい内容を教えてください。');return true}
       req={kind:'image',source:source.slice(0,600)};
     }
   }
   if(!req&&/(?:その|この|さっきの)(?:画像|絵).*歌詞に入れて(?:ください)?$/.test(q))
     req={kind:'song',source:'絵の変更を歌にする'};
   if(!req)return false;
   if(current?.feature){say(text,'いま作成中です。完了後にもう一度お願いします。',false);return true}
   const refs=[];
   if(req.kind==='song'){
     if(/(?:この|その|さっき|先ほど|今の|作った).*(?:画像|絵|イラスト)/.test(q)){
       if(!active){say(text,'この会話に題材にする画像がありません。');return true}
       refs.push(active.art.source.slice(-700));req.source='描いた場面と変更点を歌詞にする。'+active.art.source.slice(-300);
     }else if(/(?:今まで|これまで|さっき|会話|話して|今の話|話した)/.test(q)){
       const recent=context.slice(-6).map(m=>m.content).join('\n').slice(-850);
       if(!recent){say(text,'題材にしたい話を先に聞かせてください。');return true}
       refs.push(recent);
     }
   }
   const note=req.options?.editBase||req.options?.exactPrompt?'':related(req.source);
   if(selection.lan&&req.options?.editBase&&!confirm(selection.url+' に直前の画像の描画指示を送って変更しますか？\n'+req.options.editBase))return true;
   if(note&&!req.options?.exactPrompt)refs.push(note);
   if(refs.length&&selection.lan&&!confirm(selection.url+' に参考として次の文章を送りますか？\n'+refs.join('\n')))return true;
   if(req.kind==='song')req.options={reference:refs.join('\n')};
   else if(note&&!req.options?.exactPrompt)req.source=(req.source+'。参考：'+note).slice(0,2000);
   StrataCreate.stopPlayer();void StrataCreate.fromChat(text,req,spoken);return true;
 }
 const similar=q=>/(?:似た|似せた|似ている|同じ雰囲気の|参考にした)(?:もの|物|画像|絵|イラスト)?を?(?:作って|描いて|生成して|作成して)(?:ください)?$/.test(q);
 async function reportSetting(text,key){
   const s=selection,t=prefs();
   if(key==='connection'||key==='model'){
     if(!s)return say(text,'会話モデルには接続していません。');
     const which=s.lan?'別のPC':'このPC',service=services[s.protocol]||'会話サーバー';
     // Avoid reading an untrusted path, address or a long quantization suffix aloud.
     const label=String(s.model).split(/[\\/]/u).pop().split(/[?#]/u)[0].slice(0,140);
     const engine=routeText(s);
     const spoken=key==='model'&&/^[\w.@+ -]+$/u.test(label)&&label.length<66
       ?which+'で選んでいるのは、'+label.split(/(?:[-_.]qat[-_.]|[-_.]uncensored[-_.]|@)/iu)[0].replace(/[-_]/gu,' ')+'です。'
       :which+'の'+service+'を選んでいます。';
     return say(text,'選択中　'+engine+'\n'+label,true,spoken)
   }
   if(key==='voice'){
     const currentVoice=info.voices.find(v=>v.id===settings.voice);
     return say(text,currentVoice?'読み上げの声は'+currentVoice.name+'です。':'選んだ声の名前を確認できませんでした。')
   }
   if(key==='barge'){
     const barge={interrupt:'割り込みがオンです。返答の途中でも話しかけられます。',
       smart:'同時会話です。短い相づちでは読み上げを続けます。',
       revise:'補足・訂正です。返答中のひと言で、直前の依頼を修正できます。',
       queue:'予約送信です。返答中に話した分は、返答が終わってから送ります。',
       wait:'待機です。返答が終わってから聞き取ります。'};
     return say(text,barge[t.barge]||'今の割り込み設定を確認できませんでした。')
   }
   if(key==='history'){
     const answer=t.contextMode==='off'||(t.contextMode==='recent'&&!t.turns)?'会話履歴の参照はオフです。':
       t.contextMode==='recent'?'履歴の参照は直近の最大'+t.turns+'往復です。':'履歴の参照は自動です。';
     return say(text,answer)
   }
   if(key==='speech')return say(text,'読み上げは'+(settings.speech?'オン':'オフ')+'です。'+(info.tts?'':'使うには先に音声の準備が必要です。'));
   if(key==='image'||key==='song'){
     const before=epoch,label=key==='image'?'画像':'音楽';
     const {enabled,fromChat}=await call('creation',{op:'switches',feature:key});
     if(epoch!==before||s!==selection)return;
     const status=!enabled?label+'作成はオフです。「作成」からオンにできます。':!fromChat?
       label+'作成はオンですが、会話からの作成はオフです。':
       '会話からの'+label+'作成はオンです。必要なファイルの確認は「作成」からできます。';
     say(text,status)
   }
 }
 async function handle(text,spoken,images){
   requestedSearch=null;
   const priorSetting=settingFocus,priorNumbers=numberFocus;settingFocus=numberFocus=null;
   const saved=recentMemo,prompted=awaitingNote>Date.now();recentMemo=null;awaitingNote=0;
   const q=text.normalize('NFKC').trim().replace(/[、,。!]+$/,'').replace(/(画像|絵|イラスト|それ|番目の案)を(?:書いて|かいて)/g,'$1を描いて').replace(/^(?:えーと?|あの)[、, ]*/,'').replace(/([ぁ-ヿ一-龥])\s+(?=[ぁ-ヿ一-龥])/g,'$1');
   const quoting=listeningForQuote;
   listeningForQuote=false;
   if(quoting&&spoken&&!images.length&&!pictures.length){
     if(current)cancel();
     if(/^(?:復唱(?:を|は)?)?(?:やめて|取り消し|取り消して|キャンセル|中止|中止して|ストップ|しないで|もういいよ)(?:ね|ください)?$/u.test(q)){
       say(text,'復唱をやめました。',false);return
     }
     say(text,text);return
   }
   const guard=!images.length&&!pictures.length&&StrataFlow.voiceDirective?.(text);
   if(guard){
     if(spoken&&current)cancel();
     if(spoken&&StrataFlow.quotedRequest?.(text)===''){
       listeningForQuote=true;
       say(text,'次に聞いた言葉を復唱します。「取り消し」でやめられます。');return
     }
     if(StrataFlow.dictation(text))return {images,literal:true};
     say(text,guard.answer);return
   }
   if(!images.length&&(!active||!/(見せて|表示して)/.test(q))&&StrataCreate.playbackCommand(text))return;
   if(spoken&&(current?.announcement||current?.aside))cancel();
   if(spoken&&current?.question&&!StrataFlow.wantsMore(q)&&!/(?:もっと短く|要点だけ)|(?:訂正|補足)/.test(q)&&prefs().barge!=='revise')cancel();
   if(spoken)StrataFlow.adapt(audio.input?.habit||{},q,audio.input);
   // A phrase replacement is valid only on the next turn after an explicit save.
   if(saved&&saved.until>Date.now()&&!images.length&&!pictures.length&&prefs().contextMode!=='off'&&
      /(?:じゃなく|ではなく|でなく|を).+に(?:直して|なおして|訂正して|修正して|変更して|変えて)(?:ください|下さい|ね|くれる)?$/u.test(q)){
     if(saving||$('preferences').open)throw Error('設定の編集後に、もう一度お願いします。');
     const before=epoch;
     const result=await call('actions',{...selection,op:'reviseFact',term:q,anchor:saved.anchor,previous:prefs().notes});
     if(before!==epoch)return;
     if(result.answer){
       if(result.notes){
         settings={...settings,tuning:{...prefs(),notes:result.notes}};refresh();
         recentMemo={anchor:result.anchor,until:Date.now()+90000};
         if(eventFocus?.anchor===saved.anchor)eventFocus.anchor=result.anchor;
       }
       candidate=lastField=null;
       say(text,result.answer);return
     }
   }
   const savedScope=/^(?:この会話に)?(?:(?:今|いま|先ほど|さっき|ついさっき|直前に))?(?:保存した|保存済みの|残した)(?:[^。?!]{1,64}の)?(?:ウェブ|web)?(?:調査|検索)/iu.test(q);
   // A previous unrelated exhibition is not evidence about the current
   // search. For a concrete keep command, even an empty results list has
   // a local answer (nothing has been saved).
   const keepScope=/^(?:この|その|今の|さっきの|直前の|先ほどの)?(?:web|ウェブ|ネット)?(?:調査|検索)の?結果を(?:出展|出店)(?:ごと|と一緒に|付きで)(?:残して|保存して)/iu.test(q.replace(/[、,\s]/gu,''));
   const voiceSearch=spoken&&(lastSearch||savedScope||keepScope)&&/出店|出展/u.test(q)
     ?[lastSearch?.term||'調査',lastSearch?.text].join(' '):null;
   const recentRequest=/送信|送っ|送れ|転送/u.test(q)
     ?contextRows().slice(-4).filter(m=>m.role==='user').map(m=>m.content).join(' '):'';
   const clean=!images.length&&!pictures.length;
   const keepFocus=clean&&priorSetting&&priorSetting.until>Date.now()&&prefs().contextMode!=='off'&&
     !(prefs().contextMode==='recent'&&!prefs().turns);
   const keepNumbers=clean&&priorNumbers&&priorNumbers.search===lastSearch&&
     priorNumbers.anchor===rows.at(-1)&&prefs().contextMode!=='off'&&!(prefs().contextMode==='recent'&&!prefs().turns);
   const op=clean&&((keepNumbers&&window.StandardSkills?.chooseValue?.(q,priorNumbers.options))||
     window.StandardSkills?.match(q,voiceSearch,recentRequest)||
     (keepFocus&&window.StandardSkills?.followSetting?.(q,priorSetting.key)));
   if(op?.kind==='settingInfo'||op?.kind==='webStatus'||op?.kind==='webSetting'){
     settingFocus={key:op.key||'web',until:Date.now()+60000};
   }else if(keepFocus&&priorSetting.key==='web'&&!op&&
       /(?:web|ウェブ|ネット)検索(?:機能)?(?:を|は|が|の|って|も)/iu.test(q)&&
       !/スマホ|他の|ほかの|別の|読み上げ|マイク|画像|音楽|割り込み|履歴|PC|端末/iu.test(q)){
     // A mention is not a command. Keep only the subject for a
     // possible status question, without extending its lifetime.
     settingFocus=priorSetting;
   }
   if(op?.kind==='settingInfo'){
     await reportSetting(text,op.key);return
   }
   if(op?.kind==='externalLimit'){
     eventFocus=lastField=candidate=null;
     say(text,op.answer);return
   }
   if(op?.kind==='keepTask'){
     const pending=work.items().filter(w=>w.state==='working'&&(!op.number||w.number===op.number));
     const label=op.number?op.number+'番の作業':'作業';
     say(text,pending.length?'そのまま続けます。':op.number?label+'は今、進行していません。':'今は進行中の作業はありません。');return
   }
   if(op?.kind==='skipSearch'){
     say(text,'この件はWebで検索しません。');return
   }
   if(op?.kind==='privacyHistory'){
     say(text,'今回の質問では、'+op.material+'をWebに送っていません。以前の送信については、すべての記録を確認できません。');return
   }
   if(op?.kind==='walkDeparture'){
     const cfg=prefs();
     if(cfg.contextMode==='off'||(cfg.contextMode==='recent'&&!cfg.turns)||cfg.agenda===false||cfg.dialogueAssist===false||cfg.length==='free'){
       say(text,'今の設定では、前の案内から出発時刻を計算できません。会話の参照と予定の補助を確認してください。');return
     }
     if(work.items().some(w=>w.kind==='web')){
       say(text,'まだ調査中です。交通案内が出てからもう一度聞いてください。');return
     }
     const anchor=routeGuide?.anchor;
     const ago=anchor?rows.lastIndexOf(anchor)+1:0;
     const within=(!anchor||ago>0)&&(cfg.contextMode!=='recent'||rows.length-ago<2*cfg.turns);
     const web=within?routeGuide?.web:undefined;
     const answer=web&&StandardSkills.departureAnswer(web.walk,op.arrival,StrataDuplex.localCalculation);
     if(answer===null){say(text,'到着時刻を確認できませんでした。何時何分に着きたいですか？');return}
     if(!answer){
       say(text,'今の会話で計算に使える徒歩時間を確認できません。駅から目的地まで徒歩何分かを先に調べてください。');return
     }
     const line=say(text,answer);
     line.after(searchReferences(web));if($('latest').hidden)followLog();return
   }
   if(op?.kind==='findEvidence'||op?.kind==='numberSource'){
     const web=lastSearch?.web;
     if(!web?.review?.some(row=>row?.excerpt)){
       say(text,'この画面に、直前の調査で使った文章が残っていません。');return
     }
     let term=op.term;
     if(op.kind==='numberSource'){
       const cfg=prefs();
       if(cfg.contextMode==='off'||(cfg.contextMode==='recent'&&!cfg.turns)||
          (lastSearch.anchor&&lastSearch.anchor!==rows.at(-1))){
         say(text,'探したい数値を単位と一緒に教えてください。「今の資料で5分を探して」のように言えます。');return
       }
       const options=StandardSkills.answerValues(lastSearch.text,op.label);
       if(!options.length){
         say(text,'直前の調査結果から数値を特定できません。数値と単位を指定して、資料の中を探せます。');return
       }
       if(options.length>1){
         numberFocus={search:lastSearch,options,anchor:rows.at(-1)};
         say(text,options.length<=4?options.join('、')+'のうち、どれですか？':'どの数値ですか？　単位と一緒に教えてください。');return
       }
       term=options[0]
     }
     const hits=StandardSkills.inEvidence(web,term);
     const refs=hits.map(x=>x.number+'番').join('、');
     const kind=hits.every(x=>x.page)?'本文の抜粋':hits.some(x=>x.page)?'資料':'検索結果の抜粋';
     const answer=hits.length?'「'+term+'」は出典の'+refs+'の'+kind+'にあります。':
       op.amount||op.kind==='numberSource'?'「'+term+'」という記載は回答に使った範囲には見つかりませんでした。':'直前の回答に使った範囲には見つかりませんでした。';
     const el=say(text,answer);
     el.after(searchReferences(web,false,term));
     if($('latest').hidden)el.scrollIntoView({block:'start',behavior:'instant'});
     return
   }
   if(op?.kind==='searchHistory'){
     if(lastSearch?.web?.query){
       const el=say(text,'直前に確認できた検索は「'+lastSearch.web.query+'」です。');
       el.after(searchReferences(lastSearch.web,true));if($('latest').hidden)followLog()
     }else say(text,'この会話で確認できる直前の検索結果はありません。');
     return
   }
   if(op?.kind==='keepMemo'){
     eventFocus=lastField=candidate=null;say(text,'メモはそのままにしておきます。');return
   }
   if(op?.kind==='memoStatus'){
     const t=epoch;
     const answer=await call('actions',{...selection,op:'memoStatus',term:op.term});
     if(t===epoch)say(text,answer.answer);
     return
   }
   if(op?.kind==='readMemo'){
     const anchor=spoken&&eventFocus?.until>Date.now()?eventFocus.anchor:null;
     eventFocus=null;
     start(text,'notes',op.term,null,true,anchor);return
   }
   if(op?.kind==='privateQuery'){
     say(text,'Webには送っていません。調べたい言葉だけ教えてください。');return
   }
   if(op?.kind==='skipResearch'){
     say(text,'この調査は新しく保存しません。');return
   }
   if(op?.kind==='skipMemo'||op?.kind==='skipEvent'){
     eventFocus=lastField=candidate=null;
     say(text,op.kind==='skipMemo'?'メモには残しません。':'予定は登録しません。');return
   }
   if(op?.kind==='skipAlarm'){
     say(text,'新しいタイマーは設定しません。');return
   }
   if(op?.kind==='askMemo'){
     awaitingNote=Date.now()+45000;lastField=eventFocus=candidate=null;
     say(text,'メモする内容を教えてください。');return
   }
   if(prompted&&!images.length&&!pictures.length&&!op){
     if(/^(?:やめ|中止|取消|なし|無し|キャンセル|やっぱりいい|もういい|結構|覚えないで|しないで|不要)(?:ます|て|です|します|よ|ね)?$/.test(q)){
       say(text,'メモは作りません。');return
     }
     // Only bind an unambiguous statement to this one prompt. A new question
     // or instruction must not become a persistent memo by accident.
     if(/(?:は|が|の予定|場所|持ち物|名前|日時|用意するもの)/.test(q)&&
        !/[?？「」『』\r\n]|かも|仮に|未定|変更|訂正|やっぱり|違う|検索|調べて|覚え|取らな|取らず|メモ|記録|ないで|しなく|頼む|教えて|ください|お願い|って言|言って|暗証|パスワード|APIキー|秘密|http|画面|タイマー|知らせて|して(?:ね)?$|ですか$|かな$/.test(q)){
       await saveFact(text,{term:q,explicit:true});return
     }
   }
   if(op){
     if(op.kind==='screen'){
       const shown=frame?.srcObject?.getVideoTracks?.()?.some(t=>t.readyState==='live');
       say(text,shown?'選択した画面を共有中です。今回は画像を送っていません。':'まだ画面を共有していないので、こちらからは見えていません。');
       return
     }
     if(op.kind==='guide'){
       say(text,'予定の訂正やメモの検索、タイマー、並行して調べる作業などができます。例を開きました。',true,'話し方の例を開きました。');
       window.showSkillGuide();return
     }
     if(op.kind==='taskList'){
       window.showStrataTasks();say(text,work.size?'進行中の作業は'+work.size+'件です。':'今は進行中の作業はありません。');return
     }
     if(op.kind==='closeList'&&$('utilities').open){
       $('utilities').close();say(text,'一覧を閉じました。',false);return
     }
     if(op.kind==='researchList'){
       window.showStrataTasks(true,null,op.term);say(text,op.term?'「'+op.term+'」で保存した調査を絞りました。':'この会話に残した調査の一覧です。',false);return
     }
     if(op.kind==='pastResearch'){
       const before=epoch;
       const currentResults=[lastSearch,...recent].filter(item=>item?.web?.sources?.length);
       let match=currentResults.find(item=>StandardSkills.sameResearch(item.web,op.term));
       if(!match&&selection){
         const {items}=await call('books',{...selection,action:'researchList'});
         if(before!==epoch)return;
         match=items.find(item=>StandardSkills.sameResearch(item.web,op.term))
       }
       if(!match){say(text,'この会話で確認できる調査には「'+op.term+'」が見当たりません。');return}
       const el=say(text,'「'+match.web.query+'」を調べた記録があります。');
       el.after(searchReferences(match.web,true));if($('latest').hidden)followLog();return
     }
     if(op.kind==='readResearch'){
       const before=epoch;
       const saved=await call('books',{...selection,action:'researchList',latest:!op.term});
       if(epoch!==before)return;
       let items=saved.items,bySound=false;
       if(op.term){
         items=StandardSkills.researchHits(items,op.term).primary;
         if(!items.length&&saved.items.length&&spoken&&prefs().asrContext!==false){
           const reading=await call('books',{...selection,action:'researchList',soundFor:op.term});
           if(epoch!==before||saved.id!==reading.id)return;
           const keys=new Set(reading.sounds||[]);
           items=saved.items.filter(x=>keys.has(x.key));bySound=items.length>0;
           if(items.length>1){
             say(text,'読みが近い検索語が'+items.length+'件あります。別の言葉で絞り込んでください。');
             window.showStrataTasks(true);return
           }
         }
         if(!items.length){say(text,'この会話で保存した調査に「'+op.term+'」は見つかりません。');return}
         if(items.length>1){
           say(text,'「'+op.term+'」を含む調査が'+items.length+'件あります。検索語か出典名でもう少し絞れます。');
           window.showStrataTasks(true,null,op.term);return
         }
       }
       const item=items[0];
       if(!item){say(text,'この会話には、出典ごと残した調査はありません。');return}
       const {web,answer}=item;
       routeGuide=null;
       const line=op.links?'保存した出典は'+web.sources.length+'件です。':StandardSkills.spokenSearch(answer);
       const label=bySound?'読みが近い検索語':'保存した調査の検索語';
       const el=say(text,label+'「'+web.query+'」\n'+(op.links?line:answer),true,
          bySound?'読みが近い調査が1件あります。'+line:line);
       el.after(searchReferences(web,true));if($('latest').hidden)followLog();return
     }
     if(op.kind==='lastResult'||op.kind==='sources'||op.kind==='saveResearch'){
       if(op.number){
         const pending=work.items().find(w=>w.number===op.number);
         if(pending){
           say(text,op.number+'番は'+(pending.state==='working'?'まだ調べています。':'完了しました。続けてお伝えします。'));return
         }
         const entry=recent.find(w=>w.number===op.number);
         if(entry&&entry.ended!=='完了'){
           say(text,entry.number+'番は'+(entry.ended==='中止'?'中止したので、結果はありません。':'失敗したため、結果を取得できませんでした。'));return
         }
       }
       const needsWeb=op.kind==='sources'||op.kind==='saveResearch'||op.web;
       const r=needsWeb&&!op.number?lastSearch:recent.find(x=>x.ended==='完了'&&x.text&&(!op.number||x.number===op.number));
       if(op.immediate&&(!r||r.anchor!==rows.at(-1))){
         say(text,'直前の返答に対応するWebの出典はありません。');return
       }
       if(!r||needsWeb&&!r.web?.sources?.length){
         say(text,needsWeb?'この会話に該当するWeb検索の結果はありません。':'この会話には該当する結果がありません。');return
       }
       if(op.kind==='saveResearch'){
         const before=epoch;
         const result=await keepResearch(r.web,r.text);
         if(epoch===before)say(text,result.duplicate?'その調査はもう保存してあります。':'出典と一緒に、この会話の作業一覧に残しました。');
         return
       }
       const title=(r.number?r.number+'番、':'')+r.term+'。';
       if(op.kind==='sources'){
         const pages=r.web.sources.filter(s=>s.kind==='page').length;
         const n=r.web.sources.length-pages;
         const summary=pages?'本文を確認したページが'+pages+'件'+(n?'、検索抜粋が'+n+'件':'')+'です。':'検索抜粋が'+n+'件です。本文は未確認です。';
         const el=say(text,title+summary,true,summary);
         el.after(searchReferences(r.web,true));if($('latest').hidden)followLog();return
       }
       const el=say(text,title+r.text,true,r.kind==='web'?StandardSkills.spokenSearch(r.text):r.text);
       if(op.links){el.after(searchReferences(r.web,true));if($('latest').hidden)followLog()}
       return
     }
     if(op.kind==='webStatus'){
       say(text,'Web検索は'+(settings.web?'オン':'オフ')+'です。');return
     }
     if(op.kind==='webSetting'){
       if(saving||$('preferences').open)throw Error('設定を保存してからもう一度お願いします。');
       if(op.enabled!==!!settings.web)await setWebSearch(op.enabled);
       if(!!settings.web===op.enabled)say(text,'Web検索は'+(settings.web?'オン':'オフ')+'です。');
       return
     }
     if(op.kind==='fact'){
       if(!await saveFact(text,{term:op.term,explicit:true}))say(text,'メモに残せませんでした。保存したい内容だけを教えてください。');
       return
     }
     if(op.kind==='history'){
       if(prefs().contextMode==='off'){say(text,'今は会話履歴の参照がオフです。');return}
       const asks=[...$('log').querySelectorAll('.msg.user>span')].map(node=>node.textContent);
       const hits=StandardSkills.history(op.term,asks);
       say(text,hits.length?'この会話での発言です。'+hits.map(x=>'「'+x.slice(0,180)+'」').join('。'):'この会話の発言には見つかりません。');
       return
     }
     if(op.kind==='files'){start(text,'files',op.term);return}
     if(op.kind==='alarms'&&await StandardEco.handle('タイマーを確認して',line=>say(text,line)))return;
   }
   if(!images.length&&spoken&&pictures.length){
     if(selection.vision===false)return warning('画像対応モデルを選択してください。');
     if(selection.lan&&!confirm(selection.url+' に添付画像と質問を送りますか？'))return;
     images=pictures;pictures=[];drawAttachments();
   }
   if(!images.length&&frame&&/^(?:画面)?共有を(?:停止|終了|やめて|止めて)(?:して|ください)?$/.test(q)){
     stopShare();say(text,'画面共有を終了しました。');return;
   }
   if(!images.length&&frame&&(/画面|このページ|共有中|ここに|表示中|表示している|どこを|このボタン/.test(q)||frame.dataset.follow&&/[?？]|教えて|何|どれ|読んで|説明して/.test(q))){
     if(selection.lan&&!confirm(selection.url+' に共有画面を1枚と質問を送りますか？'))return;
     images=[capture()];frame.dataset.follow='1';
   }
   if(images.length){
     if(!similar(q))return {images};
     const r=begin(false),job=crypto.randomUUID();r.jobs.add(job);phase('参考画像を解析中');
     try{
       const {answer}=await call('actions',{...selection,op:'describe',term:q,images,permitImages:!!selection.lan,job},r.signal);
       if(current===r&&answer){
         finish(r);void StrataCreate.fromChat(text,{kind:'image',source:answer.slice(0,1200)},spoken);
       }
     }finally{finish(r)}
     return;
   }
   const field=lastField;lastField=null;
   if(field&&Date.now()<field.until&&/^[^。、?「」はを]{1,30}に(?:変更|訂正)(?:して)?$/.test(q)){
     if(await saveFact(text,{explicit:false,term:field.key+'は'+q.replace(/して$/,'')}))return;
   }
   if(window.StandardEco&&!images.length&&await StandardEco.handle(q,line=>say(text,line)))return;
   if(jobs(text,q)||media(text,q,spoken)){candidate=null;return}
   if(/^(?:裏で|並行して)?(?:保存した)?メモを(?:探して|検索して)(?:ください)?$/.test(q)){
     say(text,'「メモから旅行を探して」のように、探す言葉も教えてください。');return
   }
   const focus=eventFocus?.until>Date.now()?eventFocus:null;eventFocus=null;
   const followTime=focus?.pending==='time'&&/^(?:(?:午前|午後|朝|夜)[、,]?)?(?:[0-9一二三四五六七八九十]{1,3}時(?:半|[0-9一二三四五六七八九十]{1,3}分)?|\d{1,2}:\d{2})(?:です|だよ|にして|にします|になりました|に変えて|でお願い(?:します)?)?$/u.test(q);
   const followPlace=focus?.pending==='place'&&q.match(/^(?:じゃあ[、, ]?)?([一-龯ァ-ヶA-Za-z0-9ー]{1,24})(?:にして|でお願い(?:します)?|です|だよ)?(?:ください|ね)?$/u);
   if(prefs().agenda&&prefs().contextMode!=='off'&&prefs().notes&&q.length<=210&&
      (followTime||followPlace||/(?:訂正|変更|修正|直して|なおして|じゃなく|ではなく|何時|何日|いつ|何曜|どこ|曜日|場所|会場|開催地|時刻|時間|日付|日程|日時|覚えてる|覚えてますか|の予定|時に変わ|時だった|だっけ|確認だけ)/.test(q))&&!saving&&!$('preferences').open){
     const before=epoch,previous=prefs().notes;
     const result=await call('actions',{...selection,term:followTime?'時刻を訂正。'+q:followPlace?'会場を'+followPlace[1]+'にして':q,op:'calendar',previous,focus:focus?.name,anchor:focus?.anchor});
     if(before!==epoch)return;
     if(result.answer){
       if(result.notes)settings={...settings,tuning:{...prefs(),notes:result.notes}};
       eventFocus=result.focus?{name:result.focus,anchor:result.anchor,pending:result.pending,until:Date.now()+(result.pending?30000:90000)}:null;
       say(text,result.answer);return
     }
   }
   if(!images.length&&!pictures.length&&!/[?？「『]|例文|翻訳|引用|そのまま|読んで|言って|復唱|考えて|繰り返して/u.test(text)&&
      /メモの(?:日付|日時|曜日|時間|時刻)(?:を|も)?(?:直して|なおして|訂正して|修正して|変更して|更新して)(?:ください|ね)?$/u.test(q)){
     say(text,!prefs().agenda||prefs().contextMode==='off'?'予定の参照や訂正がオフなので、メモは変更していません。':'変更する予定と日時を確認できなかったので、メモはそのままです。');return
   }
   const lookup=q.match(/^(.{1,40}の(?:会場|名前|集合場所|開催場所|開催日|日程|予算|担当者|集合時刻|開始時刻|締切))(?:って|は|を)?(?:どこ|何|いつ|誰|いくら|教えて|覚えてる)?(?:だった|だっけ|でした|です)?(?:か)?\??$/);
   if(lookup&&prefs().contextMode!=='off'){
     const found=prefs().notes.split('\n').findLast(x=>x.startsWith(lookup[1]+'は')||x.startsWith(lookup[1]+'を'));
     if(found){say(text,found);return}
   }
   const fact=remember(text,q);
   if(fact&&await saveFact(text,fact))return;
   candidate=null;
   if(mark&&mark.origin!==selection)mark=null;
   const continuation=StrataFlow.resume(q.replace(/さっき話していた/,'さっきの'),mark);
   if(continuation?.line){
     const b=mark;mark=null;
     if(!settings.speech||!info.tts)say(text,b.left,false);
     else await resume(text,b);
     return
   }
   if(continuation&&!mark.allowText){
     mark=null;say(text,'途中で止めた内容を保存できませんでした。もう一度、元の依頼をお願いします。');return
   }
   // If streaming stopped before the server committed this turn, it isn't
    // part of SQLite history yet. Pass the request and completed speech as
    // user data. Do not quote unspoken token fragments to the next model.
    const fewer=/^(?:(?:ちょっと待って|待って|ごめん|いや|やっぱり|じゃあ|それなら)[、,。 ]*){0,3}(?:一|ひと|1)つ(?:に絞って|だけにして|だけでいい|だけ(?:教えて|お願い|言って|選んで))(?:ください|ね|よ)?$/u.test(q);
    if(!images.length&&prefs().contextMode!=='off'&&mark?.allowText&&mark.origin===selection&&
        (continuation||fewer&&mark.at===rows.at(-1)&&Date.now()-mark.when<90000)){
      const stopped=mark;mark=null;
      const replay=continuation&&!fewer&&!stopped.complete&&stopped.point&&
        stopped.left.startsWith(stopped.point.text)&&/[。！？?!]\s*$/u.test(stopped.point.text)?stopped:null;
      return {images,replay,interrupted:{kind:fewer?'one':'continue',request:stopped.question.slice(-1000),heard:stopped.heard.slice(-450)}}
    }
    let hint=prefs().contextMode==='off'?null:continuation?.hint;
   if(/^(?:もっと短く|要点だけ|短く|簡潔に|短くまとめて|要約して)(?:して|話して|教えて|言って|お願い|ください)?$/.test(q)){
     const last=current?.answer||(latestMedia&&latestMedia.at===rows.at(-1)?latestMedia.text:known().at(-1)?.content)||mark?.row?.content;
     if(!last){say(text,'どの話をまとめますか？');return}
     const sentences=last.trim().split(/(?<=[。！？!?])|\n+/).filter(Boolean);
     const brief=sentences.length===1?sentences[0]:sentences.map(x=>x.trim()).find(x=>/^(結論|要するに|つまり|要点|まとめると)/.test(x)&&x.length>12&&!/(?:以下|紹介します|あります)[。！]?$/.test(x));
     if(brief&&brief.length<=120){
       if(current?.question)cancel();
       say(text,brief);return;
     }
     if(last)hint='次の回答の具体的な要点を一文だけで伝える。前置きや挨拶は省き、列挙は短くまとめる。引用資料：'+JSON.stringify(last.slice(0,950));
   }else if(spoken&&prefs().barge==='revise'&&current?.question){
     hint='今回の発言は先ほどの依頼への補足・訂正。新しい条件を優先し答え直す。元の依頼：'+JSON.stringify(current.question.slice(0,800));
   }
   if(!hint&&!images.length&&/(?:画像|イラスト|絵).*?(?:案|候補)/.test(q)&&/(?:番号|[二三四五2-5](?:つ|個|案|種類))/.test(q))
     hint='絵の各候補を「1. 」「2. 」のように番号で始めて改行し、各行だけで被写体と場面が分かる短い一文にする。';
   if(continuation)mark=null;
   return {images,continueHint:hint};
 }
 function cancelPrompt(heard=''){
   if(listeningForQuote){listeningForQuote=false;say(heard,'復唱をやめました。',false);return}
   awaitingNote=0;candidate=null;
   const w=requestedSearch;requestedSearch=null;
   // A second breath can arrive after the request was submitted. A plain
   // playback stop must never cancel a background job or another session.
   if(!w||!work.current(w)||Date.now()-w.requestedAt>15000||
      !/^(?:あっ?|えっと|いや|ごめん)?(?:やっぱり(?:やめて|中止(?:して)?)|(?:やっぱり)?キャンセル(?:して)?)(?:ね|ください|下さい)?$/u.test(heard.replace(/[、。!！,.\s]/g,'')))return;
   if(work.size!==1){
     say(heard,'作業が複数あります。中止する番号を教えてください。',false);
     return
   }
   close(w);say(heard,w.number+'番の調査を中止しました。',false)
 }
 return {handle,reset,clearReferences,bookmark,rejoin,hasBookmark:()=>!!mark,created,stopWeb,rememberSearch,clearGuide:()=>{routeGuide=null},keepResearch,cancelPrompt,tasks:()=>work.items(),stopTask:close,completed:()=>recent.slice(),
    rerun:w=>{if(recent.includes(w)&&selection)start('再検索　'+w.term,w.kind,w.term)}};
})();
