"""Strict, single-unit capacity comparisons. No model guesses about missing quantities."""
import re
import unicodedata

_DIGIT="零一二三四五六七八九"
_NUMBER=r"(?:[1-9]\d{0,4}|[一二三四五六七八九]?十[一二三四五六七八九]?|[一二三四五六七八九])"
_LIMIT=re.compile(r"(?:^|[、,。;；\s]|それと|または|それから)([A-Za-z0-9一-龥ァ-ヶーぁ-ん]{1,20}?)(?:の定員は|は|が)(?:定員|最大|上限は?)?("+_NUMBER+r")(人|名|台|個|席)まで")
_COUNT=re.compile(r"(?:(?:参加者|出席者|人数|必要な数|必要数|台数|個数|全部|合計|全員|総勢|利用者|メンバー)(?:は|が|で|合わせて)?(?:[、,]?(?:私|自分|僕|幹事)(?:を入れて|も入れて|を含めて|込みで))?|(?:私|僕|幹事)を(?:入れて|含めて))("+_NUMBER+r")(人|名|台|個|席)(?!まで|以上|以下|前後|か|ぐらい|くらい|なら|だと|と仮定)")
_UNCERTAIN=re.compile(r'仮に|例えば|もしか|例文|[「『“"]|かも|未定|わから|分から|訂正|じゃなく|ではなく|取り消|変更|忘れて|加えて|追加|除く|除いて|以外|減っ|増え|含めず|おそらく|予定より|なさそう|使えな|不可|満席|足りない|入れない|予約済|だけなら|必要ない')

def integer(s):
    if s.isdecimal():
        return int(s)
    if "十" in s:
        a,b=s.split("十")
        return (_DIGIT.index(a) if a else 1)*10+(_DIGIT.index(b) if b else 0)
    return _DIGIT.index(s)

def _unit(unit):
    return "人" if unit=="名" else unit

def capacity(rows,question):
    """Resolve only explicitly labelled limits with one unambiguous criterion."""
    q=unicodedata.normalize("NFKC",question)
    if (not re.search(r"最小|(?:一番|いちばん|なるべく|できるだけ|一番だけ|もっとも|最も)(?:小さ|少な|狭[いく])",q)
            or not re.search(r"全員|入る|入れ[るた]|収まる|収容|全て|全部|足りる|置ける",q)
            or re.search(r"料金|安い|予算|金額|値段|円|混雑|遠い|近い|以外|理由|表に|詳しく|文字|復唱|英語|翻訳|比較して|間違|場合|ならば|優先|やめ|必要な情報",q)):
        return ""
    context=[unicodedata.normalize("NFKC",r["content"]) for r in rows[-6:] if r["role"]=="user"]+[q]
    parts=[]
    for item in reversed(context):
        parts.append(item)
        if len(_LIMIT.findall(item))>1:
            break
    body="。".join(reversed(parts))
    if _UNCERTAIN.search(body):
        return ""
    limits=list(_LIMIT.finditer(body))
    if not 2<=len(limits)<=5:
        return ""
    unit=_unit(limits[0][3])
    names={m[1] for m in limits}
    if len(names)!=len(limits) or any(_unit(m[3])!=unit or
            re.search(r"^(?:私|僕|これ|それ|あれ|定員|参加者|人数|合計|上限|全部|全員)|[はがを、。！？]",m[1]) for m in limits):
        return ""
    left=_LIMIT.sub("",body)
    counts={integer(m[1]) for m in _COUNT.finditer(left) if _unit(m[2])==unit}
    if not counts:
        # A figure stated without a known label might still be the requested number.
        if re.search(_NUMBER+r"(?:人|名|台|個|席)",left) or any(re.search(_NUMBER+r"(?:人|名|台|個|席)",x) for x in context[:-len(parts)]):
            return ""
        return {"人":"全部で何人集まる予定？","台":"全部で何台必要？","個":"全部でいくつ入れたい？","席":"全部で何席必要？"}[unit]
    if len(counts)!=1 or re.search(_NUMBER+r"(?:人|名|台|個|席)",_COUNT.sub("",left)):
        return ""
    need=counts.pop()
    sizes=sorted((integer(m[2]),m[1]) for m in limits if integer(m[2])>=need)
    if not sizes or len(sizes)>1 and sizes[0][0]==sizes[1][0]:
        return ""
    maximum,name=sizes[0]
    return f"{name}だね。{maximum}{unit}まで入るから、{need}{unit}なら収まるよ。"
