"""Resolve explicit changes in the selected conversation from the user's words only."""
from datetime import date, datetime, timedelta
import re
import unicodedata

from . import social


TOPIC = re.compile(r"(?P<name>[一-龯ァ-ヶA-Za-z0-9ー]{0,10}?)(?P<event>打ち合わせ|打合せ|会議(?!室)|会合|面談|面接|ミーティング|レッスン|授業|診察|待ち合わせ|(?:説明|勉強|講演|発表|読書|練習|研修|交流|保護者|同窓|懇親|鑑賞|上映|音楽|見学|観察|歓迎|懇談|内覧|講習|報告|体験|総)会|リハーサル|ワークショップ|イベント|展示会|展覧会|(?:写真|作品|美術|水彩画|絵画|企画|特別|卒業制作|個)展(?!示|開)|演奏会|試写会|撮影会|研修|相談会|講座|セミナー|教室(?!で|に入|を出|の中)|文化祭|学園祭|音楽祭|運動会|体育祭|大会|入学式|卒業式|コンサート|説明セッション)")
CLOCK = re.compile(r"(?<!\d)(?:(午前|午後|朝|夜)、?)?(\d{1,2})(?:時(?!間)(?:(半)|(\d{1,2})分)?|:(\d{2}))")
DAY = re.compile(r"(?<!\d)(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日")
DOW = re.compile(r"([月火水木金土日])曜(?:日)?")
PLACE = re.compile(r"(?:会場|場所|開催地)(?:だけ)?(?:は|を|が|:)([^、。!?の]{1,26}?(?:の[^、。!?]{1,15}?)?)(?=(?:へ|に)(?:変更|します|決定|訂正|修正|直して|なおして|なり|戻)|で(?:す|、)|だよ|です|[、。!?]|$)")
EXCLUDE = re.compile(r"「|『|[\"“]|https?:|例えば|仮に|かもしれ|ならば|だったら|予定表を作|かも|頃|くらい|翻訳|復唱|書き換え|読み方|引用|検索|小説|物語|例文|について調べ|候補|または|あるいは|じゃない|ではない|登録して|予約して|通知して|リマイン|メール|招待|移動時間")
EDIT = re.compile(r"変わ(?:った|ります|りました)|変更|訂正|修正|直し|正しい|変え|そのまま|日付は|時刻は|会場は|場所は|時間は|やっぱり")
ASK = re.compile(r"教え|何時|何曜日|何月|いつ(?!も|か|もの|まで|でも)|どこ|何日|でしたっけ|確認させ|思い出|言って|[?]")
CLOCK_QUERY = re.compile(r"今(?:の|は|って|、|何時|何月|何曜|何日)|現在|ただいま|(?:今日|明日|昨日|明後日)(?:って|の|は|、)?(?:日付|日時|時刻|何時|何月|何日|曜日|何曜)|日本時間|時差|現地時間")
KEEP = re.compile(
    r"(?:(?:変更|訂正|修正|中止|キャンセル|リセット)(?:は|を)?し|変え|替え|直さ|なおさ|動かさ|取り消さ|忘れ)(?:ない|なくて|ません|ず)"
    r"|(?:(?:変更|訂正|修正|更新|中止|キャンセル)(?:は|を)?し|変え|替え|直し|なおし|動かし|取り消し|し)"
    r"(?:(?:[、。]?て[、。]?は?|ちゃ)(?:いけな|いけま|ダメ|だめ|駄目|ほしくな|欲しくな|ならな|なりま|困る|困り|いない|ほしくあり|欲しくあり))")
TENTATIVE_CHANGE = re.compile(r"(?:直し|なおし|変え|替え|(?:修正|変更|訂正|更新)し)(?:てみ(?:よう|たい|る|たら)|てはどう|てもいい|た(?:い|ら)|ようか|たくな)")
WEEK = "月火水木金土日"
# A bare location is accepted only in an event statement. Do not treat the
# destination of a trip, a description, or a list of candidates as the venue.
SITE = r"(?:駅前|駅|改札(?:口|前)?|出入口|出口|入口|入り口|[東西南北正]口|ロータリー|ロビー|広場|公園|図書館|書店|ホール|本館|別館|会館|[一-龯0-9A-Za-z]館|会議室|休憩室|教室|号室|カフェ|喫茶店|受付|階)(?:の?前|付近)?"
BARE_PLACE = re.compile(r"(?:[時分半]に|[時分半][、。]|[、。]|(?:待ち合わせ|会場|集合|場所)(?:は|が))"
                        r"(?P<site>(?:(?!\d[時分])[一-龯ァ-ヶぁ-んA-Za-z0-9ー]){0,24}?"+SITE+r")"
                        r"(?=(?:だよ|だね|です|ね|で(?:集合(?:だよ|だね|だ|です|ね|しましょう|します|するよ)?|待ち合わせ|会おう|お願い|開催(?:します|する)?|開きます|開く(?:よ|ね)?|行います|集まります))?(?:[。!、]|$)|(?:だよ|だね|です|ね|で)?$)")
