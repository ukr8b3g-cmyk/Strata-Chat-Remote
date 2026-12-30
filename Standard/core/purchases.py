"""Exact spoken quantities and small purchases. No model- or store-specific prices."""
import re


def amount(s):
    if s.isdecimal():
        return int(s)
    if not re.fullmatch(r"(?:[一二三四五六七八九]?千)?(?:[一二三四五六七八九]?百)?(?:[一二三四五六七八九]?十)?[一二三四五六七八九]?",s):
        return None
    total=digit=0
    for c in s:
        if c in "十百千":
            total+=(digit or 1)*{"十":10,"百":100,"千":1000}[c]
            digit=0
        else:
            digit="零一二三四五六七八九".index(c)
    return total+digit


NUMBER=r"([0-9一二三四五六七八九十百千]{1,6})"
_SEPARATOR=r"[、。,]?"
_UNIT=r"(個|本|枚|冊|袋|箱|台|杯|つ|人|名|点|着|足|組|玉|通|パック|束)"
_AMOUNT=r"(?:いくら|何円)(?:ですか|かな|になる|になりますか|になるかな)?"
_SUM=r"(?:(?:合計金額|合計|代金)(?:で|は|って)?(?:"+_AMOUNT+r")?|(?:(?:全部で|合わせて|あわせて))?"+_AMOUNT+r")"
_PAID=(r"(?:じゃあ|では|それなら|その場合)?"+_SEPARATOR+r"(?:(?:レジ|窓口)(?:で|に))?"+NUMBER+
       r"円を?(?:払(?:ったら|うと|いました|った|って)|(?:出|だ)(?:したら|すと|しました|して|した))"+_SEPARATOR+
       r"(?:お?(?:釣り?|つり)(?:は|が)"+_AMOUNT+r"|いくら(?:戻って|返って)くる(?:の|んですか)?)")
_SPLIT=(NUMBER+r"人で(?:同じ(?:額|金額)ずつ|均等に)?(?:割り勘|割勘|分け|割)(?:にしたら|にすると|すると|たら|ると|ったら|って)?"+
        _SEPARATOR+r"[1一]人(?:あたり|当たり|分)?(?:は|で)?"+_AMOUNT)
_PRODUCT=re.compile(
    r"(?:(?:税込み?|消費税込み?)(?:で)?[、,]?|(?:税金|税|消費税)(?:は|を)考えないで(?:ね)?[。、,]?)?"
    r"(?:(?:[一1]"+_UNIT+r"|ひと(つ))(?:あたり|当たり|は|が)?[、,]?)?"+NUMBER+
    r"円の([ぁ-んァ-ヶ一-龯ー]{1,16})を[、,]?(?:大人)?"+NUMBER+_UNIT+r"(分)?"
    r"(?:買(?:ったら|ったよ|ったの|った|って|いました|います|うの|うと|うよ|う|うなら)|お願い|ください)?"+
    _SEPARATOR+r"(.{1,58})")
_BY_UNIT=re.compile(
    r"[1一]"+_UNIT+r"(?:あたり|当たり|につき)"+NUMBER+r"円(?:かかる|かかります|です|だ|します)(?:んだ|よ|の|んです)?[、,。]?"
    r"([ぁ-んァ-ヶ一-龯ー]{1,16})を[、,]?"+NUMBER+_UNIT+
    r"(?:出したら|出すと|買ったら|買うと|送ったら|送ると|頼むと|だと|注文すると)[、,。]?(.{1,58})")
_EVEN=re.compile(r"(?:(?:合計|全部足|合算)して(?:から)?[、,]?)?"+NUMBER+
    r"人で(?:均等に|同じ額ずつ)?(?:割ると|割ったら|割って|分けると|分けたら)[、,]?"
    r"(?:ぴったり|ピッタリ|余り(?:が)?(?:なく|なしで)|ちょうど)(?:分けられ(?:る|ますか)|割り切れ(?:る|ますか)|割れ(?:る|ますか))")
_CONTAINER=re.compile(r"[一1](箱|袋|パック|束)(?:あたり|当たり|に|の)?(?:入ってい?る|入る)?(?:個数|本数|枚数|数|中身の数|入り数)"
                      r"(?:が|は|を)?(?:まだ)?(?:分からない|わからない|知らない|不明|わかりません|分かりません)(?:よ|んだ|んです|の|です)?")
_PACK_SIZE=re.compile(r"(?:[一1](箱|袋|パック|束)(?:に|あたり|当たり|は)?[、,]?)"+NUMBER+_UNIT+
                     r"(?:ずつ)?(?:入ってい?る|入ってます|入っています|入り)?(?:よ|だよ|です|なんだ|だ|だね|なの)?")
