'use strict';
(() => {
  const dlg=$('studio'), player=$('songOutput'), launch=$('openStudio');
  const viewer=$('photoViewer'),large=viewer.querySelector('img');
  const thumbnails='#comparison img,#log .mediaResult img,#log img.attachedPhoto,#pictureOutput';
  function expand(img){
    if(viewer.open||!img.naturalWidth)return;
    large.alt=img.alt;large.src=img.currentSrc||img.src;
    viewer.showModal();zoom(1);
  }
  document.addEventListener('click',e=>{
    if(e.target.matches(thumbnails))expand(e.target);
  });
  document.addEventListener('keydown',e=>{
    if(!e.isComposing&&!e.repeat&&['Enter',' '].includes(e.key)&&e.target.matches(thumbnails)){
      e.preventDefault();expand(e.target);
    }
  });
  let scale=1,dx=0,dy=0,drag,moved=false;
  const [minus,reset,plus]=$('zoomTools').children;
  function zoom(value){
    scale=Math.min(8,Math.max(1,value));
    const limit=(v,size)=>Math.sign(v)*Math.min(Math.abs(v),size*(scale-1)/2);
    dx=limit(dx,large.clientWidth);dy=limit(dy,large.clientHeight);
    large.style.transform='translate('+dx+'px,'+dy+'px) scale('+scale+')';
    large.style.cursor=scale>1?'grab':'zoom-out';reset.textContent=Math.round(scale*100)+'%'
  }
  reset.onclick=()=>zoom(1);minus.onclick=()=>zoom(scale/1.25);plus.onclick=()=>zoom(scale*1.25);
  large.onwheel=e=>{e.preventDefault();zoom(scale*(e.deltaY<0?1.25:.8))};
  large.ondragstart=()=>false;
  large.onpointerdown=e=>{moved=false;if(scale>1){drag=[e.clientX-dx,e.clientY-dy];large.setPointerCapture(e.pointerId)}};
  large.onpointermove=e=>{if(drag){dx=e.clientX-drag[0];dy=e.clientY-drag[1];moved=true;zoom(scale)}};
  large.onlostpointercapture=large.onpointerup=()=>{drag=null};
  viewer.addEventListener('click',e=>{if(!e.target.closest('#zoomTools')&&!(e.target===large&&moved))viewer.close()});
  viewer.addEventListener('close',()=>{if(!viewer.open)large.removeAttribute('src')});
  const api=(op,more={})=>call('creation',{op,...more});
  const deviceLabel={gpu:'GPU · CUDA',vulkan:'GPU · Vulkan',cpu:'CPU'};
  const deviceHelp={
    auto:'導入済みのCUDA、Vulkan、CPUの順に選びます。初回は対応PCでVulkanを準備します。',
    vulkan:'Vulkan対応GPUを使います。エンジンは約33 MBです。60秒保持がオンなら「準備を確認」で試し描きを行います。',
    gpu:'NVIDIA専用です。未導入の場合はエンジンとライブラリの取得に約1.01 GB必要です。',
    cpu:'GPUを使わずに描画します。画像の大きさによっては時間がかかります。'
  };
  const local=(s)=>s.replace(/\s+/g,' ').trim();
  const el=(name,value)=>{const node=document.createElement(name);node.textContent=value;return node};
  let opts,state={phase:'idle'},view='image',wait=false,timer,showId='',url='',revision='',seq=0;
  let allowResume=null,restoreTimer,epoch=0;
  let chosenVoice='';
  $('singVoice').onchange=()=>{chosenVoice=$('singVoice').value};
  const on=()=>view!=='works' && $(view+'Enabled').checked;
  const viaModel=()=>view==='song'?$('composition').value==='topic':view==='image'&&$('translateArt').checked;
  const lan=()=>!!selection && (selection.lan || selection.remote);
  const isBusy=()=>state.phase==='working';
  const pictureInput=()=>({folder:$('artFolder').value.trim(),hold:$('artHold').checked,
    artKeepDays:Number($('artKeepDays').value),songKeep:Number($('songKeep').value),artAuto:$('artAuto').checked,
    imageIntent:$('imageIntent').checked,songIntent:$('songIntent').checked,exportDir:$('exportDir').value.trim(),
    songStyle:$('songStyle').value,songLength:Number($('songLength').value),verifySong:$('verifySong').checked,
    loraOne:$('loraOne').value,loraTwo:$('loraTwo').value,
    strengthOne:Number($('strengthOne').value),strengthTwo:Number($('strengthTwo').value),
    pictureStyle:$('pictureStyle').value,artFormat:$('artFormat').value,
    device:$('artDevice').value,image:$('imageEnabled').checked,song:$('songEnabled').checked});
  const textBox=()=>view==='image'?$('pictureText'):$('songText');
  const pending=()=>opts && Object.keys(opts).some(k=>pictureInput()[k]!==opts[k]);
  const clearReview=()=>{revision='';$('prepReview').hidden=true;$('reviewOK').checked=false;$('getComponents').disabled=true};
  function note(value='',alert=false){
    $('studioState').textContent=value;
    $('studioState').dataset.alert=String(alert);
  }
  function abortPlayer(){
    player.pause();
    player.removeAttribute('src');
    player.load();
    if(url){URL.revokeObjectURL(url);url=''}
    $('pictureOutput').removeAttribute('src');
    $('saveWork').removeAttribute('href');
    $('workBody').hidden=true;$('studioBlank').hidden=false;
    showId='';++seq;
  }
  function working(st){
    const previous=state.result;
    state=st;launch.classList.toggle('running',isBusy());
    if(previous&&previous!==st.result&&![...$('log').querySelectorAll('.mediaResult')].some(n=>n.dataset.workId===previous)){
      void api('forgetPreview',{id:previous}).catch(()=>{});
    }
    launch.title=isBusy()?'作成中　'+st.message:'画像・音楽の作成と追加設定';
    if(st.phase!=='idle')note(st.message,st.phase==='error');
    render();
  }
  function render(){
    const busy=isBusy(),hold=busy||wait||!opts,song=view==='song',works=view==='works',enable=on();
    for(const kind of ['image','song']){
      $(kind+'Enabled').disabled=hold;
      $(kind+'Options').hidden=!$(kind+'Enabled').checked;
      $(kind+'Options').disabled=hold;
    }
    $('imageInfo').textContent=$('imageEnabled').checked?deviceHelp[$('artDevice').value]+'英語なら会話モデルなしでも描けます。':'チェックを入れると画像の設定が開きます。ここではファイルを取得しません。';
    $('songInfo').textContent=$('songEnabled').checked?'歌声と伴奏はこのPCのCPUで合成し、FFmpegで音声ファイルに変換します。':'チェックを入れると音楽の設定が開きます。ここではファイルを取得しません。';
    const keep=Number($('artKeepDays').value),music=Number($('songKeep').value);
    $('artAuto').disabled=hold||!keep;
    if(!keep)$('artAuto').checked=false;
    $('exportRow').hidden=!$('artAuto').checked;
    $('keepHint').textContent=!keep?'作品一覧に残しません。必要なときは手動保存かお気に入り登録ができます。':keep<0?'新しい画像を作品一覧に残します。':'期限が来ると履歴と変更のない自動保存ファイルを削除します。手動保存とお気に入りは残ります。';
    $('songHint').textContent=!music?'アプリを閉じる前に、手動保存やお気に入り登録ができます。':music<0?'新しい曲を作品一覧に残します。':'件数を超えた曲は古い順に削除します。お気に入りと無期限の曲は残ります。';
    const manual=$('composition').value==='lyrics';
    $('lyricsNote').hidden=!manual;
    $('lyricsNote').textContent='1行2〜15文字の日本語で'+($('songLength').value==='10'?'3':'8')+'行。自分で書いた歌詞を入れてください。';
    $('songTextLabel').textContent=manual?'歌詞':'曲の題材';
    $('songText').placeholder=manual?'例　朝の窓辺に\n白い雲ひとつ\nそっと手を振る':'例　朝の窓辺で白い雲を見送る歌';
    $('qualityRow').hidden=$('artFormat').value==='png';
    $('studioBlank').querySelector('use').setAttribute('href',song?'#i-song':'#i-draw');
    $('studioBlank').querySelector('h3').textContent=works?'作品の確認':song?'作成した音楽':'作成した画像';
    $('studioBlank').querySelector('p').textContent=works?'一覧から作品を選んでください。':'できあがると、ここに表示されます。';
    const needs=enable&&viaModel(), remote=needs&&lan();
    $('remoteWork').hidden=!remote;
    const destination=needs?selection?(lan()?'別PC':'このPC')+'の '+selection.model+' に'+(song?'題材':'画像の説明')+'だけを送ります。会話履歴は送りません。'
      :('会話モデルが未接続です。'+(song?'「自分の歌詞に曲を付ける」なら接続不要です。':'英語を直接使う場合は「英文に変換」を外してください。'))
      :enable?'このPCだけで作成します。会話モデルには送りません。':'';
    $('creationDestination').textContent=destination;
    $('makeWork').textContent=song?'音楽を作成':'画像を作成';
    $('makeWork').hidden=$('checkWork').hidden=works||!enable||busy||!!revision;
    $('checkWork').disabled=hold;
    $('makeWork').disabled=hold||!textBox().value.trim()||(needs&&!selection)||(remote&&!$('allowWorkLAN').checked);
    $('getComponents').disabled=hold||!$('reviewOK').checked;
    $('stopCreation').hidden=!busy;
    $('stopCreation').disabled=wait;
    for(const id of ['showImage','showSong','showWorks'])$(id).disabled=wait;
  }
  function displayList(rows){
    const list=$('artifacts');
    list.replaceChildren();
    if(!rows.length)list.append(el('p','保存した作品はまだありません。'));
    for(const row of rows){
      const b=document.createElement('button');
      b.append(el('small',(row.feature==='song'?'音楽　':'画像　')+row.created.replace('T',' ')),el('span',(row.favorite?'★ ':'')+local(row.title)));
      b.setAttribute('aria-pressed',String(row.id===showId));
      b.dataset.key=row.id;
      b.onclick=()=>fetchWork(row.id).catch(fail);
      list.append(b);
    }
  }
  async function fetchWork(id){
    abortPlayer();
    const order=seq,r=await api('get',{id});
    if(!dlg.open||order!==seq)return;
    const bytes=Uint8Array.from(atob(r.data),ch=>ch.charCodeAt(0));
    const item=r.item,song=item.feature==='song';
    url=URL.createObjectURL(new Blob([bytes],{type:r.mime}));
    showId=id;
    $('pinWork').textContent=item.favorite?'★ お気に入り済み':'☆ お気に入り';
    $('pinWork').setAttribute('aria-pressed',String(!!item.favorite));
    $('pinWork').onclick=()=>locked(async()=>{
      await api('favorite',{id,value:!item.favorite});refreshInfo(await api('info'));await fetchWork(id);
    });
    $('studioBlank').hidden=true;$('workBody').hidden=false;
    $('workTitle').textContent=item.title;
    $('workTitle').hidden=!song&&item.prompt.startsWith(item.title);
    $('workData').textContent=song?[item.genre,item.seconds+'秒',info.voices.find(v=>v.id===item.voice)?.name||item.voice,
      ({checked:'歌詞を照合済み',off:'歌詞照合なし',unavailable:'歌詞照合を省略',interrupted:'歌詞照合を途中で終了'})[item.lyricCheck]].join('　'):
      item.width+' × '+item.height+'　'+deviceLabel[item.device]+'　シード '+item.seed+'　'+item.mode;
    $('workText').textContent=song?item.lyrics.join('\n'):item.prompt;
    player.hidden=!song;$('pictureOutput').hidden=song;
    if(song)player.src=url;
    else $('pictureOutput').src=url;
    $('saveWork').href=url;$('saveWork').download='Strata-'+item.created.replace(/[:T]/g,'-')+'.'+item.format;
    $('usePrompt').hidden=song;
    $('usePrompt').onclick=()=>{
      choose('image');$('pictureText').value=item.prompt;$('translateArt').checked=false;
      $('pictureStyle').value='auto';$('artTags').value='';render();
      if(!$('imageEnabled').checked)note('画像作成をオンにすると、英文を編集できます。');
    };
    for(const b of $('artifacts').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.key===id));
    $('workPreview').scrollTop=0;
    if(matchMedia('(max-width:690px)').matches)$('workPreview').scrollIntoView({block:'start'});
  }
  function refreshInfo(r){
    opts=r.options;
    for(const k of ['artKeepDays','songKeep','exportDir','songLength','songStyle','pictureStyle','artFormat'])$(k).value=opts[k]??(k==='exportDir'?'':'0');
    for(const k of ['imageIntent','songIntent','artAuto','verifySong'])$(k).checked=!!opts[k];
    for(const k of ['image','song'])$(k+'Enabled').checked=opts[k];
    $('artDevice').value=opts.device;$('artFolder').value=opts.folder;$('artHold').checked=opts.hold;
    $('freeArt').hidden=!r.held;
    for(const name of ['loraOne','loraTwo']){
      const field=$(name),current=opts[name];
      $('strength'+name.slice(4)).value=opts['strength'+name.slice(4)]??0.6;
      field.replaceChildren(new Option('使わない',''),...r.loras.map(n=>new Option(n,n)));
      if(current){
        if(!r.loras.includes(current))field.add(new Option(current+'（未検出）',current));
        field.value=current;
      }
    }
    displayList(r.results);working(r.state);
  }
  function choose(kind){
    view=kind;abortPlayer();clearReview();$('allowWorkLAN').checked=false;
    for(const [k,btn] of [['image','showImage'],['song','showSong'],['works','showWorks']]){
      $(btn).setAttribute('aria-pressed',String(k===kind));$(k+'Page').hidden=k!==kind;
    }
    dlg.querySelector('.studioBody').scrollTop=0;
    $('studioInputs').scrollTop=0;$('workPreview').scrollTop=0;
    if(!isBusy())note();
    if(!isBusy()&&state.phase==='done'&&state.feature===kind&&dlg.open)void fetchWork(state.result).catch(fail);
    if(state.phase==='review'&&state.feature===view&&!pending())review(state);
    render();
  }
  function review(st){
    revision=st.revision;
    $('reviewOK').checked=false;
    $('prepFiles').textContent=(st.backend?deviceLabel[st.backend]+'\n':'')+st.files.map(i=>i.name+'　'+(i.bytes/1e6).toFixed(1)+' MB　'+i.source).join('\n')+
      '\n合計 '+(st.bytes/1e6).toFixed(1)+' MB　このフォルダー内だけに保存します。';
    $('termsArea').hidden=st.feature!=='image';
    $('prepReview').hidden=false;
    render();
    $('prepReview').scrollIntoView({block:'nearest'});
  }
  const fail=e=>note(e.message||'処理を確認してください。',true);
  async function locked(fn){
    if(wait)return;
    wait=true;render();
    try{await fn()}catch(e){
      if(opts&&pending()){
        try{refreshInfo(await api('info'))}catch{}
      }
      fail(e);
    }finally{wait=false;render()}
  }
  async function saveOptions(){
    if(pending()){
      clearReview();
      refreshInfo(await api('save',{options:pictureInput()}));
      note('追加設定を保存しました。');
    }
  }
  async function progress(st){
    clearTimeout(timer);working(st);
    if(isBusy()){
      timer=setTimeout(async()=>{try{await progress(await api('status'))}catch(e){fail(e)}},400);
      return;
    }
    if(!dlg.open)return;
    const turn=epoch;
    const r=await api('info');
    if(turn!==epoch||!dlg.open||st.job!==r.state.job)return;
    refreshInfo(r);
    if(st.phase==='review'&&st.feature===view)review(st);
    if(st.phase==='done'&&(st.feature===view||view==='works'))await fetchWork(st.result);
  }
  function payload(){
    const image=view==='image',v=id=>$(id).valueAsNumber;
    const base={feature:view,source:textBox().value.trim()};
    if(viaModel()){
      base.connection=selection?.connection;base.model=selection?.model;
      base.allowRemote=lan()&&$('allowWorkLAN').checked;
    }
    if(image){
      for(const input of $('imageOptions').querySelectorAll('input[type=number]')){
        if(input.id==='artSeed'&&!input.value&&!input.validity.badInput)continue;
        if(!input.value||!input.checkValidity()){
          if(input.closest('details'))input.closest('details').open=true;
          input.focus();input.reportValidity();throw Error('画像の数値を確認してください。');
        }
      }
      return {...base,translate:$('translateArt').checked,width:v('artWidth'),height:v('artHeight'),style:$('pictureStyle').value,
        steps:v('artSteps'),cfg:v('artCfg'),seed:$('artSeed').value?v('artSeed'):null,format:$('artFormat').value,quality:v('artQuality'),
        tags:$('artTags').value,loras:['One','Two'].map(s=>({lora:$('lora'+s).value,loraStrength:v('strength'+s)}))};
    }
    return {...base,seconds:Number($('songLength').value),voice:$('singVoice').value,
      genre:$('songStyle').value,lyrics:$('composition').value==='lyrics',check:$('verifySong').checked};
  }
  function start(op){
    const body=op==='generate'?payload():{feature:view,confirmed:$('reviewOK').checked,revision};
    return locked(async()=>{
      await saveOptions();
      clearReview();abortPlayer();
      const result=await api(op,body);
      $('allowWorkLAN').checked=false;
      await progress(result);
    });
  }
  async function open(requested){
    if(!info||!settings||dlg.open||wait)return;
    clearTimeout(restoreTimer);++epoch;
    if(current?.preview)stopPreview();
    if(playing){allowResume=pausedBySong;playing.pause()}
    if(audio.input&&!audio.input.paused){allowResume=audio.input;audio.pauseInput(true)}
    dlg.showModal();
    fillVoices($('singVoice'));
    $('singVoice').value=chosenVoice||settings.voice;
    if(!opts){
      $('translateArt').checked=!!selection;
      $('composition').value=selection?'topic':'lyrics';
    }
    await locked(async()=>{
      const r=await api('info');
      refreshInfo(r);
      choose(isBusy()?r.state.feature:requested==='image'||requested==='song'?requested:!opts.image&&opts.song?'song':view);
      if(isBusy())await progress(state);
      else if(r.state.phase==='done'&&r.state.feature===view)note(r.state.message);
      else if(r.state.phase==='error')note(r.state.message,true);
      else if(!r.options.image&&!r.options.song)note('使う機能をオンにすると、設定を保存します。');
    });
  }
  const hints={
    imageEnabled:'オンにすると、Animaで画像を作成できます。チェックだけではダウンロードしません。',
    songEnabled:'オンにすると、Irodoriの声に伴奏を付けられます。チェックだけではダウンロードしません。',
    checkWork:'このPCのモデルと追加部品を照合し、足りないファイルと容量を表示します。自動取得はしません。Vulkanの60秒保持が有効な場合は、準備後に試し描きします。',
    imageIntent:'会話から直接作成します。日本語の説明は選択中の会話モデルで英訳します。オフでもこの画面から作れます。',
    songIntent:'会話から直接作成します。選択中の会話モデルに題材を送って作詞・作曲します。',
    artDevice:'自動ではCUDAの新規取得は行いません。方式を指定するとその方式だけを使います。画像モデルは共通です。',
    artKeepDays:'設定はこれから作る画像に適用します。保存しない場合も画面から手動保存できます。',
    artAuto:'作品履歴と同じ期間、指定先にも画像を保存します。保存しないときは選べません。',
    exportDir:'空欄ならピクチャ内の Strata Chat Standard に保存します。モデルの参照先とは別です。',
    songKeep:'最新の件数を選ぶと、次回の保存時に件数管理の対象曲だけを整理します。お気に入りは残ります。',
    artFolder:'既存のAnima Lite Portableのルートを指定します。照合済みのモデルとエンジンを読み取り専用で使います。',
    artHold:'次の作成を早くする代わりに、描画後も60秒間はメモリを使用します。',
    translateArt:'画像の説明だけを選択中の会話モデルで英訳します。会話履歴は送りません。',
    verifySong:'作成後にHaasで歌声を聞き取り、必要なフレーズを歌い直します。マイクは使いません。',
    pinWork:'今回だけの作品も、お気に入りにするとアプリを終了しても残ります。',
    getComponents:'確認した追加ファイルだけを取得します。取得後に作成ボタンを押してください。',
    makeWork:'入力した内容で作成します。足りないファイルがあれば先に確認画面を表示します。',
    saveWork:'ブラウザーからファイルを保存します。保存期間の影響は受けません。',
    composition:'会話モデルで題材から作詞するか、自分の歌詞に伴奏を付けます。',
    singVoice:'音声会話とは別に歌唱する声を選べます。',songLength:'題材から作る場合は10秒か30秒を選べます。'
  };
  for(const [id,tip] of Object.entries(hints)){
    const box=$(id);box.title=tip;
    if(box.closest('label'))box.closest('label').title=tip;
  }
  // Explicit creation requests only. Questions about the feature and negations stay in chat.
  function request(text){
    const q=text.normalize('NFKC').trim().replace(/\s+/g,' ')
      .replace(/(画像|イラスト|似顔絵|写真|音楽|楽曲|曲|歌|うた|壁紙|ポスター|絵)([をにでの]?)[、, ]+(?=(?:作|つく|描|生成|制作|お願い|歌って))/g,'$1$2')
      .replace(/(作成|生成|制作|作って|つくって|描いて|歌って)[、, ]+(?=して|ください|欲しい|ほしい)/g,'$1');
    if(!q||/(?:作|つく|描|か|歌|うた|生成|作成)(?:らない|かない|わない|らず|かず|わず|しない|せず)|してほしくない|作ってほしくない|作らなくて|作る方法|作成方法|禁止|やめて|キャンセル|作り方|描き方|生成方法|設定方法|歌詞だけ|翻訳|英訳|プロンプト(?:を|だけ)|という(?:意味|言葉|文)|台詞|セリフ|[」』”"]$/.test(q))return;
    const cleaned=q.replace(/「[^」]*」|『[^』]*』|"[^"]*"/g,'□');
    const art='(?:画像|イラスト|絵|写真|アイコン|アバター|壁紙|ポスター|風景画|似顔絵)';
    const song='(?:音楽|楽曲|曲|歌|うた|一曲|1曲|オリジナルソング)';
    const verb='(?:を|に|で|が|の)?(?:作成|生成|製作|制作|作って|つくって|作りたい|作れ|お願い|作ってもらえ|作っていただけ|作成してもらえ)';
    const tail='(?:して|する|ほしい|欲しい|みて|みる|ください|下さい|くれる|くれますか|くれない|くれませんか|もらえますか|もらっていい|お願い(?:します)?|いただけますか|ちょうだい|ますか|よ|ね|な|を|です|ます|っす)*[、。!?,. ]*$';
    const kinds=[['image',art,verb,'(?:描いて|描いてみて|描いてもらえ|描きたい|描画して)'],['song',song,verb,'(?:歌って|うたって|歌ってみて|歌ってもらえ|作曲して)']];
    for(const [kind,noun,action,direct] of kinds){
      const command='(?:'+noun+'\\s*'+action+'|'+direct+')';
      const prefix=new RegExp('(?:^|[、。,.! ]|じゃあ|では|まず|次は|お願いだから)('+command+')(?:して)?(?:ください|下さい|ほしい|お願い(?:します)?)?[。!、,. ]+(.+)$');
      const head=q.match(prefix);
      const suffix=new RegExp(command+tail);
      if(!suffix.test(cleaned)&&!(head&&prefix.test(cleaned)))continue;
      if(/(?:できる|できます|出来ます|可能|できない|できません|なぜ|失敗|どうやって|ですか)[?。!、 ]*$/.test(q))continue;
      let source=head&&!suffix.test(cleaned)?head[2]:q.replace(suffix,'');
      source=source.split(/[。!?]/).filter(Boolean).at(-1)||'';
      source=source.replace(/^(?:(?:えーと?|えっと|あの|じゃあ|では|次は|まず|なんか|何か|ちょっと|お願い|そうですね)[、 ]*)+/,'')
        .replace(new RegExp('(?:の|を)?'+noun+'(?:を|に|で)?$'),'').replace(/(?:を|の|に|で|について)?[、。!?,. ]*$/,'').trim();
      return {kind,source:source||(kind==='image'?'おまかせの風景イラスト':'朝の光をテーマにしたオリジナル曲')};
    }
  }
  function readyFields(kind,source){
    choose(kind);
    textBox().value=source;
    if(kind==='image')$('translateArt').checked=/[ぁ-ヿ一-龥]/.test(source);
    else $('composition').value='topic';
    render();
  }
  let playing=null,pausedBySong=null,resumeSong,heldSong=null;
  const compact=q=>String(q||'').normalize('NFKC').replace(/[\s\p{P}]/gu,'').replaceAll('止めて','とめて');
  function playbackCommand(text){
    const q=compact(text);
    if(playing)return playing.command(text);
    if(heldSong?.isConnected&&/^(?:(?:歌|音楽|曲)を?)?(?:続けて|つづけて|再開して|再生して)(?:ください|下さい)?$/.test(q)){
      heldSong.play().catch(()=>warning('再生ボタンで曲を聴けます。'));return true;
    }
    if(/^(?:(?:さっき|先ほど|前)の)?(?:画像|イラスト|絵)を?(?:もう一度|もう一回)?(?:見せて|表示して|再表示して)(?:ください|下さい)?$/.test(q)){
      const image=Array.from($('log').querySelectorAll('.mediaResult img')).at(-1);
      if(image){image.scrollIntoView({block:'center'});return true}
    }
    return false;
  }
  function resumeCapture(){
    clearTimeout(resumeSong);
    resumeSong=setTimeout(()=>{
      if(!playing&&pausedBySong&&pausedBySong===audio.input&&!dlg.open&&!current?.preview)audio.pauseInput(false);
      if(!playing)pausedBySong=null;
    },450);
  }
  let historyRevision=0;
  function rememberImage(item,target){
    if(target&&item.feature==='image'&&!item.temporary)void call('books',{...target,action:'image',key:item.id}).catch(e=>warning(e.message))
  }
  async function restoreImages(){
    const rev=++historyRevision,target=selection;
    if(!target)return;
    try{
      const {keys}=await call('books',{...target,action:'images'});
      for(const id of keys){
        if(rev!==historyRevision||selection!==target)return;
        const data=await api('get',{id}).catch(()=>null);
        if(rev!==historyRevision||selection!==target)return;
        if(!data||data.item.temporary||data.item.feature!=='image')continue;
        mediaControls(message('assistant',data.item.title||'保存した画像',false),data.item,data,{selection:target})
      }
    }catch(e){if(rev===historyRevision)warning(e.message)}
  }
  function mediaControls(node,item,bytes,answer){
    const song=item.feature==='song';
    const div=el('div','');div.className='mediaResult';div.dataset.workId=item.id;
    const media=document.createElement(song?'audio':'img');
    if(song){
      media.controls=true;
      const lyrics=compact((item.lyrics||[]).join(''));
      media.command=text=>{
        const q=compact(text);
        if(!q||lyrics.includes(q)||playing!==media)return false;
        const pause=/^(?:ちょっと待って|待って|(?:歌|曲|音楽)?を?(?:一時停止|一旦停止)(?:して)?)(?:ください|下さい)?$/.test(q);
        if(!pause&&!/^(?:はい|あ|もう)?(?:歌唱|歌|音楽|曲|再生)?(?:を|は)?(?:ストップ|すとっぷ|stop|とめて|やめて|停止|中断)(?:して)?(?:ください|下さい|ね|よ)?$/i.test(q))return false;
        media.pause();heldSong=pause?media:null;
        if(!pause)media.currentTime=0;
        return true;
      };
      media.addEventListener('play',()=>{
        if(playing&&playing!==media)playing.pause();
        playing=media;heldSong=null;
        if(audio.input&&!audio.input.paused){
          audio.reset(audio.input);audio.input.songLong=false;
          if(!['interrupt','smart'].includes(prefs().barge)){pausedBySong=audio.input;audio.pauseInput(true)}
        }
      });
      for(const event of ['pause','ended','error'])media.addEventListener(event,()=>{
        if(playing===media){playing=null;if(audio.input&&!audio.input.paused){pausedBySong=audio.input;audio.pauseInput(true)}resumeCapture()}
      });
    }else{
      media.alt=item.title||'作成した画像';media.tabIndex=0;media.setAttribute('role','button');
      media.setAttribute('aria-haspopup','dialog');media.title='クリックで拡大';
    }
    const blob=URL.createObjectURL(new Blob([Uint8Array.from(atob(bytes.data),v=>v.charCodeAt(0))],{type:bytes.mime}));
    media.src=blob;
    const removal=new MutationObserver(()=>{if(!div.isConnected){
      if(song)media.pause();URL.revokeObjectURL(blob);removal.disconnect();
      if(item.temporary&&!closed)void api('forgetPreview',{id:item.id}).catch(()=>{});
    }});
    removal.observe($('log'),{childList:true});
    const save=el('a','名前を付けて保存');save.href=blob;save.download='Strata-'+item.id+'.'+item.format;
    const pin=el('button','お気に入りに保存');pin.type='button';
    pin.onclick=async()=>{
      pin.disabled=true;
      try{await api('favorite',{id:item.id,value:true});rememberImage({...item,temporary:false},answer.selection);pin.textContent='★ お気に入りに保存済み'}
      catch(e){pin.disabled=false;warning(e.message)}
    };
    if(!song){const line=el('div','');line.className='imageFrame';line.append(media);div.append(line)}
    else div.append(media);
    div.append(save,pin);node.after(div);
    const follow=()=>{if($('latest').hidden)followLog()};
    media.onload=follow;follow();
    if(song&&answer.track)media.play().catch(()=>warning('再生ボタンで曲を聴けます。'));
  }
  async function fromChat(text,req,spoken=false){
    const {kind,source}=req;
    const r=begin(false);r.feature=kind;r.selection=selection;r.track=spoken||!!settings.speech;
    message('user',text);r.reply=message('assistant','準備を確認中…');refresh();
    let sent,prepared=false;
    try{
      const snapshot=await api('info');
      if(current!==r)return;
      if(snapshot.state.phase==='working'||wait||dlg.open)throw Error('作成画面で進行中の処理を確認してください。');
      refreshInfo(snapshot);
      fillVoices($('singVoice'));
      $('singVoice').value=chosenVoice||settings.voice;
      readyFields(kind,source);
      if(!opts[kind]||!opts[kind+'Intent']){
        const why=!opts[kind]?'「'+(kind==='image'?'画像':'音楽')+'作成を使う」をオンにしてください。':
          '会話からの作成はオフです。ここで手動作成できます。';
        r.reply.textContent=why;
        await open();readyFields(kind,source);note(why);return;
      }
      if(selection!==r.selection||r.signal.aborted)return;
      const body={...payload(),...req.options};
      // Chat already targets this model. Do not carry permission into the manual editor.
      if(viaModel()&&lan())body.fromChat=true;
      if(kind==='song'){
        const seconds=text.normalize('NFKC').match(/(?:^|[^\d一二三四五六七八九十百])([13]0|三十|十)\s*秒/);
        if(seconds)body.seconds=({'十':10,'三十':30})[seconds[1]]||Number(seconds[1]);
        for(const [pattern,genre] of [[/ピアノ/,'piano'],[/カフェ/,'cafe'],[/オルゴール/,'box'],[/ラップ/,'rap'],[/ボサノバ/,'bossa'],[/アイドル/,'idol'],[/スウィング/,'swing'],[/チップチューン/,'chip'],[/フューチャーベース/,'future']])if(pattern.test(text)){body.genre=genre;break}
      }
      const stop=()=>{if(sent)void api('cancel',{job:sent}).catch(()=>{})};
      r.signal.addEventListener('abort',stop,{once:true});
      let st=await api('generate',body);
      sent=st.job;
      if(r.signal.aborted){stop();return}
      prepared=true;
      while(current===r&&st.phase==='working'){
        working(st);r.reply.textContent=st.message;phase(kind==='song'?'作曲中':'描画中');
        await new Promise(resolve=>setTimeout(resolve,kind==='image'?120:400));
        st=await api('status');
        if(st.job!==sent)throw Error('作成画面で結果を確認してください。');
      }
      if(current!==r)return;
      working(st);r.reply.textContent=st.message;
      if(st.phase==='done'){
        const result=await api('get',{id:st.result});
        if(current!==r)return;
        r.reply.textContent=(kind==='song'?result.item.title+'　'+result.item.seconds+'秒':result.item.width+' × '+result.item.height+'　'+deviceLabel[result.item.device])+'　'+st.message;
        mediaControls(r.reply,result.item,result,r);rememberImage(result.item,r.selection);
        VoiceActions.created(result.item,body,req,r.reply.nextElementSibling.querySelector('img'));
      }else if(['review','error'].includes(st.phase)){
        await open();readyFields(kind,source);
        if(st.phase==='review')review(st);
        note(st.message,true);
      }
    }catch(e){
      if(current===r){r.reply.textContent=e.message;warning(e.message)}
    }finally{
      if(prepared&&r.signal.aborted)void api('status').then(progress).catch(fail);
      finish(r);
    }
  }
  window.StrataCreate={restoreImages,request,fromChat,playing:()=>playing,playbackCommand,stopPlayer:()=>{heldSong=null;playing?.pause()}};
  launch.onclick=open;$('studioFromPrefs').onclick=()=>open('image');$('musicFromPrefs').onclick=()=>open('song');
  dlg.addEventListener('close',()=>{
    ++epoch;abortPlayer();$('allowWorkLAN').checked=false;
    // Keep the speaker's tail out of the input, including manual preview stops.
    restoreTimer=setTimeout(()=>{
      if(allowResume&&allowResume===audio.input&&!dlg.open&&!$('network').open&&!current?.preview)audio.pauseInput(false);
      allowResume=null;
    },450);
  });
  player.addEventListener('play',()=>{if(audio.input)audio.pauseInput(true)});
  $('showImage').onclick=()=>choose('image');$('showSong').onclick=()=>choose('song');$('showWorks').onclick=()=>choose('works');
  for(const id of ['imageEnabled','songEnabled','artDevice','artHold','artKeepDays','songKeep','artAuto','imageIntent','songIntent','exportDir','songLength','songStyle','verifySong','pictureStyle','artFormat','loraOne','loraTwo','strengthOne','strengthTwo'])$(id).onchange=()=>locked(saveOptions);
  $('artFolder').oninput=()=>{clearReview();render()};
  $('artFolder').onchange=()=>{note('「準備を確認」で参照先を保存します。')};
  $('artFolder').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing)start('check')});
  for(const id of ['pictureText','songText','translateArt','composition','songLength','artFormat','artTags']){
    $(id).addEventListener('input',()=>{$('allowWorkLAN').checked=false;render()});
  }
  $('allowWorkLAN').onchange=render;$('reviewOK').onchange=render;
  $('termsView').ontoggle=async()=>{
    if(!$('termsView').open||$('studioNotices').hasChildNodes())return;
    try{for(const {title,text} of (await api('terms')).notices)$('studioNotices').append(el('h3',title),el('div',text))}
    catch(e){fail(e)}
  };
  $('makeWork').onclick=()=>{try{start('generate')}catch(e){fail(e)}};
  $('getComponents').onclick=()=>start('prepare');$('checkWork').onclick=()=>start('check');
  let comparing=false;
  $('compareLoras').onclick=async()=>{
    if(comparing||wait||isBusy()||view!=='image')return;
    comparing=true;$('compareLoras').disabled=true;
    try{
      await saveOptions();
      const params=payload();
      if(!params.loras.some(l=>l.lora))throw Error('比較するLoRAを選んでください。');
      params.seed??=crypto.getRandomValues(new Uint32Array(1))[0]>>>1;
      $('comparison').replaceChildren();$('allowWorkLAN').checked=false;
      for(const enabled of [false,true]){
        let st=await api('generate',{...params,loras:enabled?params.loras:[]});
        const job=st.job;
        while(st.phase==='working'){
          working(st);render();await new Promise(resolve=>setTimeout(resolve,300));
          st=await api('status');if(st.job!==job)throw Error('作成した結果を確認してください。')
        }
        working(st);render();
        if(st.phase!=='done')return;
        const data=await api('get',{id:st.result});
        if(!data.item.prompt)throw Error('比較用の描画条件を取得できませんでした。');
        params.exactPrompt=data.item.prompt;params.translate=false;params.seed=data.item.seed;
        if(!dlg.open)return;
        const box=el('figure',''),img=el('img','');
        img.src='data:'+data.mime+';base64,'+data.data;img.tabIndex=0;img.alt=enabled?'LoRAあり':'LoRAなし';
        box.append(img,el('figcaption',img.alt+' · '+params.seed));$('comparison').append(box)
      }
      refreshInfo(await api('info'));note('同じシードと指示文で比較しました。')
    }catch(e){fail(e)}finally{comparing=false;$('compareLoras').disabled=false}
  };
  dlg.addEventListener('close',()=>$('comparison').replaceChildren());
  $('reloadLoras').onclick=()=>locked(async()=>{await saveOptions();refreshInfo(await api('info'));note('LoRA一覧を更新しました。')});
  $('freeArt').onclick=()=>locked(async()=>{await saveOptions();refreshInfo(await api('release'));note('画像エンジンを解放しました。')});
  $('stopCreation').onclick=()=>locked(async()=>{await progress(await api('cancel',{job:state.job}))});
})();
