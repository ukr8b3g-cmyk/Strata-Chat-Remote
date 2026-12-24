"""Continuity isolation without opening the real worker."""
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import local_tts as t


class VoiceLinks(unittest.TestCase):
    def setUp(self):
        self.proc = SimpleNamespace()
        self.run = str(uuid4())
        self.jobs = []
        for key, value in [('worker', (self.proc, None)), ('_schedule', lambda: None),
                           ('_ensure_worker', lambda backend: t.worker),
                           ('_generate_segment', self.generate)]:
            p = patch.object(t, key, value)
            p.start()
            self.addCleanup(p.stop)
        self.addCleanup(t._forget_tail, self.proc)

    def generate(self, proc, replies, request):
        self.jobs.append(request)
        return 'audio'

    def say(self, **options):
        args = dict(job=str(uuid4()), engine='cpu_balance', text='青い空です。',
                    mode='fixed', speaker='little', continuity=self.run, preceding=True)
        args.update(options)
        events = []
        t.read(args, events.append)
        self.assertTrue(events[-1]['done'])
        return args['job']

    def test_isolation(self):
        for change in [dict(continuity=str(uuid4())),dict(speaker='kei'),dict(seed=45),
                       dict(mode='direct'),dict(preview=True),dict(ack_pause=True),
                       dict(engine='cpu_fast'),dict(style='quiet'),
                       dict(delivery='cheerful'),dict(acting_event='chuckle'),dict(preceding=False),
                       dict(continuity=None),dict(continuity='invalid')]:
            with self.subTest(change=change):
                self.say(preceding=False)
                self.say(**change)
                self.assertNotIn('preceding_audio',self.jobs[-1])

    def test_turn_and_stop(self):
        prev=self.say()
        self.assertNotIn('preceding_audio',self.jobs[-1])
        new=self.say()
        self.assertEqual(self.jobs[-1]['preceding_audio'],('青い空です。','audio'))
        t.stop(prev)
        self.assertIsNotNone(self.proc.tail)
        t.stop(new)
        self.assertIsNone(self.proc.tail)
        self.say()
        self.assertNotIn('preceding_audio',self.jobs[-1])
        with patch.object(t,'conversation_until'),patch.object(t,'last_activity'):
            t.conversation(False)
        self.assertIsNone(self.proc.tail)

    def test_prime_reuse(self):
        self.proc.link_engine=True
        self.assertFalse(t.prime_history(self.run))
        self.say(preceding=False)
        self.assertFalse(t.prime_history(str(uuid4())))
        self.assertTrue(t.prime_history(self.run))
        self.assertFalse(t.prime_history(self.run))
        self.say()
        self.assertIn('encoded_history',self.jobs[-1])
        self.assertIsNone(self.proc.link_history)
        self.assertTrue(t.prime_history(self.run))
        self.say(speaker='kei')
        self.assertNotIn('encoded_history',self.jobs[-1])

    def test_stop_during_prime(self):
        self.proc.link_engine=True
        uid=self.say()
        def stop_during(*args):
            t.stop(uid)
            return 'old'
        with patch.object(t,'_generate_segment',stop_during):
            self.assertFalse(t.prime_history(self.run))
        self.assertFalse(t.warming)
        self.assertIsNone(self.proc.link_history)
        self.say()
        self.assertNotIn('preceding_audio',self.jobs[-1])

    def test_no_prime_improper_phase(self):
        self.say()
        self.assertFalse(t.prime_history(self.run))
        self.proc.link_engine=True
        with patch.object(t,'warming',True):
            self.assertFalse(t.prime_history(self.run))
        with patch.object(t,'active',{'other':object()}):
            self.assertFalse(t.prime_history(self.run))
        with patch.object(t,'TAIL_SECONDS',0):
            self.assertFalse(t.prime_history(self.run))
        with patch.object(t,'_generate_segment',side_effect=ValueError('unavailable')):
            self.assertFalse(t.prime_history(self.run))
        self.assertFalse(t.warming)
        self.say()
        self.assertIn('preceding_audio',self.jobs[-1])
        self.assertNotIn('encoded_history',self.jobs[-1])

    def test_expire(self):
        with patch.object(t,'TAIL_SECONDS',.04):
            self.say()
            self.proc.tail_timer.join(1)
            self.assertIsNone(self.proc.tail)

    def test_cancel_mid_render(self):
        uid=str(uuid4())
        def render(*unused):
            t.stop(uid)
            return 'late'
        self.say()
        events=[]
        with patch.object(t,'_generate_segment',render):
            t.read(dict(job=uid, text='次です。', continuity=self.run),events.append)
        self.assertFalse(events)
        self.assertIsNone(self.proc.tail)

    def test_unsupported_or_rejected_pair(self):
        import runpy
        with patch.object(sys, 'argv', ['cpu_voice.py','w768-48k','test_bin','test_model']):
            speaker = runpy.run_path(str(Path(t.__file__).with_name('cpu_voice.py')))['Speaker']()
        speaker.prepare = lambda job: None
        speaker.proc = SimpleNamespace(poll=lambda: None)
        speaker.timing = {}
        args = dict(text='本題です。', seed=42, preceding_audio=('前です。','sample'))
        speaker.can_continue = False
        with patch.object(speaker,'render',return_value=b'single') as render:
            self.assertEqual(speaker.speak(args),b'single')
            self.assertIsNone(render.call_args.kwargs['prefix'])
            self.assertFalse(speaker.timing['continued'])
        speaker.can_continue = True
        with patch.object(speaker,'render',side_effect=[RuntimeError('history rejected'),b'pcm']) as render:
            self.assertEqual(speaker.speak(dict(args,encoded_history='invalid')),b'pcm')
            self.assertEqual(render.call_count,2)
            self.assertEqual(render.call_args.kwargs['prefix'],args['preceding_audio'])
            self.assertTrue(speaker.timing['continued'])
            self.assertFalse(speaker.timing['primed'])
        with patch.object(speaker,'render',side_effect=[RuntimeError('pair too long'),b'normal']) as render:
            self.assertEqual(speaker.speak(args),b'normal')
            self.assertEqual(render.call_count,2)
            self.assertTrue(speaker.timing['prefix_fallback'])
            self.assertFalse(speaker.timing['continued'])

    def test_size(self):
        with patch.object(t,'_generate_segment',return_value='X'*1536061):
            self.say()
        self.assertIsNone(self.proc.tail)


class WorkerProtocol(unittest.TestCase):
    def test_distribution_prime_backend(self):
        import io, json
        from queue import Queue
        proc = SimpleNamespace(cpu_voice=True, stdin=io.StringIO(), identity=('cpu_balance',Path('models'),None))
        replies = Queue()
        for backend, expected in [('cpu_balance','data'),('cpu_fast',None)]:
            replies.put(json.dumps(dict(ok=True,engine=backend,history='data')))
            self.assertEqual(t._generate_segment(proc,replies,dict(prime='wav')),expected)
