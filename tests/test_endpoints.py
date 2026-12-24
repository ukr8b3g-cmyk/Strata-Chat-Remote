"""Check per-server secrets and failed switches using temporary data and a loopback fixture."""
import json
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
from http.server import BaseHTTPRequestHandler
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app


class ServerHandler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        self.server.payload = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b'data: [DONE]\n\n')

    def do_GET(self):
        auth = self.headers.get('Authorization')
        self.server.received.append(auth)
        if auth == 'Bearer invalid':
            self.send_error(401)
            return
        self.send_response(200)
        self.end_headers()
        if self.path == '/v1/models':
            data = dict(data=[dict(id='compact')])
        else:
            data = dict(models=[dict(type='embedding',key='skip'), dict(type='llm',key='qwen3.5-4b'),
                                dict(type='llm',key='qwen3.5-2b',loaded_instances=[
                                    dict(id='qwen3.5-2b',config=dict(context_length=8192))])])
        self.wfile.write(json.dumps(data).encode())


class Endpoints(unittest.TestCase):
    def test_separation(self):
        old = app.DATA
        self.addCleanup(self.restore, old)
        real_connect=app.lm_connect
        def local_fixture(host,port,key):
            return real_connect('127.0.0.1',port,key)
        with patch.object(app,'lm_connect',local_fixture), tempfile.TemporaryDirectory(dir=Path(__file__).parent) as tmp, app.Server(('127.0.0.1',0),ServerHandler) as srv:
            app.DATA = Path(tmp)
            app.init()
            srv.received = []
            def check(name, key='', save=True):
                host='192.168.1.20' if name=='lm-lan' else '127.0.0.1'
                return app.verify(dict(endpoint=name,host=host,port=srv.server_port,key=key,save=save))
            threading.Thread(target=srv.serve_forever,daemon=True).start()
            try:
                self.assertEqual(app.active_endpoint(),'strata')
                check('strata','mock-strata')
                self.assertEqual(check('lm-local',save=False)['models'],['qwen3.5-4b','qwen3.5-2b'])
                self.assertEqual(app.active_endpoint(),'strata')
                self.assertEqual(check('lm-local','mock-first')['contexts'],{'qwen3.5-2b':8192})
                with self.assertRaisesRegex(ValueError,'401'):
                    check('lm-lan','invalid')
                self.assertEqual(app.active_endpoint(),'lm-local')
                self.assertNotIn('leftLocal',check('lm-lan','mock-second',save=False))
                self.assertTrue(check('lm-lan','mock-second')['leftLocal'])
                self.assertNotIn('leftLocal',check('lm-local'))
                check('strata')
                app.dispatch('/forget',{'endpoint':'lm-local'})
                check('lm-local')
                check('lm-lan')
                self.assertEqual(srv.received,['Bearer mock-strata',None,'Bearer mock-first','Bearer invalid','Bearer mock-second',
                                                'Bearer mock-second','Bearer mock-first','Bearer mock-strata',None,'Bearer mock-second'])
                app.verify(dict(endpoint='lm-lan',host='192.168.1.21',port=srv.server_port))
                self.assertIsNone(srv.received[-1])
                self.assertEqual(app.profiles()['lm-lan']['host'],'192.168.1.20')
                self.assertNotIn('mock-',json.dumps(app.profiles()))
                for name,ip in [('lm-local','192.168.1.20'),('lm-lan','127.0.0.1'),('lm-lan','8.8.8.8')]:
                    with self.assertRaises(ValueError):app.verify(dict(endpoint=name,host=ip,save=True))
                self.assertNotIn(b'mock-', (app.DATA/'chat.sqlite3').read_bytes())
                old_config=app.config()
                self.assertEqual(app.endpoint('strata-local'),('127.0.0.1',47831,''))
                with self.assertRaisesRegex(ValueError,'401'):
                    check('strata-local','invalid')
                self.assertEqual(app.active_endpoint(),'lm-lan')
                self.assertFalse(check('strata-local','mock-local')['paired'])
                self.assertEqual(app.active_endpoint(),'strata-local')
                self.assertEqual(app.config(),old_config)
                app.generate(dict(job='test-local',model='compact',messages=[dict(role='user',content='test')],
                                  temperature=.5,top_p=.9,max_tokens=30,reasoning_effort='none'),lambda e:None)
                self.assertEqual(srv.received[-1],'Bearer mock-local')
                check('strata',save=False)
                self.assertEqual(srv.received[-1],'Bearer mock-strata')
                with self.assertRaises(ValueError):
                    app.verify(dict(endpoint='strata-local',host='192.168.1.20',save=True))
                app.dispatch('/forget',dict(endpoint='strata-local'))
                self.assertFalse(app.profiles()['strata-local']['hasKey'])
                self.assertEqual(app.config(),old_config)
                check('lm-lan')
                with self.assertRaisesRegex(ValueError,'接続先が変わり'):
                    app.generate(dict(job='stale',endpoint='lm-local'),lambda x:None)
                with self.assertRaisesRegex(ValueError,'選択したモデル'):
                    app.generate(dict(job='gone',endpoint='lm-lan',model='missing'),lambda x:None)
                args = dict(job='sampling',model='qwen3.5-2b',messages=[dict(role='user',content='test')],
                            temperature=0.1,top_p=1,top_k=50,repeat_penalty=1.1,max_tokens=0,reasoning_effort='none')
                app.generate(args,lambda x:None)
                self.assertEqual([srv.payload[k] for k in ('temperature','top_p','top_k','repeat_penalty')],[0.1,1,50,1.1])
                with self.assertRaisesRegex(ValueError,'ペナルティ'):
                    app.generate(dict(args,repeat_penalty=True),lambda x:None)
                del args['repeat_penalty']
                app.generate(dict(args,temperature=0.7,top_p=0.9,top_k=0),lambda x:None)
                for key in ('top_k','repeat_penalty','max_tokens'):
                    self.assertNotIn(key,srv.payload)
                self.assertFalse(app.active)
            finally:
                srv.shutdown()

    @staticmethod
    def restore(old):
        app.DATA=old
        app.voice_bank.configure(app.DATA)


if __name__ == '__main__':
    unittest.main()
