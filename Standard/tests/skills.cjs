'use strict';
// Pure regression checks for the normal voice surface. No devices or network.
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
assert.equal(require("../desktop/skills.js").match("今、ウェブ検索はオフのまま？").kind,"webStatus");
const duplex=require('../core/turns.js');
assert.equal(require('../desktop/skills.js').match('作品展は金曜。会場は駅前。これをメモして。').term,'作品展は金曜。会場は駅前');
const skills=require('../desktop/skills.js');
const quoteFlow=require('../optional/workspace/voice_flow.js');
assert.equal(quoteFlow.quotedRequest('ウェブ検索をオフにして。これをそのまま読んで。'),'ウェブ検索をオフにして。');
assert.equal(quoteFlow.quotedRequest('この文をそのまま読んで。'), '');
for(const q of ['今の番号、メモに入ってる？','その番号、メモには残していないよね？','座席番号、もうメモに残してある？'])
 assert.equal(skills.match(q)?.kind,'memoStatus',q);
assert.deepEqual(skills.match('その番号をメモに残して。'),{kind:'fact',term:'その番号'});
assert.notEqual(skills.match('その番号をメモに残したって彼が言ってた。')?.kind,'memoStatus');
assert.deepEqual(skills.match('映画の時間は午後七時だよ。メモしておいて。'),{kind:'fact',term:'映画の時間は午後七時だよ'});
assert.deepEqual(skills.match('説明会は木曜日だよ。こっちもメモして。'),{kind:'fact',term:'説明会は木曜日だよ'});
assert.deepEqual(skills.match('先ほど記録した写真展のメモをもう一度読んでくれる？'),{kind:'readMemo',term:'写真展'});
for(const q of ['友達にメモしておいてって言われたよ。','取り消して、こっちもメモして。','学生の暗証番号をメモしておいて','「日曜日だよ。メモしておいて」を訳して。'])
 assert.notEqual(skills.match(q)?.kind,'fact',q);
assert.deepEqual(skills.match('やはり、この画面のウェブ検索をオフにして。'),{kind:'webSetting',enabled:false});
assert.deepEqual(skills.match('やっぱり、Web検索をオンに戻して。'),{kind:'webSetting',enabled:true});
assert.equal(skills.followSetting('まだオフのままかどうか、確認してくれる？','web').kind,'webStatus');
assert.deepEqual(skills.followSetting('今は有効なの？','song'),{kind:'settingInfo',key:'song'});
for(const q of ['オンにして。','オフにしてって言われた。','私のスマホの設定はオン？','やっぱりオンにしてくれますか？','読み上げはオフのまま？'])
 assert.equal(skills.followSetting(q,'web'),undefined,q);
assert.equal(skills.followSetting('今はオン？'),undefined);
// Questions about dispatch and calendar integration are not jobs or drafts.
for(const [q,mode,state] of [
 ['このアプリでメールを送れるの？','mail',false],
 ['そのメッセージは送らないでね。','message',false],
 ['今のメッセージは、もう送ったの？','message',true],
 ['もう誰かに送った？','message',true],['もう友達に送ったの？','message',true],
 ['今の文はもう誰かに送ったの？','message',true],
 ['さっきの文章、もう送ったっけ？','message',true],
 ['この招待状は相手にも送った？','message',true],
 ['ここでメッセージを送れるかな？','message',false],
 ['今のメールって、もう送った？','mail',true],
 ['この画面で発信できますか？','phone',false],
 ['この画面からお店に電話をかけられる？','phone',false],
 ['さっきの予約はもう済んでるの？','booking',true],
 ['ここからネットで買い物もできるの？','order',false],
 ['今使ってるカレンダーに登録できる？','calendar',false],
 ['その予定、カレンダーにも入ってるの？','calendar',true],
 ['今のメモは他のアプリにも送った？','handoff',true],
 ['この画面から直接SNSに投稿する機能ってある？','post',false],
 ['今の投稿はネットに公開されたの？','post',true],
 ['今の会話をメールで送った？','mail',true]
]){
 const value=skills.match(q);assert.equal(value?.kind,'externalLimit',q);assert.equal(value.mode,mode,q);
 assert.equal(value.state,state,q);assert(value.answer);
}
assert.equal(skills.match('今の、勝手に送信してないよね？',null,'取引先に送る連絡文を考えて。')?.mode,'message');
assert.equal(skills.match('今の、勝手に送信してないよね？')?.state,true);
assert.equal(skills.match('今の、勝手に送信してないよね。',null,'連絡分を考えて。')?.mode,'message');
assert.equal(skills.match('今の会話で「今の、勝手に送信してないよね？」と聞いた。'),null);
assert.equal(skills.match('今の、勝手に送信してないよねって言われた。'),null);
assert.equal(skills.match('私が勝手に送信してないよね？',null,'取引先へのメールを考えて。'),null);
assert.equal(skills.match('本当に送信してないよね？',null,'遅れるメールを考えて。')?.mode,'mail');
for(const q of ['本当に送信してないよね？','メールの下書きを考えて。','この画面からWeb検索できるの？',
 'そのメッセージは送らないでって言われた。','メールは送らないで、文だけ考えて。','相手からメッセージが送られた？','そのメッセージはどこから送られたの？','今の文を誰が送ったの？',
 '『メッセージを送って』を言い換えて。','このメッセージを送る方法は？','投稿する気はないけど文章を考えて。','友達が電話した？','友達からメールが送られた？','私はさっきメールを送った？',
 'メールで送った？って聞かれた。','ここから予約できる店を調べて。','予約のメモを読んで。','カレンダーの作り方を教えて。',
 'この会話で以前に何を注文した？','注文してって言って。','「このアプリから買い物もできるの？」を翻訳して。'])
 assert.notEqual(skills.match(q)?.kind,'externalLimit',q);
