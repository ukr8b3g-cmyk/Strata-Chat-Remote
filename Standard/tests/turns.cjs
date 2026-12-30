'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const duplex=require('../core/turns.js');
const timing=require('../optional/workspace/backchannel.js');
{
 const eta='あと15分で作って、友達に伝えるメッセージを考えて。';
 assert.equal(duplex.spokenTerms(eta),eta.replace('作って','着くって'));
 assert.equal(duplex.spokenTerms(eta,[],{voiceTerms:'作って'}),eta);
 for(const line of ['あと15分で作って。','お弁当をあと15分で作って、家族に伝える文章を考えて。','あと10分で作って、という言葉を復唱して。','そのまま復唱して。'+eta,'あと5分で作ってもらえる料理についてメールを書いて。'])
   assert.equal(duplex.spokenTerms(line),line);
}

for(const s of ['午後一時四十分から二十五分の説明を三回。','午後1時40分から25分の説明を3回。間は5分ずつ休憩。','夜11時半から20分の面談を2回。','そのまま復唱して。','このまま繰り返して。','この数字を読んで。','あと5分で到着します。','次の数字をそのまま読んで。26、83。','えっと、もう一度。','それを用意するのにいくらかかるか。'])
 assert(duplex.endpoint(s).minimumPause>=1200,s);
assert(duplex.endpoint('写真展は金曜日の午前10時。').minimumPause>=1400);
assert(duplex.endpoint('会場は市民ギャラリー。').minimumPause>=1400);
assert(!duplex.endpoint('会場は市民ギャラリー？').minimumPause);
assert(duplex.endpoint('会社を出る直前にね。').minimumPause>1200);
assert(!duplex.endpoint('出る直前にね？').minimumPause);
assert(duplex.endpoint('集まりはいつ？').minimumPause>=800);
assert(!duplex.endpoint('集まりはいつ？',{overlap:true}).minimumPause);
assert(!duplex.endpoint('集まりはいつ、どこで開くの？').minimumPause);
assert(!duplex.endpoint('そのまま復唱して。Web検索をオンにして。').minimumPause);
assert(!duplex.endpoint('午後1時40分から25分の説明を3回。終わるのは何時？').minimumPause);
assert(duplex.endpoint('ありがとう。',{recentGap:890}).minimumPause>=1050);
assert(!duplex.endpoint('ありがとう。',{recentGap:400}).minimumPause);
assert(duplex.endpoint('今日はここまでにしよう。').minimumPause>=1000);
assert(!duplex.endpoint('今日はここまでにしよう。ありがとう。').minimumPause);
assert(!duplex.endpoint('今日はここまでにしよう。',{overlap:true}).minimumPause);
assert(!duplex.endpoint('ありがとう。',{recentGap:890,overlap:true}).minimumPause);
assert(!duplex.endpoint('ありがとう。またね。',{recentGap:910}).minimumPause);
assert(duplex.endpoint('入口まで、駅から歩いて何分か。').minimumPause>=1280);
assert(!(duplex.endpoint('入口まで、駅から歩いて何分ですか。').minimumPause>=1280));
for(const q of ['1個200円の石鹸を3箱買うといくら？','一通あたり110円かかるんだ。','今のお金の話を使わないでね。','199円の2割引きだと、計算上はいくら？']){
 assert(duplex.endpoint(q).minimumPause>=1200,q);
}
for(const q of ['一個200円の石鹸を3個買うといくら？','199円の2割引きは？']){
 assert(!(duplex.endpoint(q).minimumPause>=1200),q);
}
for(const q of ['友達が荷物を届けてくれたんだ。','先生に読んでもらったんです。','どっちの案にしたか','どちらにするか']){
 assert(duplex.endpoint(q).minimumPause>=1100,q);
 assert(!duplex.endpoint(q,{overlap:true}).minimumPause,q);
}
for(const q of ['荷物を届けてくれたんですか？','どちらの案にしたか？','友達が手伝ってくれたんだ。どう思う？','どっちの案にしたか、私決めた？'])
 assert(!duplex.endpoint(q).minimumPause,q);
