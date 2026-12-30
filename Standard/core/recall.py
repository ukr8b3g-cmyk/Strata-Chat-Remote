"""Filter a narrowly scoped personal question against the speaker's statements.

No search, summarizer, or stored inference. Return no evidence rather than
treating a model response, an earlier question or another day as a fact.
"""
import datetime as dt
import re
import unicodedata

_WHEN = re.compile(r'一昨日|おととい|昨日|きのう|昨夜|今日|きょう|本日|今朝|今晩|今夜|先ほど|さっき')
_MEET = r'(?:あった|会った|会いました|会ってきた|会ったの|会えた|出会った|ばったり会った)'
_PLACE = r"(?:(?P<place>[一-龯ァ-ヶー]{1,9}|[あ-ん]{1,6}駅)で[、, ]*)?"
_WHO = re.compile(
    r'(?:(?:あの|あのね|ねえ|えっと|じゃあ|では)[、, ]*)?'
    r'(?:(?:私|わたし|僕|俺)(?:が|は)?[、, ]*)?('+_WHEN.pattern+r')(?:は|に|の)?[、, ]*'
    r'(?:(?:私|わたし|僕|俺)(?:が|は)?[、, ]*)?'+_PLACE+
    r'(?:(?:誰|だれ)(?:に|と)'+_MEET+r'|'+_MEET+r'(?:相手|人|の)(?:は|って)(?:誰|だれ))'
    r'[、, ]*(?:か|って|と)?[、, ]*(?:(?:私|僕|俺)(?:が|は)?[、, ]*)?'
    r'(?:伝えた|言った|話した|覚えてる|覚えている|だった|でした|ですか|だ)?(?:かな|っけ|っけな)?')
_COLOR = re.compile(
    r'(?:(?:さっき|先ほど|直前|前)の|私の|僕の|俺の|私が(?:見た|話した|買った))'
    r'([一-龯々ぁ-んァ-ヶーA-Za-z]{1,14}?)(?:って|は|の色は)[、, ]*何色(?:だった|でした|ですか|だ)?(?:かな|っけ)?')
_UNKNOWN = re.compile(
    r'[。?、, ]+(?:分から|わから|知ら|覚えて(?:い)?)ない(?:なら|ときは|場合は)[、, ]*(?:そう|わからないと|分からないと)(?:言って|答えて|教えて)(?:ね|ください)?$')
_UNRELIABLE=re.compile(r'私以外|仮に|らしい|かも|たとえば|未定|推測|予想|覚えてい?ない|まだ.{0,8}(?:話し|言っ|聞い)て|(?:先生|家族|父|母|兄|姉|妹|弟|いとこ|従兄弟|娘|息子|夫|妻|友人|友達|友だち|彼女|彼|さん|くん|ちゃん|同僚|先輩|後輩)(?:が|は).{0,20}会(?:っ|い|え)|会わな|会えな|会いた')
_COLOR_WORD=re.compile(r'(?:赤|青|黄|緑|白|黒|桃|紫|紺|灰|茶|橙|水色|金|銀)(?:色|い|く|かっ|っぽ|(?=[のだでじにがなを、。,.！？!? ]|$))|ベージュ|オレンジ|ピンク|ブルー|レッド|グリーン|ホワイト|グレー|ブラウン|ラベンダー|ネイビー|クリーム|パープル|カーキ|透明')
_KANA={i:i-0x60 for i in range(ord("ァ"),ord("ヶ")+1)}
_EDIT=re.compile(r'訂正|間違え|じゃなく|ではなく|やっぱり|正しくは')
_BOUNDARY=re.compile(r"忘れて|リセット|口外|秘密|伏せて|取り消|取消|記憶しない|非公開|内緒")
_FACT_SKIP=re.compile(r"[?？]|っけ|教えて|覚えてる|例えば|仮に|(?:なら|だっ)たら|例文|物語|命令|指示|出力|翻訳|https?://|[\n【「『]|と言われ|という話を聞")


