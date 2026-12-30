"""Conservative keys for corrections in Japanese. Inputs have already been normalized."""
import re

# Only a self-contained, named field is safe to replace automatically. A
# project qualifier is part of the key. Keep multiple occasions independent.
_FIELD = r'集合場所|集合時刻|集合時間|開催場所|開催日時|開催日|開始時刻|開始時間|終了時刻|終了時間|参加人数|出発時刻|移動手段|締切日?|締め切り|予算|会場|日程|担当者'
_PREFIX = r'(?:(?:訂正(?:です)?|変更|やっぱり|やはり|今は|私の|僕の)[、,。]*)*'
_NOUN = r'(?:(?:[^。、,!?「」はをが]{1,30}の)?(?:'+_FIELD+r'))'
_DECISION = re.compile('^'+_PREFIX+'('+_NOUN+r')(?:は|を|が)([^。、,!?]{1,42}?)(?:に|で)(?:決定|確定|変更|訂正)(?:しました|した|する|します|です|になりました)?[。!]*$')
_PENDING_FIELD = re.compile('^'+_PREFIX+_NOUN+r'(?:は|を|が).*(?:決定|確定|変更|訂正)')
_QUOTED = re.compile(r'^(?:「[^」]*」|『[^』]*』|“[^”]*”|"[^"]*")[。!]*$')
_ASK = re.compile(r'^(?:(?:私の|僕の|今の|現在の|前回の|新しい|今回の|決まった|では|じゃあ|その|この)[、,]*)*('+_NOUN+r')(?:は|を|が|って|について|[?。!]|$)')
_NEGATED = re.compile(r'(?:に|で)(?:変更|決定|確定|訂正)(?:は|を)?(?:しません|しない|しなかった|しなく|していない|せず|できな|するか|するなら|する予定|するつもり|したい|しよう|かも|ではない|じゃない|したら|したなら|するとしたら|した場合|する場合|しても|したか|したっけ|したそう|したよう|になったら|でよい|でいい|と言|と聞|だと聞|の予定|のつもり|かもしれ|の候補|したと聞|したと仮定)')
_TASTE = re.compile(r'^(?:(?:私は|僕は|私の|僕の|わたしは|今は|最近は|やっぱり|訂正)[、,]*)*'
                    r'([^、,。.はがを「」!?]{1,28}?)(?:が|は|を)(?:とても|大|あまり|もう|あんまり)?'
                    r'(?:好み|苦手|嫌い|きらい|好き)(?:だ|です|なんです|なんだ|だよ|ですよ|ですよね|ではない|ではないです|ではありません|じゃない|じゃありません|ではなくなりました|になりました|になった|じゃないです|なの)?[。!]*$')
_SECOND = re.compile(r'(?:もう[1一]匹|(?:[2２二]匹目|[2２二]番目|もう一羽)(?:の)?|別の)(?:の)?(猫|犬|鳥)(?:の)?(?:名前|呼び名)')
_ANIMAL = re.compile(r'(猫|犬|鳥)の名前[はがを]')
_REPORTED = re.compile(r'(?:「[^」]*」|『[^』]*』|“[^”]*”)(?:と|って|という|だと)|(?:と|って)(?:友人|友達|同僚|知人|[他彼誰])(?:が|は)(?:言|話|書)')

def valid_assertion(text):
    if _NEGATED.search(text) or _REPORTED.search(text) or _QUOTED.fullmatch(text):
        return False
    # A named decision can also be a request, denial or plan. Do not let
    # the generic classifier overwrite a confirmed field with such a line.
    if any(word in text for word in ('決定','確定','変更','訂正')):
        line=re.sub(r'\s+','',text)
        if _PENDING_FIELD.match(line) and not key(line):
            return False
    return True

def key(text):
    """Return an unambiguous property only. Free prose keeps the original slot."""
    if '変更' in text or '決定' in text or '確定' in text or '訂正' in text:
        m=_DECISION.match(text)
        if m and not re.search('かも|候補|仮|未定|未確定|なら|として|検討|場合',m[2]):
            return '決定事項', '決定事項:'+m[1]
    if '好み' in text or '苦手' in text or '嫌い' in text or 'きらい' in text:
        m=_TASTE.match(text)
        if m and not re.search(r'^(?:これ|それ|あれ|この|その|あの|[何誰]|私$|僕$)|とても|より|でも|昔|以前|前は',m[1]):
            return '好み', 'taste:'+m[1]
    if '名前' in text and _ANIMAL.search(text):
        m=_SECOND.search(text)
        if m:return 'プロフィール','pet:'+m[1]+':2'
    return None

def asked_field(text):
    m=_ASK.match(text)
    return m[1] if m and 'の' in m[1] else None

_STRUCTURED = re.compile('変更|決定|確定|訂正|好み|苦手|嫌い|きらい')

def current(rows):
    """Hide duplicate values left under older slot names. Never rewrite them on read."""
    aliases={}
    for r in rows:
        slot=r['slot']
        if slot.startswith(('fact:', 'プロジェクト:')) and _STRUCTURED.search(r['canon']):
            keypart=key(r['canon'])
            if keypart and keypart[1]!=slot:aliases[r['id']]=keypart[1]
    if not aliases:return rows
    chosen={}
    for r in rows:
        name=aliases.get(r['id'],r['slot'])
        ident=(r['scope'],name)
        rank=(r['pinned'],r['origin']=='manual',r['updated'],r['seq'])
        if ident not in chosen or rank>chosen[ident][0]:
            chosen[ident]=(rank,r if name==r['slot'] else dict(r,slot=name))
    return [item for rank,item in chosen.values()]

def second_pet(text):
    return bool(_SECOND.search(text))
