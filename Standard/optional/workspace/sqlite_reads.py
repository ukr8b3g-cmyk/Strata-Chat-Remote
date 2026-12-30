"""One idle, read-only handle per database while the desktop server is alive."""
from contextlib import contextmanager
import sqlite3
import threading

_lock=threading.Lock()
_idle={}

@contextmanager
def read_session(folder):
    paths=[folder/name for name in ('chat.sqlite3','memory.sqlite3')]
    with _lock:
        if any(p in _idle for p in paths):
            raise RuntimeError('Database readers already active')
        for p in paths:_idle[p]=None
    try:
        yield
    finally:
        with _lock:
            for p in paths:
                db=_idle.pop(p)
                if db is not None:db.close()

@contextmanager
def reader(path,*,memory=False):
    # Borrow exclusively. Concurrent requests open their own handle and never
    # wait on a slow query in another thread. Never cache results or secrets.
    with _lock:
        db=_idle.get(path)
        if db is not None:_idle[path]=None
    reusable=False
    try:
        if db is None:
            if memory and not path.exists():
                yield None
                return
            db=sqlite3.connect(path.absolute().as_uri()+'?mode=ro',uri=True,
                               timeout=.025 if memory else 10,check_same_thread=False)
            if memory:db.row_factory=sqlite3.Row
        if memory:db.execute('BEGIN')
        yield db
        if db.in_transaction:db.rollback()
        reusable=True
    finally:
        if db is not None:
            with _lock:
                if reusable and path in _idle and _idle[path] is None:
                    _idle[path]=db
                else:
                    db.close()
