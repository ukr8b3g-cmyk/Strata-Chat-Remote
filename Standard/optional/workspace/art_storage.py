"""Expiry applies only to generated images and their registered automatic exports."""
import hashlib
import json
import time
from pathlib import Path

STAMPS = ('hello', 'thanks', 'joy', 'wow', 'rest', 'cheer', 'warm', 'bye')
DAYS = (7, 30, 60, 365)
DAY = 86400000


def init(c):
    c.execute("""CREATE TABLE IF NOT EXISTS art_expiry(
        id TEXT PRIMARY KEY, digest TEXT NOT NULL, deadline INTEGER NOT NULL,
        favorite INTEGER NOT NULL, path TEXT, signature TEXT)""")


def clock():
    return time.time_ns() // 1000000


def discard(m, temporary=False):
    m.pop('images', None)
    m['art']['expired'] = True
    m['content'] = '画像を保存しない設定で生成しました。' if temporary else '画像の保存期間が終了しました。'


def prepare(m):
    a = m.get('art')
    if m.get('role') == 'assistant' and isinstance(a, dict) and a.get('keepDays') == 0 and not a.get('favorite'):
        discard(m, True)


def register(c, m, item, fresh):
    a = m.get('art')
    if m.get('role') != 'assistant' or not isinstance(a, dict) or a.get('keepDays') not in DAYS:
        return
    key = item['id'], item['digest']
    favorite = int(a.get('favorite') is True)
    if fresh:
        c.execute('INSERT OR IGNORE INTO art_expiry(id,digest,deadline,favorite) VALUES(?,?,?,?)',
                  (*key, clock() + int(a['keepDays']) * DAY, favorite))
    row = c.execute('SELECT deadline FROM art_expiry WHERE id=? AND digest=?', key).fetchone()
    if row:
        a['expiresAt'] = row[0]
        c.execute('UPDATE art_expiry SET favorite=? WHERE id=? AND digest=?', (favorite, *key))
    elif not favorite and a.get('expiresAt', 0) <= clock():
        # A late save from an open chat must not revive an already purged image.
        discard(m)


def signature(path):
    stat = path.stat()
    digest = hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda: f.read(65536), b''):
            digest.update(block)
    return f'{stat.st_dev}:{stat.st_ino}:{stat.st_mtime_ns}:{stat.st_size}:' + digest.hexdigest()


def track(c, args, path):
    # Only the exclusive new path returned by art_engine.export can be registered.
    if args.get('auto') is not True:
        return
    key = args.get('id'), args.get('digest')
    if c.execute('SELECT 1 FROM art_expiry WHERE id=? AND digest=? AND path IS NULL', key).fetchone():
        p = Path(path).resolve(strict=True)
        c.execute('UPDATE art_expiry SET path=?,signature=? WHERE id=? AND digest=? AND path IS NULL',
                  (str(p), signature(p), *key))


def purge(c, now=None):
    now = clock() if now is None else now
    if not c.execute('SELECT 1 FROM art_expiry WHERE deadline<=? AND favorite=0 LIMIT 1', (now,)).fetchone():
        return []
    if not c.in_transaction:
        c.execute('BEGIN IMMEDIATE')
    due = {i: (digest, path, sig) for i, digest, path, sig in c.execute(
        'SELECT id,digest,path,signature FROM art_expiry WHERE deadline<=? AND favorite=0', (now,))}
    changes = []
    for cid, raw in c.execute("SELECT id,data FROM chats WHERE instr(data,'\"keepDays\"')>0"):
        chat = json.loads(raw)
        for m in chat['messages']:
            if not m.get('art') or m.get('role') != 'assistant':
                continue
            for item in m.get('images', []):
                i = item['id']
                if i in due and item.get('digest') == due[i][0]:
                    if m['art'].get('favorite'):
                        due.pop(i)
                    else:
                        changes.append((cid, chat, m, i))
    changed = {}
    for cid, chat, m, i in changes:
        if i in due:
            discard(m)
            changed[cid] = chat
    for cid, chat in changed.items():
        c.execute('UPDATE chats SET data=? WHERE id=?', (json.dumps(chat, ensure_ascii=False), cid))
    for i, (digest, path, sig) in due.items():
        c.execute("""DELETE FROM pictures WHERE digest=? AND NOT EXISTS (
          SELECT 1 FROM chats, json_each(chats.data,'$.messages') m, json_each(m.value,'$.images') a
          WHERE json_extract(a.value,'$.digest')=?)""", (digest, digest))
        if path:
            p = Path(path)
            try:
                if (p.resolve(strict=True) == p and not p.is_symlink() and p.is_file()
                        and str(p.stat().st_size) == sig.split(':')[3] and signature(p) == sig):
                    p.unlink()
            except FileNotFoundError:
                pass
            except OSError:
                continue  # File locked or offline. Retry during the next sweep.
        c.execute('DELETE FROM art_expiry WHERE id=?', (i,))
    return list(due)