_VENUE_KEY = r"(?:会場|場所|開催地)(?:(?:の(?:ほう|方))?だけ)?(?:は|を)?[、。]?"
_VENUE_REQUEST = r"(?:に|へ)(?:して|変えて|替えて|直して|なおして|修正して|訂正して|変更して)(?:ね|よ|ください|下さい|ほしい)?[。!]*$"
VENUE_EDIT = re.compile(_VENUE_KEY+r"(?P<site>[一-龯ァ-ヶあ-んA-Za-z0-9ー]{0,20}?"+SITE+r")"+_VENUE_REQUEST)
UNCLEAR_SITE = re.compile(_VENUE_KEY+r"(?P<site>[ぁ-んァ-ヶー]{2,20})"+_VENUE_REQUEST)


# "会議は市民ホールにしたよ" affirms a venue. The trailing verb is
# not part of its name. Never accept alternatives or tentative plans.
_DECIDED = re.compile(r"(?:会場|開催地|場所|＠)(?:だけ)?(?:は|を|が|も)[、]?"
                      r"(?P<site>[一-龯ァ-ヶぁ-んA-Za-z0-9ー]{0,22}?"+SITE+r")"
                      r"(?:に(?:し(?:た|ました)|決(?:めた|まった|めました|まりました)|な(?:った|りました))|で(?:開催|集合)(?:する|します)?)"
                      r"(?:よ|ね|んだ|んです|んだよ|んですよ)?(?:[。、!]|$)")


def decided_venue(q):
    if not re.search(r"に(?:し|決|な)|で(?:開催|集合)",q) or re.search(
            r"＠|もし|例え|たとえ|候補|かも|だっけ|だったら|仮に|なら|以外|まだ|検討|たぶん|多分|つもり|しよう|やめ|らしい|[?？]",q):
        return ""
    m=_DECIDED.search(TOPIC.sub("＠",q))
    if not m:return ""
    site=m['site']
    if re.search(r"から|経由|と|か|に|より|なく|時間|日付|変更|だけ|まで|を|は|次の|同じ|(?:[月火水木金土日]曜|\d+[時分])",site):return ""
    return site


def venue_edit(q):
    m=VENUE_EDIT.search(q)
    if not m or re.search(r"(?:もし|または|かも|なら|候補|以外|やめ|変えず|にせず|決めて|まだ|ではなく|じゃなく|別の|かどうか|次の|ほかの|いつもの|都合|[?？])",q):
        return ""
    site=m['site']
    return "" if re.search(r"の(?:担当|予定|修理)|(?:から|と|か|に|より|なく|変更|予定|時間|日付|代わり|[日月火水木金土]曜|[0-9]時)",site) else site


REPLACE = re.compile(r"(?:^|[、。]|(?:会場|場所|時間|時刻|待ち合わせ)(?:は|を))"
                     r"(?P<old>[^、。!?]{1,28}?)(?:じゃ|では)なく(?:て)?、?"
                     r"(?P<new>[^、。!?]{1,28}?)(?:に(?:変更|訂正)(?:します)?|でお願い|だよ|です|だね|ね)?[。!]*$")


def corrected_fields(q, item, anchor):
    match=REPLACE.search(q)
    if not match or not item:
        return {}
    old=re.sub(r"^.*(?:会場|場所|時間|時刻|待ち合わせ)(?:は|を)","",match["old"])
    new=match["new"]
    place=item.get("place","")
    if (place and (place==old or place.endswith("の"+old))
            and not re.search(r"時間|時刻|いつ|何時|未定|わから|知ら|まま|同じ|(?:だ|かな)$",new)
            and not CLOCK.search(new) and not DAY.search(new)):
        prefix=place[:-len(old)] if "の" not in new and re.fullmatch(SITE,new) else ""
        return {"place":prefix+new}
    if CLOCK.fullmatch(old) and CLOCK.fullmatch(new):
        before=clock(CLOCK.fullmatch(old))
        prev=item.get("time","")
        period=re.fullmatch(r"(午前|午後|朝|夜)(.+)",prev)
        if prev==before or period and period[2]==before:
            if period and re.match(r"\d",new) and int(CLOCK.fullmatch(new)[2])<=12:
                new=period[1]+new
            return fields(new,anchor)
    return {}


_JAPANESE_CLOCK_NUMBER=re.compile(
    r"(?<![〇零一二三四五六七八九十百千万\d])"
    r"([一二三四五六七八九]?十[一二三四五六七八九]?|[一二三四五六七八九零〇])"
    r"(?=時(?!間|限|代|点|的)|分(?!野|の|類|間))")


def plain(s):
    s=re.sub(r"\s+", "", unicodedata.normalize("NFKC",s)).replace(",", "、")
    # The recognizer may alternate between 半, 30分 and 三十分 across speech turns.
    def digits(match):
        from .choices import integer
        return "0" if match[1] in ("〇","零") else str(integer(match[1]))
    return _JAPANESE_CLOCK_NUMBER.sub(digits,s)


def topic(q):
    hits = list(TOPIC.finditer(q))
    if len(hits) != 1:
        return None
    hit = hits[0]
    name = re.sub(r"^(?:今日|明日|明後日|来週|今週|再来週|次回|次|今度|今回|最後|訂正|変更|確認|毎週|予定)", "", hit["name"])
    return name + hit["event"].replace("打合せ", "打ち合わせ")


