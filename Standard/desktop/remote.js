'use strict';
// Optional remote controls. Selecting or refreshing never issues load/unload.
(()=>{
  let entries=[],state=null,pending=false,number='';
  const remote=$('remote');
  const note=t=>$('remoteStatus').textContent=t;
  const selected=()=>entries[Number($('target').value)];
  function update(){
    const el=$('operate'), item=$('target').value?selected():null;
    $('targetName').textContent=item?[item.model,item.instance&&item.instance!==item.model?'ID  '+item.instance:''].filter(Boolean).join('\n'):'';
    el.textContent=!item?'モデルを選んでください':item.live?'メモリから解放':state.active.length?'会話モデルに選択':'読み込む';
    el.disabled=state?.management==='own-window'||!item||pending||state?.busy||!!item.unlisted||
      (item.live&&!item.instance);
    if(!pending&&state){
      note(state.management==='own-window'?'専用画面で読み込み・解放を行ってください。':state.busy?'処理中です。終了後に一覧を更新してください。':
        item?.unlisted?'保存済み一覧と一致しません。サーバー側で確認してください。':
        item&&!item.live&&state.active.length?'接続設定で切り替え方法を選べます。':'');
    }
  }
  async function request(operation,detail={}){
    return call('control',{connection:candidate.connection,operation,...detail});
  }
  function display(s){
    connected(s);state=s;
    entries=[...s.active.map(x=>({...x,live:true})),...s.available.map(model=>({model,live:false}))];
    $('counts').textContent='読み込み済み '+s.active.length+'件　未読込 '+s.available.length+'件';
    $('target').replaceChildren(new Option('操作するモデルを選ぶ',''));
    entries.forEach((x,i)=>$('target').add(new Option((x.unlisted?'要確認':x.live?'読み込み済み':'保存済み')+' · '+x.model,String(i))));
  }
  function mode(force=false){
    const supported=candidate.remote&&candidate.protocol==='strata';
    const pairing=supported&&(force||!candidate.paired);
    $('renewPair').hidden=!supported||!candidate.paired;
    $('renewPair').textContent=pairing?'登録を変更せず戻る':'登録済みのPCを再登録';
    $('pair').hidden=!pairing;
    $('inventory').hidden=pairing;
    return pairing;
  }
  async function run(label,fn){
    if(pending)return;
    pending=true;note(label);
    for(const b of remote.querySelectorAll('button,select'))b.disabled=true;
    let error='';
    try{await fn()}
    catch(e){state=null;entries=[];$('target').replaceChildren();$('counts').textContent='一覧を確認してください';error=e.message}
    finally{
      pending=false;
      for(const b of remote.querySelectorAll('button,select'))b.disabled=false;
      $('register').disabled=!number;
      update();
      if(error)note(error);
    }
  }
  remote.oncancel=e=>{if(pending)e.preventDefault()};
  $('target').onchange=update;
  $('reload').onclick=()=>run('確認中…',async()=>display(await request('list')));
  $('control').onclick=()=>{
    state=null;entries=[];number='';$('digits').textContent='';$('register').disabled=true;
    $('target').replaceChildren();$('counts').textContent='';
    $('controlTitle').textContent=candidate.protocol==='strata'&&candidate.remote?'Strata Model Switch':services[candidate.protocol]+' のモデル';
    $('remoteHost').textContent=routeText(candidate)+'　'+candidate.url;
    note('');remote.showModal();
    if(!mode())$('reload').click();
  };
  $('operate').onclick=()=>{
    const item=selected(), revision=state?.revision;
    if(!item||!revision||$('operate').disabled)return;
    if(!item.live&&state.active.length){
      remote.close();$('model').value=item.model;$('model').dispatchEvent(new Event('change'));
      $('use').focus();return;
    }
    const op=item.live?'unload':'load';
    confirmAction(item.live?'メモリから解放しますか？':'このモデルを読み込みますか？',
      $('remoteHost').textContent+'\n'+$('targetName').textContent+'\n'+
      (item.live?'他の利用者が使用中でないことを確認してください。モデルファイルは残ります。':'選んだPCのメモリを使用します。他のモデルは自動で解放しません。'),
      item.live?'解放':'読み込む',()=>run('完了を確認しています…',async()=>{
        $('model').disabled=$('use').disabled=true;
        const result=await request(op,{revision,confirmed:true,model:item.model,instance:item.instance});
        connected(result);
        display(await request('list'));
      }));
  };
  $('renewPair').onclick=()=>{
    if(pending||!candidate.paired)return;
    number='';$('digits').textContent='';$('register').disabled=true;
    if(mode($('pair').hidden))note('通常は再登録不要です。番号の表示だけでは登録は変わりません。');
    else $('reload').click();
  };
  $('previewNumber').onclick=()=>run('番号を確認しています…',async()=>{
    number='';$('digits').textContent='';
    number=(await request('preview')).number;
    $('digits').textContent=number.match(/.{4}/g).join(' ');
    note('両方のPCで同じ番号になっていることを確認してください。');
  });
  $('register').onclick=()=>confirmAction('別PCに新しく登録しますか？',
    'この操作で別PCにある以前の登録が置き換わります。常用版と共有している場合はキャンセルし、常用版側で再登録してください。',
    '新しく登録',()=>run('別PCで接続元を確認し、承認してください。',async()=>{
      const result=await request('register',{number,confirmed:true});
      number='';$('digits').textContent='';candidate.paired=result.paired;
      mode();display(await request('list'));
    }));
})();
