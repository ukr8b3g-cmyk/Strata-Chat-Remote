"""Per-endpoint conversation index. Preserve the original scope as the first thread."""
import json,uuid,datetime,hashlib,unicodedata
from .history import VISIBLE_TURNS
from .config import TUNING

def active(history,base):
    return history.get('active:'+base) or base

def string(s,n):
    if type(s)!=str or not s.strip() or len(s)>n:raise ValueError('データの内容を確認してください。')
    return s

def ref(scope):
    return hashlib.sha256(scope.encode()).hexdigest()

def notes(history,obj):
    from .config import tuning
    with history.db() as db:
        db.execute('BEGIN IMMEDIATE')
        def read(key):
            row=db.execute('SELECT body FROM settings WHERE name=?',(key,)).fetchone()
            return json.loads(row[0]) if row else {}
        options=read('options')
        raw=options.setdefault('tuning',{})
        value=raw.get('notes',TUNING['notes'])
        meta=read('memo-index')
        if 'items' in obj:
            if value!=obj.get('previous'):raise ValueError('メモが更新されました。開き直してください。')
            items=obj['items']
            if not isinstance(items,list):raise ValueError()
            lines=[];meta={}
            for item in items:
                line=string(item['text'],4000).strip()
                if len(line.splitlines())!=1 or line in meta:raise ValueError('1件ずつ、重複のない内容を入力してください。')
                until=item.get('until','')
                if until:datetime.date.fromisoformat(until)
                meta[line]=dict(category=string(item.get('category') or '一般',48),pin=item.get('pin') is True,until=until)
                lines.append(line)
            value='\n'.join(lines)
            raw['notes']=value
            tuning(raw)
            db.execute("INSERT OR REPLACE INTO settings VALUES('options',?)",(json.dumps(options),))
            db.execute("INSERT OR REPLACE INTO settings VALUES('memo-index',?)",(json.dumps(meta),))
        return dict(previous=value,items=[dict(text=t,**meta.get(t,{})) for t in dict.fromkeys(value.splitlines()) if t.strip()])

def available(history,text):
    meta=json.loads(history.get('memo-index') or '{}')
    if not meta:return text
    today=datetime.date.today().isoformat()
    return '\n'.join(t for t in text.splitlines() if (meta.get(t,{}).get('until') or today)>=today)

# User-selected web results belong to one conversation. Keep them out of
# common memory, model prompts, settings exchange and plain transcript exports.
RESEARCH_ACTIONS=("researchList","researchKeep","researchRemove")

def spoken_topics(items,term,analyze=None):
    """A speech-only fallback after exact title and query matches fail.

    Compare whole words in the user's saved search terms. Require a kana
    spelling on one side of the differing word. Two different kanji names
    with the same reading are not interchangeable. Don't scan answers or
    page contents, keep an index on disk, or make requests to a provider.
    """
    import re,unicodedata
    if not items or not isinstance(term,str) or not 1<=len(term)<=60:return []
    kana=re.compile(r'[ぁ-ゖァ-ヶー]+')
    japanese=re.compile(r'[ぁ-ゖァ-ヶー一-龯々]+')
    term=unicodedata.normalize('NFKC',term)
    if not japanese.fullmatch(term):return []
    if analyze is None:
        from adapters.reading_engine import engine,installed
        if not installed():return []
        analyze=engine.analyze
    def phonemes(value):
        # Mecari can use a long vowel for an orthographic い or う.
        return re.sub(r'(?<=[おこごそぞとどのほぼぽもよろょ])う','ー',
                      re.sub(r'(?<=[えけげせぜてでねへべぺめれ])い','ー',value))
    seq=analyze(term,wait=True)
    if not seq or seq[0][0] or seq[-1][1]!=len(term) or any(b!=c for (_,b,_),(c,_,_) in zip(seq,seq[1:])):return []
    reading=phonemes(''.join(t[2] for t in seq))
    if len(reading)<3 or not kana.fullmatch(reading):return []
    # The recognizer may render a kana name in kanji and end in the
    # middle of the next compound. Require a complete name AND the literal
    # start and reading of that same compound. Never match by sound alone
    # for two different kanji spellings. Return *all* candidates for ties.
    pieces={}
    for pos,(cut,_,_) in enumerate(seq[1:],1):
        tail=term[cut:]
        name=term[:cut]
        if not re.fullmatch(r'[一-龯々]+',tail):continue
        sound=phonemes(''.join(t[2] for t in seq[:pos]))
        rest=phonemes(''.join(t[2] for t in seq[pos:]))
        if len(sound)>=3 and rest:
            pieces[sound]=(name,tail,rest)
    def contains(query,tokens):
        for i,(start,_,_) in enumerate(tokens):
            sound=''
            prev=start
            for j in range(i,len(tokens)):
                a,b,fragment=tokens[j]
                if prev!=a or not fragment:break
                prev=b
                sound+=fragment
                if len(sound)>len(reading):break
                spelling=query[start:b]
                spoken=phonemes(sound)
                if (spoken==reading and japanese.fullmatch(spelling)
                        and (kana.fullmatch(spelling) or kana.fullmatch(term))):
                    return True
                if spoken in pieces and japanese.fullmatch(spelling):
                    name,tail,rest=pieces[spoken]
                    if not (kana.fullmatch(spelling) or kana.fullmatch(name)):continue
                    if not query.startswith(tail,b):continue
                    end=b
                    following=''
                    for u,v,token in tokens[j+1:]:
                        if u!=end or not token:break
                        following+=token
                        end=v
                        if end>=b+len(tail):break
                    if end>=b+len(tail) and phonemes(following).startswith(rest):return True
        return False
    found=[]
    for item in items:
        q=unicodedata.normalize('NFKC',item['web']['query'])
        if not 1<=len(q)<=1000:continue
        tokens=analyze(q,wait=True)
        if tokens is None:return []  # partial lookup must not resolve a tie
        if contains(q,tokens):found.append(item['key'])
    return found


