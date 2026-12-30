"""Short, cancellable classification using only an already running model."""
import re
import http.client
import json
import threading
import agent_loop
import recall

lock=threading.Lock()
pending=None

def cancel(ticket=None):
    with lock:
        if pending and (ticket is None or getattr(pending,'aside',None)==ticket):pending.cancel()

def classify(app,args):
    if args.get('duringVoice') is True:
        # This path must not even probe a model while the user is speaking.
        ready, defer = [], []
        for i, item in enumerate(args.get('items', [])[:8]):
            if not recall.eligible(item['body']):
                continue
            if recall.memory_facts.key(recall.canon(item['body'])):
                ready.append(item)
            else:
                defer.append(i)
        return dict(items=ready, defer=defer, method='fields')
    spec=args.get('spec') or {}
    items=[x for x in args.get('items',[])[:8] if recall.eligible(x['body'])]
    fallback={'items':items,'method':'local'}
    name=app.active_endpoint()
    if not items or not recall.allowed(spec,name,'chat') or spec.get('mode')!='auto':return fallback
    return _background(app,args,name,fallback,lambda ask: {'items':recall.classifier(items,ask),'method':'model'})

def aside(app,args):
    """One optional reflection. No tools, history writes, model preparation or retries."""
    name=app.active_endpoint()
    question=str(args.get('question',''))[:240]
    answer=str(args.get('answer',''))[:220]
    ticket=args.get('ticket')
    if (not app.eco.service.enabled or not isinstance(ticket,str) or not ticket or
        args.get('endpoint')!=name or not question or not answer or
        recall.BLOCK.search(question+answer) or re.search(r'https?://|覚えないで|参照しないで|訂正|じゃなく|ではなく',question+answer)):
        return {}
    def compose(ask):
        facts=[]
        spec=args.get('spec')
        if isinstance(spec,dict) and recall.allowed(spec,name,'chat') and not spec.get('reset'):
            scoped=dict(spec,question=question,ecoLimit=1,aside=True)
            facts=recall.lookup(app.DATA,scoped,name,args['model'],usage='aside')
        import reflection
        return reflection.compose(ask,question,answer,args.get('style',''),facts)
    return _background(app,args,name,{},compose,ticket)

def _background(app,args,name,fallback,work,ticket=None):
    global pending
    # Single-slot Neutrino-2 is reserved for the explicit foreground turn.
    if name == "neutrino":
        return fallback
    ctrl=agent_loop.Control()
    ctrl.aside=ticket
    with lock:
        if pending or app.active or app.model_lock.locked():return fallback
        pending=ctrl
    try:
        model=args['model']
        if name in app.STRATA_ENDPOINTS:
            data=app.verify_strata(dict(endpoint=name,model=model))
            if model not in data.get('models',[]):return fallback
            host,port,secret=app.endpoint(name)
            key=app.protect(secret,True) if secret else ''
            connector=lambda:app.connect(host,port,key,4)
        else:
            data,key=app.lm_verify(name,{'model':model},strict=True)
            ids=[i for i,m in data['instances'].items() if m==model]
            if ticket and len(ids)!=1:return fallback
            model=next(iter(ids),None)
            if not model:return fallback
            def connector():
                c,h=app.lm_connect(data['host'],data['port'],key)
                c.connect()
                return c,h
        def ask(system,user):
            ctrl.check()
            if name!=app.active_endpoint() or app.active or app.model_lock.locked():raise agent_loop.Cancelled
            c,h=connector()
            try:
                ctrl.track(c.sock)
                c.sock.settimeout(5)
                req=dict(model=model,temperature=.55 if ticket else 0,max_tokens=72,stream=False,
                         messages=[dict(role='system',content=system),dict(role='user',content=user)])
                if name in app.STRATA_ENDPOINTS or data['reasoning'].get(args['model']):
                    req['reasoning_effort']='none'
                c.request('POST','/v1/chat/completions',json.dumps(req).encode(),h)
                r=c.getresponse()
                if r.status!=200:raise ValueError()
                return json.loads(r.read(65536))['choices'][0]['message']['content']
            finally:c.close()
        result=work(ask)
        ctrl.check()
        return result
    except agent_loop.Cancelled:
        return {} if ticket else {'items':[],'method':'cancelled'}
    except (OSError,http.client.HTTPException,KeyError,ValueError,TypeError,AttributeError,IndexError):
        return fallback
    finally:
        with lock:
            if pending is ctrl:pending=None

