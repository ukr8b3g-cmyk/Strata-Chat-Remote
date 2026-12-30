"""Optional full desktop engine. Pass private llama credentials over an anonymous pipe."""
import subprocess,sys,json,threading,http.client
from pathlib import Path
from .config import HOME as ROOT

class Workspace:
    def __init__(self,folder):
        self.folder=Path(folder)
        self.lock=threading.RLock()
        self._session=None
        self.link=None
        self.process=None
        self.port=0

    def open(self,session,shared=False,*,local_only=False):
        with self.lock:
            target=None if local_only else session.endpoint
            native={}
            if getattr(target,'native',False) and session.setup.alive() and target is session.setup.endpoint:
                native=dict(model=session.chosen,key=target.headers['Authorization'].removeprefix('Bearer '),
                            port=target.port,vision=target.vision,context=target.context)
            self.link=None
            if shared and target and session.chosen and not native:
                import secrets
                key=secrets.token_urlsafe(32)
                self.link=(key,session.connection,session.chosen)
                native=dict(model=session.chosen,key=key,port=self.parent,
                            vision=getattr(target,'vision',None) is not False,
                            context=getattr(target,'context',None) or 8192,relay=True,remote=target.remote)
            options=session.creation.preferences()
            config=dict(parent=getattr(self,'parent',0),web=session.history.preferences()['web'],data=str(self.folder.resolve()),source=options.get('folder',''),native=native,
                        port=49473 if self.folder.resolve()==ROOT/'data' else 49474 if self.folder.resolve()==ROOT/'data/local-demo' else 0)
            if not self.process or self.process.poll() is not None:
                directory=ROOT/'optional/workspace'
                self.process=subprocess.Popen([sys.executable,'-I','-B','-X','utf8',str(directory/'host.py')],
                    stdin=subprocess.PIPE,stdout=subprocess.PIPE,cwd=directory,creationflags=subprocess.CREATE_NO_WINDOW)
                self.port=0
            p=self.process
            p.stdin.write(json.dumps(config).encode()+b'\n');p.stdin.flush()
            if not self.port:
                line=p.stdout.readline(512)
                if not line:raise ValueError('詳細ワークスペースを開けません。別のStandardが同時に起動していないか確認してください。')
                access=json.loads(line)
                self.port=access['port']
                self._session=access.get('session')
            return dict(url=f'http://127.0.0.1:{self.port}/')

    def local(self, session, route, data, *, headers=None, job=None, timeout=185):
        """Use the already running Standard worker. Never open a new model
        connection or replace an existing model ticket for an audio request."""
        if route not in ('audio','asr-warm','tts','tts-stop','tts-status','tts-release','tts-prepare',
                         'tts-purge','conversation','eco'):
            raise ValueError('詳細ツールの操作を確認してください。')
        with self.lock:
            if not self.process or self.process.poll() is not None:
                if session.stop_event.is_set() or (route=='conversation' and data.get('active') is False):
                    return [{}]
                self.open(session, local_only=True)
            port, access = self.port, self._session
        if not access:
            raise ValueError('音声処理の準備に失敗しました。詳細ツールを開き直してください。')
        raw = isinstance(data,bytes)
        payload = data if raw else json.dumps(data,ensure_ascii=False).encode()
        meta = {'Origin':f'http://127.0.0.1:{port}', 'X-Session':access,
                'Content-Type':'audio/wav' if raw else 'application/json'}
        if headers:
            for name in ('X-Voice-Engine','X-Voice-Keywords','X-Voice-Turn','X-Voice-Domains','X-Transcript-Mode'):
                if name in headers:
                    meta[name]=headers[name]
        client = http.client.HTTPConnection('127.0.0.1',port,timeout=timeout)
        if job:
            job.attach(client)
        try:
            client.request('POST','/'+route,payload,meta)
            response=client.getresponse()
            if response.status!=200:
                raise ValueError('詳細ツールの接続を確認してください。')
            events=[]
            for line in response:
                if job:
                    job.check()
                if not line.strip():
                    continue
                item=json.loads(line)
                if not isinstance(item,dict):
                    raise ValueError('詳細ツールからの応答を確認してください。')
                if item.get('error'):
                    raise ValueError(item['error'])
                events.append(item)
            if job:
                job.check()
            if not events:
                raise ValueError('詳細ツールからの応答がありません。')
            return events
        except (OSError,http.client.HTTPException,json.JSONDecodeError):
            if job:
                job.check()
            raise ValueError('詳細ツールとの通信が途切れました。処理状況を確認してください。') from None
        finally:
            client.close()
            if job:
                job.conn=None
                if route=='tts' and job.cancelled.is_set():
                    try:
                        self.local(session,'tts-stop',{'job':data['job']},timeout=2)
                    except (OSError,ValueError):
                        pass

    def disconnect(self):
        self.link=None
        with self.lock:
            if self.process and self.process.poll() is None:
                try:
                    self.process.stdin.write(b'{"detached":true}\n')
                    self.process.stdin.flush()
                except OSError:pass

    def close(self):
        with self.lock:
            if self.process:
                p=self.process
                p.stdin.close()
                try:p.wait(timeout=8)
                except subprocess.TimeoutExpired:pass
                p.stdout.close()
                self.process=None
