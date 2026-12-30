"""Local tools. No shell, URL handling, LLM calls or model-provided commands."""
from contextlib import closing
from pathlib import Path
import ctypes
import os
import secrets
import sqlite3
import stat
import threading
import time

TEXT={'.txt','.md','.csv','.tsv','.log','.json','.rst'}
def directory(path):
    p=Path(path)
    if not p.is_absolute() or p==Path(p.anchor) or p.drive.startswith('\\') or '..' in p.parts:
        raise ValueError('このPC内のフォルダーを選んでください。')
    if os.name=='nt' and ctypes.windll.kernel32.GetDriveTypeW(str(p.anchor)) not in (2,3):
        raise ValueError('このPC内のドライブを選んでください。')
    for parent in [*reversed(p.parents),p]:
        info=parent.lstat()
        if not stat.S_ISDIR(info.st_mode) or getattr(info,'st_file_attributes',0)&stat.FILE_ATTRIBUTE_REPARSE_POINT:
            raise ValueError('リンク先や同期用フォルダーは利用できません。')
    return p.resolve(strict=True)

def choose():
    from folder_dialog import choose as select_directory
    return select_directory('Eco に読み取りを許可するフォルダーを選択')

def file_info(p):
    info=p.lstat()
    if p.name.startswith('.') or getattr(info,'st_file_attributes',0)&(stat.FILE_ATTRIBUTE_HIDDEN|stat.FILE_ATTRIBUTE_SYSTEM) or not stat.S_ISREG(info.st_mode) or info.st_nlink!=1 or getattr(info,'st_file_attributes',0)&stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise ValueError('通常ファイルだけを読み取れます。')
    return info

def read_file(root,name):
    if not name or name!=Path(name).name or any(c in name for c in '/\\:\0') or name.endswith((' ','.')) or Path(name).suffix.lower() not in TEXT:
        raise ValueError('一覧にあるテキストファイルを選んでください。')
    p=root/name
    before=file_info(p)
    if p.resolve(strict=True).parent!=root or before.st_size>512*1024:
        raise ValueError('登録先直下の512 KiB以下のテキストを選んでください。')
    with p.open('rb') as f:
        if not os.path.samestat(before,os.fstat(f.fileno())) or not os.path.samestat(before,file_info(p)):
            raise ValueError('ファイルが変わりました。一覧を更新してください。')
        data=f.read(512*1024+1)
    if len(data)>512*1024 or b'\0' in data:raise ValueError('この形式は表示できません。')
    for enc in ('utf-8-sig','cp932'):
        try:return data.decode(enc)
        except UnicodeDecodeError:pass
    raise ValueError('UTF-8 または Shift JIS のファイルを指定してください。')

def files(root,q,*,rank=None):
    # A spoken filename may have separators or a homophone. A literal hit
    # always wins, even when many similar names appeared earlier in scandir.
    rows=[]
    best=99
    needle=q.casefold()
    with os.scandir(root) as entries:
        for e in entries:
            if e.name.startswith('.'):continue
            score=0 if needle in e.name.casefold() else rank(e.name) if rank else None
            if score is None or score>best or score==best and len(rows)>100:continue
            try:info=file_info(Path(e.path))
            except (OSError,ValueError):continue
            if getattr(info,'st_file_attributes',0)&(stat.FILE_ATTRIBUTE_HIDDEN|stat.FILE_ATTRIBUTE_SYSTEM):continue
            if score<best:
                rows.clear()
                best=score
            rows.append(dict(name=e.name,readable=Path(e.name).suffix.lower() in TEXT and info.st_size<=512*1024))
            if len(rows)>100 and best==0:break
    results=dict(files=sorted(rows[:100],key=lambda r:r['name'].casefold()),more=len(rows)>100)
    if rank and best==2:results['similar']=True
    return results

