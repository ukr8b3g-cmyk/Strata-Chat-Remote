"""Plan edits on the spoken copy, before batching. All offsets here are code points."""
import calendar
import re
from time import perf_counter
from .reading_engine import engine

KANA = re.compile(r'[ぁ-ゖァ-ヺー・ 　]{1,128}')
FOLD = str.maketrans('０１２３４５６７８９．，％：','0123456789.,%:')
# Keep markup, identifiers and ambiguous numeric sequences out of automatic rules.
# The left guards skip impossible starts inside a run of the same prefix.
# At the end of an earlier match, try the full rule once: the preceding
# characters can belong to that match even if the next rule starts mid-run.
_PROTECTED = (
    ('', r'`{3}[\s\S]*?(?:`{3}|\Z)|~{3}[\s\S]*?(?:~{3}|\Z)|`[^`\n]*(?:`|$)'),
    ('', r'(?:https?://|www\.)[^\s。！？「」]+'),
    (r'(?<![\w.+-])', r'[\w.+-]+@[\w.-]+\.[a-z]+'),
    ('', r'\[[a-z][^\]\n]*\]|<[^<>\n]+>|〔[^〕]*〕|(?:[a-z]:[\\/]|\.{0,2}/)[^\s「」。，、]+'),
    (r'(?<!--)', r'(?<![a-z0-9_.])(?:[a-z0-9_-]+\.)+[a-z][a-z0-9_.]*'),
    ('', r'(?<![a-z0-9_])v?\d+(?:\.\d+){2,}'),
    ('', r'(?:RTX|GTX|RX|Core|Ryzen)\s*[\d-]+(?:\s*(?:Ti|Super|XT))?(?![a-z0-9])'),
    (r'(?<![a-z_])', r'[a-z_][a-z_0-9]*[-_]\d[a-z0-9_.-]*|[a-z_]+\d+[a-z0-9_.-]*'),
    (r'(?<!\d)', r'\d+(?:[-/]\d+)+'),
    ('', r'\d{1,2}:\d{2}:\d{2}'),
)
PROTECT = re.compile('|'.join(pattern for _,pattern in _PROTECTED),re.I|re.M)
_NEXT_PROTECTED = re.compile('|'.join(guard+'(?:'+pattern+')' for guard,pattern in _PROTECTED),re.I|re.M)
_MARKER = re.compile(r'[`~@.〔\[<\\/\d-]')


def protected(text):
    if not _MARKER.search(text):
        return
    m = _NEXT_PROTECTED.search(text)
    while m:
        yield m
        pos = m.end()
        m = PROTECT.match(text,pos) or _NEXT_PROTECTED.search(text,pos)


DIGITS = ('れい','いち','に','さん','よん','ご','ろく','なな','はち','きゅう')
MONTH = ('','いち','に','さん','し','ご','ろく','しち','はち','く','じゅう','じゅういち','じゅうに')
DAYS = {1:'ついたち',2:'ふつか',3:'みっか',4:'よっか',5:'いつか',6:'むいか',7:'なのか',
        8:'ようか',9:'ここのか',10:'とおか',14:'じゅうよっか',17:'じゅうしちにち',19:'じゅうくにち',
        20:'はつか',24:'にじゅうよっか',27:'にじゅうしちにち',29:'にじゅうくにち'}
