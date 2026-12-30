"""Short conversations about the length of one appointment.

Use only the speaker's explicit times and durations, in the caller's own
history scope. Keep a hypothetical delay separate from a changed appointment.
Nothing here writes an entry, registers a timer, or asks an LLM for a number.
"""
from dataclasses import dataclass, replace
import re

from . import agenda, social
from .choices import integer


_NUMBER = r'(?:\d{1,3}|[一二三四五六七八九]?十[一二三四五六七八九]?|[一二三四五六七八九])'
_LENGTH = re.compile(r'(?:(?P<h>'+_NUMBER+r')時間(?:半|(?P<m>'+_NUMBER+r')分(?:間)?)?|(?P<n>'+_NUMBER+r')分(?:間)?)')
_WHEN = re.compile(r'終わ|終る|終了|何時まで|何分(?:間)?(?:開|空|あ|重|余|残)|間に何分|何時に着|開始(?:時刻|時間|は|って)|始まり(?:は|って)|何時から|いつから')
_STOP = re.compile(r'中止|昨日|先週|直後|違う|伝聞|まだ決ま|らしい|場合は|翻訳|訳して|引用|例文|復唱|検索|調べ|説明して|空き状況|予約|[「『【□"“]|送って|代わりに|キャンセル|取り消|忘れて|リセット|もしも|としたらどう|たとえば|例えば|[〜～~]|くらい|ぐらい|約\d|未定|かもしれ|頃|ごろ|見込み|最長|最短|以内|以上|以下|少なくとも|予定表|出発|電車|バス|休憩|移動時間|タイマー|通知|アラーム|時差|タイムゾーン|UTC|米国時間|日本時間|[+-]\d')
_CONDITION = re.compile(r'ないで|しない|変更しな|場合によ|遅刻|早退|間違|変更前|古い|仮に|わけでは|わけじゃ|じゃない|かも(?!う)|ではない|はず|かどうか|質問された|と言われ|と言って|って言|って聞|と思う|と思っ|だったら')
_CLOSE = re.compile(r'(?:何時(?:何分)?(?:に|ごろ)?(?:終わる|終る|終了(?:する|します)?|終わります|終わり|まで)(?:予定)?|(?:終わり|終了|終了時刻|終わるの|終了するの)(?:の時刻|時間)?(?:って|は|が|を)?(?:何時(?:何分)?|教えて))(?:ですか|です|かな|なの|だっけ|か|になる|になるかな|になりますか|になります|でしたか|だったっけ|ください|だよね)?')
_START = re.compile(r'(?:本当の|実際の|元の|予定の)?(?:開始(?:時刻|時間)?|始まり)(?:は|って)?(?:何時(?:何分)?|教えて)(?:ですか|だったっけ|だっけ|かな|です|か|になる)?')
_DAY = 24 * 60
_DATE_PART = r'(?:(?:(?:今|来|再来)週(?:の)?(?:[月火水木金土日]曜(?:日)?)?|[月火水木金土日]曜(?:日)?|今日|明日|あした|あさって|明後日|次回?|今度|今回|(?:\d{1,2}月)?\d{1,2}日)(?:の)?)?'
_LEAD = re.compile(_DATE_PART+r'(?:@(?:の(?:開始(?:時刻|時間)?|始まり))?(?:は|が|って|を|も)?'+_DATE_PART+r')?')
_FINISH = r'(?:です|なんだ|なんです|だね|だ|んだ|よ|だよ|なんだよ|なんですよ|んだよ|ね|の予定(?:です|だよ)?)?'
_ADJUST = re.compile(r'(?:(?:さらに|そこから|時間を|所要時間を|もう)?#(?:だけ)?'
                     r'(?P<size>延ば|伸ば|延長|長く|短く|短縮|縮め)(?:すと|したら|すると|するとしたら|たら|にすると|すなら)'
                     r'|(?:開始(?:時刻|時間)?|始まり)(?:だけ)?(?:を|が|は)?#(?:だけ)?'
                     r'(?P<shift>遅らせ|遅く|後ろにずら|早め|早く|前倒し)(?:ると|すと|たら|したら|すると|にすると|るなら))'
                     r'(?:今度は)?(?P<question>.+)')
