'use strict';
// Shared date and time handling from Strata Chat.
const chatClock=(()=>{
 const label='Strata Chat · PCの時計';
 const weekdays='日月火水木金土';
 const days={一昨日:-2,おととい:-2,昨日:-1,きのう:-1,今日:0,きょう:0,本日:0,明日:1,あした:1,あす:1,明後日:2,あさって:2,明々後日:3};
 const weeks={先々週:-2,先週:-1,今週:0,来週:1,再来週:2};
 const date=d=>d.getFullYear()+'年'+(d.getMonth()+1)+'月'+d.getDate()+'日';
 const weekday=d=>weekdays[d.getDay()]+'曜日';
 const full=d=>date(d)+'（'+weekday(d)+'）';
 const time=(d,seconds=false)=>d.getHours()+'時'+d.getMinutes()+'分'+(seconds?d.getSeconds()+'秒':'');
 function zone(d){
  const n=-d.getTimezoneOffset(),a=Math.abs(n),pad=x=>String(x).padStart(2,'0');
  const id=Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (id==='Asia/Tokyo'?'日本時間':id||'現地時間')+'（UTC'+(n<0?'-':'+')+pad(Math.floor(a/60))+':'+pad(a%60)+'）';
 }
 function shift(d,offset){
  // Calendar arithmetic also works on 23- and 25-hour days.
  const next=new Date(d);next.setHours(12,0,0,0);next.setDate(next.getDate()+offset);
  return next;
 }
 function relative(word,d){
  if(Object.hasOwn(days,word))return {name:word,day:shift(d,days[word])};
  const count=word.match(/^(\d{1,4})日(後|前)$/);
  if(count)return {name:word,day:shift(d,Number(count[1])*(count[2]==='前'?-1:1))};
  const week=word.match(/^(先々週|先週|今週|来週|再来週)(?:の?(?:([日月火水木金土])曜(?:日)?|今日))?$/);
  if(!week)return null;
  const [,name,w]=week,start=weeks[name]*7-(d.getDay()+6)%7;
  if(word.endsWith('今日'))return {name:word,day:shift(d,weeks[name]*7)};
  if(w)return {name:name+'の'+w+'曜日',day:shift(d,start+(weekdays.indexOf(w)+6)%7)};
  return {name,day:shift(d,start),end:shift(d,start+6)};
 }
 function parse(text,context=''){
  if(typeof text!=='string'||!text)return null;
  let q=text.normalize('NFKC').toLowerCase().replace(/[\s、。,.!?]/g,'');
  // Match the whole utterance. A deadline, quotation, URL or second
  // instruction must stay with the conversation, not become a clock command.
  q=q.replace(/^(?:すみません|えーと|えっと|ねえ|ちょっと)/,'')
   .replace(/^(?:web|ウェブ|ウエブ|ネット|インターネット)(?:で)?(?:検索して|調べて)?/,'')
   .replace(/(?:web|ウェブ|ウエブ|ネット|インターネット)(?:で)?(?:検索(?:して)?|調べて)(?:ください|下さい|ほしい|お願い(?:します)?)?$/,'')
   .replace(/(?:を|が|は)?(?:教えて|おしえて|答えて|知らせて|確認して|調べて|検索して|お願い|知りたい)(?:ください|下さい|ほしい|くれる|くれますか|もらえますか|いただけますか|します|です)?$/,'')
   .replace(/(?:なんですか|ですかね|ですか|でしょうか|でしたか|だったっけ|だっけ|なのかな|なの|かな|だろう|です|を|って|は)$/,'')
   .replace(/^(?:この)?(?:pc|パソコン)の/,'');
  if(!q)return null;
  if(/^(?:何日|何時|何曜日|何曜)$/.test(q)&&/(?:予定|予約|何日間|日数|期間|集合|待ち合わせ|会議|誕生日|締[め切]|出発|到着|納期|開催|開演|開店|休み|イベント|旅行)/.test(context))return null;
  if(/^(?:今の|現在の)?(?:タイムゾーン|時間帯設定)$/.test(q))return {kind:'zone'};
  // An explicit Japanese time request is local only on Japanese-time devices.
  if(/日本時間|jst/.test(q)&&Intl.DateTimeFormat().resolvedOptions().timeZone==='Asia/Tokyo'){
   q=q.replace(/(?:日本時間|jst)(?:では|で|の|は)?/,'');
   if(/^(?:今の|現在の)?$/.test(q))return {kind:'time'};
  }
  q=q.replace(/^(?:今|今日|本日)から(?=\d{1,4}日後)/,'');
  const when=q.match(/^(一昨日|おととい|昨日|きのう|今日|きょう|本日|明日|あした|あす|明後日|あさって|明々後日|\d{1,4}日(?:前|後)|(?:先々週|先週|今週|来週|再来週)(?:の?(?:[日月火水木金土]曜(?:日)?|今日))?)(?:って|は|の)?/);
  if(when)q=q.slice(when[0].length);
  const now=q.match(/^(?:今現在|現在|いま|今)(?:って|は|の)?/);
  if(now)q=q.slice(now[0].length);
  const word=when?.[1]||'今日';
  if(when&&!q)return /年\d+月\d+日（[日月火水木金土]曜日）/.test(context)?{kind:'date',word}:null;
  q=q.replace(/^(?:正確な|正しい|詳しい)/,'');
  if(when&&/^(?:いつ|何日から何日まで|いつからいつまで)$/.test(q))return {kind:'date',word};
  if(/^(?:何曜(?:日)?|曜日|なんようび|何年|何月|何日|なんにち|日付(?:け)?|年月日|カレンダーの日付|(?:何年)?何月何日(?:で?何曜日?)?|何日(?:で?何曜日?)|日付と曜日|曜日と日付|なんがつなんにち)$/.test(q)){
   return {kind:'date',word};
  }
  if(when&&!['今日','きょう','本日'].includes(word))return null;
  const seconds=/(?:何秒|秒まで|秒単位)/.test(q);
  q=q.replace(/(?:を?秒まで|を?秒単位で?)$/,'');
  if(/^(?:日時|日付(?:け)?(?:と曜日)?と?(?:現在の?|今の)?(?:時刻|時間)|年月日と時刻|(?:何年)?何月何日(?:何曜日)?(?:の|で)?何時(?:何分(?:何秒)?)?)$/.test(q))return {kind:'both',seconds};
  if(/^(?:(?:(?:時刻|時間)は)?何時(?:何分(?:何秒)?)?|なんじ|時刻|現在時刻)$/.test(q)||now&&q==='時間')return {kind:'time',seconds};
  return null;
 }
 function answer(request,d=new Date()){
  const {kind,word,seconds}=request;
  if(kind==='zone')return 'このPCのタイムゾーンは'+zone(d)+'です。';
  if(kind==='time')return '今は'+time(d,seconds)+'です。';
  if(kind==='both')return '現在は'+full(d)+'、'+time(d,seconds)+'です。';
  const {name,day,end}=relative(word,d);
  return name+'は'+full(day)+(end?'から'+full(end)+'まで':'')+'です。';
 }
 function context(text,d=new Date(),dateOnly=false){
  if(typeof text!=='string')return '';
  if(!/(?:今日|本日|今朝|今晩|今夜|今[はの何月年]|現在|日時|何日|何時|何曜|日付|時刻|タイムゾーン|明日|昨日|明々?後日|あした|あさって|きのう|きょう|あす|おととい|先週|先々週|今週|来週|再来週|[0-9０-９]日[前後]|最新)/.test(text))return '';
  const words=new Set(text.normalize('NFKC').match(/一昨日|昨日|明々後日|明後日|明日|あした|あさって|きのう|あす|おととい|(?<![\d月])\d{1,4}日[前後]|(?:先々週|先週|今週|来週|再来週)(?:の?(?:[日月火水木金土]曜(?:日)?|今日))?/g));
  const hints=[];
  for(const w of words){
   const {name,day,end}=relative(w,d);
   hints.push(name+'＝'+full(day)+(end?'〜'+full(end):''));
   if(hints.length===6)break;
  }
  return (dateOnly?'今回の基準日（PCの時計）は':'今回の基準日時（PCの時計）は')+full(d)+(dateOnly?'':time(d))+'、'+zone(d)+'。'+(hints.length?hints.join('、')+'。':'')+'現実の日時には過去の返答や資料の取得時刻よりこの基準を優先。指定された基準日や物語内の設定は尊重する。';
 }
 return {label,parse,answer,context};
})();