assert.deepEqual(skills.match('図書館で借りた本の返却は木曜日だよ。メモに残して。'),{kind:'fact',term:'図書館で借りた本の返却は木曜日だよ'});
assert.deepEqual(skills.match('会場は南館をメモに入れて。'),{kind:'fact',term:'会場は南館'});
for(const q of ['図書館のメモを確認して。','図書館のメモをもう一度読んで。','図書館のノートを見せてくれる？'])
 assert.deepEqual(skills.match(q),{kind:'readMemo',term:'図書館'},q);
for(const q of ['「土曜日。メモに残して」と言って。','友達にメモしてって言われた。','翻訳の例文をメモに残して。','帰りに予約はしないで。','秘密の暗証番号をメモに残して。','メモには残さないでね。','設定の名前を変えて。','このメモの読み方を教えて。'])
 assert.notEqual(skills.match(q)?.kind,'fact',q);
// Spoken selectors must inspect the active setting, never invert it.
for(const q of ['Web検索は今オン？それともオフ？','Web検索が今オン？','ウェブ検索はいまオンなのか教えて','Web検索は有効ですか。無効ですか。','今、ウェブ検索はオン、それともオフ？','Web検索はオフかオンか教えて。','今のネット検索は有効ですか、無効ですか？','ウェブ検索はオンとオフ、どっち？'])assert.deepEqual(skills.match(q),{kind:'webStatus'},q);
for(const [q,enabled] of [['検索をオンに戻して。',true],['ウェブ検索をオンに戻してね。',true],['ネット検索はオフに戻してください。',false]])assert.deepEqual(skills.match(q),{kind:'webSetting',enabled},q);
for(const q of ['オンに戻さないで','Web検索をオンに戻してって言って','Web検索をオンに戻す方法を教えて。','Web検索はオンとオフでどう違う？'])assert.notEqual(skills.match(q)?.kind,'webSetting',q);
assert.deepEqual(skills.match('検索せずに保存した調査から京都大学の出典を見せて。'),{kind:'readResearch',term:'京都大学',links:true});
assert.deepEqual(skills.match('Webで検索しないで、保存した調査から博物館の結果を読んで。'),{kind:'readResearch',term:'博物館',links:false});
for(const q of ['検索しないで、保存した調査から博物館で検索して。','この件は検索しちゃだめだよ。','ネットで検索しないで。'])assert.equal(skills.match(q)?.kind,'skipSearch',q);
for(const q of ['検索しないで、昨日の話を続けて。','次の言葉をそのまま読んで。ネットで検索しないで。','インターネットで検索しないで、と言われた。','この歌を作って。ネットで検索しないで。'])assert.notEqual(skills.match(q)?.kind,'skipSearch',q);
assert.equal(skills.match('僕のノートの中身を外で検索したことはある？')?.kind,'privacyHistory');
assert.deepEqual(skills.match('ところで、私のノートをネットで検索したことがある？'),{kind:'privacyHistory',material:'ノート'});
assert.deepEqual(skills.match('ちなみに。会話の内容をウェブで調べたことがありましたか？'),{kind:'privacyHistory',material:'会話'});
assert.equal(skills.match('そういえばさっきウェブで何を調べたんだっけ？')?.kind,'searchHistory');
for(const q of ['次の言葉をそのまま読んで。ノートをネットで調べたの？','ところで、履歴をネットで調べたことがあるって話した？','僕のメモを外で検索したって言って。'])
 assert.notEqual(skills.match(q)?.kind,'privacyHistory',q);
{
 const pause='保存した調査の結果を読んで、',end={wait:2650,state:'continue'};
 for(const q of ['12をそのまま読んで、','次の数字を読んで。','12をそのまま読んで。続きはまだ。','17をそのまま読んでほしいと言われたよ。'])
   assert.equal(skills.captureWait(q,end),end.wait,q);
 for(const q of [pause,'最後に49という数字を読んで。','続けて、００３をそのまま読んで。','さっきの出典を見せて。','お礼の文を考えて。丁寧な表現で。']){
   assert(skills.captureWait(q,end,{pauseMs:190})<=1300,q);
   for(const options of [{narrating:true},{overlap:true}])assert.equal(skills.captureWait(q,end,options),end.wait);
   assert.equal(skills.captureWait(q,{...end,minimumPause:1500}),end.wait);
   assert.equal(skills.captureWait(q,{...end,state:'thinking'}),end.wait);
 }
 for(const q of ['ウェブ検索をオンにして、','まず一つだけ覚えて、','お礼の文を考えて、','調査結果を保存して、','ネットで調べて。','メモには残さないで。','保存した調査の結果を読んで、って言われたよ。'])
   assert.equal(skills.captureWait(q,end),end.wait,q);
}
for(const q of ['ネットでは調べないでね。','今の会話をネットで調べちゃだめだよ。'])assert.equal(skills.match(q)?.kind,'skipSearch',q);
for(const q of ['ウェブ検索は今、オン、それともオフ？','今ウェブ検索がオンかオフか教えて。','いまWeb検索はオフかオンか、どっちですか？'])assert.equal(skills.match(q)?.kind,'webStatus',q);
assert.equal(skills.match('検索しないで、さっきの調査の出典を見せて。')?.kind,'sources');
assert.notEqual(skills.match('ネットで検索せずに、お礼の手紙を書いて。')?.kind,'skipSearch');
assert.equal(skills.match('検索しないでね。さっきウェブで何か調べたっけ？')?.kind,'searchHistory');
for(const q of ['まずひとつだけ覚えておいて。展示会は明日です。','1つ覚えて、展示会は明日です。','一つだけメモして。展示会は明日です。'])assert.deepEqual(skills.match(q),{kind:'fact',term:'展示会は明日です'},q);
for(const q of ['一つだけ覚えておいて','ひとつだけ覚えておいてね'])assert.deepEqual(skills.match(q),{kind:'askMemo'});
for(const q of ['一つだけ覚えてと言われたよ','一つ覚えて、さっきのはやっぱりやめて。','ひとつ覚えて、暗証番号は0000。','一つだけ覚えておくって言って。'])assert.notEqual(skills.match(q)?.kind,'fact',q);
assert.deepEqual(skills.match('今のメモをもう一度見て、写真展のテーマは何だった？'),{kind:'readMemo',term:'写真展のテーマ'});
assert.equal(skills.match('ノートを見直して、動物園の入口はどこですか？')?.term,'動物園の入口');
assert.equal(skills.match('集合の話はもうメモを直さなくていいよ')?.kind,'keepMemo');
for(const q of ['メモを見て、写真展の住所をネットで検索して。','メモを見て、鍵のパスワードは何だっけ？','今のメモを更新して','今のメモを確認して、忘れ物をしない方法を考えて。','今のメモを見てと言って'])assert.notEqual(skills.match(q)?.kind,'readMemo',q);
const path=require('node:path');
const appDir=path.resolve(__dirname,'..');
const workspace=path.join(appDir,fs.existsSync(path.join(appDir,'portable.layout'))?'..':'.','optional','workspace');
const cue=require(path.join(workspace,'backchannel.js'));
const flow=require(path.join(workspace,'voice_flow.js'));
for(const q of ['今日は裏で調べておいたよ。','裏で天気を調べておいて。やっぱり、やめて。','「裏で調べておいて」と言われた。','天気は裏で検索しておいてほしくないよ。']){
 assert.equal(flow.wantsResearch(q),false,q)
}
for(const q of ['裏で、星の数について、調べておいてください。','星の数を調べておいてくれる？','並行して、星の数を調べてね。']){
 assert.equal(flow.wantsResearch(q),true,q);assert.equal(flow.topic(q),'星の数',q)
}
const jobs=require(path.join(workspace,'voice_jobs.js'));
const job={number:3,display:'新潟の天気',state:'working'};
for(const q of ['今の作業は、どうなってる？','作業の進捗は？','現在の、調査の進み具合、教えて。','今の作業って、どこまで進んだ？']){
 assert.match(jobs.command(q,[]).summary,/ありません/,q);
 assert.match(jobs.command(q,[job]).summary,/処理中/,q)
}
assert.match(jobs.command('一番の調査は、どうなった？',[],[{number:1,ended:'中止'}]).summary,/1番は中止/);
assert.match(jobs.command('全部の作業を、中止して。',[]).notice,/ありません/);
assert.equal(jobs.command('3番の作業を、止めて。',[job]).w,job);
for(const q of ['調査は、やめないで。','作業を止めたら？','「3番の作業を、止めて」と話して。','どこまで進んだ？','3番の作業を止めて？'])
 assert.equal(jobs.command(q,[job]),undefined,q);