_BETWEEN = re.compile(
    r'(?:(?:その後|そのあと|そのまま|このまま|そこから|それだと|じゃあ|では|終了から|終わってから|その場合|終わりから))?'
    r'(?:(?:次|次の予定|次の用事|その次)(?:は|が|の|まで)?)?(?P<tomorrow>翌日|次の日|あくる日)?(?:の)?'
    r'@(?:まで(?:に|は)?|から(?:だと|だよ|だとすると|だとして|なら|で|です|だ|でしょ)?)(?:その間に?|間に?|空き時間は)?'
    r'何分(?:間)?(?:空きます|空く|あく|開く|開きます|重なる|重なります|余る|余ります|ある|あります|残る|残ります)(?:の|かな|か|んですか|のかな|んだっけ)?')
_REVISED = re.compile(r'に(?:変更|訂正|修正)(?:する|した|しました|して)?'+_FINISH)


def _duration(m):
    hours=integer(m['h']) if m['h'] else 0
    minutes=30 if m[0].endswith('半') else integer(m['m'] or m['n'] or '0')
    total=hours*60+minutes
    return total if (not hours or minutes<60) and 0<total<_DAY else None


def _clock(m):
    period,h,half,minute,suffix=m.groups()
    h=int(h)
    minute=30 if half else int(minute or suffix or 0)
    if minute>59 or h>23 or period and not 1<=h<=12:return
    if period in ('朝','夜') and h==12:return
    if period:h=h%12+(12 if period in ('午後','夜') else 0)
    return 60*h+minute


def _label(value):
    day,t=divmod(value,_DAY)
    h,m=divmod(t,60)
    return ('翌日' if day==1 else '前日' if day==-1 else '')+f'{h}時'+(f'{m}分' if m else '')


def _plain(line):
    s=agenda.plain(line).strip('。、?!')
    s=re.sub(r'^(?:(?:じゃあ|それなら|あの|えっと|ごめんね?|あ|訂正)(?:[。、]|$))+','',s)
    s=re.sub(r'^その場合は[、,]?(?=何時|終了|終わり|開始(?:時刻|時間)?は)','それだと',s)
    return s.replace('正午','12時').replace('お昼の12時','12時').replace('昼の12時','12時').replace('。','').replace('、','')


@dataclass(frozen=True)
class Slot:
    start: int
    length: int|None

    def end(self):
        return self.start+self.length if self.length else None


def _intro(s,topic):
    """Require a single named event and an unambiguous, attached duration."""
    times=list(agenda.CLOCK.finditer(s))
    if len(times)!=1 or not topic:return
    m=times[0]
    start=_clock(m)
    if start is None or not s[m.end():].startswith('から'):return
    prefix=agenda.TOPIC.sub('@',s[:m.start()])
    if not _LEAD.fullmatch(prefix):return
    rest=s[m.end()+2:]
    dur=_LENGTH.match(rest)
    if not dur:
        if '@' in prefix and re.fullmatch(r'(?:開始|始まる|始める|開く)?'+_FINISH,rest):
            return Slot(start,None)
        return
    minutes=_duration(dur)
    if not minutes:return
    ending=rest[dur.end():]
    # 午後1時から一時間の面談 and 面談は午後1時から一時間.
    if '@' not in prefix:
        if not ending.startswith('の'+topic):return
        ending=ending[1+len(topic):]
    if re.fullmatch(r'(?:も|が|は)?(?:ある|かかる|行う|開く|あります|行います|です)?'+_FINISH,ending):
        return Slot(start,minutes)


def _revision(s,base,named):
    """An explicit change keeps the other field of the *actual* event."""
    if named:s=agenda.TOPIC.sub('',s,count=1).lstrip('の')
    times=list(agenda.CLOCK.finditer(s))
    if len(times)==1:
        m=times[0]
        if (re.fullmatch(r'(?:開始(?:時刻|時間)?|時間|始まり)?(?:は|を|が)',s[:m.start()])
                and (named or m.start()>1) and _REVISED.fullmatch(s[m.end():])):
            start=_clock(m)
            if start is not None:return replace(base,start=start)
    elif not times:
        dur=re.fullmatch(r'(?:所要時間|長さ|時間)(?:は|を|が)(.+)',s)
        if not dur:return
        m=_LENGTH.match(dur[1])
        if m and _REVISED.fullmatch(dur[1][m.end():]):
            minutes=_duration(m)
            if minutes:return replace(base,length=minutes)


