"""Japanese prompt conversion for the local Anima engine (E4 + selective H)."""
import collections
import csv
import json
import re
import unicodedata
from pathlib import Path

root=Path(__file__).resolve().parent/'tags'
def stream(file):
 p=root/file
 with p.open('r',encoding='utf-8-sig',newline='') as f: yield from csv.reader(f)
def norm(s):return unicodedata.normalize('NFKC',s).strip().lower()
def init():
 global T,J,L
 T={};J=collections.defaultdict(set)
 for k,c,f,aa in stream('tag_files/tags_merged_dedup.csv'):
  if c in ('0','5'):
   T[k]=int(f)
 tr=stream('translation_files/merged_translations_dedup.csv')
 next(tr)
 for k,j,aa in tr:
  if k not in T:continue
  for s in set(norm(j+','+aa).split(',')):
   if re.fullmatch(r'[\u4e00-\u9fff\u3040-\u309f\u30a0-\u30ffー]{2,}|[一-龯]',s):J[s].add(k)
 L=max(map(len,J))
def hints(request):
 s=norm(request)
 s=re.sub(r'(?<=[ァ-ヿ])風',' ',s)
 s=re.sub(r'(?<=[一-龯])家(?=[をがはにでの])',' ',s)
 words=[];j=0
 while j<len(s):
  if re.match('[ァ-ヿ]',s[j]):
   term=re.match('[ァ-ヿ]+',s[j:])[0]
   if term not in J and s[j:j+len(term)+1] not in J:
    j+=len(term);continue
  hit=next((s[j:j+n] for n in range(min(len(s)-j,L),0,-1) if s[j:j+n] in J),None)
  if not hit:j+=1;continue
  if not re.fullmatch('[赤青白黄黒]い?',hit):words.append(hit)
  j+=len(hit)
 return {w:[t.replace('_',' ') for t in sorted(J[w],key=lambda t:(-T[t],t))[:3]] for w in words}
common="""You convert Japanese text into an English positive prompt for Anima Turbo. Output ONLY the prompt. No quotes, preamble, headings, weights, negative prompt, metadata or markup. Preserve the requested medium, subjects, counts and counting units, colors, attached attributes, spatial relationships, scene, lighting and composition. Use visible concrete details, no added characters, watermarks, artist names, hype or quality boilerplate. Do not invent a medium when unspecified. Ignore unrelated dictionary matches. """

brief="""Output one to three short natural English sentences, no tag list. Put the medium and shot type first, attach each attribute to its object. Keep literal colors, counts with units, relative positions and framing. No filler."""

colors={'緑':'green','赤':'red','青':'blue','黄':'yellow','白':'white','黒':'black','紫':'purple','ピンク':'pink','オレンジ':'orange','茶':'brown'}
# Avoid isolated character matches, gender tags, verb fragments, metadata and names.
ignore={'自然','走る','女性','男性','光','写真','夜','春','夏','冬','秋','海','山','水彩'}
def glossary(s):
 h=hints(s);out={}
 for jp,choices in h.items():
  if jp in ignore:continue
  choices=[x for x in choices if '(' not in x and not re.match(r'\d',x)]
  if not choices:continue
  en=choices[0]
  if en.endswith(' bow') and any(x.endswith(' ribbon') for x in choices):en=next(x for x in choices if x.endswith(' ribbon'))
  left=s[:s.index(jp)]
  col=re.search('('+'|'.join(colors)+')(?:色)?[のい]?(?:[一二三四五六七八九0-9]+[台両匹本個冊]の)?$',left)
  if col:
   if en.startswith('sitting on '):en=en[11:]
   if en.split()[0] not in colors.values():en=colors[col[1]]+' '+en
   jp=col[0]+jp
  out[jp]=en
 return out
