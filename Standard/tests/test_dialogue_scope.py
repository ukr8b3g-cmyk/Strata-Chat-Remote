"""Offline regression coverage for intent, evidence, interruption and constrained selection."""
import array
import unittest
from unittest.mock import Mock
from core import social,dialogue,speech
from core.choices import capacity
from adapters import pcm

def history(*turns):
    return [dict(role=("assistant" if n%2 else "user"),content=t) for n,t in enumerate(turns)]

class DialogueScope(unittest.TestCase):
    def test_latest_contrast_keeps_the_action_and_speaker(self):
        from core.confirmed import confirmation, lookup
        s="借りたのは辞書じゃなくて図鑑だよ。"
        q="何を借りたって言ったっけ？"
        rows=history("辞書かな。","雑誌だよ。",s,"辞書だね。")
        self.assertEqual(lookup(rows,q),"図鑑だよ。")
        self.assertFalse(lookup(rows,q.replace("借りた","買った")))
        self.assertFalse(lookup(history("何かを借りたよ。",s),q))
        for other in ("「"+s+"」","もし"+s,s+"まだ不明。",s.replace("図鑑","未定")):
            self.assertFalse(lookup(history(other,"図鑑かな。"),q))
            self.assertFalse(confirmation(other))
        self.assertEqual(confirmation("確認したら送ったのは一昨日だったよ。"),"一昨日だったんだね。")
        self.assertFalse(confirmation("確認したら送ったのは一昨日だったかも。"))

    def test_opener_only_depends_on_the_heard_prefix(self):
        rows=history("行ってきた。","そうなんだ。","帰ったよ。","おかえり。")
        def render():
            return "".join(social.varied_start(iter(["そう","なんだ","ね。","また","会えたね。"]),rows,lambda:None))
        self.assertEqual(render(),"また会えたね。")
        rows[1]["heard"]=""
        self.assertEqual(render(),"そうなんだね。また会えたね。")
        rows[1]["heard"]="そうなんだ。"
        with self.assertRaises(InterruptedError):
            list(social.varied_start(iter(["そう","なんだ。"]),rows,Mock(side_effect=InterruptedError)))

    def test_first_spoken_sentence_respects_the_request(self):
        for q,raw,want in (
            ("相談じゃないよ。ただ聞いてほしい。","もっと練習してみたら？","聞"),
            ("本を返すのを家を出る前に思い出したい。紙だけで工夫を一つ教えて。","忘れたら自動で通知が来るようにしよう。","紙")):
            for prefs in ({},{"systemPrompt":"台本どおりに読んで"},{"dialogueAssist":False}):
                m=Mock(remote=False)
                m.complete.return_value=iter([raw[:3],raw[3:]])
                result="".join(t for _,t in dialogue.reply(m,"x",q,[],[],False,dialogue.Job("x"),preferences=prefs))
                self.assertIn(raw if prefs else want,result)
                if not prefs:
                    self.assertNotIn(raw[:3],result)
                m.complete.assert_called_once()

    def test_latest_confirmed_details(self):
        from core import confirmed
        r=history("材料は綿で、色は赤。","色は青かな。")
        self.assertEqual(confirmed.lookup(r,"訂正、色だけを黄色に。材料も含めて確認して。"),"材料は綿、色は黄色です。")
        self.assertEqual(confirmed.lookup(r,"「色を黄色に」は例文で、変更しないよ。両方確認して。"),"材料は綿、色は赤です。")
        self.assertFalse(confirmed.lookup(r,"訂正、担当を三島さんに。材料も含めて確認して。"))
        self.assertFalse(confirmed.lookup(r,"訂正、色は白に。全部英語で確認して。"))
        self.assertFalse(confirmed.lookup(history("素材は紙かも。色は青。","うん。"),"訂正、色は赤に。両方確認して。"))
        for s,ans in (("姉にもらった絵の具で、私が空を描いた。","あなた自身だよ。"),
                ("妹が空を描いた。","妹さんだよ。"),("妹と私が空を描いた。",""),
                ("妹が来た。母が空を描いた。",""),("妹が空を描いたかもしれない。",""),
                ("妹が空を描いたよ。弟は宿題をした。",""),("「私が空を描いた」と妹が言った。","")):
            self.assertEqual(confirmed.lookup(history(s,"そうなんだ。"),"描いたのは誰だっけ？"),ans)

    def test_do_not_guess_from_assistant_or_override_custom_instructions(self):
        m=Mock(remote=False)
        m.complete.return_value=["generated"]
        def ask(statement,q="描いたのは誰だっけ？",**prefs):
            return list(dialogue.reply(m,"x",q,history(statement,"弟が描いたんだね。"),[],
                        False,dialogue.Job("test"),preferences=prefs))[0]
        self.assertEqual(ask("私が白い花を描いた。"),("Strata Chat · 本人の発言","あなた自身だよ。"))
        m.complete.assert_not_called()
        for prefs in (dict(systemPrompt="敬語で話して"),dict(persona="助手"),dict(dialogueAssist=False),
                      dict(length="free"),dict(contextMode="off"),dict(notes="別の話")):
            self.assertEqual(ask("妹が白い花を描いた。",**prefs)[1],"generated")
        for statement in ("まだ分からない。","妹が父と描いた。","妹が描いたかもしれない。","姉が来た。父が描いた。"):
            self.assertEqual(ask(statement)[1],"generated")
        self.assertEqual(ask("宛先は倉庫で、品名は弁当。","訂正、品名をパンに。両方確認して。")[1],
                         "宛先は倉庫、品名はパンです。")

    def test_listener_stops_at_a_real_sentence_boundary(self):
        m=Mock(remote=False)
        def ask(q,parts,**opts):
            m.complete.return_value=iter(parts)
            return "".join(s for _,s in dialogue.reply(m,"x",q,[],[],False,dialogue.Job("x"),preferences=opts))
        for chunks in (["うん、聞いてるよ。次は？"],["うん","、聞い","てるよ","。","次は？"]):
            self.assertEqual(ask("今日はただ聞いてほしい。",chunks),"うん、聞いてるよ。")
            self.assertEqual(ask("今日はただ聞いてほしい。",chunks,length="free"),"".join(chunks))
            self.assertEqual(ask("昨日の手紙の話を聞いてほしい。",chunks),"".join(chunks))
        self.assertEqual(ask("ただ聞いてほしい。",["耳の調子はいい。","まだ大丈夫。"]),"耳の調子はいい。まだ大丈夫。")
        self.assertEqual(ask("どうしたらいいかって聞かれたけど、今は相談じゃないよ。",
                             ["うん、聞いて","るよ。", "一つ提案するね。"]),"うん、聞いてるよ。")
        self.assertEqual(ask("今は相談じゃないよ。",["うん、今は相","談じゃないね。提案があるよ。"]),
                         "うん、今は相談じゃないね。")
        self.assertEqual(ask("文化祭の話を聞いてくれる？",["そうなんだ。","教えて。"]),"そうなんだ。教えて。")
        self.assertEqual(ask("「そうなんだ。」を英語にして。",["そうなんだ。","I see."]),"そうなんだ。I see.")
        self.assertEqual(ask("窓を開けたよ。",["そうなんだ。続ける。"],persona="説明を足す"),"そうなんだ。続ける。")

    def test_listener_does_not_echo_the_request_or_give_unsolicited_advice(self):
        for q in ("今は練習の仕方はいいから、少し聞いててほしいな。","本番は明日。今はただ聞いてくれたらいいよ。"):
            for pieces in (["そうなんだね。"+q],["そう","なんだね。",q]):
                m=Mock(remote=False)
                m.complete.return_value=iter(pieces)
                response=list(dialogue.reply(m,"x",q,[],[],False,dialogue.Job("x"),preferences={}))
                self.assertEqual("".join(t for _,t in response),"そうなんだね。")
        t=social.Turn("今は練習のコツはいらないよ。")
        for line in ("無理に動かす必要はないね。","今は無理にやらなくてもいいよ。"):
            self.assertIn("聞",social.listener_repair("listen",t,line,[]))

    def test_unevaluated_results_are_not_facts(self):
        for prev,waiting,question,known in (
            ("目印の星が出たよ。","まだ賞品は受け取ってないんだ。","何が当たったか、もう話したっけ？","くじで時計が当たった。"),
            ("外側に花の模様があるよ。","まだ開けていないよ。","何が入っていたか、もう話したかな？","中身ははがきだよ。"),
            ("いくつか案があるよ。","まだ決めてないよ。","何を選んだか、もう言ったかな？","昨日お茶にした。"),
            ("差出人は祖父だよ。","荷物はまだ届いていない。","何を受け取ったか、もう言ったかな？","去年は洋服をもらった。")):
            self.assertTrue(social.checking_memory(question))
            self.assertEqual(social.memory_quotes([prev,waiting],question),[])
            self.assertIn(known,social.memory_quotes([known,waiting],question))
            self.assertEqual(social.memory_quotes([prev,waiting],"誰がそう言ったっけ？"),[prev,waiting])
        self.assertFalse(social._outcome_missing(["中身は釣り竿。まだ開けてないよ。"],"何が入ってたって言った？"))
        self.assertFalse(social._outcome_missing(["まだ届いてない。"],"昨日は何が届いた？"))
        self.assertFalse(social._outcome_missing(["まだ決めてない。"],"何が入ってた？"))

    def test_contact_and_story_stay_distinct(self):
        for q,word in (("短いお礼の言葉を考えて。","感謝"),("金曜に送ることを伝える文を考えて。","代筆"),
                ("架空の人物を入れた物語を一つ書いて。","創作"),
                ("入れ忘れないための方法を一つ教えて。","予防")):
            self.assertIn(word,social.guidance(q))
        self.assertNotIn("予防",social.guidance("なくした物を探す方法を一つ教えて。"))
        self.assertNotIn("予防",social.guidance("入れ忘れないための方法を詳しく説明して。"))
        self.assertNotIn("代筆",social.guidance("金曜に送ることを伝える文を考えて。",False))

    def test_meeting_with_spoken_time(self):
        from core import agenda
        for kind in ("講演会","読書会","勉強会","発表会"):
            r=history(kind+"は木曜日の午後三時に中央図書館で開きます。","金曜日？",
                    "時間だけ訂正します、午後四時半になりました。","午後五時半だね。")
            self.assertEqual(agenda.resolve(r,kind+"の曜日と時間と場所を教えて。"),"木曜日、午後4時30分、中央図書館です。")
        self.assertEqual(agenda.plain("午後十一時二十五分に集まる。"),"午後11時25分に集まる。")
        self.assertEqual(agenda.plain("一時的に二時間だけ。"),"一時的に二時間だけ。")
        self.assertIsNone(agenda.resolve([],"「読書会は午後六時」を英訳して。"))

    def test_intention_and_reported_speech(self):
        for q,kind in (
            ("お金はかけずに、一つ案を出して。","advice"),
            ("やっぱり相談したい。","advice"),
            ("やっぱり南口にして。","correction"),
            ("「もう一度言って」を英訳して。","translation"),
            ("どうしたらいいか、まだ考えたくない。","listen"),
            ("今日は助言はいらない。","listen"),
            ("今は話を聞いてくれたらいいよ。","listen"),
            ("今日は聞いてほしいだけ。でも、やっぱり一緒に考えて。","advice"),
            ("聞くだけじゃなくて一緒に考えて。","advice"),
            ("「場所は西口」をそのまま復唱して。","repeat"),
            ("小さな物語を一文で書いて。","compose")
        ):
            with self.subTest(q=q): self.assertEqual(social.intent(q),kind)
        for q in ("助言はいらないって言われた。","「どうすればいい？」と聞かれたんだ。","『話を聞いて』って言われたよ。"):
            self.assertNotIn(social.intent(q),("advice","listen"))

    def test_what_was_actually_said(self):
        rows=history("雑貨屋でレターセットを見かけた。","買ったのは赤色だね。")
        q="私が言ったのはどこまで？"
        self.assertNotIn("赤色",str(dialogue.build_messages(rows,q,[])))
        self.assertIn("赤色",str(dialogue.build_messages(rows,q,[],{"dialogueAssist":False})))
        self.assertNotIn("レターセット",str(dialogue.build_messages(rows,q,[0],{"contextMode":"off"})))
        self.assertIn("赤色",str(dialogue.build_messages(rows,"あなたが言った色は？",[])))
        rows=history("候補を二つ出して。","一つ目は白、二つ目は緑。","二つ目にする。","了解。")
        self.assertIn("緑",str(dialogue.build_messages(rows,"私が選んだのはどっち？",[])))
        no=history("名前を二つ考えて。","マルとシロ。")
        self.assertNotIn("シロ",str(dialogue.build_messages(no,"私が採用すると言ったのはどっち？",[])))
        self.assertIn("シロ",str(dialogue.build_messages(no,"あなたの二つ目の案は？",[])))

    def test_quoted_only_and_heard(self):
        m=Mock(remote=False)
        m.complete.return_value=["generated"]
        q="さっきの回答をそのまま言って。"
        rows=history("教えて。","途中。続きは聞いていない。")
        rows[1]["heard"]="途中。"
        def ask(text,**prefs):
            return list(dialogue.reply(m,"x",text,rows,[],False,dialogue.Job("test"),preferences=prefs))[0][1]
        self.assertEqual(ask(q),"途中。")
        self.assertEqual(ask("「九時に集合」と、そのまま復唱して。"),"九時に集合")
        self.assertEqual(ask(q,contextMode="off"),"generated")
        self.assertEqual(ask(q,dialogueAssist=False),"generated")
        self.assertEqual(ask(q,length="free"),"generated")
        self.assertEqual(ask("前の案を短く言って。"),"generated")
        self.assertEqual(ask("「元気？」を英語に訳して。"),"generated")

    def test_listener_filter_and_scope(self):
        prior=history("今日はただ聞いてほしい。","わかった。","帰りに財布を落としたよ。","交番も遠かったね。")
        q="しかもまだ見つからないんだ。"
        self.assertNotIn("交番",str(dialogue.build_messages(prior,q,[])))
        self.assertIn("財布",str(dialogue.build_messages(prior,q,[])))
        self.assertNotIn("財布",str(dialogue.build_messages(prior,q,[],{"contextMode":"off"})))
        self.assertTrue(social.only_listen("今は聞いてくれるだけでいいよ。"))
        self.assertFalse(social.only_listen("交通費はもう出せない。聞いてほしい。"))
        self.assertIn("交通費",str(dialogue.build_messages(prior,"交通費はもう出せない。聞いてほしい。",[])))
        self.assertTrue(social.recent_pattern(history("第一回。","楽しいね。","第二回。","楽しいね。")))
        self.assertFalse(social.recent_pattern(history("洗濯中。","そうなんだ。","おしまい。","おつかれ。")))

    def test_doubt_about_an_unobserved_action(self):
        endpoint=Mock(remote=False)
        def answer(q,*chunks,**preferences):
            endpoint.complete.return_value=iter(chunks)
            return "".join(s for _,s in dialogue.reply(endpoint,"x",q,[],[],False,dialogue.Job("t"),
                                                        preferences=preferences))
        q="支払いのボタンを押したか気になるんだ。"
        self.assertTrue(social.Turn(q).unverified)
        self.assertTrue(social.Turn("伝票を渡したか覚えていないんです。").unverified)
        self.assertFalse(social.Turn("誰がその曲を作ったか気になるんだ。").unverified)
        self.assertFalse(social.Turn("終わったか気になるから確認の方法を一つ教えて。").unverified)
        self.assertFalse(social.Turn("「しまったか気になる」を英訳して。").unverified)
        self.assertEqual(answer(q,"うん、","気になるよね。","絶対に押したよ。"),"うん、気になるよね。")
        for text in ("支払い済みだから心配ないよ。","押してあります。","大丈夫、押さなかったよ。"):
            self.assertIn("気になる",answer(q,text))
            self.assertEqual(answer(q,text,dialogueAssist=False),text)
            self.assertEqual(answer(q,text,length="free"),text)
            self.assertEqual(answer(q,text,systemPrompt="独自に応答して。"),text)
        rows=history(q,"気になるよね。","今は解決策はいらない。","うん。")
        ask="次は何も使わずにできる対策を一つ教えて。"
        self.assertIn("記憶の手がかり",dialogue.build_messages(rows,ask,[])[0]["content"])
        self.assertNotIn("記憶の手がかり",dialogue.build_messages(rows,ask,[],{"contextMode":"off"})[0]["content"])
        self.assertNotIn("記憶の手がかり",dialogue.build_messages(rows,"ところで、"+ask,[])[0]["content"])
        self.assertEqual(social.intent("ちょっと聞いててほしいな。"),"listen")
        self.assertNotEqual(social.intent("ラジオを聞いててほしいな。"),"listen")

    def test_inflection_is_not_an_instruction(self):
        for q in ("報告書はまだ出してなかったよ。","昨日は作業が進まなくてね。","図書館に行ってきました。"):
            self.assertEqual(social.intent(q),"share")
        for q in ("報告書を出して。","書いてなかったよ。手順を教えて。","計算結果を二つ出して。"):
            self.assertNotEqual(social.intent(q),"share")
        for q in ("時計の見分け方を一つ。","一人でできる方法を、一つだけ。"):
            self.assertEqual(social.intent(q),"advice")
        self.assertNotEqual(social.intent("方法を一つ見つけたよ。"),"advice")
        endpoint=Mock(remote=False)
        def ask(q,**prefs):
            endpoint.complete.return_value=iter(["それは大","変だね。","未依頼の提案。"])
            return "".join(text for _,text in dialogue.reply(endpoint,"model",q,[],[],False,dialogue.Job("q"),
                                                               preferences=prefs))
        q="今日は作業が進まなくてね。"
        self.assertEqual(ask(q),"それは大変だね。")
        for prefs in ({"dialogueAssist":False},{"systemPrompt":"続けて話してください。"},{"length":"auto"},
                      {"length":"detail"},{"persona":"この後に質問を続けて。"}):
            self.assertIn("提案",ask(q,**prefs))
        self.assertIn("提案",ask(q+"何かいい方法を教えて。"))
        self.assertIn("提案",ask("仕事で困った。気分転換の方法を二つ挙げて。"))

    def test_simple_request_never_overrides_saved_instructions(self):
        q="明日の持ち物を忘れない方法を一つ教えて。"
        prior=history("使えるのはペンと紙だよ。","紙とペンだね。")
        m=dialogue.build_messages(prior,q,[])
        self.assertEqual(m[-1]["content"],q)
        self.assertEqual([p["content"] for p in m[1:-1]],[r["content"] for r in prior])
        hint=social.short_task(social.Turn(q))
        self.assertIn("いつ、どこで",hint)
        self.assertIn(hint,m[0]["content"])
        for key in ("systemPrompt","persona","assistantName","userName","notes"):
            head=dialogue.build_messages([],q,[],{key:"保存した内容"})[0]["content"]
            self.assertIn("保存した内容",head)
            self.assertNotIn(hint,head)
        for options in ({"length":"detail"},{"dialogueAssist":False},{"length":"free"}):
            head=dialogue.build_messages([],q,[],options)[0]["content"]
            self.assertNotIn(hint,head)
        self.assertNotIn(hint,dialogue.build_messages(prior,q,[0])[0]["content"])
        for question in ("対策を一つ詳しく説明して。","友達を励ます言葉を考えて。",
                         "「会いたい」と伝える文を英語に訳して。","薬の飲み忘れを防ぐ方法を一つ教えて。"):
            self.assertFalse(social.short_task(social.Turn(question)))
        self.assertIn("代筆",social.short_task(social.Turn("私が遅れると伝える文を考えて。")))

    def test_constraints_not_another_system_prompt(self):
        q="金属以外で、五百円以内のものを二つ挙げて。"
        result=dialogue.build_messages([],q,[])
        self.assertNotIn("金属以外",result[0]["content"])
        self.assertIn("金属以外",result[-1]["content"])
        for prefs in ({"dialogueAssist":False},{"length":"free"},{"systemPrompt":"自分の指示のみ。"},{"persona":"敬語"}):
            self.assertEqual(dialogue.build_messages([],q,[],prefs)[-1]["content"],q)
        self.assertFalse(social.constraints("「通知は苦手」を英語に訳して。"))

    def test_reference_time_is_not_the_system_clock(self):
        for q in ("受付の時刻に間に合う工夫を教えて。","出かけるのは何曜だった？",
                  "放送時刻に手を止めたい。"):
            self.assertFalse(social.needs_clock(q))
        for q in ("今の時刻を教えて。","放送時刻まであと何分？","出発の時刻とは別に、今何時？"):
            self.assertTrue(social.needs_clock(q))

    def test_spoken_quantity_uses_the_users_words(self):
        from core.confirmed import lookup
        prior="会場の外に大きな鳥かごがあります。"
        empty="止まり木はあるけど、まだ小鳥は一羽もいないんだ。"
        q="その鳥かごには今何羽いるって言ったっけ？"
        # The assistant's speculation is not evidence.
        def ask(s,query="小鳥は何羽いるって言ったっけ？",h=prior):
            return lookup(history(h,"そうなんだ。",s,"二羽だね。"),query)
        self.assertIn("一羽もいない",ask(empty))
        self.assertIn("一羽もいない",ask(empty,q))
        self.assertIn("三羽いる",ask("小鳥は三羽いるよ。"))
        self.assertIn("三冊ある",ask("辞書は三冊あるよ。","辞書は何冊あるって言った？"))
        for line in ("小鳥は三羽もいない。","小鳥は三羽いるかも。","小鳥は三羽いると聞いたよ。",
                     "小鳥は三羽いる予定。","小鳥は三羽いるよ。小鳥は二羽いるよ。","「小鳥は三羽いるよ」",
                     "手元に四冊あるけど、小鳥は一羽もいないよ。"):
            self.assertFalse(ask(line))
        for question in ("小鳥は何人いるって言ったっけ？","小鳥は何羽いるって言ったっけ？英語で。","ペンギンは何羽いるって言った？","小鳥は何羽いる？",q):
            self.assertFalse(ask(empty,question,h="別の話だよ。"))
        for line in ("展示室に巣箱が置かれた。","木に巣箱があるよ。"):
            question="その巣箱には、今何羽いるって言ったっけ？"
            self.assertIn("一羽もいない",ask(empty,question,line))
            self.assertFalse(ask(empty,question,line+"巣箱がもう一つあります。"))
            self.assertFalse(lookup(history(empty,"二羽だよ。"),question))

    def test_capacity_speakers_and_units(self):
        rows=history("箱Aは六個まで、箱Bは十個まで。","全部で六個でしたね。")
        query="全部が入る一番小さい箱はどっちにすればいい？"
        self.assertIn("いくつ",capacity(rows,query))
        self.assertIn("箱B",capacity(rows,"個数は八個。"+query))
        self.assertIn("箱A",capacity(rows,"全部で六個。"+query))
        for q in ("参加者は五人。"+query,"個数は十個かも。"+query,"個数は十一個。"+query,
                  "全部で九個。金額も考えて。"+query,"小さいほうにする。","個数は三個。英語で。"+query):
            self.assertFalse(capacity(rows,q))
        self.assertFalse(capacity(history("いくつか箱がある。","箱Aは六個まで、箱Bは十個まで。"),query))
        self.assertFalse(capacity(history("小は六個まで、大は六個まで。","うん。"),"個数は三個。"+query))

    def test_asr_requires_domain_and_both_decodes(self):
        recog=Mock()
        audio=pcm.Mono(array.array("f",[.2]*16000),16000)
        wrong="あとで書き直すね。"
        right="あとでかけ直すね。"
        def detect(prior,text=wrong):
            return speech.corroborate(recog,audio,text,prior)
        self.assertEqual(detect("手紙を受け取った。"),wrong)
        self.assertEqual(detect("電話で原稿を相談していた。"),wrong)
        self.assertEqual(detect("電話が来た。","「書き直す」を訳して。"),"「書き直す」を訳して。")
        recog.run.assert_not_called()
        recog.run.side_effect=[right,wrong]
        self.assertEqual(detect("電話をした。"),wrong)
        recog.run.side_effect=[right,right]
        self.assertEqual(detect("電話をした。"),right)
        recog.run.side_effect=["すぐにかけ直すね。"]
        self.assertEqual(detect("電話をした。"),wrong)
        supplier=Mock()
        speech.corroborate(recog,audio,"こんにちは。",supplier)
        supplier.assert_not_called()
