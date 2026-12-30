"""Timing a conversational plan is a calculation, not a timer or a saved edit."""
import unittest

from core.schedule_math import answer


def spoken(*lines):
    return [m for line in lines for m in (
        {"role":"user","content":line},
        {"role":"assistant","content":"午後11時から10分間ですね。"})]


class TimeMath(unittest.TestCase):
    def test_timed_runs_and_the_gaps_between_them(self):
        for q,clock in (
            ('九時から四十分ずつ、休みなしで三回続けたら、終わるのは何時？','11時'),
            ('時速じゃなくて、時間を聞くね。午後一時四十分から五十五分の休憩を取れば、何時に戻ればいい？','14時35分'),
            ('十時半から25分ずつ4回、間に5分ずつ休んだら何時に終わる？','12時25分'),
            ('23時20分から30分の練習を3回連続でやると、何時に終わりますか？','翌日0時50分'),
            ('午後3時から1時間半ずつ2回やると終了は何時ですか？','18時')):
            self.assertTrue((answer([],q) or '').startswith(clock+'に'),q)
        for q in ('9時から20分ずつ、何度か休んで3回やると何時に終わる？',
                  '9時から20分ずつ、休みなしで3回、間に5分ずつ休んだら何時に終わる？',
                  '10時から一時間ずつ0回やると何時に終わる？',
                  '10時からおすすめの休憩を入れると何時に終わる？',
                  '9時から40分ずつ3回やると何時に終わる？という例を翻訳して。',
                  '9時から10分ずつ3回だと何時に終わる？って聞かれたの。'):
            self.assertIsNone(answer([],q),q)

    def test_breaks_in_short_clauses_and_followup_questions(self):
        schedule='午後一時四十分から、二十五分の説明を三回。間は五分ずつ休憩。終わるのは何時？'
        alt='夜十一時半から、二十分の面談を二回、間に五分の休憩を入れると何時に終わる？'
        self.assertEqual(answer([],schedule),'15時5分に終わります。')
        self.assertEqual(answer([],alt),'翌日0時15分に終わります。')
        self.assertEqual(answer(spoken(alt),'休憩なしなら何時まで？'),'翌日0時10分に終わります。')
        for q,want in (('休憩を含めて何分？','85分です。'),('四回にしたら何時に終わる？','15時35分に終わります。'),
                       ('休憩を10分ずつにしたら何時に終わる？','15時15分に終わります。'),
                       ('一回なら終了時刻は何時ですか？','14時5分に終わります。')):
            self.assertEqual(answer(spoken(schedule),q),want)
        for q in ('9時から30分の練習を4回。間の休憩は5分ずつ。終了は何時？',
                  '9時から30分の発表を4回。各回の間に5分の休憩を入れる。終わりは何時？',
                  '9時から30分の講演を4回、間には5分ずつ休む。何時まで？'):
            self.assertEqual(answer([],q),'11時15分に終わります。',q)
        for q in ('3回にしてはどうか迷ってる。何時に終わる？','三回にしないで。何時まで？','間は10分の予定を取り消したら何時まで？',
                  '4回にしたら何時に終わる、と言って','「4回にしたら何時に終わる？」'):
            self.assertIsNone(answer(spoken(schedule),q),q)
        self.assertIsNone(answer(spoken(schedule,'別の話をするね。'),'4回にしたら何時に終わる？'))
        self.assertIsNone(answer([dict(role='assistant',content=schedule)],'4回にしたら何時に終わる？'))
        self.assertIsNone(answer([],schedule+'の英訳をして。'))
        self.assertIsNone(answer([],schedule.replace('五分ずつ休憩','まだ五分も休めないよ')))
        self.assertIsNone(answer([],schedule.replace('三回','九十九回')))
        self.assertIsNone(answer([],schedule.replace('三回','零回')))
        self.assertIsNone(answer([],schedule.replace('三回','三回連続')))
        self.assertIsNone(answer([],schedule.replace('午後一時','午後二十五時')))

    def test_unknown_break_is_never_counted_as_zero(self):
        pending='10時から20分の講義を3回。休憩はまだ決めていません。終了は何時になる？'
        self.assertEqual(answer([],pending),'休憩を除くと11時です。実際の終了は休憩時間によって変わります。')
        self.assertEqual(answer(spoken(pending),'休憩を10分ずつにすると何時に終わる？'),'11時20分に終わります。')
        self.assertEqual(answer(spoken(pending),'休憩なしなら何時に終わる？'),'11時に終わります。')
        self.assertIsNone(answer([],pending.replace('休憩はまだ決めていません','休憩は10分以下にしたい')))

    def test_count_the_breaks_only_when_the_wording_specifies_them(self):
        prefix='13時から30分ずつ3回、'
        both='休憩が1回なら14時40分、毎回の合間に休むなら14時50分に終わります。'
        for gap in ('途中に10分の休憩を入れたら','間に10分休んだら'):
            self.assertEqual(answer([],prefix+gap+'何時に終わる？'),both)
        for gap in ('間に10分ずつ休憩をはさむと','間に毎回10分休めば','間にそれぞれ10分休んだら'):
            self.assertEqual(answer([],prefix+gap+'何時に終わる？'),'14時50分に終わります。')
        self.assertIsNone(answer([],prefix+'間に10分入れたら何時に終わる？'))

    def test_scenario_and_actual_edit_are_separate(self):
        first='打ち合わせは、午前十時から四十五分間なんだ。'
        a='何時に終わる予定？'
        b='開始時刻を十五分遅らせると、終わりは何時？'
        c='二十分だけ延ばしたら、今度は何時まで？'
        self.assertEqual(answer(spoken(first),a),'10時45分までです。')
        self.assertIn('11時まで',answer(spoken(first,a),b))
        self.assertIn('11時20分',answer(spoken(first,a,b),c))
        context=spoken(first,a,b,c)
        self.assertIn('40分空きます',answer(context,'次の予定は正午からだよ。間に何分空く？'))
        self.assertIn('10時から',answer(context,'本当の開始時刻は何時？'))
        self.assertIn('16時45分',answer(spoken(first,'ごめん、開始は午後4時に変更だよ。'),a))
        self.assertIn('15時50分',answer(spoken(first,'開始時刻は16時に変更です。'),'十分前に会場に着くなら、何時に着けばいい？'))

    def test_elliptic_start_and_end_distinguish_real_from_hypothetical(self):
        a='打ち合わせは午前10時から45分間'
        b='開始を15分遅らせたら何時に終わる？'
        series=spoken(a,b)
        for text in ('本当の開始時刻は？','予定では何時から？','元の開始は何時だっけ？','もともとは何時から？'):
            self.assertEqual(answer(series,text),'10時からです。',text)
        for text in ('本来の終了時刻は？','最初は何時まで？','予定通りだと何時まで？'):
            self.assertEqual(answer(series,text),'10時45分までです。',text)
        for text in ('その場合は何時から？','その場合の開始時刻は？','それだと開始は何時？'):
            self.assertEqual(answer(series,text),'10時15分からです。',text)
        self.assertEqual(answer(series,'何時まで？'),'11時までです。')
        for text in ('雨の場合は何時から？','電車の始まりは？','その場合はもしも1時間空いたら何時に終わる？'):
            self.assertIsNone(answer(series,text),text)

    def test_midnight_overlaps_and_shorthand(self):
        q='何時に終わる？'
        self.assertIn('翌日0時20分',answer(spoken('授業は23:35から45分間だよ。'),q))
        night=spoken('会議は23時半から一時間。',q)
        self.assertIn('30分空きます',answer(night,'翌日の午前1時まで何分ある？'))
        self.assertIsNone(answer(night,'1時まで何分ある？'))
        case=spoken('講座は午前9時半から1時間半です。',q)
        self.assertIn('10分重なります',answer(case,'次が10時50分からだと、何分重なる？'))
        self.assertIn('間は空きません',answer(case,'次は午前11時から。間に何分空く？'))
        self.assertIn('翌日0時',answer(spoken('研修は午後11時から60分間です。'),q))

    def test_abstain_from_other_topics_and_unspecified_duration(self):
        query='何時に終わる？'
        lesson='明日の授業は10時から1時間半です。'
        for line in ['次の文をそのまま読んで、'+lesson,'例文です。'+lesson,'「'+lesson+'」','例えば'+lesson,
                     '昨日の研修は10時から45分間だった。','バスは10時から45分間。','雨の場合は中止。'+lesson,
                     '会議は午前13時から10分間。','授業は12時77分から10分間だよ。','今度は授業と会議、9時から10分間。',
                     '授業は10時から0分間。','授業は10時から45分間だったら？','研修は10時から1時間70分だよ。']:
            self.assertIsNone(answer(spoken(line),query),line)
        self.assertIn('所要時間',answer(spoken('土曜の勉強会は11時から。'),query))
        self.assertIsNone(answer(spoken(lesson,'昨日の夜は散歩したよ。'),query))
        self.assertIsNone(answer(spoken(lesson,'その話は忘れて。'),'授業は何時に終わる？'))
        self.assertIsNone(answer(spoken(lesson,'会議は12時から30分間です。'),query))
        self.assertIsNone(answer(spoken(lesson),'開始を十分早めないで。何時に終わる？'))
        self.assertIsNone(answer(spoken(lesson),'二時間短くすると、終わりは何時？'))
        self.assertIsNone(answer(spoken(lesson),'開始を十分早めて、さらに十分延長すると、何時まで？'))
        self.assertIsNone(answer(spoken(lesson),'予定を変更して、終了は何時？'))
        self.assertIsNone(answer(spoken(lesson),'開始を10分早めるには何をすればいい？'))


    def test_revisions_and_shifted_arrival_do_not_rewrite_the_agenda(self):
        first="今日の研修は午前九時から四十分間です。"
        revision="研修は午後2時に変更したよ。"
        shorter="所要時間は三十分に変更だよ。"
        later="開始を15分遅らせると何時に終わる？"
        q="終了時刻を教えて。"
        self.assertIn("14時40分",answer(spoken(first,revision),q))
        self.assertIn("14時30分",answer(spoken(first,revision,shorter),q))
        history=spoken(first,revision,shorter,later)
        self.assertIn("14時5分",answer(history,"10分前に着くなら何時に着けばいい？"))
        self.assertIn("14時から",answer(history,"本当の開始時間は何時だったっけ？"))
        self.assertIsNone(answer(spoken(first,"始まりは変更するよ。"),"研修の終了時刻を教えて。"))
        self.assertIsNone(answer(spoken(first,"研修は休みになったよ。"),q))
        self.assertIn("開始は9時",answer(spoken("会議は9時から。"),"何時に終わるかわかる？"))

    def test_unrelated_durations_literal_and_actual_times_do_not_mix(self):
        q="講座の終了は何時？"
        sample="次の文章をそのまま読んで。講座は午後4時から一時間半です。"
        actual="講座は午前九時半から三十分間。"
        self.assertIn("例文の条件なら17時30分",answer(spoken(sample),q))
        self.assertIn("実際の開始時刻は分かりません",answer(spoken(sample),"講座は何時からか、もう決まった？"))
        self.assertEqual(answer(spoken(actual,sample),q),"10時までです。")
        self.assertEqual(answer(spoken(sample,actual),q),"10時までです。")
        for text in ("講座は別の日です。朝8時から60分です。","講座は昨日9時から一時間だった。","講座は8時から30分の休憩だよ。",
                     "午後2時から面談の会場まで40分。","講座に向かうのは9時から45分だよ。","講座は延期です。9時から45分間。"):
            self.assertIsNone(answer(spoken(text),q),text)
        self.assertIsNone(answer(spoken(actual),"次は11時から15分間。朝礼が終わるまで何分ある？"))
        self.assertIsNone(answer(spoken(actual),"開始を15分遅らせると何時に終わる？を翻訳して。"))
        self.assertIn("35分空きます",answer(spoken(actual),"そのまま10時35分まで何分開く？"))
        self.assertIn("翌日0時20分",answer(spoken("会議は23時40分から40分。"),"何時に終わりますか？"))
        self.assertEqual(answer(spoken("研修は午前8時から40分間。","午後1時から90分間の面談もあるんだ。"),"研修の終了は何時？"),"8時40分までです。")

    def test_scoped_reply_and_quote_isolation(self):
        from core import dialogue,agenda
        from unittest.mock import Mock
        from copy import deepcopy
        plan="会議は10時から一時間半です。"
        ask="会議は何時に終わる？"
        def reply(history,settings=None,selected=None):
            backend=Mock(remote=True,native=False)
            backend.complete.return_value=iter(["テスト返答。"])
            snapshot=deepcopy(history)
            reply=list(dialogue.reply(backend,'test',ask,history,selected or [],False,dialogue.Job('timing'),preferences=settings or {}))
            self.assertEqual(history,snapshot)
            return reply
        normal=spoken(plan)
        self.assertEqual(reply(normal),[("Strata Chat · 予定の計算","11時30分までです。")])
        for prefs in ({"agenda":False},{"contextMode":"off"},{"dialogueAssist":False},{"length":"free"}):
            self.assertNotIn("11時30分",str(reply(normal,prefs)))
        self.assertNotIn("11時30分",str(reply(normal,selected=[0])))
        self.assertNotIn("11時30分",str(reply(spoken(plan,'その話は忘れて。'))))
        self.assertNotIn("11時30分",str(reply(spoken(plan,'ふーん。'),{"contextMode":"recent","turns":1})))
        sample='次の文をそのまま読んで、'+plan
        self.assertIsNone(agenda.resolve(spoken(sample),"会議は何時から？"))
        self.assertIsNone(agenda.resolve(spoken('明日の会議は何時かって聞かれました。'),"会議は何時から？"))
        self.assertIn('例文',str(reply(spoken(sample))))
        self.assertIn('11時30分',str(reply(spoken(plan,'次の文をそのまま読んで。会議は9時から。'))))

    def test_small_variations_with_no_language_model(self):
        for h in range(24):
            for minute in (0,9,30,59):
                for length in (1,20,35,60,75,149):
                    history=spoken(f'会議は{h}:{minute:02}から{length}分間です。')
                    hours,m=divmod(h*60+minute+length,60)
                    target=('翌日' if hours>=24 else '')+str(hours%24)+'時'+(str(m)+'分' if m else '')
                    self.assertEqual(answer(history,'会議の終了時刻は何時？'),target+'までです。')


if __name__=='__main__':unittest.main()
