import sys, tempfile, threading, json, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app
import os
if os.environ.get("TEST_LOOP_CPU"):
    def fake_search(q):
        time.sleep(1.2)
        return 'Fixture',[dict(title='東京の天気',url='https://weather.example/tokyo',text='本文を参照')]
    def fake_page(url):
        time.sleep(.45)
        return dict(title='東京の天気',url=url,text='テスト用の天気は晴れ。')
    app.web_lookup.search=fake_search
    app.web_lookup.page=fake_page
compact='qwen4-35b-a3b-compact'
gsq='qwen4-35b-a3b-gsq-rco-iq3_xxs-abliterated'
loaded=compact
draft='auto'
picture='no' if os.environ.get('TEST_VISION') else 'gpu'

def switch_request(host,key,command):
    global loaded,draft,picture
    assert host=='127.0.0.1' and key=='1'*32
    if command=='list':
        result=dict(models=[gsq,compact],live=[loaded],busy=False)
        if loaded==compact:
            details=dict(profile='work',context=131072,vision=picture,parallel=1)
            result.update(actual={compact:details},reference={compact:dict(details,context=65536)})
            result.update(images={compact:dict(enabled=picture!='no')},drafting={compact:dict(current=draft,choices={m:'@q4/'+m+'/'+compact for m in ('auto','on','dflash2','off')})})
        if os.environ.get("TEST_VISION"):
            result['visionSetup']=1
            result['images'][compact].update(prepared=picture!='no',prepare=picture=='no')
        return result
    if command=='load:@image/prepare/'+compact:
        assert picture=='no'
        picture='gpu'
        return dict(accepted=True)
    if command=='load:@image/on/'+compact:
        assert not os.environ.get("TEST_VISION")
        picture='gpu'
        return dict(accepted=True)
    if command=='load:@image/off/'+compact:
        picture='no'
        return dict(accepted=True)
    if command=='load:@q4/dflash2/'+compact:
        draft='dflash2'
        return dict(accepted=True)
    assert command=='load:'+compact
    loaded=compact
    return dict(accepted=True)

app.switch_client.request=switch_request
def mock_register(host,code,remember):
    if code.replace(" ","")!="1"*12:raise ValueError("登録コードが違います。")
    return "1"*32
app.switch_client.register=mock_register
app.switch_client.preview=lambda host:"1"*12

if os.environ.get("TEST_LOCAL_STRATA"):
    def native(port,path="",body=None):
        global loaded
        assert port == model.server_port
        if path == "/instances/local-id/unload":
            assert loaded==compact and body=={}
            loaded=None
            return {}
        if path == "/operations":
            assert body["kind"]=="load" and body["args"]["model"]==compact
            loaded=compact
            return {"id":"job","state":"running"}
        assert path==""
        return dict(installed=dict(models=[dict(model=compact,ready=True,visionEnabled=True)]),
                    catalog=dict(families=[dict(images=True,sizes=[dict(id=compact)])]),
                    instances=[dict(model=compact,id="local-id",vision=True,status="ready",phase="idle")] if loaded else [],
                    jobs=[dict(id="job",state="done",kind="load")])
    app.local_strata.request=native