def _ask(s,base,trial):
    """Return (one answer, scenario), or abstain from an ambiguous reading."""
    times=list(agenda.CLOCK.finditer(s))
    if len(times)==1:
        m=times[0]
        gap_request=_BETWEEN.fullmatch(s[:m.start()]+'@'+s[m.end():])
    else:gap_request=None
    shape=agenda.TOPIC.sub('',s,count=1)
    # Keep the original commitment separate from a what-if series. In
    # particular, a short question about the old end must not reuse a delay.
    prefix=re.match(r'^(?:は|の)?(?:本当|もともと|元々|本来|実際|最初|元|予定)(?:の|は|では|だと|通りだと)',shape)
    conditional=re.match(r'^(?:は|の)?(?:その場合|それだと|その場合だと|その仮定|そうしたら)',shape)
    if prefix:
        trial=base
        shape=shape[prefix.end():]
    shape=re.sub(r'^(?:最初の|今の予定だと|予定だと|それだと|その場合|今度は|元々の|その|さっきの|は|の|って|だと|だとすると|なら)+','',shape)
    if not times and (_START.fullmatch(shape) or re.fullmatch(
            r'(?:何時から(?:ですか|だっけ|かな|でしたか|だったっけ)?|(?:開始(?:時刻|時間)?|始まり)(?:は|って))',shape)):
        slot=trial if conditional else base
        return _label(slot.start)+'からです。',slot
    end=trial.end()
    if not times and (_CLOSE.fullmatch(shape) or shape in ('終わりは','終了は','終了時刻は','終了時間は') or re.fullmatch(
            r'(?:終わりは何時|何時に終わる|終了時刻を)(?:か分かる|かわかる|か知ってる|か言ったっけ|伝えたっけ|教えたっけ)',shape)):
        if end is None:
            if re.search(r'(?:か(?:言|い)った|伝えた|教えた)っけ',shape):
                return '聞いたのは'+_label(base.start)+'からということだけで、所要時間はまだ聞いていません。',trial
            return '開始は'+_label(base.start)+'です。終わりを出すには、所要時間も教えてください。',trial
        return _label(end)+'までです。',trial
    if end is None:return
    if gap_request:
        target=_clock(m)
        if target is None:return
        if gap_request['tomorrow']:target+=_DAY
        elif end>=_DAY or not m[1] and 1<=int(m[2])<12 and trial.start>=720:return
        gap=target-end
        if abs(gap)>=_DAY:return
        if gap==0:return 'ちょうど終了時刻です。間は空きません。',trial
        if gap<0:return f'{_label(end)}までなので、{-gap}分重なります。',trial
        return f'{_label(end)}に終わるので、{gap}分空きます。',trial
    if times:return
    durations=list(_LENGTH.finditer(shape))
    if len(durations)!=1:return
    d=durations[0]
    minutes=_duration(d)
    if not minutes:return
    part=shape[:d.start()]+'#'+shape[d.end():]
    if re.fullmatch(r'#前に(?:会場|現地)?に?着く(?:には|なら|としたら)何時に着けばいい(?:ですか|かな)?',part):
        if trial.start-minutes>-_DAY:return _label(trial.start-minutes)+'です。',trial
        return
    shift=_ADJUST.fullmatch(part)
    if not shift or not _CLOSE.fullmatch(shift["question"]):return
    if shift["size"]:
        shorter=shift["size"].startswith(('短','縮'))
        slot=replace(trial,length=trial.length+(-minutes if shorter else minutes))
    else:
        earlier=shift["shift"].startswith(('早','前'))
        slot=replace(trial,start=trial.start+(-minutes if earlier else minutes))
    if not 0<slot.length<_DAY or not (-_DAY<slot.start and slot.end()<2*_DAY):return
    return 'その場合は'+_label(slot.end())+'までです。',slot