DATE = re.compile(r'(?<![\da-zA-Z_.,:/-])(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日(?!間|目|分|後|前|以内|あたり)')
CLOCK = re.compile(r'(?<![\da-zA-Z_.,:/-])((?:午前|午後)?)(\d{1,2})(?:時(?:(\d{1,2})分)?(?!間|\d)|:(\d{2})(?![\d:]))')
COUNT = re.compile(r'(?<![\da-zA-Z_.,:/+-])(\d{1,3}(?:,\d{3})+|\d{1,8})(?:\.(\d{1,4}))?([ \t]*)(GB|MB|TB|[人歳才本分円%枚個匹階回冊台杯秒])(?![a-zA-Z0-9_])',re.I)
# Reading only the numeric counter leaves 間 isolated (often read as あいだ).
# Include the duration suffix only in a clear duration, never in 間隔/間違い.
DURATION = re.compile(r'間(?=$|[\s、。…‥！？!?,.」』）)]|に(?!合)|も(?!な[いく]|無)|[のでをはとだが]|ほど|くらい|ぐらい|ずつ|ずっと|かけ|なら|待|休|続|話|測|動|使|読|歩|走|止|経|置|見|押|保|温|延長|短縮)')
# Accept unambiguous Celsius signs without folding ℃ into two code points.
# Offsets must stay aligned with user dictionary spans in the original chat.
CELSIUS = re.compile(r'(?<![0-9a-zA-Z_/.,:＋+－−-])([＋+－−-]?)(0|[1-9][0-9]{0,3})(?:\.([0-9]{1,4}))?[ \t　]*(?:℃|°[CＣ])(?![a-zA-Z_0-9])')
WEEK = re.compile(r'[月火水木金土日]曜日')
# Ambiguous readings are allowed only with an explicit clue. Attaching kana to the
# entire prefix would destroy phrasing and the user's pronunciations of other words.
PLACE_NAMES = (
    # Preserve the written name in the log. A platform name can be read very
    # differently from a legal article, an address, or a school in Kunitachi.
    (r'(?<![〇一二三四五六七八九十百千\d])七条駅','しちじょうえき'),
    (r'大濠公園駅','おおほりこうえんえき'),
    (r'台東区','たいとうく'),
    (r'国立(?=博物館|科学博物館|美術館|近代美術館|西洋美術館)','こくりつ'),
)
PLACE_NAMES = [(re.compile(p),v) for p,v in PLACE_NAMES]
CONTEXT = (
    (r'(?<=大阪の)日本橋|(?<=大阪市の)日本橋|(?<=大阪・)日本橋|(?<=近鉄)日本橋','にっぽんばし'),
    (r'(?<=東京の)日本橋|(?<=東京・)日本橋|(?<=東京都中央区)日本橋','にほんばし'),
    (r'放出(?=駅|東[一二三四五\d]丁目)','はなてん'),
    (r'(?<=在庫を)放出|(?<=ガスを)放出|(?<=大量に)放出','ほうしゅつ'),
    (r'人気(?=の(?:ない|無い)(?:道|路地|夜道|公園|場所|通り|建物|部屋|駅|森|山道|町|廊下)|を感じ|が途絶)','ひとけ'),
    (r'大人気(?=の|です|だ|商品|！|。)','だいにんき'),
    (r'人気(?=の(?:お?店|商品|作品|モデル|映画|曲|アニメ)|ランキング|を集め|投票|者)','にんき'),
    (r'(?<=株式)市場|(?<=金融)市場|(?<=為替)市場|市場(?=規模|価格|調査|経済)','しじょう'),
    (r'魚市場','うおいちば'), (r'(?<=青果)市場|(?<=朝)市場','いちば'),
    (r'一日中','いちにちじゅう'), (r'(?<=[一二三四五六七八九十]月)一日(?!間|目)','ついたち'),
    (r'(?<=会議を)行っ|(?<=テストを)行っ|(?<=作業を)行っ|(?<=処理を)行っ','おこなっ'),
    (r'(?<=駅に)行っ|(?<=学校に)行っ|(?<=買い物に)行っ','いっ'),
    (r'最中(?=に|です|だ)','さいちゅう'), (r'最中(?=を食べ|の皮)','もなか'),
    (r'辛い(?=カレー|料理|ラーメン|食べ物|ものが好き)','からい'),
    (r'辛い(?=気持ち|出来事|経験|思い|時期)','つらい'),
    (r'生物(?=学|の進化|の授業)','せいぶつ'), (r'生物(?=ですのでお早めに)','なまもの'),
    (r'(?<=お腹が)空い','すい'), (r'(?<=席が)空い','あい'),
    (r'(?<=舞台の)上手','かみて'), (r'(?<=舞台の)下手','しもて'),
    (r'(?<![一-龯])上手(?=に|な|です|だ)','じょうず'), (r'(?<![一-龯])下手(?=に|な|です|だ)','へた'),
)
CONTEXT = [(re.compile(p),v) for p,v in CONTEXT]
# Only these verified readings may be taken from the optional model.
KNOWN = dict(pair.split('=') for pair in (
    '御徒町=おかちまち 枚方市=ひらかたし 十三駅=じゅーそーえき 難波駅=なんばえき 御茶ノ水駅=おちゃのみずえき '
    '高輪=たかなわ 神戸市=こーべし 新宿駅=しんじゅくえき 日暮里=にっぽり 有楽町=ゆーらくちょー 御堂筋=みどーすじ '
    '心斎橋=しんさいばし 梅田駅=うめだえき 吉祥寺=きちじょーじ 高田馬場=たかだのばば 蒲田駅=かまたえき '
    '浅草寺=せんそーじ 清水寺=きよみずでら 比叡山=ひえーざん 札幌市=さっぽろし 小樽市=おたるし 函館市=はこだてし '
    '鹿児島市=かごしまし 大分県=おーいたけん 愛媛県=えひめけん 茨城県=いばらきけん 栃木県=とちぎけん 岐阜県=ぎふけん 滋賀県=しがけん '
    '一昨日=おととい 明後日=あさって 一昨年=おととし 今日中=きょーじゅー 今朝=けさ 今晩=こんばん '
    '二十歳=はたち 一人暮らし=ひとりぐらし 一人旅=ひとりたび 二人組=ふたりぐみ '
    '最寄り=もより 続柄=つづきがら 相殺=そーさい 進捗=しんちょく 汎用=はんよー 脆弱性=ぜいじゃくせー 凡例=はんれー '
    '雰囲気=ふんいき 老舗=しにせ 河川敷=かせんじき 境内=けーだい 会釈=えしゃく 欠伸=あくび 為替=かわせ '
    '初詣=はつもーで 小雨=こさめ 吹雪=ふぶき 真面目=まじめ 田舎=いなか 玄人=くろーと 素人=しろーと'
).split())
EXTRA = re.compile('|'.join(sorted(KNOWN, key=len, reverse=True)))


