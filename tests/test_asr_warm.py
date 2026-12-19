"""Preloading must not displace an in-use engine or disable on-demand recognition."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch, Mock

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import app
import media
import haas_gguf as h


class Preload(unittest.TestCase):
    def setUp(self):
        for name in ("model", "haas_model", "gguf_model", "speech_idle"):
            self.enterContext(patch.object(media, name, None))
        self.ready = self.enterContext(patch.object(media.components, "ready", return_value=True))
        self.enterContext(patch.object(sys, "path", sys.path.copy()))
        self.enterContext(patch.dict(sys.modules, {"av": Mock(), "numpy": Mock()}))
        self.load = self.enterContext(patch.object(h, "Recognizer"))
        self.schedule = self.enterContext(patch.object(media, "_schedule_release"))
        self.resources = self.enterContext(patch.object(app, "resources", return_value={"free": 2500}))

    def warm(self, engine):
        return app.dispatch("/asr-warm", {"engine": engine})["ready"]

    def test_invalid_or_busy(self):
        for arg in (None, [], "whisper", "haas", "bogus"):
            self.assertFalse(self.warm(arg))
        with media.speech_lock:
            self.assertFalse(self.warm("haas15_q8"))
        self.load.assert_not_called()
        self.schedule.assert_not_called()

    def test_missing_or_installing(self):
        with media.components.LOCK:
            self.assertFalse(self.warm(h.DEFAULT))
        self.ready.return_value = False
        self.assertFalse(self.warm("haas15_q8"))
        self.assertFalse(self.warm(h.GPU))
        self.load.assert_not_called()
        self.schedule.assert_not_called()

    def test_cpu_does_not_probe_gpu(self):
        self.assertTrue(self.warm("haas15_q8"))
        self.load.assert_called_once_with("haas15_q8")
        self.resources.assert_not_called()

    def test_gpu_low_memory_only_skips_preload(self):
        self.resources.return_value={"free": 600}
        self.assertFalse(self.warm(h.GPU))
        self.load.assert_not_called()
        self.load.return_value.run.return_value="ok"
        with patch.object(media,"decode_audio",return_value=[1.0]):
            self.assertEqual(media.transcribe(b"dummy",h.GPU),"ok")
        self.load.assert_called_once_with(h.GPU)

    def test_only_last_piece_is_checked_for_hesitation(self):
        recog = self.load.return_value
        recog.run.side_effect = ['first', 'second', 'raw tail']
        turn = {}
        with patch.object(media, 'decode_audio', return_value=[1.0]), patch.object(h, 'chunks', return_value=iter(['a','b'])):
            self.assertEqual(media.transcribe(b'dummy', h.DEFAULT, 'intended', turn=turn), 'firstsecond')
        self.assertEqual(turn, {'tail': 'raw tail'})
        self.assertEqual([entry.args[:2] for entry in recog.run.call_args_list],
                         [('a','intended'), ('b','intended'), ('b','verbatim')])

    def test_old_timer_cannot_drop_a_renewed_model(self):
        timer = media.speech_idle = Mock()
        recognizer = media.gguf_model = Mock()
        media._release_recognizer()
        recognizer.close.assert_not_called()
        media._release_recognizer(force=True)
        timer.cancel.assert_called_once()
        recognizer.close.assert_called_once()
        self.assertIsNone(media.gguf_model)
        self.assertIsNone(media.speech_idle)

    def test_failure_then_retry(self):
        self.load.side_effect=[h.GPUError("test"),Mock(engine=h.GPU)]
        self.assertFalse(self.warm(h.GPU))
        self.assertTrue(self.warm(h.GPU))
        self.assertTrue(self.warm(h.GPU))
        self.assertFalse(self.warm(h.DEFAULT))
        self.assertEqual(self.load.call_count,2)
        self.assertEqual(self.schedule.call_count,2)
        self.assertEqual(self.resources.call_count,2)
