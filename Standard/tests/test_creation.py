"""Optional creation must stay optional, isolated and cancellable, offline by default."""
from contextlib import closing
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import Mock,patch
import app
from core.config import ROOT, digest
from optional.creation import service,assets,song
from tools.build_template import files

class Creation(unittest.TestCase):
    def setUp(self):
        work=tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.directory=Path(work.name)
        self.s=app.Session(self.directory)
        self.addCleanup(self.s.close)
        self.cre=self.s.creation

    def test_device_and_reuse(self):
        self.assertEqual(self.cre.preferences()["device"],"auto")
        opts=dict(service.DEFAULT,image=True)
        self.cre.configure(opts)
        with patch.object(self.cre,"release") as release:
            self.cre.configure(dict(opts,song=True,songStyle="piano",songLength=30,verifySong=False))
            release.assert_not_called()
            self.assertEqual(self.cre.preferences()["songLength"],30)
            self.cre.configure(dict(opts,device="cpu"))
            release.assert_called_once()
            self.assertEqual(self.cre.preferences()["device"],"cpu")

    def test_automatic_backend_and_download(self):
        t=service.Task("image")
        t.failed_devices=set()
        opts=dict(service.DEFAULT,image=True)
        def installed(device,*args):
            return [Path("model")]*3,Path("CUDA") if device=="gpu" else None
        with patch.object(assets,"driver",return_value=True),patch.object(assets,"resolve",side_effect=installed),patch.object(assets,"ready",return_value=True):
            with patch.dict(assets._ACTIVE,clear=True):
                self.assertEqual(assets.plan("image",opts,t)["backend"],"gpu")
                t.failed_devices.add("gpu")
                plan=assets.plan("image",opts,t)
                self.assertEqual((plan["backend"],plan["bytes"]),("vulkan",32800677))
                t.failed_devices.add("vulkan")
                self.assertEqual(assets.plan("image",opts,t)["backend"],"cpu")
                self.assertEqual(assets.plan("image",dict(opts,device="gpu"),t)["backend"],"gpu")
        with patch.object(assets,"driver",return_value=False),patch.object(assets,"resolve",return_value=([],None)):
            self.assertEqual(assets.choose(opts,service.Task("image"))[0],"cpu")

    def test_fallback_is_automatic_only(self):
        from optional.creation import art_engine
        t=service.Task("image")
        t.failed_devices=set()
        t.device="gpu"
        prefs=dict(service.DEFAULT,image=True)
        def fail(*args):
            if t.device=="cpu":
                return ("cpu",b"image")
            raise art_engine.GPUUnavailable("Unavailable")
        def next_device(feature,settings,task):
            task.device="vulkan" if task.device=="gpu" else "cpu"
            return {"available":True}
        with patch.object(service,"picture",side_effect=fail),patch.object(assets,"activate"),patch.object(assets,"plan",side_effect=next_device),patch.object(art_engine,"release"):
            ready={"available":True}
            with self.assertRaisesRegex(ValueError,"Unavailable"):
                service.image_job(self.s,t,dict(prefs,device="gpu"),{},ready,False)
            self.assertFalse(t.failed_devices)
            _,result,_=service.image_job(self.s,t,prefs,{},ready,False)
            self.assertEqual(result[0],"cpu")
            self.assertEqual(t.failed_devices,{"gpu","vulkan"})

    def test_warmup_only_for_held_vulkan(self):
        t=service.Task("image")
        with patch.object(assets,"activate"),patch("optional.creation.art_engine.render_image") as render:
            for t.device,hold in (("cpu",True),("gpu",True),("vulkan",False),("vulkan",True)):
                service.image_job(self.s,t,dict(service.DEFAULT,hold=hold),{},{"available":True},True)
            render.assert_called_once_with("blue sky",42,"vulkan",t,512,512,reuse=True)
            self.assertEqual(t.lite_steps,1)
            self.assertEqual(self.cre.library(),[])

    def test_actual_gpu_required(self):
        from optional.creation.anima_worker import GPUUnavailable,verify_backend
        p=self.directory/"probe.log"
        p.write_bytes(b"load_backend: ggml-vulkan.dll\nflash attention auto: CPU -> on")
        with self.assertRaises(GPUUnavailable):
            verify_backend(p,"vulkan")
        p.write_bytes(b"flash attention auto: Vulkan0 -> on")
        verify_backend(p,"vulkan")
        with self.assertRaises(GPUUnavailable):
            verify_backend(p,"gpu")

    def test_reused_progress(self):
        t=service.Task("image")
        t.lite_steps=8
        p=self.directory/"render.log"
        p.write_bytes(b"| 8/8 - sample completed")
        t.observe(p,True)
        self.assertNotIn("8/8",t.details())
        with p.open("ab") as f:
            f.write(b"encoding prompt | 2/8 - ")
        self.assertIn("2/8",t.details())

    def test_default_disabled_and_per_profile(self):
        with patch.object(assets,"transfer") as fetch:
            self.assertEqual(self.cre.dispatch({"op":"info"})["options"],service.DEFAULT)
            for feature in ("song","image"):
                with self.assertRaises(ValueError):
                    self.cre.dispatch(dict(op="generate",feature=feature,source="new"))
            self.cre.dispatch({"op":"save","options":{"song":True}})
            self.assertFalse(self.cre.preferences()["image"])
            self.s.history.save(self.s.history.preferences(),b"")
            self.assertTrue(self.cre.preferences()["song"])
            with closing(app.Session(self.directory/"other")) as s:
                self.assertEqual(s.creation.preferences(),service.DEFAULT)
            fetch.assert_not_called()

    def test_read_chat_options_without_preparing_or_starting_generation(self):
        for feature in ('song','image'):
            self.cre.configure({feature:True,feature+'Intent':False})
            before=self.cre.preferences()
            with patch.object(self.cre,'info') as info,patch.object(assets,'plan') as plan:
                self.assertEqual(self.cre.dispatch(dict(op='switches',feature=feature)),
                                 dict(enabled=True,fromChat=False))
                self.assertEqual(self.cre.preferences(),before)
                info.assert_not_called()
                plan.assert_not_called()
        with self.assertRaises(ValueError):self.cre.dispatch(dict(op='switches',feature='text'))

    def test_review_before_download_and_stale_revision(self):
        self.cre.configure(dict(song=True))
        info=dict(available=False,bytes=100,files=[],revision="v1")
        with patch.object(assets,"plan",return_value=info),patch.object(assets,"ensure_library") as install:
            self.cre.dispatch(dict(op="check",feature="song"))
            self.cre.thread.join(timeout=5)
            self.assertEqual(self.cre.status()["phase"],"review")
            for ok,rev in ((False,"v1"),(True,"older")):
                with self.assertRaises(ValueError):
                    self.cre.dispatch(dict(op="prepare",confirmed=ok,revision=rev,feature="song"))
            self.cre.configure(dict(song=True,hold=False))
            with self.assertRaises(ValueError):
                self.cre.dispatch(dict(op="prepare",confirmed=True,revision="v1",feature="song"))
            install.assert_not_called()

    def test_cancel_job_scope(self):
        gate=threading.Event()
        started=threading.Event()
        def wait(feature,settings,task):
            started.set()
            gate.wait(5)
            task.check()
            raise AssertionError()
        self.cre.configure(dict(song=True))
        with patch.object(assets,"plan",side_effect=wait):
            try:
                st=self.cre.dispatch(dict(op="check",feature="song"))
                self.assertTrue(started.wait(2))
                with self.assertRaises(ValueError):
                    self.cre.dispatch(dict(op="cancel",job="other"))
                with self.assertRaises(ValueError):
                    self.cre.dispatch(dict(op="save",options={"song":False}))
                self.cre.dispatch(dict(op="cancel",job=st["job"]))
            finally:
                gate.set()
                self.cre.thread.join(timeout=5)
            self.assertEqual(self.cre.status()["phase"],"cancelled")

    def test_cicada_not_a_truck(self):
        from optional.creation import art_prompt
        self.assertIn("cicada",art_prompt.finish("セミ","a red semi truck")["prompt"])
        self.assertNotIn("cicada",art_prompt.finish("セミトレーラー","a semi truck")["prompt"])

    def test_remote_chat_creation_uses_only_current_connection(self):
        ep=Mock(remote=True)
        ep.complete.return_value=["done"]
        self.s.selected=Mock(return_value=(ep,"active"))
        self.s.current=Mock(return_value=dict(connection="live",model="active"))
        self.s.history.rows=Mock(side_effect=AssertionError("no chat history"))
        params=dict(fromChat=True,connection="live",model="active")
        for feature in ("image","song"):
            task=service.Task(feature)
            self.cre.configure({feature:True,feature+"Intent":False})
            with self.assertRaises(ValueError):
                service.translate_fn(self.s,params,task)
            self.cre.configure({feature:True})
            for bad in (dict(params,connection="old"),dict(params,fromChat="true"),dict(params,fromChat=False)):
                with self.assertRaises(ValueError):
                    service.translate_fn(self.s,bad,task)
            result=service.translate_fn(self.s,params,task)("instruction","topic")
            self.assertEqual(result[0],"done")
            self.assertEqual(ep.complete.call_args.args[1],[dict(role="system",content="instruction"),dict(role="user",content="topic")])
        self.assertEqual(ep.complete.call_count,2)

    def test_remote_requires_individual_permission_and_never_forwards_history(self):
        ep=Mock(remote=True)
        ep.complete.return_value=["blue bell"]
        self.s.selected=Mock(return_value=(ep,"approved"))
        self.s.history.rows=Mock(side_effect=AssertionError("no chat context"))
        task=service.Task("image")
        for obj in ({},{"allowRemote":"yes"}):
            with self.assertRaises(ValueError):
                service.translate_fn(self.s,obj,task)
        ep.complete.assert_not_called()
        fn=service.translate_fn(self.s,{"allowRemote":True},task)
        self.assertEqual(fn("system","blue")[0],"blue bell")
        self.assertEqual(ep.complete.call_args.args[1],[{"role":"system","content":"system"},
                                                       {"role":"user","content":"blue"}])
        self.s.selected.return_value=(ep,"other")
        with self.assertRaises(ValueError):
            fn("system","more")
        self.assertEqual(ep.complete.call_count,1)

    def test_temporary_favorites_and_retention(self):
        for kind in ("song","image"):
            row=self.cre.publish(service.Task(kind),dict(format="opus" if kind=="song" else "webp",title="今回だけ"),b"raw",service.DEFAULT)
            self.assertNotIn(row["id"],[e["id"] for e in self.cre.library()])
            self.assertFalse((self.cre.directory/(row["id"]+".json")).exists())
            self.assertTrue(self.cre.access(row["id"])["item"]["temporary"])
            pinned=self.cre.dispatch(dict(op="favorite",id=row["id"],value=True))
            self.assertTrue(pinned["item"]["favorite"])
        for i in range(4):
            self.cre.publish(service.Task("song"),dict(format="opus",title=str(i)),b"opus",dict(service.DEFAULT,songKeep=3))
        self.assertEqual({v["title"] for v in self.cre.library()},{"今回だけ","1","2","3"})
        self.assertEqual(len(self.cre.library()),5)

    def test_export_expiry_respects_user_edits_and_previous_files(self):
        old=self.cre.save(service.Task("image"),dict(format="png",title="old"),b"previous")
        folder=self.directory/"pictures"
        prefs=dict(service.DEFAULT,artAuto=True,exportDir=str(folder),artKeepDays=7)
        for i in range(3):
            row=self.cre.publish(service.Task("image"),dict(format="png",title=str(i)),b"art",prefs)
            export=folder/("Strata-"+row["id"]+".png")
            if i==0:
                changed=export
                changed.write_bytes(b"edited")
            if i==1:
                self.cre.access(row["id"],True,True)
                keep=export
        with patch.object(service.time,"time",return_value=row["expires"]+1):
            self.assertEqual({r["title"] for r in self.cre.library()},{"old","1"})
            self.assertEqual(changed.read_bytes(),b"edited")
            self.assertTrue(keep.exists())
            self.assertFalse(export.exists())
            self.assertEqual(self.cre.record(old["id"])[1].read_bytes(),b"previous")
        self.assertFalse(service.settings(dict(artAuto=True,artKeepDays=0))["artAuto"])
        for bad in (dict(songKeep=2),dict(artKeepDays=True),dict(artKeepDays=7,artAuto=True,exportDir="../external")):
            with self.assertRaises(ValueError):
                service.settings(bad)

    def test_web_switch_and_query_privacy(self):
        from core import web_search as web
        from core.config import options
        self.assertTrue(options({})["web"])
        self.assertFalse(options(dict(web=False))["web"])
        for text in ("こんにちは","今何時？","今日の天気を検索しないで","検索機能の設定","検索をオフにして"):
            self.assertIsNone(web.query_for(text),text)
        self.assertEqual(web.query_for("大阪の天気をウェブで検索して。"),"大阪の天気")
        self.assertFalse(web.query_for("私の住所を検索して"))
        self.assertFalse(web.query_for("http://127.0.0.1/ を検索して"))
        with self.assertRaises(ValueError):
            web.validate_url("http://127.0.0.1/")
        with self.assertRaises(ValueError):
            options(dict(web="yes"))

    def test_inputs_and_metadata(self):
        for o in ({"song":1},{"folder":"bad\0"},{"image":True,"run":"file"},{"device":"other"}):
            with self.assertRaises(ValueError):
                service.settings(o)
        for name in ("../log","f"*24+".json","",47):
            with self.assertRaises(ValueError):
                self.cre.record(name)
        test=service.Task("image")
        row=self.cre.save(test,dict(format="webp",title="作品"),b"fixture")
        self.assertEqual(self.cre.library()[0]["title"],"作品")
        self.assertEqual(self.cre.dispatch(dict(op="get",id=row["id"]))["mime"],"image/webp")
        bad=self.cre.directory/(row["id"]+".json")
        bad.write_text(json.dumps({**row,"format":"exe"}),"utf8")
        with self.assertRaises(ValueError):
            self.cre.record(row["id"])
        self.assertEqual(self.cre.library(),[])

    def test_singing_input_is_explicit(self):
        task=service.Task("song")
        self.assertEqual((song.phrase_count(10),song.phrase_count(30)),(3,8))
        for seconds in (True,20,30.0):
            with self.assertRaises(ValueError):
                song.phrase_count(seconds)
        for src in ("上の空","うみ\nabc\n空の色"):
            with self.assertRaises(ValueError):
                service.music(self.s,task,service.DEFAULT,dict(voice="yui",lyrics=True,source=src))
        self.assertEqual(digest(assets.HOME/"native/sing-live.exe"),assets.MANIFEST["world"])

    def test_template_omits_assets_and_training_outputs(self):
        bundle={name for _,name in files()}
        for filename in ("optional/creation/native/sing-live.exe","desktop/creation.js",
                "optional/creation/service.py","docs/human/CREATE.md","docs/llm/DAILY.md"):
            self.assertIn(filename,bundle)
        for name in bundle:
            self.assertFalse(name.startswith(("data/","optional/creation/local/","optional/creation/loras/",
                    "optional/creation/tags/","optional/training/local/","tests/results/")))
            self.assertFalse(name.endswith((".safetensors",".npz",".sqlite3",".wav",".opus",".part")))
            if name.endswith(".gguf"):
                self.assertIn(name,{item["file"] for item in json.loads((Path(__file__).resolve().parents[1]/"assets/voices/standard.json").read_bytes())})
        self.assertEqual(sum(n.endswith(".voice.gguf") for n in bundle),10)
        self.assertIn("optional/workspace/host.py",bundle)