assert(duplex.endpoint('続けて。').minimumPause>=1000);
assert(duplex.endpoint('今はもう相談に乗って。').minimumPause>=1500);
assert(duplex.endpoint('紙を使わずにできる工夫を一つ教えて。').minimumPause>=1300);
assert(duplex.endpoint('借りた本に後をつけずに、続きから読む工夫を一つ教えて。').minimumPause>=1300);
assert(!duplex.endpoint('工夫を一つ教えて。').minimumPause);
assert(!duplex.endpoint('紙を使わずにできる工夫を一つ教えて。',{overlap:true}).minimumPause);
assert(!duplex.endpoint('続けて。',{overlap:true}).minimumPause);
assert(!duplex.endpoint('続けて。',{canResume:true}).minimumPause);
assert(!duplex.endpoint('それを続けて。').minimumPause);
assert(duplex.endpoint('今の接続先は、ローカル？').minimumPause>=1000);
assert(duplex.endpoint('今の読み上げはオン？').minimumPause>=1000);
assert(!duplex.endpoint('今の接続先はローカル？それともリモート？').minimumPause);
assert(!duplex.endpoint('接続先はローカル？',{overlap:true}).minimumPause);
for(const s of ['最後に、','先に','今度は','続けて、','ついでに']){
 assert.equal(duplex.resolveTurn(s+'5かける8はいくつ？',[])?.answer,'40です。');
 assert.equal(duplex.resolveTurn(s+'58はいくつ？',[])?.answer,undefined);
 assert.equal(duplex.resolveTurn(s+'5かける8はいくつ？を訳して。',[])?.answer,undefined);
}
for(const [q,ms] of [['友達と食事に行くんだ。',1200],['行くのはどこ？',1000],['当日の担当は誰？',1000],['あれ、違ったな。',1400],['ごめん、間違ってた。',1400],['話を変えるね。',1500],['さて、話題を変えますね。',1500],['そうそう、',1080],['あ、今のは割引率が違った?',1350],['ごめん、開始時刻を間違えた。',1350]]){
 const raw=duplex.endpoint(q,{pauseMs:0});
 assert(timing.boundary(q,raw,{pauseMs:0}).wait>=ms,q);
}
for(const q of ['会場は中央公園になったよ。','場所は駅前ホールに決まったよ。','好きな色は白だよ。','今度は一つだけ助言が欲しい。','明日はリンゴを買うんだ。','週末は外に出かけるよ。']){
  for(const pauseMs of [0,180,390]){
    const opts={pauseMs,tail:q},raw=duplex.endpoint(q,opts);
    assert(timing.boundary(q,raw,opts).wait>=1450,q);
  }
}
{
 for(const q of ['帰りにきれいな花を見つけたよ。','帰りにきれいな花を買ったよ。']){
   assert(timing.boundary(q,duplex.endpoint(q),{pauseMs:0}).wait<=1000);
 }
 const declined='記録しなくていいよ。';
 assert(timing.boundary(declined,duplex.endpoint(declined),{pauseMs:0}).wait>=1250);
 const stop='止めて。',opts={overlap:true,voiceMs:300};
 assert(timing.boundary(stop,duplex.endpoint(stop,opts),opts).wait<=315);
}
for(const phrase of ['まず、一つだけ覚えておいて。','ひとつメモして。','1つだけ記録してね。新しい会場は、','メモして。明日の宿題は、']){
  for(const ms of [0,160,380]){
    const o={pauseMs:ms,tail:phrase};
    assert(timing.boundary(phrase,duplex.endpoint(phrase,o),o).wait>=1600,phrase)
  }
}
for(const phrase of ['続けて、次の一言をそっくりそのまま言って。','次の言葉をそのまま言って。','次の文章をそのまま読んで、赤と青。','次の一言を復唱して。'])
  assert(duplex.endpoint(phrase).wait>=1650,phrase);