# An event can have an arbitrary user-chosen name. Accept such a title only
# on a full, dated declaration with a clock and an explicit venue. An exact
# title (not a suffix) is required to refer to it again.
_PLAN_OPEN = re.compile(r"^(?:話を変える(?:ね|よ)?|ところで|別件です|別の話(?:だけど)?)[、。!]+")
_PLAN_LABEL = re.compile(
    r"([一-龯々ぁ-んァ-ヶーA-Za-z0-9]{2,22}?)(?:の予定)?は[、]?"
    r"(?=(?:今週|来週|再来週)?(?:の)?(?:[月火水木金土日]曜|(?:\d{4}年)?\d{1,2}月\d{1,2}日))")
_PLAN_LOOKUP = re.compile(
    r"^(?:(?:あのね|あの|ねえ|まず|ところで|じゃあ|それでは|それと|確認だけど|あと|では|今の|いまの|今回の|さっきの)[、。!]*){0,3}"
    r"([一-龯々ぁ-んァ-ヶーA-Za-z0-9]{2,22}?)(?=の(?:方|ほう|予定|日時|日付|日程|開始|時間|時刻|会場|集合|場所|開催|メモ|曜日)|は(?:いつ|どこ|何時|何日|何曜))")


def _plan_label(q):
    if (not CLOCK.search(q) or not re.search('場所|会場|開催地',q) or ASK.search(q)
            or EXCLUDE.search(q) or len(TOPIC.findall(q))>1):
        return None
    hit=_PLAN_LABEL.match(_PLAN_OPEN.sub("",q))
    if not hit:return None
    label=hit[1]
    if re.search(r"^(?:自分|僕|私|家族|わたし|あれ|これ|それ|今回|先月|今日|明日|昨日|時間|会場|場所|日時|日付|集合|予定)|(?:さん|くん|様|ちゃん|人|たち|曜日)$",label):
        return None
    return label


def declared_topic(q):
    return topic(q) or _plan_label(q)


def _known_topic(q,known):
    name=declared_topic(q)
    if name:return name
    match=_PLAN_LOOKUP.search(q)
    if match and match[1] in known:
        return match[1]
    return None


def plan_memo(text):
    """Remove a leading topic switch only from an explicit plan, never a quote."""
    suffix=_PLAN_OPEN.sub("",text)
    if suffix!=text and declared_topic(plain(suffix)) and CLOCK.search(plain(suffix)):
        return suffix
    return text


# Reporting a visit, an impression or a missed event is not setting a date.
# It must not overwrite a later event of the same name during history replay.
_VISIT = re.compile(
    r"(?:行っ|いっ|出|寄っ|観|見|帰っ|受け|通っ|参加し|出席し|欠席し|遅刻し)"
    r"(?:た|ちゃった|なかった|て(?:[き来](?:た|ました)|る|いた|しまった|います))"
    r"|(?:行き|寄り|帰り|通い|出|観|見|受け|参加し|出席し|欠席し|遅刻し)(?:ました|ませんでした)"
    r"|(?:行け|参加でき|出られ|間に合わ|間に合い)(?:なかった|ませんでした)"
    r"|(?:面白|楽し|嬉し|すご|良|よ|つまらな|難し)かった|(?:緊張し|疲れ)(?:た|ました)"
    r"|行(?:くか|こうか|きたい)|参加(?:しようか|するか|したい)|迷って|悩んで")


def visit_report(q):
    match=TOPIC.search(q)
    return bool(match and _VISIT.search(q[match.end():]) and not re.search(
        r"日(?:時|程|付)は|時刻は|会場は|開始は|(?:を|に)(?:変更|訂正|修正)|に決定|(?:次回|次の)(?:は|予定)",q[match.end():]))


def clock(m):
    period, h, half, mins, digits = m.groups()
    hour = int(h)
    minute = int(mins or digits or (30 if half else 0))
    if hour > (12 if period else 23) or minute > 59:
        raise ValueError
    return (period or "") + str(hour) + "時" + (f"{minute}分" if minute else "")


