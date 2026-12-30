"""Everyday prices, quantities and already-given conditions, without network."""
import unittest
from core import purchases as basket


class Payments(unittest.TestCase):
    def test_corrected_order_and_payment(self):
        order='封筒は1枚80円で15枚買う予定。全部で何円になる'
        revision='あ、15枚じゃなくて、18枚にしたら、いくら'
        paid='1500円だしたら、いくら戻ってくる'
        self.assertEqual(basket.supplies(order),'合計1200円です。')
        self.assertEqual(basket.supplies(revision,order),'合計1440円です。')
        self.assertEqual(basket.supplies(paid,revision,order),'60円です。')
        for line in [revision.replace('18枚','18箱'),revision.replace('15','14'),'それは保留']:
            self.assertEqual(basket.supplies(paid,line,order),'')

    def test_only_an_explicit_fraction_or_rounding_instruction(self):
        from core.dialogue import arithmetic
        for price in (1,17,35,199,299,517,1800,1999):
            for rate in (2,3,10,15,47,80,99,100):
                q=f'{price}円の{rate}%引きは、計算上いくら？'
                amount,remainder=divmod(price*(100-rate),100)
                expected=f"{amount}.{remainder:02d}".rstrip('0').rstrip('.')
                self.assertIn(f'{expected}円',arithmetic(q+'丸めずに教えて。'),q)
        first="百九十九円の二割引きだと、計算上はいくら？"
        self.assertEqual(arithmetic(first),"計算上は159.2円です。")
        self.assertEqual(arithmetic(first+" 丸めないで答えて。"),"計算上は159.2円です。")
        self.assertEqual(arithmetic("丸めずに教えて",first),"計算上は159.2円です。")
        self.assertFalse(arithmetic("丸めずに教えて","この間、199円だった"))
        self.assertFalse(arithmetic("税金を足して199円の2割引きを丸めずに教えて"))
        self.assertFalse(arithmetic("500円の101%引きだと計算上はいくら？"))
        self.assertEqual(arithmetic("割引じゃなくて値段そのままで計算して。",first),"割引前は199円です。")

    def test_currency_split_is_distinct_from_splitting_objects(self):
        from core.dialogue import arithmetic
        for price in (33,75,125,260):
            for count in (1,3,5,15):
                for people in (2,3,4,7):
                    a,b=divmod(price*count,people)
                    q=f"一つ、{price}円のパンを{count}個、合計してから{people}人で割ると、ぴったり分けられる？"
                    received=arithmetic(q)
                    self.assertIn(f"一人{a}円",received,q)
                    if b:self.assertIn(f"{b}円余ります",received)
                    else:self.assertIn("はい、",received)
        self.assertFalse(arithmetic('一個100円の飴を五個、三人で分けると一人何個？'))
        self.assertFalse(arithmetic('1個80円の飴を5個、0人で割るとぴったり分けられる？'))

    def test_ask_for_box_size_and_use_an_explicit_answer(self):
        from core.dialogue import arithmetic,_numeric_line
        request='1個200円の石鹸を3箱買うといくら？'
        self.assertFalse(arithmetic(request))
        self.assertEqual(basket.clarification(_numeric_line(request)),'1箱に何個入っていますか？')
        self.assertIn('変わります',basket.clarification(_numeric_line(request+'一箱に入っている数はまだ知らないよ。')))
        self.assertEqual(arithmetic('一箱に五個だよ',request),'合計3000円です。')
        self.assertEqual(arithmetic(request+'一箱に五個入っています。'),'合計3000円です。')
        self.assertFalse(arithmetic('一袋に五個入っています',request))
        self.assertFalse(arithmetic('一箱に五本入っています',request))
        self.assertFalse(arithmetic('一箱に五個だったら3000円じゃないよ',request))
        self.assertFalse(arithmetic('一箱に五個入っています','別の話。'))
        for s in ['1箱200円のせっけんを3箱買ったらいくら','1個100円の飴を2袋。全部でいくらと書いて','1個110円のチョコを2袋買って翻訳して']:
            self.assertFalse(basket.clarification(s))
        self.assertEqual(arithmetic('一通あたり110円かかるんだ。手紙を八通出したら、全部でいくら？'),'880円です。')
        self.assertFalse(arithmetic('一通あたり110円かかるんだ。手紙を八束出したら、全部でいくら？'))

    def test_prices_and_remainders(self):
        for price in (7,34,120,339,740,1210,34000):
            for n in (1,2,3,5,7,8,9,10,22):
                for unit in ("個","枚","本","冊","袋","つ","箱"):
                    with self.subTest(price=price,units=(n,unit)):
                        q=f"一{unit}{price}円の商品を{n}{unit}買ったよ。合計はいくら"
                        cost=price*n
                        self.assertEqual(basket.answer(q),f"{cost}円です。")
                        for paid in (cost-2,cost,cost+100):
                            due=paid-cost
                            label=f"{due}円です。" if due>=0 else f"{-due}円足りません。"
                            self.assertEqual(basket.answer(f"{paid}円払ったら、おつりはいくら",q),label)
    def test_supplies_and_prices_are_bound_to_the_same_unit_and_group(self):
        qty='班は5つで、各班に紙が9枚ずつ必要なんだ。合計で何枚'
        pending='それを用意するのにいくらかかるか。今の情報でわかる'
        price='一枚の値段は8円だよ。全部でいくら'
        self.assertEqual(basket.supplies(qty),'45枚です。')
        self.assertEqual(basket.supplies('4人に鉛筆を3本ずつ配ります。全部で何本'),'12本です。')
        self.assertEqual(basket.supplies('組は六つで各組にノートが五冊ずつ必要です。合計で何冊'),'30冊です。')
        self.assertIn('1枚あたり',basket.supplies(pending,qty))
        self.assertEqual(basket.supplies(price,pending,qty),'45枚で360円です。')
        self.assertEqual(basket.supplies(price,qty),'45枚で360円です。')
        for q in ('一箱の値段は8円だよ。全部でいくら','1枚は8円くらい。全部でいくら','「1枚は8円。全部でいくら」と言って'):
            self.assertFalse(basket.supplies(q,pending,qty))
        for q in ('班は5チームで各班に紙が9枚ずつ必要。全部で何枚',
                  '班は5つで各班に紙が9枚ずつ必要。合計で何冊',
                  '班は5つで各班に紙が9枚ずつ必要。追加で予備は何枚',
                  '3人にペンを3本ずつ配る。全部で何本か、って聞かれた',
                  '3人にペンを3本ずつ配る。全部で何本かは教えないで'):
            self.assertFalse(basket.supplies(q),q)
        self.assertFalse(basket.supplies(price,'別の話だよ',qty))
        self.assertFalse(basket.supplies(price,pending,''))
        self.assertFalse(basket.supplies(price,'','45枚必要です。'))

    def test_explicit_repeated_operators_in_imperatives(self):
        from core.dialogue import arithmetic
        for intro in ('','計算だけもう一つ。','あ、計算だがもう一つ。','では計算して、'):
            self.assertEqual(arithmetic(intro+'千円から120円を3回引いて。'),'640円です。')
        self.assertEqual(arithmetic('52に六を4回足して。'),'76です。')
        for q in ('千円から120を3回引いて。','1000円から120円を3回足して。','52に6を4回足してはいけない。',
                  '「52に6を4回足して」','52に6を4回足して、7を引いて。','52に6を4回足して、って言われた。'):
            self.assertFalse(arithmetic(q),q)

    def test_dialogue_uses_only_the_last_explicit_purchase(self):
        from core.dialogue import arithmetic
        q="文房具屋さんで、１冊４００円のノートを四冊。合計は？"
        self.assertEqual(arithmetic(q),"1600円です。")
        self.assertEqual(arithmetic("２，０００円出したらおつりはいくら？",q),"400円です。")
        self.assertFalse(arithmetic("それは別件。２，０００円出したらおつりはいくら？",q))
        self.assertFalse(arithmetic("２，０００円出したらおつりはいくら？","今日はいい天気だね。"))
        self.assertFalse(arithmetic("文房具屋さんで一冊二百円のノートを三箱買ったよ。合計は？"))

    def test_missing_previous_is_an_empty_context(self):
        from core.dialogue import arithmetic
        self.assertEqual(arithmetic("120円のパンを2個。合計は？",None),"240円です。")
        self.assertFalse(arithmetic("千円払ったらお釣りはいくら？",None))
        self.assertFalse(arithmetic("三人で分けると一人いくら？",None))
        self.assertEqual(arithmetic("三人で分けると一人いくら？","120円のパンを2個。合計は？"),"一人80円です。")

    def test_natural_queries(self):
        previous="ひとつ九十円のパンを四個。全部でいくら"
        self.assertEqual(basket.answer(previous),"360円です。")
        self.assertEqual(basket.answer("千円出したら、お釣りはいくら",previous),"640円です。")
        self.assertEqual(basket.answer("一つ百二十円のミカンを五つ買って、千円出したらお釣りはいくら"),"400円です。")
        admission="一人三百八十円の券を大人四人分買うの。合計は"
        self.assertEqual(basket.answer(admission),"1520円です。")
        self.assertEqual(basket.answer("窓口に二千円を出したら、お釣りはいくら",admission),"480円です。")
        self.assertEqual(basket.answer("一枚五百円の券を二枚買って三人で割り勘にしたら一人いくら"),"")
        self.assertEqual(basket.answer("一つ360円のパンを2つ買ったよ。3人で割り勘にしたら、一人いくらになる"),"一人240円です。")
        self.assertEqual(basket.answer("四人で割り勘にしたら一人いくら",previous),"一人90円です。")
    def test_spurious_punctuation_after_a_retracted_rate(self):
        self.assertEqual(basket.answer('今のは割引率が違った?3割引だといくら','700円の2割引はいくら'),'490円です。')
        self.assertFalse(basket.answer('今のは割引率が違った?3割引だといくら','700円の品物を2つ買います'))

    def test_discount(self):
        prior="七百円に二割引きの札がついているよ。いくらで買える"
        self.assertEqual(basket.answer(prior),"560円です。")
        self.assertEqual(basket.answer("あ、今のは割引率が違った。三割引きだといくら",prior),"490円です。")
        self.assertEqual(basket.answer("三割引きだといくら","さっきは500円だったよ"),"")
        self.assertEqual(basket.answer("定価800円の20%引きは"),"640円です。")
        self.assertEqual(basket.answer("1000円の八パーセント引きだといくら"),"920円です。")
        self.assertEqual(basket.answer("199円の2割引きは何円"),"")
    def test_decline_ambiguous(self):
        for q in ("半額の店で100円のパンを2個買って、千円払ったらおつりは何円","100円のパンを5個全部",
                  "値段が200円と300円のリンゴを二つ。合計は","二百七十十円の水を三本買ったら合計は",
                  "百円のパンを三個、二百円の水を四本。全部でいくら","1本98円のペンを2箱。合計は",
                  "100円のパンを三つ買ったよ。消費税も入れていくら","百円のパンを三つ買って10%引きだといくら",
                  "購入は未定だけど百円のパンを五つ。合計は","千円で二割引きの割引額はいくら",
                  "一個300円の品を三個買ったらいくらになりますか、と聞かれたよ","百円の商品を一つ買ったよ。3人で割り勘にしたら一人いくら",
                  "一人分の予算は九百円。何に使うか考えて","一人千円のチケットを一枚買うと何円",
                  "百円のパンを3個ずつ二袋。全部でいくら",
                  "『一冊百円の本を二冊。全部でいくら』を復唱して","二百円のパンを三つ。合計、ではないよ"):
            self.assertEqual(basket.answer(q),"",q)
        for unrelated in ("", "今日はいい天気だね","百円の本を３冊買うなら、300円だよ","百円のパンを二袋。合計は。これを復唱して"):
            self.assertEqual(basket.answer("五百円出したら、お釣りは何円",unrelated),"")
