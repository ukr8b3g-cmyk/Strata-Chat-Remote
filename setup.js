'use strict';
const setupLabels={
 '#endpoint option[value="strata-local"]':['Strata（このPC）','Strata (this PC)'],
 '#endpoint option[value="strata"]':['Strata（接続先を指定）','Strata (custom address)'],
 '#network h2':['接続設定','Connection'], '[for=endpoint]':['接続先','Server'], '#endpoint option[value="lm-local"]':['LM Studio（このPC）','LM Studio (this PC)'], '#endpoint option[value="lm-lan"]':['LM Studio（セカンドPC）','LM Studio (other PC)'], '#useHere':['このPC','This PC'], '#useLan':['別のPC','Other PC'],
 '#scan':['LANで検出','Find on LAN'], '[for=address]':['API ベース URL または IPv4 アドレス','API base URL or IPv4 address'],
 '[for=secret]':['APIキー','API key'], '#openPacks':['音声機能と診断','Voice & diagnostics'],
 '#forget':['キーを消去','Forget key'], '#check':['接続テスト','Test'], '#saveKey':['確認して保存','Test & save'],
 '#packs h2':['音声機能と診断','Voice & diagnostics'],'#diagnose':['診断','Check'],'#copyDiag':['結果をコピー','Copy report'],
 '#removePacks':['モデル削除','Remove models'],'#installPacks':['追加・修復','Install / repair'],
 '#packs summary':['モデルの保存先・共有設定','Model storage and sharing'],
 '[for=folderPath]':['専用モデルフォルダ','Model folder'], '[for=studioPath]':['既存の Irodori-TTS Studio（任意）','Existing Irodori-TTS Studio (optional)'],
 '#saveFolder':['保存先を適用','Apply paths'],
};
const setupEnglish=()=>localStorage.getItem('setupLocale')==='en';
function setupLanguage(){
 const en=setupEnglish();
 for(const [key,text] of Object.entries(setupLabels))document.querySelector(key).textContent=text[+en];
 $('endpoint').querySelectorAll('optgroup').forEach((g,i)=>g.label=(en?['This PC','Other PC']:['このPC','セカンドPC'])[i]);
 $('setupLang').textContent=en?'日本語':'English';
 for(const [selector,text] of [
  ['#network p','The key is encrypted for this Windows account. Connections use HTTP. Use a trusted LAN only.'],
  ['#packs p','All downloads are optional. For images select Anima and a CPU or NVIDIA engine. Allow extra space for libraries and extraction.'],
  ['#packList + small','Haas runs on Windows. Q4_K (CPU) is the default. Select Q8_0 once for CPU and Vulkan GPU recognition. Speech synthesis defaults to Windows CPU (Balanced). Fast uses the same model. GPU synthesis requires NVIDIA CUDA.'],
  ['#packs details small','Only use a trusted installation. Its Python and engine will run locally. Leave blank to stop sharing. Models are not moved.']
 ]){
  const el=document.querySelector(selector);el.dataset.ja??=el.textContent;el.textContent=en?text:el.dataset.ja;
 }
 if(config?.profiles)syncEndpointFields();
}
function syncEndpointFields(){
 const name=$('endpoint').value,lm=name.startsWith('lm-'),local=name==='strata-local',en=setupEnglish(),profile=config.profiles[name];
 $('switchSetup').hidden=lm||local;
 if(!lm)remoteHint();
 document.querySelector('#network .targets').hidden=lm||local;
 $('address').readOnly=name.endsWith('-local');
 $('address').placeholder=lm?'192.168.1.20':'http://…/v1';
 $('keyLabel').textContent=lm?(en?'API token (only with authentication)':'APIトークン（認証を使う場合のみ）'):(en?'API key':'APIキー');
 $('secret').placeholder=profile.hasKey?(en?'Saved · enter again to change':'保存済み（変更するときだけ入力）'):
  lm?(en?'Leave blank without authentication':'認証がオフなら空欄'):(en?'Paste a Strata API key':'Strataで作成したキーを貼り付け');
 targetHelp($('address').value.startsWith('127.'));
}
$('setupLang').onclick=()=>{
 localStorage.setItem('setupLocale',setupEnglish()?'ja':'en');setupLanguage();
};
setupLanguage();
function targetHelp(here){
 const ep=$('endpoint').value;
 if(ep==='strata-local'){$('targetHelp').textContent=setupEnglish()?'Paste the API key from Strata on this PC. LAN sharing is not needed.':'このPCの Strata で「その他」→「配信」のAPIキーを貼り付けます。LAN共有は不要です。';return}
 if(ep!=='strata'){
  const local=ep==='lm-local';
  $('targetHelp').textContent=setupEnglish()?(local?'Start the local LM Studio server. LAN sharing and CORS can stay off.':'Start LM Studio on the other PC, enable Serve on Local Network and enter its LAN IPv4 address. Use authentication.'):
   local?'このPCのLM Studioでサーバーを起動します。LAN共有とCORSは不要です。':'別のPCのLM Studioで「ローカルネットワークで提供」をオンにし、LANのIPv4アドレスを入力します。認証を推奨します。';
  return;
 }
 $('useHere').setAttribute('aria-pressed',here);
 $('useLan').setAttribute('aria-pressed',!here);
 $('targetHelp').textContent=setupEnglish()?(here?'Start Strata and copy the local API base URL from the serving panel.':'Start Strata, enable LAN sharing and paste the URL for other devices. Discovery requires Model Switch.'):here?'このPCで Strata を起動し、「配信」の「このパソコンでの API ベース URL」を貼り付けます。':'モデル側のPCで Strata を起動し、「配信」で LAN 共有をオンにします。「他のデバイス用のアドレス」を貼り付けます。自動検出には Model Switch が必要です。';
}
function target(host,port){
 $('address').value=host;$('port').value=port;$('secret').value='';
 $('result').textContent='';targetHelp(host==='127.0.0.1');
}
$('useHere').onclick=()=>target('127.0.0.1',47831);
$('useLan').onclick=()=>{
 const {host,port}=config.profiles.strata;
 target(host.startsWith('127.')?'':host,host.startsWith('127.')?47832:port);$('address').focus()
};
$('address').oninput=()=>{
 const value=$('address').value.trim();
 if(!value.includes(':')){targetHelp(value==='127.0.0.1');return}
 try{
  const u=new URL(value.includes('://')?value:'http://'+value);
  if(/^http:\/\//i.test(value)&&u.protocol==='http:'&&/^\/(v1\/?)?$/.test(u.pathname)&&!u.username&&!u.password&&!u.search&&!u.hash){
   if($('endpoint').value==='strata'&&!/\/v1\/?$/i.test(value))return;
   $('port').value=u.port||80;
   $('address').value=u.hostname;targetHelp(u.hostname==='127.0.0.1');
  }
 }catch{}
};
$('scan').onclick=async()=>{
 const list=$('servers');list.textContent='Model Switch を探しています…';$('scan').disabled=true;
 try{
  const {servers}=await api('discover',{});
  if($('endpoint').value!=='strata')return;
  list.textContent=servers.length?'接続先を確認して選んでください。':'検出できませんでした。アドレスを直接入力できます。';
  for(const s of servers)list.append(button(s.host+'  ·  '+s.port+'  /  '+s.id.slice(0,8),null,()=>target(s.host,s.port)));
 }catch(e){list.textContent=message(e)}
 finally{$('scan').disabled=false}
};
// Keep a working selection (including GPU) on updates. A Q4-only install must work immediately.
function selectAvailableASR(installed=[]){
 const pack=id=>id==='haas15_q8_gpu'?'haas15_q8':id;
 const next=['haas15_q4','haas15_q8','haas','whisper'].find(k=>installed.includes(k));
 if(!next||installed.includes(pack(opts.voiceEngine)))return;
 if($('settings').open&&$('voiceEngine').value===opts.voiceEngine){
  $('voiceEngine').value=next;showHaasOptions();
 }
 opts.voiceEngine=next;
 localStorage.setItem('prefs',JSON.stringify(opts));
}
const packNames={haas15_q8:'Haas v1.5 Q8_0（CPU / GPU 共用）',haas15_q4:'Haas v1.5 Q4_K（標準・CPU）',haas:'Haas v1.0（従来版）',whisper:'Whisper Base',cpu:'CPU・PDD4（バランス／高速）',pdd4:'GPU・PDD4',pdd2:'GPU・PDD2',
 meguru:'Meguru（相づち・CPU）',anima:'Anima 共通モデル・辞書（画像生成に必須）',
 art_cpu:'画像エンジン・CPU',art_gpu:'画像エンジン・NVIDIA CUDA 12'};