def fields(q, today):
    """A date or weekday change supersedes the previous calendar component."""
    out = {}
    times, days, weekdays = list(CLOCK.finditer(q)), list(DAY.finditer(q)), list(DOW.finditer(q))
    if any(len(lst)>1 for lst in (times, days, weekdays)):
        # Only accept an explicit old -> new correction.
        if not re.search(r"から|ではなく|じゃなく",q) or not EDIT.search(q):
            return {}
        return fields(re.split(r"から|ではなくて?|じゃなくて?",q)[-1],today)
    if times:
        out["time"] = clock(times[0])
    if days:
        y,m,d = days[0].groups()
        md = date(int(y or 2000),int(m),int(d))
        if y and weekdays and WEEK[md.weekday()] != weekdays[0][1]:
            raise ValueError
        out["date"] = (y+"年" if y else "")+f"{md.month}月{md.day}日"
        out["weekday"] = weekdays[0][1]+"曜日" if weekdays else ""
        out["calendar"] = date(int(y),int(m),int(d)) if y else None
    elif weekdays:
        w = weekdays[0][1]
        period = re.search(r"再来週|来週|今週",q)
        out.update(weekday=w+"曜日",date="",calendar=None)
        if period:
            weeks = {"今週":0,"来週":1,"再来週":2}[period[0]]
            out["calendar"] = today+timedelta(days=7*weeks+WEEK.index(w)-today.weekday())
            out["date"] = period[0]
    elif day:=re.search(r"今日|明日|明後日", q):
        actual = today+timedelta(days={"今日":0,"明日":1,"明後日":2}[day[0]])
        out.update(date=day[0],weekday="",calendar=actual)
    changed_site=re.search(r'(?:会場|開催地|場所)(?:(?:の(?:方|ほう))?だけ|の方|のほう)?(?:を|が|は|も)?(?:変わった|変えた|変更|訂正|修正|変えます|変わります)(?:よ|ね|しました|です|します)?[、。!]+(?:次は|今回は|今度は|新しい(?:場所|会場)は)?(?P<site>[一-龯ァ-ヶぁ-んA-Za-z0-9ー]{0,24}?'+SITE+r')に(?:なった|なりました|変更|決まりました|変えた|します)(?:よ|ね)?[。!]*$',q)
    if direct:=(venue_edit(q) or decided_venue(q)):
        out['place']=direct
    elif changed_site:
        out['place']=changed_site['site']
    elif place:=PLACE.search(q):
        value = place[1]
        if not re.search(r"そのまま|同じ|変わ|変え|変更[しさ]|決めて|に(?:決め|決ま|しよう|した|しました)|どう|だっけ|未確定|仮に|どこ|その場所|ここ|そこ|未定|教え|お願い|まとめて|書いて|文章|[一1]文|伝えて|直して|なおして|修正して|送信|[?]",value):
            out["place"] = value
    elif (place:=BARE_PLACE.search(q)) and not re.search(r"から|出発|経由|移動|帰り|じゃなく|ではなく",q):
        value=place["site"]
        if not re.search(r"に|から|集合は|まで|[時分半]|[今明昨]日|曜日|会議は",value):
            out["place"]=value
    for k,label in [("place","場所|会場"),("time","時刻|時間"),("date","日付|日程")]:
        if re.search(r"(?:"+label+r")(?:は|を|が)(?:まだ)?(?:未定|未確定|白紙|取り消し)",q):
            out[k] = ""
            if k == "date":
                out.update(weekday="",calendar=None)
    return out


def format_answer(q, event, item, ask, now, *, saved_plan=False):
    when, weekday, actual = item.get("date",""),item.get("weekday",""),item.get("calendar")
    want_day = bool(re.search(r"日付|日程|何日|何月|曜日|何曜|いつ|日時",q))
    want_time = bool(re.search(r"時間|時刻|何時|いつ|日時",q))
    want_place = bool(re.search(r"場所|会場|どこ|開催地",q))
    # When the speaker asks for both time and venue, include the saved
    # day so two events at the same clock time remain distinguishable.
    if saved_plan and want_time and want_place and (when or weekday) and not re.search("だけ|のみ|曜日は不要|日付はいら",q):
        want_day=True
    if not ask or not any((want_day,want_time,want_place)):
        want_day=want_time=want_place=True
    chunks=[]
    if want_day:
        if actual and (re.search(r"何月|何日|日付",q) or item.get("anchor")!=now):
            when=f"{actual.month}月{actual.day}日"
        if re.search(r"曜日|何曜",q) and not weekday and actual:
            weekday=WEEK[actual.weekday()]+"曜日"
        if when or weekday:
            chunks.append(when+("の" if when and weekday else "")+weekday)
        elif ask and not want_time:
            return "日付はまだ確認できていません。"
    if want_time and item.get("time"):
        chunks.append(item["time"])
    if want_place and item.get("place"):
        chunks.append(item["place"])
    if ask and not chunks:
        return "まだ確認できていません。"
    if not chunks:
        return None
    answer=("" if ask else event+"は")+"、".join(chunks)+"です。"
    if ask and want_time and want_place and not item.get("place"):
        answer+="場所はまだ確認できていません。"
    elif ask and want_time and want_place and not item.get("time"):
        answer+="時刻はまだ確認できていません。"
    return answer


# A request to write the current plan is a read, never a new location
# or a reason to forward the underlying note. Require both fields and
# an explicit, named event. Do not infer a meeting from other drafts.
_EVENT_LINE = re.compile(
    r"(?:の|は|について[、。]?)(?:日時|日程|日付と(?:開始)?時刻|日にちと時間)"
    r"(?:と|、|および)(?:会場|開催場所|場所)(?:だけ)?(?:を|は)?[、。]?"
    r"(?:短く|簡潔に)?(?:(?:[1一]文|ひとこと|[1一]言|短い文)(?:だけ)?(?:で|に)|(?=まとめて))"
    r"(?:まとめて|書いて|教えて|伝える文にして|お願い(?:します)?|して)(?:くれる|ほしい|ください|下さい|ね)?[。!、?]*"
    r"(?:(?:(?:送信|転送)(?:は|を)?し|送ら)(?:ないで|なくていい)(?:ね|ください|下さい|よ|です)?[。!]*)?$")


