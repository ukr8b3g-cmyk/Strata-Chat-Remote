import tempfile,unittest
from pathlib import Path
from unittest.mock import Mock,call,patch
from types import SimpleNamespace
from core import notebook,desktop_tools
from core.history import History
from core.study import choices,prepare_adapter

class Unified(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir=Path(tmp.name)
        self.h=History(self.dir)
    def op(self,action,**kw):
        return notebook.dispatch(self.h,'endpoint A',dict(action=action,**kw))
    def test_older_history_is_local_and_the_search_does_not_change_context(self):
        rows=[[f'発言{i}',('該当 ＡｂＣ' if i<12 else '続き')+str(i),None,None,None,'2026-12-20 01:02:03']for i in range(95)]
        self.op('restore',data={'format':'standard.chats.1','books':[{'title':'長い会話','pairs':rows}]})
        scope=notebook.active(self.h,'endpoint A')
        active=self.h.rows(scope)
        self.assertEqual((len(active),active[0]['content']),(160,'発言15'))
        index=self.op('index')
        old=index['books'][0]
        self.assertNotIn('rows',index)
        self.assertIn('earlier',old)
        self.assertEqual(self.op('page',id=old['id'],before=old['earlier'])['turns'][0]['question'],'発言14')
        hit=self.op('index',query='aBc')['books']
        self.assertEqual(len(hit),1)
        self.assertIn('AbC',hit[0]['match'])
        a=self.op('page',id=old['id'],query='該当')
        self.h.add(scope,'追加の発話','後から入った該当発話')
        b=self.op('page',id=old['id'],query='該当',before=a['before'])
        self.assertIsNone(b['before'])
        self.assertEqual([t['question'] for t in a['turns']+b['turns']],['発言'+str(i) for i in range(11,-1,-1)])
        with self.assertRaises(ValueError):self.op('page',id=old['id'],before=-1)
        with self.assertRaises(ValueError):notebook.dispatch(self.h,'endpoint B',dict(action='page',id=old['id']))
        self.op('new')
        prior=notebook.active(self.h,'endpoint A')
        t=a['turns'][0]
        self.assertTrue(self.op('page',id=old['id'])['turns'])
        self.assertEqual(prior,notebook.active(self.h,'endpoint A'))
        for book in (notebook.ref(prior),notebook.ref('endpoint B')):
            with self.assertRaises(ValueError):self.op('branch',id=book,turn=t['turn'])
        branch=self.op('branch',id=old['id'],turn=t['turn'])
        self.assertEqual(len(branch['rows']),22)
        self.assertEqual(len(self.h.rows(scope)),160)
        self.assertEqual(len(self.op('export')['books'][1]['pairs']),96)

    def test_branch_and_backup(self):
        a=self.h.add('endpoint A','犬','茶色')
        b=self.h.add('endpoint A','猫','黒')
        row=self.op('branch',turn=b)
        self.assertEqual(len(row['rows']),2)
        self.assertEqual(len(self.h.rows('endpoint A')),4)
        self.assertEqual(self.op('list',query='黒')['books'][0]['title'],'犬')
        self.assertEqual(notebook.active(self.h,'endpoint B'),'endpoint B')
        backup=self.op('export')
        self.op('restore',data=backup)
        self.assertEqual(len(self.op('list')['books']),4)
        with self.assertRaises(ValueError):self.op('append',id=row['id'],pairs=[['a','b']])
        with self.assertRaises(ValueError):self.op('restore',data={**backup,'books':backup['books']+[dict(title='',pairs=[])]})
        self.assertEqual(len(self.op('list')['books']),4)
    def test_notes(self):
        out=notebook.notes(self.h,{})
        data=notebook.notes(self.h,dict(previous=out['previous'],items=[dict(text='古い',until='2001-01-01'),dict(text='今',pin=True,category='予定')]))
        self.assertTrue(data['items'][1]['pin'])
        self.assertEqual(self.h.preferences()['tuning']['notes'],'今')
        self.h.save(self.h.preferences())
        self.assertEqual(len(notebook.notes(self.h,{})['items']),2)
        with self.assertRaises(ValueError):notebook.notes(self.h,dict(previous='stale',items=[]))
    def test_images(self):
        self.op('image',key='a')
        self.op('image',key='a')
        self.assertEqual(self.op('images')['keys'],['a'])
        self.op('new')
        self.assertEqual(self.op('images')['keys'],[])
        self.h.clear('endpoint A')
        self.assertIsNone(self.h.get('media:endpoint A'))
    def test_components(self):
        server=SimpleNamespace(session=SimpleNamespace(workspace=SimpleNamespace(folder=self.dir)))
        r=desktop_tools.dispatch(server,dict(save=True,flash='off',cache='cpu'))
        self.assertEqual(r['prefs']['cache'],'cpu')
        self.assertEqual(desktop_tools.preferences(self.dir),r['prefs'])
        with self.assertRaises(ValueError):desktop_tools.dispatch(server,dict(save=True,flash='off',cache='cpu',adapter='../unsafe'))
    def desktop(self):
        return SimpleNamespace(desktop=True,session=SimpleNamespace(workspace=SimpleNamespace(folder=self.dir)))
    def test_desktop_observes_current_shortcut_and_tray(self):
        server=self.desktop()
        server.tray=Mock()
        server.tray.poll.return_value=1
        file=self.dir/'desktop-tools.json'
        file.write_text('{"tray":true,"startup":true,"cache":"cpu"}')
        with patch.object(desktop_tools,'startup',return_value='off') as shortcut:
            prefs=desktop_tools.dispatch(server,{})
        shortcut.assert_called_once_with()
        self.assertEqual(prefs['startupState'],'off')
        self.assertEqual(prefs['prefs'],dict(startup=False,tray=False,cache='cpu'))
        self.assertTrue(desktop_tools.preferences(self.dir)['startup']) # inspection only
        file.write_text('null')
        self.assertEqual(desktop_tools.preferences(self.dir),{})
    def test_desktop_protects_other_installations_and_concurrent_saves(self):
        server=self.desktop()
        data=dict(save=True,flash='on',cache='auto',startup=True,tray=True)
        for current,seen in [('on','off'),('other','other'),('unknown','unknown')]:
            with patch.object(desktop_tools,'startup',return_value=current) as shortcut,patch.object(desktop_tools,'tray') as show:
                with self.assertRaises(ValueError):
                    desktop_tools.dispatch(server,dict(data,startupSeen=seen))
                shortcut.assert_called_once_with()
                show.assert_not_called()
        with patch.object(desktop_tools,'startup',return_value='off') as shortcut,patch.object(desktop_tools,'tray') as show:
            with self.assertRaises(ValueError):desktop_tools.dispatch(server,dict(data,traySeen=True))
            shortcut.assert_called_once_with()
            show.assert_not_called()
        self.assertEqual(desktop_tools.preferences(self.dir),{})
    def test_desktop_partial_save_preserves_shortcut_and_invalid_shortcut_rolls_back_tray(self):
        server=self.desktop()
        data=dict(save=True,flash='on',cache='auto')
        with patch.object(desktop_tools,'startup',return_value='on') as shortcut:
            self.assertTrue(desktop_tools.dispatch(server,data)['prefs']['startup'])
            shortcut.assert_called_once_with()
        with patch.object(desktop_tools,'startup',side_effect=['off',ValueError('cannot register')]) as shortcut,\
             patch.object(desktop_tools,'tray') as show,patch.object(desktop_tools,'stop_tray') as stop:
            with self.assertRaises(ValueError):
                desktop_tools.dispatch(server,dict(data,tray=True,startup=True,startupSeen='off'))
            self.assertEqual(shortcut.call_args_list,[call(),call(True)])
            show.assert_called_once_with(server)
            stop.assert_called_once_with(server)
        self.assertFalse(desktop_tools.preferences(self.dir)['tray'])
    def test_wrong_training_base(self):
        folder=self.dir/'training/run/adapters'
        folder.mkdir(parents=True)
        (folder/'sft.gguf').write_bytes(b'fixture')
        (folder/'sft.json').write_text('{"base":"another"}')
        with self.assertRaises(ValueError):prepare_adapter(self.dir,None,'model',choices(self.dir)[0],None)