class Service:
    def __init__(self):
        self.lock=threading.Lock()
        self.enabled=False
        self.timer=None
        self.seq=0
        self.generation=0
        self.folder=None

    def close(self):
        with self.lock:
            self.enabled=False
            self.generation+=1
            self._cancel()

    def _cancel(self):
        if self.timer:self.timer.cancel()
        self.timer=None
        self.seq+=1

    def _open(self):
        db=sqlite3.connect(self.folder/'eco.sqlite3',timeout=1)
        db.row_factory=sqlite3.Row
        return db

    def _wake(self,seq):
        with self.lock:
            if not self.enabled or seq!=self.seq:return
            try:
                with closing(self._open()) as db:self._schedule(db)
            except sqlite3.Error:self._arm(10)

    def _arm(self,delay):
        self.timer=threading.Timer(delay,self._wake,(self.seq,))
        self.timer.daemon=True
        self.timer.start()

    def _schedule(self,db):
        self._cancel()
        now=int(time.time()*1000)
        with db:
            due=db.execute("UPDATE items SET fired=1 WHERE kind='alarm' AND fired=0 AND due<=?",(now,)).rowcount
        first=db.execute("SELECT min(due) FROM items WHERE kind='alarm' AND fired=0").fetchone()[0]
        if first:self._arm(min(60,max(.05,(first-now)/1000)))
        if due and self.notify:self.notify()

    def dispatch(self,folder,a,notify=None):
        op=a.get('op')
        if op=='disable':
            self.close()
            return {}
        if op=='choose':
            with self.lock:
                if not self.enabled or self.folder!=folder:raise ValueError('Ecoをオンにしてください。')
                version=self.generation
            path=choose()
            if not path:return {'cancelled':True}
            root=str(directory(path))
        with self.lock:
            if op=='enable':
                self.folder=folder
                self.notify=notify
                self.enabled=True
            if not self.enabled or self.folder!=folder:raise ValueError('Ecoをオンにしてください。')
            with closing(self._open()) as db:
                if op=='enable':
                    db.executescript("""
                    CREATE TABLE IF NOT EXISTS items(id TEXT PRIMARY KEY, kind TEXT, body TEXT, created INTEGER, due INTEGER, fired INTEGER DEFAULT 0);
                    CREATE INDEX IF NOT EXISTS alarms ON items(kind,fired,due);
                    CREATE TABLE IF NOT EXISTS displayed(id TEXT PRIMARY KEY);
                    CREATE TABLE IF NOT EXISTS roots(id TEXT PRIMARY KEY, path TEXT UNIQUE);
                    """)
                key=str(a.get('id',''))
                now=int(time.time()*1000)
                if op=='pending':
                    self._schedule(db)
                    upcoming=db.execute("SELECT min(due) FROM items WHERE kind='alarm' AND fired=0").fetchone()[0]
                    pending=[dict(x) for x in db.execute("SELECT * FROM items WHERE kind='alarm' AND fired=1 AND id NOT IN (SELECT id FROM displayed) ORDER BY due")]
                    return dict(due=pending,next=upcoming)
                if op=='received':
                    ids=a.get('ids')
                    if not isinstance(ids,list) or not all(isinstance(x,str) for x in ids):
                        raise ValueError('通知の識別子を確認してください。')
                    with db:
                        db.executemany("INSERT OR IGNORE INTO displayed SELECT id FROM items WHERE kind='alarm' AND fired=1 AND id=?",((x,) for x in ids))
                    return dict(ok=True)
                with db:
                    if op in ('note','alarm'):
                        body=str(a.get('body','')).strip()
                        if not 0<len(body)<=4000:raise ValueError('内容は1〜4,000文字で指定してください。')
                        due=a.get('due') if op=='alarm' else 0
                        if op=='alarm' and (type(due)!=int or not now<due<253402300799000):
                            raise ValueError('これからの日時を指定してください。')
                        db.execute("INSERT INTO items(id,kind,body,created,due) VALUES(?,?,?,?,?)",(secrets.token_hex(12),op,body,now,due))
                    elif op=='delete':
                        db.execute('DELETE FROM items WHERE id=?',(key,))
                        db.execute('DELETE FROM displayed WHERE id=?',(key,))
                    elif op=='choose':
                        if version!=self.generation:raise ValueError('状態が変わりました。もう一度選択してください。')
                        db.execute('INSERT OR IGNORE INTO roots VALUES(?,?)',(secrets.token_hex(12),root))
                    elif op=='remove':db.execute('DELETE FROM roots WHERE id=?',(key,))
                    elif op in ('files','read'):
                        r=db.execute('SELECT path FROM roots WHERE id=?',(key,)).fetchone()
                        if not r:raise ValueError('先にEcoでフォルダーを登録してください。')
                        selected=r['path']
                    elif op not in ('enable','list'):raise ValueError('操作を確認してください。')
                if op not in ('files','read'):
                    self._schedule(db)
                    return dict(items=[dict(x) for x in db.execute('SELECT * FROM items ORDER BY created DESC')],
                                folders=[dict(id=x['id'],name=Path(x['path']).name,path=x['path']) for x in db.execute('SELECT * FROM roots ORDER BY rowid')])
        # Do not hold the timer lock across filesystem I/O.
        root=directory(selected)
        if op=='files':return files(root,str(a.get('query','')))
        return dict(content=read_file(root,str(a.get('name',''))))

service=Service()

