"""History imports keep privacy flags, never live references to a different memory store."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app


class MemoryHistory(unittest.TestCase):
    def test_backup_restore_twice(self):
        folder = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.addCleanup(app.voice_bank.configure, app.DATA)
        self.enterContext(patch.object(app, 'DATA', folder))
        app.init()
        chat = dict(id="original", title="test", memoryPrivate=True, messages=[
            dict(role="user", content="one", memorySkipped=True, topicStart=True),
            dict(role="assistant", content="ordinary", memoryIds=[]),
            dict(role="user", content="two"),
            dict(role="assistant", content="answer", memoryIds=["foreign"], memoryRefs={"foreign": "rev"}),
        ])
        app.dispatch("/save", {"chat": chat})
        for _ in range(2):
            data = app.dispatch("/backup", {})
            data["chats"] = [next(c for c in data["chats"] if c["id"] == chat["id"])]
            copy = app.dispatch("/restore", data)["chats"][0]
            self.assertNotEqual(copy["id"], chat["id"])
            self.assertIs(copy["memoryPrivate"], True)
            self.assertEqual(copy["messages"], [
                dict(role="user", content="one", memorySkipped=True, topicStart=True),
                dict(role="assistant", content="ordinary"),
                dict(role="user", content="two"),
                dict(role="assistant", content="answer", memoryUsed=True),
            ])
            chat = copy
        self.assertFalse((folder / "memory.sqlite3").exists())
        # Older histories have no flags. Only literal booleans in the right role count.
        old = dict(title="plain", memoryPrivate="false", messages=[
            dict(role="user", content="plain", memoryUsed=True, memorySkipped="false"),
            dict(role="assistant", content="reply", memorySkipped=True, memoryIds="bad"),
        ])
        restored = app.dispatch("/restore", dict(format="strata-history-1", chats=[old]))["chats"][0]
        self.assertFalse(restored.get("memoryPrivate"))
        self.assertEqual(restored["messages"], [dict(role="user", content="plain"), dict(role="assistant", content="reply")])
