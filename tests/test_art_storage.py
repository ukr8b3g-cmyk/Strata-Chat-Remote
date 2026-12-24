import base64
import copy
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch, Mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import app
import art_engine
import art_storage as store


class Storage(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        p = patch.object(app, 'DATA', self.root)
        p.start()
        self.addCleanup(p.stop)
        app.init()
        self.url = 'data:image/webp;base64,' + base64.b64encode((ROOT/'docs/images/stamps/hello.webp').read_bytes()).decode()
        self.m = dict(role='assistant', content='画像', art=dict(keepDays=7), images=[dict(id='img',url=self.url)])
        self.chat = dict(id='test',title='test',messages=[self.m])
        self.now = 1800000000000

    def save(self):
        with patch.object(store, 'clock', return_value=self.now):
            return app.dispatch('/save', dict(chat=self.chat))['refs']

    def export(self, auto=True):
        return Path(app.dispatch('/art-export',dict(id='img',auto=auto,folder=str(self.root),format='webp',quality=80,
                                                   digest=self.m['images'][0]['digest']))['path'])

    def sweep(self, days):
        with app.db() as c:
            return store.purge(c,self.now+store.DAY*days)

    def test_expiration(self):
        self.save()
        auto, manual = self.export(), self.export(False)
        self.assertEqual(self.sweep(6),[])
        self.assertTrue(auto.exists())
        self.assertEqual(self.sweep(7),['img'])
        self.assertFalse(auto.exists())
        self.assertTrue(manual.exists())
        self.assertEqual(self.sweep(8),[])
        with app.db() as c:
            self.assertFalse(c.execute('SELECT * FROM pictures').fetchall())
            self.assertNotIn('images',json.loads(c.execute('SELECT data FROM chats').fetchone()[0])['messages'][0])

    def test_star(self):
        self.save()
        auto=self.export()
        self.m['art']['favorite']=True
        self.save()
        self.assertEqual(self.sweep(30),[])
        self.assertTrue(auto.exists())
        self.m['art']['favorite']=False
        self.save()
        self.assertEqual(self.sweep(30),['img'])
        self.assertFalse(auto.exists())

    def test_manual_change(self):
        self.save()
        auto=self.export()
        auto.write_bytes(b'edited')
        self.sweep(365)
        self.assertEqual(auto.read_bytes(),b'edited')

    def test_session_and_favorite(self):
        self.m['art']['keepDays']=0
        session=copy.deepcopy(self.m)
        self.assertEqual(self.save(),{})
        with app.db() as c:
            self.assertFalse(c.execute('SELECT * FROM pictures').fetchall())
            self.assertNotIn('images',json.loads(c.execute('SELECT data FROM chats').fetchone()[0])['messages'][0])
        self.chat['messages']=[session]
        session['art']['favorite']=True
        self.assertIn('img',self.save())
        self.assertEqual(self.sweep(365),[])

    def test_protect_shared(self):
        digest=self.save()['img']
        app.dispatch('/save',dict(chat=dict(id='other',messages=[dict(role='user',content='',images=[dict(id='other',digest=digest)])])))
        self.assertEqual(self.sweep(60),['img'])
        with app.db() as c:
            self.assertEqual(app.picture(c,digest),self.url)

    def test_forever(self):
        self.m['art']['keepDays']=-1
        self.save()
        path=self.export()
        self.assertEqual(self.sweep(9999),[])
        self.assertTrue(path.exists())

    def test_days(self):
        for d in [7,30,60,365]:
            self.m['art']['keepDays']=d
            self.m['images']=[dict(id='img',url=self.url)]
            self.save()
            self.assertEqual(self.sweep(d-1),[])
            self.assertEqual(self.sweep(d),['img'])

    def test_restore(self):
        self.m['stamp']='hello'
        self.save()
        backup=app.dispatch('/backup',{})
        copy_art=backup['chats'][0]['messages'][0]['art']
        copy_art['path']=str(self.root/'manual.txt')
        copy_art['expiresAt']=1
        file=self.root/'manual.txt'
        file.write_text('do not delete')
        with patch.object(store,'clock',return_value=self.now):
            restored=app.dispatch('/restore',backup)['chats'][0]['messages'][0]
        self.assertEqual(restored['stamp'],'hello')
        self.assertNotEqual(restored['images'][0]['id'],'img')
        self.assertEqual(len(self.sweep(7)),2)
        self.assertTrue(file.exists())

    def test_protect_replaced(self):
        self.save()
        path=self.export()
        new=self.root/'new'
        new.write_bytes(path.read_bytes())
        new.replace(path)
        self.sweep(30)
        self.assertTrue(path.exists())

    def test_busy_gpu(self):
        with patch.object(art_engine.subprocess,'run') as run:
            for sample, label in [(b'4095, 0','VRAM'),(b'8192, 80','高負荷'),(b'8192, 5','')]:
                run.return_value=Mock(stdout=sample)
                warning=art_engine.gpu_warning(retries=0)
                if label:
                    self.assertIn(label,warning)
                else:
                    self.assertEqual(warning,'')


if __name__=='__main__':
    unittest.main()
