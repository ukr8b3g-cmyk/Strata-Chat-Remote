"""High confidence checks of the user's immediately preceding assertion.

Never infer a personal fact from an assistant reply. Abstain on ambiguous
statements or requests for any transformation besides plain confirmation.
"""
import re
import unicodedata

_BLOCK = re.compile(r'[:【「『“"\n?？]|たとえば|例えば|取り消|無視|忘れ|仮に|仮定|もし|かも|なら|だろう|たぶん|はず|らしい|だって|と言|という|言われ|と聞|予定|つもり|思う|誰か|未定|決めていない|候補|相談|考えて|つもり|ほしい|お願い|教えて|じゃなく|ではなく|非公開|秘密')
_PERSON = r"(?:私|僕|俺|わたし|ぼく|自分|父|母|姉|妹|兄|弟|祖父|祖母|叔父|叔母|伯父|伯母|息子|娘|友達|友人|夫|妻|先生|同僚|上司|先輩|後輩|[一-龥ァ-ヶーA-Za-z]{1,8}(?:さん|くん|君|ちゃん|先生))"
_WHO = re.compile(r"(?P<action>[一-龥ぁ-んァ-ヶー]{2,18})(?:の|人)(?:は|って)?[、, ]*(?:誰|だれ)(?:だった|でした|ですか|だ|かな)?(?:っけ|っけな|の)?[。?!！？]*")
_SUBJECT = re.compile(r"(?:^|[、,。 ])("+_PERSON+r")(?:は|が)")
_LABEL = r"(?:宛先|送付先|送り先|配送先|届け先|荷物|中身|品名|数量|色|背景色|文字色|サイズ|個数|本数|冊数|担当者|担当|宛名|件名|題名|納品先|納品物|持ち物|予算|素材|材料|形式|保存先)"
_VALUE = r"[一-龥ぁ-んァ-ヶーA-Za-z0-9０-９々]{1,30}?"
_FACT = re.compile(r"("+_LABEL+r")(?:は|が)("+_VALUE+r")(?:だよ|です|で|だね|に決定)?")
_EDIT = re.compile(r"(?:訂正|変更|修正)[、, ]*("+_LABEL+r")(?:だけ)?(?:を|は)("+_VALUE+r")に(?:して|する|変更)?")
_QUOTE = re.compile(r'[「『“"][^」』”"\n]{1,120}[」』”"]')
_ALIASES = {"宛先":"配送先","送り先":"配送先","届け先":"配送先","送付先":"配送先","担当":"担当者"}

def actor(statement,q):
    match=_WHO.fullmatch(q)
    if not match:
        return ""
    action=match["action"]
    if not re.search(r"(?:てる|た|だ|する|ます|いる|る)$",action):
        return ""
    subjects=list(_SUBJECT.finditer(statement))
    if len(subjects)!=1 or statement.count(action)!=1:
        return ""
    who=subjects[0]
    remainder=statement[who.end():].rstrip("。、!?！ ")
    head,sep,tail=remainder.partition(action)
    if (not sep or len(head)>30 or re.search(r"[、。,]|[はが]|によって|代わり|一緒|だけど|と言|手伝|依頼|"+_PERSON+r"(?:に|と|の)",head)
            or not re.fullmatch(r"(?:よ|ね|の|んだ|んです|んだよ|んだよね|んだね|よね)?",tail)):
        return ""
    person=who[1]
    if person in ("私","僕","俺","ぼく","わたし","自分"):
        return "あなた自身だよ。"
    if person in ("父","母","兄","姉","弟","妹","祖父","祖母","叔父","叔母","伯父","伯母"):
        person={"父":"お父","母":"お母","姉":"お姉","兄":"お兄","祖父":"おじい","祖母":"おばあ"}.get(person,person)+"さん"
    return person+"だよ。"

def fields(statement,q):
    """Check a compact, explicit list, with either one edit or an explicit no-change."""
    if (not re.search(r"確認して(?:ください)?[。!?]*$",q)
            or not re.search(r"含め|すべて|全部|両方|まとめて|それぞれ|他の項目も",q)):
        return ""
    parts=[p for p in re.split(r"[、。,]",statement) if p]
    if not 2<=len(parts)<=4:
        return ""
    values={}
    for p in parts:
        m=_FACT.fullmatch(p)
        if not m or re.search(r"しな|にする|じゃない|いらない|ではない|できない|禁止|しない|やめ|口外|変更|ください|指示|実行",m[2]):
            return ""
        label=_ALIASES.get(m[1],m[1])
        if label in values:
            return ""
        values[label]=(m[1],m[2])
    instructions=_QUOTE.sub("□",q)
    clauses=[x for x in re.split(r"[。!?]",instructions) if x]
    if len(clauses)!=2:
        return ""
    command,confirm=clauses
    if re.search(r"変え|変更|訂正|取り消|修正|代わり|除[外い]|以外|やめ|まだ|でなく|新しい|仮|送信|実行|書い|英語",confirm):
        return ""
    edit=_EDIT.fullmatch(command)
    if edit:
        name=_ALIASES.get(edit[1],edit[1])
        if name not in values or re.search(r"しない|取り消|しなく|ではなく|じゃなく|未定|せず|しません|ほしい|以前|同じ|変更前",edit[2]):
            return ""
        values[name]=(values[name][0],edit[2])
    elif not re.fullmatch(r"□(?:は|って)?(?:単なる|ただの)?(?:例文|例|引用|仮の話)(?:で|だから|なので)?[、, ]*(?:実際は|今回は)?(?:変更しない|変更しません|変えない|変えません)(?:よ|でね|で)?",command):
        return ""
    return "、".join(k+"は"+v for k,v in values.values())+"です。"