_SHORT_PLAN = re.compile(
    r"の(?:予定|日程)(?:だけ)?(?:を|は)?[、。]?"
    r"(?:(?:友達|友だち|仲間|みんな|家族|同僚|相手)に(?:伝える|知らせる|送る)(?:ための)?)?"
    r"(?:短く|簡潔に)?(?:(?:[一1]文|ひとこと|[一1]言|短い文)(?:だけ)?(?:で|に)|(?=まとめて))"
    r"(?:まとめて|書いて|して|教えて|お願い(?:します)?)(?:くれる|ほしい|ください|下さい|ね)?[。!、?]*"
    r"(?:(?:(?:送信|転送)(?:は|を)?し(?:ないで|なくていい)|送ら(?:ないで|なくていい)|"
    r"(?:送信|送るの)(?:は|なら)(?:私|僕|自分|こっち)(?:が|で)(?:やる|する|送る|します)(?:から|ね|よ)?)(?:ね|ください|下さい|よ|です)?[。!]*)?$")
_UNCHANGED = re.compile(
    r"(?:会場|場所|時刻|時間|曜日|日時|日程|日付)(?:は|も|が)?[、]?"
    r"(?:変わってい?ない|変わっていません|そのまま|同じ)(?:で合ってる|です|だ)?(?:んだ|んです)?"
    r"(?:よね|だよね|ね|だっけ|かな|ですか|か|でしょうか)[。!?]*$")


def _ask(q,brief):
    return bool(brief or ASK.search(q) or _UNCHANGED.search(q) or
                re.search(r'だっけ|たっけ|でしたか|したかな|覚えて(?:る|ますか)|確認だけ|確認したい|変更しましたか|変わりましたか|合ってる',q))


def event_line_request(q, known=None):
    if (not (_EVENT_LINE.search(q) or _SHORT_PLAN.search(q)) or not (known or TOPIC.search(q))
            or re.search(r"変更|修正|訂正|直して|なおして|これから決め|取り消|してみた|なら|例として|したら",q)):
        return False
    return not (CLOCK.search(q) or DAY.search(q) or DOW.search(q))


def event_line(event,item,today):
    date_part=format_answer("日時",event,item,True,today)
    place=item.get("place")
    if not place or not item.get("time") or not (item.get("date") or item.get("weekday")):
        return format_answer("日時と場所",event,item,True,today)
    when=date_part.removesuffix("です。").replace("、","の",1)
    return f"{event}は{when}、{place}です。"


def resolve(rows, question, today=None):
    """No events survive a cleared history, another model, or a different scope."""
    today=today or date.today()
    events={}
    active=None
    for row in [*rows, {"role":"user","content":question,"current":True}]:
        if row["role"]!="user":
            continue
        current=row.get("current")
        q=plain(row["content"])
        name=_known_topic(q,events)
        if (len(q)>210 or TENTATIVE_CHANGE.search(q) or EXCLUDE.search(q) or len(TOPIC.findall(q))>1 or visit_report(q)
                or social.introduced_literal(row["content"]) is not None or social.reported_request(row["content"])):
            active=None
            continue
        if not name and CLOCK_QUERY.search(q) and not re.search(r"予定|会場|さっき|その件",q):
            active=None
            continue
        # Drop only negated clauses. A positive correction of another field
        # in the same utterance still applies (e.g. a new time, same room).
        if KEEP.search(q):
            q="、".join(part for part in re.split(r"[、。]",q) if part and not KEEP.search(part))
            if not q:
                active=name or active
                if current and active in events:
                    return format_answer("",active,events[active],False,today)
                continue
        if re.search(r"忘れて|リセット|取り消|キャンセル|中止",q) and not ASK.search(q):
            if name or active:
                events.pop(name or active,None)
            elif re.search("全部|すべて|全て",q):
                events.clear()
            active=None
            continue
        brief=event_line_request(q,name)
        ask=_ask(q,brief)
        replacement=REPLACE.search(q) if not ask else None
        subject=name or (active if EDIT.search(q) or venue_edit(q) or replacement or ask and re.search(r"何時|時刻|曜日|場所|会場|いつ|どこ|日付",q) else None)
        if (not subject and replacement and len(events)==1 and re.search(r"(?:会場|場所|開催地)(?:は|を|も|が)?(?:変わ|変え|変更|訂正|修正)",q)
                and not re.search(r"他の|別の|別件|別に|ほかの|例え|まだ|なら|だっけ|かも|らしい|検討|推測|という|と言|って言",q)):
            # A role assignment can intervene between a venue and its
            # correction. Resume only if the old place matches exactly.
            key,item=next(iter(events.items()))
            if (replacement['old']==item.get('place') and
                    re.fullmatch(r"[一-龯ァ-ヶぁ-んA-Za-z0-9ー]{0,22}?"+SITE,replacement['new'])):
                subject=key
        if not subject:
            active=None
            continue
        if not name and re.search(r"電車|列車|バス|出発|駅に|何分[前後]|分[前後]|買|釣り|計算|乗り|天気",q):
            active=None
            continue
        if not name and len(events)>1 and not replacement:
            active=None
            if current:
                return "どの予定のことですか？" if ask else "どの予定を変更しますか？"
            continue
        if ask:
            if subject not in events or re.search(r"変更前|訂正前|最初|以前|元の|何分|[何\d一二三四五六七八九十半]時間|所要時間|時間がかか|終了|終わ|から何時|理由|なぜ|提案|準備|間に合|[分時]前|[分時]後|誰|だれ|名前|担当|どなた|参加|どう|持ち物|比較|詳細|調べ|話して",q):
                active=None
                continue
            active=subject
            if current and (brief or re.search(r"日付|曜日|何曜|いつ|時刻|場所|会場|どこ|何時|何日|日程|日時|時間",q)):
                if brief:return event_line(subject,events[subject],today)
                return format_answer(q,subject,events[subject],True,today)
            continue
        anchor=today
        if row.get("created"):
            anchor=datetime.fromisoformat(row["created"]+"+00:00").astimezone().date()
        try:
            if replacement:
                change=corrected_fields(q,events.get(subject),anchor)
                if not change and not EDIT.search(q):
                    active=None
                    continue
            else:
                change={}
            change=change or fields(q,anchor)
        except ValueError:
            if current:
                return "日時が合っているか、もう一度教えてください。"
            continue
        if not change or not name and not EDIT.search(q) and not replacement:
            continue
        if "calendar" in change:
            change["anchor"]=anchor
        item=events.setdefault(subject,{})
        item.update(change)
        active=subject
        if current:
            return format_answer(q,subject,item,False,today)
    return None


