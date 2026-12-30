"""No user registrations, models, or network connections are used."""
from pathlib import Path
import json
import tempfile
import unittest
from unittest.mock import patch
from app import Session
from adapters.llm import Endpoint
from optional.strata_switch import registered


class ConnectionKeys(unittest.TestCase):
    def test_windows_key_lifecycle(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            args = dict(protocol="strata", lan=True, url="192.168.1.42:47832", preview=True)
            key = "sandbox-test-012345"
            def fake(protocol, lan):
                return Endpoint(args["url"], protocol, "obsolete", lan)
            def read(ep, *unused):
                if ep.headers.get("Authorization") != "Bearer " + key:
                    raise ValueError("401")
                return {"data":[{"id":"sample"}]}
            with patch.object(registered,"existing",fake), patch.object(Endpoint,"read_json",read):
                s = Session(root)
                try:
                    view = s.connect(dict(args, key=key))
                    self.assertEqual(view["keySource"], "session")
                    with self.assertRaisesRegex(ValueError,"401"):
                        s.connect(args)
                    view = s.connect(dict(args, registered=True,key=key,saveKey=True))
                    self.assertEqual(view["keySource"], "saved")
                    self.assertNotIn(key, json.dumps(view))
                    with self.assertRaisesRegex(ValueError,"401"):
                        s.connect(dict(args,key="wrong",saveKey=True))
                    for url in ("192.168.1.43:47832","192.168.1.42:47833","https://192.168.1.42:47832"):
                        with self.assertRaisesRegex(ValueError,"401"):
                            s.connect(dict(args,url=url))
                        with self.assertRaisesRegex(ValueError,"登録先"):
                            s.connect(dict(args,url=url,registered=True,key=key))
                    with self.assertRaisesRegex(ValueError,"401"):
                        s.connect(dict(args,protocol="openai"))
                    view=s.connect(dict(args,registered=True))
                    s.activate(dict(connection=view["connection"],model="sample"))
                    s.remember_route()
                finally:s.close()
                self.assertNotIn(key.encode(),(root/"standard.sqlite3").read_bytes())
                s=Session(root)
                try:
                    self.assertEqual(s.resume_route()["selection"]["model"],"sample")
                    s.forget_key(args)
                    with self.assertRaisesRegex(ValueError,"401"):
                        s.connect(args)
                finally:s.close()

    def test_matching_profile_after_expired_key(self):
        url = "http://192.168.1.42:47832"
        args = dict(protocol="strata", lan=True, url=url, preview=True, useMatchingProfile=True)
        attempts = []
        def read(ep, *unused):
            attempts.append(ep.headers.get("Authorization"))
            if attempts[-1] != "Bearer current":
                err = ValueError("denied")
                err.status = 401
                raise err
            return {"data":[]}
        with tempfile.TemporaryDirectory() as tmp:
            session = Session(Path(tmp))
            try:
                slot = session.key_slot(Endpoint(url, "strata", "", True))
                stale = registered.protect("expired")
                with session.history.db() as db:
                    db.execute("INSERT INTO settings VALUES(?,?)", (slot, stale))
                profile = Endpoint(url, "strata", "current", True)
                with patch.object(registered, "remote_address", return_value=url), patch.object(
                        registered, "existing", return_value=profile), patch.object(Endpoint, "read_json", read):
                    self.assertEqual(session.connect(args)["keySource"], "registered")
                    self.assertEqual(attempts, ["Bearer expired", "Bearer current"])
                    self.assertEqual(session.history.get(slot), stale)
                    for change in (dict(key="typed"), dict(url=url.replace("47832","47833")), dict(useMatchingProfile=False)):
                        attempts.clear()
                        with self.assertRaisesRegex(ValueError, "denied"):
                            session.connect(dict(args, **change))
                        self.assertEqual(len(attempts), 1)
            finally:
                session.close()
