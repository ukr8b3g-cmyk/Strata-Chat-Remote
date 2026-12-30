"""Loopback-only LLM double and an isolated Standard session for ui.cjs."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import sys
import tempfile
import threading
import time
from app import make_server
from tests.observe import Monitor
from adapters.llm import Endpoint
from optional.strata_switch import registered, switch_client


# Test doubles keep the model management UI completely separate from user profiles.
switch_live = {}
switch_ops = []


def saved_fixture(protocol, allowed):
    if protocol=="lmstudio":
        target=Endpoint("http://127.0.0.1:%d"%empty.server_port,protocol,"demo",False)
        target.remote=allowed
        return target
    assert protocol=="strata" and allowed
    target = Endpoint("http://127.0.0.1:47832",protocol,"",False)
    target.remote, target.pair_key = True, "mock"
    target.models = lambda: list(switch_live)
    return target


def control_fixture(host, key, cmd):
    assert host=="127.0.0.1" and key=="mock"
    if cmd=="list":
        return dict(models=["Sample 4B"], live=list(switch_live), busy=False, instances=dict(switch_live))
    if cmd=="load:Sample 4B":
        assert not switch_live
        switch_live["Sample 4B"]="sample-1"
    elif cmd=="unload:sample-1":
        del switch_live["Sample 4B"]
    else:
        raise AssertionError("Unexpected command")
    switch_ops.append(cmd)
    return {"accepted":True}


registered.existing = saved_fixture
switch_client.request = control_fixture


class EmptyLM(BaseHTTPRequestHandler):
    """Exercise the exact zero-loaded case. File keys and inference IDs differ."""
    extra = []
    state = []
    actions = []
    def log_message(self,*args):
        pass

    def answer(self,data):
        self.send_response(200)
        self.send_header("Content-Type","application/json")
        self.end_headers()
        self.wfile.write(json.dumps(data).encode())

    def do_GET(self):
        assert self.headers.get("Authorization")=="Bearer demo"
        if self.path=="/api/v0/models":
            return self.answer({"data":[]})
        assert self.path=="/api/v1/models"
        rows=[{"type":"llm","key":"sample-gguf","loaded_instances":list(self.state)}]
        if "--switch" in sys.argv:rows.append({"type":"llm","key":"other-gguf","loaded_instances":list(self.extra)})
        self.answer({"models":rows})

    def do_POST(self):
        assert self.headers.get("Authorization")=="Bearer demo"
        data=json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path=="/v1/chat/completions":
            assert self.state and data["model"]=="active-42"
            self.actions.append("chat")
            return self.answer({"choices":[{"message":{"content":"接続を確認しました。"}}]})
        if "--switch" in sys.argv and data in ({"model":"other-gguf"},{"instance_id":"active-99"}):
            if self.path=="/api/v1/models/load":
                assert not self.extra and not self.state
                self.extra.append({"id":"active-99"})
                self.actions.append("load-extra")
            else:
                self.extra.clear()
                self.actions.append("unload-extra")
            return self.answer({"instance_id":"active-99"})
        if self.path=="/api/v1/models/load":
            assert data=={"model":"sample-gguf"} and not self.state and not self.extra
            self.state.append({"id":"active-42"})
            self.actions.append("load")
        else:
            assert self.path=="/api/v1/models/unload" and data=={"instance_id":"active-42"} and self.state
            self.state.clear()
            self.actions.append("unload")
        self.answer({"instance_id":"active-42"})


class Fake(BaseHTTPRequestHandler):
    calls = []
    def log_message(self, *args):
        pass

    def do_GET(self):
        self.calls.append(self.path)
        if self.path == "/api/v1/models":
            body = {"models": [
                {"type": "llm", "key": "unloaded", "loaded_instances": []},
                {"type": "embedding", "loaded_instances": [{"id": "embedding"}]},
                {"type": "llm", "key": "file", "loaded_instances": [{"id": "Test 4B"}]}]}
        elif self.path == "/v1/models":
            body = {"data": [{"id": "Fixture B"}]}
        elif self.path == "/api/tags":
            body = {"models":[{"name":"local:4b", "digest":"aaa"},
                              {"name":"stored:4b","digest":"bbb"},
                              {"name":"not-local", "remote_host":"https://example.org"},
                              {"name":"large:cloud"}]}
        elif self.path == "/api/ps":
            body = {"models":[{"name":"local:4b"}]}
        else:
            return self.send_error(404)
        self.send_response(200)
        self.end_headers()
        self.wfile.write(json.dumps(body).encode())

    def do_POST(self):
        self.calls.append(self.path)
        if self.path == "/api/chat":
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            assert body["model"] == "local:4b" and len(body["messages"]) == 2
            assert body["stream"] and not body["think"]
            self.send_response(200)
            self.send_header("Content-Type", "application/x-ndjson")
            self.end_headers()
            for event in ({"message":{"thinking":"内部用"}, "done":False},
                          {"message":{"content":"受け"},"done":False},
                          {"message":{"content":"取りました。"},"done":True}):
                self.wfile.write((json.dumps(event)+"\n").encode())
            return
        if self.path != "/v1/chat/completions":
            return self.send_error(404)
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        assert body["model"] in ("Test 4B", "Fixture B")
        question = body["messages"][-1]["content"]
        self.send_response(200)
        if body["model"] == "Fixture B":
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"choices": [{"message": {"content": "別の会話です。"}}]}).encode())
            return
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        try:
            for piece in ("ご予定は", "午前10時です。"):
                chunk = {"choices": [{"delta": {"content": piece}}]}
                self.wfile.write(("data: " + json.dumps(chunk) + "\n\n").encode())
                self.wfile.flush()
                if question == "中止テスト":
                    time.sleep(2)
            self.wfile.write(b"data: [DONE]\n\n")
        except (ConnectionError, OSError):
            pass


run=sys.argv[1] if len(sys.argv)>1 else ""
if run and not run.replace("-","").replace("_","").isalnum():
    raise ValueError("Invalid test run")
with Monitor(f"{run}/interface" if run else "interface") as monitor, tempfile.TemporaryDirectory() as profile, ThreadingHTTPServer(("127.0.0.1", 0), Fake) as llm, \
        ThreadingHTTPServer(("127.0.0.1", 0), EmptyLM) as empty, make_server(Path(profile)) as server:
    for instance in (llm, empty, server):
        threading.Thread(target=instance.serve_forever, daemon=True).start()
    print(json.dumps(dict(url="http://"+server.address+"/", api="http://127.0.0.1:%s/v1"%llm.server_port)), flush=True)
    try:
        sys.stdin.readline()
    finally:
        server.shutdown()
        server.session.close()
        llm.shutdown()
        empty.shutdown()
    if "--switch" in sys.argv:
        assert EmptyLM.actions==["load","unload","load-extra","unload-extra","load","unload"],EmptyLM.actions
    elif EmptyLM.actions:
        assert EmptyLM.actions==["load","chat","unload"]*2, EmptyLM.actions
    assert set(Fake.calls) <= {"/api/v1/models", "/api/v0/models", "/v1/models", "/v1/chat/completions",
                               "/api/tags", "/api/ps", "/api/chat"}
    if switch_ops:
        assert switch_ops == ["load:Sample 4B","unload:sample-1"]