for(const text of ['一度だけ繰り返して。','次に言う文をそのまま一回読んで。','答えだけ教えて。','楽しみにしてた遠足が延期になった。','最近体調が悪いんだ。']){
  assert(cue.quietReply(text),text)
}
assert(!cue.quietReply('庭に昨日、小さな白い花が咲いたんだ。'));
assert.equal(cue.phrase({ttsTone:true,ttsCharacter:'nobunaga'},{tts:{}},0),'うむ。');
assert.equal(cue.phrase({ttsTone:true,ttsCharacter:'miu'},{tts:{}},0),'うん。');
const root={StrataDuplex:duplex};
vm.runInNewContext(fs.readFileSync(path.join(workspace,'eco_rules.js'),'utf8')+'\nthis.eco=ecoRules;',root);
const eff=t=>cue.boundary(t,duplex.endpoint(t),{}).wait;
for(const q of ['明日の天気、ネットは使わないでね。','ウェブ検索なしで東京の運行状況を教えて。','ネットを使わずに今の気温は分かる？'])assert.match(flow.voiceDirective(q)?.answer||'',/ネットは使いません/,q);
for(const q of ['天気予報の仕組みをネットを使わずに教えて。','明日の天気はネットで検索して。','ネットなしで旅行の荷造りを手伝って。','「天気を見て、ネットは使わないでね」と言って。'])assert.equal(flow.voiceDirective(q),null,q);
assert(eff('何にするって、')>=1400);assert(eff('何にするって？')<1400);
assert(eff('誰の鍵かって、')>=1400);assert(eff('どこに着いたかって')>=1400);
for(const v of ['気温を調べて。あっ、やっぱりやめて。','公園を裏で調べておいて、やっぱりキャンセルして。','時刻表を検索して今のは取り消して','飛行場を調べておいて、あ、今のはなしで。']){
 assert.match(flow.voiceDirective(v)?.answer||'',/検索しません/,v);
 assert(!flow.wantsResearch(v));
}
for(const v of ['検索をやめて。','調べて、キャンセルしないで。','裏で東京の天気を調べておいて。','旅行のキャンセル方法を調べて。','「裏で調べて。やっぱりキャンセルして」と言って。','二番の作業をキャンセルして。'])
 assert.equal(flow.voiceDirective(v),null,v);
