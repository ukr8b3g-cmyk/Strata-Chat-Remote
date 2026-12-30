"""No real endpoints, keys or GPU needed."""
import unittest
from unittest.mock import patch
from optional.strata_switch import switch_client as sc


class RelayRoute(unittest.TestCase):
    def test_only_the_confirmed_model_and_endpoint_are_relayed(self):
        host, key = "test.invalid", "a"*32
        self.addCleanup(sc._routes.pop,sc.route(host,key),None)
        state = dict(management="owner-local",live=["demo"],relay="demo")
        with patch.object(sc, "request", return_value=state):
            self.assertEqual(sc.model_rows(host,key,[])[0]["id"],"demo")
        conn = sc.chat_connection(host,key,3)
        self.assertIsNotNone(conn)
        self.assertIsNone(sc.chat_connection("other.invalid",key,3))
        self.assertIsNone(sc.chat_connection(host,"b"*32,3))
        with self.assertRaises(ValueError):
            conn.request("POST","/v1/chat/completions",b'{"model":"other"}')
        with self.assertRaises(ValueError):
            conn.request("POST","/api/native/operations",b'{}')
        rows=[{"id":"desktop"}]
        self.assertEqual(sc.model_rows(host,key,rows),rows)
        self.assertIsNone(sc.chat_connection(host,key,3))

    def test_missing_or_ambiguous_model_is_not_activated(self):
        for state in [dict(management="owner-local",live=[],relay="demo"),
                      dict(management="owner-local",live=["demo","other"],relay="demo"),
                      dict(management="own-window",live=["demo"],relay="demo")]:
            with patch.object(sc,"request",return_value=state):
                self.assertEqual(sc.model_rows("example.invalid","c"*32,[]),[])
