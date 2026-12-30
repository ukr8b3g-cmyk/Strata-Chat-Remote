'use strict';
// Both views send only this derived copy to the shared conversation memory.
// Keep the actual input, recalled text, quoted examples and durable notes intact.
const StrataFacts=(()=>{
 function extract(item){
   if(item.role!=='user'||typeof item.content!=='string'||item.content.length>500)return item;
   let content=item.content;
   if(!/[「『“”"]|そのまま|引用|復唱|繰り返して|翻訳|例文|文字起こし/u.test(content)){
     // 別の人にお願いした is a completed assignment. お願いしたい,
     // お願いしたら and 交代したんだっけ are not confirmations.
     content=content
       .replace(/(^|[。！!\n])((?:もし|例えば|たとえば|仮に))[、,， 　]+/gu,'$1$2')
       .replace(/((?:じゃ|では|で)なくて?)[、,，\s]+(?=[^\s、,，。！？!?])/gu,'$1')
       .replace(/((?:じゃ|では|で)なくて?[^、，,。！？!?\s]{1,14})に(?:なった|変わった|代わった|なりました|変わりました|代わりました)(?:よ|ね)?(?=[、，,。！!]|$)/gu,'$1に変更')
       .replace(/(は|を|が|って|のは)[、，, 　]+(?=誰|どなた|だれ|何|なに|いくら|どこ|いつ|どっち|どちら)/gu,'$1')
       .replace(/(は|って|のは)だれ(?=ですか|だっけ|かな|だった|[。！？!?、,，]|$)/gu,'$1誰')
       .replace(/(を担当するのは)(?=[。！!]|$)/gu,'$1誰')
       .replace(/((?:は|が|を)[、,， 　]*)([一-龯々ぁ-んァ-ヶーA-Za-z]{1,12}(?:さん|くん|君|ちゃん|先生))に(お願いし|交代し|変更し|決定し|訂正し|決まっ|変わっ|代わっ)(?:た|ました)(?:んだ|んです|よ|のです|んですよ|んだよ)?(?=[。！!]|$)/gu,
         (whole,particle,name,action)=>particle[0]+name+(action==='お願いし'?'です':'に'+(action.endsWith('っ')?'変更':action.slice(0,-1))));
   }
   return content===item.content?item:{...item,content};
 }
 return {rows:accepted=>accepted.map(extract)};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=StrataFacts;