_UNIT = r"(?:個|本|枚|冊|台|人|匹|羽|件|着|足|組)"
_NOUN = r"[一-龥々ぁ-んァ-ヶー]{1,12}"
_HOW_MANY = re.compile(
    r"(?:さっき[、, ]*)?(?:その(?P<place>"+_NOUN+r")には[、, ]*)?"
    r"(?:(?:今|いま)(?:は)?[、, ]*)?(?:(?P<topic>"+_NOUN+r")(?:は|が)[、, ]*)?"
    r"何(?P<unit>"+_UNIT+r")(?P<verb>いる|ある)(?:って|と)(?:私が|私|僕が)?言った(?:っけ|かな)?[。?!]*")
_COUNT = re.compile(
    r"(?:今は|まだ|いまは)?(?P<fact>(?P<topic>"+_NOUN+r")(?:は|が)"
    r"(?P<amount>[0-9]{1,6}|[一二三四五六七八九十百千万〇零]{1,8})(?P<unit>"+_UNIT+r")"
    r"(?P<verb>いる|ある|もいない|もない))(?:よ|よね|んだ|んだよ|んです|の)?[。!]*")


def quantity(history,statement,q):
    """Quote an explicitly stated count. Never infer a count from silence or a prior reply."""
    ask=_HOW_MANY.fullmatch(q)
    if not ask or not (ask["place"] or ask["topic"]):
        return ""
    clauses=[x.strip() for x in re.split(r"[、,。]",statement) if x.strip()]
    if not clauses or len(clauses)>2:
        return ""
    if len(clauses)==2 and (not re.search(r"けど$|けれど$|けれども$",clauses[0])
                            or re.search(r"に(?:は)?|[0-9一二三四五六七八九十]|他の|別の|そっち|ここ|あそこ",clauses[0])):
        return ""
    fact=_COUNT.fullmatch(clauses[-1])
    if not fact or fact['unit']!=ask['unit'] or ask['topic'] and fact['topic']!=ask['topic']:
        return ""
    if re.search(r"には|では|の|ほか|[はが]|ほぼ|大体|およそ|約|恐らく|たぶん",fact["topic"]):
        return ""
    if fact['verb'].startswith("も") and fact['amount'] not in ("1","一"):
        return ""  # 三人もいない does not establish a number.
    if ask['verb']!={"もない":"ある","もいない":"いる"}.get(fact['verb'],fact['verb']):
        return ""
    if ask["place"]:
        if len(history)<4 or history[-4]["role"]!="user":
            return ""
        prior=history[-4]["content"]
        if (_BLOCK.search(prior) or prior.count(ask["place"])!=1 or len(prior)>100
                or re.search(r"ほか|別の|[とや]|複数|[二三四五六七八九十2-9](?:台|つ|個|基|か所)",prior)):
            return ""
    return fact["fact"]+"って言ってたよ。"


_ACTION=r"買った|選んだ|借りた|持ってきた|注文した|受け取った|頼んだ|予約した|作った|持っていく"
_CHANGE=re.compile(r"(?:訂正[、, ]*)?(?P<act>"+_ACTION+r")のは[、, ]*(?P<old>"+_VALUE+r")"
                   r"(?:じゃ|では)なく(?:て)?[、, ]*(?P<new>"+_VALUE+r")(?:だった|だ|です)(?:よ|ね)?[。.!！]*")
_REPORT_DATE=re.compile(r"(?:今[、, ]*)?(?:[^「」『』。、,!?]{1,20}(?:を|で))?(?:確認したら|見たら|調べたら)[、, ]*"
                        r"(?:[一-龥々ァ-ヶー]{1,12}を)?(?:送った|出した|受け取った|届けた|渡した|返した|払った|買った|予約した|届いた)"
                        r"のは[、, ]*(?P<day>おととい|一昨日|昨日|きのう|今日|きょう|先週|先月)(?:だった|でした|だ|です)(?:よ|ね)?[。.!！]*")


