const fs=require('node:fs'),assert=require('node:assert/strict');
module.exports=async p=>{
 const calls=[];
 let response='了解です。';
 await p.route('**/chat',r=>{
  calls.push(r.request().postDataJSON());
  return r.fulfill({body:Array.from(response,text=>JSON.stringify({text})+'\n').join('')+'{"done":true}\n'});
 });
 const talk=async (text,history=[],gemma=false)=>p.evaluate(async({text,history,gemma})=>{
  const id=gemma?'gemma4-12b-qat-uncensored-hauhaucs-balanced':'qwen3.5-2b-uncensored-hauhaucs-aggressive';
  Object.assign(opts,{ttsCharacter:'little',ttsTone:true,ttsEnding:'',exclusive:false,earlySpeech:false,autoName:false,backchannel:'off',effort:'none'});
  config.endpoint='lm-lan';
  setModels({model:id,models:[id],instances:{[id]:id},live:[id]});
  current={id:crypto.randomUUID(),title:'test',folder:'',messages:history};
  const instruction='音声会話用の返答です。要点と理由を、長くても3〜4文、合計120字程度で返してください。経緯が必要なら60〜120トークン程度を目安に、順を追って説明します。 耳で聞きやすい自然な話し言葉で、前置き、質問の復唱、見出し、表、長い列挙は省きます。重要な注意点は先に伝え、要点を伝えたらそこで終えます。';
  const result=await send(false,{owner:{output:{}},text,voiceSettings:{...opts},style:{instruction}});
  return result?.content;
 },{text,history,gemma});
 const user=content=>({role:'user',content});
 const reply=content=>({role:'assistant',content,voicePersona:'little|end:nya'});
 const loop='ひなにゃー、ひなにゃー？\n'.repeat(5);
 const old=[user('好きな花は？'),reply('桜が好きだにゃー。\n'+loop)];
 await talk('これは避難にするか。ひな、');
 await talk('その花のどこが好き？',old);
 await talk('ひな、雨の日は何をして遊ぶ？',old);
 if(process.env.CAPTURE_DIALOGUE){
  const rows=calls.map(({model,messages,temperature,top_p,top_k,repeat_penalty,reasoning_effort})=>({model,messages,temperature,top_p,top_k,repeat_penalty,reasoning_effort}));
  assert.equal(rows.length,3);
  fs.writeFileSync('tests/results/model-control/dialogue-'+process.env.CAPTURE_DIALOGUE+'.json',JSON.stringify(rows,null,2));
  console.log('CAPTURE',rows[0].messages[0].content);
  return;
 }

 assert.equal(calls.length,3);
 assert.match(JSON.stringify(calls[1].messages),/桜が好き/);
 assert.doesNotMatch(JSON.stringify(calls[1].messages),/ひなにゃ|準備できたにゃ/);
 assert.deepEqual(await p.evaluate(()=>current.messages[1].content),old[1].content);
 assert.equal(calls[0].repeat_penalty,1.1);
 const planned=await p.evaluate(()=>{
  const a='画像生成をお願いしたいんですけれども、雛の画像',b='画像を生成してくださいね。';
  const history=[{role:'user',content:a},{role:'assistant',content:'準備中です'}];
  const prior=[...history,{role:'user',content:b},{role:'assistant',content:'表示しました'}];
  return [artUI.request(a,[]),artUI.request(b,history),artUI.request('見えませんね、画像生成開始。',prior),
   artUI.request('画像生成の方法を教えてくださいね。',prior),artUI.request('画像を生成しないでね。',prior),
   artUI.request('画像を生成してくださいね。',[])].map(x=>x?.source||x?.dialogue||'');
 });
 assert.deepEqual(planned,['雛','雛','雛','','','ask']);
 const audio=await p.evaluate(()=>{
  const state={},profile=voiceProfile({...opts,ttsCharacter:'little',ttsTone:true,ttsEnding:''});
  return [readingText('桜が好きです。ピンク色です。',profile,state),readingText('春の花です。',profile,state),readingText('別の返答です。',profile,{})];
 });
 assert.deepEqual(audio,['桜が好きにゃー。ピンク色です。','春の花です。','別の返答にゃー。']);
 const stops=[];
 await p.route('**/stop',r=>{stops.push(r.request().postDataJSON());return r.fulfill({json:{}})});
 response='桜が好きだよ。\n'+loop;
 assert.equal(await talk('花は好き？'),'桜が好きだよ。');
 assert.equal(stops.length,1);
 response='待ってね。\n'.repeat(5);
 assert.equal(await talk('少し考えて。'),'待ってね。');
 assert.equal(stops.length,2);
 const before=calls.length;
 response='同じ言葉。'.repeat(5);
 assert.equal(await talk('気分はどう？',[],true),'同じ言葉。');
 assert.equal(calls.length,before+2);
 assert.notEqual(calls.at(-1).job,calls.at(-2).job);
 assert.equal(calls.at(-1).repeat_penalty,1.12);
 response='荷物を持ってInitもらうにゃー。';
 assert.equal(await talk('お願いできる？',[],true),'荷物を持ってもらうにゃー。');
 const checks=await p.evaluate(()=>{
  const assist=(arr,contextMode='auto')=>{
   const rows=arr.map(content=>({role:'user',content}));
   topic.assist(rows,{...opts,contextMode},true);
   return rows.map(x=>x.content).join(' ');
  };
  const a=['集合は14時。','集合を16時に変更。','何時集合？'];
  return [assist(a),assist(a,'off'),assist(['予約人数は3人。','人数を5人に変更。','何人？']),
   assist(['集合は北口。','集合は南口だった。','集合はどこ？']),
   assist(['集合は14時。','集合を16時に変更したらどう？']),
   ...['持ってisolationしてもらう。','「持ってInitもらう」','使ってAPIしてください。','OpenAIのSDKです。'].map(t=>cleanInsertions(t,'')),
   conversationSample('gemma4-12b','none',true,false,'何色？').temp,
   conversationSample('gemma4-12b','none',false,true,'何時？').temp,
   conversationSample('gemma4-12b','none',false,true,'雑談しよう').temp];
 });
 assert(!checks[0].includes('14時'));assert.match(checks[1],/14時/);
 assert(!checks[2].includes('3人'));assert(!checks[3].includes('北口'));assert.match(checks[4],/14時/);
 assert.deepEqual(checks.slice(5),['持ってもらう。','「持ってInitもらう」','使ってAPIしてください。','OpenAIのSDKです。',.7,.15,1]);
 assert.equal(stops.length,4);
 response='待ってね。\n'.repeat(5);
 assert.equal(await talk('5回繰り返して。'),response);
 response='「待ってね。待ってね。待ってね。」';
 assert.equal(await talk('台本の一節は？'),response);
 assert.equal(stops.length,4);
 const retryStart=calls.length;
 await p.route('**/chat',r=>{
  calls.push(r.request().postDataJSON());
  const text=calls.length===retryStart+1?'まだです。'.repeat(4):'もう大丈夫だよ、。';
  return r.fulfill({body:JSON.stringify({text})+'\n{"done":true}\n'});
 });
 assert.equal(await talk('今はどう？',[],true),'もう大丈夫だよ。');
 assert.equal(calls.length,retryStart+2);
 assert.equal(await p.evaluate(()=>current.messages.length),2);
 const spoken=await p.evaluate(async()=>{
  const real=readAnswer,heard=[];
  readAnswer=async(e,i,line)=>{heard.push(line);return 'ok'};
  try{
   const a={content:'それによく合 Fit するよ。'},owner={output:{question:'合う？'}};
   current.messages.push(a);
   const ch=narrate(a,opts,owner,new AbortController().signal);
   ch.update(true);await ch.playback;
   return heard;
  }finally{readAnswer=real}
 });
 assert.deepEqual(spoken,['それによく合うよ。']);
 console.log('PASS conversation history, opt-in repetition, quote, stream stop, spoken image requests');
};