let poll, nativeRuntime, haasRuntime;
function showPacks(data,init=false){
 clearTimeout(poll);
 nativeRuntime=data.nativeRuntime;
 haasRuntime=data.haasRuntime;
 if(init){$('folderPath').value=data.folder;$('studioPath').value=data.studio}
 const selected=new Set(checkedPacks());
 $('packList').replaceChildren();
 for(const [key,item] of Object.entries(data.items)){
  const label=node('label'),check=node('input');
  check.type='checkbox';check.value=key;check.disabled=data.running||item.shared;
  check.checked=selected.has(key)&&!item.shared;
  const name=setupEnglish()?({meguru:'Meguru (CPU)',anima:'Anima model and dictionary',art_cpu:'Image engine (CPU)',art_gpu:'Image engine (NVIDIA CUDA 12)',haas15_q8:'Haas v1.5 Q8_0 (CPU / GPU)',haas15_q4:'Haas v1.5 Q4_K (default, CPU)',haas:'Haas v1.0 (legacy)',cpu:'CPU PDD4 (Balanced / Fast)'})[key]||packNames[key]:packNames[key];
  label.append(check,name,node('small','',item.shared?(setupEnglish()?'Shared':'Studio を共有'):item.ready?(setupEnglish()?'Installed':'導入済み'):item.mb.toLocaleString()+' MB'));
  $('packList').append(label);
 }
 $('packStatus').textContent=data.message;
 for(const id of ['installPacks','saveFolder','removePacks'])$(id).disabled=data.running;
 if(data.running)poll=setTimeout(()=>packs('components'),1200);
 else selectAvailableASR(Object.keys(data.items).filter(k=>data.items[k].ready));
}
function checkedPacks(){return Array.from($('packList').querySelectorAll(':checked'),n=>n.value)}
async function packs(path,args={},init=false){
 try{showPacks(await api(path,args),init)}catch(e){$('packStatus').textContent=message(e)}
}