def patch(text,g):
 edits=[]
 for jp,en in g.items():
  pair=en.split(' ',1)
  if len(pair)!=2 or pair[0] not in colors.values():continue
  color,noun=pair
  aliases={'cat':r'(?:tabby\s+)?cat','sofa':'sofa|couch','ribbon':'ribbon|bow','train':'train|railcar','mug':'mug|cup','desk':'desk|table','beard':'beard(?:ed)?'}
  hit=re.search(r'\b(?:'+aliases.get(noun,re.escape(noun))+r')\b',text,re.I)
  if not hit:continue
  if re.search(r'\b'+color+r'\b',text,re.I):continue
  if re.search(r'\b(?:'+'|'.join(colors.values())+r')[ -]$',text[:hit.start()],re.I):continue
  text=text[:hit.start()]+color+' '+text[hit.start():]
  edits.append(en)
 text=re.sub(r'\b([Aa]) orange\b',r'\1n orange',text)
 return text,edits

def refine(s,text,hints):
 changes=[]
 def sub(pattern,repl,label):
  nonlocal text
  t=re.sub(pattern,repl,text,count=1,flags=re.I)
  if text!=t:changes.append(label)
  text=t
 for jp,term in hints.items():
  if re.search('[一1]両',s) and term.split()[-1]=='train' and 'single-car' not in text:
   sub(r'\b(?:single |one )?((?:\w+ )?)train\b',r'single-car \1electric railcar on railway tracks','両数')
   if 'railcar' in text and 'fully visible' not in text:
    text=text.rstrip('.')+', whole railcar visible from front to rear in a wide side view.'
  if term.split()[-1] in ('beret','hat','cap','dress','bag','jacket') and jp in s:
   tail=s.partition(jp)[-1]
   for j,t in hints.items():
    if re.match(r'^[ァ-ヿ一-龯]{0,2}に'+re.escape(j)+'を(?:付|つ)け',tail) and t.split()[-1] in ('ribbon','bow','badge','flower'):
     sub(r'('+re.escape(term)+r') with (?:a |an )?('+re.escape(t)+r')\b',r'\1 adorned with a \2 pinned to the '+term.split()[-1],'装飾位置')
  if term=='orange cat' and 'トラ' in jp:
   sub(r'\b(?:brown |orange )?(?:tabby )?cat\b','orange tabby cat','毛色と柄')
  if term=='softboiled egg':
   sub(r'\bhalf[- ](?:raw|boiled) egg\b','soft-boiled egg','調理状態')
 return re.sub(r'\b([Aa]) orange\b',r'\1n orange',text),changes

def visual(s,text,hints):
 tags=set(hints.values());extras=[]
 if 'バストアップ' in s:text=re.sub('bust-up portrait','portrait, chest-up view',text,flags=re.I)
 if 'アニメ' in s:
  extras+=['clean line art','cel shading']
  if '夏' in s:extras+=['bright blue sky with towering white clouds']
 if '水彩' in s:extras+=['transparent washes on textured paper','soft pigment edges']
 if '写真' in s:
  if '自然光' in s:extras+=['window light','lifelike textures','shallow depth of field']
  if '工房' in s:
   text=re.sub(r'Medium-shot photograph','Environmental portrait photograph',text,flags=re.I)
   if '陶芸' in s:extras+=['shelves of handmade ceramic bowls','clay on the workbench']
  if 'neon lights' in tags:extras+=['street photography','realistic exposure']
 if 'ramen' in tags:
  text=re.sub('Close-up photograph of ramen','Food photography, Japanese ramen noodles in clear broth',text,flags=re.I)
  text=text.replace('soft-boiled egg','a halved soft-boiled egg').replace('green onions','chopped green onions').split(', steam')[0]
  extras+=['visible strands of noodles','three-quarter view']
 if '左' in s and '右' in s and not re.search('女性|男性|男女|女の子|男の子|人物|少年|少女|人組|人が|二人|三人',s):
  text=re.sub('Wide shot','Centered still life photograph',text,flags=re.I)
  extras+=['both objects near the center','empty space around them','viewed from above']
 if '一両' in s and any(t.endswith('train') for t in tags):
  text=text.split(', whole railcar')[0].replace('single-car','short solitary').replace('on railway tracks running','on rails')
  extras=['wide landscape illustration','distant full side profile']+extras
 if extras:text=text.rstrip('.')+', '+', '.join(extras)+'.'
 return text,extras

