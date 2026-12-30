'use strict';
const artUI=(()=>{
 let enabled=false,target=null;
 const temporaryHints=new WeakSet();
 // Leave space for the actions beneath the picture when voice controls are expanded.
 new ResizeObserver(([entry])=>{
  const room=Math.max(144,Math.floor(entry.contentRect.height)-178);
  $('messages').style.setProperty('--art-space',room+'px');
 }).observe($('viewport'));
 const presets={
  off:'',standard:'masterpiece, best quality, score_7',
  extra:'masterpiece, best quality, amazing quality, score_7'
 };
 const styles={
  auto:'日本語の指示に合わせます。英語のプロンプトはそのまま使います。',
  anime:'anime coloring と cel shading を使い、色と影をくっきり描きます。',
  screen:'anime screenshot を使い、アニメのワンシーンに寄せます。',
  photo:'realistic を使い、写真らしい質感に寄せます。',
  sticker:'白い縁取りと白背景で、文字のない絵を作ります。「小さなハートを抱くラッコ」など、生成を指示したときだけ描きます。'
 };
 const sizes={square:['512x512','640x640','768x768','1024x1024'],
              landscape:['512x384','768x512','1024x576','1024x768']};
 sizes.portrait=sizes.landscape.map(v=>v.split('x').reverse().join('x'));
 function selectedSize(){
  return $('artShape').value==='custom'?`${+$('artWidth').value}x${+$('artHeight').value}`:$('artSize').value;
 }
 function sizeInfo(){
  const [w,h]=selectedSize().split('x').map(Number);
  if($('artShape').value==='custom'){
   $('artSizeInfo').textContent='幅と高さは16の倍数で入力してください。大きいほど描画時間と必要メモリが増えます。';
   return;
  }
  const ratio=w*h/512**2;
  $('artSizeInfo').textContent=ratio===1?'標準は512 × 512。速さを優先する場合におすすめです。':
   '標準の約'+Number(ratio.toFixed(2))+'倍の画素数。大きいほど描画時間と必要メモリが増えます。';
 }
 const shapeFor=size=>Object.keys(sizes).find(key=>sizes[key].includes(size))||
  (/^\d+x\d+$/.test(size)?'custom':'square');
 function setSize(value){
  const shape=$('artShape').value,list=sizes[shape],size=$('artSize');
  const custom=shape==='custom';
  $('artPresetSize').hidden=custom;
  $('artCustomW').hidden=$('artCustomH').hidden=!custom;
  $('artWidth').disabled=$('artHeight').disabled=!custom;
  if(custom){
   const [w,h]=value.split('x');
   $('artWidth').value=w;$('artHeight').value=h;
  }else{
   size.replaceChildren(...list.map(s=>new Option(s.replace('x',' × '),s)));
   size.value=list.includes(value)?value:list[0];
  }
  sizeInfo();
 }
 $('artShape').onchange=()=>{
  const old=$('artSize').value,rotated=old.split('x').reverse().join('x');
  setSize($('artShape').value==='custom'?(old||opts.artSize):rotated);
 };
 $('artSize').onchange=sizeInfo;
 function showStyle(){$('artStyleInfo').textContent=styles[$('artStyle').value]}
 $('artStyle').onchange=()=>{showStyle();showTags()};
 function placeholder(){
  if(target)return '変更したい部分だけ入力（例　ジャケットを赤にして）';
  return opts.artStyle==='sticker'?'スタンプの絵を入力（例　ハートを抱いたラッコ）':'描きたい絵を日本語または英語で入力…';
 }
 function tagMode(key,style){
  return key==='auto'?(style==='sticker'?'standard':'off'):key;
 }
 function showTags(){
  const key=tagMode($('artTagMode').value,$('artStyle').value),field=$('artTags');
  field.readOnly=key!=='custom';
  field.hidden=key==='off';
  field.value=presets[key]??field.dataset.custom;
 }
 $('artTags').oninput=()=>{$('artTags').dataset.custom=$('artTags').value};
 $('artTagMode').onchange=showTags;
 $('artExit').onclick=()=>{if(!job){mode(false);$('prompt').focus()}};
 async function modify(message,continuing=false){
  if(job||switching||changingServer||mediaBusy||!current)return;
  if(window.voiceTalk?.active?.()||draftImages().length)return notice('先に音声会話を終了し、添付を外してください。');
  const pic=message.images[0];
  target=message;
  if(!continuing)$('artKeepSize').checked=$('artKeepSeed').checked=$('artKeepTags').checked=true;
  $('artParent').textContent='シード '+message.art.seed+' ・ '+(message.art.width||512)+' × '+(message.art.height||512);
  $('artTarget').removeAttribute('src');
  mode(true);$('prompt').focus();
  try{
   const url=pic.url||(await api('image',{digest:pic.digest})).url;
   if(target===message)$('artTarget').src=url;
  }catch(e){if(target===message){mode(false);notice(e.message)}}
 }
 const formatName=()=>({webp:'WebP',jpg:'JPG',png:'PNG'})[opts.artFormat];
 let levels;
 function quality(){
  const png=$('artFormat').value==='png';
  $('artQualityTitle').textContent=png?'圧縮強度':'品質';
  levels[$('artFormat').value]=+$('artQuality').value;
  $('artValue').value=$('artQuality').value;
  $('artExplain').textContent=png?'PNGの画質は変わりません。値が高いほど圧縮に時間をかけます。':'高いほど高画質で、ファイルも大きくなります。目安は70〜80です。';
 }
 $('artQuality').oninput=quality;
 $('artFormat').onchange=()=>{
  $('artQuality').value=levels[$('artFormat').value];quality();
 };
 $('artBrowse').onclick=async()=>{
  const btn=$('artBrowse');btn.disabled=true;
  try{
   const {folder}=await api('art-folder',{folder:$('artFolder').value});
   if(folder&&$('settings').open)$('artFolder').value=folder;
  }catch(e){$('artFolderInfo').textContent=e.message}
  finally{btn.disabled=false}
 };
 const stock={hello:'こんにちは',thanks:'ありがとう',joy:'やったね',wow:'びっくり',rest:'おやすみ',cheer:'応援してるよ',warm:'おつかれさま',bye:'またね'};
 function showStamp(parent,key){
  if(!Object.hasOwn(stock,key))return;
  const img=node('img','chatStamp');img.alt=stock[key];img.title=stock[key];
  img.decoding='async';img.loading='lazy';img.src='/stamps/'+key+'.webp';parent.append(img);
 }
 function stampFor(reply,question=''){
  if(!reply||reply.length>160||question.length>240)return;
  const mood=acting.detect(reply,question,{autoEmotion:true});
  if(['care','technical','serious'].includes(mood)||/謝罪|すみません|ごめん|申し訳|失敗|困って|残念|不安|悩ん|助けて|怒って|やめて/.test(question+reply))return;
  if(/おやすみ|お休みなさい|いい夢|良い夢/.test(reply))return 'rest';
  if(/またね|さようなら|じゃあね|また明日|またお話し|また会お|バイバイ/.test(reply))return 'bye';
  if(/応援して|がんばって|頑張って|ファイト/.test(reply))return 'cheer';
  if(/ありがと|どういたしまして|こちらこそ|感謝して/.test(reply))return 'thanks';
  if(/こんにちは|こんばんは|おはよう|はじめまして|初めまして|やっほ/.test(reply))return 'hello';
  if(mood==='surprise')return 'wow';
  if(mood==='joy')return 'joy';
  if(mood==='warm'&&/おつかれ|お疲れ|ひと息|ゆっくり|ほっと/.test(reply))return 'warm';
 }
 function settings(field){
  if($('prefs').disabled)return notice('応答が終わると設定を開けます。');
  $('prefs').click();settingsPages.reveal($(field));$(field).focus();
 }
 for(const id of ['artSettings','talkArtSettings'])$(id).onclick=()=>settings('artShape');
 let loras=[],loraRequest=0,loraError='';
 function loraOptions(field,name){
  const quick=field.id==='quickLora';
  field.replaceChildren(new Option(quick?'選択…':'なし（オフ）',''));
  for(const file of loras)field.add(new Option(file.replace(/\.safetensors$/i,''),file));
  if(name&&!loras.includes(name))field.add(new Option('未確認 · '+name,name));
  if(quick)field.add(new Option('LoRAの追加・強さ…','settings'));
  field.value=name;
  field.title=name||'LoRAを選択';
  if(quick){
   const toggle=$('quickLoraToggle');
   toggle.setAttribute('aria-pressed',String(!!name));
   toggle.textContent=name?'LoRA オン':'LoRA オフ';
   toggle.title=name?name+' ・ 強度 '+opts.artLoraStrength+'（クリックでオフ）':'前回のLoRAをオンにする';
  }
 }
 function showLora(){
  const name=$('artLora').value;
  $('artLora').title=name||'LoRAを選択';
  $('artLoraLevel').hidden=!name;
  $('artLoraValue').value=Number($('artLoraStrength').value).toFixed(1);
  $('artLoraInfo').textContent=loraError||(name&&!loras.includes(name)?
   '選択したファイルが見つかりません。フォルダーに戻すか、選び直してください。':
   'Anima用の .safetensors をこのフォルダーに入れ、「一覧を更新」を押してください。');
 }
 async function refreshLoras(open=false){
  const request=++loraRequest;
  try{
   const data=await api('art-loras',{open});
   if(request!==loraRequest)return;
   loras=data.names;loraError='';
   loraOptions($('artLora'),$('artLora').value);
   loraOptions($('quickLora'),opts.artLora);
  }catch(e){
   if(request!==loraRequest)return;
   loraError=e.message;
  }
  showLora();
 }
 $('artLora').onchange=$('artLoraStrength').oninput=showLora;
 $('artLoraOpen').onclick=()=>refreshLoras(true);
 $('artLoraRefresh').onclick=()=>refreshLoras();
 function switchLora(name){
  opts.artLoraLast=name||opts.artLora||opts.artLoraLast;
  opts.artLora=name;
  loraOptions($('quickLora'),name);
  localStorage.setItem('prefs',JSON.stringify(opts));
 }
 $('quickLoraToggle').onclick=async()=>{
  if(opts.artLora)return switchLora('');
  await refreshLoras();
  if($('quickLoraToggle').disabled||opts.artLora)return;
  if(loraError)return notice(loraError);
  const name=loras.includes(opts.artLoraLast)?opts.artLoraLast:loras.length===1?loras[0]:'';
  if(name)switchLora(name);
  else settings('artLora');
 };
 $('quickLora').onchange=()=>{
  const field=$('quickLora');
  if(field.value==='settings'){field.value=opts.artLora;settings('artLora');return}
  switchLora(field.value);
 };
 for(const key of ['Shape','Style']){
  const field=$('quick'+key);
  field.replaceChildren(...Array.from($('art'+key).options,o=>new Option(o.text,o.value)));
 }
 function syncQuick(){
  const shape=shapeFor(opts.artSize),list=sizes[shape]||[opts.artSize],size=$('quickSize');
  $('quickShape').value=shape;
  if(shape==='custom'||size.dataset.shape!==shape){
   size.replaceChildren(...list.map(s=>new Option(s.replace('x',' × '),s)));
   size.dataset.shape=shape;
  }
  size.value=list.includes(opts.artSize)?opts.artSize:list[0];
  $('quickStyle').value=Object.hasOwn(styles,opts.artStyle)?opts.artStyle:'auto';
  const storage=opts.artKeepDays===0?'今回だけ':opts.artKeepDays>0?opts.artKeepDays+'日間保存':'期限なし';
  const hint='画像生成設定を開く　'+size.selectedOptions[0].text+'・'+$('quickStyle').selectedOptions[0].text+'・'+storage;
  $('artSettings').title=$('talkArtSettings').title=hint;
  const wasHidden=$('artQuick').hidden;
  $('artQuick').hidden=!(enabled&&!target||$('talkArt').getAttribute('aria-pressed')==='true');
  loraOptions($('quickLora'),opts.artLora);
  if(wasHidden&&!$('artQuick').hidden)refreshLoras();
  if(enabled)$('prompt').placeholder=placeholder();
 }
 function quickChange(){
  const shape=$('quickShape').value,old=$('quickSize').value;
  if(shape==='custom'&&shapeFor(old)!=='custom'){
   syncQuick();settings('artShape');$('artShape').value='custom';setSize(old);$('artWidth').focus();return;
  }
  const next=shape===shapeFor(old)?old:old.split('x').reverse().join('x');
  opts.artSize=shape==='custom'||sizes[shape].includes(next)?next:sizes[shape][0];
  opts.artStyle=$('quickStyle').value;
  localStorage.setItem('prefs',JSON.stringify(opts));
  syncQuick();
 }
 for(const key of ['Shape','Size','Style'])$('quick'+key).onchange=quickChange;
 syncQuick();
 function showStock(){
  const stockBox=$('stampStock');
  stockBox.hidden=!$('stampEnabled').checked;
  if(!stockBox.hidden&&!stockBox.childElementCount)for(const key of Object.keys(stock))showStamp(stockBox,key);
 }
 $('stampEnabled').onchange=showStock;
 $('talkStampSettings').onclick=()=>settings('stampEnabled');
 function retention(){
  const temporary=$('artKeepDays').value==='0';
  $('artKeepInfo').textContent=temporary?'再読み込みで画像は消えます。文章は履歴に残ります。画像を残すには「お気に入り」か「保存」を押してください。':
   $('artKeepDays').value==='-1'?'これから作る画像を期限なしで履歴に残します。':
   '期限が来ると履歴の画像と自動保存したファイルを削除します。お気に入りと手動保存したファイルは残ります。すでに生成した画像の期限は変わりません。';
  $('artAutoInfo').hidden=!temporary;
  $('artAuto').disabled=temporary;
  if(temporary)$('artAuto').checked=false;
 }
 $('artKeepDays').onchange=retention;
 function fill(o){
  $('artHold').checked=o.artHold!==false;
  $('stampEnabled').checked=!!o.stampEnabled;
  showStock();
  $('artKeepDays').value=String(o.artKeepDays??defaults.artKeepDays);
  $('artShape').value=shapeFor(o.artSize);
  setSize(o.artSize);$('artSteps').value=o.artSteps??8;$('artCfg').value=o.artCfg??1;
  $('artStyle').value=Object.hasOwn(styles,o.artStyle)?o.artStyle:'auto';showStyle();
  loraOptions($('artLora'),o.artLora||'');
  $('artLoraStrength').value=o.artLoraStrength??defaults.artLoraStrength;
  showLora();refreshLoras();
  $('artSeed').value=o.artSeed??'';
  $('artTagMode').value=o.artTagMode??defaults.artTagMode;
  $('artTags').dataset.custom=o.artTags??defaults.artTags;
  showTags();
  for(const k of ['artDevice','artFormat','artQuality','artFolder'])$(k).value=o[k]??defaults[k];
  levels={webp:80,jpg:80,png:80,...o.artLevels};
  $('artAuto').checked=!!o.artAuto;retention();quality();
 }
 function commit(){
  opts.artHold=$('artHold').checked;
  if(!opts.artHold||$('artDevice').value==='cpu'||$('artLora').value!==opts.artLora)api('art-release').catch(()=>{});
  opts.stampEnabled=$('stampEnabled').checked;
  opts.artKeepDays=Number($('artKeepDays').value);
  opts.artSize=selectedSize();opts.artSteps=+$('artSteps').value;opts.artCfg=+$('artCfg').value;
  opts.artStyle=$('artStyle').value;
  opts.artLoraLast=$('artLora').value||opts.artLora||opts.artLoraLast;
  opts.artLora=$('artLora').value;
  opts.artLoraStrength=Number($('artLoraStrength').value);
  opts.artSeed=$('artSeed').value;
  opts.artTagMode=$('artTagMode').value;
  opts.artTags=$('artTags').dataset.custom;
  opts.artLevels={...levels};opts.artDevice=$('artDevice').value;opts.artFormat=$('artFormat').value;
  opts.artQuality=+$('artQuality').value;opts.artAuto=$('artAuto').checked;
  opts.artFolder=$('artFolder').value.trim();
 }
 const createTitle=$('artToggle').title;
 function mode(on){
  enabled=on;
  if(!on){target=null;$('artTarget').removeAttribute('src')}
  $('artEdit').hidden=!target;
  syncQuick();
  const toggle=$('artToggle');
  toggle.setAttribute('aria-pressed',String(on));
  toggle.querySelector('span').textContent=on?'通常に戻る':'画像作成';
  toggle.title=on?'通常のチャットに戻ります':createTitle;
  toggle.setAttribute('aria-label',toggle.title);
  $('compose').classList.toggle('artMode',on);
  $('prompt').placeholder=on?placeholder():pendingTopic(current)?'新しい話題を入力…（以前の会話は送りません）':'質問やURLを入力…';
  if(!job){
   const send=$('send');send.title=target?'画像を変更':on?'画像を生成':'送信';send.setAttribute('aria-label',send.title);
   send.replaceChildren(target?'変更':on?'生成':icon('up'));
   $('attach').disabled=on||mediaBusy;
  }
 }
 function attachmentMode(attached){
  if(enabled)return;
  const toggle=$('artToggle');
  toggle.querySelector('span').textContent=attached?'画像を解析':'画像作成';
  toggle.title=attached?'画像を解析します。質問が空欄なら画像の内容を説明します':createTitle;
  toggle.setAttribute('aria-label',toggle.title);
  $('artSettings').hidden=attached;
 }
 $('artToggle').onclick=()=>{
  if(job||switching||changingServer||mediaBusy)return;
  if(!enabled&&draftImages().length)return send();
  mode(!enabled);notice();$('prompt').focus();
  if(enabled&&$('prompt').value.trim())return create();
 };
 async function write(m,auto=false){
  const result=await api('art-export',{auto,id:m.images[0].id,digest:m.images[0].digest,url:m.images[0].url,format:opts.artFormat,quality:opts.artQuality,folder:opts.artFolder});
  notice('保存しました　'+result.path,true);
  return result;
 }
 function card(el,m){
  const a=m.art;
  el.classList.add('artResult');
  const actions=node('div','artActions');
  const saveButton=button(formatName()+'を保存','download',async()=>{
   saveButton.disabled=true;
   try{await write(m)}catch(e){notice(e.message)}finally{saveButton.disabled=false}
  });
  const change=button('この絵を変更','pencil',()=>modify(m));
  change.className='artModify';
  const star=button('',null,async()=>{
   if(job||star.disabled)return;
   if(a.favorite&&a.expiresAt<=Date.now()&&!confirm('保存期間が終了しています。お気に入りを解除すると、履歴の画像と変更のない自動保存ファイルが削除されます。解除しますか？'))return;
   const old={...a,favorite:!!a.favorite};
   star.disabled=true;
   a.favorite=!a.favorite;
   if(a.keepDays===0)a.keepDays=-1;
   try{
    await save(current);
    if(a.favorite)notice('履歴を「★」で検索すると、お気に入りの画像がある会話を表示します。',true);
    if(a.favorite&&old.keepDays===0){temporaryHints.delete(m);el.querySelector('#artTempTip')?.remove()}
    if(a.favorite&&old.keepDays===0)notice('お気に入りを履歴に保存しました。解除後も期限なしで残ります。',true);
    if(!a.favorite&&a.expiresAt<=Date.now())await sweep().catch(e=>notice(message(e)));
   }catch(error){Object.assign(a,old);notice(message(error))}
   finally{star.disabled=false;refreshStar()}
  });
  star.className='favorite';
  function refreshStar(){
   star.setAttribute('aria-pressed',String(!!a.favorite));
   star.textContent=a.favorite?'★ お気に入り':'☆ お気に入り';
   star.title=a.favorite?'お気に入りを解除（元の保存期間に戻ります）':'お気に入りに追加して、期限を過ぎても残す';
   expiry.textContent=a.favorite?'期限の対象外':a.keepDays===0?'今回だけ表示':a.expiresAt?'保存期限 '+new Date(a.expiresAt).toLocaleString('ja-JP'):'期限なし';
   if(a.fromPicture)expiry.prepend('画像の特徴をもとに作成 ・ ');
   else if(a.fromConversation)expiry.prepend(a.fromSearch?'検索回答をもとにしたイメージ ・ ':'会話をもとにしたイメージ ・ ');
  }
  const expiry=node('small','artExpiry');refreshStar();
  const promptPanel=node('div','artPrompt');
  promptPanel.hidden=true;
  if(typeof a.prompt==='string'&&a.prompt.trim()){
   const toggle=button('プロンプトを表示',null,()=>{
    promptPanel.hidden=!promptPanel.hidden;
    toggle.textContent=promptPanel.hidden?'プロンプトを表示':'プロンプトを閉じる';
    toggle.setAttribute('aria-expanded',String(!promptPanel.hidden));
    if(!promptPanel.hidden)promptPanel.scrollIntoView({block:'nearest'});
   });
   toggle.className='artPromptToggle';
   toggle.setAttribute('aria-expanded','false');
   const promptText=node('div','artPromptText',a.prompt);
   promptText.lang='en';
   promptPanel.append(promptText,copy(a.prompt,'プロンプトをコピー'));
   actions.append(toggle);
  }
  actions.append(change,star,saveButton,button('同じ条件で再生成','retry',()=>run(a,a.seed)),button('シードを変える',null,()=>run(a,null)));
  const info=node('details','artDetails'),details=[
   a.endpoint?endpointLabels[a.endpoint]+' ・ '+a.model+' （'+(a.actual||a.instance)+'）':'英文を直接使用',
   a.device.toUpperCase()+' ・ '+(a.width||512)+' × '+(a.height||512)+' ・ シード '+a.seed,
   ...(a.lora?['LoRA　'+a.lora+' ・ 強さ '+a.loraStrength+' ・ '+a.loraApplied+'/'+a.loraTotal+' 項目を適用']:[]),
   a.method+' ・ '+a.framing+(a.dictionary===false?'（辞書なし）':''),
   ...(a.hybrid?['WD INT8＋画像モデル ・ タグ解析 '+a.tagSeconds+' 秒']:[]),
   ...(a.steps?['ステップ '+a.steps+' ・ CFG '+a.cfg]:[]),
   ...(a.execution?['Anima ・ '+a.execution]:[]),
   ...(a.parentDigest?['変更元のシード '+a.parentSeed]:[]),
   '変換 '+a.conversion+' 秒 ・ 描画 '+a.drawing+' 秒'
  ];
  info.append(node('summary','','詳細'),node('div','',details.join('\n')));
  if(a.change)el.append(node('div','artChange',a.change));
  info.append(button('画像の設定を開く',null,()=>settings('artKeepDays')));
  el.append(actions,promptPanel,expiry,info);
  if(a.keepDays===0&&temporaryHints.has(m)){
   const tip=node('div','','再読み込みで画像は消えます。残すには「お気に入り」か「保存」を押してください。');
   tip.id='artTempTip';
   tip.append(button('保存設定',null,()=>settings('artKeepDays')),button('閉じる',null,()=>{temporaryHints.delete(m);tip.remove()}));
   el.append(tip);
  }
 }
 function create(){
  if(target&&!focus.negative($('prompt').value))return run();
  const input=$('prompt').value.trim();
  if(!input)return notice('描きたい絵を入力してください。');
  const plan=request(input,pendingTopic(current)?[]:topic.section(current?.messages||[]),true);
  window.memoryUI?.apply(plan,topic.section(current?.messages||[]));
  if(!plan?.source)return notice(plan?.reply||askSubject);
  return run(null,null,{...plan,input});
 }
 const askSubject='描きたい内容を入力してから「画像作成」を押してください。';
 const refer=/^(?:それ|これ|その|この|さっきの|先ほどの|前の|同じ|例の|その例|そのまま|その内容|そのイメージ|その案|例)(?:を|で)?$/u;
 const sceneRef=/^(?:(?:今|さっき|先ほど|直前|前|こちら)の|その|この|今話した|今の会話の|今調べた|調べた|先ほど調べた)(?:場面|様子|情景|風景|話|話題|会話|説明|回答|内容|物語|シーン|検索結果|調査結果|結果|イメージ|景色|光景|場所|街並み|例|案|絵|画像|イラスト)?$|^(?:それ|これ|検索結果|調査結果)$/u;
 function excerpt(text,max){
  return (text||'').slice(0,max*2).replace(/<think>[\s\S]*?(?:<\/think>|$)|\x60\x60\x60[\s\S]*?(?:\x60\x60\x60|$)/gi,' ')
   .replace(/https?:\/\/[^\s)）]+|\[\d+(?:[,、\s]+\d+)*\]|[*#\x60]/gu,' ').replace(/\s+/gu,' ').trim().slice(0,max);
 }
 function fromConversation(rows,q){
  const last=rows.at(-1),prev=rows.at(-2);
  const ask={dialogue:'ask',reply:'描きたい場面をもう少し教えてください。'};
  if(last?.role!=='assistant'||prev?.role!=='user'||last.art||last.artDialogue||prev.artRequest||last.error||last.cancelled)return ask;
  const answer=excerpt(last.content,750);
  if(!answer||/^(?:こんにちは|おはよう|ありがとう|はい|どういたしまして|こんばんは)[。、！!]*$/u.test(answer))return ask;
  const web=!!last.web?.sources?.length;
  if(/検索結果|調査結果|調べた/u.test(q)&&!web)return ask;
  const question=excerpt(prev.content,180);
  return {source:[question,answer].filter(Boolean).join('\n'),scene:{question,answer,web,request:q.slice(0,200)}};
 }
 const drawOnly=/^(?:(?:見えません|表示されません|出てきません)ね?[、,。\s]+)?(?:画像|絵|イラスト)(?:を|の)?(?:(?:作成|生成|描画)(?:開始|して|をお願い(?:します)?)?|作って|描いて)(?:ください|下さい|ほしい)?[ねよ]?$/u;
 // A spoken request can put the action first. Require an image cue on either
 // side so a generic request such as "作成してほしいんですが、見積書" stays in chat.
 function leadingScene(q){
  const prefix=q.match(/^(画像|絵|イラスト)?(?:を|の)?(?:(?:生成|作成|描画)(?:して|を?お願い(?:します|したい)?)|作って|描いて)(?:ほしい|欲しい|いただきたい|もらいたい|ください|下さい)?(?:のですが|んですが|[んの]ですけ(?:れど|ど)も?|んだけど|ですけども?|ですが|です)?/u);
  if(!prefix)return;
  const rest=q.slice(prefix[0].length);
  if(rest&&!/^[、,。:：\s]/u.test(rest)&&!/(?:ですが|け(?:れど|ど)も?)$/u.test(prefix[0]))return;
  const scene=rest.replace(/^[、,。:：\s]+/u,'').trim();
  if(!scene)return prefix[1]?'':undefined;
  if(!prefix[1]&&!/(?:画像|絵|イラスト)$/u.test(scene))return;
  if(/^(?:どう|なぜ|どこで|やっぱり|やめて|キャンセル|取り消|今はいい|不要|しない|できますか)|(?:ですか|ますか|でしょうか|ませんか|なのか|教えて|教えてください|できない|できません|出てこない|表示されない|やめてください|したくない|可能)[ねよ]?$/u.test(scene))return;
  return scene.replace(/(?:の(?:画像|絵|イラスト)|画像|イラスト)$/u,'').replace(/[。]\s*(?=情景$|場面$|様子$|ところ$)/u,'').trim();
 }
 function subject(q){
  const spoken=leadingScene(q);
  if(spoken!==undefined)return spoken;
  const direct=q.match(/^(.+?)(?:を|の)?(?:画像|イラスト|絵)(?:に|を|の)?(?:して|(?:生成|作成|描画)(?:して|をお願い(?:します)?)?|作って|描いて)(?:みて)?(?:ください|下さい|ほしい|ほしいです|くれる|もらえますか)?[ねよ]?$/u)
    ||q.match(/^(?:画像(?:を)?(?:生成|作成))[：:、,。\s]+(.+)$/u)
    ||q.match(/^(.+?)(?:を|の絵を)(?:描いて|描いてみて)(?:ください|ほしい|くれる|ね)?$/u);
  return direct?.[1]?.trim().replace(/[、,。\s]+$/u,'');
 }
 function clean(text){
  return text.trim().replace(/^(?:(?:えっと|あの|じゃあ|それでは|そしたらね?|では|はい)[、,。\s]*)+/u,'').replace(/[。！!？?、,\s]+$/u,'');
 }
 // Only the user's request starts a drawing. A model's free-form reply is never a command.
 // A pause in a spoken request often becomes a full stop before the particle.
 function similarPicture(text,rows,uploads=[],force=false){
  const request=clean(text).replace(/(画像|写真|絵|イラスト|ポスター|それ|これ)[。、，,.．\s]+(?=[をとのにみ])/gu,'$1');
  const q=request.replace(/[。、，,．.\s]+/gu,'');
  const ref=/^(?:(?:この|その|今の|前の|さっきの|先ほどの|直前の|元の|添付した|アップロードした|生成した|作った|描いた)?(?:画像|写真|イラスト|絵|ポスター)|これ|それ)(?:(?:に|と)(?:よく)?(?:似た|似ている|似せて|そっくりな|同じ(?:ような|感じ|構図|雰囲気|画風))|のような|みたいな|を(?:参考に|もとに|元に|ベースに))|^(?:似たような|似た感じの|似た)(?:画像|写真|イラスト|絵)/u;
  if(!ref.test(q)||/やめ|しない|しなくて|作らない|描かない|不要|方法|手順|教えて|プロンプト|翻訳|と言って|と伝えて|[「」]|https?:/u.test(q))return;
  if(!/(?:生成|作成|描画)(?:して|をお願い)?(?:みて)?(?:ください|下さい|ほしい|欲しい|お願いします|もらえますか|くれる)?[ねよ]?$|(?:描いて|作って)(?:みて)?(?:ください|下さい|ほしい|欲しい|もらえますか|くれる)?[ねよ]?$/u.test(q)&&!(force&&/(?:画像|絵|イラスト|写真)$/u.test(q)))return;
  const recent=uploads.length||rows.at(-2)?.images?.length||rows.at(-1)?.art;
  if(!/(?:画像|写真|絵|イラスト|ポスター|描いて)/u.test(q)&&!(recent&&/^(?:これ|それ)に似せて作って(?:ください)?$/u.test(q)))return;
  let pics=uploads,description='';
  const uploadOnly=/^(?:元の|添付した|アップロードした)/u.test(q);
  const generatedOnly=/^(?:生成した|作った|描いた)/u.test(q);
  if(!pics.length&&opts.turns!==0){
   let n=0;
   for(let i=rows.length-1;i>=0;i--){
    const m=rows[i];
    if(m.role==='user'&&opts.turns>0&&++n>opts.turns)break;
    if(m.art&&!uploadOnly){
     pics=m.images||[];description=m.art.basePrompt||m.art.prompt||'';break;
    }
    if(m.role==='user'&&m.images?.length&&!generatedOnly){
     pics=m.images;
     const reply=rows[i+1];
     if(reply?.role==='assistant'&&!reply.error&&!reply.art)description=excerpt(reply.content,700);
     break;
    }
   }
  }
  if(!pics.length)return {reply:'参考にする画像が見つかりません。元の画像を添付して、もう一度お願いします。'};
  if(pics.length>1)return {reply:'参考にする画像を1枚に絞って添付してください。'};
  return {source:request,scene:{request,answer:description,web:false},picture:pics[0],uploads};
 }
 function request(text,rows,force=false){
  if(opts.turns===0)rows=[];
  rows=focus.available(rows);
  const direct=focus.resolve(text,opts.instant===false?[]:rows,force);
  if(direct)return direct.pass?undefined:direct;
  const plan=similarPicture(text,rows,[],force)||interpret(text,rows);
  if(force&&!plan){
   const q=clean(text);
   if(/^(?:キャンセル|やめて|やめる|中止|取り消し|描かないで|生成しないで|画像を生成しないで)$/u.test(q))return {reply:'画像は作成しません。'};
   if(sceneRef.test(q)){
    const last=rows.at(-1);
    if(last?.art?.prompt&&last.images?.length)return {source:last.art.source,repeat:last.art};
    return fromConversation(rows,q);
   }
   return {source:text.trim()};
  }
  return plan;
 }
 function interpret(text,rows){
  const q=clean(text).replace(/(画像|イラスト|絵)([をにの]?)[、,。\s]+(?=(?:作成|生成|描いて|作って))/gu,'$1$2')
   .replace(/(画像生成|画像作成)[、,。\s]+(?=して(?:ください)?$)/u,'$1');
  if(!q||/^(?:画像(?:生成|作成)|絵を描いて)[：:、,。\s]+(?:って|とは|の意味|どう|なぜ|やめ|しない|できる|できます|方法|手順|教えて|お願い|してください)/u.test(q)||/https?:\/\/|[^\n]*\x60|翻訳して|と(?:言って|書いて)|(?:方法|手順|意味|やり方|プロンプト|コード|仕組み|使い方|テスト|設定)(?:を|は|が|に)|(?:生成|作成|描画)しない|描かない|作らない/u.test(q))return;
  if(/^(?:ここで|あなたは|このアプリで)?(?:画像|絵|イラスト)(?:の|を)?(?:生成|作成)(?:は|が|って)?(?:できますか|できるの|できる|可能ですか|できるんですか)$/u.test(q))
   return {dialogue:'suggest'};
  const last=rows.at(-1),previous=rows.at(-2);
  const status=/^(?:(?:さっき|先ほど|前|生成した)の?)?(?:画像(?:生成|先生)?|イラスト|絵)(?:の生成)?(?:は|が|を|って)?(?:どうな(?:った|りました)(?:の|か)?|できた(?:の)?|できましたか|表示して(?:ください)?|見せて(?:ください)?|出て(?:こない|ない)|表示され(?:ない|てない|ていない))$/u.test(q);
  if(status){
   if(job?.art)return {pending:true};
   const art=rows.findLast(m=>m.role==='assistant'&&m.art);
   if(art?.images?.length)return {reply:'直近の画像を表示します。',show:art};
   return {reply:art?'直近の画像は保存されていません。':'この会話にはまだ生成した画像がありません。描きたい内容を伝えてください。'};
  }
  const bare=drawOnly.test(q);
  const instruction=q.replace(/(描いて|して)(?:ほしい|欲しい)(?:んだけど|んですが|ですけど|のですが)(?:も)?$/u,'$1');
  const source=bare?'':subject(instruction)
   ??instruction.match(/^(.+?を?(?:アニメ風|水彩画風|写真風|写実的|漫画風)(?:に|で))描いて(?:みて)?(?:ください|ね)?$/u)?.[1]
   ??instruction.match(/^(.+?)(?:を)?(?:イラスト化|画像化)(?:して|してみて)(?:ください|ね)?$/u)?.[1];
  if(!bare&&source==='')return {dialogue:'ask'};
  const afterImage=last?.role==='assistant'&&last.art?.prompt&&last.images?.length;
  if(afterImage&&!/[?？]/u.test(text)&&/^(?:(?:その|この|今の|さっきの)(?:絵|画像|イラスト)(?:を|の)|それを)?(?:(?:背景|空|色|服|時間帯|季節|髪|髪色|表情|明るさ|天気|構図)(?:だけ)?(?:を|は).{1,36}に(?:して|変えて|変更して)|(?:夜|昼|朝|夕方|夕焼け|夜景|雪|雨|晴れ|春|夏|秋|冬)にして|(?:もう少し|もっと|少し)(?:明るく|暗く|近く|大きく|小さく)して|(?:背景に|手前に|奥に|右に|左に|もう少し|もっと).{1,32}を(?:追加して|足して|増やして|減らして))(?:[、,。].{1,48}(?:して|増やして|減らして|加えて))?(?:ください|ね)?$/u.test(q))
   return {source:q,edit:last};
  // Resolve demonstratives only after an explicit request to draw.
  const ref=source?.replace(/^(?:ちょっと|一度|もう一度)[、,\s]*/u,'').replace(/(?:をもとに|を元に|から|を|で)?(?:[、,\s]*(?:アニメ風|水彩画風|写真風|写実的|漫画風)(?:に|で))?$/u,'');
  if(ref&&sceneRef.test(ref)){
   if(afterImage)return {source:last.art.source,repeat:last.art};
   const suggestion=last?.artDialogue==='suggest'||/(?:画像|絵|イラスト)/u.test(previous?.content||'');
   if(!suggestion||!refer.test(source))return fromConversation(rows,q);
  }
  if(source&&!refer.test(source)){
   if(/(?:という|っていう|といった)$/.test(source)||/^(?:画像|絵|イラスト)$/.test(source))return;
   return {source};
  }
  const follow=/^(?:それ|これ|その例|そのイメージ|その内容|その案|さっきの|先ほどの)(?:を|で)?(?:お願い(?:します)?|作って|作成して|生成して|描いて)(?:みて)?(?:ください|ほしい|ね|よ)?$/u.test(q);
  const prior=previous?.role==='user'&&last?.role==='assistant'&&!last.web?.sources?.length;
  const afterArt=prior&&last.art?.source&&last.images?.length;
  const shortStyle=/^(?:アニメ|漫画|マンガ|写真|水彩(?:画)?|油絵|実写|リアル|イラスト)(?:風|調|っぽい)(?:の)?[一-龯ァ-ヶーa-zA-Z0-9]{1,32}$/u;
  if(!bare&&!follow&&!source){
   if((afterArt||last?.artDialogue)&&shortStyle.test(q)&&!/[?？]/u.test(text))return {source:q};
   if(prior&&last.artDialogue==='ask'&&!/[?？]|(?:やめ|キャンセル|中止|いらない|不要|なし|いいです|ありがとう|こんにちは|どうして|教えて|できますか|ですか|について|話を変え|ところで|天気|調べて|検索して|描かなくて|作らなくて|いったん|一旦|大丈夫です)/u.test(text))return {source:q};
   return;
  }
  if(afterArt)return last.art.fromConversation||last.art.change?{source:last.art.source,repeat:last.art}:{source:last.art.source};
  // Recover the last explicit user instruction in chats saved before this fix.
  if(prior){
   let before=clean(previous.content);
   // Skip consecutive unanswered commands, never an intervening change of subject.
   for(let i=rows.length-4;bare&&drawOnly.test(before)&&i>=0;i-=2){
    const turn=rows[i],reply=rows[i+1];
    if(turn.role!=='user'||reply?.role!=='assistant'||reply.web?.sources?.length)break;
    if(reply.art?.source&&reply.images?.length)return {source:reply.art.source};
    before=clean(turn.content);
   }
   const missed=subject(before);
   if(missed&&!drawOnly.test(before)&&!refer.test(missed)&&!/^(?:画像|絵|イラスト)$/.test(missed)&&!/https?:|[\x60「」]|翻訳|しない|描かない|作らない/u.test(before))return {source:missed};
   if(shortStyle.test(before))return {source:before};
   if(last.artDialogue==='suggest'||/画像|イラスト|絵/u.test(before)){
    const ideas=[...last.content.matchAll(/[「『]([^」』\n]{2,240})[」』]/gu)]
     .map(m=>m[1].trim()).filter(t=>!/(?:作って|生成して|作成して|描いて|画像生成|画像作成|https?:|命令|指示|そしたら)/u.test(t));
    if(ideas.length===1)return {source:ideas[0]};
   }
  }
  if(source&&ref&&sceneRef.test(ref))return fromConversation(rows,q);
  if(bare||source||(prior&&/画像|イラスト|絵を|描いて/u.test(previous.content)))return {dialogue:'ask'};
 }
 function choose(warning,signal){
  const d=$('artRetry');$('artWarning').textContent=warning;
  return new Promise(resolve=>{
   const cancel=()=>d.close('');
   signal.addEventListener('abort',cancel,{once:true});
   d.returnValue='';d.onclose=()=>{signal.removeEventListener('abort',cancel);resolve(d.returnValue)};
   $('artCancel').onclick=()=>d.close('');
   $('artCPU').onclick=()=>d.close('cpu');
   $('artAgain').onclick=()=>d.close('gpu');
   d.showModal();
  });
 }
 async function run(previous=null,seed=null,plan=null){
  const owner=plan?.voiceTurn?.owner;
  const receipt=content=>({artNotice:true,content});
  if(job||mediaBusy||switching||changingServer)return;
  if(!owner&&window.voiceTalk?.active?.())return notice('音声会話中は上の入力欄の「画像作成」を使ってください。');
  const source=plan?.source||previous?.source||$('prompt').value.trim();
  if(!source)return notice('描きたい絵を入力してください。');
  if(!owner&&!previous&&!plan?.uploads?.length&&draftImages().length)return notice('添付を外して、もう一度生成してください。');
  const parent=plan?.edit||(previous||plan?null:target);
  if(parent&&!current?.messages.includes(parent)){mode(false);return notice('元の画像を選び直してください。')}
  const translate=!!parent||!previous&&!plan?.repeat&&(!!plan?.scene||/[^\x00-\x7f]/.test(source));
  const settingsTags=presets[tagMode(opts.artTagMode,opts.artStyle)]??opts.artTags;
  const keepStyle=parent&&(plan?.edit||$('artKeepTags').checked);
  const tags=previous?previous.tags||'':keepStyle?parent.art.tags||'':settingsTags;
  if(parent)seed=(plan?.edit||$('artKeepSeed').checked)?parent.art.seed:null;
  else if(plan?.fresh)seed=null;
  else if(!previous&&opts.artSeed!==''&&opts.artSeed!=null)seed=Number(opts.artSeed);
  if(translate&&!config.saved)return network();
  const model=$('model').value,endpoint=config.endpoint,before=current;
  if(translate&&(!model||$('model').disabled))return notice('接続先と会話モデルを選んでください。');
  const id=crypto.randomUUID(),controller=new AbortController(),signal=controller.signal;
  job={id,controller,art:true,voiceOwner:owner};busy(true);endSpeech();
  let endLoading,guide,endArtGuide;
  function progress(label,detail='少々お待ちください。'){
   if(signal.aborted)return;
   endLoading?.();
   endLoading=chatLoading(label,detail);
   if(owner)window.voiceTalk.progress(label);
  }
  let completed=null,readyImage;
  const args={job:id,model,endpoint,host:config.host,port:config.port,source,seed,tags,device:previous?.device||opts.artDevice,exact:previous?.prompt,exactBase:previous?.basePrompt};
  args.artHold=opts.artHold!==false;
  args.imageDetail=opts.imageDetail;
  args.voiceTurn=!!owner;
  if(plan?.scene)args.scene=plan.scene;
  if(!window.memoryUI?.takeOnce()&&!parent&&!previous&&!plan?.repeat&&!plan?.picture)args.recall=window.memoryUI?.spec(source,'art',plan?.voiceTurn);
  if(plan?.picture){
   const p=plan.picture;
   args.referenceImage=p.digest?{digest:p.digest}:{temporary:p.url};
  }
  if(plan?.repeat){
   args.exact=plan.repeat.prompt;args.exactBase=plan.repeat.basePrompt;args.tags=plan.repeat.tags||'';
  }
  const fixed=previous||plan?.repeat||(parent&&(plan?.edit||$('artKeepSize').checked)?parent.art:null);
  const [width,height]=fixed?[fixed.width||512,fixed.height||512]:(opts.artSize||'512x512').split('x').map(Number);
  const styleSource=previous||plan?.repeat||(keepStyle?parent.art:null);
  args.steps=styleSource?(styleSource.steps??8):(opts.artSteps??8);
  args.cfg=styleSource?(styleSource.cfg??1):(opts.artCfg??1);
  const lora=styleSource?styleSource.lora:opts.artLora;
  if(lora)Object.assign(args,{lora,loraStrength:styleSource?styleSource.loraStrength:opts.artLoraStrength});
  Object.assign(args,{width,height,style:styleSource?styleSource.style||'auto':opts.artStyle||'auto'});
  if(parent)Object.assign(args,{base:parent.art.basePrompt||parent.art.prompt,parentDigest:parent.images[0].digest||'',parentSeed:parent.art.seed});
  for(const key of ['artKeepSeed','artKeepTags','artKeepSize','artExit'])$(key).disabled=true;
  try{
   notice();
   progress('画像を準備中','これから描きます。少々お待ちください。');
   if(owner&&!owner.muted&&config.tts){
    const o=plan.voiceTurn.voiceSettings;
    guide=readAnswer({currentTarget:document.createElement('button')},-2,'はい、これから描きますね。少々お待ちください。',{...o,guide:true},owner);
    // Keep GPU synthesis and the image model from competing for VRAM.
    if(!o.ttsEngine.startsWith('cpu_'))await guide;
    signal.throwIfAborted();
   }
   if(translate&&usingLM()){
    const inventory=await api('verify',{endpoint,model});
    signal.throwIfAborted();
    if(!inventory.models.includes(model))throw Error('選択中の会話モデルが見つかりません。');
    setModels({...inventory,model});
   }
   if(translate&&usingLM()&&!lmLive.has(model)){
    progress('モデルを読み込み中',modelName(model));
    await modelAction('prepare',model,{loadNow:true,options:storedLoad(model)||{}});
    signal.throwIfAborted();
    const data=await api('verify',{endpoint,model});
    if(data.model!==model||!data.live.includes(model))throw Error('読み込み状態を確認できません。');
    setModels(data);$('model').disabled=true;
   }
   let result,conversion;
   do{
    signal.throwIfAborted();
    result=null;
    await stream(await post('art',args,signal),e=>{
     if(e.stage)progress(e.stage,/画像を生成中/.test(e.stage)?'画像モデルを準備して描きます。少々お待ちください。':'少々お待ちください。');
     if(!guide&&/画像を生成中/.test(e.stage))endArtGuide??=meguruGuide.progress('art',id,owner,signal);
     if(e.done)result=e;
    });
    signal.throwIfAborted();
    if(!result)throw Error('画像の生成結果が届きませんでした。');
    if(!result.warning)break;
    conversion??=result.art;
    endLoading?.();
    if(owner)window.voiceTalk.progress('実行方法を選択してください');
    const device=await choose(result.warning,signal);
    if(!device){notice('画像生成を中止しました。');return receipt('画像の生成を中止しました。')}
    Object.assign(args,{device,seed:result.art.seed,exact:result.art.prompt});
   }while(true);
   signal.throwIfAborted();
   if(!result.art||!result.url?.startsWith('data:image/webp;base64,'))throw Error('画像データが届きませんでした。');
   const preview=new Image();preview.src=result.url;
   try{await preview.decode()}catch{throw Error('画像データを読み込めませんでした。')}
   signal.throwIfAborted();
   if(current!==before||config.endpoint!==endpoint||model!==$('model').value)throw Error('チャットまたはモデルが変わりました。再度生成してください。');
   if(conversion)result.art={...result.art,...conversion,device:result.art.device,drawing:result.art.drawing};
   const a=result.art,c=before||{id:crypto.randomUUID(),memoryPrivate:memoryUI.privateNow(),folder:$('folderFilter').value.startsWith('f')?$('folderFilter').value.slice(1):'',title:source.slice(0,38),messages:[]};
   const pic={id:crypto.randomUUID(),name:'Anima-'+a.seed+'.webp',url:result.url};
   if(plan?.picture||parent?.art.fromPicture||previous?.fromPicture||plan?.repeat?.fromPicture)a.fromPicture=true;
   if(plan?.scene||parent?.art.fromConversation||previous?.fromConversation||plan?.repeat?.fromConversation){
    a.fromConversation=true;
    a.fromSearch=!!(plan?.scene?.web||parent?.art.fromSearch||previous?.fromSearch||plan?.repeat?.fromSearch);
   }
   a.createdAt=Date.now();a.keepDays=opts.artKeepDays;
   if(a.keepDays>0)a.expiresAt=Date.now()+a.keepDays*86400000;
   const answer={role:'assistant',content:'画像を生成しました。',images:[pic],model:a.engine,art:a};
   $('send').disabled=true;
   endArtGuide?.();progress('画像を表示中');
   const reset=pendingTopic(c);
   c.messages.push({role:'user',content:plan?.input||source,artRequest:true,...(plan?.uploads?.length?{images:plan.uploads}:{}),...(reset?{topicStart:true}:{})},answer);
   try{await save(c)}catch(e){c.messages.splice(-2);throw e}
   plan?.voiceTurn?.onUserMessage?.(c.messages.at(-2));
   if(plan?.uploads?.length){
    const draft=draftImages();
    for(const pic of plan.uploads){const i=draft.indexOf(pic);if(i!==-1)draft.splice(i,1)}
    previewDraft();
   }
   if(reset)localStorage.removeItem(resetKey(c));
   if(!owner&&!previous&&$('prompt').value.trim()===(plan?.input||source))input('');
   if(a.keepDays===0&&!localStorage.getItem('artTempSeen')){
    temporaryHints.add(answer);localStorage.setItem('artTempSeen','1');
   }
   if(owner)owner.chat=c;
   current=c;follow=true;completed=a;
   endLoading?.();render();notice();
   if(opts.artAuto&&a.keepDays!==0){
    notice('ファイルに保存中…',true);
    try{await write(answer,true)}catch(e){notice('画像は履歴に残っています。'+e.message)}
   }
   readyImage=result.url;
  }catch(e){
   const cancelled=signal.aborted||e.cancelled;
   notice(cancelled?'画像生成を中止しました。':message(e));
   return receipt(cancelled?'':'画像を生成できませんでした。画面の案内を確認してください。');
  }finally{
   endLoading?.();
   endArtGuide?.();
   if(guide&&!signal.aborted)await guide;
   if(job.stopAck)await job.stopAck;
   job=null;$('send').disabled=false;busy(false);
   for(const key of ['artKeepSeed','artKeepTags','artKeepSize','artExit'])$(key).disabled=false;
   if(parent&&!plan?.edit&&current===before&&current.messages.at(-1)!==parent&&current.messages.at(-1)?.art===completed){
    void modify(current.messages.at(-1),true);
   }
   mode(enabled);render();desk.drain();
  }
  // The final render replaces the last row. Confirm its actual thumbnail before speaking.
  const thumb=$('messages').lastElementChild?.querySelector('.gallery img');
  if(readyImage&&thumb&&current?.messages.at(-1)?.art===completed){
   historyImages.unobserve(thumb);
   thumb.pending=false;thumb.src=readyImage;
   try{
    await thumb.decode();
    if(thumb.isConnected&&thumb.naturalWidth){
     if(follow)thumb.scrollIntoView({block:'nearest'});
     if(!owner)window.proactive?.finished('image');
     return receipt('画像ができました。チャットに表示しました。');
    }
   }catch{ /* The saved image can still be reopened from the history. */ }
  }
  return receipt('画像はできましたが、表示を確認できませんでした。');
 }
 async function sweep(){
  if(job||mediaBusy||window.voiceTalk?.active?.())return;
  const {expired}=await api('art-purge');
  if(!expired?.length)return;
  const ids=new Set(expired);
  for(const c of chats)for(const m of c.messages){
   if(m.art&&!m.art.favorite&&ids.has(m.images?.[0]?.id)){
    if(target===m)mode(false);
    delete m.images;m.art.expired=true;m.content='画像の保存期間が終了しました。';
   }
  }
  historyList();render();
 }
 setInterval(()=>sweep().catch(e=>console.warn(message(e))),600000);
 return {attachmentMode,syncQuick,request,similarPicture,create,stampFor,showStamp,sweep,fill,commit,mode,run,card,placeholder,get enabled(){return enabled}};
})();

