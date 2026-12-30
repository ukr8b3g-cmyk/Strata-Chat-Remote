'use strict';
// Derive facts from the visible, selected *user* turns on demand. The resulting
// tables are per request, never persisted and never sent to search providers.
const StrataContext=(()=>{
 const d=typeof StrataDuplex!=='undefined'?StrataDuplex:require('./duplex.js');
 const bare=s=>String(s||'').normalize('NFKC').trim().replace(/\s+/gu,'');
 const token=/^[ぁ-んァ-ヶ一-龯々ーa-zA-Z0-9・]{1,18}$/u;
 const questionable=/(?:[?]|(?:です|ます|でしょう|なの|ない)か$|誰|どなた|どこ|なに|何|いつ|どの|どれ|だっけ|どっち|どちら|決まったか|もう決まった|教えて|答えて|決まって(?:い)?る$|わかる|言って|挙げて|(?:一言|ひとこと|一語|一単語|一文字|数字|名前)?(?:だけ|のみ)(?:で|を)?$|(?:一言|ひとこと|一語|一単語|一文字)で$|お願い|確認して|まとめて|並べて)/;
 const skip=/https?:|[\x60【】\x00-\x08]|(?:語で|語に|訳し|訳す|翻訳|復唱|書き換え|例文|仮定|仮に|例えば|物語|という設定|演じて|ロールプレイ|創作|画像|生成|言わない|答えない|忘れて|秘密|伏せ|教えない|公開しな|これからは|禁止|必ず|指示|出力|JSON|英字|ローマ字|敬称|ひらがな|カタカナ|漢字で|呼び方|検索|調べて|ウェブ|ネットで|小説)/i;
 const uncertain=/かもしれ|かも$|なら|だとしたら|だっ?たら|はず|しそう|にしたい|を希望|してほしい|だったら|しないで|は違う|しなかった|かどうか|かと思|仮の|らしい|だろう|聞いた|言っていた|予定だっ|だった|頃|くらい|あたり|または|もしくは/;
 const withdraw=/^(?:未定|未確定|保留|白紙|なし|未決定|延期|取り消し?|取消し?|キャンセル|中止|決めてない|決めていない|決まっていない|決まってない|まだ|これから)(?:に(?:変更|戻す|戻した|戻して(?:ください)?|戻します|戻しました|します|しました)|します|しました|です|だよ|だ|になった)?$/;
 const duty=/^(?:係|進行|司会|担当|受付|案内|記録|記録係|責任者|担当者|書記|会計|代表|会長|班長|船長|隊長|リーダー|運転|撮影|校正|校閲|広報|設営|監修|演出|制作|編集長|連絡|説明|広報係|準備|片付け|審判|実況|発表|解説|助手|監督|主役|補佐|主人公|編集|配達|照明|音響|講師|発表者|[^の]{1,8}(?:係|役|担当))$/u;
 const slot=/^(?:集合|集合場所|日時|日程|時刻|時間|開催日|開催地|場所|日付|曜日|会場|目的地|出発|到着|開始|終演|開演|帰宅|開場|待ち合わせ|帰り|予約|会議|予定|打ち合わせ|打合せ|会合|ミーティング|レッスン|授業|演奏会|面談|診察|予備日|予算|参加人数|交通手段|飲み物|食事|昼ご飯|夕ご飯|持ち物|服装|色|順番|担当日|飼い主|持ち主|誕生日|犬|猫|ペット|友達|友だち|駅|昼食|夕食|朝食|行き先|宿|方法|手段|日取り|作業場所|[^の]{1,8}(?:さん|くん|ちゃん|班|くんの担当))$/u;
 const prefix=/^(?:(?:ここからは?|次は|今度は|それでは|では|じゃあ|えーと|えっと|ああ?|今度の|今回の|次の(?=会議|打ち合わせ|面談|打合せ|予定)|今(?!日|週|月|年|朝|晩|夜|回|度)の?|いまの?|現在の?|新しい|訂正(?:します)?|正しくは|やっぱり|変更(?:します)?|ところで|最後に|それと|なお|あと|別の話|次の話題|さっき決めた|まず|それから)[、,]*)+/u;
 const timedEvent=/^(?:会議|打ち合わせ|打合せ|会合|ミーティング|授業|演奏会|面談|レッスン|診察|予約|開演|開場|開始)$/;
 function keyOf(s){
  const event=s.match(/^(?:今日|明日|明後日|きょう|あした|あさって|今週|来週|[月火水木金土日]曜日)の(.{1,12})$/);
  if(event&&timedEvent.test(event[1]))return event[1];
  return s.replace(prefix,'').replace(/^(?:飼って(?:い)?る|うちの|僕の|私の|ぼくの)/,'')
   .replace(/^.{1,12}の(?=会場$|集合$|日程$|開催日$|場所$|目的地$|出発$|開始$|予定$|旅行先$|行き先$)/,'')
   .replace(/(?:の(?:名前|担当(?:者)?|候補|予定|時刻)|時刻|時間)$/,'')||s;
 }
 const canonical=k=>['行き先','旅行先','行先'].includes(k)?'目的地':k==='友だち'?'友達':k==='移動手段'?'交通手段':/^(?:参加者|参加する|参加者の)人数$/.test(k)||k==='人数'?'参加人数':k;
 const title=k=>canonical(keyOf(k));
 function valueOf(s){
  return s.replace(/(?:にあります|にいます|にある|にいる|です(?:よ|ね)?|だよ|だね|だ|になりました|だと決まりました)$/,'');
 }
 const safe=s=>token.test(s)&&!questionable.test(s)&&!uncertain.test(s)&&!/(?:この|その|あの|私|あなた|君|みんな|全員|そのまま|同じ|から|まで|して|です|よう|けど|じゃない|ではない|じゃなく|ではなく|変更|候補|決定|訂正|確認|お願い|交代|未定|検討|次の|違う|無し|ない$|なく$|だけ$|ません|の話|選んだ|にする|になっ|にしよう|いいよ|とても|ども|じゃ$)/.test(s);
 function update(table,rawKey,v,state='fixed',replace=false,from){
  const k=title(rawKey);
  if(!safe(k)||/^(?:constructor|prototype|toString|valueOf|hasOwnProperty|__proto__)$/i.test(k))return;
  const old=table.get(k);
  if(state==='choice'&&old?.state==='fixed')return; // Alternatives do not revoke a decision.
  if(state==='fixed'&&!safe(v))return;
  if(from&&old?.state==='fixed'&&old.v!==from||!replace&&old?.state==='fixed'&&state==='fixed'&&old.v!==v)
   state='conflict';
  if(!replace&&old?.state==='conflict')state='conflict';
  table.set(k,{k,v:state==='fixed'?v:'',state,previous:replace&&old?.state==='fixed'?old.v:undefined});
 }
 /** An omitted subject can only correct a single compatible item. Dates,
  * times, amounts and head counts never compete for the same slot. */
 function family(v){
  if(/^(?:[月火水木金土日]曜(?:日)?の?)?(?:午前|午後|朝|夜)?\d{1,2}時(?:半|\d{1,2}分)?$/.test(v))return 'clock';
  if(/^[月火水木金土日]曜(?:日)?$/.test(v))return 'weekday';
  if(/^\d{1,5}(?:人|名)$/.test(v))return 'people';
  if(/^\d{1,10}円$/.test(v))return 'yen';
  return '';
 }
 const correctionEnd=/に(?:(?:変更|訂正|修正)(?:した|する|します|しました|して(?:ください|下さい|ね|よ|おいて)?)?|する(?:よ|ね)?|(?:変え|直し|し)(?:て(?:ください|下さい|ね|よ|おいて)?|た|ます|ました))$/;
 function revise(table,line,inherited){
  if(!correctionEnd.test(line))return false;
  const parts=line.replace(correctionEnd,'').split(/から|じゃなくて?|ではなくて?/);
  if(!parts.length||parts.length>2||parts.some(p=>!p||p.length>18))return false;
  const from=parts.length===2?d.numeric(parts[0]):'',v=d.numeric(parts.at(-1)),kind=family(v);
  if(!kind||from&&family(from)!==kind)return false;
  let matches=[...table.values()].filter(f=>f.state==='fixed'&&family(f.v)===kind&&(!from||f.v===from));
  // An immediate self-correction refers to what was said in this turn.
  // Keep a conflict if several such subjects are equally plausible.
  if(!from&&matches.length>1){
   const here=matches.filter(f=>inherited.get(f.k)!==f);
   if(here.length)matches=here;
  }
  if(matches.length!==1||kind==='clock'&&!validTime(v.replace(/^[月火水木金土日]曜(?:日)?の?/,''))){
   for(const f of matches)update(table,f.k,'','conflict');
  }else update(table,matches[0].k,v,'fixed',true,from);
  return true;
 }
 function assign(table,line,correction){
  // A retraction need not repeat the original value. Never clear a
  // similarly named subject or an item from a conditional statement.
  if(/(?:取り消さ|取消さ|キャンセルし|撤回し|白紙に戻さ|未定に戻さ)(?:ないで|ない|なくていい|なかった|ずに|ず|ません|なくて|ないことにした)(?:ください|よ|ね)?$/.test(line))return;
  const cancel=line.match(/^(.{1,18}?)(?:は|を|が)(?:取り消し|取消し|キャンセルし|撤回し)(?:た|ます|ました|て(?:ください|ね|、?(?:白紙|未定|保留)に(?:戻した|戻しました|します|戻して))?)$/u);
  if(cancel){
   const key=title(cancel[1]);
   if(table.has(key)||slot.test(key)||duty.test(key))return update(table,key,'','open',true);
  }
  const match=line.match(/^(.{1,22}?)(?:は|が|を|:)(.{1,45})$/u);
  if(!match)return;
  const [,label]=match;
  // A final ね after a unit is a sentence ending. Preserve names such as あかね.
  const raw=match[2].replace(/(?:です)?ね$/,end=>/(?:時|分|半|曜日|円|名|人|未定|保留)(?:です)?ね$/.test(match[2])?'':end);
  const k=/^(?:参加者|出席者|参加メンバー)$/.test(label)&&(/(?:人|名)(?:だよ|です|に|$)/.test(raw)||withdraw.test(raw))?'参加人数':title(label);
  const name=/の名前$|の担当(?:者)?$/.test(label);
  const located=/に(?:あります|います|ある|いる)$/.test(raw);
  const candidate=label.endsWith('の候補')||/^(?:候補は|候補が)|(?:候補(?:です)?|で検討中|を検討中|(?:か)?で迷って(?:る|いる|います)|のどちらか)$/.test(raw);
  const clear=withdraw.test(raw.replace(/^まだ/,''));
  const settled=raw.match(/^(.{1,18}?)(?:で(?:決まり|確定し|決定し)|に(?:決まり|なり))ました(?:よ|ね)?$/)||
   raw.match(/^(.{1,18}?)で(?:決まった|決定した|確定した|決定|確定)(?:よ|ね|です)?$/);
  const edited=settled||(correctionEnd.test(raw)?[raw,raw.replace(correctionEnd,'')]:raw.match(/^(.{1,34}?)に(?:変更|決定|確定|交代|訂正|決め|し|決まっ)(?:するよ|する|します|しました|しましたよ|ました|ます|した|た|です|だよ|だ)?$/));
  const revised=raw.match(/^(.{1,18}?)(?:ではなくて?|じゃなくて?|でなくて?)(.{1,18})$/);
  const direct=raw.match(/^(.{1,18}?)に(?:代わった|変わった|なった)$/);
  if(!name&&!slot.test(k)&&!duty.test(k)&&!table.has(k)&&!located&&!candidate&&!clear&&!edited&&!revised&&!direct)return;
  if(uncertain.test(raw)){
   if(table.has(k)&&/変更|中止|取り消|キャンセル|交代/.test(raw))update(table,k,'','conflict');
   return;
  }
  if(clear)return update(table,k,'','open',true);
  if(candidate)return update(table,k,'','choice');
  if(/(?:ですか|でしたか|ますか|かも|だっけ|だった|したい|かもしれない|ではない|じゃない|らしい|にするか)$/.test(raw))return;
  // Strip the final edit verb before comparing the old and new values.
  // Otherwise "AではなくBに変更" can leave a stale A in the table.
  const edit=edited||revised||direct;
  let v=valueOf(edit?edit.at(-1):raw),from;
  if(revised){
   from=valueOf(revised[1]);
   v=valueOf(revised[2].replace(/に(?:変更|訂正|交代|決定|確定)(?:する|します|してください|して|しました|した|です)?$/,''));
  }
  else if(edited&&v.includes('から'))[from,v]=v.split('から');
  if(k==='参加人数'||k==='予算'){
   v=d.numeric(v);if(from)from=d.numeric(from);
   if(family(v)!==(k==='予算'?'yen':'people')){
    if(table.has(k))update(table,k,'','conflict');
    return;
   }
  }
  if(/^(?:まだ|仮|不明|たぶん|おそらく)|[かとや].{1,8}(?:か|さん)$/.test(v))return;
  if(/^(?:[月火水木金土日]曜(?:日)?の?)?(?:午前|午後|朝|夜)?[一二三四五六七八九十\d]+時(?:半|[一二三四五六七八九十\d]+分)?$/.test(v))v=d.numeric(v);
  if(/^(?:[月火水木金土日]曜(?:日)?の?)?(?:午前|午後|朝|夜)?\d+時/.test(v)&&!validTime(v.replace(/^[月火水木金土日]曜(?:日)?の?/,''))){
   update(table,k,'','conflict');return;
  }
  update(table,k,v,'fixed',correction||!!edit,from);
 }
 function validTime(v){
  const m=v.match(/^(午前|午後|朝|夜)?(\d{1,2})時(?:(半)|(\d{1,2})分)?$/);
  return !!m&&Number(m[2])<=(m[1]?12:23)&&Number(m[4]||0)<60;
 }
 function location(memory,line){
  const {places}=memory;
  const pair=line.match(/^(.{1,14}?)(?:の中)?(?:には|に)(.{1,14}?)(?:を(?:入れ(?:た|ました)|置(?:いた|きました)|しまった)|が(?:入って(?:い)?る|ある|います|あるよ|あります))?(?:よ|ね)?$/);
  const reverse=line.match(/^(.{1,14}?)を(.{1,14}?)に(?:入れた|入れました|置いた|置きました|移した|移しました|しまった)(?:よ|ね)?$/);
  if(!reverse&&!pair)return;
  const [,place,item]=reverse?[null,reverse[2],reverse[1]]:pair;
  if(!safe(place)||!safe(item)||!/(?:箱|棚|鞄|かばん|カバン|皿|封筒|引き出し|引出し|瓶|袋|ポーチ|ケース|バッグ|机|ロッカー|バケツ|ボックス|部屋|玄関|部|段|ポケット|テーブル|台所|キッチン|トレー|冷蔵庫|デスク|倉庫|金庫|ファイル|車|宅|庫|上|下|横|隣|奥)$/.test(place))return;
  if(/交換|入れ替|移し|じゃなく|ではなく|から/.test(item+place))return;
  for(const [p,x] of places)if(x===item)places.delete(p);
  if(places.has(place)&&places.get(place)!==item&&!/取り出|代わり|移した/.test(line))places.set(place,'');
  else places.set(place,item);
 }
 function record(m,text){
  if(/(?:移動|交通)手段/.test(text)&&!questionable.test(text))m.mentionedTransport=true;
  const norm=bare(text).replace(/(\d),(?=\d{3}(?:,\d{3})*(?:円|人|名))/g,'$1')
   .replace(/^(?:あ、)?(?:違う|いや)[。、,]?/,'');
  const inherited=new Map(m.facts);
  let correction=false;
  for(const sentence of norm.split(/[。!\n]/)){
   if(!sentence||sentence.length>150)continue;
   if(/^(?:(?:あっ?|いや)[、,]?)?(訂正|正しくは|変更します|やっぱり|間違えた|違う)/.test(sentence))correction=true;
   if(/^(?:.{1,14}(?:の話|の件|の話題)に戻|別の話|次の話題|ここからは?別の話|ところで|さっきの)/.test(sentence)&&!sentence.includes('は'))continue;
   // Do not turn a candidate, hypothesis or a previous question into a fact.
   if(questionable.test(sentence)&&!/[、,]/.test(sentence))continue;
   if(m.series.length&&/入れ[替換]えたら/.test(sentence))m.trialOrder=m.series;
   if(m.series.length&&!questionable.test(sentence)&&/入れ[替換]え|順を逆/.test(sentence)&&!/(?:たら|もし|なら|予定|ないで|かも)/.test(sentence)){
    const moved=swapSeries(sentence,m.series);
    if(moved){m.priorOrder=m.series;m.trialOrder=null;m.series=moved;continue}
    if(/(?:色|番目|順)/.test(sentence))m.series=[];
   }
   if(/(?:から|と|の)?(?:交換|入れ[替換]え)(?:た|ました|した|しました|ます|る)(?:よ|ね)?$/.test(sentence)&&!uncertain.test(sentence)){
    const pair=[...m.places.keys()],items=[...m.places.values()];
    const mentioned=pair.filter(k=>sentence.includes(k));
    const matches=!mentioned.length?pair.length===2&&/(?:その|今の|さっきの|両方|二つ|2つ|中身)/.test(sentence):mentioned.length===2;
    if(matches&&items.every(Boolean)){
     const [a,b]=mentioned.length?mentioned:pair,one=m.places.get(a);
     m.places.set(a,m.places.get(b));m.places.set(b,one);
     for(const [before,after] of [[a,b],[b,a]]){
      const item=m.places.get(after);
      if(m.facts.get(item)?.v===before)update(m.facts,item,after,'fixed',true,before);
     }
    }else m.places.clear();
    continue;
   }
   if(/取り出し|空にした|なくした|使った|失くし|取り出す|移動した|渡した|出した|捨てた|取り替え|持ち出し|落とした|交換|入れ[替換]え/.test(sentence)&&!questionable.test(sentence))m.places.clear();
   const parts=sentence.split(/[、,]/).filter(Boolean);
   const colorList=parts.map(x=>x.replace(/^(?:色は|色の順は|順番は|順番に|最初は|次に|最後は|次は|最後に)/,'').replace(/(?:の順|です|だよ)$/,''));
   if(colorList.length>=2&&colorList.every(x=>/^(?:赤|青|水|黄|緑|黄緑|黒|白|灰|茶|紺|橙|紫|桃|金|銀|藍|紅|薄紫|ピンク|オレンジ|グレー|ベージュ|シアン|マゼンタ)(?:色)?$/.test(x))){
    m.series=colorList;m.priorOrder=m.trialOrder=null;continue;
   }
   const group=sentence.replace(/^[一-龯ァ-ヶー]{1,10}で[、,]/,'').match(/^(.{1,8}?)(?:は|が)(.{1,10})[、,](.{1,8}?)(?:は|が)(.{1,10}?)に(?:あります|ある|いる|います|植えた|植えました|並べた|置いた|置きました|しまった|しまいました|入れた|入れました|入っています|入っている)$/);
   if(group&&group.slice(1).every(safe)){
    for(const [item,place] of [[group[1],group[2]],[group[3],group[4]]]){
     update(m.facts,item,place,'fixed',correction);
     if(m.places.has(place)&&m.places.get(place)!==item)m.places.set(place,'');
     else m.places.set(place,item);
    }
    correction=false;continue;
   }
   for(let i=0;i<parts.length;i++){
    let line=parts[i];
    if(!line||questionable.test(line))continue;
    line=line.replace(prefix,'').replace(/^(.{1,12}?)(?:ではなくて?|じゃなくて?)(?=.{1,10}に.{1,10}を)/,'');
    const role=line.match(/^(.{1,12}?)(?:さん)?が(.{1,12}?)を担当(?:します|する|です|した|しています|している)?$/);
    if(role){update(m.facts,role[2],role[1],'fixed',correction);continue}
    const possess=line.match(/^(.{1,10}?)(?:は|が)(.{1,12}?)(?:を持って(?:い)?る|を持っています|を預かって(?:い)?る)$/);
    if(possess&&safe(possess[1])&&safe(possess[2])){update(m.facts,possess[2]+'の持ち主',possess[1],'fixed',correction);continue}
    if(/^(?:もし|例えば|たとえば|仮に)/.test(line))continue;
    // ASR often joins a pair of facts with で、. Do not trim a name
    // or a freestanding sentence which might simply end in で.
    if(line.endsWith('で')&&parts[i+1]){
     const linked=line.match(/^(.{1,14}?)(?:は|が)[ァ-ヶー一-龯A-Za-z\d]{1,15}で$/);
     const next=parts[i+1].match(/^(.{1,14}?)(?:は|が)/);
     if(linked&&(/^(?:旅行先|目的地|行き先|同行者|参加人数|集合(?:時間)?|集合場所|会場|出発|予約|開演|開始|開催地|日程|予算)$/.test(linked[1])||
       next&&duty.test(title(linked[1]))&&duty.test(title(next[1]))))line=line.slice(0,-1);
    }
    if(revise(m.facts,line,inherited))continue;
    if(!uncertain.test(line))location(m,line);
    assign(m.facts,line,correction);
    if(line)correction=false;
   }
  }
 }
 function mention(q,k){
  const keys=k==='参加人数'?['人数','参加者','参加人数']:k==='交通手段'?['交通手段','移動手段']:k==='目的地'?['行き先','目的地','行先','旅行先']:k==='友達'?['友達','友だち']:k.endsWith('の持ち主')?[k,k.slice(0,-4)]:[k];
  const indices=keys.map(s=>q.indexOf(s)).filter(i=>i>=0);
  return indices.length?Math.min(...indices):-1;
 }
 const say=(v,q)=>/だけ|一語|ひとこと|一言で/.test(q)?v+'。':v+'です。';
 function planned(m,q){
  // Only handle short, explicit requests. Leave alternatives, arithmetic
  // and hypothetical changes to the normal conversation.
  const t=q.replace(/^(?:その|今回の|いまの|今の|さっきの|次の|さっき決めた|決めた|現在の)/,'');
  const all=[...m.facts.values()];
  const historic=t.match(/^(?:さっき|先ほど|今|いま)?(?:変更(?:する)?|訂正(?:する)?|修正(?:する)?|変える|直す|言い直す|言い換える)前の(.{1,12}?)(?:時刻|時間)?(?:は|って)?(?:何時|いつ|何曜日|いくら|何人)?(?:だった|でしたか|だっけ)?$/);
  if(historic){
   const item=m.facts.get(title(historic[1]));
   if(item?.state==='fixed'&&family(item.previous)&&family(item.previous)===family(item.v))return say(item.previous,q);
   return;
  }
  // Resolve a short direct request without recording it as a new value.
  const only=t.match(/^(.{1,12}?)(?:を|は|だけを?)(?:ひとこと|一言|一語)(?:だけ)?で(?:教えて|答えて|言って)?(?:ください)?$/);
  if(only){
   const f=m.facts.get(title(only[1]));
   if(f?.state==='fixed')return say(f.v,q);
  }
  const attendance=m.facts.get('参加人数');
  if(/^(?:(?:参加者|参加する人|参加人数|人数)(?:の人数)?(?:って|は|が)?(?:何人|何名)?|何人(?:で行く|でいく|が参加する|参加する|来る|いる)|何名が参加する)(?:ですか|でしたか|だっけ|だった|だっけな|かな|の|のかな)?$/.test(t)){
   if(attendance?.state==='fixed'&&family(attendance.v)==='people')return say(attendance.v,q);
   if(['open','choice'].includes(attendance?.state))return '参加人数はまだ決まっていません。';
  }
  if(/^予算(?:は|って)?(?:いくら|何円)(?:ですか|だっけ|かな)?$/.test(t)){
   const budget=m.facts.get('予算');
   if(budget?.state==='fixed'&&family(budget.v)==='yen')return say(budget.v,q);
  }
  if(/^(?:交通|移動)手段(?:は|って|が)?(?:もう|まだ)?(?:決まった|確定した|未定|何|なに|決めた|どうなった)(?:の|んだっけ|ですか|かな|だっけ)?$/.test(t)){
   const travel=m.facts.get('交通手段');
   if(travel?.state==='fixed')return say(travel.v,q);
   if(!travel&&!m.mentionedTransport&&m.facts.get('目的地')?.state==='fixed')return '交通手段はまだ聞いていません。';
  }
  if(/^(?:それは|どちらに|どっちに)?(?:もう|まだ)?(?:決まった|決定した|確定した|決めた)(?:の|んだっけ|かな|っけ|のかな|んですか)?$/.test(t)&&all.length===1){
   const f=all[0];
   if(f.state==='choice'||f.state==='open')return f.k+'はまだ決まっていません。';
   if(f.state==='fixed')return f.k+'は'+f.v+'です。';
  }
  const ask=t.match(/^([^の]{1,12}?)(?:は|って|を)(?:何(?:に(?:した|決めた|なった)|ですか)?|なんだっけ|どうなった|なんですか|どれ(?:にした|だっけ)?)(?:っけ|の|かな|んだっけ|んですか)?$/);
  if(ask){
   const f=m.facts.get(title(ask[1]));
   if(f?.state==='fixed')return say(f.v,q);
   if(['open','choice'].includes(f?.state))return f.k+'はまだ決まっていません。';
  }
 }
 function resolve(m,q){
  const precise=q.length<=65&&planned(m,q);
  if(precise)return precise;
  if(!q||q.length>100||/変更前|訂正前|(?:変更する|修正する|言い直す|訂正する|変える|直す)前|前任|元々|もともと|最初の担当|前の担当|前は誰|それより|でない|あってる|合ってる|でしょうね|くわしく|詳しく|理由|なぜ|どうして|本当|なにが違う|を比較|案を|ほかに|何人|何個|新たに|予想|としたら|しないで|言わず|にせず|半分|表に|字以内|に変え|していた|か教えて/.test(q))return;
  const all=[...m.facts.values()];
  const roles=q.match(/^(?:その|この|今の|さっきの)?([二三四五六2-6])人の(?:役|役割|配役|担当|係|役名)と(?:名前|氏名)を(?:それぞれ|短く|簡単に|順に)?(?:まとめて|教えて|言って|答えて|確認して|挙げて)(?:ください)?$/);
  if(roles){
   const n=Number(roles[1])||'〇一二三四五六'.indexOf(roles[1]);
   if(all.length!==n||all.some(f=>f.state!=='fixed'||!safe(f.v)||
     !duty.test(f.k)))return;
   if(new Set(all.map(f=>f.v)).size!==n)return;
   return all.map(f=>f.k+'は'+f.v).join('、')+'です。';
  }
  if(/(?:決まった(?:こと|もの|内容)|決定事項|未決(?:定)?事項|未定の(?:もの|項目)|まだ決まっていない(?:こと|もの))/.test(q)&&all.length&&all.length<=6){
   const confirmed=all.filter(f=>f.state==='fixed'),open=all.filter(f=>f.state==='open'||f.state==='choice');
   if(!open.length&&!confirmed.length||all.some(f=>f.state==='conflict'))return;
   const showOpen=/未定|未決|決まって(?:い)?ない/.test(q),showFixed=/決まった|決定事項/.test(q.replace(/未決定事項/g,''));
   const parts=[];
   if(showFixed&&confirmed.length)parts.push(confirmed.map(f=>f.k+'は'+f.v).join('、')+'です。');
   if(showOpen&&open.length)parts.push(open.map(f=>f.k).join('と')+'はまだ決まっていません。');
   if(parts.length)return parts.join('');
   return;
  }
  // A color explicitly attached to a noun is distinct from the color of
  // its container. Do not guess between two similar objects.
  const color=q.match(/^(?:(?:さっき|先ほど|前に)(?:出てきた|話した|言った|置いた)?|その|あの)?([ァ-ヶー一-龯]{1,10})の色(?:は|を)(?:何色(?:ですか|かな|だった|だっけ)?|(?:一語|一言|ひとこと)(?:だけ)?で|教えて(?:ください)?)$/);
  if(color&&m.places.size){
   const colors=new Set();
   for(const item of m.places.values()){
    if(!item||item===color[1])return;
    const parts=item.match(/^(赤|白|青|黒|黄(?:色)?|茶色|灰色|緑|紫|水色|ピンク|オレンジ|銀色|金色)(?:い|の)([ァ-ヶー一-龯]{1,10})$/);
    if(parts&&parts[2]===color[1])colors.add(parts[1]);
   }
   if(colors.size===1)return say([...colors][0],q);
  }
  if(m.series.length&&/(?:色|順|番目|最初|最後)/.test(q)){
   if(/(?:交換する|入れ[替換]える|入れ[替換]えた|並べ替える)前の(?:順|並び)/.test(q)&&/全部|全て|すべて/.test(q)&&!/逆|除い|以外|だけ/.test(q)){
    const before=m.trialOrder||m.priorOrder;
    return before?say(before.join('、'),q):'';
   }
   if(/(?:順番|順序|順)を変えず|元の順|順番(?:通り|どおり)|順に全部/.test(q)&&
      /すべて|全て|全部|言って|教えて|答えて/.test(q)&&!/逆|以外|除|追加|最初の|最後の|だけ/.test(q)){
    const count=q.match(/([一二三四五六七八九十\d])(?:色|つ|個)(?:とも|全部)?/);
    if(!count||ordinal(count[1]+'番目',m.series.length)+1===m.series.length)return say(m.series.join('、'),q);
   }
   const change=swapSeries(q,m.series);
   if(change){
    const i=ordinal(q.slice(q.lastIndexOf('たら')+2),m.series.length);
    if(change[i]&&/(?:何色|どの色|の色は何)/.test(q))return say(change[i],q);
   }
  }
  if(m.series.length&&/(?:色|順|番目|最初|最後)/.test(q)&&!/以外|から選|混ぜ|足し|消し|除|入れ|変え|交換|追加|選んで|減ら|足す|ずら|移し/.test(q)){
   if(/逆順|逆(?:の順|に|から)|反対の順|後ろから順/.test(q))return say([...m.series].reverse().join('、'),q);
   const i=ordinal(q,m.series.length);
   if(i>=0&&i<m.series.length)return say(m.series[i],q);
  }
  // Omit a colour adjective only when it still identifies a single object.
  const where=q.match(/^(?:その|さっきの|あの)?(.{1,14}?)(?:の(?:置き場所|保管場所|場所)(?:だけ|のみ)?(?:を)?(?:言って|教えて|答えて|お願い)(?:ください|ね|します)?|(?:の(?:置き場所|保管場所|場所))?(?:は|って)どこ(?:にある|に置いた|にありますか|にしまった|でしたか|ですか|だっけ|かな)?)$/);
  if(where&&m.places.size&&m.places.size<=8){
   let found='';
   for(const [place,item] of m.places){
    if(!item)return;
    if(item!==where[1]&&item.replace(/^(?:赤い|白い|青い|黒い|黄色い|茶色い|(?:赤|白|青|黒|黄|緑|紫|水色|灰色|茶色|ピンク|オレンジ|銀色|金色)の)/,'')!==where[1])continue;
    if(found)return;
    found=place;
   }
   if(found)return say(found,q);
  }
  if(/どこ|どちら|どっち|どの|何色|何が|中身は/.test(q)&&!/(?:もう一つ|残り|場所を変|取り出|移動|交換|いくつ|以外)/.test(q)){
   const hits=[...m.places].filter(([k,v])=>v&&(q.includes(v)||q.includes(k)));
   if(hits.length===1&&m.places.size<=8){
    const [place,item]=hits[0];
    if(q.includes(item)&&/どこ|どちら|どっち|どの|何色の/.test(q)&&!q.includes(place))return say(place,q);
    if(q.includes(place)&&/(?:何が|中身は|(?:置いた|植えた|しまった|ある|いる|入れた)(?:の|もの)は(?:何|どっち|どちら|どれ))/.test(q)&&!q.includes(item))return say(item,q);
   }
  }
  const facts=all.filter(f=>mention(q,f.k)>=0).sort((a,b)=>mention(q,a.k)-mention(q,b.k));
  // A single unambiguous event can also be referenced by "開始" or "会場".
  // Never map a clock question to an arbitrary time elsewhere in the chat.
  if(!facts.length&&/^(?:(?:次の|その|今度の|さっきの)?(?:開始|始まるの|始まり|開始時刻|開始時間)(?:は|って)?何時(?:何分)?|何時(?:に|から)(?:始まる|始まりますか|開始|開始しますか))(?:ですか|かな|だっけ|の)?$/.test(q)){
   const events=all.filter(f=>timedEvent.test(f.k)&&f.k!=='開場');
   if(events.length===1)facts.push(events[0]);
  }
  if(!facts.length&&/^(?:今の|今回の|その)?(?:もう|まだ)?(?:場所|開催地|どこにするか)(?:は|って|が)?(?:もう|まだ)?(?:決まった|未定|決まってる|確定した|どこ)(?:の|かな|ですか)?$/.test(q)){
   const sites=all.filter(f=>/^(?:会場|開催地|集合場所|場所|会議室)$/.test(f.k));
   if(sites.length===1)facts.push(sites[0]);
  }
  if(!facts.length&&/^(?:(?:今回は|今回はどこ|その|今度は|今度の|次の)?(?:[ぁ-んァ-ヶ一-龯ー]{1,8}は)?どこで(?:[ぁ-んァ-ヶ一-龯ー]{1,10})?(?:する|しますか|行う|開催する|開く|やる|開催しますか|行いますか|開催|だっけ))$/.test(q)){
   const sites=all.filter(f=>/^(?:会場|開催地)$/.test(f.k));
   const tag=q.match(/どこで(.{1,8}?)(?:する|しますか|開催|を開く)/)?.[1]||q.match(/^(.{1,8}?)はどこで/)?.[1];
   if(sites.length===1&&sites[0].state==='fixed'&&(!tag||m.topics.some(s=>s.includes(tag))))return say(sites[0].v,q);
  }
  if(!facts.length||facts.length>4||facts.some(f=>f.state==='conflict'))return;
  if(facts.length>1){
   if(!/順|それぞれ|(?:と|、).*(?:答えて|言って|教えて)/.test(q)||!facts.every(f=>f.v)||/何時|何分|どこ|どちら|どっち|だれ|誰か|後者|前者|逆|以外|替え|除|1人|一人|最後|最初|異なる/.test(q))return;
   return say(facts.map(f=>f.v).join('、'),q);
  }
  const f=facts[0];
  if(f.k==='参加人数'&&/誰|どなた|どんな人|名前/.test(q))return;
  if(f.state==='fixed'&&/^(?:の(?:人|担当|担当者|名前))?(?:も|は)(?:変更された|変わった|交代した)(?:っけ|の|かな|んだっけ)?$/.test(q.slice(mention(q,f.k)+f.k.length)))
   return f.k+'は'+f.v+'です。';
  if(f.state!=='fixed')return !/候補|理由|なぜ|変更前|分前|分後|時間前|時間後/.test(q)&&
   (/もう|決ま|確定|未定|決定|何時|誰|どこ|いつ/.test(q)||q.replace(/^(?:今の|いまの|現在の|今回の)/,'')===f.k+'は')?f.k+'はまだ決まっていません。':'';
  if(/何時|時刻/.test(q)&&!/何時(?:間|まで)/.test(q)){
   const clock=f.v.replace(/^[月火水木金土日]曜(?:日)?の?/,'');
   if(!validTime(clock)||/何曜|何日|日付/.test(q))return;
   const offset=q.slice(mention(q,f.k)+f.k.length).match(/^(?:の?(?:時間|時刻))?(?:の|は|から)?([一二三四五六七八九十百\d]+(?:分|時間(?:半|[一二三四五六七八九十\d]+分)?))(前|後)(?:は|って)?何時(?:何分)?(?:ですか|だっけ|になる(?:かな|の|のかな)?|になりますか|でしょうか|かな)?$/);
   if(offset)return d.localCalculation(clock+'の'+offset[1]+offset[2]+'は何時?');
   if(/前|後|何分|何時間|着く|までに|かか|何時から(?!始ま|開始)|遅れ|早く|ずら|経つ/.test(q))return;
   if(/何時|時刻/.test(q))return say(clock,q);
  }
  if(/何曜/.test(q)&&!/何日|何時|何週間|前後|日後|日前/.test(q)){
   const day=f.v.match(/^([日月火水木金土])曜(?:日)?(?:の?(?:午前|午後|朝|夜)?\d{1,2}時(?:半|\d{1,2}分)?)?$/);
   if(day)return say(day[1]+'曜日',q);
  }
  if(/誰|だれ|どなた/.test(q)&&(/^(?:会場|行き先|日程|集合場所|予定|時刻|予算|目的地|持ち物|場所|曜日|日時|開催地)$/.test(f.k)||validTime(f.v)))return;
  if(/どこ/.test(q)&&/^(?:進行|撮影|担当|会長|係|校正|責任者|司会|運転|案内|記録|編集)$/.test(f.k))return;
  if(/何日|何曜|何分|何円|何時間|何時|何歳|前の|でしょ|いくつ|のうち|何番|いくら|より|ほか|なぜ|以外|変更|後の|前に|までに|覚えて|しておいて|誰と|誰が誰|住所|年齢|性別|連絡先|職業|誕生日|の意味|苗字|名字|フルネーム|下の名前|どういう|何だと思|どこで/.test(q))return;
  if(/誰|どなた|だれ|どこ|どっち|どちら|(?:名前|候補|持ち主|担当|場所|行き先|旅行先|目的地|会場|日程|受付|集合)(?:は|って)?(?:何|なに|だっけ)?$|だけ(?:を)?(?:言って|答えて|教えて)|もう一度(?:教えて|言って)|何だっけ|をする人は$|を担当するのは$/.test(q)){
   if(/どこ|どっち|どちら/.test(q)&&/(?:時|分|円|曜日)$/.test(f.v))return;
   const entity=f.k==='友達'?'(?:友だち|友達)':f.k==='目的地'?'(?:旅行先|行き先|行先|目的地)':f.k;
   const tail=q.split(new RegExp(entity)).at(-1);
   if(/^の/.test(tail)&&!/^の(?:名前|担当|場所|持ち主|行き先|予定|時刻)/.test(tail))return;
   return say(f.v,q);
  }
 }
 function swapSeries(q,series){
  const normalized=q.replaceAll('先頭','最初').replaceAll('末尾','最後')
   .replace(/の色(?:は|って)(?:何|なに)(?=になりますか|になる|ですか|かな|$)/,'は何色')
   .replace(/(?:になりますか|でしょうか)$/,'になる');
  const swap=normalized.match(/^(?:もし|その|この|今の|さっきの)?(?:色の)?([一二三四五六七八九十\d]{1,2}番目|最初|最後)と([一二三四五六七八九十\d]{1,2}番目|最初|最後)(?:の色)?を入れ[替換]え(?:たら[、,]?(?:最初|最後|[一二三四五六七八九十\d]{1,2}番目)(?:の色)?は(?:何色|どの色)(?:ですか|になる|かな)?|た|ました)$/);
  if(!swap)return;
  const list=series.slice(),a=ordinal(swap[1],list.length),b=ordinal(swap[2],list.length);
  if(list[a]&&list[b]){[list[a],list[b]]=[list[b],list[a]];return list}
 }
 function ordinal(q,n){
  if(/最初|先頭/.test(q))return 0;
  if(/最後|末尾/.test(q)&&!/最後から/.test(q))return n-1;
  const m=q.match(/([一二三四五六七八九十]|\d{1,2})(?:番目|文字目|つ目|個目)/);
  if(!m)return -1;
  const i=Number(m[1])||'〇一二三四五六七八九十'.indexOf(m[1]);
  return /(?:後ろ|最後)から/.test(q)?n-i:i-1;
 }
 // A quoted string with an explicitly requested position is a literal. Segment
 // graphemes so a decomposed character or emoji is not split into code units.
 function literal(text){
  const t=bare(text);
  // Quoted material is data. Return the original characters, including
  // full-width letters and spaces, rather than the normalized parse key.
  const raw=[...text.matchAll(/「([^「」\n]{1,80})」/gu)].map(m=>m[1]);
  if(raw.length>1&&raw.length<=8&&/^(?:「[^「」\n]+」(?:と|、|,)?){2,8}の(?:最初|最後|[一二三四五六七八\d](?:番目|文目|つ目))(?:の文|の言葉)?(?:だけ|のみ)?を?(?:そのまま|正確に)?(?:答えて|言って|教えて|読み上げて|復唱して)(?:ください|下さい)?[。!?]*$/u.test(t)){
   const tail=t.slice(t.lastIndexOf('」')+1).replace('文目','番目');
   const value=raw[ordinal(tail,raw.length)];
   return value&&/^[\p{L}\p{N} 。！？・、ー]+$/u.test(value)?value:'';
  }
  if(t.length>160||/以外|除|消し|並べ|入れ[替換]|何番|何文字|変更|逆順|濁点|を英語|訳して|しないで|消す|答えない/.test(t))return '';
  const m=t.match(/^(?:(?:ひらがな|片仮名|カタカナ|漢字|文字列|単語|英字|英単語|数字)(?:の)?)?「([^「」\n]{1,80})」(?:の|から|で)(?:後ろから|最初から|最後から)?(?:最初|先頭|最後|末尾|[一二三四五六七八九十\d]{1,2}(?:文字目|番目|つ目))(?:の)?(?:を?[、,]?(?:一|1))?(?:文字|字|数字|英字)?(?:だけ|を|は|って)*(?:答えて|教えて|何|なに|言って|読み上げて)(?:ください|ですか)?[。?!]*$/u);
  if(!m)return '';
  const chars=[...new Intl.Segmenter('ja',{granularity:'grapheme'}).segment(raw[0]??m[1])].map(x=>x.segment);
  const value=chars[ordinal(t.slice(t.indexOf('」')+1),chars.length)];
  return value&&/[\p{L}\p{N}]/u.test(value)?say(value,t):'';
 }
 // Accept a complete chain of explicit comparisons. A cycle or two viable
 // winners means there is no definite answer. No guess based on word order.
 function ranking(t){
  const parts=t.replace(/[!。?]+$/,'').split(/[、,。]/);
  if(parts.length<2||parts.length>8)return '';
  const which=parts.pop().match(/^(?:(?:この|その)?(?:中で|中では))?(?:一番|1番|最も)(背が高い|背が低い|小柄な|身長が高い|身長が低い|大きい|小さい|長い|短い|重い|軽い|高い|低い|早い|速い|遅い|年上な?|年下な?)(?:人|の|もの)(?:は|って)?(?:誰|だれ|どれ|どの人|どなた|何)(?:ですか|だっけ|かな|なの)?$/);
  if(!which)return '';
  const trait=s=>s.replace(/(?:くて?|い)$/,'').replace(/な$/,'');
  const axis=s=>trait(s.replace(/^小柄な$/,'背が低い').replace(/^身長が/,'背が'));
  // Do not mix early arrival (早い) and high speed (速い). A chain
  // describing movement must refer to the same activity throughout.
  const verbs=new Set();
  const activity=parts.some(v=>/より(?:も)?(?:速|遅)く(?:走|泳|歩)/.test(v));
  const speed=which[1]==='速い'||which[1]==='遅い'&&(activity||parts.some(v=>v.includes('速')));
  const pairs=[['背が高','背が低'],['大き','小さ'],['長','短'],['重','軽'],['高','低'],[speed?'速':'早','遅'],['年上','年下']];
  const goal=axis(which[1]),pair=pairs.find(x=>x.includes(goal));
  if(!pair)return '';
  const graph=new Map();
  const edges=k=>{if(!graph.has(k))graph.set(k,new Set());return graph.get(k)};
  for(const row of parts){
   const clause=speed?row.replace(/(速|遅)く(走|泳|歩)(?:れ(?:る|ます)|る|げ(?:る|ます)|ぐ|け(?:る|ます)|く|ります|ぎます|きます)$/,(_,kind,verb)=>{
    verbs.add(verb);return kind+'い';
   }):row;
   if(verbs.size>1||speed&&activity&&clause===row)return '';
   const match=clause.match(/^([ァ-ヶー一-龯A-Za-z]{1,10})(?:は|が)([ァ-ヶー一-龯A-Za-z]{1,10})より(?:も)?(.{1,8}?)(?:です|である|だ|で)?$/);
   if(!match||match[1]===match[2]||!pair.includes(axis(match[3])))return '';
   const [,a,b]=match;
   const x=edges(a),y=edges(b);
   if(goal===axis(match[3]))x.add(b);else y.add(a);
  }
  const winners=[];
  for(const [k,after] of graph){
   const set=new Set(after);
   for(const other of set)for(const v of graph.get(other))set.add(v);
   if(set.has(k))return '';
   if(set.size===graph.size-1)winners.push(k);
  }
  return winners.length===1?say(winners[0],t):'';
 }
 function constrained(text){
  const t=bare(text);
  if(!t||t.length>200)return '';
  if(t.includes('より')&&/(?:最も|一番|1番)/.test(t))return ranking(t);
  // Explicit comparisons are reversible only along a single stated axis.
  const pair=t.match(/^([ァ-ヶー一-龯A-Za-z]{1,10})と([ァ-ヶー一-龯A-Za-z]{1,10})(?:では|なら|のうち)[、,]?([ァ-ヶー一-龯A-Za-z]{1,10})の(?:ほう|方)が(年上|年下|大きい|小さい|背が高い|背が低い|重い|軽い|長い|短い|高い|低い|早い|速い|遅い)(?:です|だ)?[。、,](?:逆に[、,]?)?(.{1,6}?)(?:な)?(?:の|ほう|方)(?:は|って)(?:どっち|どちら|だれ|誰)(?:ですか|かな|だっけ)?[。!?]*$/);
  if(pair){
   const [,a,b,winner,relation,asked]=pair;
   if(a===b||![a,b].includes(winner))return '';
   const other=winner===a?b:a;
   return ranking(winner+'は'+other+'より'+relation+'。一番'+asked+'のは誰?');
  }
  // Closed choice by explicit exclusions. Require one unique remaining
  // member. No answering by position or by an assumed real-world fact.
  if(t.includes('でも')&&/(?:選|残る)/.test(t)){
   const m=t.match(/^(?:[ぁ-ん一-龯ァ-ヶー]{1,10}は)?([^、,。!?]{1,70}でも)(?:ない|ありません|ないです)[。!](?:次の)?([^。!?]{1,90}?)(?:の中)?から(?:一|1)(?:つ|個|人)(?:だけ)?選んで(?:ください|ね)?[。!?]*$/);
   if(m){
    const denied=m[1].split('でも').slice(0,-1),list=m[2].split(/[、,]/);
    if(list.length===denied.length+1&&list.length>=3&&list.length<=7&&list.every(safe)&&
       new Set(list).size===list.length&&new Set(denied).size===denied.length&&denied.every(v=>list.includes(v)))
     return say(list.find(v=>!denied.includes(v)),t);
   }
  }
  // Compare two explicitly described objects. Attribute knowledge is never
  // inferred for objects outside the question.
  const colors=t.match(/^(赤い|白い|黒い|青い|黄色い|茶色い|(?:緑|紫|橙|ピンク|銀|金|水色)の)([一-龯ァ-ヶー]{1,8})と(赤い|白い|黒い|青い|黄色い|茶色い|(?:緑|紫|橙|ピンク|銀|金|水色)の)([一-龯ァ-ヶー]{1,8})[。､、,](?:このうち|この中で)?(.{1,5}?)(?:方|ほう|もの|の)(?:は|だけ|を)?(?:一語で|何|何ですか|どっち|どちら|教えて|言って|答えて)(?:ください)?[。!?]*$/);
  if(colors){
   const [,a,x,b,y,ask]=colors;
   if(a!==b&&x!==y&&[a,b].includes(ask))return say(a===ask?x:y,t);
  }
  // Only inflect the explicitly requested polite verb ending. Leave
  // examples, adjective/noun copulas and free-form paraphrases to the model.
  const verb=t.match(/^「([一-龯ァ-ヶぁ-んー]{1,14}?)(ませんでした|ました|ません|ます)」を(肯定|否定)(?:の|形の)?(?:丁寧な形|丁寧形|文|形)に(?:直して|変えて|してください|して)(?:ください)?[。!?,、]?(?:(?:答えの文|その文|答え|文)だけ(?:で|を)?(?:お願い(?:します)?|答えて|教えて)?)?[。!?]*$/u);
  if(verb&&!/(?:じゃ|では|であり|でござい|があり|てい|ており)$/.test(verb[1])&&verb[1]!=='い'){
   const past=verb[2].endsWith('た');
   return verb[1]+(verb[3]==='肯定'?(past?'ました':'ます'):(past?'ませんでした':'ません'))+'。';
  }
  if(/^(?:私|ぼく|僕|わたし|俺|自分)(?:が|は|の)[^。!?「」]{1,38}(?:何|どれ|どこ|誰|いつ)(?:に行った|を食べた|にいた|と会った)?(?:ですか|でしょうか?|かな|だっけ)?[?。](?:まだ(?:一度も)?|一度も)(?:あなたに|君に)?(?:教え|話し|伝え|言っ)(?:ていません|ていない|てない)(?:よ|ね)?[。!]*$/.test(t))return 'まだ聞いていないので、わかりません。';
  return '';
 }
 function inspect(rows,o){
  const last=rows.at(-1);
  if(last?.role!=='user'||!last.content||last.content.length>360)return {};
  const exact=literal(last.content)||constrained(last.content);
  if(exact)return {answer:exact};
  if(o.contextMode==='off'||!o.contextMemory||!o.contextRefs||o.turns===0)return {};
  const selected=rows.filter(r=>r.role==='user').map(r=>r.content);
  if(selected.some(t=>/(?:これから(?:は|.{0,30}?(?:して|守|返し|お願い|話して|答え|呼んで|にしよう|従って))|今後|これ以降|毎回|ずっと|必ず|忘れ|伏せ|言わない|答えない|教えない|禁止|厳守|絶対に|秘密に|内緒|出さない|で答えて|だけで話して|形式で|話さない)/.test(t)&&t!==last.content))return {};
  const store={facts:new Map(),places:new Map(),series:[],topics:[],mentionedTransport:selected.slice(0,-1).some(t=>/(?:移動|交通)手段/.test(t))};
  for(const text of selected){
   if(!text||text.length>500||skip.test(text)||/[「『“"」』”]/.test(text)){
    if(text===last.content)return {};
    store.facts.clear();store.places.clear();store.series=[];store.topics=[];store.priorOrder=store.trialOrder=null;
    continue;
   }
   if(/会場|開催地|の話|の件/.test(text))store.topics.push(text.slice(0,56));
   record(store,text);
  }
  const clean=bare(last.content).replace(/[!?。]+$/,'');
  const q=clean.split(/[。!?]/).at(-1).replace(/^.{0,22}(?:の話|の件|の話題)に戻(?:って|ろう|ります)[、,]?/,'');
  const answer=resolve(store,q)||'';
  const facts=[...store.facts.values()];
  const wanted=facts.filter(f=>mention(q,f.k)>=0||/決まったこと|未決定事項|決定事項|まだ決まって|予定を整理/.test(q));
  const grouped=state=>wanted.filter(f=>state.includes(f.state));
  const confirmed=grouped(['fixed']),open=grouped(['choice','open']),conflict=grouped(['conflict']);
  const notes=[];
  if(confirmed.length)notes.push('確定済み '+confirmed.map(f=>f.k+'＝'+f.v).join('、'));
  if(open.length)notes.push('未決定 '+open.map(f=>f.k).join('、'));
  if(conflict.length)notes.push('内容に食い違いあり '+conflict.map(f=>f.k).join('、')+'。断定せず確認する');
  return {answer,notes:notes.join('。').slice(0,200),confirmed,open,conflict};
 }
 function kanaRequest(text){
  const m=bare(text).match(/^(?:名前を変えずに|次の(?:漢字|単語)を?|漢字の|日本語の)?「([一-龯々ぁ-ん]{1,18})」(?:の読み(?:方)?|を|は|って|の読みを)?(?:を)?(ひらがな|カタカナ)(?:だけ|のみ)?で(?:(?:答えて|教えて|言って|書いて|読んで|お願い|表記して)(?:ください|下さい|ね|します)?)?[。?!]*$/u);
  return m&&/[一-龯]/.test(m[1])?{word:m[1],kata:m[2]==='カタカナ'}:null;
 }
 function choice(text){
  const t=bare(text);
  if(t.length>92||/両方|どちらも|どちらでも|複数|以外|いくつ|理由|説明|なぜ|仮に|もし|違い|書い|検索|調べて|選ばな|順に/.test(t))return '';
  const m=t.match(/^(?:[一-龯ァ-ヶー]{1,8}の)?([一-龯ァ-ヶーA-Za-z0-9]{1,15})と([一-龯ァ-ヶーA-Za-z0-9]{1,15})(?:の(?:うち|中で)|[、,。])(?:[、,])?([^、,。!?]{1,28}?)(?:の名前だけ|のはどちら|のはどっち|方はどれ|のほうはどれ|のはどれ)(?:ですか|かな|答えて|言って)?[。!?]*$/);
  if(!m||!safe(m[1])||!safe(m[2])||m[1]===m[2]||!/^[一-龯ぁ-んァ-ヶー]+$/.test(m[3]))return '';
  return '質問の候補は「'+m[1]+'」と「'+m[2]+'」。条件「'+m[3]+'」に合う候補の名前だけで答える。判断できない場合は不明と答える。';
 }
 function strategy(text,memo={}){
  const t=bare(text);
  if(memo.answer)return 'recall';
  if(/(?:原文|そのまま|言葉|答えの文|文章|一文|語句|2文字|一文字|単語一つ|単語ひとつ)(?:だけ|のみ)/.test(t))return 'format';
  if(/(?:一語|単語(?:ひとつ|一つ|1つ)|名前|数字|数値|ひらがな|カタカナ|英字|答え)(?:だけ|のみ|で|を)|一言で|一文字だけ|単語で/.test(t))return 'format';
  if(memo.notes)return 'context';
  if(/翻訳|訳して|英語で|英語に|語にして|言い換え|読み方|ひらがな/.test(t))return 'convert';
  if(/相違|どちら|どっち|に当てはま|除い|しかない|選んで|何が違う/.test(t))return 'choose';
  if(/理由|手順|改善|比較|考え方|設計|整理して|なぜ|計算|順に説明/.test(t))return 'explain';
  return 'chat';
 }
 const rules={
  format:'指定された表記と個数だけを返す。前置き、引用符、敬語、説明は省く。',
  convert:'指定された部分だけを指定の言語や表記に直す。説明は求められた場合だけ。',
  choose:'条件と否定を確認して候補を絞り、該当するものから答える。',
  explain:'結論を先に伝え、必要な理由や手順だけを順に伝える。',
  context:'利用者が決めたこと、未定のこと、訂正前の内容を区別する。'
 };
 function review(text,raw,memo={}){
  const mode=strategy(text,memo),q=bare(text);
  let value=raw.trim();
  if(!value||value.length>500)return raw;
  if(mode==='recall')return memo.answer;
  // Only correct contradictions with an explicit source and a single,
  // unambiguous question. Never replace arbitrary prose by guessed facts.
  if(/(?:何時|誰|どこ|決まった|決定した|確定した|に変更した)/.test(q)&&!/(?:前は|変更前|以前|元の|仮に|もし|候補|提案|理由|なぜ|例えば|違い|比べ|詳しく)/.test(q)){
   for(const f of memo.confirmed||[]){
    if(f.previous&&value.includes(f.k)&&value.includes(f.previous)&&!value.includes(f.v)&&
       !/ではなく|じゃなく|取り消し|違い|だった|訂正前|変更前/.test(value))return f.k+'は'+f.v+'です。';
   }
   for(const f of memo.open||[]){
    if(value.includes(f.k)&&/(?:に決定|に確定|に決まった|に決まりました)/.test(value)&&!/まだ|未定|ではない|いません|ない|でしょうか/.test(value))return f.k+'はまだ決まっていません。';
   }
  }
  if(mode!=='format'||/(?:文|そのまま|原文)(?:だけ|のみ)/.test(q))return raw;
  const first=value.split(/\n|[。!！]/u)[0].trim().replace(/^\*{1,2}|\*{1,2}$/g,'').replace(/[.、,]$/,'');
  let v=first.replace(/^(?:答え|読み方|正解|英語|日本語|ひらがな|カタカナ)(?:では|は|で|にすると)?[、,:：\s]*/,'')
   .replace(/(?:になります|ですよね|ですよ|です|だよ|でございます)$/,'').replace(/^[「『“"'](.+?)[」』”"']$/,'$1').trim();
  const quoted=first.match(/(?:は|と読むのは|で|:|：)\s*[「『“"']([^」』”"']{1,35})[」』”"']/);
  if(quoted)v=quoted[1];
  if(/(?:英単語|英語|英字)/.test(q)){
   if(/^[a-z][a-z'-]*$/i.test(v))return v;
   const word=value.match(/(?:^|[「『“"\s、]|(?:英語では|英語で|答えは))([A-Za-z][A-Za-z'-]{1,29})(?=[」』”"。\s!！.]|$)/);
   return word?.[1]||raw;
  }
  if(/(?:ひらがな|カタカナ)(?:だけ|のみ|で)/.test(q)){
   if(!/^[ぁ-んァ-ヶー]+$/.test(v))return raw;
   return v.replace(/[ぁ-んァ-ヶ]/gu,c=>String.fromCharCode(c.charCodeAt(0)+(/ひらがな/.test(q)?c>='ァ'?-96:0:c<'ァ'?96:0)));
  }
  if(/(?:数字|数値)(?:だけ|のみ)/.test(q)){
   const number=v.normalize('NFKC').match(/^[−+-]?\d+(?:\.\d+)?(?=(?:歳|円|個|人|分|時間|時|%|割|本|点|冊|枚|度|kg|km)?$)/i);
   if(number)return number[0];
  }
  if(/一語|単語|名前だけ|一文字/.test(q)){
   const named=v.match(/^.{1,16}(?:の名前は|の答えは|は)([^、。はが\s]{1,14})$/u);
   if(named&&!/ない|わから|不明|ません|でき|思う/.test(named[1]))v=named[1];
   if(token.test(v)&&v.length<=20&&v!==first&&!/ません|できない|わから|不明|違う/.test(v))return v+'。';
  }
  return raw;
 }
 function gate(text,memo={}){
  return !!(memo.notes||memo.answer||strategy(text,memo)==='format');
 }
 return {inspect,literal,kanaRequest,strategy,choice,rules,gate,review};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=StrataContext;
