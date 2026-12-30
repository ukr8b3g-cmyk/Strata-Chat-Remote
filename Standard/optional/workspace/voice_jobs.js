'use strict';
// Only live requests belong here. A revision has one fetch ticket, one owner,
// and at most one foreground consumer. The list never stores web page contents.
const StrataJobs=(()=>{
 class WorkList {
  #items=new Map();
  #counter=0;
  #completed=0;
  get size(){return this.#items.size}
  items(){return [...this.#items.values()]}
  current(w){return !!w&&this.#items.get(w.number)===w&&!w.controller.signal.aborted}
  begin(payload,prior){
   if(prior&&!this.current(prior))return;
   const w={...payload,number:prior?.number??++this.#counter,revision:(prior?.revision||0)+1,
     id:crypto.randomUUID(),controller:new AbortController(),state:'working',done:0};
   this.#items.set(w.number,w);
   if(prior)this.close(prior,'changed');
   return w;
  }
  ready(w){
   if(!this.current(w)||w.state!=='working')return false;
   w.done=++this.#completed;w.state='ready';return true;
  }
  claim(){
   let first;
   for(const w of this.#items.values()){
    if(w.state==='ready'&&(!first||w.done<first.done))first=w;
   }
   if(first)first.state='reporting';
   return first;
  }
  close(w,state){
   if(!w||w.controller.signal.aborted)return;
   if(this.#items.get(w.number)===w)this.#items.delete(w.number);
   clearTimeout(w.expiry);w.state=state;
   w.controller.abort();
  }
 }
 function localRequest(text){
  if(typeof text!=='string')return null;
  const q=text.normalize('NFKC').trim().replace(/[。!?、\s]+$/u,'');
  const m=q.match(/^(?:裏で|並行して|バックグラウンドで)?(?:保存した|今の|いまの|現在の)?(メモ|登録(?:済みの|した)?フォルダー?)(?:の中|内)?(?:で|から)[、, ]*(?:「([^「」]+)」|([^「」。!?]+?))を?(?:裏で|並行して|バックグラウンドで)?(?:探して|検索して|調べて)(?:おいて|て|おく)?(?:ください|下さい|ね|もらえる|くれる)?$/u);
  if(!m)return null;
  const term=(m[2]||m[3]).trim();
  if(!term||/^[、,\s]+$/u.test(term))return null;
  return {kind:m[1]==='メモ'?'notes':'files',term};
 }
 // Only act on an explicit correction or cancellation. Never guess when
 // several jobs could be meant, and never use generated text as a command.
 function progress(q,list,recent){
  // A pause in a status question must not turn it into a request
  // for a model to imagine the state. Do not strip text from search terms.
  const m=q.replace(/[、,\s]+/gu,'').match(/^(?:(?:今|いま|現在)の)?(?:(\d+)番(?:目)?の)?(?:並行作業|バックグラウンド(?:の作業)?|裏の調査|作業|調査)(?:(?:の)?(?:進捗|進み具合|状況)|(?:は|って)?(?:どうなった|どうなって(?:い)?る|どうなっていますか|どうなりましたか|どこまで進んだ|何件))(?:は|を?教えて|を?確認して|ですか|ますか)?\??$/u);
  if(!m)return;
  if(m[1]){
   const item=list.find(w=>w.number===Number(m[1]));
   if(!item){
    const prior=recent?.find(x=>x.number===Number(m[1]));
    return prior?prior.number+'番は'+prior.ended+'です。':'その番号の作業は終了しているか、見つかりません。';
   }
   return item.number+'番は'+({working:'処理中',ready:'完了し、お知らせ待ち',reporting:'結果をお知らせ中'})[item.state]+'です。';
  }
  if(!list.length)return '今、進行中の作業はありません。';
  const counts=[['working','処理中'],['ready','お知らせ待ち'],['reporting','結果をお知らせ中']]
   .map(([key,name])=>[list.filter(w=>w.state===key).length,name]).filter(([n])=>n)
   .map(([n,name])=>name+'が'+n+'件');
  return counts.join('、')+'です。';
 }
 function jobNumber(id){
  // Convert only an ordinal at the beginning, never a place such as 四日市.
  const helper=typeof StrataDuplex!=='undefined'?StrataDuplex:
   typeof module!=='undefined'&&module.exports?require('./duplex.js'):null;
  return helper?helper.numeric(id):id;
 }
 function command(text,list,recent){
  const q=text.normalize('NFKC').trim().replace(/[。!、\s]+$/u,'').replace(/^(?:えーと?|あの|じゃあ)[、,\s]*/u,'')
   .replace(/^(?:第)?[一二三四五六七八九十百千]+(?=番)/u,jobNumber)
   .replace(/^((?:第?\d+番(?:目)?|全部|すべて|全て)(?:の)?(?:調査|検索|作業)?(?:だけを?|を|は)?)[、,\s]+(?=(?:もう)?(?:中止|停止|取り消し|キャンセル|やめて|止めて))/u,'$1');
  const summary=progress(q,list,recent);
  if(summary)return {summary};
  if(!list.length){
   if(/^(?:(?:第?\d+番(?:目)?|全部|すべて|全て|今|裏)の?)?(?:並行作業|調査|検索|作業)(?:だけを?|を|は)?(?:もう)?(?:中止|停止|取り消し|キャンセル|やめて|止めて)(?:して)?(?:ください|ね)?$/u.test(q))
    return {notice:'今、進行中の作業はありません。'};
   return;
  }
  if(!q||/[?「」]|という(?:例|台詞|意味)|しないで|しなくて|したら|だったら/.test(q))return;
  const stop=q.match(/^(.*?)(?:の)?(?:調査|検索|作業)(?:だけ|を|は|だけを)?(?:もう)?(?:中止|停止|取り消し|キャンセル|やめて|止めて)(?:して)?(?:ください|ね)?$/u)||
   q.match(/^((?:第)?\d+番(?:目)?)(?:を|だけ|だけを|は)?(?:中止|停止|取り消し|キャンセル|やめて|止めて)(?:して)?(?:ください|ね)?$/u);
  const change=q.match(/^(.*?)(?:の)?(?:調査|検索|作業)(?:だけ|を|は|だけを)?[、,\s]*(.+?)(?:に|へ)(?:変更|訂正|変えて)(?:して)?(?:ください|ね)?$/u);
  const instead=q.match(/^(?:やっぱり|やはり|訂正)[、,\s]*(.+?)(?:に|へ)(?:変更|訂正|変えて)(?:して)?(?:ください|ね)?$/u);
  const swap=q.match(/^(?:やっぱり[、,\s]*)?(.{1,32}?)(?:じゃなくて|ではなく|じゃなく)[、,\s]*(.{1,50}?)(?:にして|を調べて|でお願い|に変更して)?$/u);
  const what=stop||change||instead||swap;
  if(!what)return;
  const id=instead?'':what[1].replace(/^(?:今の|さっきの|裏の|並行|ウェブ|Web|やっぱり[、,\s]*)/i,'').trim();
  if(stop&&/^(?:全部|すべて|全て)(?:の)?$/.test(id))return {all:true};
  const number=id.match(/^第?(\d+)(?:番目?|件目)?$/);
  const match=list.filter(w=>!id||(number?w.number===Number(number[1]):w.display===id||w.display.startsWith(id+'の')));
  if(!match.length&&swap)return;
  // A correction about a meeting or reminder isn't permission to look up
  // that private detail using the last public search.
  if(instead&&/(?:[はをが、,]|名前|呼び名|予定|約束|集合|通知|タイマー|会議|日時|予算|人数|[0-9一二三四五六七八九十]+(?:日|月|時|分|名|人|円))/.test(instead[1]))return;
  if(match.length!==1)return {notice:match.length?'対象を一つ選んでください。':'その作業は見つかりませんでした。'};
  const w=match[0];
  if(stop)return {w,stop:true};
  if(w.url)return {notice:'URLの調査は中止して、新しいURLを指定してください。'};
  let term=(instead?instead[1]:what[2]).trim();
  // A replacement may reuse only a public suffix already requested by the
  // user. Do not append the content of other turns, URLs or private fields.
  if(w.kind==='web'&&!term.includes('の')){
   const suffix=w.display.match(/の(?:今日の|明日の|週末の|最新の)?(?:天気|天気予報|気温|ニュース|時刻表|観光名所|運行情報|開花情報)$/u)?.[0];
   if(suffix)term+=suffix;
  }
  // A bare “やっぱり札幌に変更” may refer to the conversation instead.
  // Preview it using the existing editor without sending a new query.
  return {w,term,review:!!instead&&w.kind==='web'};
 }
 function label(w){
  const state=w.state==='working'?w.status:w.state==='ready'?'完了 · お知らせ待ち':'結果をお知らせ中';
  return w.number+'番　'+state;
 }
 return {WorkList,command,localRequest,label};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=StrataJobs;
