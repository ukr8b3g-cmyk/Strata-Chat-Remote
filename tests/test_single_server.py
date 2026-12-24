"""Simulate a stopped peer without contacting either real server."""
import http.client
import json
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app


class Inventory(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path == "/v1/models":
            data = {"data": [{"id": "s"}] if self.server.strata else []}
        elif self.path == "/api/v1/models":
            data = {"models": [{"key": "m", "type": "llm", "loaded_instances":
                    [{"id": "m"}] if self.server.loaded else []}] if self.server.lm else []}
        else:
            return self.send_error(404)
        self.send_response(200)
        self.end_headers()
        self.wfile.write(json.dumps(data).encode())

    def do_POST(self):
        if self.path == "/api/v1/models/load":
            self.server.loaded = True
            data = b'{"instance_id": "m"}'
        elif self.path == "/v1/chat/completions":
            self.server.messages.append(json.loads(self.rfile.read(int(self.headers["Content-Length"])))["model"])
            data = b'data: [DONE]\n\n'
        else:
            return self.send_error(404)
        self.send_response(200)
        self.end_headers()
        self.wfile.write(data)


class SingleServer(unittest.TestCase):
    def setUp(self):
        tmp = self.enterContext(tempfile.TemporaryDirectory())
        self.addCleanup(app.voice_bank.configure, app.DATA)
        self.enterContext(patch.object(app, "DATA", Path(tmp)))
        self.enterContext(patch.object(app, "managed", set()))
        app.init()
        self.server = server = self.enterContext(app.Server(("127.0.0.1", 0), Inventory))
        server.strata = server.lm = True
        server.loaded = False
        server.messages = []
        threading.Thread(target=server.serve_forever, kwargs={"poll_interval": .02}, daemon=True).start()
        self.addCleanup(server.shutdown)
        self.down = {}
        real_connect = http.client.HTTPConnection.connect

        def route(client):
            if client.port in self.down:
                raise self.down[client.port]()
            self.assertIn(client.port, (47832, 1234))
            client.host, client.port = server.server_address
            real_connect(client)

        self.enterContext(patch.object(http.client.HTTPConnection, "connect", route))
        self.helper = self.enterContext(patch.object(app, "strata_control", side_effect=ValueError("helper offline")))

    def select(self, name, local=False, paired=True):
        host = "127.0.0.1" if local else "192.168.1.20"
        lm = "lm-local" if local else "lm-lan"
        with app.db() as c:
            c.execute("UPDATE config SET host=?, port=47832, secret=?, pair=?",
                      (host, app.protect("test"), "paired" if paired else ""))
            c.execute("INSERT OR REPLACE INTO lm_endpoints VALUES(?,?,1234,'')", (lm, host))
            c.execute("UPDATE connection_choice SET name=?", (name,))

    def chat(self, name, model):
        app.generate(dict(job="single", endpoint=name, model=model, exclusive=True,
                          messages=[dict(role="user", content="test")], temperature=.7, top_p=1,
                          max_tokens=40, reasoning_effort="none"), lambda event: None)
        self.assertEqual(self.server.messages.pop(), model)

    def test_only_lm(self):
        for name in ("lm-lan", "lm-local"):
            for paired in (True, False):
                for failure in (TimeoutError, ConnectionRefusedError, ConnectionResetError):
                    with self.subTest(name=name, paired=paired, failure=failure):
                        self.select(name, name=="lm-local", paired)
                        self.down = {47832: failure}
                        self.server.loaded = False
                        args = dict(endpoint=name, port=1234, action="prepare", exclusive=True, model="m")
                        self.assertTrue(app.manage_models(dict(args, loadNow=True))["done"])
                        self.assertTrue(self.server.loaded)
                        self.assertEqual(app.manage_models(args)["reuseInstance"], "m")
                        self.chat(name, "m")

    def test_switch_from_offline_strata_to_lm(self):
        self.select("strata")
        self.down = {47832: TimeoutError}
        args = dict(endpoint="lm-lan", port=1234, action="prepare", exclusive=True, model="m")
        self.assertTrue(app.manage_models({**args, "from":"strata"})["done"])
        app.verify(dict(endpoint="lm-lan", save=True))
        self.assertTrue(self.server.loaded)
        self.chat("lm-lan", "m")

    def test_only_strata(self):
        self.helper.side_effect = None
        self.helper.return_value = dict(live=["s"], instances={"s":"i"}, busy=False)
        for name in ("lm-lan", "lm-local"):
            for failure in (TimeoutError, ConnectionRefusedError, ConnectionResetError):
                with self.subTest(name=name, failure=failure):
                    self.select(name, name=="lm-local")
                    self.down = {1234: failure}
                    args = dict(endpoint="strata", port=47832, action="prepare", exclusive=True, model="s")
                    self.assertTrue(app.manage_models({**args, "from":name})["done"])
                    app.verify(dict(endpoint="strata", save=True))
                    self.chat("strata", "s")

    def test_empty_peer_and_missing_helper(self):
        self.select("strata")
        self.server.strata = False
        args = dict(endpoint="lm-lan", port=1234, action="prepare", exclusive=True, model="m")
        self.assertTrue(app.manage_models({**args, "from":"strata"})["done"])
        with self.assertRaisesRegex(ValueError, "helper offline"):
            self.server.strata = True
            app.manage_models({**args, "from":"strata"})

    def test_strata_already_serving_without_helper_or_lm(self):
        self.select("lm-lan")
        self.down = {1234: TimeoutError}
        args = dict(endpoint="strata", port=47832, action="prepare", exclusive=True, model="s")
        self.assertTrue(app.manage_models({**args, "from":"lm-lan"})["done"])
        self.server.strata = False
        with self.assertRaisesRegex(ValueError, "helper offline"):
            app.manage_models({**args, "from":"lm-lan"})

    def test_busy_http_and_access_errors_are_not_offline(self):
        self.select("lm-lan")
        with patch.object(http.client.HTTPConnection, "request", side_effect=TimeoutError()):
            with self.assertRaisesRegex(ValueError, "モデル側のPC"):
                app.peer_strata()
        self.down = {47832: PermissionError}
        with self.assertRaisesRegex(ValueError, "モデル側のPC"):
            app.peer_strata()

    def test_lm_no_chat_models(self):
        self.select("lm-lan")
        self.server.lm = False
        self.helper.side_effect = None
        self.helper.return_value = dict(live=["s"], instances={"s":"i"}, busy=False)
        args = dict(endpoint="strata", port=47832, action="prepare", exclusive=True, model="s")
        self.assertTrue(app.manage_models({**args, "from":"lm-lan"})["done"])
        with self.assertRaisesRegex(ValueError, "会話用のモデル"):
            app.verify({"endpoint":"lm-lan"})

    def test_selected_server_still_required(self):
        self.select("lm-lan")
        self.down = {1234: TimeoutError, 47832: TimeoutError}
        with self.assertRaisesRegex(ValueError, "LM Studioと通信"):
            app.manage_models(dict(endpoint="lm-lan", port=1234, action="prepare",
                                   model="m", loadNow=True, exclusive=True))
        with self.assertRaisesRegex(ValueError, "モデル側のPCで Strata"):
            app.verify({"endpoint":"strata"})
        self.assertFalse(self.server.loaded)