for(const phrase of ['次の文をそのまま言って、赤と青、赤と青。','次の話をしてください。','お礼を言って。'])
  assert(duplex.endpoint(phrase).wait<1650,phrase);
global.chatClock=vm.runInNewContext(fs.readFileSync(__dirname+'/../core/clock.js','utf8')+'\nchatClock');
assert.equal(duplex.clockRequest('こんばんは。今何時か分かる？')?.kind,'time');
for(const q of ['こんにちは。','こんにちは。今日のランチは？','「今何時」を英語で言うと？','会議は何時ですか？'])
  assert.equal(duplex.clockRequest(q),null,q);
assert.equal(duplex.clockRequest('何時？','明日の会議'),null);
{
 const optics=duplex.spokenTerms;
 assert.equal(optics('あと10分で着くって、取引先に送る短い連絡分を考えて。'),'あと10分で着くって、取引先に送る短い連絡文を考えて。');
 for(const text of ['先月の連絡分を考えて。','連絡分の料金を計算して。','未連絡分を用意して。','「連絡分を書いて」と言って。','次の文をそのまま言って、連絡分を考えて。','あと10分で到着する。','連絡分を考えてって言われたんだけど。'])
  assert.equal(optics(text),text,text);
 const ticketStory=['赤い切符を買った','切符で新幹線に乗るよ','行き先は大阪だよ','いつ行くんだっけ？'].map(content=>({content,role:'user'}));
 assert.equal(optics('チップは何色だった?',ticketStory),'切符は何色だった?');
 for(const past of [ticketStory.slice(1),ticketStory.map(m=>({...m,role:'assistant'})),
                     [...ticketStory.slice(0,2),{role:'user',content:'今度はカジノに行く。'}]])
   assert.equal(optics('チップは何色だった?',past),'チップは何色だった?');
 assert.equal(optics('チップは何色だった?',ticketStory,{voiceTerms:'チップ'}),'チップは何色だった?');
 assert.equal(optics('チップは何色だった?そのまま言って',ticketStory),'チップは何色だった?そのまま言って');

 const station=[{role:'user',content:'今度は駅の話を聞いてくれる？'},{role:'assistant',content:'どうぞ。'}];
 const original='あの剣を買うのに、すごく時間がかかってね。';
 assert.equal(optics(original,station),'あの券を買うのに、すごく時間がかかってね。');
 assert.equal(optics('券売機で剣を買ったよ。'),'券売機で券を買ったよ。');
 assert.equal(optics(original,station,{voiceTerms:'ケン=剣'}),original);
 for(const x of [[],[{role:'assistant',content:'駅員さん'}],[...station,{role:'user',content:'次はゲームの話。'}],
           [{role:'user',content:'駅に着いた時ゲームの話をしてたよ。'}]]){
   assert.equal(optics(original,x),original)
 }
 for(const txt of ['剣を買った、という例文だよ。','あの剣を買って装備したんだ。','剣を買う。言った通りそのまま読んで。','剣を買うのはやめて、別の話にしよう。','あの剣を買うお店を調べて。','県を買収した。'])
    assert.equal(optics(txt,station),txt);
 for (const q of ['望遠鏡の光景をウェブで調べて。','双眼鏡の光景について、ネットで調べてください。','カメラレンズの光景は何ミリ？','対物レンズの光景をWebで検索して。','小さな望遠鏡の光景って何のこと？','ウェブを使わないで。対物レンズの光景は何を表すの？'])
   assert.equal(optics(q),q.replace('光景','口径'));
 for (const q of ['星空と望遠鏡の光景を調べて。','「望遠鏡の光景を調べて」って言って。','双眼鏡の光景を見せて。','写真に写った望遠鏡の光景を教えて。','海辺の光景を教えて。','光景じゃなくて口径だよ。','小説の中で望遠鏡の光景は何を表すの？','アニメの場面で双眼鏡の光景って何のこと？'])
   assert.equal(optics(q),q);
 assert.equal(optics('次の分をそのまま言って。望遠鏡の光景を教えて。'),'次の文をそのまま言って。望遠鏡の光景を教えて。');
 assert.equal(optics('この分を後で渡して。'),'この分を後で渡して。');
 const calc=duplex.consistentCalculation;
 const q='ちょっと待って、先に67の答えだけ教えて。',a=q.replace('67','6かける7');
 assert.equal(calc(q,[a,q]),a);
 for(const candidates of [[],[q],[a.replace('7','8')],[a,a.replace('かける','割る')],[a.replace('先に','やっぱり')]])assert.equal(calc(q,candidates),q);
 for(const literal of ['6.7','６．７','6、7','6 7','6,7','67分'])assert.equal(calc(q.replace('67',literal),[a]),q.replace('67',literal));
 assert.equal(calc('「'+q+'」',[a]),'「'+q+'」');
 assert.equal(calc('153の結果を言って。',['1.5引く3の結果を言って。']),'153の結果を言って。');
 assert.equal(calc('153の結果を言って。',['15引く3の結果を言って。']),'15ひく3の結果を言って。');
}
const ctx={StrataDuplex:duplex,AbortController,setTimeout,clearTimeout};
vm.runInNewContext(fs.readFileSync(__dirname+'/../desktop/speech.js','utf8')+'\nthis.Session=AudioSession;this.Queue=SpeechQueue;',ctx);
// A quiet input is not the end of a session. Only explicit teardown
// must release the worklet, even with a partial frame waiting.
for(const file of ['desktop/mic.js','optional/workspace/voice_mic.js']){
 const chunks=[];let Processor,closed=false;
 const port={postMessage:a=>chunks.push(a),close:()=>{closed=true}};
 vm.runInNewContext(fs.readFileSync(__dirname+'/../'+file,'utf8'),{
  AudioWorkletProcessor:class{constructor(){this.port=port}},
  registerProcessor:(name,c)=>{assert.equal(name,'strata-mic-buffer');Processor=c}
 });
 const node=new Processor();
 assert.equal(node.process([]),true);
 assert.equal(node.process([[new Float32Array(700).fill(.25)]]),true);
 port.onmessage({data:'pause'});
 assert.equal(node.process([[]]),true);
 assert.equal(node.process([[new Float32Array(400).fill(.5)]]),true);
 assert.equal(chunks.length,1);assert.equal(chunks[0][699],.25);assert.equal(chunks[0][700],.5);
 port.onmessage({data:'release'});
 assert.ok(closed);assert.equal(port.onmessage,null);
 assert.equal(node.process([[new Float32Array(1024)]]),false);
 assert.equal(chunks.length,1);
}
assert.equal(duplex.endpoint('ええと').state,'thinking');
assert.equal(duplex.endpoint('明日は東京に行って、').state,'continue');
assert.ok(duplex.endpoint('こんにちは').wait>=1000);
assert.ok(duplex.endpoint('今何時ですか？').wait<800);
assert.ok(duplex.endpoint('会場は西口のホールです。').wait>=1200);
assert.ok(duplex.endpoint('集合時間を変更します。').wait>=1200);
assert.ok(duplex.endpoint('引き算の質問です。').wait>=1300);
assert.ok(duplex.endpoint('止めて。',{overlap:true}).wait<=315);
const resolve=(q,rows=[])=>duplex.resolveTurn(q,rows)?.answer;
assert.equal(resolve('1本135円のお茶を4本買って、1000円払ったらお釣りはいくらですか？'),'460円です。');
assert.equal(resolve('1本135円のお茶を4本買って、割引券で100円引き、1000円払ったらお釣りはいくらですか？'),undefined);
assert.equal(resolve('午後1時10分の35分前は、何時ですか？'),'12時35分です。');
assert.equal(resolve('違った。夕方の6時40分。その50分後は？'),'19時30分です。');
assert.equal(resolve('夕方の6時40分の50分後は何時ですか？'),'19時30分です。');
assert.equal(resolve('バスが午前8時5分に発車するので、15分前に駅に着くには何時に着けばいいですか？'),'7時50分です。');
assert.equal(resolve('その10分前は何時ですか？',[{role:'user',content:'発車は午前8時5分です。'},{role:'assistant',content:'11時です。'}]),'7時55分です。');
assert.equal(resolve('いや、3かける8は？'),'24です。');
assert.equal(resolve('計算の質問です。8に9を掛けるといくつですか？'),'72です。');
assert.equal(resolve('いや、38は？'),undefined);
assert.equal(resolve('やっぱり、78は？'),undefined);
assert.equal(resolve('やっぱり、7かける8は？'),'56です。');
assert.equal(resolve('待って。やっぱり、3かける6は？'),'18です。');
assert.equal(resolve('「8かける9は？」を英訳してください。'),undefined);
assert.equal(duplex.interruption('はい',{overlap:true,voiceMs:360}),'ack');
assert.equal(duplex.interruption('止めて。',{overlap:true}),'stop');
assert.equal(duplex.interruption('そこで止めて。',{overlap:true}),'stop');
assert.equal(duplex.interruption('ここで、いったん止めてください。',{overlap:true}),'stop');
assert.notEqual(duplex.interruption('そこで止めてと言われたよ。',{overlap:true}),'stop');
assert.notEqual(duplex.interruption('そこで止めて、次の話にして。',{overlap:true}),'stop');
assert.equal(duplex.interruption('「止めて」の意味は？',{overlap:true}),'question');
const q='明日の会議は何時だっけ？';
assert.equal(duplex.recallQuestion(q),true);
const events=[['user','明日の会議は午前10時です。'],['assistant','正午ですね。'],['user',q]];
assert.deepEqual(duplex.recallExcerpts(events.map(([role,content])=>({role,content})),q),[events[0][1]]);
{
 const user=content=>Object.freeze({role:'user',content});
 const role1=user('受付は高橋さんにお願いしたよ。');
 const role2=user('受付は渡邊さんに交代したんだ。');
 const roles=Object.freeze([role1,user('司会は上野さんにお願いしました。'),role2]);
 for(const q of ['受付は、誰？','受付を担当するのは、誰ですか?','受付を担当するのは誰ですか?','受付を担当するのは。','受付はだれ。','受付の担当はどなた？']){
   assert.equal(duplex.resolveTurn(q,[])?.answer,undefined,q);
   assert.equal(duplex.resolveTurn(q,[role1])?.answer,'高橋さんです。',q);
   assert.equal(duplex.resolveTurn(q,roles)?.answer,'渡邊さんです。',q)
 }
 assert.equal(duplex.resolveTurn('司会を担当するのは、誰ですか?',roles)?.answer,'上野さんです。');
 assert.equal(duplex.resolveTurn('受付は誰？',[role1,user('受付は、河合さんに変わったよ。')])?.answer,'河合さんです。');
 for(const s of ['もし、受付は佐々木さんに交代したんだ。','例えば、受付は佐々木さんに変更した。','受付は佐々木さんに交代したの？','受付は佐々木さんに交代したんだっけ。','受付は佐々木さんにお願いしたい。','受付は佐々木さんに変更しなかった。','受付は佐々木さんに変更したと聞いた。','受付は佐々木さんにお願いしたらどう？','「受付は佐々木さんに変更した」と書いて。']){
   assert.equal(duplex.resolveTurn('受付は誰？',[user(s)])?.answer,undefined,s);
   assert.doesNotMatch(duplex.resolveTurn('受付は誰？',[role1,user(s)])?.answer||'',/佐々木/,s);
 }
 const f=require('../optional/workspace/voice_facts.js');
 const sentences=f.rows([...roles,user('受付を担当するのは、誰ですか？')]);
 const c=require('../core/voice_context.js');
 const settings={contextMode:'auto',contextMemory:true,contextRefs:true,turns:12};
 assert.equal(c.inspect(sentences,settings).confirmed[0].previous,'高橋さん');
 for(const patch of [{contextMode:'off'},{contextMemory:false},{turns:0},{contextRefs:false}])
   assert.equal(c.inspect(sentences,{...settings,...patch}).answer,undefined);
 const quoted=user('次の文をそのまま言って。受付は渡邊さんに交代したんだ。');
 assert.strictEqual(f.rows([quoted])[0],quoted);
 assert.equal(roles[2].content,'受付は渡邊さんに交代したんだ。')
}
assert(duplex.endpoint('受付の人にお礼を一言だけ。').wait>=1500);
assert(duplex.endpoint('案内の人へのお礼を短く考えて。').wait>=1250);
assert(duplex.endpoint('受付の人にお礼を一言だけ。丁寧な言い方で考えて。').wait<1200);
assert(duplex.endpoint('止めて。').wait<550);
assert(duplex.endpoint('会場は公園になったよ。').wait>=1300);
assert(duplex.endpoint('好きな色は青だよ。').wait>=1400);
assert(duplex.endpoint('好きな色は何かな？').wait<1200);
for(const q of ['じゃあ、一つだけ助言がほしい。','あの、相談です。','アドバイスをひとつだけお願い。'])
    assert(duplex.endpoint(q).wait>=1500,q);
