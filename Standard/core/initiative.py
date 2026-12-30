"""Standard's narrow bridge to local Eco alarms and opt-in, read-only asides."""
import re
from datetime import datetime
from . import notebook
from .dialogue import character_prompt, conversation_options
from optional.workspace import reflection


def _quiet(cfg):
    now=datetime.now().strftime('%H:%M')
    a,b=cfg['Start'],cfg['End']
    return cfg['Quiet'] and (a<=now<b if a<b else now>=a or now<b)


def _aside(session,obj,settings,cfg):
    if not cfg['On'] or not cfg['Chat'] or _quiet(cfg):return {}
    target,model=session.selected(obj)
    history=session.history
    scope=notebook.active(history,target.scope(model))
    rows=history.rows(scope)
    if len(rows)<2 or rows[-1]['turn']!=obj.get('turn') or rows[-1].get('delivery'):return {}
    q,a=rows[-2]['content'],rows[-1]['content']
    if (not q or not a or reflection.BLOCK.search(q+a) or
            re.search('覚えないで|参照しないで|忘れて|訂正|じゃなく|ではなく|聞くだけ|聞いてて|放っておいて',q)):
        return {}
    prefs=conversation_options(settings,q)
    if prefs['contextMode']=='off' or not prefs['turns']:return {}
    # Only the last completed exchange, already delivered at this endpoint.
    # No retrieval, instructions from the page, tool execution or history writes.
    with session.work(obj['job']) as job:
        def ask(system,user):
            messages=[dict(role='system',content=system),dict(role='user',content=user)]
            return ''.join(target.complete(model,messages,job,prefs))
        out=reflection.compose(ask,q[:240],a[:220],character_prompt(prefs) if cfg['Tone'] else '')
        job.check()
        session.selected(obj)
        if notebook.active(history,target.scope(model))!=scope:return {}
        return out


def dispatch(session,obj):
    settings=session.history.preferences()
    cfg=settings.get('tuning',{}).get('detail',{}).get('initiative',{})
    if not cfg.get('eco'):raise ValueError('機能一覧でEcoをオンにしてください。')
    op=obj.get('op')
    if op=='aside':return _aside(session,obj,settings,cfg)
    if op not in ('pending','received','alarm','note','alarms','notes'):
        raise ValueError('Ecoの操作を確認してください。')
    # The worker owns the single alarm database, deadlines and wake-up timer.
    def run(payload):
        return session.workspace.local(session,'eco',payload,timeout=12)[-1]
    if op=='received':return run(dict(op=op,ids=obj.get('ids')))
    if op=='pending':
        try:return run(dict(op=op))
        except ValueError:
            # The app may have restarted with Eco already enabled.
            run(dict(op='enable'))
            return run(dict(op=op))
    items=run(dict(op='enable'))['items']
    if op in ('alarm','note'):
        run(dict(op=op,body=obj.get('body') or '',due=obj.get('due')))
        return dict(ok=True)
    kind=op[:-1]
    items=[i for i in items if i['kind']==kind and not i.get('fired')]
    if op=='alarms':items.sort(key=lambda item:item['due'])
    return dict(count=len(items),items=items[:8])