def _raw_edit(raw, old, start, end, replacement):
    """Replace one normalized field without rewriting the user's other words."""
    if raw == old:
        return raw[:start]+replacement+raw[end:]
    # Character offsets change under NFKC, spaces and kanji/Arabic numerals.
    # A unique span must still coincide with the same prefix and suffix.
    for left in range(len(raw)):
        if raw[left].isspace() or plain(raw[:left])!=old[:start]:
            continue
        for right in range(left+1,min(len(raw),left+(end-start)*4+16)+1):
            if raw[right-1].isspace() or plain(raw[left:right])!=old[start:end]:
                continue
            text=raw[:left]+replacement+raw[right:]
            if plain(text)==old[:start]+replacement+old[end:]:
                return text
    return ""


# A simple deadline (for a borrowed item, a submission, etc.) need not have
# an event name. Edit it only on explicit instructions naming the memo.
# Keep the event detection used for general conversation unchanged.
_DUE_WORDS=r'返却|提出|納品|受け取り|引き取り|支払い|発送|返送'
_DEADLINE=re.compile(r'(?P<kind>'+_DUE_WORDS+r')(?:日|の期限|期限)?(?=は|が|を|の曜日|の日時|の時刻|の時間|の期日|の予定|、|$)')
_DEADLINE_CHANGE=re.compile(
    r'^(?:じゃあ|それじゃあ?|あと|あの)?[、。]*(?:その|あの|例の|さっきの|今の)?'
    r'(?P<label>(?:[一-龯ァ-ヶA-Za-z0-9ー]{1,18}の)?)'
    r'(?P<when>'+_DUE_WORDS+r')(?:日|の期限|期限)?'
    r'(?:の(?:曜日|日時|時刻|日付|時間))?(?:は|が|を)?[、]*'
    r'(?P<value>[^。!?]{1,28}?)[、。!]*(?:今の|その)?メモ(?:の(?P<field>曜日|日時|時刻|日付|時間))?(?:を|も)?'
    r'(?:直して|なおして|変更して|修正して|更新して|訂正して)(?:ね|ください)?[。!]*$')


def _due_update(q):
    m=_DEADLINE_CHANGE.fullmatch(q)
    if not m:return
    value=re.sub(r'に(?:変わった|変わりました|なった|なりました|変更した|変更になった)(?:よ|んだ|んです)?$|(?:だよ|です|にして|で|に)$','',m['value'])
    field='weekday' if DOW.fullmatch(value) else 'date' if DAY.fullmatch(value) else 'time' if CLOCK.fullmatch(value) else None
    allowed={'曜日':'weekday','日付':'date','時間':'time','時刻':'time'}
    if not field or m['field'] in allowed and allowed[m['field']]!=field:return
    return m['label']+m['when']


def _matches_deadline(line,name):
    hits=list(_DEADLINE.finditer(line))
    if len(hits)!=1:return False
    head=line[:hits[0].end('kind')]
    return ((head==name if 'の' in name else head.endswith(name))
            and not re.search(r'取りやめ|取消|キャンセル|不要|ないと|かも|未定|なし|中止|予定だった|変更前|だった|保留|例文|記録用',line))


def recent_candidate(lines, requested, anchor):
    """Only for a qualified read of one active, recently referenced event."""
    if not isinstance(anchor,str) or not anchor or anchor not in lines:return
    current=declared_topic(plain(anchor))
    if not current or len(current)!=len(requested):return
    titles=[declared_topic(plain(x)) for x in lines]
    if requested in titles or any(requested in x for x in lines):return
    for tail in ('巡り','めぐり','見学会','発表会','体験会','勉強会','撮影会','ツアー','ワークショップ'):
        if (len(current)>len(tail) and current.endswith(tail) and requested.endswith(tail)
                and sum(1 for k in titles if k and k.endswith(tail))==1):
            return current