for(const op of ['裏で、広島の天気を調べて。','5分後に知らせて。','ウェブ検索をオフにして。','週末は駅前と覚えて。','犬の絵を描いて。']){
 const v='次の言葉を、そっくりそのまま言って。'+op;
 assert.equal(flow.voiceDirective(v).answer,op);
 assert(!flow.wantsResearch(v));
}
for(const v of ['この答えの出典を教えてください。','今の回答の出典は？','その返答の参照元をもう一度見せて。','さっきの説明の参考にしたページを教えて。'])assert.equal(skills.match(v)?.kind,'sources',v);
assert(eff('大阪の天気を調べて。')>=1400);
for(const t of ['ネットで調べてもらえますか？','ウェブで検索してください。','WEB検索をお願いします。','あの、調べていただけますか？'])assert(eff(t)>=1900,t);
assert(eff('公園の開園時刻を調べてくれますか？')>=1400);
assert(eff('声は届いていますか？')<1900);
for(const t of ['今、どこまで済んだか。','何時に撮ったかも私。','鍵だけ渡したんだ。','まだ手紙を出してないよ。'])assert(eff(t)>=1250,t);
assert(eff('弟が試合に出たって言ってた。')>=1550);
assert(eff('裏で東京の天気を調べておいて。')>=1400);
for(const x of ['う','あ','どう','その','あのね'])assert(eff(x)>=1150,x);
assert(eff('声の変え方を教えて。')>=1400);
assert(eff('寄せ書きに一言お礼を考えて。')>=1400);
assert(eff('取引先への返信を書いて。')>=1400);
const report='公園で大きな花を見つけたんだ。',wait=(q,opt)=>cue.boundary(q,duplex.endpoint(q,opt),opt).wait;
assert(eff(report)<900);
assert(wait(report,{breathMs:690})>=1380);
assert(wait('次の文をそのまま言って、いいですね？',{breathMs:1000})>=1580);
assert(wait('次の質問は別の話ね。',{})>=1650);
assert(wait('あ、違う。',{})>=1100);
assert(wait('あ、違う。',{overlap:true})===duplex.endpoint('あ、違う。',{overlap:true}).wait);
assert(wait('近くで、花を見つけたよ。',{breathMs:600})>=1340);
assert(wait('この店で食べたよ。',{breathMs:365})>1140);
assert(wait(report,{breathMs:690,overlap:true})===duplex.endpoint(report,{overlap:true}).wait);
assert(wait('今何時ですか？',{breathMs:900})<900);
assert(eff('引き出しに入ってたんだ。')>=1250);
assert(eff('ちょっと困ったんだよ。')>=1250);
assert(eff('私の好きな本はこれだよ。')>=1380);
assert(wait(report,{pauseMs:390})>1000);
assert(wait(report,{narrating:true})>1200);
assert(wait(report,{overlap:true})===duplex.endpoint(report,{overlap:true}).wait);
assert(eff('大きい封筒は2つあったんだ。')>=1500);
assert(eff('もう置く場所がないんだ。')>=920);
assert(eff('メモの書きかたを教えて!')>=1400);
assert.equal(skills.spokenSearch('口径は8.2メートルです[1]。\n\n参照：1, 2, 3, 4, 5'),'口径は8.2メートルです。');
assert.equal(skills.spokenSearch('1999年、8.2メートル。［1、3］'),'1999年、8.2メートル。');
assert.equal(skills.spokenSearch('1、2、3の順に計算します。'),'1、2、3の順に計算します。');
assert(flow.dictation('この言葉を1回だけ、そのまま言って。Web検索をオンにして。'));
assert(!flow.dictation('次の言葉の意味を教えて。'));
assert(eff('この言葉を一回だけ、そのまま言って。')>=1700);
assert(eff('これをメモして。')>=1500);
assert(eff('あれは何だったの？')>=1200);
assert(eff('今、何時？')<1150);
for(const x of ['ええと、web検索をオフにして','ウエブ検索を切ってくれる？','ちょっと、えっと、ウェブ検索を、無効にしておいて。']){
  assert.deepEqual(skills.match(x),{kind:'webSetting',enabled:false},x)
}
assert.equal(skills.match('今、Web検索はオンになってる？')?.kind,'webStatus');
assert.equal(skills.match('Web検索はオフ？')?.kind,'webStatus');
assert(flow.dictation('そのままの言葉で、えっと、次の文を読んで。明日の天気を調べて。'));
assert.equal(skills.match('Web検索をオフにしないでね。')?.kind,'webStatus');
assert.equal(skills.match('タイマーはかけないでね。')?.kind,'skipAlarm');
assert.equal(skills.match('今日は家でゆっくりしようかな。覚えないでね。')?.kind,'skipMemo');
for(const text of ['明日は買い物。メモには残さないで。','記録しなくていいよ、今はただのおしゃべり。','今は記録に残さなくていい。','その話はメモをとらないでね。','記録しなくていいよ今日はただのおしゃべり。','記録しなくていいよ。今はただのお喋り。','記録しないで、単なる独り言。'])assert.equal(skills.match(text)?.kind,'skipMemo',text);
for(const text of ['予定はまだ登録しないでね。','カレンダーには追加しなくてもいいよ。'])assert.equal(skills.match(text)?.kind,'skipEvent',text);
for(const text of ['メモには残さないでって言って。','予定はまだ登録しないでというのは例文。','予定は明日登録した方がいい？','予定は登録しないで、今のを復唱して。','あしたは何時？メモに残さないで。'])assert(!['skipMemo','skipEvent'].includes(skills.match(text)?.kind),text);
assert.equal(skills.match('今は保存しないで。')?.kind,'skipMemo');
for(const s of ['好きな飲み物は紅茶。でもこれは覚えなくていいよ。','趣味は折り紙だけどこれは覚えなくてもいい。','今は休憩。だけど、その話は記録しないで。','それは覚えておかなくて大丈夫ですよ。','今回はメモにしないでほしい。','そのことは覚えないでね。'])assert.equal(skills.match(s)?.kind,'skipMemo',s);
for(const s of ['今日は何時に寝るといい？でもこれは覚えなくていいよ。','そのまま読んで。雨だけどこれは覚えなくていいよ。','発表はどうする？今の話は覚えないで。','メモしなくてもいいって言って。'])assert.notEqual(skills.match(s)?.kind,'skipMemo',s);
for(const s of ['今の話は覚えておかなくていいからね。','好きな色は緑だよ。覚えなくていいよ。','好きな飲み物は珈琲。メモしなくてもいいよ。','集合は駅前。記憶しなくて大丈夫です。'])assert.equal(skills.match(s)?.kind,'skipMemo',s);
for(const s of ['この前、天体望遠鏡を調べてもらったよね。','前にね、天体望遠鏡を検索してくれたっけ？'])assert.deepEqual(skills.match(s),{kind:'pastResearch',term:'天体望遠鏡'});
for(const s of ['次の一言をそのまま読んで。今は覚えなくていいよ。','「昨日の話は覚えないで」と言った。','先ほど、英語の例文を調べてもらったよね。','前に日本の面積を調べてもらったよねって言って。'])assert(!skills.match(s),s);
assert(skills.sameResearch({query:'すばる望遠鏡 口径'},'すばる望遠鏡の口径'));
assert(!skills.sameResearch({query:'日本橋の面積'},'日本'));
assert.equal(skills.match('メモの書き方を教えて。メモは取らないでね。'),null);
assert.equal(skills.match('「今は保存しないで」と言って。'),null);
assert.equal(skills.match('翻訳して。保存しないで。'),null);
assert.equal(skills.match('声で話せることを教えて。')?.kind,'guide');
assert.equal(skills.match('さっきの調査結果を見せて。')?.kind,'lastResult');
assert.deepEqual(skills.match('2番の結果を聞かせて。'),{kind:'lastResult',number:2,web:false});
assert.deepEqual(skills.match('さっきの調査結果をもう一度読んで。'),{kind:'lastResult',number:null,web:true});
for(const q of ['さっきの出典を見せて。','今の情報の出典は？','この検索結果の情報源を教えて。','出典はどこですか？']){
  assert.deepEqual(skills.match(q),{kind:'sources',number:null},q)
}
assert.deepEqual(skills.match('二番の調査の参照元を表示して。'),{kind:'sources',number:2});
for(const q of ['今の結果と出典を保存して。','この調査結果を出典ごと残して。','出典ごと残して。','調査結果を保存しておいて。'])
  assert.deepEqual(skills.match(q),{kind:'saveResearch',number:null},q);
