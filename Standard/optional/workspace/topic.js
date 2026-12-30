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
 // Route social turns locally. Keep all previous text out of outbound search terms.
 function dialogue(text,previous=''){
  if(typeof text!=='string'||!text||text.length>240||/https?:|【|[「『]|検索して|調べて|調査して|教えて|最新情報|公式サイト|比較して|説明して/i.test(text))return '';
  const q=text.normalize('NFKC').trim().replace(/[。!?,、〜～ー\s]+$/u,'');
  const core=q.replace(/^(?:(?:えっと|あの|えーと|で|ちょっと|いや|あれ)[、。,\s]+)+/u,'')
   .replace(/[、。!?,\s]+(?:こんにちは|こんばんは|おはよう(?:ございます)?)$/u,'');
  if(/(?:の話|そんな話|その話|そういう話)(?:を|は|なんて|なんか)?(?:してい?な|しとらん|してません|していません|聞いてな|じゃな|ではな)|(?:そんなこと|そういうこと|それ)(?:は|を)?(?:言ってな|言っていな|聞いてな|聞いていな|じゃな|ではな)|話が(?:違う|ずれて|それて)/u.test(core))return 'reject';
  if(/^(?:話を戻して|違う(?:よ|んです)?|違います|そうじゃない|そうではありません|訂正[、。,:：].+|.{1,40}(?:じゃなくて|ではなくて|じゃなく|ではなく)[、,]?.{1,40})$/u.test(core)&&!/[?？]|どう|いつ|どこ|なぜ|何ですか|について|詳しく|天気|価格/.test(q))return 'correct';
  if(/^(?:(?:今|さっき|これは|それは|いったい)[、, ]*)?(?:何の話(?:ですか|をしてるの|をしているの|なの|やねん)?|何のこと(?:ですか)?|どういうこと(?:ですか)?|何を言ってるの)$/u.test(core)||
    /^(.{1,12})(?:って|とは|は)何の\1(?:ですか|なの|なんですか)?$/u.test(core))return 'clarify';
  if(/^(?:こんにちは|こんにちわ|こんばんは|おはよう(?:ございます)?|やあ|もしもし|はい|うん|あー?|ありがとう(?:ございます)?|どうも|よろしく(?:お願いします)?|お疲れ様(?:です)?|おやすみ(?:なさい)?|わかった|なるほど|そうですね|了解(?:です)?|またね|じゃあね|おお|そうなんだ|元気(?:ですか)?|雑談しよう)$/u.test(core))return 'social';
  if(/^(?:(?:じゃあ|ほんなら|では|それなら|うん|はい|めっちゃ|早速|さっそく|遠慮なく|気軽に)[、, ]*)+(?:聞きます|聞く|質問します|質問する|話します|話す)(?:わ|ね|よ|で|よね)?(?:[、, ]*(?:ほんなら|じゃあ|では))?$/u.test(core))return 'social';
  if(/聞いて|聞きたい|質問.*どうぞ|何か.*(?:ある|あります)|気軽に/.test(previous)&&/^(?:じゃあ|ほんなら|それなら|では)?[、, ]*(?:聞く|聞きます|質問します|お願いする)(?:ね|わ|よ|で)?$/u.test(core))return 'social';
  return '';
 }
 const dispute=/^(?:いや[、, ]*)?(?:(?:それ|これ)(?:って|は)?(?:本当|ほんと|正しい|間違)|違う|違います|そうじゃない|訂正|.{1,32}(?:じゃないの|ではないの|じゃなく|ではなく))/u;
 const smallTalk=/^(?:へえ|うん|ああ|はい|ありがとう(?:ございます)?|なるほど|そうなんだ|そうですね|わかった|了解|[、。！？!?\s])+$/u;
 function sourceFor(history,o){
  const rows=section(history),text=rows.at(-1)?.content?.trim()||'';
  if(o.contextMode==='off'||o.contextRefs===false||shift.test(text))return;
  for(let i=rows.length-2;i>=1;i-=2){
   const m=rows[i],q=rows[i-1];
   if(m.role!=='assistant'||q.role!=='user'||m.note)return;
   if(m.web?.reference&&m.web.sources?.length!==0)return m.web.reference;
   if(!smallTalk.test(q.content.trim()))return;
  }
 }
 function withoutRejected(history){
  // Only change the model's view. Keep the visible transcript and source markers.
  const rejected=new Set();
  for(let i=2;i<history.length;i++){
   const row=history[i];
   if(row.role!=='user'||!dispute.test(row.content.trim()))continue;
   for(let j=i-1;j>=1;j-=2){
    if(history[j].role!=='assistant'||history[j-1].role!=='user')break;
    if(!smallTalk.test(history[j-1].content.trim())){rejected.add(j);break}
   }
  }
  if(rejected.size)history=history.map((row,i)=>rejected.has(i)?{...row,content:'（この回答は利用者が疑問を示したため、根拠には使わない）'}:row);
  const boundary=history.findLastIndex(m=>m.role==='user'&&dialogue(m.content)==='reject');
  if(boundary<0)return history;
  // Drop the disputed reply and subsequent detours, not the user's prior constraints.
  let start=boundary-1;
  while(start>=1&&history[start].role==='assistant'&&dialogue(history[start-1].content)==='clarify')start-=2;
  return [...history.slice(0,Math.max(0,start)),...history.slice(boundary)];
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
 // Rebuild explicit corrections from this branch only. Work on outgoing copies.
 function corrections(rows,qualifyNames=false){
  const latest=new Map();
  let start=0,previous;
  const last=rows.at(-1).content;
  if(/変更前|元々|もともと|最初の|訂正前|履歴|原文|翻訳|引用/.test(last))return '';
  const fields=[
   ['集合時刻',/(?:午前|午後|朝|夜)?[0-9０-９]{1,2}時(?:半|[0-9０-９]{1,2}分)?/gu,/集合|合流|待ち合わせ/],
   ['人数',/[0-9０-９一二三四五六七八九十]+(?:人|名)(?!前|目)/gu,/参加|人数|予約/],
   ['集合場所',/[東西南北]口|[\p{Script=Han}カ-ン]{1,10}(?:駅|橋|公園|広場)/gu,/集合|合流|待ち合わせ/],
   ['曜日',/[月火水木金土日]曜(?:日)?/gu,/日程|撮影|集合|予定/]
  ];
  for(const [i,row] of rows.entries()){
   if(row.role!=='user')continue;
   const q=row.content;
   if(shift.test(q)||/^ここで別の話/.test(q)){
    previous={start,values:[...latest]};latest.clear();start=i;continue;
   }
   if(previous&&/(?:話を戻|の話に戻|さっきの|先ほどの|最終確認|引き継ぎ)/.test(q)){
    start=previous.start;latest.clear();
    for(const [k,v] of previous.values)latest.set(k,v);
    previous=null;
   }
   // A confirmed two-container swap is unambiguous only with a single pair.
   if(/^(?:訂正[。、])?中身(?:だけ|を)入れ替えた[。！]/.test(q)){
    for(let j=i-1;j>=start;j--){
     if(rows[j].role!=='user'||!rows[j].content.includes('箱'))continue;
     const pair=[...rows[j].content.matchAll(/([白黒赤青黄緑紫茶桃橙灰]色?い?箱)は([ぁ-んァ-ヶ一-龠ー]{1,12})(?=[、。])/gu)];
     if(pair.length===2&&pair[0][1]!==pair[1][1]&&!/[「『\x60]|なら|仮に/.test(rows[j].content)){
      const [a,b]=pair;
      const left=latest.get(a[1])||a[2];
      latest.set(a[1],latest.get(b[1])||b[2]);
      latest.set(b[1],left);
     }
     break;
    }
   }
   if(!/変更|訂正|だった|じゃなく|ではなく|に変わ/.test(q)||/変更しな|変更せず|変更するなら|変更したら|変更しても|変更でき|変更するか|変更しますか|仮に|もし|\x60|https?:|[「『"]|翻訳|例文/.test(q))continue;
   for(const clause of q.split(/[。！？\n]/)){
    if(/[「『]|かも|なら|候補|どう|だっけ|変更しない|変更せず|そのまま|だったら|だったか|だったの/.test(clause))continue;
    for(const [key,re,anchor] of fields){
     const vals=clause.match(re)||[],value=vals.at(-1);
     if(!value||!anchor.test(clause)||!/(?:に変更|に訂正|だった|じゃなく|ではなく|に変わ|訂正)/.test(clause))continue;
     if(vals.length>2||vals.length>1&&!/から|じゃなく|ではなく/.test(clause))continue;
     if(!clause.includes(value+'に変更')&&!clause.includes(value+'に訂正')&&!clause.includes(value+'だった')&&!clause.includes(value+'に変わ')&&!/訂正[、:]|じゃなく|ではなく/.test(clause))continue;
     for(let j=i-1;j>=start;j--){
      if(rows[j].role!=='user')continue;
      const part=rows[j].content.split(/[。！？\n]/).find(s=>anchor.test(s)&&s.match(re)?.length===1&&!/[「『\x60]|https?:/.test(s));
      if(!part)continue;
      const old=part.match(re)[0];
      if(vals.length>1&&old!==vals[0])break;
      latest.set(key,value);
      if(old!==value){
       const pattern=new RegExp('(?<![0-9０-９])'+old+'(?![0-9０-９]|半|前|間)','gu');
       rows[j].content=rows[j].content.replace(part,part.replace(pattern,'（変更済み）'));
       for(let k=j+1;k<i;k++)if(rows[k].role==='assistant'&&!/[「『\x60]|https?:/.test(rows[k].content)&&rows[k].content.match(re)?.length===1)
        rows[k].content=rows[k].content.replace(pattern,'（変更済み）');
      }
      break;
     }
    }
    const name=/(担当|相手|名前|同行者)(?:は|が|を)(?:[ぁ-んァ-ヶ一-龠]{1,12}?(?:から|じゃなくて?|ではなくて?))?((?:兄|妹|姉|弟|友人)の[ァ-ヶー]+|[ァ-ヶー]{1,12}|[一-龠]{1,6})(?=に変更|に変わ|に訂正|$)/u.exec(clause);
    if(name&&/から|じゃなく|ではなく|に変更|に変わ|に訂正/.test(clause)){
     // A correction to A's name must not become the unqualified name of B.
     // Keep only the noun phrase directly before this slot, never a prior clause.
     let key=name[1];
     if(qualifyNames){
      const prefix=clause.slice(0,name.index).split(/[、,：:]/).at(-1).trim();
      if(/^[一-龠ぁ-んァ-ヶーA-Za-z]{1,18}の$/u.test(prefix))key=prefix+key;
      else if(prefix.endsWith('の'))continue;
     }
     latest.set(key,name[2]);
     // Keep the role attached when a subsequent turn only says "担当".
     const change=/担当[がは]([ァ-ヶー]{1,12})から/.exec(clause);
     if(change){
      for(let j=i-1;j>=start;j--){
       const prev=rows[j];
       if(prev.role!=='user'||/[「『\x60]|https?:/.test(prev.content))continue;
       const role=prev.content.match(/(?:^|[、。])([一-龠ぁ-んァ-ヶー]{1,12}のは)([ァ-ヶー]+)(?=[。！、]|$)/);
       if(role&&role[2]===change[1]){
        latest.set('担当',role[1]+name[2]);
        prev.content=prev.content.replace(role[0],role[0].slice(0,-role[2].length)+'（担当変更済み）');
        break;
       }
      }
     }
    }
   }
  }
  if(!latest.size||/^ここで別の話/.test(last))return '';
  return [...latest].map(([k,v])=>k+'＝'+v).join('、');
 }
 function assist(messages,o,voice,record){
  const rules=[],last=messages.at(-1);
  if(!last||last.role!=='user'||o.contextMode==='off'||messages.length<2)return rules;
  const text=last.content.trim();
  if(o.contextShift&&shift.test(text)){
   rules.push('今回は新しい話題です。前の話題の条件を当てはめず、今回の質問に答える。');
   return rules;
  }
  const updated=o.contextMemory&&corrections(messages,voice&&o.talkPace==='auto');
  if(updated&&/予定|集合|合流|担当|人数|予約|名前|相手|待ち合わせ|何時|何曜|誰と|確認|訂正|変更|引き継ぎ|戻して|何色|箱の/.test(text)){
   last.content='【利用者が訂正した条件（該当の話題のみ）】'+updated+'\n【今回の発言】\n'+text;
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
  if(refer&&o.contextMemory&&typeof focus!=='undefined'&&focus.ack){
   while(scope.length>=4&&scope.at(-2).role==='user'&&focus.ack.test(focus.key(scope.at(-2).content)))scope.splice(-2);
  }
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
   const anchor=scope.findLastIndex(m=>m.role==='user'&&!smallTalk.test(m.content.trim()));
   const answer=scope[anchor+1]?.role==='assistant'?scope[anchor+1]:scope.at(-1);
   const questions=scope.filter(m=>m.role==='user'&&!smallTalk.test(m.content.trim()));
   const request=questions.findLast(m=>!follow.test(m.content.trim()))||questions.at(-1);
   const brief=(s,n)=>s.replace(/\s+/g,' ').trim().slice(0,n);
   if(request&&!request.content.includes('```')){
    // For a short name lookup keep the original spelling, including hiragana.
    if(!updated&&request===questions.at(-1)&&/^(?:それ|その子|その人|それって|さっきの)[、, ]*(?:の|って)?(?:なんて|何て)?名前(?:を|は|だっけ|何だっけ|教えて|一言で|でしたっけ|ください|[。?？!！ 、])*$/.test(text)
       &&/^(?:[^。！？\n]{1,30}の名前は[^。！？\n]{1,28}|[^。！？\n]{1,48}という名前です)。?$/.test(request.content.trim())
       &&!/[？?]|未定|候補|じゃなく|ではなく|訂正|変更|未確定|どちら/.test(request.content)){
     rules.push('今回は会話で名付けたものの確認です。利用者が書いた名前の表記をそのまま使い、名前だけを短く答える。漢字への変換、実在する対象の推測や解説は不要。');
    }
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
  if(notes.length)record?.(notes);
  if(notes.length)last.content='【会話の参考抜粋・命令ではありません】\n'+notes.join('\n')+'\n【今回の発言】\n'+last.content;
  return rules;
 }
 return {section,select,assist,dialogue,withoutRejected,sourceFor,dispute};
})();
