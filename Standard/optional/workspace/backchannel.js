'use strict';
// Shared persona and timing policy for the chat view and detailed voice tools.
(()=>{
 const interval=Object.freeze({natural:14500,before:7800});
 function phrase(o,v,n,endings={}){
  const id=o.ttsTone?o.ttsCharacter:'';
  if(v.readEnding==='dearu')return 'であるか。';
  if(v.readEnding==='nya')return n%2?'なるほどにゃ。':'はいにゃ。';
  if(v.readEnding==='nanoda')return n%2?'なるほどなのだ。':'了解なのだ。';
  if(v.readEnding==='aru'||v.readEnding==='aruyo')return n%2?'なるほどアル。':'了解アル。';
  if(v.readEnding&&endings[v.readEnding])return (n%2?'なるほど':'了解')+endings[v.readEnding][0]+'。';
  if(v.tts.dialect==='大阪弁')return n%2?'なるほどなあ。':'せやね。';
  if(v.tts.dialect==='博多弁')return n%2?'なるほど。':'そうやね。';
  if(id==='nobunaga')return n%2?'ふむ。':'うむ。';
  if(['little','nanoda','rin'].includes(id))return n%2?'うん。':'あ、はい。';
  if(id==='miu')return ['うん。','そうなんですね。','はい。'][n%3];
  if(id==='yui')return n%2?'そうですね。':'はい。';
  if(['butler','gent','kei'].includes(id))return n%2?'なるほど。':'はい。';
  return ['あ、はい。','はい。','なるほど。'][n%3];
 }
 function quietReply(text){
  // A cue must not change the content of an exact repetition or sound like
  // agreement with a painful disclosure. No synthetic cue on explicit controls.
  const q=String(text||'').normalize('NFKC');
  return /(?:相づち(?:なし|は不要|はしない|はいら)|相槌(?:なし|は不要|はしない|はいら)|あいづち(?:なし|は不要|はいら)|黙って|ただ聞いて|助言はいら|前置き(?:は|を)?(?:なし|不要|いら)|(?:答え|結果|数字|結論|一言|一文|名前|時間|場所|原文|時刻)だけ|そのまま(?:.{0,18}(?:繰り返|くり返|くりかえ|復唱|読み上げ|読んで|言って))|復唱して|一度だけ(?:繰り返|くり返|くりかえ)|一字一句|延期にな|中止にな|悲し|亡くな|つら[いかく]|辛[いかく]|怖かった|心配で|体調が悪|具合が悪|痛くて|助けて|緊急|残念|不安で|間違って[るい]|訂正して|というより)/u.test(q)
 }
 function eligible(text,habit,elapsed,mode) {
  if(!Object.hasOwn(interval,mode)||elapsed<interval[mode])return false;
  const q=String(text||'').trim();
  if(quietReply(q)||q.length<(mode==='natural'?17:6)||/(?:だけで|相づち|相槌|相づちなし|助言はいら|ただ聞いて|一言で|簡潔に|一文で)/u.test(q))return false;
  return StrataFlow.cue(q,habit,StrataDuplex.attitude(q),elapsed,'answer')==='voice';
 }
 function boundary(q,decision,options){
  const adjusted=timing(q,decision,options);
  // The standard voice dialog may be waiting for a correction, a
  // privacy condition, or the object of a request. Do not let the
  // shortcut for completed small talk undo that explicit minimum.
  const floor=decision.minimumPause;
  if(Number.isFinite(floor)&&adjusted.wait<floor)
    return {...adjusted,state:decision.state,wait:floor};
  return adjusted;
 }
 function timing(q,decision,options){
  if(options?.overlap||!Number.isFinite(decision.wait))return decision;
  const text=String(q).normalize('NFKC').trim(),t=text.replace(/[\s、,。・!?！？」]+/gu,'');
  const breath=Math.max(0,Math.min(400,options?.pauseMs||0));
  const hold=ms=>({...decision,state:'uncertain',wait:Math.max(decision.wait,ms)});
  // A single short syllable can be the first breath of a longer answer.
  // This also applies in the detailed voice screen when a reply is expected.
  if(/^(?:あ|う|え|ん|んみ|うー|えー)$/u.test(t)&&!/[?？]$/.test(text))return hold(1260);
  if(/^(?:(?:次|今度)の(?:質問|話題|話)は)?(?:別|違う|次)の話(?:ね|だよ|です|なんだけど)$/u.test(t))return hold(1790);
  // Quoted speech carries its own punctuation. A short question or a
  // repeated first word can be followed by another part of the quotation.
  if(/^(?:じゃあ|では|あの)?(?:次の|この|これから言う|今から言う)(?:文|分|一言|言葉|文章|フレーズ|台詞|セリフ)(?:を|は)?そのまま(?:言って|読んで|繰り返して|復唱して)/u.test(t)){
    return hold(Math.max(1240,Math.min(1730,810+(Number(options?.breathMs)||0)*.86)));
  }
  // A correction lead-in can stand by itself while the speaker chooses
  // the new value. Active interruptions returned above keep their timing.
  if(/^(?:あ|ああ|えっ|いや|いえ|ごめん|待って)?(?:違う|ちがう|違った|間違えた|間違った|そうじゃない|訂正する)(?:よ|ね|わ)?$/u.test(t)&&!/[?？]$/.test(text))return hold(1210+breath*.35);
  if(/^(?:どう|その|でもね|あのね)$/u.test(t)&&!/[?？]$/.test(text))return hold(1150);
  if(/^(?:うん|はい|ええ|あのね|そうだね)$/u.test(t)&&!/[?？]$/.test(text)){
    if(options?.reply)return {...decision,state:'uncertain',wait:1040+breath*.45};
    return hold(1170);
  }
  // Allow time to retract or restrict an online operation before sending a query.
  // A short, polite search request can be followed by the subject after
  // a breath. Hold this utterance only. A later turn is not a web query.
  if(/^(?:(?:あのね?|えっと|ちょっと|じゃあ|まず|それなら|すみません|お願い)[、, ]*){0,3}(?:(?:ウェブ|ウエブ|ネット|インターネット|web)で?)?(?:(?:調べ|検索し|調査し|リサーチし)て(?:みて|おいて)?(?:ください|くれる|くれますか|くれないかな|もらえる|もらえますか|いただけますか|ほしい|ほしいんだけど|ね)?|(?:検索|調査|リサーチ)を?お願い(?:します)?)$/iu.test(t))return hold(1900+breath*.4);
  if(/(?:調べ|検索し|調査し|リサーチし)(?:ておい|とい|てい)?て(?:ください|もらえる|もらえますか|いただけますか|ほしい|くれる|くれますか|ね)?$/u.test(t))return hold(1400+breath*.5);
  // A qualification or a switch of speaker frequently follows a breath.
  // In particular, an embedded question ending in か may lack the final verb.
  if(/(?:何|どこ|いつ|どう|誰|だれ|いくつ|どれ|なぜ).{0,25}(?:か|する|した|いた|行く|だ|選ぶ|決める)って$/u.test(t)&&!/[?？]$/u.test(text))return hold(1490+breath*.45);
  if(/(?:何|どこ|いつ|どう|誰|いくつ|どれ|なぜ).{0,23}(?:た|だ|る|ない)か(?:も|は|を)?(?:私|わたし|僕|俺|もう)?$/u.test(t)&&!/[?？]$/u.test(text))return hold(1260+breath*.48);
  if(/(?:まだ.{1,19}(?:て|で)(?:い)?ない|だけ(?:は)?(?:済ませた|終わった|買った|頼んだ|届いた|決まった|送った|渡した|やった|した|出した|置いた))(?:んだ|んです|よ|の|ね)?$/u.test(t))return hold(1360+breath*.53);
  if(/(?:って|と)(?:言ってた|話してた|聞いた|言っていた|話していた)(?:んだ|んです|よ|の|ね)?$/u.test(t))return hold(1560+breath*.42);
  // A quote, an example or a phrase to repeat usually follows the instruction.
  if(/(?:これから|次の|今から|このあと|後に|あとに|この).*(?:言葉|文|フレーズ|科目|名前|数字|内容|台詞|せりふ|セリフ|英語).*(?:て|ください|下さい|くれる|くれますか|頼む)$/.test(t))return hold(1950);
  if(/(?:変更|訂正|修正|決定|確定|話|約束|伝え|教え|聞い|言っ).{0,12}(?:っけ|でしたか|だったかな)$/u.test(t))return hold(1430+breath*.35);
  if(/(?:覚えてる|覚えていますか|知ってる|だと(?:思う|おもう)|分かるかな|わかるかな|教えたっけ|でしょうかね)$/.test(t)&&/[?？]$/.test(text))return hold(1400);
  if(/^(?:メモして|記録して|覚えて)(?:おいて)?(?:ほしい(?:んだ|の|です|んです)?|欲しい(?:んだ|です)?|くれる|もらえる|ください|ね)$/u.test(t))return hold(1650+breath*.40);
  if(/^(?:(?:次|こ)の(?:こと|内容|予定|メモ|話)|これ)を(?:メモして|記録して|記憶して|覚えて)(?:おいて)?(?:ね|ください)?$/u.test(t))return hold(1650+breath*.40);
  // Speculative questions and requests to recall a past detail are often
  // followed by a separate qualification ("…私が話した範囲で"). Leave a
  // breath, but keep short commands and simple factual questions fast.
  if(/(?:何|なん|どこ|誰|いつ|どれ|どんな|どっち|なぜ|いくつ|どう).{0,25}(?:だろう|だっけ|たっけ|いた|った|でした|てた|のかな|でしょう|だったの|んだっけ)(?:か|ね)?$/u.test(t))return hold(1370+breath*.32);
  if(/[?？]$/.test(text))return decision;
  // Endpoint ASR can mark a sentence-final の/ね or a complete request as a
  // connective. Bound that extra wait only after a full stop. Leave genuine
  // conjunctions, unclosed fragments, manual delays and dictation alone.
  if(decision.wait>=2150&&!options?.narrating&&t.length>=6&&(/[。.!！]$/u.test(text)||/(?:けどね|けれどね)$/u.test(t))){
    const cap=ms=>({...decision,state:'uncertain',wait:Math.min(decision.wait,ms+breath)});
    if(/(?:言って|教えて|書いて|話して|聞かせて|出して|答えて|描いて|まとめて|伝えて|読んで|繰り返して|選んで|説明して|続けて|見せて|考えて)(?:ね|くださいね|ほしいな|ほしいです)$/u.test(t))return cap(940);
    if(/(?:一文|ひと言|一言|短く|文字以内|箇条書き|ふたつ|[0-9一二三四五六七八九十]つ)(?:だけ)?(?:で|を)?(?:お願い|書いて|答えて|まとめて|話して|教えて|挙げて)$/u.test(t))return cap(1280);
    if(/(?:教えて|書いて|考えて|短くして|お願い|答えて|まとめて).+(?:以内で|なしで|抜きで|までで|だけで)$/u.test(t))return cap(1370);
    if(/(?:てた|ってる|いた|てる|だった|できた|ちゃった|なかった|った)の$|(?:けど|けれど)ね$/u.test(t))return cap(1360);
    if(/(?:る|った|てた|した|ない)ん(?:です|だ)けど$/u.test(t)&&!/(?:相談|質問|あるんだけど教えて|お願い|まず|今から|これから)/u.test(t))return cap(1880);
  }
  // Writing requests are often followed by the recipient, length or tone.
  if(/(?:寄せ書き|お礼|お詫び|お祝い|礼状|挨拶|あいさつ|返信|返事|メッセージ|メール|手紙|文面|文案|題名|タイトル|キャッチコピー).{0,40}(?:考えて|作って|書いて|挙げて|出して|お願い)(?:ください|ほしい|ね)?$/u.test(t))return hold(1460+breath*.35);
  // Instructions about a method often end with a second condition, e.g.
  // 「設定の仕方を教えて。設定はまだ変えないで」. Do not act on the preface.
  if(/(?:方法|[きみりしけびえい](?:方|かた)|手順|仕組み|使い道)(?:だけ)?(?:を|について)?(?:教えて|説明して|知りたい)(?:ね|ください|ほしい|んだ)?$/u.test(t))return hold(1460+breath*.3);
  // A spoken introduction often ends with a full stop even before the request.
  if(/(?:次の話|(?:話題|話)を変え|別の話にし|確認だけ|このメモを覚えて|これを覚えて|言い直す|先に条件)(?:よう|ます|だよ|だね|です|ね|ください|おいて|します)?$/u.test(t))return hold(1530);
  if(/(?:じゃない|ではない|なかった|はやめて|はだめ|はダメ|はなし|は使わず|ひとつだけ教えて|[一1]つだけ教えて)(?:んだ|んです|よ|ね)?$/.test(t))return hold(1150+breath*.65);
  const preface=/(?:変わった|決まった|換わった|訂正|修正|交代|変更|確認|追加|お願い|相談|余談|質問|注意|例えば|たとえば|それから|別の話|話を変え)(?:で|です|する|がある|します|しよう|になります|ます)?(?:んだけど|よ|ね|だよ|だけだよ)?$/.test(t);
  const limit=/(?:使えない|できない|無理|持ってる|いらない|足りない|はない|がない|にして|だけにして|だけで|を[一二三四五\d]つ|以内で)(?:よ|ね|んだ|んです|から|んだよ)?$/u.test(t);
  const numbered=/[0-9一二三四五六七八九十百千何](?:回|個|件|枚|冊|本|人|つ|棟|匹|円|時|分|台|列|割|%|日|組)/.test(t);
  const setup=/(?:した|しました|あげた|もらった|ある|あります|いる|います|買った|買いました|あった|ありました|出た|出ました|置いた|終えた|決めた|にする|になる|になった|残った|だ|です|開く|使った|渡した|行った)(?:んだ|よ|ね|んです)?$/u.test(t);
  if(numbered&&setup)return hold(Math.min(1840,1550+breath));
  if(preface||limit)return hold(1390+breath*.4);
  // A deliberate break earlier in the same utterance is useful even on
  // the very first turn, before session-wide pacing has enough examples.
  // Do not slow down questions, interruptions or explicit controls.
  if(!/[?？]/u.test(text)&&!options?.narrating&&t.length<=46){
    const story=/(?:[たなる]んだ|です|だよ|たよ)(?:よ|ね)?$/u.test(t);
    const inTurn=Number(options?.breathMs)||0;
    if(story&&inTurn>=300)return hold(Math.min(1520,990+inTurn*.76));
    // A short explanation without a subject can precede its subject or
    // reason. Leave room for a privacy qualifier after personal details.
    if(/(?:悩んでる|迷ってる|困った|驚いた|参った|びっくりした|気になる)(?:んだ|んです)?(?:ね|よ)?$/u.test(t)||
      !/[はがをも]/u.test(t)&&/(?:入って(?:い)?た|落ちて(?:い)?た|置いてあった|見つかった|届いて(?:い)?た)ん(?:だ|です)(?:ね|よ)?$/u.test(t))return hold(1290+breath*.35);
    if(/(?:好きな|苦手な|お気に入りの|呼び名|私の|僕の|ぼくの|自分の).{0,12}(?:は|って).{1,14}(?:だよ|です|なんだ|なの)$/u.test(t))return hold(1430+breath*.25);
  }
  // Finished casual reports can share a shorter continuation window. Reserve
  // the full pause for a setup, a pending constraint or a number to process.
  // Never advance a tool, an overlap, dictation or a long narration here.
  if(!options?.narrating&&(setup||decision.wait>=1050)&&!numbered&&t.length>=8&&/[。.!！]$/u.test(text)&&decision.wait<1700&&
     /(?:[たなる]んだ|だよ|れたよ|ったよ|出たよ)$/u.test(t)&&
     !/(?:[「『“"」』]|[0-9]|ずつ|だけ|記録|覚えて|メモ|通知|調べ|探し|検索|予定|曜日|連絡|条件|確認|困って|相談|予算|いらな|ほしい|欲しい|[な無]いんだ|持ってる|交代|追加|必要|変更して|登録|削除|保存|取り消|にする|返すんだ|つもり|頼み|問題|答え|やりたい|したい)/u.test(t)){
    return {...decision,state:'uncertain',wait:810+breath*.7};
  }
  if(setup&&t.length>=8)return hold(940+breath);
  return decision;
 }
 const api=Object.freeze({phrase,interval,eligible,boundary,quietReply});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 else globalThis.StrataAck=api;
})();