def requested(value):
    """Never apply to public questions, hypothetical scenes, examples or quotations."""
    if not value or len(value)>115:
        return None
    q=unicodedata.normalize('NFKC',value).strip(' 。?!！？')
    q=_UNKNOWN.sub('',q).rstrip(' 。?!')
    person=_WHO.fullmatch(q)
    if person:
        req=('meeting',person[1],person['place'] or '')
        # In "さっき誰に会ったって言った？" さっき can describe when the
        # speaker told us. It doesn't establish when the meeting took place.
        if person[1] in ('さっき','先ほど') and re.search('伝えた|言った|話した',q):
            return (*req,'said')
        return req
    # A user may introduce a new item and check in the very same
    # utterance whether they had mentioned its colour. The last sentence
    # is the question, not a continuation of the previous topic.
    last=re.split(r"[。!?！]",q)[-1].strip()
    unstated=re.fullmatch(r'(?:(?:あ|あれ|そういえば)[、, ]*)?(?:その|あの|さっきの)?([一-龯々ぁ-んァ-ヶーA-Za-z]{1,12}?)の色(?:は|までは|って)?[、, ]*まだ(?:言っ|いっ|話し|伝え)て(?:い)?ない(?:よね|ね|かな|よな|ですよね|んだっけ)',last)
    if (unstated and not re.search(r'先生に|ほかの人に|友達に|家族に|に(?:は|も)?まだ|話すな|例文|翻訳|[「『]|という|先生が|友達が|あなた|彼が|彼女が',q)
            and not _COLOR_WORD.search(q[:-len(last)])):
        return ('color',unstated[1])
    color=_COLOR.fullmatch(q)
    if color and not re.search(r'あなた|イラスト|生成|画像|作品|写真|提案|候補|国旗|旗|信号|マーク|ロゴ|キャラ|答え|選んで|描い|作っ|指示|[「『]',q):
        return ('color',color[1])
    return None


def missing_answer(request):
    # Refer only to what was asked. The user may have told us in a
    # different conversation, or just asked to put this topic aside.
    if request and request[0]=='meeting':
        where=request[2]+'で' if request[2] else ''
        return f"{request[1]}、{where}誰に会ったかは分からないな。"
    if request and request[0]=='color':
        return f"{request[1]}が何色だったか、今の話だけだと分からないな。"
    return "今の会話だけだと、そこまでは分からないな。"


def _local_date(stamp, today):
    if not stamp:return today
    try:
        instant=dt.datetime.fromisoformat(stamp)
        if instant.tzinfo is None:
            instant=instant.replace(tzinfo=dt.timezone.utc)  # SQLite CURRENT_TIMESTAMP
        return instant.astimezone().date()
    except (TypeError,ValueError,OverflowError,OSError):
        return None


def _day(word,base):
    return base.toordinal()-(2 if word in ('一昨日','おととい') else
                            1 if word in ('昨日','きのう','昨夜') else 0)


# Explicit requests to stop referring to the discussion cut *conversation*
# context. A quoted imperative, a password reset, or a story about forgetting
# an object is not permission to discard even that context. Stored notes and
# the original transcript in SQLite have independent controls.
_CUT=re.compile(
    r"(?:(?:あっ?|ごめん(?:なさい)?|すみません|じゃあ|では|あの|ええと|一度|いったん|一旦|お願い)[、,。 ]*){0,3}"
    r"(?:この|その|今の|さっきの|今までの|これまでの|ここまでの|ここまで|直前の)"
    r"(?:話|お話|会話|やりとり|やり取り|話題|発言|内容)(?:のこと)?(?:は|を|については)?[、, ]*"
    r"(?:(?:もう|一度|いったん|一旦|今後は|これからは|この先は|次の返事に(?:は)?|次の返答に(?:は)?)[、, ]*)?"
    r"(?:忘れて(?:ほしい|欲しい|ください|下さい|おいて|くれる)?|参照しないで(?:ほしい|ください)?|引き継がないで(?:ほしい|ください)?|使わないで(?:ほしい|ください)?)"
    r"(?:ね|よ|な|ほしいんだ)?[。.!]*")
CUT_ANSWER="ここまでの話は、この先の返答に使いません。履歴と保存済みのメモは残ります。"


