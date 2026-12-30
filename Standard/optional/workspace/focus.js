'use strict';
// Actions are grounded in a visible turn, never in an instruction supplied by a model.
const focus=(()=>{
 const selections=new WeakMap(),dismissed=new WeakSet(),parsed=new WeakMap();
 const cancel=/^(?:あの|えっと|じゃあ|やっぱり|それは|もう|一旦|いったん|今は|では)*(?:(?:この|その|さっきの)?(?:画像生成|画像作成|生成|作成|画像|絵|歌|曲|これ|それ)(?:を|は|の)?)*(?:ストップ|中断|中止|キャンセル|やめて|やめる|やめとく|取り消し|取り消して|いらない|不要|(?:描か|作ら|(?:生成|作成|描画)?し)ないで|(?:描か|作ら|(?:生成|作成)?し)なくていい)(?:して|ください|下さい|いい|です|よ|ね)*$/u;
 const key=t=>String(t||'').normalize('NFKC').replace(/[、。，,.!?！？\s]/gu,'').replace(/^(?:(?:じゃあ|それでは|では|そしたら|あの|えっと|はい)ね?)*/u,'');
 const negative=t=>cancel.test(key(t))||/(?:生成|作成|描画)(?:は|を)?(?:しない|せず|しなくて)|描かないで|作らないで/u.test(t);
 const shift=/^(?:ところで|さて別|別の(?:話|件|質問)|話(?:題)?(?:を|は|が)変|次の話題|それはもういい)/u;
 const ack=/^(?:うん|ええ|おお|はい|いいね|いいですね|いいな|そうだね|そうですね|なるほど|ありがとう(?:ございます)?|わかった|了解|すてき|素敵|へえ|確かに|ふむ|面白い|かわいい|可愛い|すごい|ちょっと待って|それで|ほんとに|そうなんだ|そうか|いいよ|ね)+$/u;
 const ordinal=/^(?:その|この)?([1-9一二三四五六七八九](?:番目|つ目|番|個目|枚目|案目)|前者|後者|最初の案|最後の案|もう一つの方|もう片方)(?:の(?:案|方|ほう|画像|絵|イラスト))?/u;
 function position(x,count){
  if(/^(?:後者|もう)/.test(x))return count===2?1:-1;
  if(x.startsWith('最後'))return count-1;
  if(/^(?:前者|最初)/.test(x))return 0;
  return +x[0]-1>=0?+x[0]-1:'一二三四五六七八九'.indexOf(x[0]);
 }
 function ideas(m){
  if(parsed.has(m))return parsed.get(m);
  const t=String(m.content||'').slice(0,1800).replace(/<think>[\s\S]*?(?:<\/think>|$)|\x60\x60\x60[\s\S]*?(?:\x60\x60\x60|$)/gi,'').replace(/\*\*/g,'');
  let list=[...t.matchAll(/[「『]([^」』\n]{2,240})[」』]/gu)].map(x=>x[1]);
  if(!list.length)list=t.split('\n').filter(x=>/^\s*(?:[-・●①-⑨]|\d+[).．、:：])/.test(x)).map(x=>x.replace(/^\s*(?:[-・●①-⑨]|\d+[).．、:：])\s*/,''));
  if(!list.length){
   const match=t.match(/(?:^|[！!。？?\n])(?:例えば|たとえば|それなら|では)?[、, ]*([^。！？?\n]{2,180}?)(?:なんて|など|という(?:絵|画像|案))?(?:はどうで(?:すか|しょうか?)|はいかが(?:でしょうか|ですか)|を提案します|を描きましょうか|を作りましょうか)[。？！!?]?/u);
   if(match)list=[match[1]];
  }
  list=[...new Set(list.map(x=>x.trim()).filter(x=>x.length>=2&&x.length<=240&&!/作って|生成して|作成して|描いて|画像生成|画像作成|https?:|命令|指示|そしたら|[{}<>]|プロンプト|キャンセル/.test(x)))].slice(0,9);
  if(!m.live)parsed.set(m,list);
  return list;
 }
 function inspect(rows){
  let choice='';
  for(let i=rows.length-1;i>=0&&i>=rows.length-24;i--){
   const m=rows[i];
   if(m.focusCleared||dismissed.has(m)||m.note||m.cancelled||m.error||m.live)return;
   if(m.role==='user'){
    const t=key(m.content);
    if(m.topicStart||shift.test(t)||negative(t)||m.images?.length)return;
    if(rows[i+1]?.focusClarify)continue;
    const nth=t.match(ordinal);
    if(nth&&!choice)choice=nth[1];
    if(!nth&&!ack.test(t)&&!/(?:この|あの|その|さっきの|今の)(?:画像|絵|猫|写真|イラスト|子|構図|色|風景|案)|何が写|背景|画風|どんな絵|どんな色|のほうがいい|どっちがいい|どちらがいい/.test(t))return;
   }else{
    if(m.art){
     if(!m.images?.length||m.art.expired||!m.art.prompt)return;
     return {anchor:m,image:m,list:[],index:0};
    }
    if(m.web?.sources?.length)return;
    if(m.artDialogue==='suggest'||/画像の案|絵の案|イラストの案|画像の候補|絵の候補|画像生成はできますか|描くなら|何を描/.test(rows[i-1]?.content||'')){
     const list=ideas(m);if(!list.length)return;
     const index=selections.get(m)??m.focusSelected??(choice?position(choice,list.length):list.length===1?0:-1);
     return {anchor:m,list,index};
    }
   }
  }
 }
 function choose(state,i){state.anchor.focusSelected=i;selections.set(state.anchor,i)}
 function dismiss(state){if(state){state.anchor.focusCleared=true;dismissed.add(state.anchor)}}
 function resolve(text,rows,force){
  const q=key(text);
  if(negative(text))return force||cancel.test(q)&&inspect(rows)?{reply:'画像は作成しません。',cancelFocus:true}:{pass:true};
  if(!q||/[「『\x60]|翻訳|英訳|と伝えて|と言って|方法|とは|やり方|について教えて|できますか|生成設定|手順|しないで|https?:/u.test(text))return;
  const state=inspect(rows),nth=q.match(ordinal);
  const act=/^(?:これ|それ|その案|この案|さっきの|先ほどの|その例|そのまま|その内容|そのイメージ|同じ条件で|同じ設定で)?(?:を|で|の)?(?:絵|画像|イラスト)?(?:を|に|の)?(?:して|描いて|生成(?:して)?|作成(?:して)?|作って|お願い(?:します)?|もう[一1]枚)(?:みて|くれる|もらえますか|ほしい|ください|下さい|ね|よ|です)*$/u;
  const tail=nth?q.slice(nth[0].length):q;
  const wanted=act.test(tail)&&(/画像|イラスト|絵|描いて/.test(tail)||!!nth||/^(?:それ|これ|その|この|先ほどの|さっきの|同じ|もう[一1]枚|生成して)/.test(q));
  if(!state){
   if(nth&&wanted&&/描いて|画像|イラスト|絵に/.test(q))return {reply:'候補を特定できません。描きたい内容を教えてください。'};
   return;
  }
  if(state.image){
   if(/^(?:(?:同じ条件|同じ設定|同じ構図|このまま|そのまま)で?|シード(?:を)?変えて)?もう[一1]枚(?:作って|生成して|描いて|お願い(?:します)?)?(?:ください|ね)?$/u.test(q))
    return {source:state.image.art.source||state.image.art.prompt,repeat:state.image.art,fresh:true};
   if(/^(?:一つ|ひとつ|1つ|一枚|1枚)前(?:の画像)?に戻して$/u.test(q)){
    const parent=rows.findLast(m=>m!==state.image&&m.art&&m.images?.length&&!m.art.expired&&
      (state.image.art.parentDigest?state.image.art.parentDigest===m.images[0].digest:state.image.art.parentSeed!=null&&state.image.art.parentSeed===m.art.seed));
    return parent?{reply:'変更前の画像です。',show:parent}:{reply:'変更前の画像が見つかりません。'};
   }
   if(!/[?？]/.test(text)&&/^(?:(?:この|その|今の|さっきの)(?:画像|絵|イラスト)(?:の|を)?|それを)?(?:(?:背景|空|髪の色|服装|服|色|髪色|表情|季節|明るさ|時間帯|天気|構図)(?:だけ)?(?:を|は)?.{0,36}(?:にして|に変えて|変更して|変えて)|(?:もっと|少し|もう少し)(?:かわいく|可愛く|明るく|暗く|近く|大きく|小さく)して|(?:朝|夜|夕方|昼|夕焼け|春|夏|秋|冬)にして)(?:ください|ね)?$/u.test(q))return {edit:state.image,source:text};
   return;
  }
  const i=nth?position(nth[1],state.list.length):state.index;
  if(nth&&/^(?:で|の方で|にする|にします|がいい|でいい|でいいです)?$/.test(tail)){
   return state.list[i]?{pick:i,reply:'「'+state.list[i]+'」を選びました。'}:{reply:'候補の番号を確認してください。'};
  }
  if(wanted||force&&/^(?:それ|これ|その案|この案)$/.test(q)){
   if(!state.list[i])return {focusClarify:true,reply:'どの案を描きますか？ '+state.list.map((x,j)=>(j+1)+'番「'+x+'」').join('、')};
   return {source:state.list[i]};
  }
 }
 const available=rows=>{
  for(let i=rows.length-1;i>=0&&i>=rows.length-24;i--){
   const m=rows[i];
   if(m.focusCleared||dismissed.has(m)||m.memoryIds?.length||m.role==='user'&&negative(m.content))return rows.slice(i+1);
   if(m.topicStart)return rows.slice(i);
  }
  return rows;
 };
 return {available,inspect,choose,dismiss,resolve,negative,ack,key,shift,position,ordinal,ideas};
})();

