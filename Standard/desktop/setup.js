'use strict';
const windowRefresh=refresh;
// An explicit prepare/verify/launch action. Changing the radio or the profile never loads a model.
const LocalWizard=(()=>{
  let switching=false,catalog=null,fetchId=0,prepared=null,working=false,voiceOnly=false;
  const note=t=>$('nativeError').textContent=t;
  const size=n=>n>=1e9?(n/1e9).toFixed(2)+' GB':(n/1e6).toFixed(1)+' MB';
  const setup=(operation,options={})=>call('setup',{operation,...options});
  const hasVoice=()=>!!(info.asr&&info.tts);
  const selected=()=>catalog&&[...(catalog.recommended||[]),...catalog.models].find(x=>x.id===$('nativeModel').value);
  function cost(mode){
    const parts=[];
    if(mode==='native'){
      const choice=$('nativeDevice').value;
      const engines=choice==='auto'?catalog.devices.autoOrder:[choice];
      engines.forEach((engine,i)=>{
        const bytes=catalog.devices.downloads[engine];
        if(bytes)parts.push([(i?'切替時のみ ':'')+deviceLabel({backend:engine})+' '+size(bytes),bytes]);
      });
      const opt=selected();
      if(opt?.ready===false)parts.push([opt.label,opt.size]);
      if(opt?.visionSize&&$('nativeVision').checked&&!opt.visionReady)parts.push(['画像解析',opt.visionSize]);
    }
    if(mode==='voice'||$('includeVoice').checked){
      if(!catalog.asr)parts.push(['Haas',catalog.sizes.asr]);
      if(!catalog.tts)parts.push(['Irodori',catalog.sizes.tts]);
    }
    const total=parts.reduce((sum,x)=>sum+x[1],0);
    return (total>catalog.free?'空き容量を確認してください。':'')+'空き '+size(catalog.free)+'　'+(total?'取得するファイル　最大約'+size(total)+'（'+parts.map(p=>p[0]).join('・')+'）':'必要なファイルはこのPCにあります。起動前に内容を照合します。');
  }
  function refresh(){
    const active=catalog?.active?.model;
    $('switchNative').hidden=!active;$('switchNative').textContent=switching?'変更をやめる':'モデルを変更';
    $('nativeStart').disabled=!catalog||working||!!current;
    if(!catalog)return;
    const run=active?catalog.active:catalog.lastRun;
    $('nativeActive').textContent=run?.backend?((active?'起動中　'+active:'前回の起動　'+run.at)+'　'+'設定 '+(run.requested||'前回')+' → '+deviceLabel(run)+'　'+(run.fallback||'' )+(active?'　'+run.url:'')):'';
    $('nativeOptions').hidden=!!active&&!switching;
    $('releaseNative').hidden=!active;
    $('releaseNative').disabled=working||!!current;
    $('nativeStart').textContent=switching?'解放して切り替え':active?'起動中のモデルを使う':'準備して使う';
    if(active&&!switching)return;
    const choice=selected(),id=$('nativeProfile').value;
    const row=catalog.profiles.find(x=>x.id===(id==='auto'?choice?.profile||'qwen35-4b':id));
    if(!row)return;
    $('nativeModel').title=$('nativeModel').selectedOptions[0]?.textContent||'';
    $('projectorSize').textContent=choice?.visionSize?'（画像用 '+size(choice.visionSize)+'・'+(choice.visionReady?'起動時に照合':choice.visionStatus==='サイズ不一致'?choice.visionStatus:'追加取得')+'）':'（非対応）';
    $('nativeVision').disabled=!choice?.visionSize;
    if(!choice?.visionSize)$('nativeVision').checked=false;
    $('quickVulkan').disabled=!['auto','vulkan'].includes($('nativeDevice').value)||row.id!=='qwen35-4b';
    $('reuseContext').parentElement.hidden=$('quickVulkan').disabled||!$('quickVulkan').checked;
    $('nativeLayers').disabled=$('nativeDevice').value==='cpu';
    $('includeVoiceRow').hidden=catalog.asr&&catalog.tts;
    $('nativeInfo').textContent=choice?(choice.ready===false?'取得予定':choice.origin)+'　モデル本体 '+size(choice.size)+($('nativeVision').checked?'　画像用を含めて '+size(choice.size+choice.visionSize):''):
      'HauhauCS Aggressive · Q4_K_M　'+size(catalog.sizes.standardLLM)+'　テキスト会話用';
    $('profileInfo').textContent=row.label+'　'+(Number($('nativeContext').value)||row.context)+' トークン　バッチ '+(Number($('nativeBatch').value)||(!$('quickVulkan').disabled&&$('quickVulkan').checked&&!$('reuseContext').checked?($('nativeDevice').value==='auto'?'Vulkan 2048 / ほか '+row.batch:2048):row.batch))+
      '　CPU 最大'+row.threads+'スレッド。系列ごとの初期値です。GGUFによっては起動できないことがあります。';
    const order=$('nativeDevice').value==='auto'?catalog.devices.autoOrder:[$('nativeDevice').value];
    $('devicePlan').textContent='このPCで試す順番　'+order.map(backend=>deviceLabel({backend})).join(' → ');
    $('downloadSummary').textContent=cost('native');
    if(choice?.status==='サイズ不一致'||($('nativeVision').checked&&choice?.visionStatus==='サイズ不一致')){
      $('nativeStart').disabled=true;
      $('downloadSummary').textContent='サイズ不一致。専用モデルの保存先を確認し、破損ファイルを退避してから開き直してください。';
    }
  }
  async function open(shared=false,file=''){
    const serial=++fetchId;
    switching=false;catalog=null;note('ファイルを確認中…');refresh();
    try{
      const data=await setup('list',{shared,file});
      if(serial!==fetchId)return;
      catalog=data;
      $('partialDownloads').replaceChildren(...data.partials.map(item=>{
        const b=document.createElement('button');b.type='button';
        b.textContent=item.file+'（'+size(item.size)+'）を最初から取得';
        b.onclick=()=>confirmAction('途中データを破棄しますか？',item.file+' の途中分だけを削除します。再取得は「準備して使う」で開始します。','途中分を削除',async()=>{
          const previous=$('nativeModel').value;
          try{await setup('restartDownload',{...item,confirmed:true});await open();
            if(data.recommended.some(x=>x.id===previous)){$('nativeModel').value=previous;refresh()}
          }catch(e){note(e.message)}
        });return b;
      }));
      const box=$('nativeFiles');box.replaceChildren();
      if(!data.files.length)box.textContent='Standard 専用のGGUFはありません。';
      for(const file of data.files){
        const row=document.createElement('div'),del=document.createElement('button');
        row.className='modelFile';row.append(file.path+'　'+size(file.size));
        del.textContent=file.locked?'使用中':'削除';del.disabled=file.locked;
        del.onclick=()=>confirmAction('モデルファイルを削除しますか？','models/llm/'+file.path+'　'+size(file.size)+'\nこのファイルを完全に削除します。ごみ箱には入りません。履歴や他のモデルは残ります。','完全に削除',async()=>{
          try{await setup('delete',{token:file.token,name:file.name,confirmed:true});await open()}
          catch(e){note(e.message)}
        });
        row.append(del);box.append(row)
      }
      const list=$('nativeModel');
      list.replaceChildren(...data.recommended.map(m=>new Option(size(m.size)+'　'+m.label+' · '+(m.ready?m.origin+'・'+m.status:m.status==='未導入'?'取得':m.status),m.id)));
      for(const m of data.models){
        if(m.origin==='Standard'&&data.recommended.some(x=>x.file===m.file))continue;
        list.add(new Option((m.recommended?'推奨　':'')+size(m.size)+'　'+m.file+'　'+m.origin,m.id));
      }
      const requested=file?data.models.find(x=>x.origin==='指定ファイル'):shared?data.models.find(x=>x.origin==='LM Studio'&&x.recommended):null;
      const prev=data.preference||{};
      const saved=!shared&&!file&&prev.source&&data.recommended.some(m=>m.id===prev.source);
      if(requested)list.value=requested.id;
      else if(saved)list.value=prev.source;
      else if(!shared&&!file&&prev.file){
        const old=data.models.find(m=>m.previous);
        if(old)list.value=old.id;
      }
      const restore=saved||!!selected()?.previous;
      $('nativeProfile').replaceChildren(new Option('ファイル名から自動判定','auto'),...data.profiles.map(x=>new Option(x.label,x.id)));
      if(restore&&[...$('nativeProfile').options].some(x=>x.value===prev.profile))$('nativeProfile').value=prev.profile;
      $('nativeContext').value=String(restore&&prev.context||0);
      $('nativeVision').checked=restore&&typeof prev.vision==='boolean'?prev.vision:!!selected()?.visionReady;
      $('nativeThreads').value=String(restore&&prev.threads||0);
      $('nativeBatch').value=String(restore&&prev.batch||0);
      $('reuseContext').checked=data.preference?.reuseContext===true;
      $('quickVulkan').checked=data.preference?.quickVulkan!==false;
      $('nativeLayers').value=String(data.preference?.layers??0);
      $('nativeDevice').value=data.preference?.device||'auto';
      $('nativePath').hidden=true;$('nativeFile').value='';
      note(shared?'LM Studioの会話用GGUF候補　'+data.models.filter(m=>m.origin==='LM Studio').length+'件。モデルを選んでください。':'');
      if(data.state.phase==='working'&&!working){
        void prepare(data.state.mode,data.state);
        return;
      }
      refresh();
    }catch(e){note(e.message)}
  }
  $('scanLocal').onclick=()=>open(true);
  $('specifyFile').onclick=()=>{$('nativePath').hidden=!$('nativePath').hidden;if(!$('nativePath').hidden)$('nativeFile').focus()};
  $('addLocalFile').onclick=()=>{
    const path=$('nativeFile').value.trim();
    if(path)void open(false,path);else note('GGUFのパスを入力してください。');
  };
  for(const id of ['nativeModel','nativeProfile','nativeContext','includeVoice','nativeVision','nativeDevice','quickVulkan','nativeBatch','reuseContext'])$(id).onchange=()=>{if(id==='nativeModel'){$('nativeVision').checked=!!selected()?.visionReady;$('nativeProfile').value='auto'}refresh()};
  function updateProgress(s){
    const bar=$('installBar');
    if(s.total)bar.value=Math.round(s.done/s.total*100);else bar.removeAttribute('value');
    $('installPhase').textContent=s.label;
    $('installFile').textContent=(s.file||'')+(s.total?'　'+size(s.done)+' / '+size(s.total):'');
  }
  async function useNative(){
    const target=await call('connect',{protocol:'builtin',preview:true,lan:false});
    if(target.models.length!==1)throw Error('起動したモデルを確認できません。');
    const response=await call('activate',{connection:target.connection,model:target.models[0]});
    info.previous=response.previous;selection=response.selection;showHistory(response.rows);warning('');$('network').close();$('text').focus();
  }
  $('install').oncancel=e=>e.preventDefault();
  $('cancelInstall').onclick=async()=>{
    if(!prepared)return;
    $('cancelInstall').disabled=true;$('installPhase').textContent='準備を中止しています…';
    try{await setup('cancel',{id:prepared.id})}catch(e){$('installPhase').textContent=e.message}
  };
  function fail(text){
    if($('trial').open)$('trialState').textContent=text;
    else if($('preferences').open)$('prefNote').textContent=text;
    else note(text);
  }
  async function prepare(mode,existing=null){
    if(working)return;
    working=true;voiceOnly=mode==='voice';note('');refresh();
    $('installTitle').textContent=voiceOnly?'音声を準備':'このPCで会話モデルを準備';
    $('cancelInstall').disabled=true;
    updateProgress({label:'確認中…'});$('install').showModal();
    try{
      prepared=existing||await setup('start',{mode,confirmed:true,source:voiceOnly?'recommended':$('nativeModel').value,
        profile:voiceOnly?'auto':$('nativeProfile').value,context:voiceOnly?0:Number($('nativeContext').value),
        reuseContext:$('reuseContext').checked,quickVulkan:$('quickVulkan').checked,device:voiceOnly?'cpu':$('nativeDevice').value,layers:voiceOnly?0:Number($('nativeLayers').value),vision:!voiceOnly&&$('nativeVision').checked,threads:voiceOnly?0:Number($('nativeThreads').value),batch:voiceOnly?0:Number($('nativeBatch').value),
        voice:voiceOnly||!hasVoice()&&$('includeVoice').checked});
      $('cancelInstall').disabled=false;
      while(prepared.phase==='working'){
        updateProgress(prepared);
        await new Promise(resolve=>setTimeout(resolve,450));
        prepared=await setup('status',{id:prepared.id});
      }
      info.asr=prepared.asr;info.tts=prepared.tts;
      updateEngines();$('install').close();
      if(prepared.phase!=='done')throw Error(prepared.label);
      if(voiceOnly){
        warning('');syncTrial();
        if($('preferences').open)$('prefNote').textContent='音声の準備ができました。試聴できます。';
      }else await useNative();
    }catch(e){
      if(!voiceOnly&&$('network').open)await open();
      fail(e.message+(prepared?.phase==='error'&&!voiceOnly?' 「準備して使う」で再試行できます。':''));
    }finally{
      $('install').close();working=false;prepared=null;
      if($('network').open)refresh();
      windowRefresh();
    }
  }
  $('switchNative').onclick=()=>{switching=!switching;refresh()};
  $('nativeStart').onclick=()=>{
    if(!catalog||working||current)return;
    const active=catalog.active.model;
    if(active&&switching){
      if(!$('nativeLayers').checkValidity()||!$('nativeThreads').checkValidity()||!$('nativeBatch').checkValidity()){note('起動設定の値を確認してください。');return}
      const label=$('nativeModel').selectedOptions[0].textContent;
      confirmAction('内蔵モデルを切り替えますか？',active+' をメモリから解放して '+label+' を起動します。\n'+cost('native')+'\n詳細画面での処理を終えてから切り替えてください。','切り替える',async()=>{
        try{
          const result=await setup('stop',{confirmed:true,model:active,connection:selection?.connection});
          if(result.disconnected){if(audio.input)endVoice();selection=null;showHistory([]);showActive()}
          switching=false;catalog.active={};await prepare('native');
        }catch(e){note(e.message)}
      });return;
    }
    const name=active||$('nativeModel').selectedOptions[0].textContent;
    if(active&&!audio.input)return useNative().catch(e=>note(e.message));
    confirmAction('このPCで会話を始めますか？',name+'\n'+(active?'':cost('native')+'\n')+
      '内蔵 llama.cpp をこのPCだけで起動します。外部サーバーのモデルは解放しません。'+
      (audio.input?'切り替え後にマイクを再開します。':''),
      active?'切り替える':'準備して使う',()=>active?useNative().catch(e=>note(e.message)):prepare('native'));
  };
  $('releaseNative').onclick=()=>confirmAction('内蔵モデルを解放しますか？',catalog.active.model+
      '\nStandardが起動した内蔵サーバーを終了します。モデルファイルは残ります。','解放',async()=>{
    try{
      const result=await setup('stop',{confirmed:true,model:catalog.active.model,connection:selection?.connection});
      if(result.disconnected){if(audio.input)endVoice();selection=null;showHistory([]);showActive()}
      await open();
    }catch(e){note(e.message)}
  });
  function syncTrial(){
    $('trialQuestion').disabled=false;
    $('voiceInstall').hidden=hasVoice();
    $('trialRun').disabled=!hasVoice();
    $('trialState').textContent=hasVoice()?'このテストの内容は会話履歴に残りません。':'先に音声を準備してください。会話モデルの取得は不要です。';
    $('trialRun').textContent='音声で試す';
  }
  $('tryLocal').onclick=()=>{
    $('trialLines').replaceChildren();
    syncTrial();$('trial').showModal();
  };
  $('voiceInstall').onclick=$('prepareVoiceSettings').onclick=async()=>{
    try{
      catalog=await setup('list');
      confirmAction('音声をこのPCに準備しますか？',cost('voice')+
        '\nHugging Face から音声モデルを取得し、照合後にこのフォルダーへ保存します。','音声を準備',()=>prepare('voice'));
    }catch(e){fail(e.message)}
  };
  function trialLine(label,body){
    const p=document.createElement('p'),b=document.createElement('b');
    b.textContent=label;p.append(b,document.createTextNode(body));$('trialLines').append(p);
  }
  $('trial').addEventListener('close',()=>{if(current?.trial)cancel()});
  $('trialRun').onclick=async()=>{
    if(current?.trial){cancel();syncTrial();$('trialQuestion').disabled=false;return}
    if(current)return;
    const r=begin(true);r.trial=true;
    const status=t=>$('trialState').textContent=t;
    $('trialQuestion').disabled=true;$('trialRun').textContent='中止';$('trialLines').replaceChildren();
    try{
      await audio.ready();
      const text=$('trialQuestion').value,job=crypto.randomUUID();
      r.jobs.add(job);status('質問の声を準備中…');
      const wav=await call('tts',{text,job,voice:settings.voice},r.signal);
      r.jobs.delete(job);if(current!==r)return;
      trialLine('合成した質問',text);
      status('質問を再生して、音声を認識中…');
      const [,result]=await Promise.all([audio.play(wav,text,r.signal),call('asr',wav,r.signal)]);
      if(current!==r)return;
      trialLine('聞き取った内容',result.text||'聞き取れませんでした');
      const request=chatClock.parse(result.text);
      if(!request)throw Error('質問を判定できませんでした。聞き取った内容を確認し、別の質問もお試しください。');
      const answer=chatClock.answer(request);
      trialLine('PCの時計から回答',answer);status('返答を読み上げています…');
      await speak(answer,r);
      if(current===r)status('確認完了　音声合成・認識・時計の参照・読み上げ');
    }catch(e){if(current===r)status(e.message)}
    finally{
      if(current===r){finish(r);$('trialQuestion').disabled=false;$('trialRun').textContent='もう一度試す'}
    }
  };
  async function resume(){
    if(working||current||selection)return;
    working=true;
    $('installTitle').textContent='前回の接続で再開';
    $('cancelInstall').disabled=true;
    updateProgress({label:info.previous.model+' を確認中…'});
    $('install').showModal();
    try{
      let result=await call('resume');
      if(result.preparing){
        prepared=result.preparing;
        $('cancelInstall').disabled=false;
        while(prepared.phase==='working'){
          updateProgress(prepared);
          await new Promise(resolve=>setTimeout(resolve,450));
          prepared=await setup('status',{id:prepared.id});
        }
        if(prepared.phase!=='done')throw Error(prepared.label);
        $('cancelInstall').disabled=true;
        result=await call('resume');
      }
      if(!result.selection)throw Error('前回のモデルを確認できません。');
      selection=result.selection;showHistory(result.rows);warning('');
    }catch(e){warning('前回の接続を復元できません。'+e.message+' 接続先を選び直せます。')}
    finally{$('install').close();working=false;prepared=null;windowRefresh()}
  }
  return {open,refresh,resume};
})();
