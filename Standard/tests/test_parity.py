import unittest, tempfile,io,hashlib,json
from pathlib import Path
from unittest.mock import patch
from core import generation, model_files,standalone,vision
from core.config import TUNING,ROOT,DEFAULTS
from core.history import History
from core.voice_library import Library

class Parity(unittest.TestCase):
    def test_character_profiles(self):
        from core.dialogue import character_prompt,conversation_options,prepare_messages
        from core.config import CHARACTERS
        self.assertTrue({v["id"] for v in json.loads((ROOT/"assets/voices/standard.json").read_bytes())} <= CHARACTERS["roles"].keys())
        def profile(**kw):
            return conversation_options(dict(DEFAULTS,voice="nobunaga",tuning=kw),"豊作だよ")
        p=profile()
        text=prepare_messages([],"豊作だよ",[],p)[0][0]["content"]
        for w in ("ノブナガ","であるか","戦国武将"):self.assertIn(w,text)
        self.assertNotIn("であるか",character_prompt(profile(talkEnding="plain")))
        self.assertEqual(character_prompt(profile(characterMode="plain")),"")
        self.assertEqual(character_prompt(profile(persona="元の指示")),"元の指示")
        for role in CHARACTERS["roles"]:
            self.assertIn(CHARACTERS["roles"][role]["label"],character_prompt(profile(characterMode=role)))
        for k,v in CHARACTERS["endings"].items():
            p=profile(characterMode="nobunaga",talkEnding=k,persona="あ"*1200)
            self.assertIn(v["label"],character_prompt(p))
            self.assertIn("あ"*1200,prepare_messages([],"どう？",[],p)[0][0]["content"])

    def test_presets(self):
        expected=[('lightLLM',(1,1,20)),('standardLLM',(.7,.8,20)),('advancedLLM',(1,.95,64))]
        for key,values in expected:
            model=standalone.ASSETS[key]['file']
            row=generation.apply(TUNING,model)
            self.assertEqual(tuple(row[k] for k in ('temperature','topP','topK')),values)
        self.assertEqual(generation.apply(TUNING,'Qwen3.5-2B',True)['topP'],.85)
        self.assertEqual(generation.apply(TUNING,'Qwen3.5-2B',True,True)['topP'],.8)
        self.assertEqual(generation.apply(dict(TUNING,samplingAuto=False,topK=17),model)['topK'],17)
    def test_restore(self):
        with tempfile.TemporaryDirectory() as d:
            db=History(Path(d))
            for auto in (False,True):
                db.save({**DEFAULTS,'tuning':{**TUNING,'samplingAuto':auto,'topK':20}})
                self.assertIs(db.preferences()['tuning']['samplingAuto'],auto)
    def test_devices(self):
        for mode,number in [('cpu','0'),('vulkan','auto'),('cuda','auto')]:
            cfg=standalone.profile_for('Gemma4-12B').copy()
            cfg.update(device=mode,projector='test.gguf')
            args=standalone.launch_arguments('server','test','m',1234,cfg)
            self.assertEqual(args[args.index('--gpu-layers')+1],number)
            if mode!='cpu':self.assertEqual(args[args.index('-lv')+1],'4')
            self.assertIn('--mmproj',args)
            self.assertNotIn('--no-mmproj',args)
        observed={}
        standalone.observe_offload(io.BytesIO(b'offloaded 25/25 layers to GPU'),observed)
        self.assertEqual(observed,dict(layers=25,total=25))
    def test_auto_installed_only(self):
        with tempfile.TemporaryDirectory() as d, patch.object(standalone,'RUNTIME',Path(d)/'cpu.zip'), \
             patch.object(standalone,'cuda_available',return_value=True), patch.object(standalone,'vulkan_available',return_value=True) as vk:
            def order():return standalone.device_options()['autoOrder']
            self.assertEqual(order(),['vulkan','cpu'])
            a,b=standalone.runtime_files('cuda')
            a.touch()
            self.assertEqual(order(),['vulkan','cpu'])
            b.touch()
            self.assertEqual(order(),['cuda','vulkan','cpu'])
            vk.return_value=False
            self.assertEqual(order(),['cuda','cpu'])
            b.unlink()
            self.assertEqual(order(),['cpu'])

    def test_gpu_fallback_and_privacy(self):
        with tempfile.TemporaryDirectory() as d,patch.object(standalone,'device_options',return_value={'autoOrder':['cuda','vulkan','cpu']}):
            setup=standalone.LocalSetup(d)
            cfg=dict(requested='auto',layers=0)
            with patch.object(standalone,'checked_download',side_effect=[ValueError('secret-path'),None,None]) as dl, \
                 patch.object(setup,'launch',side_effect=[ValueError('GPUでの読み込みを確認できません。'),None]):
                setup.start_backend(Path('secret.gguf'),'secret',cfg)
                self.assertEqual([c.kwargs['offline'] for c in dl.call_args_list],[True,False,False])
            self.assertEqual(cfg['device'],'cpu')
            self.assertIn('CUDA',cfg['fallback'])
            self.assertIn('VULKAN',cfg['fallback'])
            setup.active={'layers':0}
            setup.save_device(cfg)
            setup.record_run(cfg)
            self.assertEqual(setup.preference()['device'],'auto')
            self.assertEqual(setup.last_run()['backend'],'cpu')
            self.assertNotIn('secret',json.dumps(setup.last_run()))

    def test_manual_and_cancel_do_not_fall_back(self):
        setup=standalone.LocalSetup()
        for mode,error in [('auto',InterruptedError),('vulkan',ValueError),('cuda',OSError)]:
            with patch.object(standalone,'device_options',return_value={'autoOrder':['vulkan','cpu']}), \
                 patch.object(standalone,'checked_download',side_effect=error) as dl:
                with self.assertRaises(error):setup.start_backend(Path('m'),'id',dict(requested=mode))
                self.assertEqual(dl.call_count,1)

    def test_offline_and_layer_proof(self):
        with tempfile.TemporaryDirectory() as d,patch.object(standalone,'ROOT',Path(d)),patch.object(standalone,'urlopen') as web:
            spec=standalone.ASSETS['llamaVulkan']
            with self.assertRaises(ValueError):
                standalone.checked_download(Path(d)/spec['file'],spec,None,None,offline=True)
            web.assert_not_called()
        stats={}
        standalone.observe_offload(io.BytesIO(b'Vulkan0 buffer size 40 MiB\noffloaded 0/33 layers to GPU\n'),stats)
        self.assertEqual(stats['layers'],0)

    def test_vulkan_context_and_mapped_verification(self):
        import threading
        def args(**changes):
            cfg={**standalone.profile_for('qwen3.5-4b'),"device":"vulkan",**changes}
            return standalone.launch_arguments("llama","model","id",8123,cfg)
        self.assertEqual(args()[args().index("--ctx-checkpoints")+1],"0")
        for flag in ("--batch-size","--ubatch-size"):
            self.assertEqual(args()[args().index(flag)+1],"2048")
        manual=args(saved={"batch":512},batch=512)
        self.assertEqual(manual[manual.index("--batch-size")+1],"512")
        self.assertEqual(manual[manual.index("--ubatch-size")+1],"256")
        for change in (dict(reuseContext=True),dict(quickVulkan=False),dict(device="cpu"),dict(device="cuda"),dict(id="other")):
            self.assertNotIn("--ctx-checkpoints",args(**change))
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'input'
            data=b'12345678'*(2**21)+b'tail'
            p.write_bytes(data)
            cancel=threading.Event()
            expected=hashlib.sha256(data).hexdigest()
            self.assertEqual(standalone.fingerprint(p,cancel,lambda *a:None),expected)
            with patch("mmap.mmap",side_effect=OSError):
                self.assertEqual(standalone.fingerprint(p,cancel,lambda *a:None),expected)
            cancel.set()
            with self.assertRaises(InterruptedError):standalone.fingerprint(p,cancel,lambda *a:None)

    def test_spoken_grounding(self):
        from core.dialogue import arithmetic,grounded_reply
        self.assertEqual(arithmetic("一冊二百五十円の本を三冊買って、千円払ったら、おつりはいくら？"),"250円です。")
        self.assertEqual(arithmetic("１本９０円のペンを２本買って１００円出したらお釣りは何円？"),"80円足りません。")
        self.assertEqual(arithmetic("二十ひく三は？"),"17です。")
        for q in ("七十十かける八","１２かける３の説明","1本85円の鉛筆を4箱買って500円払ったらお釣りはいくら？","半額の百円のパンを二個買って五百円払ったらお釣りは何円"):
            self.assertFalse(arithmetic(q))
        talk=[dict(role="user",content="ただ聞いてほしい")]
        self.assertIn("分からない",grounded_reply(talk,"私のロッカーの番号は何番？"))
        self.assertFalse(grounded_reply([dict(role="user",content="ロッカーは12番")],"私のロッカーの番号は何番？"))
        self.assertFalse(grounded_reply(talk,"兄が撮った写真を見せてくれなかったよ。"))
        self.assertIn("お兄さん",grounded_reply(talk,"兄が撮った写真を見せてくれたよ。"))

    def test_loop_before_speech(self):
        from core.dialogue import guarded_opening,Job,Cancelled
        from unittest.mock import Mock
        job=Job('test')
        engine=Mock()
        prefs=dict(seed=42,maxTokens=384,temperature=.7)
        bad=['いいえ']+['え']*30
        engine.complete.side_effect=[iter(bad),iter(['絵を','見せてくれたんだね。'])]
        self.assertEqual(''.join(guarded_opening(engine,'model',[],job,prefs)),'絵を見せてくれたんだね。')
        self.assertEqual(engine.complete.call_count,2)
        self.assertEqual(engine.complete.call_args.args[-1]['maxTokens'],384)
        self.assertEqual(prefs['seed'],42)
        engine.complete.side_effect=[iter(bad),iter(bad)]
        self.assertEqual(''.join(guarded_opening(engine,'model',[],job,prefs)),'うん、聞いてるよ。')
        engine.complete.side_effect=[iter(['いいえ、','それは違います。'])]
        self.assertEqual(''.join(guarded_opening(engine,'model',[],job,prefs)),'いいえ、それは違います。')
        engine.complete.side_effect=[iter(bad)]
        listening=[{"role":"system"},{"role":"assistant"},{"content":"【ここまでの相手の話】ただ聞いて"}]
        self.assertEqual(''.join(guarded_opening(engine,'model',listening,job,prefs)),'うん、聞いてるよ。')
        job.cancel()
        with self.assertRaises(Cancelled):list(guarded_opening(engine,'model',[],job,prefs))

    def test_vulkan_prefill(self):
        from unittest.mock import Mock
        import threading
        cfg=dict(id="qwen35-4b",device="vulkan")
        self.assertTrue(standalone.quick_vulkan(cfg))
        for patch_cfg in (dict(device="cpu"),dict(device="cuda"),dict(id="other"),dict(quickVulkan=False)):
            self.assertFalse(standalone.quick_vulkan({**cfg,**patch_cfg}))
        target=Mock()
        conn,res=Mock(),Mock()
        target.request.return_value=conn,res
        res.read.return_value=b'{"tokens_predicted":2}'
        cancel=threading.Event()
        self.assertTrue(standalone.prime_vulkan(target,cancel))
        body=target.request.call_args.args[2]
        self.assertEqual(body["prompt"],[1]*360)
        self.assertFalse(body["cache_prompt"])
        conn.close.assert_called_once()
        target.request.side_effect=ValueError()
        self.assertFalse(standalone.prime_vulkan(target,cancel))
        cancel.set()
        with self.assertRaises(InterruptedError):standalone.prime_vulkan(target,cancel)

    def test_device_selection(self):
        with tempfile.TemporaryDirectory() as d:
            setup=standalone.LocalSetup(d)
            self.assertEqual(setup.preference(),dict(device='auto',layers=0))
            setup.save_device(dict(requested='cuda',layers=15))
            self.assertEqual(standalone.LocalSetup(d).preference(),dict(device='cuda',layers=15))
            setup.choice_file.write_text('{"device":"vulkan","layers":-1}')
            self.assertEqual(setup.preference(),dict(device='auto',layers=0))

    def test_delete_scoped(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)/'llm';root.mkdir()
            outside=Path(d)/'shared.gguf';outside.write_bytes(b'GGUF')
            p=root/'only.gguf';p.write_bytes(b'GGUF')
            (root/'keep.txt').write_text('keep')
            with patch.object(standalone,'MODEL_DIR',root):
                s=standalone.LocalSetup()
                files=s.choices(False,str(outside))['files']
                self.assertEqual(len(files),1)
                m=files[0]
                with self.assertRaises(ValueError):s.remove_file(m)
                m['confirmed']=True
                with self.assertRaises(ValueError):s.remove_file(dict(m,name=outside.name))
                with self.assertRaises(ValueError):model_files.remove(root,s.inventory,m,{p.resolve()})
                p.write_bytes(b'GGUF2')
                with self.assertRaises(ValueError):s.remove_file(m)
                s.remove_file(dict(s.choices()['files'][0],confirmed=True))
                self.assertFalse(p.exists())
                self.assertTrue(outside.exists() and (root/'keep.txt').exists())
    def test_restore_exact_route(self):
        import app
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as folder:
            session=app.Session(Path(folder))
            try:
                hint=dict(protocol="lmstudio",url="http://127.0.0.1:1234",model="saved",lan=False)
                with session.history.db() as db:
                    db.execute("INSERT INTO settings VALUES('lastRoute',?)",(json.dumps(hint),))
                with patch.object(app.Endpoint,"models",return_value=["different"]):
                    with self.assertRaises(ValueError):session.resume_route()
                    self.assertIsNone(session.current())
                    self.assertIsNone(session.pending)
                with patch.object(app.Endpoint,"models",return_value=["saved"]):
                    self.assertEqual(session.resume_route()["selection"]["model"],"saved")
                    saved=session.remember_route()
                    self.assertNotIn("key",saved)
                    session.disconnect()
                    with session.history.db() as db:
                        db.execute("UPDATE settings SET body=? WHERE name='lastRoute'",(json.dumps(dict(saved,scope='different')),))
                    with self.assertRaises(ValueError):session.resume_route()
            finally:session.close()

    def test_voices(self):
        approved=json.loads((ROOT/'assets/voices/standard.json').read_bytes())
        self.assertEqual([v['name'] for v in approved],"ミュー ユイ ヒナ スズ リン エマ コハル アカリ ケイ ノブナガ".split())
        self.assertEqual([v['gender'] for v in approved],['female']*8+['male']*2)
        from core.dialogue import conversation_options,system_message
        for v in approved:
            opts=conversation_options(dict(DEFAULTS,voice=v['id']),"あなたの名前は？")
            self.assertEqual(opts['assistantName'],v['name'])
            prompt=system_message(opts,"あなたの名前は？")
            self.assertIn(v['name'],prompt)
            for word in {'little':['にゃ'],'nanoda':['なのだ'],'rin':['アル'],'hakata':['博多弁'],'osaka':['大阪弁'],'nobunaga':['であるか'],'kei':['英語なまり'],'emma':['英語なまり']}.get(v['id'],[]):
                self.assertIn(word,prompt)
        for row in approved:
            self.assertEqual(hashlib.sha256((ROOT/row['file']).read_bytes()).hexdigest(),row['sha256'])
    def test_remote(self):
        class Remote:
            remote=True
        with self.assertRaises(ValueError):list(vision.analyze(Remote(),"test","text",['data:fake'],False,[],TUNING,None))
        with self.assertRaises(ValueError):list(vision.images(['https://example.com/remote.png']))
        with self.assertRaises(ValueError):list(vision.images(['data:image/jpeg;base64,QUJD']))
    def test_workspace(self):
        import app,urllib.request,re
        with tempfile.TemporaryDirectory() as d,app.make_server(Path(d)) as server:
            session=server.session
            try:
                url=session.workspace.open(session)['url']
                with urllib.request.urlopen(url,timeout=5) as r:doc=r.read().decode()
                for item in ['voiceManager','topK','settings','pictures','model','song','compose']:
                    self.assertIn(item,doc)
                for rel in re.findall(r'(?:src|href)="(/[^"]+)"',doc):
                    with urllib.request.urlopen(url+rel[1:],timeout=6) as r:self.assertTrue(r.read())
            finally:session.close()
