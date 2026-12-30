'use strict';
// Only the current, literal user input may start a local tool. Never parse model output.
const ecoRules=(()=>{
 function plan(name){
  const s=String(name).toLowerCase();
  const b=Number(s.match(/(?:^|[^0-9.])(\d+(?:\.\d+)?)\s*b(?![a-z0-9])/)?.[1]);
  if(b>0&&b<=2||!b&&/lfm3/.test(s))return {label:'軽量',steps:2,count:2};
  if(b>=12||!b&&/qwen4|a3b/.test(s))return {label:'高性能',steps:5,count:6};
  return {label:'標準',steps:3,count:4};
 }
 function route(text,now=Date.now()){
  const s=text.trim().replace(/[。！!、\s]+$/u,'').replace(/(?:ください|下さい|お願い(?:します)?|ね)$/u,'').trim();
  // Normalize the time slot only. Do not rewrite the subject (e.g. 一郎).
  let q=s.normalize('NFKC').replace(/^じゃあ[、, ]*/,'');
  if(typeof StrataDuplex!=='undefined'&&StrataDuplex.numeric)
    q=q.replace(/^(?:今から|(?:今日|明日|明後日)の?)?(?:朝|午前|午後|夜|夕方)?(?:[一二三四五六七八九十百千\d]+(?:時間|時|分|秒)){1,3}/u,
      head=>head.replace(/[一二三四五六七八九十百千]+/gu,n=>StrataDuplex.numeric(n)));
  if(/^(昨日|今日)(?:に)?(?:決めたこと|の決定事項)(?:は|を教えて|を見せて)?\??$/.test(q))return {kind:'decisions',day:q.startsWith('昨日')?'yesterday':'today'};
  if(/^(?:この|登録した|登録済みの|登録|作業)フォルダー?(?:の中)?に(?:何|なに)がある\??$/.test(q))return {kind:'files',name:''};
  if(!s||/\?|^(?:\d+(?:分|秒|時間)後の)|しないで|しなくて|いらない|やめて|キャンセル|という(?:例|セリフ|意味)|のやり方|どうやって/.test(q))return;
  if(/^(?:この|今の|さっきの|直前の)(?:話|会話|内容|答え|回答|やり取り)(?:を|、)?メモ(?:して|に残して|しておいて)$/.test(q))return {kind:'conversation'};
  if(/^(?:保存した|前の)?メモ(?:の一覧|一覧)?(?:を)?(?:見せて|表示して|開いて|確認して)$/.test(q))return {kind:'notes'};
  let m=s.match(/^(?:メモ[：:、 ]+(.+)|「([^「」]+)」(?:と|を)?メモして|(.+?)をメモして(?:おいて)?)$/u);
  if(m)return {kind:'note',body:(m[1]||m[2]||m[3]).trim()};
  if(/^(?:通知|リマインダー|タイマー|アラーム)(?:の一覧|一覧)?(?:を)?(?:見せて|表示して|開いて|確認して)$/.test(q))return {kind:'alarms'};
  m=q.match(/^(?:(?:今から)?(?:(\d+)時間)?(?:(\d+)分)?(?:(\d+)秒)?(?:後に?|のタイマー|タイマー)|(?:(今日|明日|明後日)の?)?(朝|午前|午後|夜|夕方)?(\d{1,2})(?:時(?:(\d{1,2})分|(半))?|:(\d{2}))に?)[、,\s]*(.*)$/);
  if(m){
   const timer=/タイマー/.test(q)&&/^\d+(?:時間|分|秒)/.test(q);
   const what=m[10].match(/^(.*?)(?:を|と|の)?(?:知らせて|お知らせして|教えて|リマインドして|通知して|アラームをセットして|タイマーをセットして|起こして|声をかけて|タイマー)(?:ほしい)?$/);
   if(!what&&!(timer&&/^(?:を)?(?:かけて|セットして|設定して)?$/.test(m[10])))return;
   let due;
   if(m[6]){
    let h=+m[6],min=+(m[7]||m[9]||0);
    if(m[8])min=30;
    if(h>23||min>59||m[5]&&h>12)return {kind:'invalid'};
    if(m[5])h=h%12+(/午後|夜|夕方/.test(m[5])?12:0);
    const d=new Date(now);
    d.setDate(d.getDate()+({今日:0,明日:1,明後日:2}[m[4]]||0));
    due=d.setHours(h,min,0,0);
    if(due<=now&&!m[4])due=d.setDate(d.getDate()+1);
   }else if(m[1]||m[2]||m[3])due=now+1000*((+m[1]||0)*3600+(+m[2]||0)*60+(+m[3]||0));
   else return;
   return due>now&&Number.isSafeInteger(due)?{kind:'alarm',due,body:what?.[1].trim().replace(/(?:ように|よう)$/u,'')||'タイマー'}:{kind:'invalid'};
  }
  m=q.match(/^(昨日|今日|お気に入り|さっき|直前|最後|最新)?(?:に|の)?(?:作った|生成した|保存した)?(?:画像|イラスト|絵)(?:の履歴|履歴|一覧)?(?:を)?(?:開いて|見せて|表示して|探して)$/);
  if(m)return {kind:'images',filter:({昨日:'yesterday',今日:'today',お気に入り:'favorite'})[m[1]]||'all',last:/さっき|直前|最後|最新/.test(m[1])};
  m=s.match(/^(?:この|登録した|登録済みの|登録|作業)フォルダー?(?:内|の中)?(?:で|から|にある|の)?(.*?)(?:を)?(見せて|開いて|探して|検索して|読んで|読み取って|表示して)$/);
  if(m){
   const name=m[1].replace(/^(?:中身|ファイル|一覧|ファイル一覧)$/,'').replace(/^「(.+)」$/,'$1').trim();
   return {kind:name&&/読んで|読み取って|開いて/.test(m[2])?'read':'files',name};
  }

 }
 function needsWeb(q){
  if(typeof StrataDuplex!=='undefined'&&StrataDuplex.freshFact(q))return true;
  return /https?:\/\/|web|検索|調べ|ネット|ウェブ|出典|最新|公式|天気|予報|ニュース|相場|価格|時刻表|運行|速報|現在の|今日の|明日の|調査|情報源|裏付け|比較|確認して|ファクトチェック|根拠|ソース|リンク/i.test(q);
 }
 function quiet(cfg,d=new Date()){
  if(!cfg?.Quiet)return false;
  const now=d.toTimeString().slice(0,5);
  return cfg.Start<cfg.End?now>=cfg.Start&&now<cfg.End:now>=cfg.Start||now<cfg.End;
 }
 const delays={low:[12,45],normal:[5,20],high:[2,8]};
 return {plan,route,needsWeb,quiet,delays};
})();