def _research(db,scope,o):
    owner=ref(scope)
    record='research:'+scope
    row=db.execute('SELECT body FROM settings WHERE name=?',(record,)).fetchone()
    items=json.loads(row[0]) if row else []
    action=o['action']
    if action=='researchList':
        return dict(id=owner,items=items[:1] if o.get('latest') is True else items)
    if o.get('id')!=owner:
        raise ValueError('会話が切り替わりました。元の会話で操作してください。')
    if action=='researchRemove':
        items=[x for x in items if x['key']!=o.get('key')]
        result={}
    else:
        from .web_search import validate_url
        web=o.get('web')
        if (not isinstance(web,dict) or web.get('book')!=owner or
                not isinstance(web.get('sources'),list) or not web['sources']):
            raise ValueError('保存する調査結果を確認してください。')
        links=[]
        for s in web['sources']:
            if not isinstance(s,dict) or s.get('kind') not in ('page','snippet'):
                raise ValueError('出典を確認してください。')
            url=string(s.get('url'),8192)
            validate_url(url)  # Syntax only. No lookup, fetch or page content here.
            links.append(dict(url=url,title=string(s.get('title') or url,8192),kind=s['kind']))
        info=dict(provider=string(web.get('provider'),120),at=string(web.get('at'),64),
                  query=string(web.get('query'),1000),sources=links,book=owner,
                  confirmedPages=sum(x['kind']=='page' for x in links))
        answer=string(o.get('answer'),2000000)
        for x in items:
            if x['web']==info and x['answer']==answer:
                return dict(key=x['key'],duplicate=True)
        key=uuid.uuid4().hex
        items.insert(0,dict(key=key,web=info,answer=answer))
        result=dict(key=key,duplicate=False)
    if items:
        db.execute('INSERT OR REPLACE INTO settings VALUES(?,?)',(record,json.dumps(items,ensure_ascii=False)))
    else:
        db.execute('DELETE FROM settings WHERE name=?',(record,))
    return result


def _term(value):
    if not isinstance(value,str):raise ValueError("検索語を確認してください。")
    return unicodedata.normalize('NFKC',value).strip().casefold()


def _matching(db,scope,query,before=None):
    """Newest first. A cursor is a turn id, never an offset into mutable data."""
    where='scope=?'
    args=[scope]
    if before is not None:
        if type(before)!=int or not 0<before<2**63:raise ValueError('履歴の位置を確認してください。')
        where+=' AND id<?'
        args.append(before)
    for row in db.execute('SELECT id,question,answer,created FROM turns WHERE '+where+' ORDER BY id DESC',args):
        if not query or query in _term(row[1]) or query in _term(row[2]):
            yield row


def _book_index(db,names,title,query,compact):
    """History browsing is independent of the model's recent-turn window."""
    books=[]
    for scope in reversed(names):
        label=title(scope)
        item=dict(id=ref(scope),title=label)
        if query:
            found=next(_matching(db,scope,query),None)
            if not found and query not in _term(label):continue
            if found and compact:
                line=found[1] if query in _term(found[1]) else found[2]
                normalized=unicodedata.normalize('NFKC',line).strip()
                start=max(0,normalized.casefold().find(query)-20)
                item['match']=('…' if start else '')+normalized[start:start+86]+('…' if start+86<len(normalized) else '')
        elif compact:
            ids=db.execute('SELECT id FROM turns WHERE scope=? ORDER BY id DESC LIMIT 2 OFFSET ?',
                           (scope,VISIBLE_TURNS-1)).fetchall()
            if len(ids)>1:item['earlier']=ids[0][0]
        books.append(item)
    return books


