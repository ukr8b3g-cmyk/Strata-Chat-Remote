"""One optional CPU analyzer for all voices. Cache tokens only in this process."""
from collections import OrderedDict
from itertools import count
import json
from pathlib import Path
from queue import Queue, Empty
import subprocess
import sys
from threading import Event, Lock, Thread, Timer, current_thread
from time import monotonic

from core.layout import ROOT as APP_DIR
HERE = APP_DIR / 'adapters'
RUNTIME = HERE / 'reading_runtime'
MODEL = RUNTIME / 'models' / 'models' / 'models-20261217' / 'mecari_prons.bin'
DLL = RUNTIME / 'pymecari-0.4.0' / 'pymecari' / '_lib' / 'mecari_capi.dll'


def installed():
    return DLL.is_file() and (MODEL.is_file() or MODEL.with_suffix('.bin.xz').is_file())


class Analyzer:
    def __init__(self):
        self.lock = Lock()
        self.serial = Lock()
        self.ids = count()
        self.proc = self.timer = None
        self.ready = Event()
        self.retry_at = 0.
        self.cache = OrderedDict()
        self.expiry = 30
        self.hold = 0.
        self.deadline = self.wake_at = 0.

    def running(self):
        with self.lock:
            return self.proc is not None and self.proc.poll() is None

    def status(self):
        with self.lock:
            # A live child already owns the loaded model. Avoid probing the
            # installation on disk on every keystroke in the preview.
            if self.proc is not None and self.proc.poll() is None:
                return 'ready' if self.ready.is_set() else 'loading'
            if not installed():
                return 'missing'
            return 'failed' if monotonic() < self.retry_at else 'idle'

    def _arm(self, now):
        self.wake_at = self.deadline
        self.timer = Timer(max(0., self.deadline - now), self._expire, (self.proc,))
        self.timer.daemon = True
        self.timer.start()

    def _schedule(self):
        # Caller holds lock. Extend a pending timeout by moving its deadline,
        # without spawning a timer thread for every utterance and cache hit.
        if self.proc is None or self.expiry is None:
            if self.timer:
                self.timer.cancel()
                self.timer = None
            return
        now = monotonic()
        self.deadline = max(now + max(.25, self.expiry), self.hold)
        if self.timer:
            if self.wake_at <= self.deadline:
                return
            self.timer.cancel()
        self._arm(now)

    def configure(self, seconds, hold):
        with self.lock:
            self.expiry, self.hold = seconds, hold
            self._schedule()

    def _expire(self, proc):
        with self.lock:
            if self.timer is not current_thread() or proc is not self.proc:
                return
            self.timer = None
            now = monotonic()
            if now < self.deadline:
                self._arm(now)
                return
            if self.serial.locked() or not self.ready.is_set():
                self._schedule()
                return
            self._drop()

    def _drop(self, failed=False):
        proc, self.proc = self.proc, None
        self._schedule()
        self.cache.clear()
        self.ready.set()  # Wake waiters on the old generation.
        self.ready = Event()
        if failed:
            self.retry_at = monotonic() + 10
        if proc:
            try:
                if proc.poll() is None:
                    proc.kill()
                proc.wait(timeout=1)
            except (OSError, subprocess.TimeoutExpired):
                pass
            for pipe in (proc.stdin, proc.stdout):
                try:
                    pipe.close()
                except OSError:
                    pass

    def close(self):
        with self.lock:
            self._drop()

    def warm(self):
        with self.lock:
            if self.proc and self.proc.poll() is not None:
                self._drop(True)
            if self.proc:
                self._schedule()
                return self.ready
            if monotonic() < self.retry_at or not installed():
                return None
            try:
                proc = subprocess.Popen(
                    [str(Path(sys.executable).with_name('python.exe')), '-I', '-B', '-X', 'utf8',
                     str(HERE / 'mecari_worker.py')], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                    stderr=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW,
                    encoding='utf-8', text=True, bufsize=1)
            except OSError:
                self.retry_at = monotonic() + 10
                return None
            self.proc = proc
            self.replies = q = Queue()
            def pump():
                try:
                    for line in proc.stdout:
                        q.put(json.loads(line))
                except (ValueError, OSError):
                    pass
                finally:
                    q.put(None)
            def startup():
                try:
                    msg = q.get(timeout=3)
                except Empty:
                    msg = None
                with self.lock:
                    if self.proc is proc:
                        if msg == {'ready': True}:
                            self.ready.set()
                            self._schedule()
                        else:
                            self._drop(True)
            Thread(target=pump, daemon=True).start()
            Thread(target=startup, daemon=True).start()
            return self.ready

    def analyze(self, text, *, wait=False, cancel=None):
        event = self.warm()
        if event is None or not event.wait(3.1 if wait else 0):
            return None
        budget = .1 if wait else .025
        deadline = monotonic() + budget
        if not self.serial.acquire(timeout=budget):
            return None
        try:
            with self.lock:
                if self.ready is not event or cancel and cancel.is_set():
                    return None
                if text in self.cache:
                    self.cache.move_to_end(text)
                    return self.cache[text]
                proc, q, uid = self.proc, self.replies, next(self.ids)
            try:
                proc.stdin.write(json.dumps(dict(id=uid, text=text), ensure_ascii=False) + '\n')
                proc.stdin.flush()
                msg = q.get(timeout=max(0, deadline - monotonic()))
                if not isinstance(msg, dict) or msg.get('id') != uid or not isinstance(msg.get('tokens'), list):
                    raise ValueError()
                tokens = []
                last = 0
                for start, end, word, pron in msg['tokens']:
                    if (type(start) != int or type(end) != int or not last <= start < end <= len(text)
                            or text[start:end] != word or not isinstance(pron, str)):
                        raise ValueError()
                    tokens.append((start, end, pron))
                    last = end
                with self.lock:
                    if self.proc is not proc or cancel and cancel.is_set():
                        return None
                    self.cache[text] = tuple(tokens)
                    if len(self.cache) > 128:
                        self.cache.popitem(last=False)
                    return self.cache[text]
            except (OSError, ValueError, TypeError, Empty):
                with self.lock:
                    if self.proc is proc:
                        self._drop(True)
                return None
        finally:
            self.serial.release()


engine = Analyzer()
