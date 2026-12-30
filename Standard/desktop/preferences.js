'use strict';
const DisplayPrefs=(()=>{
  const get=id=>document.getElementById(id), root=document.documentElement;
  const dialog=get('preferences'), auto=matchMedia('(prefers-color-scheme: light)');
  const tabs=Array.from(dialog.querySelectorAll('[role=tab]'));
  const radios=Array.from(dialog.querySelectorAll('input[name=accent]'));
  const themeKeys=['mode','surface','accent','fontSize','wide'];
  const groups=[
    ['assistantName','userName','systemPrompt','persona','length','dialogueAssist','sendKey'],
    ['endMode','pauseMs','silenceMs','barge','sensitivity','asrContext','noiseSuppression','autoGainControl','echoCancellation'],
    ['characterMode','talkEnding','ttsRate','volume','readMode','skipLinks','userReading','pronunciations'],
    ['startupRoute','contextMode','turns','clockMode','agenda','notes','remoteNotes','autoFacts','mediaFacts','searchFolder'],
    ['samplingAuto','temperature','topP','topK','minP','repeatPenalty','seed','maxTokens','reasoning'],
    [],[],[...themeKeys,'showSource']];
  const fields=groups.flat(), colors={face:'#242837',active:'#ffbf91',quiet:'#947960'};
  let defaults,baseline,shown,previewId=0,rules;
  function applyModel(){
    const auto=get('samplingAuto').checked;
    const active=rules?.[['auto','off'].includes(get('reasoning').value)?'normal':'thinking'];
    if(auto&&active)fill(active,Object.keys(active));
    const voice=rules?.voice;
    get('samplingDetail').textContent=!auto?'手動設定を使用します。':!active?'接続後にモデル名から自動選択します。':
      '温度 '+active.temperature+'　Top P '+active.topP+'　Top K '+(active.topK||'サーバー設定')+
      (active===rules.normal&&voice.topP!==active.topP?'　音声時は温度 '+voice.temperature+'、Top P '+voice.topP+'、Top K '+voice.topK:'');
  }
  function show(values){
    if(!values)return;
    shown=values;
    root.dataset.accent=values.accent;
    root.dataset.surface=values.surface;
    root.dataset.mode=values.mode==='auto'?(auto.matches?'light':'dark'):values.mode;
    root.classList.toggle('wide',!!values.wide);
    root.style.setProperty('--font',values.fontSize+'px');
    const computed=getComputedStyle(root);
    for(const [key,token] of Object.entries({face:'--portrait',active:'--accent',quiet:'--bars'})){
      colors[key]=computed.getPropertyValue(token).trim();
    }
  }
  auto.addEventListener('change',()=>show(shown));
  const inputDefaults={transcriptMode:'verbatim',voiceTerms:'',boostTerms:false,useTerms:true};
  function inputVocabulary(detail={},reset=false){
    const native=(detail.voiceEngine||'haas15_q4').startsWith('haas15_');
    const fields=reset?{...inputDefaults,voiceTerms:get('voiceTerms').value}:{...inputDefaults,...detail};
    fill(fields,Object.keys(inputDefaults));
    get('transcriptMode').disabled=get('boostTerms').disabled=!native;
    get('recognitionHint').textContent=native?
      '「自然に整理」は言いよどみや繰り返しを省きます。言い直しや復唱には「そのまま認識」が向いています。':
      '今の音声エンジンでは聞き取り後の置き換えを使います。文字起こし方法と認識時の優先は Haas v1.5 用です。';
    get('voiceTerms').setCustomValidity('');
  }
  get('voiceTerms').addEventListener('input',()=>get('voiceTerms').setCustomValidity(''));
  function checkVocabulary(){
    const el=get('voiceTerms'),text=el.value;
    let note='';
    if(new TextEncoder().encode(text).length>32768)note='専門用語辞書は32 KBまでです。';
    for(const [i,row] of text.split('\n').entries()){
      if(note||!row.trim())continue;
      const match=row.match(/^(.+?)\s*(?:→|->|=>|=|＝|\t)\s*(.+)$/u);
      if(!match||!match[1].trim()||!match[2].trim())note=(i+1)+'行目を「読み方 → 表記」の形にしてください。';
    }
    el.setCustomValidity(note);
    if(note){tab(1);get('inputWords').open=true;el.reportValidity();return false}
    return true;
  }
  function residency(detail={}){
    const aux=detail.ttsEngine&&detail.ttsEngine!=='cpu_balance';
    return {holdVoice:true,ttsPurgeEnabled:true,ttsPurgeSeconds:aux?30:20,ttsTone:true,ttsDialect:'auto',
      ttsReadingMode:'auto',readingNumbers:true,readingContext:true,readingTech:true};
  }
  function voiceResources(detail={},reset=false){
    const initial=residency(detail);
    fill(reset?initial:{...initial,...detail},Object.keys(initial));
  }
  function speechLabel(c,id,chosen,detail={},custom=false){
    const standard='こんにちは。今日もよろしくお願いします。';
    if(detail.ttsTone===false)return {sample:standard,hint:'口調を使わず、選んだ声で読みます。'};
    const dialect=detail.ttsDialect||'auto',role=c.roles[id];
    const selected=dialect==='auto'?role:Object.values(c.roles).find(r=>r.dialect===dialect);
    const end=c.endings[chosen==='auto'?c.auto[id]:chosen];
    let label=role?.label||(custom?'会話の指定を優先':'標準の話し方');
    if(dialect!=='auto'){
      const name=dialect==='standard'?'標準語':dialect;
      label=role?.dialect||!role?name:label+'　'+name;
    }
    const ending=end?'語尾「'+end.label+'」':chosen==='plain'?'ふつうの語尾':'';
    let sample=chosen==='plain'?(selected?.dialect?selected.sample:standard):
      (chosen!=='auto'||id==='little')&&end?end.example:selected?.sample;
    sample=sample||standard;
    return {hint:[label,ending,sample].filter(Boolean).join('　'),sample}
  }
  function update(){
    get('ttsPurgeSeconds').disabled=!get('ttsPurgeEnabled').checked;
    const reading=get('ttsReadingMode').value;
    const localAccent=get('ttsDialect').value;
    const role=get('characterMode').value==='auto'?get('voice').value:get('characterMode').value;
    const language=baseline?.detail?.ttsAccent||'auto';
    const english=language==='en'||language==='auto'&&['emma','kei'].includes(get('voice').value);
    const regional=localAccent==='auto'?!!info?.characters?.roles?.[role]?.dialect:localAccent!=='standard';
    const accent=get('ttsTone').checked&&(english||regional);
    get('readingNumbers').disabled=get('readingContext').disabled=reading!=='auto'||accent;
    get('readingTech').disabled=reading==='off';
    get('readingHelp').textContent=reading==='off'?'下の名前と読み方辞書は引き続き使います。':
      reading==='dictionary'?'数字と文脈の自動補正を休み、辞書の読み方を使います。':
      accent?'選んだ話し方を優先するため、数字と文脈の自動補正を休みます。':'読み上げるときだけ変換します。会話の文字は変わりません。';
    if(info?.characters){
      const c=info.characters,v=get('voice').value,autoRole=get('characterMode').value==='auto';
      const custom=get('persona').value.trim()||get('systemPrompt').value!==defaults.systemPrompt;
      const id=autoRole?(custom?'plain':v):get('characterMode').value;
      const ttsTone=get('ttsTone').checked,ttsDialect=get('ttsDialect').value;
      for(const field of ['characterMode','talkEnding','ttsDialect'])get(field).disabled=!ttsTone;
      const {hint,sample}=speechLabel(c,id,get('talkEnding').value,{ttsTone,ttsDialect},custom&&autoRole);
      get('characterHint').dataset.sample=sample;
      get('characterHint').textContent=hint;
    }
    get('ttsRateValue').textContent=Number(get('ttsRate').value).toFixed(2)+' 倍';
    get('temperatureValue').textContent=Number(get('temperature').value).toFixed(2);
    const delay=+get('pauseMs').value;
    get('pauseMsValue').textContent=delay===0?'自動':'自動 '+(delay>0?'＋':'−')+(Math.abs(delay)/1000).toFixed(2)+' 秒';
    get('fontSizeValue').textContent=get('fontSize').value+' px';
    get('volumeValue').textContent=get('volume').value+' %';
    get('sensitivityValue').textContent=Number(get('sensitivity').value).toFixed(2)+' 倍';
    get('pauseControl').hidden=get('endMode').value!=='auto';
    get('silenceControl').hidden=get('endMode').value!=='custom';
    get('turns').disabled=get('contextMode').value==='off';
    get('dialogueAssist').disabled=get('length').value==='free';
    get('bargeHelp').textContent={
      smart:'短い相づちには返答を続け、言い直しや新しい質問で切り替えます。',
      interrupt:'短い発言でも返答を止め、聞き取った内容に切り替えます。',
      revise:'返答中の補足や訂正を直前の依頼に加え、答え直します。',
      queue:'話しかけた内容は返答の後に送ります。「止めて」はすぐに受け付けます。',
      wait:'読み上げ中の声は受け取りません。止めるときは「応答を止める」を押します。'
    }[get('barge').value];
    for(const id of ['ttsRate','temperature','pauseMs','fontSize','volume','sensitivity']){
      get(id).setAttribute('aria-valuetext',get(id+'Value').textContent);
    }
    get('panelTheme').querySelector('.sampleChat b').textContent=get('assistantName').value.trim()||info.voices.find(v=>v.id===get('voice').value)?.name||'ミュー';
    const props=Object.fromEntries(themeKeys.map(key=>[key,value(key)]));
    show(props);
  }
  function value(key){
    if(key==='accent')return radios.find(r=>r.checked)?.value||defaults.accent;
    const field=get(key);
    if(field.type==='checkbox')return field.checked;
    return /^(range|number)$/.test(field.type)?field.valueAsNumber:field.value;
  }
  function fill(values,keys){
    for(const key of keys){
      const v=values[key];
      if(key==='accent')radios.forEach(r=>r.checked=r.value===v);
      else if(get(key).type==='checkbox')get(key).checked=v;
      else get(key).value=v;
    }
    update();
  }
  function tab(i,focus=false){
    if(i!==2)dialog.dispatchEvent(new Event('endpreview'));
    tabs.forEach((t,n)=>{
      t.tabIndex=i===n?0:-1;
      t.setAttribute('aria-selected',String(i===n));
      get(t.getAttribute('aria-controls')).hidden=i!==n;
    });
    reset.hidden=!groups[i].length;
    if(tabs[i].id==='tabStudy')dialog.dispatchEvent(new Event('readstudy'));
    get('prefScroll').scrollTop=0;
    if(focus)tabs[i].focus();
  }
  tabs.forEach((t,i)=>{
    t.onclick=()=>tab(i);
    t.onkeydown=e=>{
      const pos={ArrowDown:(i+1)%tabs.length,ArrowUp:(i+tabs.length-1)%tabs.length,ArrowRight:(i+1)%tabs.length,ArrowLeft:(i+tabs.length-1)%tabs.length,Home:0,End:tabs.length-1}[e.key];
      if(pos!==undefined){e.preventDefault();tab(pos,true)}
    };
  });
  const reset=get('restoreTuning');
  reset.onclick=()=>{
    const i=tabs.findIndex(t=>t.tabIndex===0);
    fill(defaults,groups[i].filter(k=>!['notes','pronunciations'].includes(k)));
    if(i===1)inputVocabulary(baseline.detail,true);
    if(i===2)voiceResources(baseline.detail,true);
    if(i===4)applyModel();
    invalidate();
    get('prefNote').textContent=tabs[i].textContent+'を初期値に戻しました。「保存」で反映します。';
  };
  dialog.addEventListener('input',e=>{
    if(!defaults)return;
    if(['temperature','topP','topK','minP','repeatPenalty'].includes(e.target.id))get('samplingAuto').checked=false;
    if(groups[4].includes(e.target.id))applyModel();
    get('prefNote').textContent='';
    invalidate();update();
  });
  dialog.addEventListener('close',()=>show(baseline));
  function invalidate(){++previewId;get('promptOutput').hidden=true;get('effectivePrompt').textContent=''}
  get('defaultPrompt').onclick=()=>{get('systemPrompt').value=defaults.systemPrompt;invalidate();update()};
  get('undoPrompt').onclick=()=>{get('systemPrompt').value=baseline.systemPrompt;invalidate();update()};
  get('previewPrompt').onclick=async()=>{
    const rev=++previewId,values=readPreferences();if(!values)return;
    try{
      const sample=get('promptSample').value.trim();
      const clock=values.tuning.clockMode==='auto'&&StrataDuplex.clockRequest(sample,'');
      const local=clock?{kind:'clock'}:StrataDuplex.resolveTurn(sample,[]);
      const data=await call('prompt',{settings:values,sample});
      if(rev!==previewId||!dialog.open)return;
      const route=({clock:'このPCの時計',math:'このPCの計算',memo:'会話メモ'})[local?.kind]||data.route;
      get('effectivePrompt').textContent=route?'この例は'+route+'で返答します。会話モデルには送りません。':
        (data.prompt||'基本指示はありません。')+(sample?'\n\n今回の発言\n'+sample:'');
      get('promptOutput').hidden=false;get('promptOutput').scrollIntoView({block:'nearest'});
    }catch(e){get('prefNote').textContent=e.message}
  };
  for(const b of dialog.querySelectorAll('button[data-preset]'))b.onclick=()=>{
    get('samplingAuto').checked=false;applyModel();
    const overrides={balanced:{temperature:.7,topP:.9,topK:20},precise:{temperature:.15,topP:.85,topK:20},creative:{temperature:.85,topP:.95,topK:50}}[b.dataset.preset];
    fill({...defaults,...overrides},['temperature','topP','topK','minP','repeatPenalty','seed']);
    get('prefNote').textContent=b.textContent+'向けの数値を入れました。保存後の返答に使います。';
  };
  function edit(base,saved,selected){
    invalidate();
    get('promptSample').value='';
    const kind=selected?.protocol;
    get('configuredModel').textContent=selected?routeText(selected)+'　'+selected.model:'現在は未接続です。接続前にも設定できます。';
    get('modelSupport').textContent=({
      openai:'汎用のOpenAI互換 APIには温度、Top P、出力上限、シードを送ります。',
      strata:'StrataはTop Kが64以下です。Min P、繰り返しペナルティ、シードは送りません。',
      ollama:'Ollamaの思考指定はオンとオフの2段階です。',
      builtin:'内蔵llama.cppは対応するGGUFで思考を切り替えます。「軽め・標準・深め」はいずれもオン。「モデルに任せる」は系列ごとの設定です。',
      lmstudio:'思考の切り替えはLM Studioが対応を示したモデルで使えます。'
    })[kind]||'サーバーに応じて利用できる項目が変わります。';
    for(const name of ['topK','minP','repeatPenalty','seed','reasoning']){
      get(name).disabled=kind==='openai'&&name!=='seed'||kind==='strata'&&['minP','repeatPenalty','seed'].includes(name);
    }
    defaults=base;baseline={...base,...saved};
    if(Object.keys(base).some(k=>k!=='detail'&&!fields.includes(k)))throw Error('設定の項目が一致しません。');
    rules=selected?.sampling;fill(baseline,fields);inputVocabulary(baseline.detail);voiceResources(baseline.detail);applyModel();tab(0);
  }
  function read(){
    for(const [i,group] of groups.entries())for(const key of group){
      if(key==='accent')continue;
      const el=get(key);
      if(!el.checkValidity()){
        tab(i);const group=el.closest('details');if(group)group.open=true;
        if(key==='silenceMs')get('silenceControl').hidden=false;
        el.reportValidity();return null;
      }
    }
    const detail={...baseline.detail};
    if(!checkVocabulary())return null;
    for(const [key,initial] of Object.entries(inputDefaults)){
      if(!get(key).disabled&&(value(key)!==initial||key in detail))detail[key]=value(key)
    }
    for(const [key,initial] of Object.entries(residency(detail))){
      const el=get(key);
      if(el.disabled)continue;
      if(!el.checkValidity()){
        tab(2);el.closest('details').open=true;el.reportValidity();return null;
      }
      const v=value(key);
      if(v!==initial||key in detail)detail[key]=v;
    }
    return {...Object.fromEntries(fields.map(key=>[key,value(key)])),detail};
  }
  return {colors,show,edit,read,checkVocabulary,speechLabel,commit:t=>{baseline=t}};
})();
