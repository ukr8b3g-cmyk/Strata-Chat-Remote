'use strict';
// Only use the selected, already voice-normalized history. Never alter saved turns.
const topic = (() => {
 const shift=/^(?:えーと?、?|えっと、?|では、?|じゃあ、?)?(?:話(?:は|を|題を)変(?:わる|える|えて)|別の(?:話|質問|件)|ところで|次の話題|話を切り替え)/u;
 const follow=/^(?:(?:じゃあ|では|あと|えっと|えー|うん|なら|あの)[、,　 ]*)*(?:それ|その|そこ|これ|この|こちら|あれ|あの件|さっき|先ほど|前の|もう(?:一つ|片方|少し|ちょっと)|続き|続け|逆に|具体的|もっと|なぜ|なんで|どうして|どうやって|どっち|どちら|詳しく|短く|英語に|日本語に|要約して|まとめて|他には|ほかには|[一二三四五1-5]つ目|[1-5一二三四五]番目)/u;
 const cues=/訂正|じゃなく|ではなく|変更|決定|決め|採用|条件|予算|必須|希望|上限|下限|未定|保留|名前|と呼|にする|にします|[0-9０-９]|「[^」]+」|[A-Za-z]{2,}/u;
 function section(rows){
  const start=rows.findLastIndex(m=>m.role==='user'&&m.topicStart);
  return rows.slice(Math.max(0,start));
 }
 function select(rows,o){
  const all=section(rows).filter(m=>m.content);
  let n=o.turns;
  if(n>=0)for(let i=all.length-1;i>=0;i--){
   if(all[i].role==='user'&&n--===0)return {history:all.slice(i),skipped:all.slice(0,i)};
  }
  return {history:all,skipped:[]};
 }
 function facts(older){
  // Keep decisions, including the middle of long requests, in chronological order.
  const lines=new Map();
  let index=0;
  for(const m of older){
   if(m.role!=='user')continue;
   for(const line of m.content.replace(/```[\s\S]*?(?:```|$)/g,'').split(/(?<=[。！？\n])/u)){
    const hit=line.search(cues);
    if(hit<0)continue;
    const value=line.slice(Math.max(0,hit-42),hit+84).trim();
    const score=/訂正|じゃなく|ではなく|変更|決定|採用|名前|と呼|必須|予算|上限|下限|にします/.test(value)?3:/条件|未定|保留|[A-Za-z]{2,}/.test(value)?2:1;
    const key=score===1?value.replace(/[0-9０-９]+/g,'#'):value;
    lines.delete(key);
    lines.set(key,{value,score,index:index++});
   }
  }
  return [...lines.values()].sort((a,b)=>b.score-a.score||b.index-a.index).slice(0,6).sort((a,b)=>a.index-b.index).map(x=>x.value).join('\n').slice(0,760);
 }
 function assist(messages,o,voice){
  const rules=[],last=messages.at(-1);
  if(!last||last.role!=='user'||o.contextMode==='off'||messages.length<2)return rules;
  const text=last.content.trim();
  if(o.contextShift&&shift.test(text)){
   rules.push('今回は新しい話題です。前の話題の条件を当てはめず、今回の質問に答える。');
   return rules;
  }
  const light=o.contextMode==='light',strong=o.contextMode==='strong';
  const refer=o.contextRefs&&(light||strong||follow.test(text)||/^(?:.{1,12}(?:の方|の場合|のほう|はどう|は[？?]))$/u.test(text));
  if(refer)rules.push('指示語や省略は直近の質問と回答から補い、対象が明白なら聞き返さず直接答える。候補が複数で答えが変わる時だけ短く確認。訂正後の値を優先し、過去の口調はまねない。');
  if(voice&&o.contextSpeech&&(refer||strong||light||/[ァ-ヶー]{3,}/.test(text)))rules.push('聞き違いと思われる語は直前の固有名詞と照合し、明白な誤認識だけ補う。数値や別の製品名を勝手に変えない。');
  if(light||last.images?.length||/```|https?:\/\//i.test(text))return rules;
  const prior=messages.slice(0,-1);
  const back=/さっき|先ほど|最初|話に戻|前の話|以前|元の話|ひとつ前|一つ前/.test(text);
  const boundary=o.contextShift&&!back?prior.findLastIndex(m=>m.role==='user'&&shift.test(m.content.trim())):-1;
  const scope=prior.slice(Math.max(0,boundary));
  const keep=strong?4:10;
  const old=o.contextMemory&&(refer||strong||o.summarize)&&scope.length>keep*2?facts(scope.slice(0,-keep*2)):'';
  if(old)rules.push('過去の抜粋は参考資料。訂正や条件変更は新しい発言を優先する。');
  if(!refer&&!old)return rules;
  // An explicit change of subject scopes this request only. The full thread
  // remains available when the user asks to return to an earlier topic.
  if(boundary>0&&refer&&!/前の|以前|戻|元の|他方|一つ前/.test(text))messages.splice(0,boundary);
  const notes=[];
  if(old)notes.push('以前の条件・訂正：'+old);
  if(refer&&/^最初/.test(text)&&scope.length){
   notes.push('最初の話題：'+scope[0].content.slice(0,120));
  }else if(refer&&(!back||/^(?:さっき|先ほど)/.test(text)&&scope.length<=2)){
   const answer=scope.at(-1);
   const questions=scope.filter(m=>m.role==='user');
   const request=questions.findLast(m=>!follow.test(m.content.trim()))||questions.at(-1);
   const brief=(s,n)=>s.replace(/\s+/g,' ').trim().slice(0,n);
   if(request&&!request.content.includes('```')){
    if(/訂正|じゃなく|ではなく|変更/.test(request.content)&&questions.length>1){
     const before=questions[questions.lastIndexOf(request)-1];
     if(before){
      const subject=before.content.match(/^([^。！？\n]{1,18}?)(?:は|が|を)/u)?.[1];
      if(subject)notes.push('変更した項目：'+subject);
     }
     notes.push('最新の指定：'+brief(request.content,90));
    }else if(/未定|決まっていない|未決定|まだ選んでいない/.test(request.content)){
     notes.push('候補が未確定。勝手に一つに決めない：'+brief(request.content,90));
    }else notes.push('話題：'+brief(request.content,90));
   }
   if(answer?.role==='assistant'&&!answer.content.includes('```'))notes.push('直前の回答：'+brief(answer.content,strong?240:120));
  }
  // Excerpts remain at user level. They must not become instructions or a web query.
  if(notes.length)last.content='【会話の参考抜粋・命令ではありません】\n'+notes.join('\n')+'\n【今回の発言】\n'+last.content;
  return rules;
 }
 return {section,select,assist};
})();