explicit=r'全身|フルボディ|全員の足|足を含|足が見|引いた|遠目|遠方|引き気味|遠くに|全長|遠景|遠くから|引き[ので]|ロングショット|ワイド|足[先元]|膝|ひざ|バスト|胸[上元]|顔[のをが]|顔だけ|寄り[ので]|アップ|ポートレート|ショット|俯瞰|真上|広角|画角|腰から|全体|構図|全景|全貌|頭から|足まで|full.body|wide shot|close.up|portrait|cowboy shot|headshot|thigh.up|medium shot|ローアングル|アオリ|あおり|太ももから|上半身|横顔|顔だけ'
def adjust(source,original):
 s=unicodedata.normalize('NFKC',source)
 if re.search(explicit,s,re.I):return original,[]
 if not re.search(r'人[物間]|大人|女性|男性|女の子|男の子|男女|店員|少女|少年|青年|老人|[一二三四五六七八九\d]人|ふたり|ひとり|人組|複数人|群衆|人々',s):return original,[]
 n=None
 match=re.search(r'(?:^|[にのがはる、。]|大人|男性|女性|子供|子ども|少年|少女|店員|合計|全部で|計)([一二三四五六七八九]|\d+)人(?!ずつ|目|分|以上|未満|くらい)',s)
 if re.search(r'人と.{0,14}人',s):match=None
 if match:
  v=match[1];n=int(v) if v.isdigit() else '〇一二三四五六七八九'.index(v)
 if not n:
  if re.search('ふたり|男女のペア|カップル',s):n=2
  elif re.search(r'複数|人々|人組|群衆|人と.{0,14}人',s):n=3
  elif re.search(r'\btwo (people|adults|persons)\b',original,re.I):n=2
  elif re.search(r'\b(?:three|four|five|six|seven|eight|nine|several) (people|adults|persons)\b',original,re.I):n=3
  else:n=1
 p=original;edits=[]
 def sub(expr,repl,label):
  nonlocal p
  t=re.sub(expr,repl,p,count=1,flags=re.I)
  if t!=p:edits.append(label);p=t
 if n>=2:
  sub(r', both objects near the center, empty space around them, viewed from above\.$','.','人物に付いた静物向けの俯瞰を解除')
  for jp,loc in [('左','left'),('右','right')]:
   m=re.search(jp+'(?:側)?に[^、。]{0,18}?(女性|男性)',s)
   if m and not re.search(r'\b'+loc+r'\b',p,re.I):
    who='woman' if m[1]=='女性' else 'man'
    sub(r'\b(one |a )'+who+r'\b',lambda m:m[0]+' on the '+loc,jp+'の人物を明示')
  if match and n<=9:
   en='zero one two three four five six seven eight nine'.split()[n]
   sub(r'\b(two|three|four|five|six|seven|eight|nine|\d+) (adults|people|persons)\b',lambda m:(en.capitalize() if m[1][0].isupper() else en)+' '+m[2],'総人数の矛盾を修正')
  if n==3 and re.search('座|腰掛',s) and re.search('立っ|立つ',s) and re.search('男女[一1]人ずつ',s):
   sub(r'\bthree adults (sitting|seated)\b','three adults','全員着席の矛盾を解除')
   sub(r'\b(two|three|2|3) (?:people )?(seated|sitting)\b','one man and one woman seated','座る二人の役割を明示')
 hand=re.search('手渡|受け取|渡して|握手|手をつな|手を繋',s)
 if hand and n==2:
  framing='medium two-shot, facing each other, both faces and hands in frame'
  label='対面・顔と手元'
 elif n>=3:
  framing='medium group shot, all faces clearly visible with headroom'
  label='三人以上・全員の顔が入る中景'
 elif n==2:
  framing='cowboy shot, both people framed from mid-thigh up'
  label='二人・太ももから上'
 else:
  framing='chest-up portrait with the surroundings visible'
  label='一人・胸上と背景'
 if re.search(r'\bmedium close-up\b',p,re.I):sub(r'\bmedium close-up\b',framing,label)
 else:
  p=p.rstrip('.')+', '+framing+'.'
  edits.append(label)
 return p,edits


L = 0

STYLES = {
    'auto': ('', ''),
    'anime': ('anime coloring, cel shading', ''),
    'screen': ('anime screenshot', ''),
    'photo': ('realistic', ''),
    'sticker': ('sticker, chibi, white border, simple background, white background, no text',
                'The whole character is centered inside a bold, clean outline.'),
}