def saved(notes, term, focus="", anchor=""):
    """Look up a single named saved event locally. Only revise an explicitly named field.
    An unnamed edit must immediately follow an explicit save or a successful lookup.
    Do not replace an entire memo or drop its other content or metadata.
    """
    q=plain(term)
    if (not q or len(q)>210 or TENTATIVE_CHANGE.search(q) or EXCLUDE.search(q) or len(TOPIC.findall(q))>1 or visit_report(q)
            or social.introduced_literal(term) is not None or social.reported_request(term)):
        return {}
    if KEEP.search(q):
        # A request to leave one of several plans alone should stay on
        # this device. Never interpret negation as a calendar update.
        event=topic(q)
        if (event and re.fullmatch(r'(?:(?:あっ?|じゃあ|それと|あと|でも)[、。!]*)?'+re.escape(event)
                +r'(?:の(?:方|ほう|メモ|予定))?(?:は|を|だけは)[、。]?(?:変更し|訂正し|修正し|直さ|変え)ないで(?:ください|ね|よ)?[。!]*',q)
                and any(topic(plain(line))==event for line in notes.splitlines())):
            return dict(answer=event+'のメモは変更しません。')
        return {}
    deadline=_due_update(q)
    titles={declared_topic(plain(line)) for line in notes.splitlines()}
    name=deadline or _known_topic(q,titles)
    # A possible ASR mismatch is never an edit or a new focus.
    if not name and focus and focus in titles:
        query=re.fullmatch(r"([一-龯ぁ-んァ-ヶー]{2,22})の((?:時間|日時|時刻)(?:と(?:集合場所|会場|場所))?|集合場所|会場|場所)(?:を)?(?:教えて|確認したい)(?:ください)?[。!?]*",q)
        if query and recent_candidate(notes.splitlines(),query[1],anchor)==focus:
            exact=saved(notes,focus+'の'+query[2]+'を教えて')
            if exact.get('answer') and exact.get('anchor')==anchor:
                return dict(answer='直前の「'+focus+'」のことなら、'+exact['answer'])
    event=name or focus
    if name and not deadline and any(k and k!=name and k not in name and k in q for k in titles):
        return {}
    if not event or (not name and re.search(r'電車|出発|帰り|到着|天気|別の|別件|手前|何分|遅ら|早め',q)):
        return {}
    if not name:
        # One local follow-up may omit the event. Never reinterpret a new
        # topic (「いつも」, a different person, device time) as that event.
        lead=re.sub(r'^(?:(?:えっと|じゃあ|それじゃ|それと|あと|それで|では|まず|あの|うん|今度は|その|さっきの|前の|改めて|もう一度|ちょっと|確認だけ(?:だよ|です)?)[、。!]*)+','',q)
        if (not re.match(r'(?:今の予定|現在の予定|予定|開催|開始|集合|時刻|日付|日程|日時|時間|場所|会場|何時|何曜|曜日|何日|いつ(?!も|か|まで|でも)|どこ|訂正|変更|修正|午前|午後|朝|夜|\d)', lead)
                or re.search(r'いつも|いつか|何時でも|何時も|今何時|スマホ|電話番号|名前|[のに]いた|確認したら|見たら',lead)):
            return {}
    found=[line for line in notes.splitlines() if
           (_matches_deadline(plain(line),event) if deadline else declared_topic(plain(line))==event) and
           not EXCLUDE.search(line) and not ASK.search(plain(line)) and not visit_report(plain(line))
           and social.introduced_literal(line) is None and not social.reported_request(line)]
    if not found:return {}
    brief=event_line_request(q,name)
    ask=_ask(q,brief)
    unclear=not ask and not venue_edit(q) and UNCLEAR_SITE.search(q)
    if not ask and not EDIT.search(q) and not venue_edit(q) and not unclear:return {}
    event_notes=found
    if len(found)!=1 and not deadline and anchor in found and event==focus:
        found=[anchor]
    if len(found)!=1:return dict(answer='同じ名前の予定が複数あります。記憶から対象を選んでください。')
    raw=found[0]
    old=plain(raw)
    today=date.today()
    if re.search('変更前|訂正前|最初|以前|元の|次の予定|取り消|キャンセル|消して|削除|忘れ|中止|未定|仮の|なら|例えば|たとえば|自分で|してもいい|ですか|かな$',q) and not ask:return {}
    if ask:
        if re.search(r'変更前|訂正前|以前|過去|元の|最初|中止|取り消|キャンセル|理由|何分[前後]|何時間|何時[間ご]|間に合|までの|だれ|誰|どなた|名前|担当|持ち物|おすすめ|なぜ|検索|提案|調べ|用意|終わり|終了|開場|締切',q):return {}
        if not (brief or re.search(r'日付|曜日|何曜|いつ|時刻|場所|会場|どこ|何時|何日|日程|日時|時間|今の予定|現在の予定|覚えて(?:る|ますか)|もう一(?:回|度)',q)
                or CLOCK.search(q) or DAY.search(q) or DOW.search(q)):return {}
        try:
            stored=fields(old,today)
            # A leading question is not a correction. Restate the stored facts
            # even when the recognition result omitted a question mark.
            if not stored:return {}
            reply=event_line(event,stored,today) if brief else format_answer(q,event,stored,True,today,saved_plan=True)
            if reply and _UNCHANGED.search(q):
                reply='今のメモでは、'+reply
        except ValueError:
            return {}
        return dict(answer=reply,focus=event,anchor=raw) if reply else {}
    if unclear and not re.search(r'まだ|やめ|やっぱり|として|場合|そ[れの]|同じ|以外|変更せず|勝手に|前の|しないで|だけど|という|って言',q):
        try:
            current=fields(old,today).get('place')
        except ValueError:
            return {}
        if current:
            return dict(answer='メモはまだ'+current+'です。変更先をもう一度教えてください。',focus=event,anchor=raw,pending='place')
    if not re.search(r'訂正|変更|修正|直して|なおして|変え(?:ます|て|た)|変わ(?:った|ります|りました)',q) and not venue_edit(q):return {}
    if re.search(r'確認(?:だけ|です|して)|変更したの|され(?:た|ました)か|ましたか|ますか|でしょうか|だったか|はず|思う|するか|かどうか|つもり|かしら|かね|わから|分から',q):return {}
    if re.search(r'だったら|ほかの|相談(?!会)|お願いしたいけど|検討|(?:したい|しよう|しようか|すると|したら|らしい|みたい|かも|ほしいと思|言われ|と聞|って聞|の予定はどう|について)',q):return {}
    try:
        prev=fields(old,today)
        change=fields(q,today)
    except ValueError:
        return dict(answer='日時をもう一度確認してください。')
    values=[k for k in ('time','place','weekday','date') if change.get(k)]
    if not values and prev.get('time') and re.fullmatch(
            r'(?:(?:'+re.escape(event)+r')の)?(?:時間|時刻)(?:だけ|を|の)?(?:訂正|変更|修正)(?:します|です|するね|するよ)?[。！!]*',q):
        return dict(answer=event+'は何時に変えますか？',focus=event,anchor=raw,pending='time')
    if not values or any(not prev.get(key) for key in values):return {}
    if 'weekday' in values and prev.get('date') or 'date' in values and prev.get('weekday'):return {}
    if 'time' in values and re.search('時間差|締切|出発|到着|終了|集合時間|解散|開場|別日',q):return {}
    # Two fields can be edited together only on a single, existing note
    # with an explicit directive. Validate both substitutions before saving.
    if len(values)>1:
        if (len(values)!=2 or 'time' not in values or not name or
                not re.search(r'(?:メモ|予定|記録|内容)(?:を|も|の方も)?(?:直して|なおして|変更して|修正して|更新して|訂正して)(?:ね|ください)?[。!]*$',q)
                or re.search(r'から|または|じゃなく|ではなく|そのまま|だけ|以外|やめ|やっぱり|今週|来週|再来週',q)
                or len(list(CLOCK.finditer(q)))!=1 or len(list(DAY.finditer(q)))+len(list(DOW.finditer(q)))!=1):
            return {}
    spans=[]
    replacements={}
    for key in values:
        value=change[key]
        if key=='place':
            if not re.search(r'場所|会場|開催地',q) or old.count(prev[key])!=1:return {}
            at=old.index(prev[key])
            spans.append((at,at+len(prev[key]),value))
        else:
            matches=list({'time':CLOCK,'date':DAY,'weekday':DOW}[key].finditer(old))
            if len(matches)!=1:return {}
            m=matches[0]
            if key=='time' and m[1] and value[0].isdigit() and int(value.split('時')[0])<=12:
                value=m[1]+value
            if key=='date' and (not DAY.fullmatch(value) or bool(m[1])!=bool(DAY.fullmatch(value)[1])):
                return {}
            short=key=='weekday' and not m[0].endswith('日')
            spans.append((m.start(),m.end(),value.rstrip('日') if short else value))
        replacements[key]=value
    new=raw
    for start,end,value in sorted(spans,reverse=True):
        new=_raw_edit(new,plain(new),start,end,value)
        if not new:return {}
    if plain(new)==old:return dict(answer='すでにその内容で覚えています。',focus=event,anchor=raw)
    if len(notes)+len(new)-len(raw)>4000 and new not in notes.splitlines():return {}
    try:
        check=fields(plain(new),today)
    except ValueError:
        return {}
    if (not all(check.get(k)==v for k,v in replacements.items())
            or any(prev.get(k)!=check.get(k) for k in ('time','place','weekday','date') if k not in values)):
        return {}
    changed=[k for k in ('date','weekday','time','place') if k in values and check.get(k)!=prev.get(k)]
    if not changed:return dict(answer='すでにその内容で覚えています。',focus=event,anchor=raw)
    labels=dict(time='時刻',date='日付',weekday='曜日',place='場所')
    title='と'.join(labels[k] for k in changed)
    actual='、'.join(check[k] for k in changed)
    # Equivalent formatting of the same fact should not produce a second note.
    same=next((s for s in event_notes if s!=raw and plain(s).strip("。").replace("、","")==plain(new).strip("。").replace("、","")),None)
    new=same or new
    return dict(old=raw,new=new,answer=event+'の'+title+'を'+actual+'に直しました。',focus=event,anchor=new)
