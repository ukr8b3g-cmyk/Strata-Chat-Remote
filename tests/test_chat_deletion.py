"""Exercise the desktop API against disposable chat and memory databases."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app
import recall


class ChatDeletion(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.addCleanup(app.voice_bank.configure, app.DATA)
        self.enterContext(patch.object(app, 'DATA', self.root))
        self.addCleanup(recall._undo.pop, self.root, None)
        app.init()
        for cid, refs in [('a', ['private', 'shared']), ('b', ['shared']), ('c', [])]:
            chat = dict(id=cid, messages=[dict(images=[dict(digest=x) for x in refs])])
            app.dispatch('/save', dict(chat=chat))
        with app.db() as db:
            db.executemany('INSERT INTO pictures VALUES(?,?)', [('private', '1'), ('shared', '2')])

    def seed(self):
        for cid, body, scope in [('a', '私の趣味は油絵です。', 'solo'), ('a', '私は猫が好きです。', '*'),
                                 ('b', '私は犬が好きです。', '*'), ('c', '私は映画が好きです。', 'solo')]:
            result = app.dispatch('/memory', dict(action='auto', items=[dict(chat=cid, body=body, scope=scope)]))
            self.assertEqual(len(result['items']), 1)
        for body, pinned in [('手動', False), ('固定', True)]:
            app.dispatch('/memory', dict(action='save', chat='a', body=body, pinned=pinned))
        with recall.connection(self.root, True) as db:
            db.execute("UPDATE memories SET origin='auto' WHERE body='固定'")

    def state(self):
        with app.db() as db:
            ids = {x[0] for x in db.execute('SELECT id FROM chats')}
            pictures = {x[0] for x in db.execute('SELECT digest FROM pictures')}
        rows = app.dispatch('/memory', dict(action='list'))['items']
        return ids, pictures, {r['body']: r['chat'] for r in rows}

    def test_locked_then_reopen_retry_and_duplicate(self):
        self.seed()
        original = self.state()
        undo = recall._undo[self.root]
        with closing(sqlite3.connect(self.root/'memory.sqlite3')) as lock:
            lock.execute('BEGIN IMMEDIATE')
            with self.assertRaisesRegex(sqlite3.OperationalError, 'locked'):
                app.dispatch('/delete', dict(id='a'))
            self.assertEqual(self.state(), original)
            self.assertEqual(recall._undo[self.root], undo)
        # Reinitialize with no surviving undo or open handles.
        recall._undo.pop(self.root)
        app.init()
        self.assertEqual(self.state(), original)
        for _ in range(2):
            self.assertEqual(app.dispatch('/delete', dict(id='a')), {})
            self.assertEqual(self.state(), ({'b', 'c'}, {'shared'},
                {'手動': None, '固定': None, '私は犬が好きです。': 'b', '私は映画が好きです。': 'c'}))
        with recall.connection(self.root) as db:
            self.assertEqual(list(db.execute("PRAGMA foreign_key_check")), [])

    def test_memory_failure_rolls_back_batch_and_keeps_undo(self):
        self.seed()
        original = self.state()
        with recall.connection(self.root, True) as db:
            db.execute("""CREATE TRIGGER fail_delete BEFORE DELETE ON memory_sources
                          WHEN OLD.chat='b' BEGIN SELECT RAISE(ABORT,'injected'); END""")
        with self.assertRaisesRegex(sqlite3.IntegrityError, 'injected'):
            app.dispatch('/delete-selected', dict(ids=['a', 'b']))
        self.assertEqual(self.state(), original)
        self.assertIn(self.root, recall._undo)
        with recall.connection(self.root, True) as db:
            db.execute('DROP TRIGGER fail_delete')
        with ThreadPoolExecutor(2) as pool:
            results = list(pool.map(lambda _: app.dispatch('/delete-selected', dict(ids=['a', 'b', 'b'])), range(2)))
        self.assertEqual(results, [{}, {}])
        self.assertEqual(self.state(), ({'c'}, set(), {'手動': None, '固定': None, '私は映画が好きです。': 'c'}))
        self.assertNotIn(self.root, recall._undo)

    def test_chat_failure_keeps_memories_and_pictures(self):
        self.seed()
        original = self.state()
        with app.db() as db:
            db.execute("""CREATE TRIGGER fail_picture BEFORE DELETE ON pictures
                          BEGIN SELECT RAISE(ABORT,'picture'); END""")
        with self.assertRaisesRegex(sqlite3.IntegrityError, 'picture'):
            app.dispatch('/delete', dict(id='a'))
        self.assertEqual(self.state(), original)

    def test_late_auto_request_cannot_recreate_deleted_source(self):
        app.dispatch('/delete', dict(id='a'))
        result = app.dispatch('/memory', dict(action='auto', items=[
            dict(chat='a', body='私は猫が好きです。'),
            dict(chat='b', body='私は犬が好きです。')]))
        self.assertEqual([x['body'] for x in result['items']], ['私は犬が好きです。'])
        self.assertEqual(self.state()[2], {'私は犬が好きです。': 'b'})

    def test_reader_blocking_commit_restores_both_databases(self):
        self.seed()
        original = self.state()
        with closing(sqlite3.connect(self.root/'memory.sqlite3')) as lock:
            lock.execute('BEGIN')
            lock.execute('SELECT id FROM memories').fetchall()
            with self.assertRaisesRegex(sqlite3.OperationalError, 'locked'):
                app.dispatch('/delete', dict(id='a'))
        self.assertEqual(self.state(), original)
        self.assertIn(self.root, recall._undo)

    def test_no_memory_database_and_invalid_batch(self):
        with self.assertRaises(ValueError):
            app.dispatch('/delete-selected', dict(ids=['a', '']))
        self.assertEqual(self.state()[0], {'a', 'b', 'c'})
        app.dispatch('/delete', dict(id='a'))
        self.assertEqual(self.state(), ({'b', 'c'}, {'shared'}, {}))
        self.assertFalse((self.root/'memory.sqlite3').exists())