def number(n):
    if n < 10:
        return DIGITS[n]
    if n >= 10000:
        return number(n // 10000) + 'まん' + (number(n % 10000) if n % 10000 else '')
    unit = 1000 if n >= 1000 else 100 if n >= 100 else 10
    top, rest = divmod(n, unit)
    head = {300:'さんびゃく',600:'ろっぴゃく',800:'はっぴゃく',3000:'さんぜん',8000:'はっせん'}.get(
        unit*top, (DIGITS[top] if top > 1 else '') + {10:'じゅう',100:'ひゃく',1000:'せん'}[unit])
    return head + (number(rest) if rest else '')


def counted(n, unit):
    stem = number(n)
    if unit == '人':
        return {1:'ひとり',2:'ふたり'}.get(n,(stem[:-2]+'よ' if n%10==4 else stem)+'にん')
    if unit in '歳才' and n == 20:
        return 'はたち'
    if unit in ('枚','台','秒','円','%','GB','MB','TB'):
        return stem + {'枚':'まい','台':'だい','秒':'びょう','円':'えん','%':'ぱーせんと',
                       'GB':'ぎがばいと','MB':'めがばいと','TB':'てらばいと'}[unit]
    suffix = {'本':'ほん','分':'ふん','匹':'ひき','杯':'はい','歳':'さい','才':'さい',
              '個':'こ','回':'かい','階':'かい','冊':'さつ'}[unit]
    p = unit in '本分匹杯'
    if (n and n%1000 == 0) or n%10 == 3:
        if p:
            suffix = {'本':'ぼん','分':'ぷん','匹':'びき','杯':'ばい'}[unit]
        elif unit=='階':
            suffix='がい'
    elif n%10 == 4 and unit == '分':
        suffix='ぷん'
    elif n and (n%10 in (1,8) or n%10==6 and unit not in '冊歳才' or n%10==0 and (n%100 or unit not in '冊歳才')):
        stem = re.sub(r'(?:いち|はち|ろく|じゅう|ひゃく|びゃく|ぴゃく)$',
                      lambda m:m[0][:-1]+'っ',stem)
        if p:
            suffix={'本':'ぽん','分':'ぷん','匹':'ぴき','杯':'ぱい'}[unit]
    return stem+suffix


def numeric(text):
    for m in WEEK.finditer(text):
        yield m,dict(zip('月火水木金土日',('げつ','か','すい','もく','きん','ど','にち')))[m[0][0]]+'ようび'
    for m in DATE.finditer(text):
        y,mo,d=m.groups()
        month,day=int(mo),int(d)
        if not 1 <= month <= 12 or not 1 <= day <= calendar.monthrange(int(y or 2000),month)[1]:
            continue
        # Irodori can reinterpret はつか or にじゅう… as a particle after 月.
        # Keep the date intact in this range, including during speech splitting.
        if 20 <= day <= 29:
            continue
        prefix=(y+'年' if y else '')+MONTH[month]+'がつ'
        yield m,prefix+DAYS.get(day,number(day)+'にち')
    for m in CLOCK.finditer(text):
        am,h,f,colon=m.groups()
        hour,minute=int(h),int(f or colon or 0)
        if hour > (12 if am else 24) or minute>59 or hour==24 and minute:
            continue
        if colon and not (am or text[m.end():].startswith(('に','から','まで','ごろ','頃','です','発','着'))):
            continue
        stem=number(hour)
        stem={4:'よ',7:'しち',9:'く',14:'じゅうよ',17:'じゅうしち',19:'じゅうく',24:'にじゅうよ'}.get(hour,stem)
        # Irodori can merge the adjacent sounds of じじゅっぷん into
        # a duration. Keep the time marker and a separate minute token.
        spoken_minutes='10分' if minute==10 else counted(minute,'分') if minute else ''
        yield m,am+stem+'じ'+spoken_minutes
    for m in CELSIUS.finditer(text):
        sign,integer,decimal=m.groups()
        prefix=('ぷらす' if sign in ('+','＋') else 'まいなす') if sign else ''
        fraction='てん'+''.join(DIGITS[int(d)] for d in decimal) if decimal else ''
        yield m,prefix+number(int(integer))+fraction+'ど'
    for m in COUNT.finditer(text):
        integer,decimal,space,unit=m.groups()
        unit=unit.upper()
        n=int(integer.replace(',',''))
        if len(integer)>1 and integer.startswith('0') or n>99999999:
            continue
        tail=text[m.end():]
        if unit=='人' and tail.startswith(('前','称','工','気','種','生','権','口','間','材','物','数','分の')):
            continue
        if unit=='分' and tail.startswith(('の','割','類','解','岐','量','配','野','率')):
            continue
        if unit in '冊匹本個杯階回分歳才人' and n>999:
            continue
        if decimal:
            if unit not in ('%','GB','MB','TB','秒','円'):
                continue
            pronounce=number(n)+'てん'+''.join(DIGITS[int(d)] for d in decimal)+counted(1,unit)[2:]
        else:
            pronounce=counted(n,unit)
        yield m,pronounce


def boundaries(text, words, limit):
    spans=[m.span() for m in re.finditer(r'(?:(?:[0-9０-９]{1,4}年)?[0-9０-９]{1,2}月[0-9０-９]{1,2}日|[0-9０-９]{1,3}(?:[.．][0-9０-９]+)?\s*[分秒]間(?!隔|違|に合)|(?:午前|午後)?[0-9０-９]{1,2}時(?:[0-9０-９]{1,2}分)?|[a-zA-Z0-9_.+-]+)',text) if len(m[0])<=limit]
    for word in set(words):
        if 1<len(word)<=limit:
            spans.extend(m.span() for m in re.finditer(re.escape(word),text))
    return sorted(spans)


def prepare(text, options, *, limit=75, dialect=False, wait=False, cancel=None):
    start=perf_counter()
    if not isinstance(options,dict) or options.get('mode') not in ('auto','dictionary'):
        return dict(spoken=text,changes=[],status='off',ms=0)
    mode=options['mode']
    auto=mode=='auto' and not dialect
    folded=text.translate(FOLD)
    blocked=bytearray(len(text))
    for m in protected(folded):
        if m[0].lower()=='llama.cpp':
            continue  # The project name by itself, never a path, identifier or URL.
        blocked[m.start():m.end()]=b'\1'*len(m[0])
    edits=[]
    size=len(text)
    def add(a,b,reading,kind):
        nonlocal size
        if not (0<=a<b<=len(text)) or any(blocked[a:b]) or not reading or len(reading)>limit or size+len(reading)-(b-a)>4000:
            return
        blocked[a:b]=b'\1'*(b-a)
        size+=len(reading)-(b-a)
        edits.append(dict(start=a,end=b,surface=text[a:b],reading=reading,source=kind))

    terms=options.get('terms',[])
    if isinstance(terms,list):
        for row in terms[:1000]:
            if not isinstance(row,list) or len(row)!=5:
                continue
            a,b,original,reading,kind=row
            if (type(a)==int and type(b)==int and 0<=a<b<=len(text) and text[a:b]==original
                    and isinstance(reading,str) and reading.strip() and len(reading)<=128
                    and not re.search(r'[\x00-\x1f\x7f<>\[\]〔〕]',reading)
                    and kind in ('名前','読み上げ','音声入力','標準','単位','専門用語','キャラクター','チャット','今回')):
                add(a,b,reading,kind)
    status='dictionary'
    # A regional or accented voice keeps its prosody. The name of the
    # destination stays the same, unless the user supplied a reading.
    if mode=='auto' and options.get('context',True):
        for rule,reading in PLACE_NAMES:
            for m in rule.finditer(text):
                add(*m.span(),reading,'文脈')
    if auto:
        if options.get('numbers',True):
            for m,reading in numeric(folded):
                a,b=m.span()
                if folded[b-1] in '分秒' and DURATION.match(folded,b) and not blocked[b]:
                    b+=1
                    reading+='かん'
                add(a,b,reading,'数字')
        if options.get('context',True):
            for rule,reading in CONTEXT:
                for m in rule.finditer(text):
                    add(*m.span(),reading,'文脈')
            candidates=[m for m in EXTRA.finditer(text) if not any(blocked[m.start():m.end()])]
            if candidates:
                tokens=engine.analyze(text,wait=wait,cancel=cancel) if len(text)<=1000 and not options.get('skipModel') else None
                status='ready' if tokens is not None else 'fallback'
                model={a:(b,pron) for a,b,pron in tokens or ()}
                for m in candidates:
                    a,b=m.span()
                    word=m[0]
                    if any(blocked[a:b]):
                        continue
                    pos,pron=a,''
                    while pos<b and pos in model:
                        pos,part=model[pos]
                        pron+=part
                    if pos==b and pron==KNOWN[word] and KANA.fullmatch(pron):
                        add(a,b,pron,'Mecari')
    edits.sort(key=lambda x:x['start'])
    chunks=[]
    pos=0
    for edit in edits:
        chunks.extend([text[pos:edit['start']],edit['reading']])
        pos=edit['end']
    spoken=''.join([*chunks,text[pos:]])
    return dict(spoken=spoken,changes=edits,status=status,ms=round(1000*(perf_counter()-start),2))
