"""Independent of installed models, user history and live network."""
import json, tempfile, sys, unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import app, recall, memory_task

class Proactive(unittest.TestCase):
    def setUp(self):
        d=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(app,'DATA',d))
        self.enterContext(patch.object(app.eco.service,'enabled',True))
        self.endpoint=self.enterContext(patch.object(app,'active_endpoint',return_value='lm-local'))
        self.enterContext(patch.object(app,'endpoint',return_value=('127.0.0.1',1234,'')))
        self.info=dict(instances={'inst':'selected'},reasoning={},host='127.0.0.1',port=1234)
        self.verify=self.enterContext(patch.object(app,'lm_verify',return_value=(self.info,'')))
        self.client=Mock()
        self.client.getresponse.return_value.status=200
        self.connector=self.enterContext(patch.object(app,'lm_connect',return_value=(self.client,{})))
        self.write=self.enterContext(patch.object(app,'lm_post',side_effect=AssertionError('no model operations')))
        self.data=dict(model='selected',endpoint='lm-local',ticket='one',question='映画の話をしよう',answer='海辺の映画ですね。',spec=dict(mode='manual',speaker='little',endpoint='lm-local'))
        for who,body in [('little','映画はピアノが好きです'),('miu','映画はギターが好きです'),('*','映画ではハープが好きです')]:
            recall.dispatch(d,dict(action='save',category='好み',body=body,scope=who))
        self.say('波の音とピアノ、よく似合いますね。')
    def say(self,line):
        self.client.getresponse.return_value.read.return_value=json.dumps(dict(choices=[dict(message=dict(content=line))])).encode()
    def run_once(self,**extra):
        return app.dispatch('/eco-aside',dict(self.data,**extra))
    def body(self):
        return json.loads(self.client.request.call_args.args[2])
    def test_memory(self):
        previous=recall._seen.copy()
        self.assertEqual(self.run_once()['memory'],1)
        self.assertEqual(recall._seen,previous)
        self.assertEqual(self.body()['model'],'inst')
        self.assertNotIn('tools',self.body())
        user=self.body()['messages'][1]['content']
        self.assertIn('ピアノ',user)
        self.assertNotIn('ギター',user)
        self.assertNotIn('ハープ',user)
        for s in [None,{'mode':'off'},{'private':True},{'reset':True},{'share':'individual','speaker':'other'}]:
            spec=dict(self.data['spec'],**s) if s else None
            self.assertEqual(self.run_once(spec=spec)['memory'],0)
    def test_remote(self):
        self.endpoint.return_value='lm-lan'
        spec=dict(self.data['spec'],endpoint='lm-lan')
        for opt in (False,True):
            self.assertEqual(self.run_once(endpoint='lm-lan',spec=dict(spec,remote=opt))['memory'],int(opt))
    def test_no_wake(self):
        for instances in [{},{'id':'other'},{'a':'selected','b':'selected'}]:
            self.info.update(instances=instances)
            self.assertFalse(self.run_once().get('line'))
        self.connector.assert_not_called()
        self.write.assert_not_called()
        self.assertFalse(self.run_once(endpoint='strata'))
        with patch.object(app.eco.service,'enabled',False):self.assertFalse(self.run_once())
        with patch.object(app,'active',{'user':True}):self.assertFalse(self.run_once().get('line'))
        with app.model_lock:self.assertFalse(self.run_once().get('line'))
        self.client.request.assert_not_called()
    def test_cancel(self):
        def interrupt(*args):
            app.dispatch('/eco-aside-stop',dict(ticket='someone-else'))
            self.assertFalse(memory_task.pending.is_set())
            app.dispatch('/eco-aside-stop',dict(ticket='one'))
            return self.info,''
        self.verify.side_effect=interrupt
        self.assertFalse(self.run_once())
        self.connector.assert_not_called()
        self.assertIsNone(memory_task.pending)
    def test_unsafe_or_duplicate(self):
        for q in ('秘密鍵を教えて','住所を教えて','これは覚えないで'):
            self.assertFalse(self.run_once(question=q))
        self.client.request.assert_not_called()
        for line in ['はい、承知しました。','海辺の映画ですね。','{"tool":"x"}','次は何にしますか？','https://example.com','']:
            self.say(line)
            self.assertFalse(self.run_once().get('line'))
    def test_gpu_telemetry(self):
        with patch.object(app.subprocess,'run') as run:
            for usage in ['33','N/A']:
                run.return_value.stdout=('8192, 5200, '+usage).encode()
                data=app.resources()
                self.assertEqual(data['free'],5200)
                self.assertEqual(data.get('gpuUsage'),33 if usage=='33' else None)