_PRECISE=re.compile(r"(?:[。?!、,]*(?:端数(?:を|は)?)?(?:丸めずに|丸めないで|切り捨てずに|そのまま)"
                    r"(?:答えて|教えて|お願い|計算して)?(?:ね|ください)?)")
_EXTRAS=re.compile(r"引|割|税|ポイント|安売り|セール|特価|おまけ|セット|ずつ|半額|還元|他|別|無料|送料|円|以上|未満|およそ|約|クーポン|値上|と|未定|ではな|以外")
_PERCENT=NUMBER+r"(割|%|パーセント)引(?:き)?"
_DISCOUNT=re.compile(
    r"(?:定価(?:が|は)?|値段(?:が|は)?)?"+NUMBER+
    r"円(?:(?:の|に|から|が|を|で)|の(?:品物|商品|服|本)(?:が|を|は))?"+_SEPARATOR+_PERCENT+
    r"(?:の(?:札|シール)(?:が|は)(?:付|つ)いて(?:いる|る)(?:よ)?|です|だよ|にしたら|だと|なら|だとしたら|後(?:の値段)?は|で|の値段は|は)?"+
    _SEPARATOR+r"(?:"+_AMOUNT+r"|いくらで買える|いくら払えばいい|は)")
_NEW_RATE=re.compile(
    r"(?:(?:あっ?|ごめん|訂正|今のは|じゃあ|では)[、,。]*){0,3}(?:(?:割引率|割引き?)(?:が|を)(?:違った|訂正|変わった|間違えた|間違ってた)[、,。?]*)?"+
    _PERCENT+r"(?:だと|なら|だとしたら|にしたら|だったら)"+_SEPARATOR+_AMOUNT)


def _change(total, paid):
    if paid is None:return ""
    left=paid-total
    return f"{left}円です。" if left>=0 else f"{-left}円足りません。"


def _sale(base, rate, unit, *, precise=False):
    if not base or not rate:return ""
    percent=rate*(10 if unit=="割" else 1)
    if percent>100:return ""
    price,remainder=divmod(base*(100-percent),100)
    # No implicit rounding rule, and no tax, points or second discount.
    if not remainder:return f"{price}円です。"
    if precise:
        fraction=f"{remainder:02d}".rstrip("0")
        return f"計算上は{price}.{fraction}円です。"
    return ""


def _bill(q):
    if not re.search(r'安売り|特価|税|引|割引|ポイント|バーゲン|セール|クーポン|半額|セット|値上|キャッシュ|還元|おまけ|無料|円分',q):
        q=re.sub(r'^(?:(?:駅前|近所|学校|商店街|駅|地元|近く)の)?(?:[ぁ-んァ-ヶ一-龥ー]{0,6}屋さん|コンビニ|スーパー|売店|お店|店)で[、,]?', '',q)
    if line:=_BY_UNIT.fullmatch(q):
        unit,price,label,count,counter,ask=line.groups()
        price,count=amount(price),amount(count)
        if _EXTRAS.search(label) or unit!=counter or not price or not count:return None
        return price*count,ask
    item=_PRODUCT.fullmatch(q)
    if not item:return None
    unit,spoken,price,name,count,counter,part,ask=item.groups()
    unit=unit or spoken
    if (unit and unit!=counter and {unit,counter} not in ({"つ","個"},{"人","名"})
            or part and counter not in ("人","名")
            or counter in ("人","名") and not (part or unit in ("人","名"))
            or _EXTRAS.search(name)):return None
    price,count=amount(price),amount(count)
    if not price or not count:return None
    return price*count,ask


def _boxed(q):
    """A price per item is not a price per bag or box."""
    item=_PRODUCT.fullmatch(q)
    if not item:return
    unit,spoken,price,name,count,counter,part,ask=item.groups()
    unit=unit or spoken
    if (unit not in ("つ","個","本","枚","冊","点","足","通") or counter not in ("箱","袋","パック","束")
            or part or _EXTRAS.search(name) or "入り" in name):return
    price,count=amount(price),amount(count)
    if not price or not count:return
    query=re.fullmatch(r"(?:"+_SUM+r")(?:[?!。、,]*(.{0,49}))?",ask)
    if not query:return
    return unit,price*count,counter,query[1] or ""


def _contents(q,prior):
    parts=_boxed(q)
    if not parts and re.fullmatch(_PACK_SIZE,q) and prior:
        parts=_boxed(prior)
        if parts:
            unit,total,box,earlier=parts
            if earlier and not _CONTAINER.fullmatch(earlier):return ""
            parts=unit,total,box,q
    if not parts:return ""
    unit,total,box,suffix=parts
    size=_PACK_SIZE.fullmatch(suffix)
    if size and size[1]==box and (size[3]==unit or {unit,size[3]}=={"つ","個"}):
        qty=amount(size[2])
        if qty:return f"合計{total*qty}円です。"
    return ""


