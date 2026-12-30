import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch
from contextlib import contextmanager
from core.voice_actions import update,dispatch
from core.history import History
from core.dialogue import Job
from core.config import TUNING


class Actions(unittest.TestCase):
    def test_interrupted_context(self):
        from core.dialogue import build_messages
        messages=build_messages([{"role":"user","content":"夏の海は？"},
            {"role":"assistant","content":"青い海。未再生部分","heard":"青い海。"}],
            "冬の山は？",[],{**TUNING,"dialogueAssist":False})
        self.assertEqual(messages[-2]["content"],"青い海。")
        self.assertNotIn("未再生部分",str(messages))

    def test_image_identity_and_polite_introduction(self):
        from core import vision,social
        self.assertTrue(social.introduction("あなたの名前を教えてください。"))
        self.assertFalse(social.introduction("猫の名前を教えてください。"))
        captured=[]
        target=SimpleNamespace(remote=False,protocol="openai",complete=lambda _,m,*args:captured.append(m) or [])
        for text in ("これ何ですか？","これなんですか?","前の話と比べて"):
            list(vision.analyze(target,"test",text,["data:image/png;base64,iVBORw0KGgo="],True,
                 [{"role":"user","content":"猫のミント"},{"role":"assistant","content":"了解"}],
                 {**TUNING,"notes":"猫の名前はミント"},None))
        self.assertNotIn("ミント",str(captured[0]))
        self.assertNotIn("ミント",str(captured[1]))
        self.assertIn("ミント",str(captured[2]))
        self.assertIn("image_url",str(captured[0]))

    def setUp(self):
        directory=TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.folder=Path(directory.name)
        self.history=History(self.folder)
        self.target=SimpleNamespace(remote=False)
        self.save()
    def save(self,**options):
        prefs=self.history.preferences()
        prefs.update(tuning={**TUNING,**options})
        self.history.save(prefs)
    def selected(self,obj):
        return self.target,'Qwen3.5-4B'
    @contextmanager
    def work(self,key):
        yield Job(key)
    def run_action(self,op,term,**extra):
        return dispatch(self,dict(op=op,term=term,job='12345678',**extra))
    def test_correction(self):
        initial='打合せの会場は東京に決定\n展示会の会場は京都に決定'
        new=update(initial,'展示会の会場は大阪に変更',False,True)['notes']
        self.assertNotIn('京都',new)
        self.assertIn('東京',new)
        self.save(notes=new)
        self.assertIn('大阪',self.run_action('notes','展示会')['answer'])
        self.assertNotIn('京都',History(self.folder).preferences()['tuning']['notes'])
    def test_candidate(self):
        q='猫の名前はミントです'
        self.assertEqual(self.run_action('fact',q)['candidate'],q)
        self.assertEqual(self.run_action('fact',q,explicit=True)['notes'],q)
        self.assertNotIn('notes',update('','展示会の会場は京都に決定したら',False,True))
        self.assertNotIn('notes',update('','暗証番号は1234',True,True))
    def test_files(self):
        with self.assertRaises(ValueError):self.run_action('files','見積')
        self.save(searchFolder=str(self.folder))
        (self.folder/'見積書.txt').write_text('PRIVATE',encoding='utf8')
        self.assertEqual(self.run_action('files','見積')['answer'],'見積書.txt')
    def test_queued_web_action_rechecks_switch_after_registering(self):
        enabled=self.history.preferences()
        with patch.object(self.history,'preferences',side_effect=[enabled,{**enabled,'web':False}]), \
             patch('core.web_search.respond') as respond:
            with self.assertRaisesRegex(ValueError,'オフ'):self.run_action('web','東京駅の開業年')
            respond.assert_not_called()

    def test_web(self):
        with patch('core.web_search.respond') as respond:
            respond.return_value=[('web','a'),('web','b')]
            self.assertEqual(self.run_action('web','京都の天気')['answer'],'ab')
            self.assertEqual(respond.call_args.args[2],'京都の天気')
            self.assertEqual(respond.call_args.args[4]['notes'],'')
            prefs=self.history.preferences()
            prefs.update(web=False)
            self.history.save(prefs)
            with self.assertRaises(ValueError):self.run_action('web','京都の天気')
            self.assertEqual(respond.call_count,1)
    def test_render_finishes_during_progress_read(self):
        from optional.creation.service import Task
        task=Task('image')
        path=self.folder/'progress.log'
        path.write_bytes(b'sampling started')
        task.observe(path)
        original=Path.open
        def finish(p,*args,**kwargs):
            handle=original(p,*args,**kwargs)
            task.progress=None
            return handle
        with patch.object(Path,'open',finish):
            self.assertIn('描画中',task.details())
        self.assertEqual(task.details(),task.status)

    def test_scene(self):
        from optional.creation.service import revise_scene
        base='A black-haired woman with black hair in the night, black dress'
        red=revise_scene(base,'髪の色を赤に変えて。',None,None)
        self.assertEqual(red,'A red-haired woman with red hair in the night, black dress')
        self.assertTrue(revise_scene(red,'もう少し明るくして',None,None).startswith(red))
    def test_picture_permission(self):
        self.target.remote=True
        with self.assertRaisesRegex(ValueError,'送信先'):
            self.run_action('describe','この絵を参考に',images=['image'])
    def test_playback(self):
        db=self.history
        n=db.add('a','質問','長い答え',True)
        db.playback('a',n,'interrupted','長い',120)
        with self.assertRaises(ValueError):db.playback('a',n,'complete','別の答え',0,True)
        db.playback('a',n,'complete','長い答え',0,True)
        self.assertNotIn('delivery',db.rows('a')[-1])