def _example(raw,s,key):
    """A literal practice line can be used as an example, never a booking."""
    if not key:return
    payload=social.introduced_literal(raw)
    if payload is None and re.fullmatch(r'.{1,95}(?:というのは|っていうのは|は)?例文(?:です|だよ|だ|なんだ)?',s):
        payload=re.sub(r'(?:というのは|っていうのは|は)?例文(?:です|だよ|だ|なんだ)?$','',s)
    if not payload:return
    example=_plain(payload)
    if (agenda.topic(example)==key and not _STOP.search(example)
            and not _CONDITION.search(example)):
        return _intro(example,key)


def _example_reply(slot,s):
    """Only answer unqualified start/end follow-ups for the named sample."""
    ask=agenda.TOPIC.sub('',s,count=1).lstrip('はの')
    if _CLOSE.fullmatch(ask) and slot.end() is not None:
        return '例文の条件なら'+_label(slot.end())+'までです。実際の時刻は分かりません。'
    if re.fullmatch(r'(?:何時から|いつから|開始(?:時間|時刻)は何時)(?:か)?(?:もう)?(?:決まった|決まってる|ですか|でしたか|だったっけ|だっけ|かな|なの)?',ask):
        return '聞いたのは例文だけで、実際の開始時刻は分かりません。'


_RUNS=re.compile(
    r'(?:(?:休み|休憩|休けい|間隔)(?:なし|無し)で|(?:休まず|続けて|連続で|休憩を挟まず|間を空けず)(?:に)?)?'
    r'(?P<runs>'+_NUMBER+r')回(?:連続で|連続|続けて)?(?:やったら|行うと|やると|続けたら|行ったら|続けると|すると|したら|なら|で)?')
_PAUSE=re.compile(
    r'(?:(?:その|それぞれの|各回の)?(?:合間|間|途中)(?:には?|は))(?P<each>毎回|それぞれ)?'
    r'(?P<minutes>'+_NUMBER+r')分(?:間)?(?P<per>ずつ|づつ)?'
    r'(?:(?:の?(?:休憩|休けい|休み)を)(?:入れたら|入れると|挟んだら|挟むと|はさんだら|はさむと|入れる|挟む|取る|とる)'
    r'|(?:の?(?:休憩|休けい|休み))(?:したら|する|します|だよ|です|で)?|休んだら|休めば|休むと|休む|休みます)')
_GAP_FIRST=re.compile(
    r'(?:(?:その|それぞれの|各回の)?(?:合間|間|途中)の)?(?:休憩|休けい|休み)(?:時間)?(?:は|を)'
    r'(?P<each>毎回|それぞれ)?(?P<minutes>'+_NUMBER+r')分(?:間)?(?P<per>ずつ|づつ)'
    r'(?:で|にすると|にしたら|とる|取る|入れて|入れる|入れます|です|だよ)?')
_GAP_UNKNOWN=re.compile(r'(?:(?:合間|間)の)?(?:休憩|休み|休けい)(?:時間)?(?:は|が)(?:まだ)?'
                        r'(?:未定(?:です|だよ)?|決めて(?:ない|いない|いません)|決まって(?:ない|いない|いません))')
_EXERCISE=re.compile(
    r'(?:ずつ|づつ|の(?:授業|練習|講義|レッスン|作業|説明|面談|発表|講演|演奏|上映|打ち合わせ|セッション|講習|トレーニング|研修|実習|試合)を)')
_TOTAL=re.compile(r'(?:全部で|全体で|合わせて|合計で?|休憩を?(?:含めて|入れて)|休憩込みで)'
                  r'何分(?:間)?(?:かかる|かかります|になる|ですか|かな|なの|になりますか|かかるの|かかりますか)?')


@dataclass(frozen=True)
class Repeated:
    start:int
    length:int
    n:int
    gap:int
    per_gap:bool
    pending:bool=False

    def reply(self,ask):
        duration=bool(_TOTAL.fullmatch(ask))
        if not duration and not _CLOSE.fullmatch(ask):return
        total=self.n*self.length+(self.n-1)*self.gap
        if not 1<=self.n<=99 or not 0<total<_DAY:return
        def show(span):
            return f'{span}分' if duration else _label(self.start+span)
        tail='です。' if duration else 'に終わります。'
        if self.pending and self.n>1:
            if duration:return f'休憩を除くと{show(total)}です。合計には休憩時間も必要です。'
            return f'休憩を除くと{show(total)}です。実際の終了は休憩時間によって変わります。'
        if self.gap and self.n>2 and not self.per_gap:
            once=self.n*self.length+self.gap
            return f'休憩が1回なら{show(once)}、毎回の合間に休むなら{show(total)}'+tail
        return show(total)+tail