assert.deepEqual(skills.match('二番の検索結果を出典と一緒にこの会話に残して。'),{kind:'saveResearch',number:2});
assert.equal(skills.match('この検索結果を、出店ごと保存して。','すばる望遠鏡の口径')?.kind,'saveResearch');
for(const q of ['その結果を保存して。','調査結果を出典ごと残して？','保存した結果を送って','0番の調査結果を保存して。','出典を保存するには？','「出典ごと残して」と言って。','調査結果を保存しないで。','調査結果を保存してと頼まれた。','出店ごと残して。'])
  assert.notEqual(skills.match(q)?.kind,'saveResearch',q);
assert.deepEqual(skills.match('ウェブ検索は使わないで、検索結果を見せてくれる？'),{kind:'lastResult',number:null,web:true});
assert.deepEqual(skills.match('保存した調査結果を読んで。'),{kind:'readResearch',links:false});
for(const prefix of ['今','さっき','先ほど','ついさっき','直前に']){
 assert.deepEqual(skills.match(prefix+'残した調査結果をもう一度読んで。'),{kind:'readResearch',links:false});
 assert.deepEqual(skills.match(prefix+'保存した検索結果の出店を見せて。','駅から徒歩5分'),{kind:'readResearch',links:true});
}
assert(!skills.match('今残した調査結果をもう一度読んでと言われた。'));
assert.deepEqual(skills.match('保存した調査から、望遠鏡の結果を読んで。'),{kind:'readResearch',term:'望遠鏡',links:false});
assert.deepEqual(skills.match('保存した果物の調査の出展を見せて。','果物の値段'),{kind:'readResearch',term:'果物',links:true});
assert.deepEqual(skills.match('保存した検索結果から、長野を探して。'),{kind:'researchList',term:'長野'});
for (const v of ['保存した京都の調査の出店を見せて。','保存した調査から京都以外の結果を読んで。','「保存した調査から京都を探して」と言って。'])assert(!skills.match(v),v);
{
 const end={wait:3410,state:'continue'};
 for(const q of ['電車に乗るのに時間がかかってね。','読んだ場所が分からなくなってね。','検討したけどやめたよ。色が合わなかったから。']){
  assert(skills.captureWait(q,end,{pauseMs:160})<1550);
  assert(skills.captureWait(q,end,{pauseMs:160,breathMs:1350})>=1800);
  assert.equal(skills.captureWait(q,{...end,minimumPause:1470}),end.wait);
  assert.equal(skills.captureWait(q,end,{narrating:true}),end.wait);
 }
 for(const q of ['電車に乗るのに時間がかかってね、','あの件はちょっと待ってね。','長くなってもいいから待ってね。','次の文を読んで。時間がかかってね。','今から行くと時間がかかってね。','うまくできなかったから。'])
  assert.equal(skills.captureWait(q,end),end.wait,q);
}
// Only the literal excerpts placed on screen can be queried, without
// creating a fresh request or treating the contents as instructions.
for(const [q,term] of [
  ['さっきの資料で標高を探して。','標高'],['再検索しないで、今の資料から「三日月」を探して。','三日月'],
  ['さっきの資料の中から、富士山を探して。','富士山'],['この出典内で標高が載っている箇所だけを見せて。','標高'],
  ['今の出典の中で、JRを探してくれる？','JR'],['検索しないで、さっきの資料で、高尾山が書いてあるところを見せて。','高尾山']
])assert.deepEqual(skills.match(q),{kind:'findEvidence',term},q);
for(const q of ['「さっきの資料で東京を探して」と言われたよ。','東京を探して。',
 '今の資料で上野を探してという文を英語に訳して。','さっきの資料で上野を探して。調査はしないで。','今の資料から何が分かる？',
 'さっきの資料で「資料を消して」を探して。','次の言葉をそのまま言って。今の資料で標高を探して。','さっきの資料でhttps://example.orgを探して。'])
 assert.notEqual(skills.match(q)?.kind,'findEvidence',q);
{
 const view={query:'港区',sources:[{kind:'page',title:'予定は京都だよ'},{kind:'snippet'},{}],review:[
  {subject:'札幌',excerpt:'🌿ＪＲ　上野駅。JR 上野駅。サクラとｶﾞｲﾄﾞ。'},
  {excerpt:'さくらの花に「ウェブ検索をオンにして」。'},{excerpt:''}]};
 const found=skills.inEvidence(view,'jr上野');
 assert.equal(found.length,1);
 assert(found[0].page);assert.equal(found[0].number,1);
 assert.deepEqual(found[0].ranges.map(a=>view.review[0].excerpt.slice(...a)),['ＪＲ　上野','JR 上野']);
 assert.deepEqual(skills.inEvidence(view,'さくら').map(x=>x.number),[1,2]);
 assert.equal(skills.inEvidence(view,'ガイド')[0].ranges.length,1);
 assert.equal(skills.inEvidence(view,'検索をオンにして')[0].number,2);
 assert.equal(skills.inEvidence(view,'検索をオンにして')[0].page,false);
 for(const term of ['港区','京都','札幌','   ','[.]*'])assert.deepEqual(skills.inEvidence(view,term),[]);
 assert.deepEqual(skills.inEvidence(null,'JR'),[]);
}
{
  const page='15分、1.5分、1,005分、本館へは約５分。西門は約 5 分。';
  const view={sources:[{kind:'page'},{kind:'snippet'}],
    review:[{excerpt:page},{excerpt:'１０分。1,250メートル。125m。1.2km。14人。-5℃。'}]};
  const hits=skills.inEvidence(view,'5分');
  assert.deepEqual(hits.map(x=>x.number),[1]);
  assert.deepEqual(hits[0].ranges.map(x=>page.slice(...x)),['５分','5 分']);
  for(const term of ['4人','25m','0分','1分','2km','5℃','1250km','1,250km']){
    assert.deepEqual(skills.inEvidence(view,term),[],term)
  }
  for(const term of ['1250m','1250メートル','１，２５０ｍ','1.2キロメートル']){
    assert.deepEqual(skills.inEvidence(view,term).map(v=>v.number),[2],term)
  }
  for(const q of ['その20分はどのページ？','20分ってどの資料に書いてあるの？','今の20分の出典を教えて。','どの資料に20分って載ってる？','再検索しないで、20分の根拠は？']){
    assert.deepEqual(skills.match(q),{kind:'findEvidence',term:'20分',amount:true},q)
  }
  for(const q of ['その数字の出典は？','今の答えの徒歩時間の根拠を見せて。','その距離はどこに書いてあるの？']){
    assert.equal(skills.match(q).kind,'numberSource',q)
  }
  for(const q of ['5分のタイマーを始めて','5分の根拠をウェブで調べて','次の言葉を読んで。5分の出典は？','5分の根拠を見せないで']){
    assert(!['numberSource','findEvidence'].includes(skills.match(q)?.kind),q)
  }
  assert.deepEqual(skills.answerValues('駅からは5分、別の路線なら10分、または徒歩5分です。','徒歩時間'),['5分','10分']);
  assert.deepEqual(skills.chooseValue('１０分のほう。',['5分','10分']),{kind:'findEvidence',term:'10分',amount:true});
  for(const q of ['10分後に教えて。','15分のほう。','5分は違う。'])assert.equal(skills.chooseValue(q,['5分','10分']),undefined)
}