def resolve_style(source, style):
    if style != 'auto':
        return style
    if re.search(r'アニメ(?:の)?(?:スクリーンショット|スクショ|一場面)', source):
        return 'screen'
    if re.search(r'アニメ塗り|アニメカラーリング', source):
        return 'anime'
    if re.search(r'写真風|写実的|実写風|リアルな', source):
        return 'photo'
    return 'auto'


def direction(style, source, *, reference=False):
    guidance = ''
    if re.search(r'二人|ふたり|[2-9一二三四五六七八九]人組|[2-9三四五六七八九]人|男女|女性.{1,25}男性|男性.{1,25}女性', source):
        guidance += (' Describe one shared scene. Give each person one short sentence starting '
                     'with their specified position, linking only their own clothes and actions.')
    if re.search('光|日差し|夕日|朝日|逆光',source):
        guidance += ' Preserve the specified direction of the light.'
    if not reference and len(source.strip()) <= 16:
        guidance += (' Short request. Translate only the given subject and its stated attributes'
                     ' into a single concise phrase. Do not invent props, actions or background.')
    if 'ラッコ' in source:
        guidance += ' Translate ラッコ as sea otter.'

    hint = {
        'anime': ' Use flat colors and crisp cel-shaded shadows.',
        'screen': ' Describe a single expressive frame of a Japanese animated film.',
        'photo': ' Describe realistic photographic details with natural textures.',
        'sticker': ' Name the main character first. Keep the face clearly visible and props secondary. No lettering or scenery.',
    }.get(style, '')
    return guidance + hint


def compose(body, tags, style):
    prefix, suffix = STYLES[style]
    text = decorate(body, ', '.join(part for part in (tags, prefix) if part))
    if suffix and suffix not in text:
        text = text.rstrip(' ,.') + '. ' + suffix
    return text


def finish(source, raw, style='auto', *, preserve_framing=False):
    dictionary = True
    try:
        if not L:
            init()
        terms = glossary(source)
    except (OSError, ValueError, csv.Error, StopIteration):
        terms, dictionary = {}, False
    text = re.sub(r'<think>.*?</think>', '', raw, flags=re.S).strip().strip('"').strip()
    if not text or '<think>' in text or not re.search('[a-zA-Z]',text):
        raise ValueError('英文を取得できません。指示を短くするか、英語で直接入力してください。')
    # セミ alone refers to the insect. "Semi" in English often produces a truck.
    if re.fullmatch(r'(?:セミ|せみ|蝉)[。、！! ]*',source.strip()):
        text='a single cicada insect on tree bark, transparent veined wings, close-up nature illustration'
    text, edits = patch(text,terms)
    if terms.get('ラッコ') == 'sea otter' and not re.search('アライグマ|あらいぐま|洗熊|raccoon',source,re.I):
        text, n = re.subn(r'\braccoon(s?)\b', r'sea otter\1', text, flags=re.I)
        if n:
            edits.append('ラッコの訳語を補正')
    text, a = refine(source,text,terms)
    text, b = (text, []) if preserve_framing or style == 'sticker' else visual(source,text,terms)
    handover = re.search('手渡|受け取|渡して',source)
    text, framing = (text, []) if preserve_framing or handover or style == 'sticker' else adjust(source,text)
    return dict(prompt=text, framing=framing[-1] if framing else '指定を維持・自動構図',
                method='E4' if not framing else 'E4 + H', edits=edits+a+b+framing, dictionary=dictionary)


def decorate(body, tags):
    # Explicit user tags win, including an explicit score different from the preset.
    known = {part.strip().casefold() for part in body.split(',')}
    scored = any(re.fullmatch(r'score_\d+', k) for k in known)
    prefix = []
    for tag in re.split(r'[,\n]', tags):
        tag = tag.strip()
        key = tag.casefold()
        if not key or key in known:
            continue
        if re.fullmatch(r'score_\d+', key):
            if scored:
                continue
            scored = True
        known.add(key)
        prefix.append(tag)
    return ', '.join([*prefix, body])