def _session_parts(s):
    clock=agenda.CLOCK.match(s)
    if not clock or (start:=_clock(clock)) is None:return
    rest=s[clock.end():]
    if not rest.startswith('から'):return
    rest=rest[2:]
    dur=_LENGTH.match(rest)
    if not dur or (length:=_duration(dur)) is None:return
    frame=rest[dur.end():]
    return start,length,frame


def _session_plan(s):
    # Only a closed sequence of literal times, named activities and a count
    # can match. Trailing instructions, negation and quotes must fail.
    prefix=_session_parts(s)
    if not prefix:return
    start,length,frame=prefix
    repeated=_EXERCISE.match(frame)
    if not repeated:return
    runs=_RUNS.match(frame,repeated.end())
    if not runs or not 1<=integer(runs['runs'])<=99:return
    n=integer(runs['runs'])
    end=frame[runs.end():]
    pause=_PAUSE.match(end) or _GAP_FIRST.match(end)
    gap=0
    per=False
    pending=_GAP_UNKNOWN.match(end)
    if pause or pending:
        if re.search('休|続|間隔|間を',runs[0]) or n==1:return
    if pending:end=end[pending.end():]
    if pause:
        gap=integer(pause['minutes'])
        per=bool(pause['per'] or pause['each'] or re.match('各回の|それぞれの',end))
        end=end[pause.end():]
    if not _TOTAL.fullmatch(end) and not _CLOSE.fullmatch(end):return
    return Repeated(start,length,n,gap,per,bool(pending)),end


def _sessions(s):
    """A pause between n repetitions occurs n-1 times, never at the end."""
    s=re.sub(r'^(?:時速じゃなくて)?(?:時刻|時間)を聞くね','',s)
    parsed=_session_plan(s)
    if parsed:return parsed[0].reply(parsed[1])
    if '休' not in s or '回' in s:return
    prefix=_session_parts(s)
    if not prefix:return
    start,length,frame=prefix
    if re.fullmatch(r'(?:の休憩を(?:とれば|取れば|取ったら|とったら|取ると)|(?:間)?休んだら)(?:何時(?:何分)?に(?:戻ればいい|戻ります|再開|再開する|再開します)|再開は何時)(?:の|ですか|かな|か)?',frame):
        return _label(start+length)+'に再開です。'


def _repeated_follow_up(rows,s):
    """Edit one value only in an immediately preceding calculation."""
    if not rows or len(s)>65 or re.search(r'忘れ|しない|やめて|てほしくない|候補|[「『【□“]',s):return
    last=next((m['content'] for m in reversed(rows) if m['role']=='user'),None)
    if not last or len(last)>100 or '回' not in last:return
    before=_session_plan(_plain(last))
    if not before or not before[0].reply(before[1]):return
    plan=before[0]
    s=re.sub(r'^(?:じゃあ|それだと|それなら|では|やっぱり|ちなみに|それで|その場合は)','',s)
    if _TOTAL.fullmatch(s) or _CLOSE.fullmatch(s):return plan.reply(s)
    change=re.fullmatch(r'(?:(?:回数|実施回数)(?:だけ)?(?:を|は))?('+_NUMBER+r')回(?:にし(?:たら|て|た場合|た場合は)|なら|だと|にすると)(.+)',s)
    if change:
        n=integer(change[1])
        if not 1<=n<=99 or plan.gap and not plan.per_gap and n>plan.n:return
        return replace(plan,n=n).reply(change[2])
    no_gap=re.fullmatch(r'(?:休憩|休み|休けい)(?:を|は)?(?:抜き|なし|無し|入れない|取らない|省く)(?:にしたら|だと|にすると|で|なら|と|場合は)(.+)',s)
    if no_gap and (plan.gap or plan.pending):return replace(plan,gap=0,pending=False).reply(no_gap[1])
    adjusted=re.fullmatch(r'(?:(?:合間|間)の)?(?:休憩|休み|休けい)(?:時間)?(?:だけ)?(?:を|は)(?:毎回)?('+_NUMBER+r')分(?:間)?(?:ずつ|づつ)(?:にしたら|にすると|なら|だと)(.+)',s)
    if adjusted and plan.n>1:return replace(plan,gap=integer(adjusted[1]),per_gap=True,pending=False).reply(adjusted[2])