def clarification(q):
    """When only the package count is known, ask for the missing measurement."""
    if re.fullmatch(r"(?:今|さっき|前)の(?:お金の話|金額|値段|合計)(?:を|は)?(?:使わないで|忘れて)(?:ね|ください)?[。、,]*(?:あの|えっと)?[、,]?"+
                    NUMBER+r"円(?:を)?(?:出したら|払ったら)(?:お?(?:つり|釣り)は)?いくら(?:返ってくる|戻ってくる|ですか)",q):
        return "今回の合計はいくらですか？"
    parts=_boxed(q)
    if not parts:return ""
    unit,_,box,suffix=parts
    what='何'+('個' if unit=='つ' else unit)
    if not suffix:return f"1{box}に{what}入っていますか？"
    missing=_CONTAINER.fullmatch(suffix)
    if missing and missing[1]==box:
        return f"1{box}に{what}入っているかで、合計が変わります。"
    return ""


def _discount(q):
    precise=False
    cue=_PRECISE.search(q)
    if cue and cue.end()==len(q):
        q=q[:cue.start()]
        precise=True
    if re.search(r"計算上(?:は|で|だと|の金額は)?(?=いくら|何円)",q):
        q=re.sub(r"計算上(?:は|で|だと|の金額は)?","",q)
        precise=True
    return _DISCOUNT.fullmatch(q),precise


# "各班に9枚ずつ" describes the same quantity for each group. Neither
# the price of a single item nor the count comes from an assistant reply.
_DISTRIBUTE = re.compile(
    r"(?:(?P<group>班|チーム|グループ|クラス|組|テーブル|箱|袋)(?:は|が|を)(?:全部で)?"
    r"(?P<count>"+NUMBER+r")(?:つ|個|(?P=group))?(?:で|あって|あります|あるよ|です)?[。、,]?"
    r"(?:各(?P=group)|(?:一|1)(?P=group)(?:あたり|につき)?)(?:に|は|には)?"
    r"|(?P<people>"+NUMBER+r")(?:人|名)(?:に|には|がそれぞれ|で一人あたり|で1人につき))"
    r"[、,]?(?:(?P<item>[一-龥ぁ-んァ-ヶー]{1,12}?)(?:が|を|は))?"
    r"(?P<each>"+NUMBER+r")(?P<unit>"+_UNIT+r")(?:ずつ|づつ)"
    r"(?:必要(?:です|なんだ|なの|だよ|だ|になります)?|(?:あげ|配り|渡し|用意し|準備し|入れ|買い)(?:ます|たい|たよ|ました)|渡す|配る|入れる|買う|用意する|準備する)?"
    r"[。、,]?(?:合計|全部|合わせて|あわせて)(?:で|は)?何(?P=unit)(?:かな|ですか|になる|必要|になりますか|必要ですか)?")
_EACH_COST = re.compile(
    r"(?:じゃあ|では|ちなみに)?[。、,]?(?:一|1)(?P<unit>"+_UNIT+r")"
    r"(?:あたり|当たり|につき)?(?:の?(?:値段|単価|価格|代金))?(?:は|が)?"
    r"(?P<price>"+NUMBER+r")円(?:だよ|です|なら|だと|として|だ|で)?[。、,]?"+_SUM)
_NEED_COST = re.compile(
    r"(?:じゃあ|では)?[。、,]?(?:それ|これ|その分|この分)"
    r"(?:を(?:用意|購入|準備)するのに|を買うのに|だと|だと合計で|は|は全部で|を買うと)"
    r"[、,]?(?:いくら|何円)(?:(?:かかる|掛かる|になる|になります|かかります)(?:の|か|かな)?)?"
    r"(?:[。、,]?(?:今の情報|今の条件|これだけ|これ)(?:だけ)?で(?:も)?(?:わかる|分かる|分かりますか|わかりますか))?")


def _supplies(q):
    m=_DISTRIBUTE.fullmatch(q)
    if not m:return
    if m['unit'] in ('人','名') or re.search(
            r'必要|残り|うち|予備|訂正|以外|じゃな|別|足り|不足|少なくとも|以上|追加|それぞれ|約|たぶん|を|が|は|または|ほか|[一二三四五六七八九十百千]',
            m['item'] or ''):return
    count,each=amount(m['count'] or m['people']),amount(m['each'])
    if count and each:return count*each,m['unit']


_ORDER=re.compile(r"([ぁ-んァ-ヶ一-龯ー]{1,16})は[一1]"+_UNIT+_SEPARATOR+NUMBER+
    r"円で"+_SEPARATOR+NUMBER+_UNIT+r"(?:作る|買う|注文する|頼む|印刷する)(?:予定|つもり)?(?:です)?"+_SEPARATOR+_SUM)
