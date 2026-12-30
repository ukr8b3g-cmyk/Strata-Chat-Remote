"""Offline tests. Run with the supplied Python. No device or installed model server is used."""
import http.client
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import threading
import unittest
from datetime import date
from unittest.mock import Mock, patch

from adapters import japanese_reading, reading_engine, irodori, pcm
from adapters.llm import Endpoint
from app import make_server
from core import config, dialogue
from core.agenda import resolve
from core.dialogue import Job
from core.history import History
from core.speech import Speech
from tools.create_voice import register
from tools.setup import verify
from tests.observe import Monitor
from optional.strata_switch import control

ROOT = config.ROOT
RESULTS = ROOT / "tests/results"


class Standard(unittest.TestCase):
    def test_browser_origin_reuse_and_conflict(self):
        from contextlib import closing
        import socket
        with TemporaryDirectory() as tmp:
            folder=Path(tmp)
            saved=folder/"browser.port"
            saved.write_text("70000","ascii")
            def launch():
                with make_server(folder) as server, closing(server.session):
                    self.assertEqual(server.server_address[0],"127.0.0.1")
                    return server.server_port
            first=launch()
            self.assertEqual(first,launch())
            with socket.socket() as other:
                other.bind(("127.0.0.1",first))
                other.listen()
                self.assertNotEqual(first,launch())
                self.assertEqual(int(saved.read_text()),first)
            self.assertEqual(first,launch())

    def test_preset(self):
        self.assertEqual(config.PRESET["id"], "standard")
        self.assertEqual(config.PRESET["recommendedLLM"], "qwen35-4b")
        self.assertEqual(set(config.RECOMMENDATIONS),{"Light","Standard","Advanced","Strata"})
        self.assertEqual(config.RECOMMENDATIONS["Standard"],config.RECOMMENDED)
        self.assertEqual(config.DEFAULTS, dict(voice="miu", avatar="round", meguru=False, speech=True, web=True))
        self.assertIn("Q8_0", config.TTS.name)
        self.assertTrue(reading_engine.installed())
        self.assertNotIn("vap", json.dumps(config.MODELS).lower())
        self.assertTrue((ROOT/"assets/avatar.png").is_file())
        with self.assertRaises(ValueError):
            config.options({"voice": "../../tmp"})
        with self.assertRaises(ValueError):
            config.local("../external", "models")
        with patch.object(config, "optional_ready", return_value=False), self.assertRaises(ValueError):
            config.options({"meguru": True})

    def test_separate_history_and_settings(self):
        with TemporaryDirectory() as profile:
            db = History(Path(profile))
            self.assertEqual(db.preferences(), config.DEFAULTS)
            a, b = self.endpoint(), self.endpoint("openai")
            db.add(a.scope("one"), "質問", "回答")
            self.assertEqual(db.rows(b.scope("one")), [])
            self.assertEqual(db.rows(a.scope("two")), [])
            db.add(b.scope("one"), "別", "回答2")
            db.save(config.options({"avatar":"custom"}), b"png")
            db.clear(a.scope("one"))
            fresh = History(Path(profile))
            self.assertEqual(fresh.get("picture"), b"png")
            self.assertEqual(fresh.preferences()["avatar"], "custom")
            self.assertEqual(fresh.rows(a.scope("one")), [])
            self.assertEqual(fresh.rows(b.scope("one"))[-1]["content"], "回答2")

    @staticmethod
    def endpoint(mode="lmstudio"):
        return Endpoint("http://127.0.0.1:1234/v1", mode, "", False)

    def test_explicit_lan(self):
        for url, allow in (("https://example.org", True), ("https://8.8.8.8", True),
                           ("http://10.0.0.10/v1", False), ("http://localhost:1234/other", False)):
            with self.assertRaises(ValueError):
                Endpoint(url, "lmstudio", "", allow)
        self.assertEqual(Endpoint("http://10.0.0.10/v1","lmstudio","",True).host,"10.0.0.10")

    def test_peer_checked_before_load(self):
        target = Endpoint("http://10.0.0.10:1234","lmstudio","",True)
        target.peer = Mock()
        state = dict(active=[], available=["m"],busy=False)
        peer = dict(active=[dict(model="other",instance="id")],busy=False)
        with patch.object(control,"inventory",side_effect=[state,peer]), patch.object(control,"lm_action") as post:
            with self.assertRaises(ValueError):
                control.apply(target,"load","m",None,state)
            post.assert_not_called()

    def test_no_parallel_model_load(self):
        target=Endpoint("http://127.0.0.1:1234","lmstudio","",False)
        old=dict(active=[dict(model="old",instance="first")],available=["new"],busy=False)
        empty=dict(active=[],available=["new"],busy=False)
        with patch.object(control,"inventory",return_value=old) as listing, patch.object(control,"lm_action") as post:
            for flag in (False,True):
                rev=control.manage(target,None,dict(operation="list"))["revision"]
                with self.assertRaises(ValueError):
                    control.manage(target,None,dict(operation="load",model="new",keep=flag,confirmed=True,revision=rev))
            post.assert_not_called()
            rev=control.manage(target,None,dict(operation="list"))["revision"]
            post.side_effect=ValueError("release failed")
            with self.assertRaisesRegex(ValueError,"release failed"):
                control.manage(target,None,dict(operation="unload",model="old",instance="first",replacement="new",confirmed=True,revision=rev))
            self.assertEqual(post.call_count,1)
            self.assertEqual(post.call_args.args[1],"unload")
            listing.return_value=empty
            rev=control.manage(target,None,dict(operation="list"))["revision"]
            listing.return_value=old
            with self.assertRaises(ValueError):
                control.manage(target,None,dict(operation="load",model="new",confirmed=True,revision=rev))
            self.assertEqual(post.call_count,1)

    def test_remote_control_rechecks_state(self):
        target = Endpoint("http://10.0.0.10:1234","lmstudio","",True)
        state = dict(active=[], available=["m"],busy=False)
        active = dict(active=[dict(model="m",instance="one")],available=[],busy=False)
        with patch.object(control,"inventory",side_effect=[state,active,state,state,active,active,active,state]), \
                patch.object(control,"lm_action",return_value="one") as post:
            first = control.manage(target,None,dict(operation="list"))
            req = dict(operation="load",confirmed=True,revision=first["revision"],model="m")
            with self.assertRaises(ValueError):
                control.manage(target,None,req)
            with self.assertRaises(ValueError):
                control.manage(target,None,req)
            post.assert_not_called()
            req["revision"] = control.manage(target,None,dict(operation="list"))["revision"]
            self.assertTrue(control.manage(target,None,req)["ok"])
            req.update(operation="unload",instance="one",revision=control.manage(target,None,dict(operation="list"))["revision"])
            self.assertTrue(control.manage(target,None,req)["ok"])
            self.assertEqual(post.call_count,2)

    def test_runtime_only_id_not_a_load_target(self):
        target = Endpoint("http://10.0.0.10:1234","lmstudio","",True)
        with patch.object(target,"read_json",side_effect=[
              {"models":[{"key":"new","type":"llm","loaded_instances":[]}]},
              {"data":[{"id":"missing","state":"loaded","type":"llm"}]}]):
            view = control.inventory(target)
            self.assertEqual(view["available"],["new"])
            self.assertTrue(view["active"][0]["unlisted"])

    def test_old_selection_cannot_post(self):
        endpoint = self.endpoint()
        with patch.object(endpoint, "models", return_value=["new"]), patch.object(endpoint, "request") as post:
            with self.assertRaises(ValueError):
                list(endpoint.complete("gone", [], Job("a")))
            post.assert_not_called()

    def test_ollama_changed_tag(self):
        target = Endpoint("http://127.0.0.1:11434", "ollama", "", False)
        snapshot = [{"models":[{"name":"local:4b","digest":"v1"}]}, {"models":[]},
                    {"models":[{"name":"local:4b","digest":"v2"}]}]
        with patch.object(target,"read_json",side_effect=snapshot), patch.object(target,"request") as post:
            self.assertEqual(target.models(), ["local:4b"])
            self.assertEqual(target.running, set())
            with self.assertRaises(ValueError):
                list(target.complete("local:4b", [], Job("b")))
            post.assert_not_called()

    def test_lmstudio_rejects_ambiguous_id(self):
        endpoint = self.endpoint()
        one = {"type":"llm", "loaded_instances":[{"id":"duplicate"}]}
        with patch.object(endpoint,"read_json",return_value={"models":[one,one]}), self.assertRaises(ValueError):
            endpoint.models()

    def test_greeting_after_a_clock_or_a_sound_check(self):
        target=Mock(remote=False)
        target.complete.return_value=["こんにちは。"]
        rows=[dict(role="user",content="音声テスト"), dict(role="assistant",content="12月10日、9時15分です。")]
        for text in ("こんにちは","はい、こんにちは。","うん、こんにちは。","もしもし、聞こえてますか？","音声テスト"):
            self.assertEqual(list(dialogue.reply(target,"m",text,rows,[0],False,Job("test"))),[("m","こんにちは。")])
            messages=target.complete.call_args.args[1]
            self.assertEqual([m["role"] for m in messages],["system","user"])
            self.assertEqual(messages[-1]["content"],text)
            self.assertNotRegex(messages[0]["content"],r"PCの|9時|音声テスト")
        for q in ("こんにちは。前に何を言った？","こんにちはを英訳して","聞こえるって英語で何て言う？"):
            list(dialogue.reply(target,"m",q,rows,[],False,Job("test")))
            self.assertEqual(len(target.complete.call_args.args[1]),4)
        list(dialogue.reply(target,"m","こんにちは。",rows,[],False,Job("test"),
                            preferences={"dialogueAssist":False}))
        self.assertEqual(len(target.complete.call_args.args[1]),4)

    def test_tuning_notes_and_clock(self):
        prefs=config.tuning(dict(systemPrompt="落ち着いた話し方で。",userName="みどり",notes="個人の設定"))
        for text in ("音声テスト","はい、こんにちは。","「今何時」を英語で","会議は何時？","何時間かかる？"):
            prompt=dialogue.system_message(prefs,text,True)
            self.assertNotIn("このPCの",prompt)
            self.assertNotIn("個人の設定",prompt)
            self.assertIn("みどり",prompt)
        self.assertIn("個人の設定",dialogue.system_message(prefs))
        self.assertIn("個人の設定",dialogue.system_message({**prefs,"remoteNotes":True},"",True))
        self.assertIn("このPCの",dialogue.system_message(prefs,"今何時？"))
        self.assertNotIn("このPCの",dialogue.system_message({**prefs,"clockMode":"off"},"今何時？"))
        self.assertIn("聞き役",dialogue.system_message(prefs,"今日は話を聞いてほしい。"))
        self.assertIn("聞いてほしい",dialogue.system_message(prefs,"もう疲れちゃったよ。",False,"話を聞いてほしい。"))
        self.assertNotIn("聞いてほしい",dialogue.system_message(prefs,"どうしたらいい？",False,"話を聞いてほしい。"))
        self.assertNotIn("バス",dialogue.system_message(prefs,"もう帰ってきたよ。"))
        self.assertEqual(dialogue.system_message(config.tuning({"length":"free","systemPrompt":"自作"}),"こんにちは。"),"自作")

    def test_demo_name_matches_display(self):
        def name(q,voice="yui",**prefs):
            return dialogue.conversation_options({"voice":voice,"tuning":prefs},q)["assistantName"]
        for q in ("なんて呼べばいい？","初めまして。あなたの名前は？","こんにちは、自己紹介して。"):
            self.assertEqual(name(q),"ユイ")
            self.assertEqual(name(q,assistantName="そら"),"そら")
            self.assertEqual(name(q,voice="custom"),"")
            self.assertEqual(name(q,dialogueAssist=False),"")
            self.assertEqual(name(q,systemPrompt="案内役の花です。"),"")
        for q in ("こんにちは。","私の名前は？","猫の名前は？","自己紹介して、を英語に訳して。"):
            self.assertEqual(name(q),"")
        q="なんて呼べばいい？"
        prefs=dialogue.conversation_options({"voice":"yui"},q)
        endpoint=Mock(remote=False)
        endpoint.complete.return_value=["ユイです。"]
        def answer(text,rows=None,**custom):
            return list(dialogue.reply(endpoint,"m",text,rows or [],[],False,Job("name"),preferences={**prefs,**custom}))
        self.assertEqual(answer(q),[("Strata Chat · プロフィール","ユイって呼んでね。")])
        self.assertEqual(answer("あなたの名前は？",assistantName="しおり")[0][1],"しおりだよ。")
        endpoint.complete.assert_not_called()
        self.assertEqual(answer("自己紹介して。")[0][0],"m")
        self.assertEqual(answer(q,persona="敬語で答えてください")[0][0],"m")
        pet=[dict(role="user",content="子猫を迎えたよ。"),dict(role="assistant",content="そうなんだ。")]
        self.assertEqual(answer(q,pet)[0][0],"m")
        self.assertEqual(answer("あなたをなんて呼べばいい？",pet)[0][0],"Strata Chat · プロフィール")
        self.assertEqual(config.TUNING["assistantName"],"")

    def test_listener_scope_and_clear_request(self):
        rows=[dict(role="user",content="今日はただ話を聞いてほしい。"),
              dict(role="assistant",content="うん。"),
              dict(role="user",content="仕事の帰りに電車が止まったよ。"),
              dict(role="assistant",content="大変だったね。")]
        next_line="しかも傘を忘れちゃってさ。"
        def guide(q,history=rows,**prefs):
            return dialogue.build_messages(history,q,[],prefs)[0]["content"]
        self.assertIn("聞いてほしい",guide(next_line))
        self.assertIn("聞き役",guide("今日はちょっと話を聞いて欲しいだけなんだ。"))
        for request in ("どうしたらいい？","やっぱりアドバイスが欲しい。","ところで別の話。","今日はこれで大丈夫。"):
            self.assertNotIn("聞いてほしい",guide(request))
        self.assertNotIn("聞いてほしい",guide(next_line,turns=1))
        self.assertNotIn("聞いてほしい",guide(next_line,contextMode="off"))
        self.assertNotIn("聞いてほしい",guide(next_line,dialogueAssist=False))
        done=rows+[dict(role="user",content="どうしたらいい？"),dict(role="assistant",content="案です。")]
        self.assertNotIn("聞いてほしい",guide(next_line,done))
        self.assertIn("項目ごと",guide("春と秋をそれぞれ一文ずつ説明してください。"))

    def test_consultation_preserves_the_users_story(self):
        for spelling in ("ほしい","欲しい"):
            phrases=["今日はね、ちょっと話を聞いて"+spelling+"だけなんだ。","うん、聞いてるよ。",
                     "仕事の帰りに電車が止まっちゃってさ。","あー、困ったね。",
                     "しかも、駅に傘まで忘れちゃったんだ。","雨に濡れるのは辛いね。"]
            rows=[dict(role="assistant" if i%2 else "user",content=s) for i,s in enumerate(phrases)]
            q="明日、忘れ物をしない方法を一つ教えて。"
            outgoing=dialogue.build_messages(rows,q,[])
            self.assertEqual(outgoing[-1]["content"],"\n".join([phrases[2],phrases[4],q]))
            self.assertNotIn("雨に濡れる",str(outgoing))
            self.assertEqual(rows[5]["content"],phrases[5])
            self.assertEqual(dialogue.build_messages(rows,q,[],{"dialogueAssist":False})[-1]["content"],q)
            self.assertEqual(dialogue.build_messages(rows,q,[],{"turns":1})[-1]["content"],q)
            self.assertEqual(dialogue.build_messages(rows,"ところで英語を勉強するコツを教えて。",[])[-1]["content"],"ところで英語を勉強するコツを教えて。")
            rows[3]["content"]="電車止まっちゃったの？"
            self.assertEqual(dialogue.build_messages(rows,q,[])[-1]["content"],outgoing[-1]["content"])
            rows[3]["content"]="どこで止まったの？"
            self.assertEqual(dialogue.build_messages(rows,q,[])[-1]["content"],q)
            rows[3]["content"]=phrases[3]
            rows[0]["content"]="お金はかけられないんだ。今日はちょっと話を聞いてほしい。"
            self.assertIn("お金はかけられない",str(dialogue.build_messages(rows,q,[])))

    def test_user_memory_is_not_our_suggestion(self):
        rows=[dict(role="user",content="うちの猫、どんな名前がいいかな？"),
              dict(role="assistant",content="ミケはどうかな。"),
              dict(role="user",content="まだ決めていないんだよ。"),
              dict(role="assistant",content="ゆっくり決めてね。")]
        q="うちの猫の名前、もう言ったっけ？"
        messages=dialogue.build_messages(rows,q,[1])
        self.assertEqual(len(messages),2)
        self.assertNotIn("ミケ",str(messages))
        self.assertIn("まだ決めていない",str(messages))
        self.assertIn("ミケ",str(dialogue.build_messages(rows,"あなたが提案した名前は何だっけ？",[])))
        self.assertIn("ミケ",str(dialogue.build_messages(rows,q,[],{"dialogueAssist":False})))
        rows.extend([dict(role="user",content="名前はゆずに決めたよ。"),dict(role="assistant",content="決まったんだね。")])
        self.assertIn("ゆず",str(dialogue.build_messages(rows,q,[])))
        self.assertNotIn("ゆず",str(dialogue.build_messages(rows,q,[4],{"contextMode":"off"})))
        visit="昨日どこに行ったかもう話した？"
        missing=dialogue.build_messages(rows,visit,[])
        self.assertIn("該当する本人の発言がありません",str(missing))
        self.assertIn("参照範囲に答えは見当たりません",missing[0]["content"])
        self.assertIn("履歴を参照しない設定",dialogue.build_messages(rows,visit,[],{"contextMode":"off"})[0]["content"])
        other_day=[dict(role="user",content="先週は金沢へ行ったよ。"),dict(role="assistant",content="そうなんだ。")]
        self.assertNotIn("金沢",str(dialogue.build_messages(other_day,visit,[])))
        self.assertIn("ミケ",str(dialogue.build_messages(rows,"部長ともう話した？",[])))
        self.assertIn("ミケ",str(dialogue.build_messages(rows,"先生にもう伝えた？",[])))
        target=Mock(remote=False)
        target.complete.return_value=["確認できません。"]
        for prefs,expected in (({},"会話メモ"),({"contextMode":"off"},"会話メモ"),
                               ({"persona":"敬語を使って"},"m"),({"dialogueAssist":False},"m")):
            answer=list(dialogue.reply(target,"m",visit,rows,[],False,Job("memo"),preferences=prefs))
            self.assertIn(expected,answer[0][0])
        self.assertEqual(target.complete.call_count,2)
        rows.extend([dict(role="user",content="昨日はパン屋に行ったよ。"),dict(role="assistant",content="浅草かな。")])
        messages=dialogue.build_messages(rows,visit,[])
        self.assertIn("パン屋",str(messages))
        self.assertNotIn("浅草",str(messages))
        rows.extend([dict(role="user",content="さっきの話は忘れて。"),dict(role="assistant",content="うん。")])
        self.assertNotIn("パン屋",str(dialogue.build_messages(rows,visit,[6])))

    def test_correction_not_rewritten_in_history(self):
        from core.social import restatement
        for before,change,after in [
                ("夕飯は卵とご飯だけ。何が作れるかな。","ごめん、卵じゃなくて豆腐だった。","夕飯は豆腐とご飯だけ。何が作れるかな。"),
                ("水曜と金曜はどっちがおすすめ？","水曜ではなく木曜です。","木曜と金曜はどっちがおすすめ？")]:
            self.assertEqual(restatement(before,change),after)
            rows=[dict(role="user",content=before),dict(role="assistant",content="旧条件での回答")]
            m=dialogue.build_messages(rows,change,[])
            self.assertEqual(m[-1]["content"],after)
            self.assertEqual(len(m),2)
            self.assertEqual(rows[0]["content"],before)
            self.assertEqual(dialogue.build_messages(rows,change,[],{"contextMode":"off"})[-1]["content"],change)
            self.assertEqual(dialogue.build_messages(rows,change,[],{"dialogueAssist":False})[-1]["content"],change)
        for before,change in [("卵と卵の違いは何ですか？","卵じゃなくて豆腐です。"),
                              ("東京駅へどう行く？","京じゃなくて南だよ。"),
                              ("前に話した公園です。","公園じゃなくて駅。"),
                              ("その言葉を復唱して。","言葉じゃなくて音。")]:
            self.assertFalse(restatement(before,change))

    def test_place_without_field_label(self):
        for venue,old,new,expected in (("駅の北口","北口","南口","駅の南口"),("本館","本館","別館","別館"),
                                      ("駅前の図書館","駅前の図書館","中央公園","中央公園")):
            rows=[dict(role="user",content="今度の待ち合わせは、明日の午後2時に"+venue+"だよ。")]
            correction="いや、"+old+"じゃなくて、"+new+"ね。"
            self.assertIn(expected,resolve(rows,correction))
            rows.append(dict(role="user",content=correction))
            rows.append(dict(role="assistant",content="午前10時、架空の場所です。"))
            self.assertEqual(resolve(rows,"待ち合わせは何時にどこだったっけ？"),"午後2時、"+expected+"です。")
            rows.append(dict(role="user",content="2時じゃなくて3時ね。"))
            self.assertEqual(resolve(rows,"待ち合わせの時刻と場所を教えて。"),"午後3時、"+expected+"です。")
        self.assertIsNone(resolve(rows,"何時に駅から出発しますか？"))
        self.assertIsNone(resolve(rows,"「別館じゃなくて北館だよ」を英訳して。"))

    def test_confirm_same_model_before_post(self):
        def inventory(key):
            return {"models":[dict(type="llm",key=key,loaded_instances=[dict(id="work")])]}
        with TemporaryDirectory() as folder, make_server(Path(folder)) as server:
            s=server.session
            try:
                with patch.object(Endpoint,"read_json",return_value=inventory("first")):
                    view=s.connect(dict(protocol="lmstudio",lan=False,url="127.0.0.1",preview=True))
                    with self.assertRaises(ValueError):
                        s.selected(dict(connection=view["connection"],model="work"))
                    pick=s.activate(dict(connection=view["connection"],model="work"))["selection"]
                ep,model=s.selected(pick)
                first=ep.scope(model)
                with patch.object(Endpoint,"read_json",return_value=inventory("second")), patch.object(Endpoint,"request") as post:
                    with self.assertRaisesRegex(ValueError,"別のモデル"):
                        list(ep.complete(model,[],Job("a")))
                    with self.assertRaises(ValueError):
                        s.activate(pick)
                    next_view=s.connect(dict(protocol="lmstudio",url="127.0.0.1",lan=False,preview=True))
                    self.assertEqual(s.current(),pick)
                    s.activate(dict(connection=next_view["connection"],model="work"))
                    self.assertNotEqual(first,s.endpoint.scope(model))
                    with self.assertRaises(ValueError):s.selected(pick)
                    post.assert_not_called()
            finally:s.close()

    def test_learning_samples(self):
        from tools.verify_dialogue import verify as validate
        samples=ROOT/"examples/dialogue"
        result=validate(samples/"sample.jsonl",samples/"validation.jsonl")
        self.assertGreater(result["train"]["turns"],result["train"]["conversations"])
        self.assertGreater(result["validation"]["conversations"],0)
        with self.assertRaisesRegex(ValueError,"重複"):
            validate(samples/"sample.jsonl",samples/"sample.jsonl")
        with TemporaryDirectory() as d:
            probe=Path(d)/"conversation.jsonl"
            for row in ({}, {"messages":[]}, {"messages":[dict(role="assistant",content="応答だけ")]},
                        {"messages":[dict(role="user",content="発言だけ")]},
                        {"messages":[dict(role="user",content="こんにちは"),dict(role="assistant",content="<think>")]},
                        {"messages":[dict(role="user",content="こんにちは"),dict(role="assistant",content="")]}):
                probe.write_text(json.dumps(row),encoding="utf8")
                with self.assertRaises(ValueError):validate(samples/"sample.jsonl",probe)

    def test_adaptive_limits(self):
        self.assertEqual(Endpoint.output_budget(config.tuning({})),384)
        self.assertEqual(Endpoint.output_budget(config.tuning({"reasoning":"medium"})),2048)
        self.assertEqual(Endpoint.output_budget(config.tuning({"reasoning":"medium","maxTokens":333})),333)

    def test_resume_download(self):
        from core import standalone as native
        from urllib.error import URLError, HTTPError
        import io, hashlib, ssl, socket
        with TemporaryDirectory() as d,patch.object(native,"ROOT",Path(d).resolve()):
            dest=Path(d)/'voice.gguf'
            url='https://huggingface.co/test/voice.gguf'
            spec=dict(size=6,file=dest.name,url=url,sha=hashlib.sha256(b'abcdef').hexdigest())
            def packet(data,status=200,span=''):
                f=io.BytesIO(data)
                f.url=url
                f.status=status
                f.headers={'Content-Range':span}
                return f
            cancel=threading.Event()
            log=Mock()
            def attempt(*responses):
                with patch.object(native,'urlopen',side_effect=responses) as op, patch.object(cancel,'wait',return_value=False):
                    native.checked_download(dest,spec,cancel,log)
                    return [c.args[0].get_header('Range') for c in op.call_args_list]
            self.assertEqual(attempt(URLError(socket.gaierror()),packet(b'abc'),packet(b'def',206,'bytes 3-5/6')),
                             [None,None,'bytes=3-'])
            self.assertEqual(dest.read_bytes(),b'abcdef')
            dest.unlink()
            self.assertEqual(attempt(packet(b'abc'),packet(b'abcdef')),[None,'bytes=3-'])
            dest.unlink()
            with self.assertRaisesRegex(ValueError,'再開位置'):
                attempt(packet(b'ab'),packet(b'def',206,'bytes 3-5/6'))
            self.assertFalse(dest.exists())
            self.assertEqual(attempt(packet(b'cdef',206,'bytes 2-5/6')),['bytes=2-'])
            dest.unlink()
            self.assertEqual(attempt(packet(b'badbad'),packet(b'abcdef')),[None,None])
            dest.unlink()
            with self.assertRaisesRegex(ValueError,'証明書'):
                attempt(URLError(ssl.SSLCertVerificationError()))
            with self.assertRaisesRegex(ValueError,'404'):
                attempt(HTTPError(url,404,'secret',{},None))
            with self.assertRaisesRegex(ValueError,'名前解決'):
                attempt(*([URLError(socket.gaierror())]*5))
            with patch.object(native,'urlopen',return_value=packet(b'abc')),patch.object(cancel,'wait',return_value=True):
                with self.assertRaises(InterruptedError):
                    native.checked_download(dest,spec,cancel,log)
            self.assertFalse(dest.exists())
            self.assertEqual(attempt(packet(b'def',206,'bytes 3-5/6')),['bytes=3-'])

    def test_local_download_safety(self):
        from core import standalone as native
        import io
        with TemporaryDirectory() as d,patch.object(native,"ROOT",Path(d).resolve()):
            target=Path(d)/"model.gguf"
            url="https://huggingface.co/owner/repo/resolve/main/model.gguf"
            spec={"size":4,"file":target.name,"sha":__import__("hashlib").sha256(b"GGUF").hexdigest(),"url":url}
            cancel=threading.Event()
            for data in (b"ERR",b"BAD!",b"GGUF"):
                packet=io.BytesIO(data)
                packet.url=url
                with patch.object(native,"urlopen",return_value=packet):
                    if data==b"GGUF":
                        native.checked_download(target,spec,cancel,Mock())
                        self.assertEqual(target.read_bytes(),data)
                    else:
                        with self.assertRaises(ValueError):native.checked_download(target,spec,cancel,Mock())
                        self.assertFalse(target.exists())
            target.write_bytes(b"keep")
            with self.assertRaises(ValueError):native.checked_download(target,spec,cancel,Mock())
            self.assertEqual(target.read_bytes(),b"keep")
            with patch.object(native,"MODEL_DIR",Path(d)):
                setup=native.LocalSetup()
                result=setup.choices(explicit=str(target.resolve()))
                self.assertEqual(result["models"][0]["origin"],"指定ファイル")
                with self.assertRaises(ValueError):setup.start({"mode":"native","source":"bogus","confirmed":True})
                with self.assertRaises(ValueError):setup.start({"mode":"native","confirmed":False})

    def test_native_presets_and_sampler(self):
        from core import standalone as native
        self.assertGreaterEqual(len(native.PROFILES),20)
        self.assertEqual(native.profile_for("Qwen3.5-4B-Q4_K_M.gguf")["id"],"qwen35-4b")
        self.assertEqual(native.profile_for("other.gguf")["id"],"default")
        self.assertEqual(len({m["id"] for m in native.PROFILES}),len(native.PROFILES))
        args=native.launch_arguments("server","file.gguf","chat",8100,native.PROFILES[0])
        self.assertEqual(args[args.index("--host")+1],"127.0.0.1")
        self.assertIn("--offline",args)
        ep=native.NativeEndpoint(8101,"temp","key")
        self.assertEqual(ep.scope("chat"),native.NativeEndpoint(8102,"other","key").scope("chat"))
        self.assertNotEqual(ep.scope("chat"),native.NativeEndpoint(8102,"other","another").scope("chat"))
        response=Mock()
        response.getheader.return_value="application/json"
        response.read.return_value=b'{"choices":[{"message":{"content":"ok"},"finish_reason":"stop"}]}'
        with patch.object(ep,"models",return_value=["chat"]),patch.object(ep,"request",return_value=(Mock(),response)) as post:
            for mode,enabled in (("off",False),("medium",True)):
                list(ep.complete("chat",[],Job("a"),{"seed":7,"reasoning":mode,"topK":20}))
                body=post.call_args.args[2]
                self.assertEqual(body["chat_template_kwargs"]["enable_thinking"],enabled)
                self.assertEqual((body["seed"],body["top_k"]),(7,20))

    def test_reading_customization(self):
        from core.speech import pronunciation
        prefs=config.tuning({"pronunciations":"日本=にほん\n日本橋=にっぽんばし","userName":"一","userReading":"はじめ"})
        self.assertEqual(pronunciation("一さん、日本橋です。https://example.com",prefs),"はじめさん、にっぽんばしです。リンク")
        with self.assertRaises(ValueError):config.tuning({"pronunciations":"invalid"})

    def test_saved_preferences_and_context(self):
        prefs=config.options(dict(tuning=dict(mode="auto",accent="blue",turns=1,temperature=.65,
                              maxTokens=640,length="detail",persona="丁寧な日本語で",ttsRate=1.1)))
        with TemporaryDirectory() as folder:
            h=History(Path(folder))
            h.save(prefs)
            self.assertEqual(History(Path(folder)).preferences(),prefs)
            h.save(config.DEFAULTS)
            self.assertEqual(h.preferences(),config.DEFAULTS)
        self.assertNotIn("tuning",config.options(dict(tuning=config.TUNING)))
        for invalid in (dict(mode="x"),dict(temperature=float("nan")),dict(turns=True),dict(ttsRate=0),
                        dict(maxTokens=-1),dict(pauseMs=3000),dict(persona="a"*1201),dict(server="x")):
            with self.assertRaises(ValueError):
                config.options(dict(tuning=invalid))
        rows=[dict(role=role,content=str(i)) for i in range(3) for role in ("user","assistant")]
        messages=dialogue.build_messages(rows,"こんにちは",[],prefs["tuning"])
        self.assertEqual([m["content"] for m in messages[1:]],["2","2","こんにちは"])
        self.assertIn("丁寧な日本語で",messages[0]["content"])
        self.assertNotIn("丁寧な日本語で",dialogue.build_messages(rows,"こんにちは",[])[0]["content"])

    def test_strata_speech_budget(self):
        endpoint=Endpoint("http://127.0.0.1:47831","strata","",False)
        response=Mock()
        response.getheader.return_value="application/json"
        response.read.return_value=b'{"choices":[{"message":{"content":"ok"},"finish_reason":"stop"}]}'
        with patch.object(endpoint,"models",return_value=["example"]), patch.object(
                endpoint,"request",return_value=(Mock(),response)) as post:
            self.assertEqual(list(endpoint.complete("example",[],Job("a"))),["ok"])
            body=post.call_args.args[2]
            self.assertEqual(body["reasoning_effort"],"none")
            self.assertNotIn("max_tokens",body)
            self.assertEqual(list(endpoint.complete("example",[],Job("c"),dict(maxTokens=640,temperature=.65))),["ok"])
            self.assertEqual(post.call_args.args[2]["max_tokens"],640)
            self.assertEqual(post.call_args.args[2]["temperature"],.65)
            response.read.return_value=b'{"choices":[{"message":{"content":""},"finish_reason":"length"}]}'
            with self.assertRaisesRegex(ValueError,"途中"):
                list(endpoint.complete("example",[],Job("b")))
            with self.assertRaisesRegex(ValueError,"思考の深さ"):
                list(endpoint.complete("example",[],Job("c"),{"reasoning":"medium"}))

    def test_loopback_and_disconnect(self):
        with TemporaryDirectory() as d, make_server(Path(d)) as s:
            thread = threading.Thread(target=s.serve_forever)
            thread.start()
            try:
                conn = http.client.HTTPConnection(s.address, timeout=4)
                conn.request("POST", "/api/init", "{}")
                self.assertEqual(conn.getresponse().status, 403)
                conn.request("GET", "/data/standard.sqlite3")
                self.assertEqual(conn.getresponse().status, 404)
                conn.close()
                with patch.object(Endpoint, "models", return_value=["4B"]):
                    args = dict(url="http://localhost:1234", protocol="lmstudio")
                    old = s.session.connect(args)
                    selected = dict(connection=old["connection"], model="4B")
                    self.assertEqual(s.session.selected(selected)[1], "4B")
                    s.session.connect(args)
                    with self.assertRaises(ValueError):
                        s.session.selected(selected)
            finally:
                s.shutdown()
                s.session.close()
                thread.join()

    def test_quote_only_user(self):
        rows = [{"role":"user", "content":"月曜に会議"}, {"role":"assistant", "content":"水曜"}]
        result = dialogue.build_messages(rows, "いつ？", [0, 1, 42, -1])
        self.assertIn("月曜", result[-1]["content"])
        self.assertNotIn("水曜", result[-1]["content"])

    def test_slot_correction(self):
        rows=[dict(role="user",content="今週の面談は金曜日の午前11時で、場所は北館です。"),
              dict(role="assistant",content="明後日、南館で18時です。"),
              dict(role="user",content="時刻だけ訂正します。午後2時半に変更です。"),
              dict(role="user",content="面談の会場を南図書室に変更します。ほかはそのままです。"),
              dict(role="user",content="犬と猫はどちらが好き？")]
        self.assertEqual(resolve(rows,"さっきの面談はいつ、どこでやりますか？"),"今週の金曜日、午後2時30分、南図書室です。")
        self.assertEqual(resolve(rows,"面談の時刻と場所だけ教えてください。"),"午後2時30分、南図書室です。")
        self.assertIsNone(resolve(rows,"面談まで電車に何分乗りますか？"))
        self.assertIsNone(resolve(rows,"「面談を午後5時に変更します」を翻訳して。"))
        self.assertIsNone(resolve([],"さっきの面談はいつ？"))

    def test_calendar_and_scope(self):
        before=[dict(role="user",content="会議は来週の木曜日の午後2時です。")]
        self.assertEqual(resolve(before,"会議は何月何日？",date(2026,12,27)),"12月31日の木曜日です。")
        self.assertIn("もう一度",resolve([],"面談は2027年1月22日木曜日です。"))
        self.assertIn("もう一度",resolve([],"面談は2月30日です。"))
        before.append(dict(role="user",content="授業は午前8時です。"))
        self.assertEqual(resolve(before,"会議は何時ですか？"),"午後2時です。")
        self.assertIn("どの予定",resolve(before,"時間を午後7時に変更します。"))
        before.append(dict(role="user",content="会議をキャンセルします。"))
        self.assertIsNone(resolve(before,"会議は何時？"))

    def test_scope_of_clock_and_negative_edit(self):
        rows=[dict(role="user",content="来週の会議は月曜の午後3時で、場所は南館です。")]
        for q in ("今は何時ですか？","現在の時刻を教えて。","今日の日付は？","今日の曜日は何曜日？",
                  "会議は何時間ですか？","会議は何時から何時までですか？"):
            self.assertIsNone(resolve(rows,q),q)
        for q in ("会議を午後5時に変更しないで。","会議を明日に変えないで。","会議をキャンセルしないで。"):
            rows.append(dict(role="user",content=q))
            self.assertEqual(resolve(rows,"会議の時間を教えて。"),"午後3時です。")
        rows.append(dict(role="user",content="会議の時間を午後2時半に変更します。場所は変えません。"))
        self.assertEqual(resolve(rows,"会議はいつ、どこですか？"),"来週の月曜日、午後2時30分、南館です。")
        rows.append(dict(role="user",content="ごめん、時間だけ変えるね。午後、3時半でお願い。"))
        self.assertEqual(resolve(rows,"会議は何時ですか？"),"午後3時30分です。")

    def test_delivery_ranges(self):
        with TemporaryDirectory() as profile:
            history=History(Path(profile))
            history.add("x","前の会話","以前の回答")
            turn=history.add("x","長いお話","春🌸です。まだ再生していない結末。",True)
            def prompt():
                return str(dialogue.build_messages(History(Path(profile)).rows("x"),"続きは？",[]))
            self.assertNotIn("結末",prompt())
            with self.assertRaises(ValueError):
                history.playback("y",turn,"interrupted","",1)
            with self.assertRaises(ValueError):
                history.playback("x",turn,"complete","春🌸です。",0)
            history.playback("x",turn,"interrupted","春🌸です。",614)
            self.assertIn("春🌸です。",prompt())
            self.assertIn("以前の回答",prompt())
            self.assertNotIn("結末",prompt())
            self.assertIn("結末",history.rows("x")[-1]["content"])
            self.assertEqual(history.rows("x")[-1]["partialMs"],614)
            with self.assertRaises(ValueError):
                history.playback("x",turn,"interrupted","",0)
            history.clear("x")
            with history.db() as db:
                self.assertEqual(db.execute("SELECT count(*) FROM delivery").fetchone()[0],0)

    def test_optional_routing(self):
        llm = Mock()
        llm.complete.return_value = ["通常"]
        def send(text, enabled):
            return list(dialogue.reply(llm, "4B", text, [], [], enabled, Job("f")))
        with patch.object(dialogue, "optional_ready", return_value=True) as ready, \
                patch.object(dialogue.worker, "dispatch") as work:
            self.assertEqual(send("こんにちは", False), [("4B","通常")])
            self.assertEqual(send("こんにちは。時間は？", True), [("4B","通常")])
            self.assertEqual(send("ありがとう", True), [("4B","通常")])
            ready.assert_not_called()
            work.assert_not_called()
            llm.reset_mock()
            work.side_effect = [{"ready": True}, {"text":"こんにちは！"}, {"ready":False},
                                {"ready":True}, {"text":"おねがいします"}]
            self.assertEqual(send("こんにちは", True), [("Meguru","こんにちは！")])
            llm.complete.assert_not_called()
            self.assertEqual(send("こんばんは", True), [("4B","通常")])
            self.assertEqual(send("ただいま", True), [("4B","通常")])

    def test_stop(self):
        llm = Mock()
        job = Job("e")
        job.cancel()
        with self.assertRaises(dialogue.Cancelled):
            list(dialogue.reply(llm, "4B", "こんにちは", [], [], False, job))
        llm.complete.assert_not_called()

    def test_offline_reading(self):
        try:
            self.assertTrue(reading_engine.engine.analyze("今日はよく晴れています。", wait=True))
            result = japanese_reading.prepare("7時7分に出発です。", {"mode":"auto"}, wait=True)
            self.assertEqual(result["spoken"], "しちじななふんに出発です。")
        finally:
            reading_engine.engine.close()

    def test_download_check(self):
        with TemporaryDirectory() as d:
            sample = Path(d)/"test"
            sample.write_bytes(b"example")
            row = {"sha":config.digest(sample), "size":7}
            verify(sample, row)
            sample.write_bytes(b"changed")
            with self.assertRaises(ValueError):
                verify(sample, row)

    @unittest.skipUnless(config.ASR.exists() and config.TTS.exists(), "音声モデルの準備後に実行")
    def test_speech_and_voice_creation(self):
        RESULTS.mkdir(parents=True, exist_ok=True)
        voice = Speech()
        try:
            wav = voice.synthesize("こんにちは。明日の会議は午前十時です。", "yui", Job("d"))
            self.assertTrue(pcm.unpack(wav)[0])
            (RESULTS/"yui-check.wav").write_bytes(wav)
            text = voice.recognize(wav)
            print("Synthesized → Haas:", text)
            self.assertRegex(text, r"会議.{0,8}(10|十)時")
            with TemporaryDirectory() as tmp:
                root = Path(tmp)
                (root/"assets/voices").mkdir(parents=True)
                (root/"models.json").write_bytes(b'{"voices":[]}')
                source = root/"検証 用.wav"
                source.write_bytes(wav)
                new = register(root, source, "sample", "試聴")
                target = root/new["file"]
                self.assertEqual(new["sha256"], config.digest(target))
                self.assertEqual(json.loads((root/"models.json").read_bytes())["voices"], [new])
                with self.assertRaises(ValueError):
                    register(root, source, "sample", "上書き不可")
                (RESULTS/"created.voice.gguf").write_bytes(target.read_bytes())
                voice.speaker.prepare(config.TTS, config.MODELS["tts"]["decoder"], target)
                demo = voice.speaker.render("声の確認です。")
                self.assertTrue(pcm.unpack(demo)[1])
                (RESULTS/"created-check.wav").write_bytes(demo)
                voice.speaker.close()
        finally:
            voice.release(True)


if __name__ == "__main__":
    with Monitor("functional"):
        unittest.main(verbosity=2)