def answer(rows,question):
    """Reconstruct only the relevant plan. No mutable state or assistant facts."""
    if len(question)>100:return
    if '何時' in question or '何分' in question or '終了' in question:
        s=_plain(question)
        if '回' in question or '休' in question:
            if result:=_sessions(s):return result
        if result:=_repeated_follow_up(rows,s):return result
    if not _WHEN.search(question):return
    events={}
    examples={}
    current=trial=reply=None
    for raw in [m['content'] for m in rows if m['role']=='user']+[question]:
        reply=None
        s=_plain(raw) if len(raw)<=180 else ''
        name=agenda.topic(s)
        if (not s or len(s)>125 or social.introduced_literal(raw) is not None
                or social.reported_request(raw) or _STOP.search(s) or _CONDITION.search(s)
                or len(agenda.TOPIC.findall(s))>1):
            if re.search(r'忘れて|キャンセル|取り消|リセット|中止',s):
                events.clear()
                examples.clear()
            elif name:
                example=_example(raw,s,name)
                if example:examples[name]=example
            current=trial=None
            continue
        key=name or current
        base=events.get(key) if name or len(events)==1 else None
        asking=bool(re.search(r'何|いつ|教えて|[?？]',raw))
        if not asking and base is not None:
            change=_revision(s,base,name)
            if change is not None:
                current=key
                events[key]=trial=change
                continue
        if name and not asking and not _WHEN.search(s):
            examples.pop(name,None)
            trial=_intro(s,name)
            if trial:
                events[name]=trial
                current=name
            else:
                events.pop(name,None)
                current=None
            continue
        if asking and name in examples and name not in events:
            reply=_example_reply(examples[name],s)
        if base is not None:
            result=_ask(s,base,trial if trial and current==key else base)
            if result:
                reply,trial=result
                current=key
                continue
            # Never use an old time after an edit that we could not parse.
            if not asking and re.search(r'変更|訂正|修正|変えた|延期|前倒し|延長|ずらし',s):
                events.pop(key,None)
        current=trial=None
    return reply


# Ratios such as 「5分で15枚。1枚あたり何秒？」 have two possible
# directions. Check the counters, not the order of the numbers in the text.
_SPAN = {'秒':1,'分':60,'時間':3600}
_COUNTERS = {'まい':'枚','もん':'問','こ':'個','けん':'件','人':'人','名':'人','ぺーじ':'ページ',
             'かい':'回','つ':'つ','個':'個','枚':'枚','問':'問','件':'件','ページ':'ページ',
             '台':'台','人分':'人分','回':'回','本':'本','周':'周','冊':'冊','曲':'曲','行':'行','文字':'文字'}
_RATE_DIGIT=r'[0-9一二三四五六七八九十百千]'
_RATE_VALUE=_RATE_DIGIT+r'{1,6}'
_RATE_UNIT='|'.join(sorted(_COUNTERS,key=len,reverse=True))
_PER_QUESTION=re.compile(
    rf'(?P<given>.*?)(?<!{_RATE_DIGIT})(?:じゃあ|では|それなら|平均(?:で|すると)?|だとすると)?'
    rf'[。、,]*(?:平均(?:で)?)?[、,]*[1一](?P<per>時間|秒|分|{_RATE_UNIT})'
    rf'(?:あたり|当たり|につき|辺り)(?:の平均|には|は|だと|で)?[、,]*(?:平均(?:で)?[、,]*)?'
    rf'何(?P<unit>時間|秒|分|{_RATE_UNIT})(?:くらい|ぐらい)?(?:かかる|かかります|になる|になります|です)?(?:かな|か|なの|でしょうか|だろう)?')
_MEASURE=re.compile(rf'({_RATE_VALUE})(時間|分|秒|{_RATE_UNIT})(半|間)?')