$('artPacks').onclick=$('openPacks').onclick=$('settingsPacks').onclick=async()=>{
 $('packs').showModal();$('packs').scrollTop=0;await packs('components',{},true);
 const r=await api('resources',{});
 $('hardware').textContent='メモリ '+Math.round(r.ram/1024)+' GB  ·  '+(r.vram?'GPU 空き '+(r.free/1024).toFixed(1)+' / '+(r.vram/1024).toFixed(1)+' GB':'NVIDIA GPU 未検出');
};
$('saveFolder').onclick=()=>packs('components-config',{folder:$('folderPath').value,studio:$('studioPath').value},true);
$('installPacks').onclick=()=>{
 const keys=checkedPacks();
 const needsVC=(keys.some(k=>['cpu','meguru','art_cpu','art_gpu'].includes(k))&&nativeRuntime===false)||(keys.some(k=>k.startsWith('haas15_'))&&haasRuntime===false);
 if(needsVC&&!confirm(setupEnglish()?'Download and install Microsoft Visual C++ x64 for the selected features?':'選択した機能に必要な Visual C++ x64 を Microsoft から取得し、インストールしますか？'))return;
 packs('components-install',{keys});
};
$('removePacks').onclick=()=>{
 if(confirm('選択した機能のダウンロード済みモデルを削除しますか？ 共用ファイルとライブラリは残ります。'))packs('components-install',{keys:checkedPacks(),remove:true});
};
$('diagnose').onclick=async()=>{
 $('diagnose').disabled=true;
 try{
  const lines=[],data=await api('components',{});
  async function check(label,fn){
   try{const value=await fn();lines.push(label+'  '+(value||'正常'))}catch{lines.push(label+'  要確認')}
  }
  if(config.saved)await check(usingLM()?'LM Studio API':'Strata API',async()=>{const data=await api('verify',{});return '接続済み · '+data.models.length+' 件'});
  else lines.push('Strata API  未設定');
  if(usingLM()||localStrata())lines.push('Model Switch  この接続では不要');
  else if(config.paired)await check('Model Switch',async()=>{await api('switch-list',{})});
  else lines.push('Model Switch  未登録（任意）');
  for(const [k,item] of Object.entries(data.items))lines.push(packNames[k]+'  '+(item.ready?'導入済み':'未導入'));
  const info=await api('diagnostics',{});
  lines.push('PDF  '+(info.pdf?'利用可能':'未導入'),'Visual C++ x64  '+(info.nativeRuntime?'確認済み':'未確認'),'Web検索  '+(webEnabled()?'オン':'オフ'));
  $('diagnostic').textContent=lines.join('\n');$('copyDiag').disabled=false;
 }finally{$('diagnose').disabled=false}
};
$('copyDiag').onclick=async()=>{await navigator.clipboard.writeText($('diagnostic').textContent);$('packStatus').textContent='診断結果をコピーしました。'};
