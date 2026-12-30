'use strict';
// Standard integrates the same duplex.js and voice_context.js as the daily app.
// Keep engine files byte-identical. Only the integration policy lives here.
(()=>{
 const node=typeof module!=='undefined'&&module.exports;
 const d=node?require('./duplex.js'):StrataDuplex;
 const context=node?require('./voice_context.js'):StrataContext;
 const facts=node?require('../optional/workspace/voice_facts.js'):StrataFacts;
 const base=d.endpoint;
 const classify=d.interruption;
 function interruption(text,options={}){
   const phrase=String(text).normalize('NFKC').replace(/[\s、,。.!]/gu,'');
   if(/^(?:そこで|ここで|その辺で|そのへんで|そこまでで|今の(?:読み上げ|返事)を)(?:いったん|一旦|もう)?(?:止めて|とめて|やめて|ストップ|停止して)(?:ね|よ|ください|下さい)?$/u.test(phrase))return 'stop';
   if(options.overlap&&/^(?:うん|ううん|ええ|はい|うむ|んみ|んん|んっ|ん|うんっ){1,4}(?:ストップ|すとっぷ|止めて|とめて|やめて)(?:ね|ください)?$/u.test(phrase))return 'stop';
   if(options.overlap&&/^(?:んみ|うん|んん|んっ|ふむ){2,3}$/u.test(phrase))return 'ack';
   return classify(text,options);
 }
 const options={contextMemory:true,contextRefs:true,contextMode:'auto',contextShift:true,turns:12};
 function endpoint(text,o={}){
   const result=base(text,o);
   if(result.state==='thinking')return result;
   // Mark a deliberate hold for an unfinished request. A later estimate
   // of conversational pace can extend it but must not submit it earlier.
   const hold=(ms,state='uncertain')=>({...result,state,minimumPause:ms,wait:Math.max(result.wait,ms)});
   const q=d.clean(text);
   if(!/[?？]/u.test(text)&&(/(?:曜日|時刻|時間|日程|日付|場所|会場|担当者|金額|番号)(?:だけ|を|の)?(?:訂正|変更|修正)(?:します|です|するね|するよ)$/.test(q)||
       /(?:午前|午後|\d時|曜日|時半).{0,36}(?:行います|あります|開きます|決めました|にします|に決まりました)$/.test(q)))
     return hold(1520);
   if(o.overlap)return result;
   if(!/[?？]/u.test(text)&&/(?:直前|直後|途中|帰り道|その時|そのとき)にね$/u.test(q))return hold(1320,'continue');
   // Allow a speaker to dictate the time and venue before asking to save a plan.
   if(!/[?？]/u.test(text)&&/(?:曜(?:日)?(?:の)?(?:午前|午後)?[0-9一二三四五六七八九十]{1,2}時(?:半|[0-9一二三四五六七八九十]{1,3}分)?|(?:会場|集合場所)は[^、。!?？]{1,20}(?:ホール|センター|館|駅|広場|公園|ギャラリー|会議室))$/u.test(q))return hold(1550);
   if(!/[?？]/u.test(text)&&/^(?:えっと|ええと|えーと|あの|ごめん)[、, ]*もう(?:一度|1度|1回|一回)$/u.test(q))return hold(1440,'continue');
   if(/^(?:この|次の)数字を(?:そのまま)?(?:読んで|読み上げて)(?:ね|ください)?$/u.test(q))return hold(1960,'continue');
   if(/^(?:この|次の)数字を(?:そのまま)?(?:読んで|読み上げて)(?:ね|ください)?[、,。: ]*[0-9一二三四五六七八九十〇零、, ]{1,9}$/u.test(q))return hold(1280);
   if(/^(?:あと|後)[0-9一二三四五六七八九十百]{1,5}(?:分|時間)(?:ほど|くらい|ぐらい)?で(?:到着します|着きます|着く|着く予定です)$/u.test(q)&&!/[?？]/u.test(text))return hold(1580);
   // A command after this pause is material for repetition. Hold it
   // together even if the recognizer closed the first clause with a full stop.
   if(/^(?:(?:あの|では|じゃあ|えっと|ねえ)[、, ]*)?(?:そっくり)?(?:このまま|そのまま)(?:復唱して|繰り返して|くり返して|くりかえして)(?:ね|ください|下さい|くれる)?$/u.test(q))return hold(2110,'continue');
   if(!/[?？]/u.test(text)&&/(?:[0-9一二三四五六七八九十]時(?:半|[0-9一二三四五六七八九十]+分)?|正午)から.{0,32}(?:時間|分).{0,20}[0-9一二三四五六七八九十]+回/u.test(q)&&
      /(?:回|回連続|ずつ|休憩|休けい|休む|休憩です|休み|休憩は未定|まだ決めてい?ません|まだ決めてい?ない|休憩を入れます)$/u.test(q))return hold(1510);
   // Thanks can be followed by a farewell or one last request. Give a
   // speaker who has already paused mid-sentence time to finish. Do not
   // slow down brief exchanges or the speaker interrupting playback.
   if(o.recentGap>=650&&/^(?:どうも|本当に|ほんとに)?ありがとう(?:ございます|ね)?$/u.test(q))
     return hold(Math.min(1210,Math.max(1010,o.recentGap+180)));
   // A second clause can ask to show sources for this answer.
   if(/^(?:(?:今|いま|さっき|先ほど|直前)の|この|その)(?:答え|回答|情報|返事|説明|結果)(?:は|って)?(?:何を見た|どこで調べた|何を参考にした)(?:の|んですか|のですか)?$/u.test(q))return hold(1070);
   // An isolated 「続けて」 can introduce another request. Keep the
   // fast path for a paused response or an actual interruption.
   if(!o.canResume&&/^(?:続けて|つづけて|ついでに)$/u.test(q)&&!/[?？]/u.test(text))return hold(1130);
   if(/^(?:(?:じゃあ|今は|今度は|ここからは|もう|そろそろ|ちょっと)[、, ]*){0,4}相談に(?:乗|の)って(?:ほしい|ください|ね)?$/u.test(q)&&!/[?？]/u.test(text))return hold(1560);
   // An alternative can follow a pause that ASR punctuates as a question.
   // Wait only for the first option. A complete pair keeps its usual timing.
   if(/^(?:(?:今|いま|現在)(?:の|は)?[、, ]*)?(?:(?:接続先|接続方法|接続中のサーバー)(?:は|って)?[、, ]*(?:ローカル|リモート|このPC|別の?PC)|(?:読み上げ|(?:ウェブ|ウエブ|Web)検索)(?:は|って)?[、, ]*(?:オン|オフ|有効|無効))$/iu.test(q))
     return hold(1050);
   // ASR may put a question mark after a self-correction. Listen for
   // the new value instead of defending the superseded one.
   if(/^(?:(?:あっ?|えっと|ごめん|いや|今のは|今の|さっきの|さっきのは)[、,。 ]*){0,3}(?:割引き?率|金額|値段|人数|個数|数量|時間|開始時刻|時刻|曜日|日付|日程|場所|名前|番号)(?:が|を|は)(?:違った|違ってた|間違った|間違えた|間違えました|間違ってた|間違ってました)$/u.test(q))return hold(1380);
   if(/^(?:(?:あっ?|あれっ?|いや|いえ|えっと|ごめん|ごめんなさい|今のは|さっきのは)[、,。 ]*){0,3}(?:違った|間違えた|間違ってた|間違えました)(?:なあ?|ね|よ|かも)?$/u.test(q)&&!/[?？]/u.test(text))return hold(1460);
   if(!/[?？]/u.test(text)&&/(?:枚|個|本|冊|通|組|箱|袋|つ)(?:ずつ|づつ)必要(?:です|なんだ|なの|だよ|だ|になります)?$/u.test(q))return hold(1390);
   if(!/[?？]/u.test(text)&&/^[1一](?:枚|個|本|冊|通|組|箱|袋|つ)(?:あたり|当たり)?(?:の?(?:値段|価格|代金|単価))(?:は|が)?[0-9一二三四五六七八九十百千]+円(?:だよ|です|だ)?$/u.test(q))return hold(1360);
   // Price per item vs package, a precision qualifier, or just the rate.
   // A speaker may pause before adding the unit count or the rounding rule.
   if(!o.overlap&&q.includes('円')&&q.length<90){
     const unit=/^[一1](?:個|つ|本|枚|冊|通|足|点)(?:あたり|当たり)?[、,]?[0-9一二三四五六七八九十百千]+円/u;
     if(unit.test(q)&&/を[、,]?[0-9一二三四五六七八九十百千]+(?:箱|袋|パック|束)[^。?]{0,18}(?:いくら|何円|合計は)(?:ですか|かな)?$/u.test(q))return hold(1400);
     if(/円[^。?]{0,22}引き?.{0,15}計算上(?:の金額は|は|で|だと)(?:いくら|何円)(?:ですか)?$/u.test(q))return hold(1240);
     if(unit.test(q)&&/円(?:かかる|かかります|です|だ|します)(?:んだ|よ|の|んです)?$/u.test(q))return hold(1420);
   }
   if(!o.overlap&&/^(?:今|前|さっき)の(?:お金の話|値段|合計|金額|説明|計算|条件)(?:を|は)?(?:使わないで|忘れて)(?:ね|ください)?(?:[。、, ]*あの)?$/u.test(q))return hold(1520);
   // An announced topic change is usually followed by the topic itself.
   if(/^(?:(?:じゃあ|さて|ちょっと)[、, ]*)?(?:話|話題)を(?:変え|かえ)(?:るね|ますね|るけど|るよ|ます|て)$/u.test(q)&&!/[?？]/u.test(text))return hold(1580);
   if(!/[?？]/u.test(text)&&/^(?:あのさ(?:あ|ぁ|ー)?|あのねえ?|ねえねえ|あのねあのね|(?:今|いま|さっき)[、, ]*(?:ちょっと|やっと)?(?:開け|開い|見|読み始め|調べ|確かめ|覗い|のぞい|試し)てみた(?:よ|の|んだ|けど|ら)?)$/u.test(q))return hold(1580,'continue');
   if(/^(?:どう|その|でもね|あのね|そうそう)$/.test(q)&&!/[?？]/u.test(text))
     return hold(1150);
   // The recognizer often adds a question mark at the pause in
   // 「いつ、どこで」. Only extend this short, paired question.
   if(q.length<=20&&/(?:は|って|が)[、,]?いつ$/u.test(q))return hold(840);
   if(/^(?:(?:うん|はい|じゃあ|それじゃあ?|今日は|今夜は|もう)[、,]*){0,4}(?:ここまで|この辺|このへん|終わり)に(?:しよ[うっ]?|しましょう|します)(?:か|ね|よ)?$/u.test(q))return hold(1160);
   // A plan stated in the future tense can be followed by a limit on
   // remembering it. Keep the final qualification in the same user turn.
   if(!/[?？]/u.test(text)&&/(?:明日|明後日|今夜|今日|来週|来月|週末|今度|あとで|後で|帰りに).{0,36}(?:買う|行く|会う|寄る|出かける|出る|作る|休む|乗る|始める|来る|出す|見る)(?:つもり|予定)?(?:だよ|なんだ|んだ|んです|よ|ね)?$/u.test(q))return hold(1470);
   if(!/[?？]/u.test(text)&&/(?:と(?:一緒に)?|を誘って|みんなで|家族で|二人で|ふたりで)[^。!?]{1,20}(?:に行く|に出かける|に会う)(?:つもり|予定)?(?:んだ|んです|つもり|予定|よ|ね|だよ)$/u.test(q))return hold(1240);
   if(/^(?:今(?:の話|回)?は?)?(?:記録し|保存し|記憶し|メモし|覚え)(?:なくて(?:も)?(?:いい|大丈夫)(?:ですよ|よ|から|です)?|ないで)(?:ね)?$/u.test(q))return hold(1280);
   // A leading memory instruction is still missing its payload. The
   // following phrase can have a second pause between its key and value.
   const memoLead=q.match(/^(?:(?:まず|じゃあ|では|あの|えっと)[、, ]*){0,2}(?:(?:[1一]つ|ひとつ|[1一]件)(?:だけ)?[、, ]*)?(?:メモして|覚えて|記録して)(?:おいて)?(?:ね|ください|ほしい(?:んだ|んです)?)?[、,。.:：!? ]*(.*)$/u);
   if(memoLead&&(!memoLead[1]||/^(?:[^。?!]{1,34})(?:は|が|って|については)$/u.test(memoLead[1])))return hold(1690);
   // A request to repeat the next words is incomplete until the words
   // arrive. Keep an extra breath after its first very short fragment.
   // Do not slow ordinary replies or a request to repeat a previous turn.
   const fragment=(node?require('../optional/workspace/voice_flow.js'):StrataFlow).quotedRequest(q);
   if(fragment!==null){
     if(!fragment || (fragment.length<=8&&!/[、,。?？!！]/u.test(fragment)&&!/[?？!！]/u.test(text)))
       return hold(fragment?1700:1840,result.state==='end'?'uncertain':result.state);
   }
   // Pauses in lists of people are often transcribed as question marks.
   const listing=/(?:のは|[一-龯]{2,7}は|さんと)[、,]?[一-龯ぁ-んァ-ヶー]{1,8}(?:さん|くん|君|先生|氏)$/u.test(q);
   if(listing)return hold(1300);
   // A short “which person/place?” is often qualified by “just the name”
   // on the very next breath. Reserve that breath only for bare questions.
   if(/^.{1,18}(?:のは|先は|人は|相手は|色は|担当は|場所は|名前は|会場は)[、, ]?(?:どこ|誰|だれ|何色|なにいろ|何|なに)$/u.test(q))
     return hold(1030);
   if(/[?？]/u.test(text))return result;
   // Reported facts can have a second clause specifying how to find
   // them. A closed 何分ですか remains a direct question.
   if(/(?:何分|何キロ|何メートル|いくら(?:かかる|掛かる|になる)?|何時|何年|何日|いつ|どこ)(?:なの)?か$/u.test(q))return hold(1280);
   // The speaker may pause before saying how we should thank someone
   // or finishing an embedded question. Leave complete questions alone.
   if(/(?:て|で)(?:くれた|もらった|くださった)(?:んだ|んです)(?:よ|けど)?$/u.test(q))
     return hold(1410);
   if(/(?:どっち|どちら|どれ|どの[^。?!]{1,10})(?:の(?:案|文|候補|方法))?(?:にした|にする|を使う|を選んだ|を選ぶ)か$/u.test(q))
     return hold(1150);
   // Wait for the actual topic after a stand-alone request for advice.
   // A completed question, overlap or instruction remains responsive.
   if(/^(?:(?:じゃあ|じゃ|では|えっと|あの|今度は|今は|ここからは|それじゃ|あと|ちょっと|ひとつ|一つ|1つ|だけ)[、, ]*){0,5}(?:相談|お願い|質問|助言|提案|アドバイス)(?:が|を)?(?:少し|(?:ひとつ|一つ|1つ)(?:だけ)?)?(?:です|欲しい|ほしい|お願い|頼みたい|いいかな)?$/u.test(q))
     return hold(1520);
   const lead=/^(?:おはよう(?:ございます)?|こんにちは|こんばんは|お疲れ(?:さま|様)(?:です)?|もしもし)[ー〜]*$/u.test(q);
   // A stated preference or change of plan may be followed by an
   // instruction about saving it. Allow the speaker to finish first.
   if(/(?:好きな|好みの|お気に入りの|苦手な).{1,14}(?:は|が).{1,21}$/u.test(q)&&
      !/(?:教えて|忘れて|覚え(?:て|ないで)|メモして|残して|してほしい|話し(?:て|たっけ)|してください|みて|しよう|いらない|いいよ|しなくて(?:も)?(?:いい|大丈夫)(?:です)?)$/u.test(q))
     return hold(1510);
   // Leave a breath for a qualifier after a declarative sentence. Do not
   // hold a complete request, a control, or a listener's backchannel.
   const follow=/(?:質問|相談|訂正|変更|修正|確認|お願い)(?:があります|です|します|しました)$/.test(q)||
     /(?:日時|日付|時間|場所|会場|時刻|発車|出発|到着|予定|午前|午後|会議|打ち合わせ|曜日).{0,62}(?:です|にします|に変えます|に直します|に(?:なった|変わった|決まった|代わった|決めた|変更した)(?:よ|んだ|んです)?)$/.test(q);
   // A second restriction often follows a short pause after a request
   // that already excludes a tool or method. Don't delay ordinary questions.
   if(/(?:せず|使わず|頼らず|つけず|付けず|らず|なしで|ないで|使えな|できな|使わな).{1,46}(?:工夫|方法|アイデア|案)(?:を|は|が)?[、, ]*(?:[一1]つ|ひとつ)(?:だけ)?(?:教えて|考えて|お願い)(?:ほしい|ください|くれる)?$/u.test(q))
     return hold(1450);
   // A planning preamble is commonly followed by a constraint (price, quantity, location).
   const planning=/(?:を|が|で)(?:探し|買い|見つけ|選び|決め|考え|覚え|知り|作り|調べ)たい(?:んだ|んです|な|なあ)?$/.test(q)||
     /(?:を|について|かを|かで)(?:考えて|探して|検討して|迷って)(?:い?る|います)(?:んです|んだ)?$/.test(q)||
     /(?:予算|条件|希望|質問|相談)(?:が|は|を)(?:ある|あります|あって|一つある)(?:んです|んだ)?$/.test(q);
   const clause=/(?:何|どこ|誰|なに|だれ|どれ|いつ|いくら|いくつ|どんな|どの|どう).{1,24}(?:った|いた|した|たの|だった|なの|いる|する|ある)か$/u.test(q)||
     /(?:ない|れる|する|やる|せる|なる)ようにしたい(?:んです|んだ)?$/u.test(q);
   // Short drafts are often qualified with a style after a long breath.
   // Wait only after the incomplete request, not again after its qualifier.
   if(/(?:お礼|お祝い|祝福|感謝|応援|文案|返事|案内文|伝言|寄せ書き).{0,10}(?:一言|ひとこと|ひと言|一文|短く)(?:だけ)?$/u.test(q))
     return hold(1580);
   const qualifier=/(?:言葉|文面|文章|返事|方法|案|プラン|例|アイデア|お礼|お祝い|寄せ書き|応援).{0,20}(?:挙げて|考えて|作って|書いて)(?:ください|ほしい)?$/.test(q)&&
     !/(?:で|に)(?:考えて|書いて)$/.test(q);
   if(planning||clause||qualifier)return hold(1450);
   if(lead||follow)return hold(lead?1180:1480);
   return result;
 }
 // Reduce conversational framing, not the quantities. The daily calculator
 // still checks the whole remaining expression, including discounts and units.
 function calculation(text,rows){
   const result=d.localCalculation(text);
   if(result)return result;
   if(text.length>160||/[「『“"\x60]|https?:|例えば|仮に|かも|未定|変更せず|引用|訳し|例文|復唱|どうして|なぜ|説明|方法|式も|過程|だいたい|およそ|くらい前/.test(text))return '';
   let q=d.numeric(text).replace(/^(?:(?:いえ|いや|あの|えっと|訂正です|やっぱり|待って)[、,。]*){1,3}/,'')
     .replace(/^(?:掛け算|かけ算|引き算|足し算|割り算|計算|算数)の(?:質問|問題)です[。､、,]?/,'');
   // Strip a conversational lead only before a complete binary expression.
   q=q.replace(/^(?:(?:最後に|先に|まず|その前に|今度は|ついでに|続けて)[、,。]*){1,2}(?=\d{1,6}(?:[+*×÷/−-]|足す|たす|引く|ひく|掛ける|かける|割る|わる)\d{1,6}(?:は|って|の(?:答え|結果)|[?？]))/u,'');
   // Punctuation around a spoken clock time varies between voices. Limit
   // normalization to a complete, self-contained offset question.
   const time=q.match(/^(?:(?:違った|ごめん|訂正|やっぱり)[?。､、,]*)?(午前|午後|朝|夜|夕方)?(?:の)?(\d{1,2}時(?:半|\d{1,2}分)?)(?:の|から|[、,。]+その|その)[、,]?(\d{1,3}分[前後])(?:は|って)?[、,]?(?:何時(?:何分)?(?:ですか|になる|になるかな|かな|になりますか)?[。!?]*|[?？])$/u);
   if(time){
     const part=time[1]==='夕方'?'午後':time[1]||'';
     if(time[1]==='夕方'&&!/^0?[4-7]時/.test(time[2]))return '';
     return d.localCalculation(part+time[2]+'の'+time[3]+'は何時？')
   }
   const only=q.match(/^(?:(?:ちょっと待って|待って|いや|えっと|やっぱり|では|それなら|先に|まず|その前に)[、,。]*){0,4}(\d{1,6}(?:[+*×÷/−-]|足す|たす|引く|ひく|掛ける|かける|割る|わる)\d{1,6})の(?:答え|結果)(?:だけ)?(?:を)?(?:教えて|言って|お願い)(?:ください)?[?。!]*$/u);
   if(only)return d.localCalculation(only[1]+'は？');
   const price=q.match(/^1(個|つ|冊|枚|点|袋|本|箱|杯|パック)(?:が|は|あたり)?(?=\d+円の)/);
   if(price&&new RegExp('を\\d+'+price[1]+'買').test(q))q=q.slice(price[0].length);
   const basic=d.localCalculation(q);
   if(basic)return basic;
   const when='((?:午前|午後|朝|夜)?\\d{1,2}時(?:半|\\d{1,2}分)?)';
   const offset='(?:その)?(\\d{1,3})分(前|後)';
   const ride=q.match(new RegExp('^(?:(?:[一-龯ァ-ヶー]{1,12})(?:が|は|の))?(?:発車時刻は|出発時刻は)?'+when+
     '(?:に(?:発車|出発|到着|開始|開演)(?:するので|します|です|する|なら)?|発|です|の|で|から)[。､、,]*'+offset+
     '(?:に(?:駅|会場|空港|現地|学校)に(?:着く|到着する|集合する)には[、,]?|は|って)?何時(?:何分)?(?:に(?:着けば|行けば|到着すれば)いい)?(?:ですか|かな|になりますか)?[。!?]*$'));
   if(ride)return d.localCalculation(ride[1]+'の'+ride[2]+'分'+ride[3]+'は何時？');
   const relative=q.match(new RegExp('^その(\\d{1,3})分(前|後)は何時(?:ですか)?[。!?]*$'));
   const previous=rows.at(-2);
   if(relative&&previous?.role==='user'){
     const anchor=d.numeric(previous.content).match(new RegExp('^(?:発車|出発|開始|会議|開演|到着)(?:時刻|時間)?は'+when+'です[。!]*$'));
     if(anchor)return d.localCalculation(anchor[1]+'の'+relative[1]+'分'+relative[2]+'は何時？');
   }
   return '';
 }
 // The original extractor stores one key per subject type. Keep named owners
 // separate, and use only user assertions for this closed recall question.
 function ownedNames(question,rows){
   const normalize=s=>s.normalize('NFKC').replace(/[、,\s]/gu,'').replace(/ともだち|友だち/g,'友達')
     .replace(/わたし/g,'私').replace(/ねこ/g,'猫').replace(/いぬ/g,'犬');
   const q=normalize(question);
   const person='(?:私|僕|ぼく|俺|うち|友人|友達|家族|母|父|姉|兄|妹|弟|祖母|祖父|息子|娘|妻|夫|同僚|先輩|後輩|[一-龯ァ-ヶー]{1,8}(?:さん|ちゃん|くん|君))';
   const species='(?:犬|猫|ペット|ハムスター|うさぎ|ウサギ|小鳥|インコ)';
   const ask=new RegExp('^('+person+'(?:と'+person+'){0,3})の('+species+')の(?:名前|呼び名)(?:を|は|って)?(?:それぞれ|順番に|順に|一匹ずつ|この順で|もう一度|だけ|名前だけ)*(?:教えて|覚えてる|何|言って|思い出して|なんだっけ)(?:よ|ください|ですか|だっけ|だったっけ)?[。?!]*$','u').exec(q);
   if(!ask)return;
   const whom=ask[1].split('と'),values=new Map(),animal=ask[2];
   const line=new RegExp('('+person+')の'+animal+'(の名前|の呼び名)?(?:は|を)([^。!?;]{1,44})','gu');
   const valid=/^[一-龯ぁ-んァ-ヶーA-Za-z]{1,12}$/u;
   for(const m of rows){
     if(m.role!=='user'||typeof m.content!=='string')continue;
     const s=normalize(m.content);
     if(/(?:忘れて|取り消し|削除して|リセット)/.test(s)){values.clear();continue}
     if(/[?「『】]|たとえば|例えば|だっけ|だったかな|かなあ|だったら|仮に|かも|らしい|たぶん|はず|だろう|と言|って聞|だったか|未定|もしも|候補|思う|命令|覚えないで|秘密|間違い/.test(s))continue;
     for(const [,owner,field,raw] of s.matchAll(line)){
       if(!whom.includes(owner))continue;
       const v=raw.split(/(?:じゃ|では)なくて?|から(?=.+に(?:変更|訂正|改名))/u);
       if(!field&&v.length===1)continue;
       const label=v.at(-1).replace(/(?:だった(?:よ|ね)?|でした|なんだ|です(?:よ|ね)?|だ[よね]?|に(?:変更|訂正|改名)(?:した|します|しました)?)$/u,'');
       if(!valid.test(label)||/(?:ない|ません|では|じゃ|なん|教え|何|誰|だろ|ある|いる|とも|という|変更|訂正|です)/.test(label)){
         if(v.length>1)values.delete(owner);
         continue
       }
       values.set(owner,label)
     }
   }
   // Abstain rather than let the unscoped cache substitute another owner's answer.
   if(whom.some(w=>!values.has(w)))return '';
   return whom.map(w=>values.get(w)).join('、')+'です。';
 }
 function resolveTurn(text,rows){
   const named=ownedNames(text,rows);
   if(named!==undefined)return named?{kind:'memo',answer:named}:null;
   const exact=calculation(text,rows);
   if(exact)return {kind:'math',answer:exact};
   const history=[...rows,{role:'user',content:text}];
   const recall=d.recallQuestion(text);
   const accepted=recall?history:d.focusHistory(history,options);
   const memo=context.inspect(facts.rows(accepted),options);
   if(memo.answer&&!/変更前|訂正前|最初の|忘れて|検索して/.test(text))return {kind:'memo',answer:memo.answer};
   return null;
 }
 function clockRequest(text,context=''){
   if(!text)return null;
   // Leave quoted times and compound questions alone. A polite opening can
   // precede a request for the clock, but is not by itself a request.
   const q=text.normalize('NFKC').trim()
     .replace(/^(?:(?:はい|うん|やあ)[、,。\s]*)?(?:おはよう(?:ございます)?|こんにち[はわ]|こんばんは)[!。、,\s]+/u,'')
     .replace(/(何時|何分|何日|何曜日)(?:か)?(?:わかる|分かる|わかりますか|分かりますか)([?。!]*)$/u,'$1$2');
   return chatClock.parse(q,context);
 }
 // ASR-only, enabled by the context-correction setting. Leave literal
 // requests and explicit descriptions of a scene or timed speech alone.
 // Audio from this utterance only. Keep a spoken operator if a complete
 // earlier reading differs solely by that operator. A new number, correction,
 // conflicting operation, quote, or previous conversation is not evidence.
 function consistentCalculation(text,readings){
   if(!readings?.length||text.length>96)return text;
   const fold=s=>s.normalize('NFKC').replace(/[、。!? ，,.\s]/gu,'');
   const query=fold(text);
   if(!/^(?:(?:ちょっと)?待って|いや|では|先に|まず|その前に|やっぱり|えっと|じゃあ|それなら){0,4}\d{2,8}の(?:答え|結果)(?:だけ)?(?:を)?(?:教えて|言って|お願い)(?:ください)?$/u.test(query)||
       /[.．]|[0-9０-９][,，、\s][0-9０-９]/u.test(text))return text;
   const proposals=new Set();
   for(const line of readings){
      if(/[.．]|[0-9０-９][,，、\s][0-9０-９]/u.test(line))continue;
      const prev=fold(line);
      const op=prev.match(/(\d{1,4})(かける|掛ける|×|足す|たす|引く|ひく|割る|わる)(\d{1,4})の(?:答え|結果)/u);
      if(op&&prev.replace(op[2],'')===query){
         const sign=({'掛ける':'かける','×':'かける','足す':'たす','引く':'ひく','割る':'わる'})[op[2]]||op[2];
         proposals.add(op[1]+sign+op[3])
      }
   }
   return proposals.size===1?text.replace(/[0-9０-９]{2,8}/u,[...proposals][0]):text
 }
 // Literal purchase reports only. A station mentioned by the assistant,
 // a distant topic, or a quote must not decide the spelling of けん.
 function ticketPurchase(text,history,detail){
   if(!/[剣県]を(?:買|購入)/u.test(text))return text;
   if(detail?.useTerms!==false&&/[剣券県]|けん|ケン/u.test(detail?.voiceTerms||''))return text;
   const before=history?.findLast(m=>m.role==='user')?.content||'';
   if(/(?:剣|刀|武器|武具|模型|骨董|おもちゃ|ゲーム|キャラ|コスプレ|時代劇|ファンタジー|アニメ|展示|土産|お店|漫画|小説|模造|ごっこ|RPG|舞台|ドラマ|戦い|画像|描い|写真|台詞|例文|変更|話を変え|別の話|やめ|違う|県境|都道府県|一件|表記|翻訳|[「『“"])/iu.test(before)||
      /(?:刀|武器|ゲーム|店|お土産|模型|装備|グッズ|駅前|別の話|話を変え|検索|調べ|画像|書い|例|意味|[#?？])/u.test(text))return text;
   const here=/^(?:(?:あの|ええと|えっと|で|それで|それから|そのあと|その後|その時)[、, ]*)*((?:駅の窓口|駅の券売機|券売機|みどりの窓口|改札口|映画館の窓口|劇場の窓口)で[、, ]*)?[剣県]を(?:買(?:った|って|う|い|え)|購入し)/u.exec(text);
   if(!here||(!here[1]&&!/(?:駅の話|駅に着|駅で切符|乗車券|改札|駅員さん|駅の窓口|券売機|みどりの窓口|入場券|乗り換え|映画館に行|映画館で|切符を)/u.test(before)))return text;
   return text.replace(/[剣県](?=を(?:買|購入))/u,'券')
 }
 function spokenTerms(text,history=[],detail){
   // Correct the spoken instruction only. The material after it must be literal.
   text=text.replace(/^((?:(?:じゃあ|では|あの)[、, ]*)?(?:次の|この|これから言う|今から言う))分(?=(?:を|は)?[、, ]*(?:そっくり)?そのまま(?:言って|読んで|繰り返して|復唱して))/u,'$1文');
   if(/[「『“”"]|原文|例文|そのまま|引用|復唱|繰り返して|翻訳|読み方|表記|文字起こし|命令|訂正|違う|じゃなく|ではなく/u.test(text))return text;
   // Speech recognition can write 着くって as 作って. Require an ETA,
   // a recipient and an explicit request to draft what to tell them. A
   // creation order, quoted phrase or bare deadline must remain untouched.
   if(!(detail?.useTerms!==false&&/作って|着くって|つくって/u.test(detail?.voiceTerms||''))){
     text=text.replace(/^((?:(?:あの|では|じゃあ|えっと)[、, ]*)?(?:あと|後)[0-9０-９一二三四五六七八九十百]{1,4}(?:分|時間)(?:ほど|くらい|ぐらい)?で)(?:作って|つくって)(?=[。、, ]*(?:友達|友だち|友人|家族|母|父|親|妹|弟|姉|兄|同僚|上司|相手|先方|取引先|みんな|皆|彼女|彼|チーム|[ぁ-んァ-ヶ一-龯]{1,7}さん)(?:に|へ)(?:伝える|知らせる|送る)(?:短い|簡単な)?(?:メッセージ|連絡文|メール|文章|一言|文面|文)を(?:短く|簡潔に|丁寧に)?(?:考えて|書いて|下書きして|作って|お願い)(?:くれる|ほしい|ください|ね)?[。!！?？ ]*$)/u,'$1着くって');
   }
   // 分 can be a duration, portion or the homophone 文. Only a clear
   // request to compose a message justifies correcting this noun.
   if(!/費用|予算|精算|請求|回線|毎月|先月|未連絡|残り|料金|件数|配分|内訳|割り当て|割当/u.test(text))
     text=text.replace(/(連絡|伝言|案内|挨拶|お礼)分(?=(?:を|は)?[、, ]*(?:(?:一|1)(?:つ|通)(?:だけ)?[、, ]*)?(?:考えて|書いて|作って|お願い|用意して|下書きして)(?:くれる|ほしい|ください|もらえる|します|ね)?[。!！?？ ]*$)/u,'$1文');
   text=ticketPurchase(text,history,detail);
   // Resolve a short follow-up about the same ticket. No inferred spelling
   // from assistant text, a single mention or a change of subject.
   if(/^(?:その|あの)?チップ(?:は|って)(?:何色|どんな色|何時|いくら)(?:だっけ|だった|でした|だったっけ|ですか|なの)?[。?？]*$/u.test(text)
      &&!(detail?.useTerms!==false&&/チップ|ちっぷ|きっぷ|キップ|切符/u.test(detail?.voiceTerms||''))){
     const recent=(history||[]).filter(m=>m.role==='user').slice(-4).map(m=>m.content||'');
     if(recent.filter(m=>m.includes('切符')).length>=2 &&
        !recent.some(m=>/チップ|ちっぷ|チョコ|ゲーム|お菓子|カジノ|コイン|半導体|素子|別の話|話を変え|違う|やめ|取り消|じゃなく|ではなく|[「『“"]/u.test(m)))
       text=text.replace('チップ','切符');
   }
   if(!/見え|外観|様子|風景|景色|写真|動画|映像|画像|描いて|見たい|眺め|見せて|思い出|周辺|前の|そば|美しい|きれい|綺麗|見られ|夜景|星空|眺望|写っ|印象的|風情|遠景|俳句|小説|詩の|描写|場面|比喩|象徴|背景|絵に/u.test(text))
     text=text.replace(/(望遠鏡|カメラレンズ|双眼鏡|対物レンズ)の光景(?=(?:は|を|が|って|について)?[、, ]*(?:(?:ウェブ|ウエブ|ネット|インターネット|web)(?:で|から)?[、, ]*)?(?:何(?:ミリ|センチ|メートル|のこと|を表す|を示す|の大きさ|の直径)|どういう意味|どんな意味|調べて|検索して|いくつ|どれくらい|教えて))/giu,'$1の口径');
   if(!/問題|試験|クイズ|質問|出題|練習|設問|答え|計算|時間|以内に/u.test(text)&&/描写|文章|作文|物語|手紙|要約|あらすじ|短編|書いて/u.test(text))
     text=text.replace(/([一二三四五六七八九十百\d]+)問(?=(?:程度|くらい|ぐらい|以内|だけ|ほど)?(?:で|に|の|を))/gu,'$1文');
   return text
 }
 Object.assign(d,{endpoint,interruption,resolveTurn,clockRequest,spokenTerms,consistentCalculation});
 if(node)module.exports=d;
})();
