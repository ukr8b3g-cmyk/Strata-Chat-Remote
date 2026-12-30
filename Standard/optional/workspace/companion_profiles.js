'use strict';
// The selector only stages allowlisted controls in the existing settings form.
// No preset can write URLs, access grants, files, voices, prompts or chat data.
window.companionProfiles=(()=>{
 const picker=$('companionPreset'),box=$('profilePreview'),info=$('profileInfo'),result=$('profileResult');
 const use=$('profileUse'),applyButton=$('profileStage'),undoButton=$('profileUndo');
 const fields={voiceEngine:'音声認識',ttsEngine:'読み上げ',avatarStyle:'アバター',talkPace:'話し終わり',
  talkMode:'応答中',backchannel:'相づち',meguru:'Meguru',turnPrediction:'発話予測',
  profileParallel:'調査中も会話',holdVoice:'音声の先読み',ttsPurgeEnabled:'音声の自動解放',ttsPurgeSeconds:'解放まで'};
 let generation=0,plan=null,draft=null,match='';
 function note(line='',error=false){
  result.textContent=line;
  result.classList.toggle('warning',error);
 }
 function clear(){
  generation++;plan=draft=null;match='';picker.value='';picker.disabled=false;
  use.checked=false;applyButton.hidden=false;box.hidden=info.hidden=true;undoButton.hidden=true;use.disabled=false;
  $('profileDiff').open=false;note();
 }
 function read(key){
  const el=$(key);
  return el.type==='checkbox'?el.checked:el.type==='number'?el.valueAsNumber:el.value;
 }
 function label(key,value){
  if(typeof value==='boolean')return value?'オン':'オフ';
  if(key==='ttsPurgeSeconds')return Number.isFinite(value)?value+'秒':'未入力';
  return Array.from($(key).options).find(x=>x.value===value)?.textContent||value;
 }
 function write(data){
  for(const [k,v] of Object.entries(data)){
   const el=$(k);
   if(el.type==='checkbox')el.checked=v;else el.value=v;
  }
  $('talkPace').onchange();showTtsPurge();showHaasOptions();guideOptions();showVoiceCustom();
 }
 function loaded(row){
  if(!config?.saved||!['lm-local','strata-local'].includes(config.endpoint))return '';
  return row.aliases.find(id=>Array.from($('model').options).some(x=>x.value===id)&&
   (!usingLM()||lmLive.has(id)))||'';
 }
 function diff(){
  const changes=$('profileChanges');
  changes.replaceChildren();
  for(const [key,target] of Object.entries(plan.values)){
   const previous=draft?draft.before[key]:read(key);
   if(previous===target)continue;
   const line=node('div','profilePair');
   line.append(node('span','',fields[key]),node('span','',label(key,previous)+' → '+label(key,target)));
   changes.append(line);
  }
  const count=changes.childElementCount;
  $('profileCount').textContent=count?(draft?'反映した項目':'変更する項目')+'　'+count+'件':'会話設定は同じです';
  applyButton.disabled=!count&&!use.checked;
 }
 function canChangeModel(){
  return !job&&!mediaBusy&&!switching&&!changingServer&&!window.voiceTalk?.active()&&!window.shareUI?.id();
 }
 async function preview(){
  const key=picker.value;
  if(!key)return clear();
  const version=++generation;
  box.hidden=false;info.hidden=true;use.checked=false;use.disabled=false;
  plan=null;match='';note();$('profileSummary').textContent='構成を確認中…';
  try{
   const row=await api('companion-profile',{id:key});
   if(version!==generation)return;
   if(row.id!==key||Object.keys(row.values).length!==Object.keys(fields).length)throw Error('設定の数を確認してください。');
   for(const [k,v] of Object.entries(row.values)){
    if(!Object.hasOwn(fields,k)||!$(k)||typeof read(k)!==typeof v||
       $(k).tagName==='SELECT'&&!Array.from($(k).options).some(x=>x.value===v&&!x.disabled))
     throw Error('現在の画面では使えない項目が含まれています。');
   }
   plan=row;match=loaded(row);
   $('profileSummary').textContent=row.summary;
   $('profileLLM').textContent=row.labels.llm;
   $('profileModelStatus').textContent=match&&match===$('model').value?'選択中のモデルです。':
    match&&canChangeModel()?'このPCで読み込み済みです。切り替えるとモデル別の生成設定を使います。':
    '現在のモデルを維持します。別のモデルは画面上部で選べます。';
   $('profileUseRow').hidden=!match||match===$('model').value||!canChangeModel();
   $('profileAudio').textContent=row.labels.asr+' ／ '+row.labels.tts;
   $('profileAvatar').textContent=label('avatarStyle',row.values.avatarStyle)+($('voicePet').checked?'':'（非表示のまま）');
   info.hidden=false;diff();
   if(row.missing.length)note('見つからないもの　'+row.missing.join('、')+'。別の構成を選んでください。',true);
   applyButton.disabled=applyButton.disabled||!!row.missing.length;
   use.disabled=!!row.missing.length;
  }catch(e){
   if(version!==generation)return;
   $('profileSummary').textContent='構成を確認できませんでした。';note(message(e),true);
  }
 }
 picker.onchange=preview;
 use.onchange=()=>{if(plan&&!draft&&!plan.missing.length)diff()};
 applyButton.onclick=()=>{
  if(!plan||draft||plan.missing.length)return;
  const model=use.checked&&!$('profileUseRow').hidden?match:'';
  if(model&&(!canChangeModel()||model!==loaded(plan)))return note('接続状況が変わりました。構成を選び直してください。',true);
  draft={before:Object.fromEntries(Object.keys(fields).map(k=>[k,read(k)])),model,endpoint:config?.endpoint};
  write(plan.values);diff();
  picker.disabled=use.disabled=true;applyButton.hidden=true;undoButton.hidden=false;
  note('まだ保存していません。各ページで調整してから下の「保存」を押してください。');
  undoButton.focus({preventScroll:true});
 };
 undoButton.onclick=()=>{
  if(!draft)return;
  // A later manual edit to a control takes precedence over the preset.
  write(Object.fromEntries(Object.entries(draft.before).filter(([k])=>read(k)===plan.values[k])));
  draft=null;undoButton.hidden=true;applyButton.hidden=picker.disabled=use.disabled=use.checked=false;diff();
  note('構成の反映を取り消しました。');picker.focus({preventScroll:true});
 };
 function commit(){
  const id=draft?.model;
  if(!id)return;
  if(!canChangeModel()||config?.endpoint!==draft.endpoint||loaded(plan)!==id){
   notice('会話設定を保存しました。接続状況が変わったため、モデルは維持しました。');return;
  }
  $('model').value=id;$('model').onchange();
 }
 $('params').addEventListener('change',e=>{
  if(!draft&&plan&&!plan.missing.length&&Object.hasOwn(fields,e.target.id))diff();
 });
 $('settings').addEventListener('close',clear);
 return {clear,commit};
})();