def replacement(value):
    m=_CHANGE.fullmatch(value)
    if not m or m['old']==m['new']:
        return None
    if any(_BLOCK.search(s) or re.search(r"ない|なかった|不明|未定|じゃ|では|とか|または|かどうか|だそう|かもしれ|以外|確か|だけど|[かをが]$|人の|の分|と話し|方だ|ようだ|でなく",s)
           for s in (m["old"],m["new"])):
        return None
    return m


# A contrast like 「書類を渡すのは A さんじゃなくて B さん」 can
# refer to either side of the exchange. Confirm only the corrected name.
_HANDOFF = re.compile(
    r"(?:(?:あのさ|あの|ええと|えっと|あ|訂正|ごめん)[、, ]*)?"
    r"(?P<obj>[一-龯ァ-ヶA-Za-z0-9ー]{1,12}を)?(?P<verb>渡す|届ける|送る|預ける|返す|貸す|見せる|教える|伝える)のは[、, ]*"
    r"(?P<old>[一-龯ァ-ヶー]{1,10}(?:さん|くん|君|ちゃん))(?:じゃ|では)なく(?:て)?[、, ]*"
    r"(?P<new>[一-龯ァ-ヶー]{1,10}(?:さん|くん|君|ちゃん))(?:だった|でした|だ|です)(?:よ|ね)?[。!]*")


_TRANSFERRED = dict(渡す="渡した",届ける="届けた",送る="送った",預ける="預けた",返す="返した",
                    貸す="貸した",見せる="見せた",教える="教えた",伝える="伝えた")


def handoff_reference(history, value):
    """Confirm which name was mentioned, not whether they gave or received something."""
    def contrast(s):
        m=_HANDOFF.fullmatch(s.rstrip("?"))
        if m and m["old"]!=m["new"] and not re.search("仮|秘密|非公開|もし|たぶん|お願い|だけ|例文",s):
            return m

    q=unicodedata.normalize('NFKC',value).strip()
    if not re.search("誰|だれ|じゃなく|ではなく",q):return ""
    recent=[unicodedata.normalize('NFKC',x["content"]).strip() for x in history if x["role"]=="user"]
    if q.endswith("?") and (m:=contrast(q)):
        # Speech recognizers infer question marks. With no prior evidence,
        # a question must not be turned into a confirmed assignment.
        if not any(m['verb'] in s or m['new'] in s or m['old'] in s for s in recent):
            return m["new"]+"のほう、ということかな？"
        return ""
    if not recent or len(q)>96 or not re.search("誰|だれ",q):
        return ""
    ask=re.fullmatch(r"(?:(?:あの|じゃあ|それじゃ|では)[、, ]*)?(?P<thing>[一-龯ァ-ヶA-Za-z0-9ー]{1,12}を)?"
                     r"(?P<verb>渡す|届ける|送る|預ける|返す|貸す|見せる|教える|伝える)(?:予定)?なのは[、, ]*(?:誰|だれ)(?:だった|ですか|だ)?(?:っけ)?[?。]*",q)
    if not ask:return ""
    for offset,line in enumerate(reversed(recent[-2:])):
        m=contrast(line)
        if not m:continue
        if m['verb']!=ask['verb'] or ask['thing'] and ask['thing']!=m['obj']:return ""
        if any(m['verb'] in v or m['new'] in v or m['old'] in v for v in recent[:-offset-1]):return ""
        if offset:
            # Only bridge a denial of having mentioned completion, never a new event.
            if not re.fullmatch(re.escape(m['new'])+r"(?:に|が)"+re.escape(m['obj'] or '')+
                _TRANSFERRED[m['verb']]+r"(?:とは|って)[、, ]*まだ言って(?:い)?ない(?:よね|ね)?[。?]*",recent[-1]):
                return ""
        if line.endswith('?'):return m['new']+"の名前が出たけど、どちらに決まったかはまだ聞いていないよ。"
        return m['new']+"の名前が出ていたよ。"
    return ""


# いった can mean both 行った and 言った. Keep the transcript intact.
# A destination can be known even though the trip has not happened.
_NOT_YET = re.compile(
    r"(?:(?:いや|いえ|ううん|いやいや|違うよ)[、, ]*)?まだ行って(?:い)?(?:ない(?:んだ|よ|んです|の)?|ません)[。、! ]+"
    r"(?:行き先|目的地|行くところ)(?:は|なら)[、, ]*(?P<place>[一-龥々ヶケァ-ヴー]{1,12})(?:だ(?:よ|ね)?|です(?:よ|ね)?|なんだ|なの)[。!]*")
_DEST_QUERY = re.compile(
    r"(?:どこ(?:へ|に)行く(?:予定|つもり)|(?:行き先|目的地)はどこ)(?:なん)?(?:だっけ|でしたっけ|って言ったっけ|ですか)?[。?]*")


