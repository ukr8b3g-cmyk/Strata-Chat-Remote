"""SQLite belongs to this template only. The endpoint, protocol and model scope each chat."""
from contextlib import contextmanager
import json
import sqlite3
from .recall import context_break
from .config import DEFAULTS, TUNING, VOICES, optional_ready, tuning


VISIBLE_TURNS=80


class History:
    def __init__(self, directory):
        directory.mkdir(parents=True, exist_ok=True)
        self.path = directory / "standard.sqlite3"
        with self.db() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS turns(
                    id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL,
                    question TEXT NOT NULL, answer TEXT NOT NULL,
                    created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
                CREATE INDEX IF NOT EXISTS turns_scope ON turns(scope, id);
                CREATE TABLE IF NOT EXISTS delivery(
                    turn_id INTEGER PRIMARY KEY REFERENCES turns(id) ON DELETE CASCADE,
                    status TEXT NOT NULL, completed INTEGER NOT NULL, partial_ms INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS settings(name TEXT PRIMARY KEY, body BLOB NOT NULL);
            """)

    @contextmanager
    def db(self):
        conn = sqlite3.connect(self.path, timeout=8)
        try:
            conn.execute("PRAGMA foreign_keys=ON")
            with conn:
                yield conn
        finally:
            conn.close()

    def get(self, key):
        with self.db() as db:
            row = db.execute("SELECT body FROM settings WHERE name=?", (key,)).fetchone()
        return row[0] if row else None

    def preferences(self):
        values = {**DEFAULTS, **json.loads(self.get("options") or "{}")}
        if "tuning" in values:
            saved=values["tuning"]
            if "samplingAuto" not in saved and any(k in saved for k in ("temperature","topP","topK","minP","repeatPenalty")):
                saved["samplingAuto"]=False
            values["tuning"] = tuning(saved)
            from .notebook import available
            values["tuning"]["notes"]=available(self,values["tuning"]["notes"])
        if values["voice"] not in VOICES:
            values["voice"] = DEFAULTS["voice"]
        if values["meguru"] and not optional_ready():
            values["meguru"] = False
        return values

    def save(self, values, image=None):
        with self.db() as db:
            if image:
                db.execute("INSERT OR REPLACE INTO settings VALUES('picture',?)", (image,))
            if values["avatar"] == "custom" and not db.execute(
                    "SELECT 1 FROM settings WHERE name='picture'").fetchone():
                raise ValueError("表示する画像を選んでください。")
            # Editing the voice or the theme should not pin an old default prompt.
            # Explicit customizations, including an intentionally empty prompt, survive.
            data = dict(values)
            if "tuning" in data:
                data["tuning"]={k:v for k,v in data["tuning"].items() if v!=TUNING[k] or k=="samplingAuto" and any(data["tuning"].get(n,TUNING[n])!=TUNING[n] for n in ("temperature","topP","topK","minP","repeatPenalty"))}
                if not data["tuning"]:
                    del data["tuning"]
            meta=json.loads(self.get('memo-index') or '{}')
            if meta:
                from .notebook import available
                original=json.loads(self.get("options") or "{}").get('tuning',{}).get('notes','')
                updated=data.get('tuning',{}).get('notes',TUNING['notes'])
                if original and updated==available(self,original):
                    data.setdefault('tuning',{})['notes']=original
                else:
                    kept={k:v for k,v in meta.items() if k in updated.splitlines()}
                    db.execute("INSERT OR REPLACE INTO settings VALUES('memo-index',?)",(json.dumps(kept),))
            db.execute("INSERT OR REPLACE INTO settings VALUES('options',?)", (json.dumps(data),))

    def add(self, scope, question, answer, track=False):
        with self.db() as db:
            turn=db.execute("INSERT INTO turns(scope,question,answer) VALUES(?,?,?)", (scope, question, answer)).lastrowid
            if track:
                db.execute("INSERT INTO delivery VALUES(?,'pending',0,0)",(turn,))
            return turn

    def playback(self, scope, turn, state, prefix, ms, resumed=False):
        # A codepoint count calculated from a JS UTF-16 index would be wrong
        # for emoji. Only accept a literal prefix of the saved answer.
        if (type(turn) is not int or state not in ("complete","interrupted","failed")
                or not isinstance(prefix,str) or type(ms) is not int or not 0<=ms<=2**31-1):
            raise ValueError("再生位置を確認してください。")
        with self.db() as db:
            row=db.execute("SELECT answer FROM turns WHERE scope=? AND id=?",(scope,turn)).fetchone()
            if not row or not row[0].startswith(prefix) or (state=="complete" and row[0]!=prefix):
                raise ValueError("回答と再生位置が一致しません。")
            if not db.execute("UPDATE delivery SET status=?,completed=?,partial_ms=? WHERE turn_id=? AND status=?",
                              (state,len(prefix),ms,turn,"interrupted" if resumed and state=="complete" else "pending")).rowcount:
                raise ValueError("対象の再生はすでに終了しています。")

    def rows(self, scope):
        with self.db() as db:
            pairs = db.execute("""SELECT t.id,t.question,t.answer,t.created,d.status,d.completed,d.partial_ms
                FROM turns t LEFT JOIN delivery d ON d.turn_id=t.id
                WHERE t.scope=? ORDER BY t.id DESC LIMIT ?""",(scope,VISIBLE_TURNS)).fetchall()
        rows=[]
        for turn,q,a,created,state,done,ms in reversed(pairs):
            request=dict(role="user",content=q,created=created)
            if context_break(q):request["breakContext"]=True
            rows.append(request)
            answer=dict(role="assistant",content=a,turn=turn)
            if state and state!="complete":
                answer.update(delivery=state,heard=a[:done],partialMs=ms)
            rows.append(answer)
        return rows

    def clear(self, scope):
        with self.db() as db:
            db.execute("DELETE FROM turns WHERE scope=?", (scope,))
            db.execute("DELETE FROM settings WHERE name IN (?,?)",("media:"+scope,"research:"+scope))