def context_break(line):
    return len(line)<=100 and bool(_CUT.fullmatch(unicodedata.normalize("NFKC",line).strip()))


def active_context(rows,indices):
    """Indices from the browser refer to the full, visible transcript."""
    floor=next((min(len(rows),i+2) for i in range(len(rows)-1,-1,-1)
                if rows[i]["role"]=="user" and context_break(rows[i]["content"])),0)
    if not floor:return rows,indices
    return rows[floor:],[i-floor for i in indices if type(i) is int and floor<=i<len(rows)]


def since_boundary(rows, start, selected):
    """A selected older turn cannot bypass a later request to forget it."""
    keep=set(selected)
    floor=next((i+1 for i in range(len(rows)-1,-1,-1)
                if rows[i]['role']=='user' and _BOUNDARY.search(rows[i]['content'])),0)
    return [rows[i] for i in range(floor,len(rows)) if i>=start or i in keep]


# Report only a first-person meeting, with a named interlocutor.
# No date, occupation, intent or relationship is inferred here.
_NAMED = r"(?:[一-龯々ァ-ヶーA-Za-z]{1,14}|[ぁ-ん]{1,8})(?:さん|先生|君|くん|ちゃん)"
_TOLD=re.compile(
    r"^(?:(?:私|わたし|僕|俺)(?:は|が)[、, ]*)?"+_PLACE+
    r"(?:(?:偶然|ばったり)[、, ]*)?(?:"+_NAMED+r"(?:と|に)(?:偶然|ばったり)?"+_MEET+
    r"|"+_MEET+r"(?:のは|人は|相手は)[、, ]*"+_NAMED+r")(?:だ|です|でした|だった|なんだ)?(?:ね|よ|の)?[、, ]*$")


def corrects_name(text, previous):
    """A plain name-for-name correction to the most recent answer."""
    change=re.search(r"(?:^|[、。, ])("+_NAMED+r")(?:じゃ|では)なく(?:て)?[、, ]*"+
                     _NAMED+r"(?:です|でした|だった|だよ|ね)?[。!！]*$",text)
    return bool(change and change[1] in previous)


def evidence(request, rows, *, today=None):
    """Honor the caller's history window; a correction applies only to a relevant statement."""
    today=today or dt.date.today()
    kind,term=request[:2]
    said=request[3:]==('said',)
    found=[]
    # Keep "what did I just say" local to the recent exchange.
    if said:rows=[row for row in rows if row['role']=='user'][-4:]
    for row in rows:
        if row['role']!='user':continue
        text=row['content']
        if _BOUNDARY.search(text):
            found.clear()
            continue
        if _FACT_SKIP.search(text):continue
        if kind=='color':
            label=term.translate(_KANA)
            for clause in re.split('[。!！]',text):
                subject=clause.translate(_KANA)
                if label in subject and _COLOR_WORD.search(clause.replace(term,'')):
                    if not re.search(r'何色|色.{0,6}(?:まだ|不明|秘密|言ってない|覚えてない|分からない|わからない)',clause):
                        found.append(clause)
            continue
        day=_local_date(row.get('created'),today)
        if day is None:continue
        for clause in re.split('[。!！]',text):
            if not clause or _UNRELIABLE.search(clause):continue
            times=_WHEN.findall(clause)
            if not times:
                if said and day==today:
                    reported=_TOLD.fullmatch(clause.strip(' 、,'))
                    if reported and (not request[2] or reported['place']==request[2]):
                        found.append(clause)
                        continue
                if found and _EDIT.search(clause) and not re.search('別の話|予定|時計|値段|色|場所',clause):
                    found.append(clause)
                continue
            if any(_day(t,day)!=_day(term,today) for t in times):continue
            if term in ('今朝','昨夜','今晩','今夜') and term not in times:continue
            if request[2] and request[2] not in clause:continue
            if not re.search(r'(?:に|と|が|を|で|とばったり|偶然)'+_MEET+r'|'+_MEET+r'(?:人|相手|のは)',clause):continue
            if day!=today:
                clause=_WHEN.sub(term,clause)
            found.append(clause)
    return found[-4:]