def _read_page(db,scope,o):
    # Don't return these turns in the active context or change the selection.
    matches=_matching(db,scope,_term(o.get('query','')),o.get('before'))
    turns=[]
    for ident,q,a,stamp in matches:
        if len(turns)==6:return dict(turns=turns,before=turns[-1]['turn'])
        row=dict(turn=ident,question=q,answer=a,created=stamp)
        delivery=db.execute('SELECT status FROM delivery WHERE turn_id=?',(ident,)).fetchone()
        if delivery and delivery[0]!='complete':row['delivery']=delivery[0]
        turns.append(row)
    return dict(turns=turns,before=None)


def dispatch(h,base,o):
    key='books:'+base
    action=o.get('action','list')
    with h.db() as db:
        db.execute('BEGIN' if action in ('index','page','list','export') else 'BEGIN IMMEDIATE')
        def read(k):
            row=db.execute('SELECT body FROM settings WHERE name=?',(k,)).fetchone()
            return row[0] if row else None
        names=json.loads(read(key) or '{}')
        names.setdefault(base,'')
        scope=read('active:'+base) or base
        if action in RESEARCH_ACTIONS:
            return _research(db,scope,o)
        if action in ('image','images'):
            record='media:'+scope
            keys=json.loads(read(record) or '[]')
            if action=='image' and o['key'] not in keys:
                keys.append(o['key'])
                db.execute('INSERT OR REPLACE INTO settings VALUES(?,?)',(record,json.dumps(keys)))
            return dict(keys=keys)
        def select(book):
            source=next((s for s in names if ref(s)==book),None)
            if not source:raise ValueError('会話が見つかりません。')
            return source
        if action=='page':return _read_page(db,select(o.get('id')),o)
        def pairs(s,before=None):
            return [list(row) for row in db.execute("SELECT t.question,t.answer,d.status,d.completed,d.partial_ms,t.created FROM turns t LEFT JOIN delivery d ON t.id=d.turn_id WHERE t.scope=?"+(' AND t.id<?' if before is not None else '')+' ORDER BY t.id',(s,before) if before is not None else (s,))]
        def title(s):
            r=db.execute('SELECT question FROM turns WHERE scope=? ORDER BY id LIMIT 1',(s,)).fetchone()
            return names[s] or (r[0][:44] if r else '新しい会話')
        if action=='index':
            return dict(id=ref(scope),books=_book_index(db,names,title,_term(o.get('query','')),True))
        def create(rows,label=''):
            s='thread:'+uuid.uuid4().hex
            names[s]=label
            for item in rows:
                q,a,state,done,ms,created=item
                ident=db.execute('INSERT INTO turns(scope,question,answer,created) VALUES(?,?,?,?)',
                    (s,string(q,6000),string(a,2000000),string(created,64))).lastrowid
                if state:
                    if state not in ('complete','pending','interrupted','failed') or type(done)!=int or not 0<=done<=len(a) or type(ms)!=int or ms<0:raise ValueError()
                    db.execute('INSERT INTO delivery VALUES(?,?,?,?)',(ident,state,done,ms))
            return s
        if action=='export':
            return dict(format='standard.chats.1',books=[dict(title=title(s),pairs=pairs(s)) for s in names])
        if action=='restore':
            data=o['data']
            if data['format']!='standard.chats.1' or not data['books']:raise ValueError('履歴ファイルを確認してください。')
            for b in data['books']:scope=create(b['pairs'],string(b['title'],120))
        elif action=='select':
            scope=select(o.get('id'))
        elif action=='new':scope=create([])
        elif action=='branch':
            source=select(o['id']) if 'id' in o else scope
            item=db.execute('SELECT question FROM turns WHERE scope=? AND id=?',(source,o['turn'])).fetchone()
            if not item:raise ValueError('分岐元を選び直してください。')
            scope=create(pairs(source,o['turn']),'分岐 · '+item[0][:45])
        elif action=='append':
            if ref(scope)!=o.get('id'):raise ValueError('会話が切り替わりました。')
            stamp=datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%d %H:%M:%S')
            for q,a in o['pairs']:
                db.execute('INSERT INTO turns(scope,question,answer,created) VALUES(?,?,?,?)',(scope,string(q,6000),string(a,2000000),stamp))
        elif action!='list':raise ValueError('操作を確認してください。')
        if action!='list':
            db.executemany('INSERT OR REPLACE INTO settings VALUES(?,?)',[(key,json.dumps(names)),('active:'+base,scope)])
        books=_book_index(db,names,title,_term(o.get('query','')),False)
    return dict(books=books,id=ref(scope),rows=h.rows(scope))
