import tempfile, json, secrets, sys, threading, subprocess
from pathlib import Path
from http.server import BaseHTTPRequestHandler, HTTPServer
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import switch_client as client

client.PORT=49378
received=[]
profile={}
instances=[dict(id='a',model='compact',status='ready',resourceProfile='work',context=131072,parallel=1,vision=True)]
compact=dict(model='compact',ready=True,resourceProfile='performance',visionDevice='gpu',context=131072)
catalog=dict(families=[dict(sizes=[dict(id='compact',qwen4=dict(dflash2_ready=True)),dict(id='other',qwen4=dict(dflash2_ready=False))])])
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_GET(self):
        assert self.path=='/api/native'
        self.send_response(200);self.end_headers()
        self.wfile.write(json.dumps(dict(installed=dict(models=[
            compact,dict(model='other',ready=True,**profile),
            dict(model='pending',ready=False)]),catalog=catalog,jobs=[],instances=instances)).encode())
    def do_POST(self):
        if self.path=='/api/native/instances/c/unload':
            received.append('unload-c')
            self.send_response(200);self.end_headers();self.wfile.write(b'{}');return
        assert self.path=='/api/native/operations'
        received.append(json.loads(self.rfile.read(int(self.headers['content-length']))))
        self.send_response(202);self.end_headers();self.wfile.write(b'{"id":"test"}')

with HTTPServer(('127.0.0.1',49379),Handler) as server:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    import network
    with tempfile.TemporaryDirectory() as temp:
        pairproc=subprocess.Popen([str(Path(__file__).with_name("PairTest.exe"))],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
        try:

            pairproc.stdin.write(str(Path(temp)/"test.dat")+"\n");pairproc.stdin.flush()
            invite=pairproc.stdout.readline().strip()
            assert pairproc.stdout.readline().strip()=="ready"
            import time;time.sleep(.4)
            found=network.discover(["127.0.0.1"])
            assert any(i["host"]=="127.0.0.1" and i["port"]==49379 for i in found)
            try:client.register("127.0.0.1","999999999999" if invite!="9999 9999 9999" else "000000000000")
            except ValueError:pass
            else:raise AssertionError("wrong digits")
            assert client.preview("127.0.0.1")==invite.replace(" ","")
            key1=client.register("127.0.0.1",invite)
            report=client.request("127.0.0.1",key1,"list")
            report["session_key"]=key1
            assert client.request("127.0.0.1",report["session_key"],"list")["models"]==report["models"]
            try:client.register("127.0.0.1",invite)
            except ValueError:pass
            else:raise AssertionError("replayed pairing code")
            print("PASS discovery, single-use code, derived session")
        finally:pairproc.terminate();pairproc.wait()
    key=secrets.token_hex(16)
    proc=subprocess.Popen([str(Path(__file__).with_name('SwitchTest.exe'))],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
    try:
        proc.stdin.write(key+'\n');proc.stdin.flush()
        assert proc.stdout.readline().strip()=='ready'
        def call(cmd,k=key):return client.request('127.0.0.1',k,cmd)
        report=call('list')
        assert report['models']==['compact','other'] and report['live']==['compact'] and not report['busy']
        assert report['reference']['compact']==dict(profile='work',vision='gpu',context=131072,parallel=1)
        for cmd,k in [('list',secrets.token_hex(16)),('load:pending',key),('load:unknown',key),('delete',key)]:
            try:call(cmd,k)
            except ValueError:pass
            else:raise AssertionError(cmd)
        assert not received
        assert call('load:compact')['accepted'] and not received
        assert 'dflash2' not in report['drafting']['other']['choices']
        for mode in ('auto','on','dflash2','off'):
            token=report['drafting']['compact']['choices'][mode]
            assert call('load:'+token)['accepted']
            args=received.pop()['args']
            assert args['values']==dict(q4_mtp=mode,parallel=1)
            assert args['resourceProfile']=='work' and args['vision']=='gpu' and not args['retrySafer']
            assert bool(args.get('downloadDrafter'))==(mode in ('on','dflash2'))
        for token in ('@q4/dflash2/other','@q4/invalid/compact'):
            try:call('load:'+token)
            except ValueError:pass
            else:raise AssertionError(token)
        assert not received
        for mode,vision in [('on','yes'),('off','no')]:
            assert call('load:@image/'+mode+'/@q4/dflash2/compact')['accepted']
            args=received.pop()['args']
            assert args['vision']==vision and args['values']==dict(q4_mtp='dflash2',parallel=1)
            assert call('load:@image/'+mode+'/compact')['accepted']
            args=received.pop()['args']
            assert args['vision']==vision and args['values']==dict(parallel=1)
        for value in (None,'work','performance','unknown'):
            if value: profile['resourceProfile']=value
            assert call('load:other')['accepted']
            expected='performance' if value=='performance' else 'work'
            assert received==[dict(kind='load',args=dict(model='other',multiple=False,resourceProfile=expected))]
            received.clear()
        instances[:]=[dict(id='b',model='other',status='ready',context=65536)]
        compact['context']=65536
        try:call('load:compact')
        except ValueError as exc:assert 'コンテキスト' in str(exc)
        else:raise AssertionError('smaller preset accepted')
        assert not received
        compact['context']=131072
        assert call('load:compact')['accepted']
        assert received==[dict(kind='load',args=dict(model='compact',multiple=False,resourceProfile='work',vision='gpu',retrySafer=False,values=dict(parallel=1)))]
        instances[:]=[dict(id='c',model='compact',status='ready',context=65536,parallel=1)]
        for _ in range(2):
            report=call('list')
            assert report['actual']['compact']['context']==65536
            assert report['reference']['compact']['context']==131072
        received.clear()
        assert call('list')['instances']=={'compact':'c'}
        for command in ['unload:a','unload:../c','unload:']:
            try:call(command)
            except ValueError:pass
            else:raise AssertionError(command)
        instances.append(dict(id='d',model='other',status='ready'))
        try:call('unload:c')
        except ValueError:pass
        else:raise AssertionError('multiple')
        instances.pop()
        assert call('unload:c')['accepted'] and received==['unload-c']
        print('PASS unload, stale instance, multiple and pairing, list, exclusions, switch, invalid commands')
    finally:
        proc.terminate();proc.wait();server.shutdown()