def _ratio_line(label,n,d,unit):
    from fractions import Fraction
    if not n or not d:return ''
    ratio=Fraction(n,d)
    if ratio.denominator==1:return f'{label}{int(ratio)}{unit}です。'
    # Read integral fractions of minutes naturally without silently rounding.
    if unit=='分' and (ratio*60).denominator==1 and ratio>1:
        minutes,seconds=divmod(int(ratio*60),60)
        return f'{label}{minutes}分{seconds}秒です。'
    if (ratio*100).denominator==1:
        value=f'{float(ratio):.2f}'.rstrip('0').rstrip('.')
        return f'{label}{value}{unit}です。'
    if ratio<.01:return f'{label}{ratio.denominator}分の{ratio.numerator}{unit}です。'
    return f'{label}約{float(ratio):.2f}{unit}です。'


def rate_answer(q,prior=''):
    """Use one explicit total duration and one count. No saved facts or guesses."""
    from .purchases import amount
    ask=_PER_QUESTION.fullmatch(q)
    total=re.fullmatch(r'(?:じゃあ|では)?[、,]*(?:全部|合計|全体|合わせて|あわせて)(?:で|は)?[、,]*何(秒|分|時間)(?:かな|ですか|になる|かかる|かかりますか)?',q)
    if not ask and not total:return ''
    source=(ask['given'].strip('、,。') if ask else '') or prior
    if (not source or len(source)>98 or re.search(
            r'[「『?？!！:。％%〜～\-\+./]|引用|訳し|復唱|例えば|前後|以下|以上|以内|ずつ|ずれ|前まで|少なく|多く|ずっと|ほかに|ごとに|'
            r'もしか|約|たぶん|およそ|くらい|ぐらい|かも|多分|違う|訂正|正しく|ではなく|じゃなく|なかった|ない|ません|未満|休憩|除く|残り|途中|'
            r'予定|余っ|余り|並行|同時|交互|別々|それぞれ|最初|最後|締め切り|時刻|過ぎ|後に|前に|時(?!間)|[0-9],[0-9]|[0-9]人で|[0-9]+分の[0-9]',source)):
        return ''
    if total:
        each=re.fullmatch(
            rf'[1一]({_RATE_UNIT})(?:につき|あたり|当たり)[、,]*({_RATE_VALUE})(秒|分|時間)(?:間)?'
            rf'(?:かかる|必要な|の)(?:[一-龯ァ-ヿぁ-んー]{{0,14}}?)(?:を|が|は)?[、,]*({_RATE_VALUE})\1'
            rf'(?:ある|あります|あるよ|用意した|作る|作ります|だよ|です)?',source)
        if not each:return ''
        a,b=amount(each[2]),amount(each[4])
        if not a or not b:return ''
        return _ratio_line('全部で',a*b*_SPAN[each[3]],_SPAN[total[1]],total[1])
    left,right=ask['per'],ask['unit']
    if (left in _SPAN)==(right in _SPAN):return ''
    measures=list(_MEASURE.finditer(source))
    if len(measures)!=2 or re.search(_RATE_DIGIT,_MEASURE.sub('',source)):return ''
    spans=[m for m in measures if m[2] in _SPAN]
    counts=[m for m in measures if m[2] not in _SPAN]
    if len(spans)!=1 or len(counts)!=1:return ''
    span,count=spans[0],counts[0]
    if count[3] or span[3]=='半' and span[2]=='秒':return ''
    t,n=amount(span[1]),amount(count[1])
    if not t or not n:return ''
    # Duration, not an offset or per-item time. Require a relationship
    # between the quantity and the time in the same statement.
    if (re.search('につき|あたり|当たり|個別|ごと|あらかじめ',source)
            or not re.match(r'(?:かけ|掛け|使っ|で(?!は|す|き)|掛か|かか|をかけ|必要|要し|経っ|だった|です|だよ|[、,]|$)',source[span.end():])
            or not re.search(r'かけ|掛け|かか|掛か|要し|使っ|全部|合計|(?:時間|秒|分)(?:半|間)?で',source)):
        return ''
    seconds=t*_SPAN[span[2]]+(_SPAN[span[2]]//2 if span[3]=='半' else 0)
    item=_COUNTERS[count[2]]
    if left in _SPAN and _COUNTERS[right]==item:
        return _ratio_line('1'+left+'あたり',n*_SPAN[left],seconds,item)
    if right in _SPAN and _COUNTERS[left]==item:
        return _ratio_line('1'+item+'あたり',seconds,n*_SPAN[right],right)
    return ''