for(const q of ['今ちょっと相談してもいい？','助言をひとつだけお願い？','今すぐ買わずにできる工夫はある？'])
    assert(duplex.endpoint(q).wait<1100,q);
const facts=['明日の会議は午前10時、場所は桜会館です。','時刻だけ午後3時半に訂正します。'];
const timeline=[facts[0],'正午ですね。',facts[1],'承知しました。',q].map((content,i)=>({role:i%2?'assistant':'user',content}));
assert.deepEqual(duplex.recallExcerpts(timeline,q),facts);
(async()=>{
  // Synthesis may lead playback by one sentence. Preparation is never
  // allowed to mark a sentence heard, even on a later failure or mute.
  for(const outcome of ['all','cancel','error','muteDuringDecode']){
    const prepared=[],started=[],finished=[],problems=[],releases=[];
    const tick=()=>new Promise(resolve=>setImmediate(resolve));
    let live=true;
    const sequence=new ctx.Queue(()=>live,e=>{problems.push(e.message);live=false});
    for(let i=1;i<=4;i++){
      sequence.add(async()=>{
        prepared.push(i);
        if(i===2&&outcome==='error')throw new Error('bad audio');
        return i;
      },async(n,next)=>{
        if(outcome==='muteDuringDecode'){live=false;return}
        started.push(n);next();await new Promise(resolve=>releases.push(resolve));
        if(live)finished.push(n);
      });
    }
    await tick();
    if(outcome==='muteDuringDecode'){
      await sequence.done;assert.deepEqual(prepared,[1]);assert.deepEqual(started,[]);continue
    }
    assert.deepEqual(started,[1]);assert.deepEqual(prepared,[1,2]);assert.deepEqual(finished,[]);
    if(outcome==='cancel')live=false;
    releases.shift()();await tick();
    if(outcome==='all'){
      assert.deepEqual(prepared,[1,2,3]);assert.deepEqual(started,[1,2]);assert.deepEqual(finished,[1]);
      while(releases.length){releases.shift()();await tick()}
    }
    await sequence.done;
    assert.deepEqual(started,outcome==='all'?[1,2,3,4]:[1]);
    assert.deepEqual(finished,outcome==='all'?[1,2,3,4]:outcome==='cancel'?[]:[1]);
    assert.deepEqual(problems,outcome==='error'?['bad audio']:[]);
  }
  async function clipped(first,second,barge='smart'){
    const calls=[];
    let reads=0;
    const session=new ctx.Session({phase(){},idle(){},preview(){},history:()=>[],busy:()=>true,
      error:t=>{throw Error(t)},submit:t=>calls.push(t),stop:()=>calls.push('STOP'),
      tuning:()=>({barge}),asr:async()=>({text:++reads===1?first:second})});
    const v={overlap:true,active:270,quiet:1700,frames:[new Float32Array(1600)],version:0,prefix:'',variants:[]};
    const s=session.input={voice:v};
    await session.check(s,v,48000);
    await new Promise(r=>setTimeout(r,12));
    return [reads,...calls];
  }
  assert.deepEqual(await clipped('ん。','ん。'),[2]);
  assert.deepEqual(await clipped('ん','んぐっ。'),[2]);
  assert.deepEqual(await clipped('ん','待って。'),[2,'STOP']);
  assert.deepEqual(await clipped('ん。','うん。'),[2]);
  assert.deepEqual(await clipped('とめ','止めて。'),[2,'STOP']);
  assert.deepEqual(await clipped('止めて。','ん。'),[1,'STOP']);
  assert.deepEqual(await clipped('ん？','ん。'),[1,'ん？']);
  assert.deepEqual(await clipped('うん。','ん。'),[1]);
  // A superseded decode may yield the current voice only. It must not
  // submit the short prefix as a separate command or cancel a later answer.
  async function resumed(command,barge='interrupt',options={}){
    let signal={},resolve;
    const calls=[];
    const audio=new ctx.Session({
      playId:()=>signal,phase(){},idle(){},preview(){},history:()=>[],busy:()=>true,
      error:t=>{throw Error(t)},submit:t=>calls.push(t),stop:()=>calls.push('STOP'),
      yieldSpeech:v=>{assert.equal(v,audio.input.voice);calls.push('yield')},
      tuning:()=>({barge}),asr:()=>new Promise(r=>{resolve=r})});
    const v={overlap:true,active:870,quiet:260,version:0,frames:[new Float32Array(14400)],
             playId:signal,prefix:'',spoken:'今日は青空です。',prior:'',matchMs:0,signalMs:870,variants:[],...options};
    const s=audio.input={voice:v};
    const p=audio.check(s,v,48000);
    v.version++;v.abort=null;v.quiet=0;
    if(options.switched)signal={};
    resolve({text:command});await p;
    assert.equal(v,s.voice);
    if(!v.song&&calls.length){
      v.quiet=1700;
      const p2=audio.check(s,v,48000);
      resolve({text:'ちょっと待って、先に六かける七の答えだけ教えて。'});await p2;
      await new Promise(r=>setTimeout(r,12));
    }
    return calls
  }
  for(const m of ['interrupt','smart']){
    const seq=await resumed('ちょっと待って。',m);
    assert.equal(seq[0],'yield');assert.equal(seq.length,2);assert.match(seq[1],/かける/);
    for(const q of ['ちょっと待ってって言って。','止めてはいけない','うん。','今日は。','一番の調査を中止して。','「待って」','待って？'])
      assert.deepEqual(await resumed(q,m),[]);
  }
  for(const cfg of [{song:{}},{prefix:'引用'},{switched:true},{overlap:false},{matchMs:600},{spoken:'ちょっと待って。'}])
    assert.deepEqual(await resumed('ちょっと待って。','interrupt',cfg),[]);
  for(const m of ['wait','queue','revise'])assert.deepEqual(await resumed('ストップ',m),[]);
  {
    const targets=[],a=new ctx.Session({preview(){}});
    a.context={currentTime:10};
    const gain={value:.8,cancelScheduledValues(){},setTargetAtTime(value){targets.push(value)}};
    const s=a.input={voice:{}},p=a.playing={gain:{gain}};
    a.lowerGain(s.voice,p);a.lowerGain(s.voice,p);a.reset(s);
    assert.equal(targets.length,2);assert(Math.abs(targets[0]-.144)<.001);
    assert.equal(targets[1],.8);
  }
  const initial=require('../presets/standard.json').tuning.barge;
  assert.equal(initial,'interrupt');
  assert.deepEqual(await clipped('はい。','',initial),[1,'はい。']);
  assert.deepEqual(await clipped('止めて。','',initial),[1,'STOP']);
  const commands=[];
  const song={command:q=>commands.push(q)};
  const guarded=new ctx.Session({song:()=>song,preview(){},asr:async()=>({text:'一時停止してください。'}),
    submit(){throw Error('song audio reached chat')},error:t=>{throw Error(t)}});
  const sample={song,frames:[new Float32Array(1600)],version:0,active:500,quiet:350};
  guarded.input={voice:sample};
  await guarded.check(guarded.input,sample,48000);
  assert.deepEqual(commands,['一時停止してください。']);
  // A new syllable invalidates the draft without tearing down a live fetch.
  const sent=[],requests=[];
  const provisional=new ctx.Session({phase(){},idle(){},preview(){},history:()=>[],busy:()=>false,
    error(t){throw Error(t)},submit:t=>sent.push(t),asr:(_,signal)=>new Promise(done=>requests.push({signal,done}))});
  provisional.context={sampleRate:48000};
  const mic=provisional.input={pre:[],consecutive:0,noise:.002,habit:{}};
  const frames=(count,v)=>{for(let i=0;i<count;i++)provisional.frame(mic,new Float32Array(1024).fill(v))};
  frames(25,.1);frames(14,0);frames(32,.1);frames(100,0);
  assert.equal(requests.length,2);
  assert.ok(!requests[0].signal.aborted);
  requests[1].done({text:'新しい発言です。'});requests[0].done({text:'古い途中の言葉。'});
  await new Promise(resolve=>setTimeout(resolve,25));
  assert.deepEqual(sent,['新しい発言です。']);
  const replies=[],errors=[],sizes=[];
  let finish;
  const submitted=new Promise(done=>{finish=done});
  const session=new ctx.Session({phase(){},idle(){},preview(){},history:()=>[],busy:()=>false,
    error:t=>{errors.push(t);finish()},submit:t=>{replies.push(t);finish()},asr:async wav=>{
      sizes.push(wav.byteLength);
      return {text:sizes.length===1?'一つ目は、':'二つ目です。'};
    }});
  session.context={sampleRate:48000};
  const s=session.input={pre:[],voice:null,noise:.002,consecutive:0};
  const tail={prior:'夕焼けの写真、友達が撮ったんだね。',spoken:'',active:240};
  for(const q of ['夕焼けの写真','撮ったんだね','ふっ'])assert.equal(session.isPlayback(q,tail),true,q);
  for(const q of ['止めて','待って','違うよ','撮ったんだね？','明日の天気は？'])assert.equal(session.isPlayback(q,tail),false,q);
  assert.equal(session.isPlayback('ふっ',{active:200}),false);
  assert.equal(session.isPlayback('夕焼けの写真',{prior:'夕焼けの',spoken:'写真だよ。'}),true);
  const loud=new Float32Array(1024).fill(.1),quiet=new Float32Array(1024);
  for(let i=0;i<980;i++)session.frame(s,loud);
  for(let i=0;i<90;i++)session.frame(s,quiet);
  const timeout=setTimeout(()=>finish(),2500);
  await submitted;
  clearTimeout(timeout);
  assert.deepEqual(errors,[]);
  assert.equal(sizes.length,2);
  assert.deepEqual(replies,['一つ目は、二つ目です。']);
  console.log('PASS turn boundaries, interruption, recall and one reply after long speech');
})().catch(e=>{console.error(e);process.exitCode=1});