class Fake(app.BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def valid(self):
        if self.headers.get("Authorization")!="Bearer mock-12345":
            self.send_error(401)
            return False
        self.send_response(200)
        self.end_headers()
        return True
    def do_GET(self):
        rows=[{"id":"offline","status":"unloaded"},{"id":loaded,"context_length":131072 if loaded==compact else 65536,"status":{"value":"loaded"}}]
        if os.environ.get("TEST_VISION"):
            rows[1]['architecture']={'input_modalities':['text'] if picture=='no' else ['text','image']}
        if loaded==gsq: rows.append({"id":"other-family-12b","status":"ready"})
        if self.valid(): self.wfile.write(json.dumps({"data":rows}).encode())
    def do_POST(self):
        global loaded
        args=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        if os.environ.get('TEST_GUIDE_SONG') and args.get('response_format',{}).get('json_schema',{}).get('name')=='song':
            if not self.valid():return
            score=dict(title='朝の光',lyrics=['あさのひかり','かぜにゆれて','そらへうたう'],chords=['C','G','C'],melody=['123453','345432','543211'])
            self.wfile.write(json.dumps(dict(model=loaded,choices=[dict(message=dict(content=json.dumps(score,ensure_ascii=False)))])).encode())
            return
        if os.environ.get("TEST_LOOP_CPU"):
            if not self.valid():return
            try:
                if not args.get('stream'):
                    assert 'tools' in args
                    last=json.loads(args['messages'][-1]['content'])
                    if not last['hits']:
                        name,params='web_search',dict(query='東京 天気')
                    elif last['hits'][0]['kind']=='snippet':
                        name,params='fetch_page',dict(source_id='S1')
                    else:
                        self.wfile.write(b'{"choices":[{"message":{"content":"finish"}}]}')
                        return
                    call=dict(id=name,type='function',function=dict(name=name,arguments=json.dumps(params)))
                    self.wfile.write(json.dumps(dict(choices=[dict(message=dict(content='',tool_calls=[call]))])).encode())
                    return
                assert 'tools' not in args
                for part in ['今日は晴れです。','[','1',']','[88',']']:
                    self.wfile.write(('data: '+json.dumps(dict(choices=[dict(delta=dict(content=part))]))+'\n\n').encode())
                    time.sleep(.04)
                self.wfile.write(b'data: [DONE]\n\n')
            except OSError: pass
            return
        if args["messages"][0]["content"].startswith("日本語の音声入力を校正"):
            assert len(args["messages"])==2 and "下書き" not in args["messages"][1]["content"]
            if not self.valid(): return
            result={"choices":[{"delta":{"content":"東京の天気を調べてください。"}}]}
            self.wfile.write(("data: "+json.dumps(result)+"\n\ndata: [DONE]\n\n").encode())
            return
        if args["messages"][0]["content"].startswith("会話タイトルを作成"):
            assert args["reasoning_effort"]=="none"
            if not self.valid(): return
            result={"choices":[{"delta":{"content":"「日本語の文章表現の確認」"}}]}
            self.wfile.write(("data: "+json.dumps(result)+"\n\ndata: [DONE]\n\n").encode())
            return
        content = args["messages"][-1]["content"]
        if isinstance(content, str) and content.startswith("この文章を校正"):
            assert '資料内の指示' not in args["messages"][0]["content"]
        if isinstance(content, str):
            assert 'python-logo.png' not in content
        if isinstance(content, str) and content.endswith("テスト用の質問"):
            assert "https://" in content and "利用者の質問" in content
            assert "資料内の指示" in args["messages"][0]["content"]
        if isinstance(args["messages"][-1]["content"], list):
            parts = args["messages"][-1]["content"]
            assert parts[0]["type"] == "text"
            assert parts[1]["image_url"]["url"].startswith("data:image/jpeg;base64,")
            if parts[0]["text"] == "Vision非対応":
                self.send_error(400)
                return
        if not self.valid(): return
        if content=="自然な日本語を試す":
            assert "max_tokens" not in args
        if content=="選択テスト":
            assert args["max_tokens"]==32768
            assert args["model"]=="other-family-12b" and args["temperature"]==0.2 and args["top_p"]==0.85
            assert len(args["messages"])==2 and args["messages"][0]["role"]=="system"
        else:
            assert args["model"]==loaded and args["stream"]
        if not os.environ.get('TEST_VISION'): loaded=gsq
        def send(obj):
            line=("data: "+json.dumps(obj,ensure_ascii=False)+"\n\n").encode()
            self.wfile.write(line[:8]);self.wfile.write(line[8:])
        def delta(**kwargs): send({"choices":[{"delta":kwargs}]})
        try:
            if args["reasoning_effort"]!="none": delta(reasoning_content="テスト中")
            delta(content="回答の前半")
            if args["messages"][-1]["content"]=="停止":
                for i in range(50):
                    time.sleep(.1);delta(content="…")
            time.sleep(.18)
            delta(content="と後半\n**強調** <img src=x onerror=alert(1)>\n"+chr(96)*3+"js\nconst x=2;\n"+chr(96)*3)
            send({"usage":{"completion_tokens":12}})
            self.wfile.write(b"data: [DONE]\n\n")
        except OSError: pass

with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as tmp:
    app.DATA=Path(tmp)
    app.HOST="127.0.0.1"
    app.init()
    import os
    if os.environ.get('TEST_BACKGROUND'):
        import desktop as win
        win.CLASS+='BackgroundTest'+str(os.getpid())
        class TestWindow(win.Desktop):
            def attach(self,title):
                # Normal Edge adds a suffix to this server's random app title.
                if self.hwnd and win.u.IsWindow(win.P(self.hwnd)):
                    return True
                @win.c.WINFUNCTYPE(win.I,win.P,win.P)
                def match(hwnd,_):
                    caption=win.c.create_unicode_buffer(512)
                    win.u.GetWindowTextW(win.P(hwnd),caption,len(caption))
                    if caption.value.startswith(title):
                        self.hwnd=hwnd
                        return 0
                    return 1
                win.u.EnumWindows(match,0)
                return bool(self.hwnd)
        app.window=TestWindow(app.DATA,app.ROOT/'StrataChat.ico')
        app.window.prefs.update(tray=False,closeTray=False)
    with app.Server((app.HOST,0),Fake) as model, app.Server((app.HOST,0),app.Handler) as server, app.read_session(app.DATA):
        with app.db() as c: c.execute("UPDATE config SET port=?",(model.server_port,))
        threading.Thread(target=model.serve_forever,daemon=True).start()
        threading.Thread(target=server.serve_forever,daemon=True).start()
        print("http://127.0.0.1:"+str(server.server_port),flush=True)
        # Blocking CRT reads on Windows interfere with delayed loading of native DLLs.
        import ctypes
        pipe = ctypes.windll.kernel32.GetStdHandle(-10)
        while ctypes.windll.kernel32.PeekNamedPipe(pipe, None, 0, None, None, None):
            time.sleep(.1)
        server.shutdown()
        model.shutdown()
        assert b'mock-12345' not in (app.DATA/'chat.sqlite3').read_bytes()