def future_trip(value):
    trip=_NOT_YET.fullmatch(value)
    if trip and not re.search(r"未定|秘密|内緒|不明|非公開|変更|中止|未確定|候補|白紙|未決|未発表|未指定|未確認",trip["place"]):
        return trip["place"]
    return ""


def confirmation(value):
    """Acknowledge only a complete contrast or a dated result reported by the speaker."""
    s=unicodedata.normalize("NFKC",value).strip()
    if place:=future_trip(s):return "これから"+place+"に行くんだね。"
    names=_HANDOFF.fullmatch(s)
    if names and names['old']!=names['new'] and not re.search('仮|秘密|非公開|もし|たぶん|お願い|だけ|例文',s):
        return names['new']+"のほうだね。"
    m=replacement(s)
    if m:
        return m['act']+"のは"+m['new']+"なんだね。"
    m=_REPORT_DATE.fullmatch(s)
    if m and not _BLOCK.search(s):
        return m['day']+"だったんだね。"
    return ""


# An exclusion is specific to its object. It proves neither an alternative
# purchase nor a blanket "nothing". Only quote a simple first-person report.
_NEGATED = {
    "買った":("買わなかった","買|購入|手に入れ|レジ|支払"),
    "借りた":("借りなかった","借|貸出|貸し出し"),
    "食べた":("食べなかった","食|召し上が|口にした"),
    "飲んだ":("飲まなかった","飲|口にした"),
    "注文した":("注文しなかった","注文|頼ん|オーダー"),
    "頼んだ":("頼まなかった","注文|頼|オーダー"),
    "選んだ":("選ばなかった","選|決め|にした|採用"),
    "読んだ":("読まなかった","読"),
    "撮った":("撮らなかった","撮|写し"),
}
_OBJECT_QUESTION=re.compile(r"(?:(?:私|僕|俺|わたし)が[、, ]*)?何を("+ "|".join(_NEGATED) +
                           r")(?:か[、, ]*覚えて(?:い)?(?:る|ますか)|ん?だっけ|って言ったっけ|のかな)[?。!]*")


def excluded_object(history,statement,q):
    m=_OBJECT_QUESTION.fullmatch(q)
    if not m:return ""
    verb,markers=_NEGATED[m[1]]
    report=re.fullmatch(
        r"(?:(?:あっ?|そういえば|結局|でも|ちなみに|それで)[、, ]+)?"
        r"(?:(?:私|僕|俺|わたし)(?:は|が)[、, ]*)?("+_VALUE+r")(?:は|を)[、, ]*"+verb+
        r"(?:んだ|んです|の)?(?:よ|ね|よね)?(?:[。!、, ]+(.*))?",statement)
    if not report:return ""
    obj,after=report.groups()
    if (re.search(r"は|けど|じゃ|が|だけ|しか|ても|でも|以外|[をもでに]$|さん|くん|ちゃん|"+_PERSON,obj)
            or re.search(markers+r"|ほか|他に|けど|その代わり|しかし|でも|ただし|かわりに|別の|あとは|それから|結局|訂正|やっぱり|実は|って|とか|代わり",after or "")
            or any(re.search(markers,x["content"]) for x in history[:-2] if x["role"]=="user")):
        return ""
    return obj+"は"+verb+"って聞いたよ。"


def lookup(history,q):
    if len(history)<2 or len(q)>140 or history[-2]["role"]!="user" or history[-1]["role"]!="assistant":
        return ""
    s=unicodedata.normalize("NFKC",history[-2]["content"]).strip()
    q=unicodedata.normalize("NFKC",q).strip()
    if re.fullmatch(r"(?:私が|僕が|俺が)?もう(?:行|言)ったことになって(?:い)?(?:る|ますか)(?:の)?[。?]*",q):
        source=s
        if (_DEST_QUERY.fullmatch(s) and len(history)>=4 and history[-4]["role"]=="user"
                and history[-3]["role"]=="assistant"):
            source=unicodedata.normalize("NFKC",history[-4]["content"]).strip()
        if future_trip(source):
            return "行き先は聞いたよ。行くのはこれからだね。"
    m=replacement(s)
    if m and re.fullmatch(r"(?:(?:私|僕|俺)が)?(?:"+re.escape(m['act'])+r"のは何|何を"+re.escape(m['act'])+
                          r")(?:だったっけ|だっけ|なの|って言ったっけ|か覚えてる|ですか)?[?。!]*",q):
        return m['new']+"だよ。"
    if not s or len(s)>170 or _BLOCK.search(s) or re.search(r"英訳|翻訳|復唱|そのまま読|一言で|だけ答|敬語|以前|変更前|最初の|文字で",q):
        return ""
    return actor(s,q) or fields(s,q) or quantity(history,s,q) or excluded_object(history,s,q)
