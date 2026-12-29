"""Long-term memory JSON round trips through the production SQLite dispatcher."""
import json
from pathlib import Path
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import recall


class MemoryDates(unittest.TestCase):
    def setUp(self):
        self.folder = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.addCleanup(recall._undo.pop, self.folder, None)
        self.now = int(time.mktime((2026, 6, 15, 12, 0, 0, 0, 0, -1)))
        self.enterContext(patch.object(recall.time, "localtime", return_value=time.localtime(self.now)))
        self.clock = self.enterContext(patch.object(recall.time, "time", return_value=self.now))

    def send(self, action, **fields):
        return recall.dispatch(self.folder, dict(action=action, **fields))

    def restore(self, items):
        return self.send("import", format="strata-memory-1", items=json.loads(json.dumps(items)))

    def test_restore_twice_preserves_day_expiration_and_sort_order(self):
        self.clock.return_value = self.now - 2*86400
        saved = self.send("save", body="週次会議を月曜に決定", category="決定事項")
        self.clock.return_value += 86400
        self.send("save", id=saved["id"], revision=saved["revision"],
                  body="週次会議を火曜に変更", category="決定事項", days=7)
        self.clock.return_value = self.now
        self.send("save", body="次回の発表は金曜日", category="決定事項")
        original = self.send("export")["items"]
        for _ in range(2):
            rows = self.send("export")["items"]
            self.send("forgetAll", confirm=True)
            self.assertEqual(self.restore(rows), {"added": 2, "skipped": 0})
            self.assertEqual(self.restore(rows), {"added": 0, "skipped": 2})
            restored = self.send("export")["items"]
            self.assertNotEqual(rows[1]["id"], restored[1]["id"])
            for field in ("created", "updated", "expires", "body"):
                self.assertEqual([r[field] for r in restored], [r[field] for r in original])
            for day, row in zip(("today", "yesterday"), original):
                items = self.send("list", decisionDay=day)["items"]
                self.assertEqual([item["body"] for item in items], [row["body"]])

    def test_missing_invalid_and_inverted_dates(self):
        past, now = self.now - 86400, self.now
        cases = [
            ({}, (now, now)),
            ({"created": past}, (past, past)),
            ({"updated": past}, (past, past)),
            ({"created": str(past), "updated": str(now)}, (past, now)),
            ({"created": past, "updated": True}, (past, past)),
            ({"created": now, "updated": past}, (past, past)),
            ({"created": None, "updated": now+1}, (now, now)),
            ({"created": -1, "updated": "bad"}, (now, now)),
            ({"created": [], "updated": 10**60}, (now, now)),
        ]
        rows = [dict(body=f"決定事項 {i}", category="決定事項", **fields)
                for i,(fields, _) in enumerate(cases)]
        self.assertEqual(self.restore(rows)["added"], len(cases))
        dates = {r["body"]: (r["created"], r["updated"]) for r in self.send("export")["items"]}
        for row, (_, expected) in zip(rows, cases):
            self.assertEqual(dates[row["body"]], expected)

    def test_regular_save_and_update_ignore_client_dates(self):
        now = self.now
        fields = dict(body="次回会議は水曜", created=1, updated=2)
        saved = self.send("save", **fields)
        self.clock.return_value += 60
        self.send("save", id=saved["id"], revision=saved["revision"], **fields)
        row = self.send("export")["items"][0]
        self.assertEqual((row["created"], row["updated"]), (now, now+60))

    def test_expired_and_pinned_rows_keep_existing_policy(self):
        rows = [dict(body="期限切れ", expires=self.now-1),
                dict(body="固定", pinned=True, expires=self.now+60, updated=self.now-90)]
        self.assertEqual(self.restore(rows), {"added": 1, "skipped": 1})
        row = self.send("export")["items"][0]
        self.assertEqual((row["body"], row["expires"], row["updated"]), ("固定", 0, self.now-90))

    def test_bad_expiration_skips_only_the_affected_memory(self):
        bad = ["bad", 10**60, self.now*1000, [], False, 1.5, -1]
        rows = [dict(body=f"invalid {i}", expires=v) for i,v in enumerate(bad)]
        rows.insert(0, dict(body="無期限"))
        rows.append(dict(body="期限あり", expires=str(self.now+90)))
        self.assertEqual(self.restore(rows), {"added": 2, "skipped": len(bad)})
        self.assertEqual({r["body"]: r["expires"] for r in self.send("export")["items"]},
                         {"無期限": 0, "期限あり": self.now+90})


if __name__ == "__main__":
    unittest.main()