_RECOUNT=re.compile(r"(?:(?:あっ?|いや|ごめん|訂正)"+_SEPARATOR+r")?"+NUMBER+_UNIT+
    r"(?:じゃなくて|ではなくて|ではなく)"+_SEPARATOR+NUMBER+_UNIT+r"(?:にしたら|なら|だと)"+_SEPARATOR+_SUM)


def _order_cost(line,revision=''):
    order=_ORDER.fullmatch(line)
    if not order:return
    name,unit,price,count,counter=order.groups()
    price,count=amount(price),amount(count)
    if not price or not count or unit!=counter or _EXTRAS.search(name):return
    if revision:
        change=_RECOUNT.fullmatch(revision)
        if not change or change[2]!=unit or change[4]!=unit or amount(change[1])!=count:return
        count=amount(change[3])
        if not count:return
    return price*count


def supplies(q,previous='',before=''):
    """Use one allocation, optionally separated from its price by a question about that price."""
    if not q or len(q)>160:return ''
    if '円' in q:
        if total:=_order_cost(q):return f'合計{total}円です。'
        if previous and (paid:=re.fullmatch(_PAID,q)):
            total=_order_cost(previous) or _order_cost(before,previous)
            if total:return _change(total,amount(paid[1]))
    elif previous and (total:=_order_cost(previous,q)):
        return f'合計{total}円です。'
    if 'ずつ' in q or 'づつ' in q:
        if found:=_supplies(q):return f'{found[0]}{found[1]}です。'
    if not previous:return ''
    asking=_NEED_COST.fullmatch(q)
    priced=_EACH_COST.fullmatch(q)
    if not asking and not priced:return ''
    line=before if priced and _NEED_COST.fullmatch(previous) else previous
    supply=_supplies(line)
    if not supply:return ''
    total,unit=supply
    if asking:return f'{total}{unit}分ですね。1{unit}あたりの値段が分かれば、代金を計算できます。'
    price=amount(priced['price'])
    if priced['unit']==unit and price is not None:
        return f'{total}{unit}で{total*price}円です。'
    return ''


def answer(q, prior=""):
    """Handle a single priced item, explicit payment/split, or a revised rate.
    Reuse only the immediately preceding user request when it specified
    the original unambiguous bill. Never infer a price from an AI reply.
    """
    if not q or len(q)>200 or ("円" not in q and not prior):return ""
    if "引" in q or prior and _PRECISE.fullmatch(q):
        if prior and re.fullmatch(r"(?:あ|では|今のは|ごめんね?)?[。、,]*(?:割引き?|値引き)(?:はなしで|じゃなくて|ではなくて|しないで)[、,。]*(?:定価|元の値段|値段そのまま)(?:だといくら|で(?:計算して|お願い)(?:ね|ください)?)",q):
            old=_discount(prior)[0]
            if old and _sale(amount(old[1]),amount(old[2]),old[3],precise=True):
                return f"割引前は{amount(old[1])}円です。"
        sale,precise=_discount(q)
        if not sale and prior and _PRECISE.fullmatch(q):
            sale=_discount(prior)[0]
            precise=True
        if sale:
            return _sale(amount(sale[1]),amount(sale[2]),sale[3],precise=precise)
        changed=prior and _NEW_RATE.fullmatch(q)
        if changed and (old:=_DISCOUNT.fullmatch(prior)):
            if not _sale(amount(old[1]),amount(old[2]),old[3]):return ""
            return _sale(amount(old[1]),amount(changed[1]),changed[2])
        return ""
    if contains:=_contents(q,prior):return contains
    bill=_bill(q)
    if bill:
        total,ask=bill
        if re.fullmatch(_SUM,ask):return f"{total}円です。"
    elif prior and (_EVEN.fullmatch(q) or re.fullmatch(_PAID+'|'+_SPLIT,q)):
        old=_bill(prior)
        if not old or not re.fullmatch(_SUM,old[1]):return ""
        total,ask=old[0],q
    else:return ""
    if even:=_EVEN.fullmatch(ask):
        people=amount(even[1])
        if not people:return ""
        share,left=divmod(total,people)
        if not left:return f"はい、一人{share}円ずつです。"
        return f"ぴったりには分けられません。{total}円を一人{share}円ずつにすると、{left}円余ります。"
    if paid:=re.fullmatch(_PAID,ask):
        return _change(total,amount(paid[1]))
    if split:=re.fullmatch(_SPLIT,ask):
        people=amount(split[1])
        if people and total%people==0:
            return f"一人{total//people}円です。"
    return ""
