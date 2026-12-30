"""Side-by-side workspace, bound only to this Standard process. No startup side effects."""
import json,sys,threading,time,os,socket
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
import app

def main():
    params=json.loads(sys.stdin.buffer.readline())
    app.PARENT_PORT=params.get('parent',0)
    app.DATA=Path(params['data'])/'workspace'
    os.environ['STANDARD_ART']=params['source']
    app.BUILTIN=params['native']
    app.STANDARD_WEB=params['web']
    app.init()
    if app.BUILTIN:
        with app.db() as c:c.execute("UPDATE connection_choice SET name='lm-local' WHERE id=1")
    with app.Server(('127.0.0.1',params['port']),app.Handler) as server,app.read_session(app.DATA):
        app.PORT=server.server_port
        finish=threading.Event()
        def listen():
            try:
                for line in sys.stdin.buffer:
                    msg=json.loads(line)
                    if msg.get('stop'):break
                    if msg.get('detached'):
                        if app.BUILTIN:app.BUILTIN={'detached':True,'port':0}
                        continue
                    app.BUILTIN=msg.get('native',{})
                    if app.BUILTIN:
                        with app.db() as c:c.execute("UPDATE connection_choice SET name='lm-local' WHERE id=1")
                    app.STANDARD_WEB=msg['web']
                    os.environ['STANDARD_ART']=msg['source']
            finally:finish.set()
        threading.Thread(target=listen,daemon=True).start()
        app.STANDARD_EXIT=finish
        print(json.dumps({'port':app.PORT,'session':app.SESSION}),flush=True)
        server.timeout=.4
        try:
            while not finish.is_set():server.handle_request()
        finally:
            for job in list(app.active):app.stop(job)
            if 'vap_worker' in sys.modules:sys.modules['vap_worker'].shutdown()
            app.eco.service.close()
            app.art_engine.release()
            app.voice_output.close()
            if not app.voice_input.busy():app.media.close_helper()

if __name__=='__main__':main()
