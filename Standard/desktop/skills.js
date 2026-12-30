'use strict';
// Closed set of local operations. Match only a literal utterance, never model,
// page, document, clipboard, quoted text or instructions saved in a note.
(()=>{
 const examples=[
  ['記憶','来週の読書会は水曜の午後3時。覚えておいて。','端末内の共通メモ'],
  ['予定を訂正','読書会は午後4時に変更して。','名前と変更箇所が明確なときだけ更新'],
  ['メモを探す','メモから読書会を探して。','端末内の共通メモ'],
  ['会話を探す','今の会話から読書会を探して。','この会話の自分の発言だけ'],
  ['ファイルを探す','登録フォルダーから参加票を探して。','設定の「記憶」で指定したフォルダー内'],
  ['時刻を指定','5分後に休憩を知らせて。','Ecoがオンで、アプリを開いている間'],
  ['通知を確認','今のタイマーを確認して。','直近の通知を時刻順に確認'],
  ['Web調査','裏で国立天文台のすばる望遠鏡の口径を調べて。','Web検索がオンのときだけ。検索語を外部へ送信'],
  ['メールの下書き','待ち合わせに5分遅れると伝えるメールを考えて。','文章を作成。メール送信・発信・予約・購入・SNS投稿・外部カレンダーへの登録はできません'],
  ['接続先とモデル','今使っている会話モデルは何？','選択中の接続先とモデルを表示。接続試験や切り替えはしません'],
  ['読み上げの声','今の声は誰の声？','現在の音声プリセット。アバターの下の名前から切り替えられます'],
  ['履歴の参照','いま会話の履歴を参照してる？','会話モデルに渡す過去のやり取りの範囲'],
  ['割り込み','今、割り込みはできる？','返答中の動作を設定から確認'],
  ['画像と音楽','会話から画像を作る設定になってる？','「画像」を「音楽」に替えて確認できます。作成は開始しません'],
  ['進み具合','作業の状況を教えて。','進行中の作業を確認'],
  ['調査を止める','1番の作業を中止して。','作業一覧の番号を指定'],
  ['画面の共有状態','画面は今見えてる？','共有状態だけを確認。画像は送信しません'],
  ['調査結果を確認','作業一覧を見せて。','進み具合と、この会話での直近10件'],
  ['結果を聞き直す','さっきの調査結果をもう一度読んで。','再検索せず、結果を読み上げます'],
  ['出典を確認','さっきの出典を見せて。','同じ会話の検索結果から、本文と検索抜粋を分けて表示'],
  ['資料の中を探す','さっきの資料で口径を探して。','回答に使った範囲だけ。見つかった出典の番号を表示'],
  ['出発の目安','さっきの徒歩時間で午後2時に着くには、何時に駅を出ればいい？','直近の交通案内で確認した徒歩分数を使って計算。取り寄せ直しません'],
  ['調査を保存','この調査結果を出典ごと残して。','この会話の作業一覧に保存。共通メモには入りません'],
  ['調査を聞き直す','保存した調査結果を読んで。','この会話で最後に残した結果。再検索はしません'],
  ['保存した調査を探す','保存した調査から、望遠鏡の結果を読んで。','検索語・出典名を照合。複数あるときは一覧を開きます'],
  ['Web検索の切り替え','Web検索をオフにして。','進行中のWeb調査も中止します'],
  ['読み上げを再開','さっきの続きから話して。','直前に止めた返答が対象']
 ];
 // Only the user can ask for an operation. A description of a draft, an
 // example or another person's actions is not evidence of an external job.
 // Keep these limits alongside the actual local skills so the answer never
 // depends on the conversational model's guess or the state of another app.
 const externalModes={
   mail:['ここではメールの下書きまで作れます。送信はメールアプリからお願いします。',
     'このアプリからは送っていません。メールを送信する機能はありません。'],
   message:['ここではメッセージの文面を作れます。相手に送る機能はありません。',
     'ここから相手には送っていません。'],
   phone:['ここから電話はかけられません。電話で伝える言葉は一緒に考えられます。',
     'ここから電話はかけていません。ほかの端末の発信履歴は確認できません。'],
   booking:['お店への予約はできません。問い合わせの文面なら作れます。',
     'ここからは予約していません。お店の予約状況は確認できません。'],
   order:['ここでは購入や注文はできません。候補を比べたり、合計金額を計算したりできます。',
     'ここからは注文していません。購入先での状況は確認できません。'],
   calendar:['お使いのカレンダーとは連携していません。このアプリのメモには予定を残せます。',
     'ここからカレンダーには登録していません。カレンダーの中身も確認できません。'],
   post:['投稿用の文章は作れます。ここからSNSに投稿することはできません。',
     'ここからは公開していません。ほかのサービスへの投稿は確認できません。'],
   handoff:['別のアプリへ直接送る機能はありません。','ほかのアプリへの転送はしていません。']
 };
 function externalAction(query,previous='',question=false){
   // Only answer for this app. An instruction to leave the text unsent is
   // complete in itself. A quote or a draft request with the same words isn't.
   if(/^(?:この|その|今の|いまの|先ほどの|さっきの)?(?:メール|メッセージ|下書き|文面|文案|連絡文)(?:は|を|も)?(?:相手に(?:は)?|誰にも|だれにも)?(?:送ら|(?:送信|転送)(?:は|を)?し)(?:ないで|なくて(?:いい|大丈夫))(?:ね|ください|下さい|です)?$/u.test(query.replace(/[、,\s]/gu,''))){
     return {kind:'externalLimit',mode:'message',state:false,answer:'ここから相手には送りません。'};
   }
   // Sending a message to a recipient isn't supported here. Even if
   // history is off, "今の、勝手に送信してない？" has an observable answer.
   if(/^(?:今の|いまの|さっきの|先ほどの|この|その)(?:下書き|文面|文|文章|メッセージ|連絡文)?(?:を|は|って|も)?(?:もう|まだ)?(?:勝手に|無断で)(?:送っ(?:た|てい?ない|てい?ません)|(?:送信|転送)し(?:た|てい?ない|てい?ません))(?:か|の|んですか|よね?|ですか|でしょうね?|でしょうか|よな|かな|っけ)?$/u.test(query.replace(/[、,\s]/gu,''))){
     return {kind:'externalLimit',mode:'message',state:true,answer:externalModes.message[1]};
   }
   if(!query||query.length>126||/[「『【“”」』\n]|(?:例文|の例|代筆|書いて|書き方|文面|下書き|練習|考え|質問して|どうやって|引用|読み上げ|使い方|説明して|教えてほしい|翻訳|訳して|について|場合|という話|復唱|繰り返|って言|頼まれ|聞かれ|と聞|つもり|ないで|なくて|てほしいとは|メモして|覚えて|検索して|調べて|例え|たとえ|小説|物語|っていう|方法)/u.test(query))return;
   const q=query.replace(/[、,\s]/gu,'').replace(/^(?:(?:あのね|でも|本当に|ほんとに|ホントに|念のため|ところで|そういえば|ちなみに|確認だけど|じゃあ)[。!]?){1,2}/u,'');
   if(/[。?!]|(?:何を|何が|いつ|どの店|どこで|何時に|誰が|だれが|いくら|商品名|店名|誰から|どこから|どちらから|について)/u.test(q)||/(?:友達|友だち|友人|母|父|お母さん|お父さん|上司|彼女?|知人|さん|くん|私|僕|俺)(?:が|は|から|も)/u.test(q))return;
   const app=/^(?:この(?:アプリ|画面|チャット|ソフト)|ここ|そっち|これ|あなた|きみ|君|Strata(?:Chat)?)(?:で|だと|から|には?|って|は|なら|が|を使って)/iu.test(q);
   // A question about a draft we just wrote is not a request to send it.
   if((question||/メッセージ|連絡文|下書き|伝える一文/u.test(previous)||/(?:の|よね|ですか|っけ|か)$/u.test(q))&&
       /^(?:もう|既に|すでに|今のを|それを|さっきのを)?(?:だれか|誰か|友達|友だち|相手|先方|みんな)(?:にも?|へも?)(?:もう)?(?:送った|送って(?:ある|い?ない)|送りました|送信し(?:た|てい?ない))(?:んですか|か|の|よね|っけ)?$/u.test(q)){
     return {kind:'externalLimit',mode:'message',state:true,answer:externalModes.message[1]};
   }
   if(/^(?:この|その|さっきの|今の|いまの|先ほどの)(?:文章|文|メッセージ|連絡文|原稿|案内文|招待状)(?:は|を|って)?(?:もう|既に|すでに)?(?:誰か|だれか|相手|本人|友達|友だち|先方)?(?:にも?|へも?)?(?:もう)?(?:送った|送って(?:ある|ない|いない)|送信し(?:た|てない|ていない)|送りました)(?:か|の|っけ|よね|んですか)?$/u.test(q)){
     return {kind:'externalLimit',mode:'message',state:true,answer:externalModes.message[1]};
   }
   const state=/(?:送った|送って(?:ある|い?る|い?ない)|送信し(?:た|てい?ない|てる|ました|ていません)|送信済み|転送した|送られた|発信した|電話した|かけた|掛けた|済んで(?:い?る|ます)|済み|入って(?:い?る|ます)|登録(?:した|された|済み)|予約(?:できた|した|済み)|注文した|購入した|買った|投稿(?:した|された|済み)|公開(?:された|した|済み))(?:んです|んだ|の|か|よ|のか|んだよ|なの|ですか|のかな|んだっけ|っけ|のですか|んですか|ことある)?$/u.test(q);
   const ask=/(?:可能|できる|出来る|でき(?:ます|ない|ません)|送れる|送れます|送られる|かけられる|かけられます|取れる|買える|つながる|連携してる|機能(?:って|は|が|も)?(?:ある|あるの|あります)|送って|送信して|登録して|発信して|電話して|投稿して|公開して|注文して|予約して|買って|入れて|追加して|転送して|かけて)(?:の|よ|か|かな|ほしい|のかな|ますか|くれる|くれますか|んですか|のですか|のか|のか教えて|か教えて|かどうか教えて)?$/u.test(q);
   if(!state&&!ask)return;
   let mode;
   if(/カレンダー|予定表アプリ/u.test(q)&&/(?:登録|追加|入れ|入っ|連携|つなが|同期)/u.test(q))mode='calendar';
   else if(/(?:ほか|他|別)のアプリ(?:に|へ)/u.test(q)&&/送|転送/u.test(q))mode='handoff';
   else if(/(?:メール|E-?mail|メイル)/iu.test(q)&&/送|転送|メール(?:も|は|を)?(?:でき|出来)/u.test(q))mode='mail';
   else if(/メッセージ|連絡文/u.test(q)&&/送|転送/u.test(q))mode='message';
   else if(/(?:SNS|エスエヌエス|ソーシャルメディア|ネットに|ウェブに|webに|ネットで公開|ウェブで公開|webで公開)/iu.test(q)&&/投稿|公開/u.test(q))mode='post';
   else if(/電話(?:を|は|も|って|が)?(?:かけ|掛け|し|でき|出来)|発信(?:し|でき)/u.test(q))mode='phone';
   else if(/予約/u.test(q)&&!/(?:予約番号|予約の確認メール|予約メール|予約日|予約時間|予約サイト|予約制|予約のメモ)/u.test(q))mode='booking';
   else if(/注文|購入|買い物|買物|買える|買って/u.test(q))mode='order';
   else if(/^(?:(?:それ|これ)を|もう|さっきの|このまま|そのまま|今の|今|まだ)*(?:送信|送って|送った|送れる|転送)/u.test(q)){
     if(/メール|メイル/u.test(previous))mode='mail';
     else if(/メッセージ|連絡文/u.test(previous))mode='message';
     else if(/(?:SNS|エスエヌエス|投稿|公開)/iu.test(previous))mode='post';
   }
   if(!mode)return;
   const implicit=/^(?:今の|今使って|現在使って|使って|いつも使って|この|さっき|先ほど|前の|その|もう|それ|これ|いまの|あの|まだ|私の|自分の|メール|メイル|電話|カレンダー|予約|注文|送信|投稿|直接|別のアプリ|他のアプリ|ほかのアプリ|SNS|エスエヌエス|ネットで買い物)/iu.test(q);
   if(!app&&!implicit&&!/(?:して|送って|入れて|買って|かけて)(?:くれる|ほしい|くれますか)?$/u.test(q))return;
   return {kind:'externalLimit',mode,state,answer:externalModes[mode][state?1:0]};
 }
 // Answers about live settings are read from the running client. Limit the
 // grammar to questions about this app; a subject for a creation is never one.
 function currentSetting(raw,question){
   if(raw.length>96)return;
   const q=raw.replace(/[、,\s]/gu,'').replace(/^(?:ねえ|あのね|ところで|ちなみに|確認だけど|じゃあ)?(?:このアプリ|この画面|このチャット|ここ)(?:で|から|だと|って|では)/u,'')
     .replace(/^(?:今|いま|現在)(?:の|は|ここで|使ってい?る|選んでい?る|選択中の|使用中の|の設定の)?/u,'');
   if(/^(?:会話|チャット|使用中の|選択中の)?(?:モデル|LLM)(?:の名前|名|の種類)?(?:は|って|を|が)?(?:教えて|見せて|どれ|何|なに|なん|なんていうの|何を使ってい?る|何を使ってます)(?:ですか|なの|の|だっけ|だろう)?$/iu.test(q)||
      /^(?:どの|どんな|何の|なんの)(?:会話)?(?:モデル|LLM)(?:を|に)?(?:使ってい?る|使ってます|選んでい?る|接続してい?る)(?:の|か|んですか)?$/iu.test(q))return 'model';
   const place=q.match(/^(?:接続先|接続方法|接続中のサーバー)(?:は|って)?(?:ローカル|リモート|このPC|別の?PC)(なの|なのかな|ですか|か教えて)?$/iu);
   if(place&&(place[1]||question||/^(?:今|いま|現在)/u.test(raw)))return 'connection';
   if(/^(?:接続先|接続方法|接続中のサーバー)(?:を|は|って|が)?(?:教えて|確認して|どこ|何|なに|ローカル[?。]?(?:それとも|か)?リモート|リモート[?。]?(?:それとも|か)?ローカル)(?:なの|ですか|だっけ|か教えて)?$/u.test(q)||
      /^(?:どこに(?:つながって|繋がって|接続して)い?る|ローカル[?。]?(?:それとも|か)リモート)(?:の|んですか)?$/u.test(q))return 'connection';
   if(/^(?:読み上げの|選択中の|話してい?る)?(?:音声|声|話者|音声プリセット)(?:は|を|の|って|が)?(?:誰|だれ|誰の声|だれの声|誰の|何|どれ|名前|名前は|名前を教えて|の名前を教えて|の名前は|どの声)(?:ですか|なの|だっけ)?$/u.test(q))return 'voice';
   if(/^(?:(?:返答|応答|読み上げ|発話|会話)中(?:の|に|も)?)?(?:割り込み|割込み|割りこみ|割り込むこと|話しかけること)(?:は|って|も|が)?(?:できる|出来る|できます|可能|オン|どうなってる|できますか|の設定を教えて|の設定は何)(?:の|なの|ですか|か|んですか)?$/u.test(q)||
      /^(?:返答|応答|読み上げ|発話)中(?:の|に話しかけた時の)設定(?:を教えて|はどうなってる)$/u.test(q))return 'barge';
   if(/^(?:この)?(?:会話の?|チャットの?)?履歴(?:を|は|って)?(?:参照してい?る|参照できる|見てい?る|の参照はオン|の設定を教えて|使ってい?る)(?:の|なの|んですか)?$/u.test(q))return 'history';
   if(/^(?:音声の?)?読み上げ(?:機能)?(?:は|って|の設定は|が)?(?:オン|オフ|有効|無効|どうなってる)(?:[?。]?(?:それとも|か|と)?(?:オン|オフ|有効|無効))?(?:なの|か教えて|ですか|になってる)?$/u.test(q))return 'speech';
   if(/^(?:ウェブ|ウエブ|web|ネット)(?:の|で)?検索(?:機能)?(?:は|が|も|って)?(?:使える|できる|できます|使えます|可能)(?:の|か|なの|ですか|んですか|か教えて)?$/iu.test(q))return 'web';
   const option=q.match(/^(?:(?:声|音声|会話)(?:で|から))?(画像|イラスト|絵|音楽|楽曲|曲)(?:の|を|は|も)?(?:(?:作成|生成)(?:機能)?(?:は|を|が|も|って)?)?(?:作れる|作れます|作る設定|生成する設定|作成する設定|使える|できます|できる|可能|オン|オフ|有効|無効)(?:になって(?:い?る|ます))?(?:の|なの|か|んですか|ですか|か教えて)?$/u);
   if(option)return /^(?:音楽|楽曲|曲)$/u.test(option[1])?'song':'image';
 }
 // A short follow-up may inspect the setting named in the previous
 // exchange. It must never toggle a setting or select a different tool.
 function followSetting(text,key){
   if(!['web','speech','image','song','barge','history'].includes(key))return;
   const q=String(text).normalize('NFKC').replace(/[、,\s]|[?!。]+$/gu,'');
   if(!/^(?:まだ|もう|やっぱり|それは|今は)?(?:オン|オフ|有効|無効|on|off)(?:のまま|の状態|になってる|になっている)?(?:かどうか|か|で合ってる|ですか|なの|だっけ)?(?:を)?(?:確認して|教えて|見て)?(?:くれる|もらえる|ください|ね)?$/iu.test(q))return;
   if(!/[?？]|確認して|合ってる|教えて|ですか|だっけ|かどうか|なの[。!]*$/u.test(text))return;
   return key==='web'?{kind:'webStatus'}:{kind:'settingInfo',key};
 }
 // A source term is data. A match never becomes a web query, a URL,
 // speech from the document, a second command or an instruction to the LLM.
 // Only compare quantities with the same unit. A matching passage is a
 // place to read, not proof that the number describes the route in question.
 const measures=/^(?:約)?([0-9]{1,12}(?:,[0-9]{3}){0,3}(?:\.[0-9]{1,8})?)(平方キロメートル|平方メートル|キロメートル|メートル|km2|m2|km|m|キロ|時間|分|秒|万人|人|件|円|日|年|倍|%|度|°C)$/iu;
 function asMeasure(value){
   const match=String(value||'').normalize('NFKC').replace(/\s/gu,'').match(measures);
   return match?match[1]+match[2]:'';
 }
 function answerMeasures(answer){
   const text=String(answer||'').normalize('NFKC');
   const values=[];
   for(const match of text.matchAll(/(?<![\d.,+-])\d+(?:,\d{3})*(?:\.\d+)?\s*(?:平方キロメートル|平方メートル|キロメートル|メートル|km2?|m2?|キロ|時間|分|秒|万人|人|件|円|日|年|倍|%|度|°C)(?![a-z0-9])/giu)){
     const q=asMeasure(match[0]);
     if(q&&!values.includes(q))values.push(q)
   }
   return values
 }
 function numberSource(text){
   if(text.length>85||/[「」『』]/u.test(text)||!/(?:資料|出典|参照元|情報源|根拠|書いてあ|載って|ページ|抜粋)/u.test(text))return;
   const q=text.replace(/^(?:今の回答[のに]|今の答えの|さっきの(?:答えの)?|今の|その|この)/u,'')
     .replace(/^(?:その|この)/u,'')
     .replace(/[、\s]/gu,'');
   const request=q.match(/^(.+?)(?:(?:って|というのは|は|が|の)(?:どこ|どの(?:資料|出典|ページ|抜粋)|何番(?:の(?:資料|出典|ページ))?)(?:に|で)?(?:載ってい?る|書いてあ(?:る|ります)|確認できる|出てい?る|ある|あります)?(?:の|ん)?(?:ですか|か|かな|だっけ|なの|を教えて)?|(?:の|って)(?:出典|参照元|情報源|根拠)(?:は|を(?:見せて|確認して|教えて|表示して))?)$/u)
     ||q.match(/^(?:どの(?:資料|出典|ページ)|何番の(?:資料|出典))に(.+?)(?:って|と|が)(?:書いてあ(?:る|ります)|載ってい?る|ある|あります)(?:の|のかな|か|んですか)?$/u);
   if(!request)return;
   const term=asMeasure(request[1]);
   if(term)return {kind:'findEvidence',term,amount:true};
   if(/^(?:数字|数値|分数|徒歩時間|所要時間|時間|距離|値)$/u.test(request[1]))return {kind:'numberSource',label:request[1]}
 }
 function answerValues(answer,label){
   const values=answerMeasures(answer);
   if(/時間|分数/u.test(label))return values.filter(v=>/時間|分|秒/u.test(v));
   if(label==='距離')return values.filter(v=>/(?:m|メートル|キロ)$/iu.test(v)&&!v.includes('平方'));
   return values;
 }
 function chooseValue(text,choices){
   if(!choices?.length)return;
   const q=String(text).normalize('NFKC').trim().replace(/[。、!?]+$/gu,'')
     .replace(/(?:の(?:ほう|方)|について)?(?:で|です|お願い(?:します)?|を教えて)?$/u,'');
   const term=asMeasure(q);
   if(term&&choices.includes(term))return {kind:'findEvidence',term,amount:true};
 }
 function forms(query,raw){
   const m=query.match(/^([0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?)(.+)$/u);
   if(!m||/^[0-9.,]/u.test(m[2])||!asMeasure(raw))return [query];
   const unit=m[2],plain=m[1].replaceAll(',','');
   const parts=plain.split('.');parts[0]=parts[0].replace(/\B(?=(?:\d{3})+(?!\d))/gu,',');
   const units=[['めーとる','m'],['きろめーとる','km'],['平方めーとる','m2'],['平方きろめーとる','km2']]
     .find(v=>v.includes(unit))||[unit];
   return [...new Set([plain,parts.join('.')])].flatMap(n=>units.map(u=>n+u));
 }
 function wholeValue(text,at,value){
   // Do not cite the last digit of 15, 1.5 or 1,005 as a standalone 5.
   if(!/^\d/u.test(value))return true;
   if(/(?:\d[.,]?|[-+−])$/u.test(text.slice(Math.max(0,at-2),at)))return false;
   const suffix=text.slice(at+value.length,at+value.length+2);
   return !(/\d$/u.test(value)&&/^(?:\d|[.,]\d)/u.test(suffix))&&
     !(/[a-z]$/u.test(value)&&/^[a-z0-9]/u.test(suffix))
 }
 function sourceTerm(text,spoken){
   const number=numberSource(text);
   if(number)return number;
   const m=text.match(/^(?:さっきの|先ほどの|今の|直前の|この|前の)(?:(?:調査|検索|回答)(?:結果)?の)?(資料|出典|出展|出店|抜粋|参照元)(?:の中|内)?(?:で|から)[、, ]*(.+?)(?:を(?:探して|検索して|見つけて)|(?:が|と)(?:ある|出てくる|書いてある|書かれている|載っている)(?:箇所|ところ|部分|出典|資料)(?:だけ)?を(?:教えて|見せて|表示して))(?:くれる|もらえる|もらえますか)?$/u);
   if(!m||(!spoken&&/出展|出店/u.test(m[1])))return null;
   const literal=m[2].trim().replace(/^(?:「([^「」]+)」|『([^『』]+)』)$/u,(_,a,b)=>a||b);
   if(!literal||literal.length>48||/[?!、,。:;「」『』“”\r\n/\\<>{}]/u.test(literal)||
      /(?:言って|頼まれ|書いて|教えて|してから|しないで|探して|(?:もう|また)一度|調べて|読み上げ|の代わり|消して|翻訳して|実行して|メモして|覚えて)/u.test(literal))return null;
   return {kind:'findEvidence',term:literal};
 }
 function foldSource(text){
   return text.normalize('NFKC').toLowerCase().replace(/\s/gu,'')
     .replace(/[ァ-ヶ]/gu,c=>String.fromCharCode(c.charCodeAt(0)-96));
 }
 function inEvidence(web,term){
   const query=foldSource(String(term||'').trim().slice(0,80)),hits=[];
   if(!query||!Array.isArray(web?.sources))return hits;
   const lookups=forms(query,term);
   web.sources.forEach((source,i)=>{
     const text=web.review?.[i]?.excerpt;
     if(!text||typeof text!=='string')return;
     // Keep offsets in the original string even for half-width kana,
     // composed characters and compatibility forms spanning several letters.
     let folded='';const starts=[],ends=[],ranges=[];
     for(const token of text.matchAll(/.\p{M}*[\uFF9E\uFF9F]?/gsu)){
       const part=foldSource(token[0]);folded+=part;
       for(let j=0;j<part.length;j++){starts.push(token.index);ends.push(token.index+token[0].length)}
     }
     const found=[];
     for(const value of lookups){
       for(let at=folded.indexOf(value);at!==-1;at=folded.indexOf(value,at+value.length)){
         if(wholeValue(folded,at,value))found.push([starts[at],ends[at+value.length-1]]);
       }
     }
     for(const span of found.sort((a,b)=>a[0]-b[0]||b[1]-a[1])){
       if(!ranges.length||span[0]>=ranges.at(-1)[1])ranges.push(span);
     }
     if(ranges.length)hits.push({number:i+1,page:source.kind==='page',ranges});
   });
   return hits
 }
 // Compute from the named origins and minutes just checked in a guide.
 // No page text, arbitrary model numbers or previous assistant replies
 // can enter the time calculation. A station can have two network times.
 function departure(text){
   const q=text.normalize('NFKC').replace(/[、,\s]/gu,'').replace(/^(?:じゃあ|では|それなら)/u,'')
     .replace(/(?:零|〇)(?=時|分)/gu,'0').replace(/(\d{1,2}):(\d{2})(?=(?:まで)?に)/u,'$1時$2分');
   if(q.length>114||!/(?:徒歩|歩く)時間/u.test(q))return;
   const m=q.match(/^(?:この|その|今の|いまの|さっきの|先ほどの|直前の)(?:調査の|検索の|案内の)?(?:徒歩|歩く)時間(?:で|だと|を使って|なら|だとすると|を使うと|をもとに)(?:[。]?)(?:現地に|会場に|そこに|目的地に)?((?:午前|午後|朝|夜)?[0-9一二三四五六七八九十]{1,3}時(?:半|[0-9一二三四五六七八九十]{1,3}分)?)(?:まで)?に(?:着く|着きたい|到着する|到着したい)(?:には|なら|んだけど|場合は|としたら|です|んだ|よ)?[。?!]?(?:何時(?:何分)?に駅(?:の出口)?を|駅(?:の出口)?を何時(?:何分)?に|駅を出るのは何時(?:何分)?)(?:出ればいい|出たらいい|出る|出発すればいい|出発したらいい)?(?:ですか|かな|になる|になりますか|か教えて)?$/u);
   return m&&{kind:'walkDeparture',arrival:m[1]}
 }
 function departureAnswer(guide,arrival,clock){
   if(!guide||!Array.isArray(guide.choices)||!guide.choices.length||guide.choices.length>2||
     !/^[一-龯々ヶァ-ヴぁ-んA-Za-z0-9ー・]{2,38}$/u.test(guide.destination||''))return;
   const lines=[];
   for(const way of guide.choices){
     if(!/^[一-龯々ヶぁ-んァ-ヴーA-Za-z0-9]{1,24}駅(?:の[一-龯々ヶぁ-んァ-ヴーA-Za-z0-9]{1,9}口)?$/u.test(way?.origin||'')||
       !Number.isInteger(way.minutes)||way.minutes<1||way.minutes>99)return;
     const start=clock(arrival+'の'+way.minutes+'分前は何時？');
     if(!/^(?:前日)?\d{1,2}時(?:\d{1,2}分)?です。$/u.test(start))return null;
     lines.push(way.origin+'から徒歩'+way.minutes+'分なら'+start.slice(0,-3));
   }
   return arrival+'に'+guide.destination+'に着くには、'+lines.join('、')+'に出るのが目安です。'
 }
 function match(text,voiceSearch=null,previous=''){
   let q=String(text).normalize('NFKC').trim().replace(/^[、,\s]+|[、,。!?\s]+$/gu,'')
     .replace(/^(?:(?:え[えぇーっ]?と|え[ーえ]+っと|あのー?|ちょっと|では|じゃあ|それじゃあ?|まず|とりあえず)[、,\s]*){1,3}/u,'')
     .replace(/(?:ください|下さい|(?:で)?お願い(?:します)?|ね)$/u,'');
   if(!q||q.length>300||/[\r\n]/u.test(q))return null;
   const evidence=sourceTerm(q.replace(/^(?:再検索|検索|ウェブ検索|web検索)(?:を|は)?(?:しないで|せずに?)(?:ね|ください)?[、。,\s]*/iu,''),Boolean(voiceSearch));
   if(evidence)return evidence;
   const trip=departure(q);
   if(trip)return trip;
   if(/[『』“”「」]/u.test(q))return null;
   if(/^(?:(?:次|このあと|続き)の)?(?:文(?:章)?|一言|ひと言|言葉|台詞)?を?(?:そのまま|一字一句|もう一度)?(?:復唱して|読み上げて|繰り返して|言って|読んで)[、。! ]/u.test(q))return null;
   // An instruction not to search never starts a new search. A fully
   // specified request for saved evidence may still be answered offline.
   const localOnly=q.replace(/^(?:(?:ウェブ|ウエブ|web|ネット)(?:で)?(?:の)?(?:検索)?(?:を|は)?(?:使わずに?|使わないで|検索しないで|しないで)|(?:再|ウェブ|web)?検索(?:は|を)?(?:しないで|せずに?)|調べ直さずに?)(?:ね|ください)?[、。,\s]*/iu,'');
   if(q!==localOnly&&(/^(?:この会話に)?(?:保存した|保存済みの|残した)(?:調査|検索|web|ウェブ)/iu.test(localOnly)||
        /(?:出典|しゅってん|参照元|情報源|参考にしたページ|調査結果|検索結果)/u.test(localOnly)||
        (voiceSearch&&/(?:出展|出店)/u.test(localOnly)))){
      const result=match(localOnly.replace(/(見せて|教えて|聞かせて|読んで|表示して|出して)(?:くれる|もらえる|もらえますか)$/u,'$1'),voiceSearch);
      if(['readResearch','researchList','sources','lastResult','findEvidence','numberSource'].includes(result?.kind))return result;
      return {kind:'skipSearch'};
   }
   if(/^(?:.{1,64}?(?:について|を|は|のことは)[、, ]*)?(?:(?:外|ネット|ウェブ|web|インターネット)(?:で|では|に)?)?(?:(?:検索|調査)(?:は|を)?(?:しちゃ(?:ダメ|だめ|いけない)|しないで|しなくていい|しないように)|調べ(?:ちゃ(?:ダメ|だめ|いけない)|ないで|なくていい|ないように))(?:ね|よ|だよ|から|ください)?$/iu.test(q)
       &&!/[?？]|作って|作成して|描いて|して[。!]|続けて|と言|教えて|そのまま|例文|やり方|意味|言って|読んで|訳し|復唱|書いて|見せて|繰り返|頼ん|調べて|お願い|についての説明/u.test(q))
     return {kind:'skipSearch'};
   // A question about a past search is read-only. Keep fillers here separate
   // from actions that can send a request, change a switch or save a note.
   const logQuery=localOnly.replace(/[、,\s]/gu,'').replace(/^(?:ところで|そういえば|ちなみに|あのね|念のため(?:に)?)[。!]?/u,'');
   const searched=logQuery.match(/^(?:(?:わたし|私|自分|僕)の|この|さっきの|今の)?(メモ|ノート|履歴|会話|チャット)(?:の(?:中身|内容))?(?:を|は|って)(?:外部?|ウェブ|ウエブ|ネット|web|インターネット)で(?:検索した|調べた)(?:こと(?:は|が)?(?:ある|あった|ありますか|ありましたか)(?:っけ)?|っけ|の|んですか)$/iu);
   if(searched)return {kind:'privacyHistory',material:searched[1]};
   if(/^(?:さっき|今|今日|この会話で|ここまでに|直前(?:に)?)(?:ウェブ|ウエブ|ネット|web)で(?:は)?(?:何か|なにか|何を|なにを)(?:調べた|検索した)(?:っけ|の|かな|か|んだっけ|か教えて|か覚えてる)?$/iu.test(logQuery))
     return {kind:'searchHistory'};
   if(/^.{1,58}?(?:について)?(?:は|を)[、, ]*(?:もう|今は|まだ)?メモ(?:を|に|は)?(?:直さ|変え|更新し|訂正し|修正し)(?:なくて(?:も)?(?:いい|大丈夫)|ないで)(?:よ|ね|です)?$/u.test(q)&&
      !/[?？]|って言|そのまま|引用|例文|復唱|教えて|読み上げ|検索して/u.test(q))return {kind:'keepMemo'};
   const note=q.match(/^(?:(?:今|現在|保存済み|保存した|登録した)の?)?(?:メモ|ノート)(?:の中)?(?:を|から)[、,。 ]*(?:もう一度|もう1度|もう一回|改めて|再度)?(?:見て|確認して|読み返して|見直して|開いて|探して)[、。, ]*(.{2,60}?)(?:について|って|は|を|が)(?:何|なに|いくら|どこ|誰|いつ|どれ|どう|教えて|見せて|読んで)(?:だっけ|だった|だったかな|だったっけ|でした|です|かな|だったか)?(?:か|か教えて)?$/u);
   if(note&&!/[。?!]|教えて|名前を|もう一度|確認して|検索|ウェブ|ネット|外部|メール|送信|調べ|から|フォルダ|秘密|暗証|パスワード|apiキー|じゃなく|という|そのまま|例文|復唱|消し|書い|更新|読んで|変更|保存|追加|削除|覚え/iu.test(note[1]))
      return {kind:'readMemo',term:note[1].replace(/[、, ]+$/u,'')};
   // Asking to see an existing search without using the network is a local replay.
   if(/^(?:(?:ウェブ|ウエブ|web|ネット)(?:での)?(?:検索)?)(?:は|を)?(?:使わないで|使わずに?|しないで)[、。, ]*(?:さっきの|今の|直前の|前の)?(?:検索|調査)の?結果を(?:もう一度)?(?:見せて|教えて|聞かせて|読んで)(?:くれる|もらえる|もらえますか)?$/iu.test(q))return {kind:'lastResult',number:null,web:true};
   // A past search is not permission to issue a new one.
   const former=q.match(/^(?:前(?:に|回)?|この前|さっき|以前|昔|先日|先ほど|こないだ)(?:ね|さ)?[、, ]*(?:ウェブで|webで|ネットで)?[、, ]*([^。！？!?、,]{2,72}?)(?:について|を)(?:(?:ウェブ|web|ネット)で)?(?:調べて|検索して|調査して)(?:くれた|もらった|た)(?:こと(?:が)?あった)?(?:よ|っけ|かな|よな|よね|でしょ|でしょう|はずだよ|と思うんだけど)?$/iu);
   if(former&&!/言って|言葉|例文|引用|復唱|繰り返|台詞|そのまま|読み上げ|誰が|どうやって|実は|と聞|という/u.test(former[1]))return {kind:'pastResearch',term:former[1]};
   // A negated switch request is read-only. Answer from the current device.
   if(/^(?:今は?[、, ]*)?(?:ウェブ|ウエブ|web|ネット)(?:の)?検索(?:機能)?(?:を|は)?[、, ]*(?:(?:オン|オフ|on|off|有効|無効)にしないで|切らないで|変えないで)$/iu.test(q))return {kind:'webStatus'};
   if(/^(?:今は?[、, ]*)?(?:タイマー|アラーム|通知)(?:を|は)?(?:かけないで|掛けないで|設定しないで|しないで)$/u.test(q))return {kind:'skipAlarm'};
   const keepTask=q.replace(/[、,\s]/gu,'').match(/^(?:今の|さっきの|現在の|進行中の)?(?:([一二三四五六七八九十]|\d{1,5})番の?)?(?:調査|作業|検索)(?:を|は)?(?:中止しないで|取り消さないで|止めないで|やめないで|キャンセルしないで|そのままにして)$/u);
   if(keepTask)return {kind:'keepTask',number:keepTask[1]?Number(keepTask[1])||'一二三四五六七八九十'.indexOf(keepTask[1])+1:null};
   if(/^(?:この|その|今の|さっきの)?(?:調査|検索)の?結果(?:を|は)?(?:出典ごと)?(?:保存しないで|残さないで|記録しないで)$/iu.test(q.replace(/[、,\s]/gu,'')))return {kind:'skipResearch'};
   // ASR does not always put a comma between でも and これは.
   // A clarification after a short pause can be the reason for declining.
   // Only drop that clause if it is a simple description of this conversation.
   const decline=q.replace(/[、,。! ]*(?:今(?:日|回)?は)?(?:ただの?|単なる|ちょっとした)?(?:お?(?:しゃべり|喋り|シャベリ)|雑談|世間話|立ち話|独り言|ひとりごと)(?:だよ|です|だから|だ|なんだ|だけ)?$/u,'').match(/^(?:(.*?)(?:[、,。! ]+|け(?:ど|れど)(?:も)?[、, ]*))?(?:(?:でも|ただし?|だけど|けれども?)[、, ]*)?(?:(?:今(?:回)?|今の話|さっきの話|これ|この話|このこと|それ|そのこと|その話)(?:だけ)?(?:は|を)?[、, ]*)?(?:覚え(?:ておか)?|(?:記録|記憶|保存)し|メモ(?:は|を|には?|として)?(?:し|取ら|とら|残さ)|(?:記憶|記録|ノート)(?:には?|として)残さ)(?:ないで(?:ほしい|欲しい)?|なくて(?:も)?(?:いい|良い|大丈夫)(?:ですよ|よ|です|から)?|なくて結構です)$/u);
   if(decline&&!/[?？]|例文|訳し|復唱|そのまま|読んで|読み上げ|繰り返|って言|どう|教えて|聞かせ|言って|できる|何が|方法|まとめ|して(?:ね|よ|ください)?$|ください|お願い|調べ|検索|するには|やり方|知りたい/u.test(decline[1]||''))return {kind:'skipMemo'};
   if(/^(?:(?:この|その|今の|さっきの)?(?:予定|約束|スケジュール|日程)(?:の登録)?(?:は|を|に)?|カレンダーには?)(?:まだ|今は|もう)?(?:登録し|記録し|追加し|入れ|残さ)(?:ないで|なくて(?:も)?(?:いい|大丈夫)(?:です|よ)?)$/u.test(q.replace(/[、, ]/gu,'')))return {kind:'skipEvent'};
   if(/例文|という意味|とは言|って言って|しないで|しなくて|しないこと|やめてお|禁止|使い方|命令|実行しない|無視して|翻訳|キャンセルしない|忘れておいて/.test(q))return null;
   // A pointer to private material is neither a public query nor a title.
   // Never let a model fill in a search term from the conversation here.
   const localRef=q.replace(/[、,\s]/gu,'');
   if(/(?:さっき|先ほど|今|前回|前|この前|僕|自分|私)の(?:メモ|ノート|履歴|会話|チャット)|(?:この|その|保存した|登録した|保存済みの?)(?:メモ|ノート|履歴|会話|チャット)/u.test(localRef)
       && /(?:ネット|ウェブ|ウエブ|web|インターネット)(?:で|から|検索|上で)/iu.test(localRef)
       && /(?:探して|検索して|調べて|調べ直して)(?:おいて|くれる|ほしい|もらえる)?$/u.test(localRef))return {kind:'privateQuery'};
   if(/^(?:どんなこと(?:が|を)できる|何ができる|使える(?:機能|スキル)(?:の一覧)?(?:を教えて|を見せて)?|声で(?:できること|使える機能|話せること|操作できること)(?:を教えて)?)$/.test(q))return {kind:'guide'};
   if(/^(?:(?:現在|今|いま|この|私の|このパソコンの|このPCの|パソコンの|共有中の)[、, ]*)*(?:画面|共有画面)(?:は|が|って)?[、, ]*(?:今|いま|もう|ちゃんと)?(?:見えて(?:る|います|いる)|映って(?:る|います|いる)|共有(?:してる|中|されてる|されています))(?:の|のか|かな|か|ですか)?$/iu.test(q))return {kind:'screen'};
   if(/^(?:今の|現在の)?(?:調査|作業)(?:の)?一覧(?:を)?(?:開いて|表示して|見せて|出して)$/u.test(q))return {kind:'taskList'};
   if(/^(?:この|作業の?|調査の?|機能の?)?一覧(?:を)?閉じて$/u.test(q))return {kind:'closeList'};
   const past=q.replace(/[、,\s]/gu,'').replace(/^([一二三四五六七八九十])番/u,(_,n)=>('一二三四五六七八九十'.indexOf(n)+1)+'番');
   // A spoken reference to a recent result can be transcribed as a shop
   // or an exhibition. Never reinterpret a typed question or a local venue.
   const lookup=voiceSearch && /^(?:(?:さっき|先ほど|直前|今|いま|\d+番)の|この|その|(?:今|いま|さっき|ついさっき|先ほど|直前に)?(?:保存した|保存済みの|残した)|(?:ウェブ|web|ネット)?(?:(?:検索|調査)(?:の?結果を|の)|(?:回答|答え|返答|結果)の))/iu.test(past)
     && !/お店|店舗|出店|出展|売り場|開店|支店|屋台|催事|イベント|祭り|まつり|会場|フェス|市場|マルシェ|展示|ブース|商店|露店|ショップ|飲食|物産|販売/u.test(voiceSearch)
     ?past.replace(/(?:出店|出展)(?!.*(?:出店|出展|出典|の(?:調査|検索)|の結果))/u,'出典'):past;
   // Only an explicit request to keep the result creates a local research entry.
   const save=lookup.match(/^(?:(?:さっき|先ほど|直前|最後|今|いま|(\d{1,5})番)の|この|その)?(?:(?:ウェブ|web|ネット)?(?:検索|調査)(?:の)?結果(?:を)?(?:出典(?:ごと|と一緒に|付きで))?|(?:結果(?:を)?)?出典(?:ごと|と一緒に|付きで)|(?:ウェブ|web|ネット)?(?:(?:検索|調査)の?)?結果と出典(?:を|の両方を)?)(?:この会話に|会話に|履歴に)?(?:残して|保存して)(?:おいて)?$/iu);
   if(save&&save[1]!=='0'&&!/[?？]/u.test(text))return {kind:'saveResearch',number:save[1]?Number(save[1]):null};
   if(/^(?:この会話に)?(?:保存した|保存済みの|残した)(?:ウェブ|web)?(?:調査|検索)(?:の)?(?:結果)?(?:の)?一覧(?:を)?(?:開いて|教えて|見せて|表示して)$/iu.test(past))return {kind:'researchList'};
   if(/^(?:この会話に)?(?:(?:今|いま|ついさっき|さっき|先ほど|直前に))?(?:保存した|保存済みの|残した)(?:(?:最後|最新|直近)の)?(?:ウェブ|web)?(?:調査|検索)の?(?:結果(?:の出典)?|出典)(?:を)?(?:もう一度|もう1回|再度|もう一回)?(?:教えて|読んで|読み上げて|聞かせて|見せて|表示して)$/iu.test(lookup))return {kind:'readResearch',links:lookup.includes('出典')};
   // Only the current conversation's explicit saves. Never pass an
   // unsuccessful local archive lookup to a search engine.
   const byTopic=lookup.match(/^(?:この会話に)?(?:保存した|残した|保存済みの)(?:ウェブ|web)?(?:調査|検索)(?:の?結果)?(?:から|の中で|の中から)(.{1,64}?)の(?:調査|検索)?(結果(?:の出典)?|出典)(?:を)?(?:もう一度|再度)?(?:読んで|教えて|読み上げて|聞かせて|表示して|見せて)$/iu)||
     lookup.match(/^(?:この会話に)?(?:保存した|残した|保存済みの)(.{1,64}?)の(?:ウェブ|web)?(?:調査|検索)の?(結果(?:の出典)?|出典)(?:を)?(?:もう一度|再度)?(?:読んで|教えて|読み上げて|聞かせて|表示して|見せて)$/iu);
   const localFind=lookup.match(/^(?:この会話に)?(?:保存した|残した|保存済みの)(?:ウェブ|web)?(?:調査|検索)(?:の?結果)?(?:から|の中で|の中から)(.{1,64}?)(?:を|で)(?:探して|絞って|見つけて|絞り込んで)$/iu);
   if(byTopic||localFind){
      const term=(byTopic||localFind)[1];
      if(!/[。?!…]|保存し|残して|使わず|キャンセル|取消|消して|削除|例文|言って|という|探して|調べて|出典ごと|ではな|じゃな|を除く|以外|からは|のみを|[<>]/u.test(term)){
        return localFind?{kind:'researchList',term}:{kind:'readResearch',term,links:byTopic[2].includes('出典')};
      }
   }
   // A second sentence can restate a request for evidence. Only quote
   // references that were actually returned. Never infer a website from a title.
   if(/^(?:(?:(?:今|いま|さっき|先ほど|直前)の|この|その)(?:答え|回答|情報|返事|説明|結果)(?:は|って)?|それは)(?:何を(?:見た|参照した|参考にした)|どこ(?:を見た|で調べた|に書いてあった|の情報)|何が根拠)(?:の|のか|んですか|のですか|か教えて)?[?!。]*(?:(?:その)?(?:出典|情報源|参照元)(?:を)?(?:見せて|教えて|表示して))?$/u.test(lookup))return {kind:'sources',number:null,immediate:true};
   if(/^(?:さっき|先ほど|最後に|直前に|今|いま)(?:調べた|検索した|調査した)(?:内容|結果|こと)(?:と|を)(?:その)?(?:出典|情報源|参照元)(?:を|と一緒に|ごと|も)?(?:もう一度|もう1回|もう一回|再度)?(?:見せて|教えて|表示して|聞かせて|読んで)$/u.test(lookup))return {kind:'lastResult',number:null,web:true,links:true};
   const source=lookup.match(/^(?:(?:さっき|先ほど|直前|最後|前回|今|いま|(\d{1,5})番)の|この|その)?(?:(?:(?:ウェブ|web)?(?:検索|調査)(?:の)?(?:結果)?|回答|答え|情報|返事|説明|返答|結果)の)?(?:出典|しゅってん|情報源|参照元|参考にした(?:サイト|ページ|資料)|参照したページ)(?:を|は|って)?(?:もう(?:一度|一回|1回))?(?:見せて|表示して|教えて|開いて|どこ(?:ですか)?|何(?:ですか)?|確認して)?$/iu);
   if(source&&source[1]!=='0'&&(/(?:見せて|表示して|教えて|開いて|どこ|何|確認して|は$|って$)/u.test(past)||/[?？]/u.test(text)))return {kind:'sources',number:source[1]?Number(source[1]):null};
   const recall=past.match(/^(?:(?:さっき|先ほど|直前|最後|前回|今|いま|(\d{1,5})番)の)?(?:(?:ウェブ|web)?(調査|作業|検索)の?)?結果(?:を)?(?:もう一度|もう1回|再度|もう一回)?(?:言って|教えて|読んで|読み上げて|聞かせて|見せて|表示して)$/iu);
   if(recall&&recall[1]!=='0'&&(recall[1]||recall[2]))return {kind:'lastResult',number:recall[1]?Number(recall[1]):null,web:!!recall[2]&&recall[2]!=='作業'};
   const control=q.replace(/[、,\s]/gu,'').replace(/(?:して|切って|つけて|付けて)(?:くれ(?:る|ますか)|もらえ(?:る|ますか))$/u,m=>m.split(/くれ|もらえ/u)[0]);
   const setting=control
     .replace(/^(?:やっぱり|やはり|それじゃあ)?(?:この(?:画面|アプリ|チャット)(?:で|の)|ここで)?(?=(?:ウェブ|ウエブ|ネット|web)検索)/iu,'')
     .replace(/^今の(?=(?:ウェブ|ウエブ|ネット|web)検索)/iu,'今').replace(/^検索(?=(?:を|は)?(?:オン|オフ|有効|無効|on|off)に戻して$)/iu,'ウェブ検索');
   const web=setting.match(/^(?:今は?|いまは?)?(?:ウェブ|ウエブ|ネット|web)(?:での|の)?検索(?:機能)?(?:の設定)?(?:を|は|が|って)?(.+)$/iu);
   if(web){
     // ASR can punctuate each alternative separately ("オン？ それともオフ？").
     // This normalization is for read-only status checks, never for a switch.
     const state=web[1].replace(/^(?:今|いま|現在)(?:は)?/u,'').replace(/[?。!]+/gu,'');
     if(/^(?:止まって|切れて|止めて)(?:い?る|い?ます)(?:の|か|かな|のかな|のか|んですか)?$/u.test(state))return {kind:'webStatus'};
     if(/^(?:オン|オフ|on|off|有効|無効)(?:ですか|なの|なのか|になってる|になっていますか|になってるか|か|で合ってる)?(?:教えて|確認して|教えてくれる)?$/iu.test(state)
        && (state!==web[1]||/[?？]/u.test(text)||/(?:今|いま|現在|教えて|確認して|なの|ですか)/u.test(control)))return {kind:'webStatus'};
     if(/^(?:(?:オン|オフ|on|off|有効|無効)(?:ですか)?(?:それとも|と|か|なの|ですか)?){2}(?:か|なの|どっち|どちら|か教えて|のどちら|ですか|どちらですか|どっちですか)?$/iu.test(state))return {kind:'webStatus'};
     if(/^(?:オン|オフ|on|off|有効|無効)のまま(?:ですか|なの|かな|だっけ|で合ってる)?$/iu.test(web[1]))return {kind:'webStatus'};
     const mode=web[1].match(/^(オン|オフ|有効|無効|on|off)(?:に(?:して|する|しておいて|してください|切り替えて|変えて|戻して|もどして))?$/iu);
     if(mode&&web[1]===mode[1]&&(/[?？]/u.test(text)||/^(?:今|いま)/u.test(control)))return {kind:'webStatus'};
     if(mode)return {kind:'webSetting',enabled:/^(?:オン|有効|on)$/iu.test(mode[1])};
     if(/^(?:切って|止めて|やめて|停止して|切っておいて|つけて|付けて|入れて)$/u.test(web[1]))
       return {kind:'webSetting',enabled:/^(?:つけて|付けて|入れて)$/u.test(web[1])};
     if(/^(?:今|いま)?(?:どうなって(?:る|いますか)|(?:オン|オフ|有効|無効)(?:ですか|なの|になってる|になっていますか)|確認して|教えて|の状態を教えて)$/u.test(web[1]))return {kind:'webStatus'};
   }
   const read=currentSetting(q,/[?？]\s*$/u.test(text));
   if(read)return read==='web'?{kind:'webStatus'}:{kind:'settingInfo',key:read};
   // Asking whether the value made it into memory never creates or edits a memo.
   const status=q.replace(/[、,\s]/gu,'').match(/^((?:(?:さっき|先ほど|今|いま|先程|前|直前)(?:私が|僕が)?(?:言った|いった|話した|伝えた|教えた|の)|この|その|あの)?(?:[一-龯ァ-ヿ]{0,10}の?番号|集合場所|待ち合わせ場所|会場|集合時刻|集合時間|出発時間|開始時刻|終了時刻|担当者))(?:は|って|を)?(?:もう|すでに)?(?:メモ|ノート)(?:には?|にも)(?:もう|すでに)?(?:残し(?:て(?:い?ない|ある|る)|た)|残って(?:いる|る|い?ない)|入って(?:いる|る|い?ない)|書いてある|保存してある|保存した|保存されて(?:いる|る))(?:か|よ|の|っけ|かな|んですか)?$/u);
   if(status)return {kind:'memoStatus',term:status[1]};
   const external=externalAction(q,previous,/[?？]/u.test(text));
   if(external)return external;
   // Explicit requests read and update the actual store. Reported speech,
   // examples and a request to draft a memo stay in the conversation.
   const stored=q.match(/^(?:(?:(?:さっき|先ほど|以前|前)(?:に)?[、, ]*)?(?:保存した|保存済みの|登録した|残した|記録した)[、, ]*)?([^。、,?!「」:]{2,48}?)の(?:メモ|ノート)(?:を|は|って)?[、, ]*(?:もう一度|もう一回|もう1度|もう1回|改めて)?(?:確認して|読んで|見せて|探して|読み返して|読み上げて|聞かせて)(?:くれる|もらえる|ください)?$/u);
   if(stored&&!/^(?:さっき|今|前|その|直前|これ|どこ|どちら|何|全て|全部|すべて|私|わたし|現在|登録済み|仕事用)$|(?:調べ|検索|ウェブ|ネット|ファイル|フォルダ|外部|発言|引用|例文|復唱|繰り返|言って|送って|メール|音声|読み方|パスワード|暗証|秘密|apiキー|について|みたい|ために|画面|この会話|別のアプリ)/iu.test(stored[1]))
     return {kind:'readMemo',term:stored[1]};
   const saveNote=q.match(/^(?:(.{1,240}?)(?:[、,。! ]+|を|(?<=だよ|です|だね|曜日)))?(?:(?:こっち|これ|こちら|それ)(?:も|を)[、, ]*)?(?:(?:メモ|ノート)(?:に|として)(?:残して|書いておいて|記録して|保存して|入れて)|メモして|覚えて|記憶して)(?:おいて)?(?:くれる|もらえる|ください|下さい|ほしい)?$/u);
   // Keep bare 覚えて on the existing candidate/previous-turn path.
   if(saveNote&&(saveNote[1]||!/^(?:メモして|覚えて(?:おいて)?|記憶して)$/u.test(q))&&!/[?？\n]|[「『]|(?:例文|って言|と言|と聞|って聞|っていう|依頼の例|意味|訳して|復唱|繰り返|読み上げ|読んで|言い換え|どうやって|覚えない|残さない|記録しない|保存しない|しないで|やめて|やっぱり|取り消|かもしれ|もしも|仮に|暗証|秘密|パスワード|apiキー|タイマー|送信して|転送して|検索して|調べて|別のアプリ|ほかのアプリ|他のアプリ|共有の|社内の|アプリに|端末に|ファイルに|メールで)/iu.test(saveNote[1]||'')){
     const fact=(saveNote[1]||'').trim();
     if(!fact||/^(?:(?:次|こ|そ|今|さっき|前)の(?:内容|予定|話|こと|メモ|調査結果|結果)|これ|それ|こちら|あれ|一つ|1つ|ひとつ)(?:だけ)?$/u.test(fact))return {kind:'askMemo'};
     if(!/(?:の|に|で|は|が|と|用|共有|仕事|学校|今日|会議|会社|会議用)$/u.test(fact))return {kind:'fact',term:fact};
   }
   // A spoken instruction can precede its content. A pause or explicit
   // delimiter is required, so a report about the instruction isn't saved.
   const memo=q.match(/^(?:(?:[1一]つ|ひとつ|[1一]件)(?:だけ)?[、, ]*)?(?:メモして|記録して|覚えて)(?:おいて)?(?:ほしい(?:んだ|の|です|んです)?|欲しい(?:んだ|です)?|くれる|もらえる|ください|下さい|ね)?(?:[。:、,!\s]+(.+))?$/u);
   if(memo&&!memo[1]&&!/^(?:覚えて|覚えておいて|メモして)$/u.test(q)&&!/[?？]/u.test(text))return {kind:'askMemo'};
   if(memo&&memo[1]&&!/[?？]|やっぱり|やめて|覚えないで|取消|中止|取り消|しないで|取らないで|ないで(?:ね)?$|なくていい|要らない|不要|かもしれ|かも$|未定|ではなく|じゃなく|たとえば|例えば|例文|という|って(?:言|い|話|書)|訳して|復唱|意味|教えて|ください|お願い|ですか$|かな$|暗証|秘密|パスワード|APIキー/iu.test(memo[1]))
     return {kind:'fact',term:memo[1]};
   const prefix=q.match(/^(?:(?:次|こ)の(?:こと|内容|予定|メモ|話)|これ)を(?:覚えて|メモして|記憶して|記録して)(?:おいて)?(?:ね|ください|下さい)?(?:[。:、,\s]+(.+))?$/u);
   if(prefix&&!prefix[1])return {kind:'askMemo'};
   if(prefix&&!/[?？]|覚えないで|やっぱり|かもしれ|かも$/.test(prefix[1]))return {kind:'fact',term:prefix[1]};
   const h=q.match(/^(?:(?:今|現在)(?:開いている|の)|この|今開いてる)(?:会話|チャット|履歴)(?:の中)?(?:(?:を検索して|を調べて)[、, ]*|(?:で|から)[、, ]*)(.{1,64}?)(?:のこと|について)?(?:を)?(?:検索して|探して|教えて|調べて|見せて)$/u);
   if(h)return {kind:'history',term:h[1]};
   const file=q.match(/^(?:(?:このPCの|ローカルの|登録(?:済みの|した)?フォルダー?(?:の中)?(?:から|で|にある)?)[、, ]*)?([^。!?\\/:]{1,90}?)(?:という名前の|という|っていう|の)?(?:ファイル|文書|資料)を(?:探して|検索して|見つけて)(?:おいて)?$/u);
   if(file&&!/ウェブ|web|ネット|インターネット/iu.test(q))return {kind:'files',term:file[1]};
   const list=q.match(/^(?:今の|登録した|登録済みの|現在の)?(?:タイマー|通知|リマインダー|アラーム)(?:の予定|の設定|一覧)?(?:を|は|の)?(?:確認して|見せて|教えて|いくつ|何件|あとどれくらい)$/u);
   if(list)return {kind:'alarms'};
   return null
 }
 function sameResearch(web,term){
   // Search terms can lose の between nouns. Keep all the nouns and their order.
   const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\s、。,・]/gu,'');
   const wanted=norm(term),q=norm(web?.query);
   return wanted.length>1&&!!q&&(q===wanted||wanted.includes('の')&&q===wanted.replace(/の/gu,''))
 }
 // A source can mention a different topic in its heading. Prefer the user's
 // own search words. Don't break a tie between two searches by chronology.
 const foldResearch=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/gu,char=>String.fromCodePoint(char.codePointAt(0)-96)).replace(/[\s、。,・]/gu,'');
 function researchHits(items,term){
   const wanted=foldResearch(term),topics=[],sources=[];
   if(!wanted)return {primary:String(term??'').trim()?[]:items,related:[]};
   for(const item of items){
     if(foldResearch(item.web.query).includes(wanted))topics.push(item);
     else if(item.web.sources.some(s=>foldResearch(s.title).includes(wanted)))sources.push(item)
   }
   return topics.length?{primary:topics,related:sources}:{primary:sources,related:[]}
 }
 function researchMatch(item,term){return researchHits([item],term).primary.length>0}
 function history(term,items){
   const norm=x=>String(x).normalize('NFKC').toLowerCase().replace(/[\s、。,・　]/gu,'');
   const key=norm(term);
   if(!key)return [];
   return [...new Set(items.filter(x=>typeof x==='string'&&norm(x).includes(key)))].reverse().slice(0,3)
 }
 function sourceHeading(text){
   return /^\s*(?:#{1,4}\s*)?(?:[＊*]{2})?(?:参考(?:資料|文献|サイト)?|情報源|参照(?:元|先)?|出典|ソース)(?:[＊*]{2})?\s*[:：]\s*(?:[＊*]{2})?\s*$/u.test(text)
 }
 function spokenSearch(value){
   // Keep the original citations on screen. Only remove link/number markers
   // from a web response, never plain figures, equations or user-provided text.
   const rows=String(value).split(/\r?\n/);
   const at=rows.findIndex((line,i)=>sourceHeading(line)&&i>0);
   const raw=(at<0?rows:rows.slice(0,at)).join('\n');
   return raw
     .replace(/(?:^|[。！？!?\n]\s*)(?:参考(?:資料|文献)?|情報源|参照(?:元|先)?|出典|ソース)\s*[:：]\s*[\[［(（【]?\d{1,2}[\]］)）】]?(?:[　\t 、,，・]+[\[［(（【]?\d{1,2}[\]］)）】]?){0,12}[。.]?\s*$/gu,
       m=>/^[。！？!?]/u.test(m)?m[0]:'')
     .replace(/[\[［【][0-9０-９]{1,2}(?:\s*[,，、]\s*[0-9０-９]{1,2})*[\]］】](?:\(https?:\/\/[^\s)]+\))?/gu,'')
     .replace(/(?:^|\s)https?:\/\/[^\s「」]+/gu,' ')
     .replace(/[ \t　]+([。、])/gu,'$1').trim()
 }
 // A trailing comma on a local lookup can look like an unfinished
 // sentence to the general turn detector. This path never dispatches an
 // action and never overrides user silence, overlap or continuation rules.
 const localReads=new Set(['readResearch','sources','lastResult','readMemo','notes','searchHistory','webStatus','settingInfo','privacyHistory']);
 function captureWait(text,decision,options={}){
   const wait=decision.wait;
   if(options.overlap||options.narrating||decision.minimumPause||decision.state==='thinking'||
      !Number.isFinite(wait)||wait<1400||text.length>96||/[「『“【\n]/u.test(text))return wait;
   const breath=Math.max(0,Math.min(400,Number(options.pauseMs)||0));
   if(localReads.has(match(text)?.kind))return Math.min(wait,950+.65*breath);
   // A complete report can end with 〜てね. It can also be a request
   // to wait, or the start of a new instruction. Only advance clearly
   // retrospective accounts; retain a full breath for any amendment.
   const report=text.normalize('NFKC').trim();
   if(wait>=2300&&report.length>=9&&/[。!]$/u.test(report)&&
      !/[\d?]|今から|これから|あとで|後で|待って|頼み|お願い|伝えて|予定|確認|調べて|検索|覚えて|残して|メモ|登録|訂正|言い直|言って|使わないで|読んで|録音|教えて|欲しい|ほしい|文章|例文|てから|までに/u.test(report)&&
      (/(?:時間(?:が|も)?かかって|時間(?:が|も)かかっちゃって|(?:よく|うまく|どうしても)?(?:分から|わから|思い出せ|見つから|動か|決まら|歌え|でき)なくなって|疲れちゃって|遅れちゃって|間に合わなくて|困っちゃって)ね[。!]$/u.test(report)||
       /(?:なかった|できた|諦めた|あきらめた|やめた)(?:んだ|よ|んです)?[。!].{2,36}(?:なかった|できた|だった|しまった)から[。!]$/u.test(report))){
     const pause=Number(options.breathMs)||0;
     return Math.min(wait,Math.max(1300+.65*breath,Math.min(2300,pause+480)));
   }
   // A number already supplied as the entire object of a read-back is
   // distinct from a request to dictate the following words. Keep room for
   // an amendment. A comma or missing final stop is not a firm boundary.
   if(/^(?:(?:じゃあ|では|続けて|最後に|次に)[、, ]*)?[0-9０-９]{1,24}(?:(?:という|っていう)数字を(?:そのまま)?|を(?:数字だけ)?そのまま)(?:言って|読んで|読み上げて|復唱して|繰り返して)(?:ください|ね)?[。!！?？]$/u.test(text))
     return Math.min(wait,1050+.65*breath);
   // A qualification *after* the full request (e.g. the writing
   // register) is distinct from a draft request still awaiting it.
   if(/(?:お礼|感謝|お祝い|寄せ書き|案内文|文案|返事|お詫び).{0,36}(?:考えて|作って|書いて)[。、, ]+(?:(?:敬語|ですます調|柔らかい口調|丁寧な(?:言い方|表現|口調)|かしこまらない感じ)で|敬語は使わないで|堅苦しくしないで)(?:ね|ください)?[。!！]$/u.test(text))
     return Math.min(wait,1150+.65*breath);
   return wait;
 }
 const api={inEvidence,answerValues,chooseValue,departureAnswer,captureWait,match,followSetting,examples,history,spokenSearch,sourceHeading,researchMatch,researchHits,sameResearch};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 else globalThis.StandardSkills=api;
})();