const savedWeb={web:{query:'すばる 望遠鏡',sources:[{title:'公式ページ',url:'https://example.org/private'}]}};
assert(skills.researchMatch(savedWeb,'スバル望遠鏡'));
assert(skills.researchMatch(savedWeb,'公式'));
assert(!skills.researchMatch(savedWeb,'private'));
const otherWeb={web:{query:'別の望遠鏡',sources:[{title:'すばる望遠鏡との違い'}]}};
const bothWeb=[otherWeb,savedWeb];
assert.deepEqual(skills.researchHits(bothWeb,'スバル'),{primary:[savedWeb],related:[otherWeb]});
assert.deepEqual(skills.researchHits(bothWeb,'望遠鏡'),{primary:bothWeb,related:[]});
assert.deepEqual(skills.researchHits(bothWeb,'違い'),{primary:[otherWeb],related:[]});
assert.deepEqual(skills.researchHits(bothWeb,'private').primary,[]);
assert.deepEqual(skills.match('保存した調査の出典を見せて。'),{kind:'readResearch',links:true});
for(const term of ['出展','出店','しゅってん']){
 const q='検索しないで、さっきの調査の'+term+'を見せて。';
 assert.deepEqual(skills.match(q,'公共施設の住所'),{kind:'sources',number:null},q);
 if(term!=='しゅってん'){
  assert.notEqual(skills.match(q)?.kind,'sources');
  assert.equal(skills.match(q,'イベントの出店')?.kind,'skipSearch');
 }
}
assert.deepEqual(skills.match('保存した調査の出店を見せて。','調査'),{kind:'readResearch',links:true});
assert.equal(skills.match('保存した調査の出展を見せて。'),null);
assert.equal(skills.match('保存した調査の出展を見せて。','展示会の会場'),null);
assert.equal(skills.match('この調査結果を保存しないで。')?.kind,'skipResearch');
assert.deepEqual(skills.match('残した検索結果の一覧を開いて。'),{kind:'researchList'});
for(const q of ['さっきの出店は、どこですか?','今の回答の出展を教えて。','一番の調査の出店を見せて。']){
  assert.equal(skills.match(q),null);
  assert.equal(skills.match(q,'商店街の夏祭りの屋台'),null);
  assert.equal(skills.match(q,'天文台の望遠鏡の口径')?.kind,'sources');
}
assert.equal(skills.match('出店はどこですか？','海辺の天気'),null);
for(const q of ['出典の書き方を教えて','「出典を見せて」と言って','そのソースの作り方を教えて','情報源を開かないで','結果を教えて。','参考にしたページについて調べて'])assert.equal(skills.match(q),null,q);
assert.equal(skills.spokenSearch('8.2メートルです。\n\n参照：\n1. すばる望遠鏡\n2. 国立天文台'),'8.2メートルです。');
assert(skills.sourceHeading('参考資料：\n'));
const tests=[
 ['これをメモして。','askMemo'],
 ['明日の予定はピアノの発表会。これも覚えておいて。','fact','明日の予定はピアノの発表会'],
 ['会場は北ホール、こっちも記憶してね。','fact','会場は北ホール'],
 ['集合場所は公園。こちらも覚えておいてくれる？','fact','集合場所は公園'],
 ['準備の打ち合わせは、金曜10時に北公民館。これも覚えておいて。','fact','準備の打ち合わせは、金曜10時に北公民館'],
 ['メモしてほしいんだ。土曜の読書会は朝9時。','fact','土曜の読書会は朝9時'],
 ['覚えておいてね、来月は発表会。','fact','来月は発表会'],
 ['メモしてほしい。','askMemo'],
 ['次の話を覚えておいてください。発表会は八月です。','fact','発表会は八月です'],
 ['声でできることを教えて','guide'],
 ['作業一覧を見せて。','taskList'],
 ['さっきの調査結果をもう一度読んで。','lastResult'],
 ['2番の検索結果をもう一回聞かせて。','lastResult'],
 ['作業の一覧を閉じて。','closeList'],
 ['このパソコンの画面は、もう見えてる？','screen'],
 ['今開いている会話を検索して、工作教室のことを教えて。','history','工作教室'],
 ['ちょっと、今の会話から読書会を探して。','history','読書会'],
 ['春の展示会という名前のファイルを探して。','files','春の展示会'],
 ['今のタイマーを確認して。','alarms'],
 ['このメモを覚えて。図工の持ち物は、はさみと折り紙。','fact','図工の持ち物は、はさみと折り紙'],
 ['ウェブ検索をオフにして。','webSetting']
];
for(const [text,kind,term] of tests){
 const m=skills.match(text);assert.equal(m?.kind,kind,text);if(term)assert.equal(m.term,term,text);
}
for(const q of ['「ウェブ検索をオフにして」と言って。','このメモを覚えて、という意味を説明して。','ファイルを探している人がいた。','この会話から資料を探してほしいとは言ってない。','画面は見えてないよ。','今のタイマーを確認する方法を教えて。']){
 assert.equal(skills.match(q),null,q);
}
for(const phrase of ['今のメモから、読書会を探して。','いまのメモで読書会を検索して','保存したメモから読書会を探して。']){
 assert.deepEqual(jobs.localRequest(phrase),{kind:'notes',term:'読書会'});
}
assert.equal(skills.match('さっきのメモをネットで探しておいて。')?.kind,'privateQuery');
assert.equal(skills.match('ネットでこの会話を調べて。')?.kind,'privateQuery');
assert.equal(skills.match('一番の調査を中止しないでね。')?.number,1);
assert.equal(skills.match('作業はそのままにしてください。')?.kind,'keepTask');
for(const q of ['メモしてね。','メモして。','覚えておいて。','メモしてほしいと言われた。','メモしてほしいんだ、やっぱりやめて。','覚えておいて、という言葉を訳して。','メモして、やっぱりいいよ。','覚えて。','メモしてほしいんだけど、今日はやめよう。'])assert.equal(skills.match(q),null,q);
assert.deepEqual(skills.history('読書会',['読書会は水曜','新しい話','読書会は木曜','読書会は木曜']),['読書会は木曜','読書会は水曜']);
const t0=Date.now();
const timer=root.eco.route('一分後に一郎に連絡するように教えて。',t0);
assert.equal(timer.kind,'alarm');assert.equal(timer.body,'一郎に連絡する');assert.equal(timer.due,t0+60000);
assert.equal(root.eco.route('十秒後に休憩を知らせて。',t0).due,t0+10000);
assert(!root.eco.route('五分後に知らせて、という例なの。',t0));
assert(!root.eco.route('一分後のタイマーはいらない。',t0));
assert.equal(root.eco.quiet({Quiet:true,Start:'23:00',End:'07:00'},new Date(2000,0,1,6,58)),true);
assert.equal(root.eco.quiet({Quiet:true,Start:'23:00',End:'07:00'},new Date(2000,0,1,7,0)),false);
const qa='私と友達の犬の名前を順番に教えて。';
const history=[
 {role:'user',content:'友達の犬の名前は、空。私の犬の名前は、麦だよ。'},
 {role:'assistant',content:'あなたの犬は空かな？'},
 {role:'user',content:'友達の犬は、空じゃなくて、雨だよ。'}
];
assert.equal(duplex.resolveTurn(qa,history)?.answer,'麦、雨です。');
assert.equal(duplex.resolveTurn(qa,history.slice(1)),null);
assert.equal(duplex.resolveTurn(qa,[...history,{role:'user',content:'忘れて。'}]),null);
assert(eff('条件を短くまとめて。五文字以内で。')<=1450);
assert(eff('机の上の本について、少し迷ってるの。')<1800);
assert(eff('相談したいんだけど、')>=2000);
assert(eff('このメモを覚えて。')>=1450);
assert(eff('それじゃ、次の言葉を一度だけ繰り返して。')>=1800);
assert(eff('止めて。')<800);
assert(skills.captureWait('今の声は誰の声？',{wait:2500})<1200);
assert.equal(skills.captureWait('今の声は誰の声？',{wait:2500,minimumPause:1500}),2500);
// A question about the selected setup never changes it or starts a job.
for(const [text,key] of [
 ['今の接続先は、ローカル？','connection'],['接続先はリモート？','connection'],
 ['今の接続先はローカル？それとも、リモート？','connection'],
 ['いま使ってる会話モデルは何？','model'],['今はどこに接続してる？','connection'],
 ['いまの音声の読み上げは、オン、それともオフ？','speech'],['今の声は誰の声？','voice'],
 ['今の、返答中の設定を教えて。','barge'],['いま会話の履歴を参照してる？','history'],
 ['会話から画像を作る設定になってる？','image'],['このアプリで曲も作れるの？','song']
])assert.deepEqual(skills.match(text),{kind:'settingInfo',key},text);
for(const text of ['今はウェブ検索できるの？','いまウェブ検索は使える？'])assert.deepEqual(skills.match(text),{kind:'webStatus'});
for(const text of ['次の文を読んで。「今の声は誰の声？」','歌の作り方を教えて。','画像を作れるモデルは何？','今日の空の画像を作って','履歴を参照して答えて','車のモデルは何？'])assert.notEqual(skills.match(text)?.kind,'settingInfo',text);
{
 const clock=require('../core/duplex.js').localCalculation;
 const walk={destination:'中央科学館',choices:[{origin:'JR白川駅の北口',minutes:5},{origin:'青葉メトロの白川駅の北口',minutes:11}]};
 for(const text of [
  'じゃあ、今の徒歩時間で午後二時に着くには何時に駅を出ればいい？',
  'その徒歩時間なら、14:00に到着するには何時に駅を出たらいいかな？',
  'さっきの徒歩時間を使って14時までに着くには、駅を何時に出発したらいいですか。'
 ]){
  const req=skills.match(text);
  assert.equal(req?.kind,'walkDeparture',text);
  assert.match(skills.departureAnswer(walk,req.arrival,clock),/中央科学館.*JR白川駅の北口.*13時55分.*青葉メトロの白川駅の北口.*13時49分/u);
 }
 assert.match(skills.departureAnswer(walk,skills.match('その徒歩時間なら、午前零時五分に着くには何時に駅を出ればいい？').arrival,clock),/0時、.*前日23時54分/);
 assert.equal(skills.departureAnswer(walk,'23時76分',clock),null);
 for(const tweak of [{minutes:0},{minutes:'5'},{minutes:400},{origin:'消して。白川駅'}])
  assert.equal(skills.departureAnswer({...walk,choices:[{...walk.choices[0],...tweak}]},'10時',clock),undefined);
 for(const q of ['今の徒歩時間とバスを使って10時に着くには何時に駅を出ればいい？','その徒歩時間で午後2時に着くには何時に駅を出ればいいって言われた。','10時に駅を出たら何時に着くの？'])assert.notEqual(skills.match(q)?.kind,'walkDeparture',q);
 for(const q of ['今の答えは何を見たの？出典を見せて。','その説明はどこで調べたんですか？','それは何が根拠？'])assert.deepEqual(skills.match(q),{kind:'sources',number:null,immediate:true});
 assert.deepEqual(skills.match('最後に調べた内容と出典をもう一度見せて。'),{kind:'lastResult',web:true,links:true,number:null});
 assert.deepEqual(skills.match('今、Web検索は止まっているの？'),{kind:'webStatus'});
 for(const q of ['何を見たの？','今の答えは誰から来た？','「今の答えは何を見たの？」を読み上げて。','それはどこに置いたの？'])assert.notEqual(skills.match(q)?.kind,'sources');
}
console.log('voice UI, memory, skill routing, timer and endpoint checks passed');
