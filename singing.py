"""Strata Chat local singing. Only the active conversation model sees the song brief."""
import base64
import contextlib
import ctypes as ct
import json
from pathlib import Path
import queue
import random
import re
import shutil
import sqlite3
import subprocess
import sys
import threading
import uuid
import unicodedata

import local_tts
import voice_bank

ROOT = Path(__file__).resolve().parent
GENRES = dict(future="かわいいフューチャーベース", idol="アイドルポップ", piano="ピアノバラード",
              box="オルゴール・ワルツ", rap="メロディックラップ", swing="スウィング",
              bossa="ボサノバ", chip="チップチューン", cafe="カフェポップ")
CHORDS = "C Dm Em F G G7 Am".split()
RNG = random.SystemRandom()
LAST = None
LOCK = threading.Lock()
PREVIEW = {}
SYSTEM = """日本語の短いオリジナル曲を作詞作曲する。引用しない。説明やコードフェンスは不要。
JSONだけを返す。{"title":"曲名","lyrics":["歌詞",...],"chords":["C",...],"melody":["135532",...]}
lyrics は短い日本語の歌詞を必ず{count}行。各行は5〜9拍で歌える自然な一節。題材の名詞や動作を歌詞に入れる。漢字かな交じりで英語、数字、記号なし。{structure}最後は言い切る。
chords は C Dm Em F G G7 Am から選ぶ{count}個。melody は各行に対応する{count}個の文字列。各文字列にはドレミを1〜8で表す数字を5〜7個。跳躍は少なめ。同じ音形を繰り返しすぎない。"""


def phrase_count(seconds):
    if type(seconds) is not int or seconds not in (10, 30):
        raise ValueError("歌の長さは10秒か30秒を選んでください。")
    return 3 if seconds == 10 else 8


def response_format(seconds=10):
    count = phrase_count(seconds)
    def array(pattern):
        return dict(type="array", minItems=count, maxItems=count, items=dict(type="string",pattern=pattern))
    props=dict(title=dict(type='string'), lyrics=array('^[ぁ-んァ-ヶー一-龥々]{3,10}$'),
               chords=array('^(C|Dm|Em|F|G|G7|Am)$'),melody=array('^[1-8]{4,7}$'))
    return dict(type="json_schema",json_schema=dict(name="song",strict=True,schema=dict(
        type="object",properties=props,required=list(props),additionalProperties=False)))


def compose(translate, control, genre, topic, context, seconds=10):
    count = phrase_count(seconds)
    structure = '1〜4行は情景、5〜8行はサビ。' if seconds == 30 else '1行目は情景、2行目は動き、3行目は短いサビ。3行で完結させる。'
    brief = SYSTEM.replace('{count}', str(count)).replace('{structure}', structure)
    prompt = json.dumps(dict(曲調=GENRES[genre], 題材=topic or "会話にちなんだ歌", 参考の会話=context,
                             展開=RNG.choice(["小さな発見", "音や色を描く", "ふたりの物語", "一瞬の気持ち"])), ensure_ascii=False)
    for attempt in range(2):
        control.check()
        system = brief if not attempt else (
            f'日本語の歌の楽譜だけをJSONで出力。説明は不要。titleは曲名、lyricsは必ず{count}個の短い文字列の配列。'
            f'各行を全角かな漢字4〜9文字とし、数字や記号を使わない。chordsはコード{count}個の配列、'
            f'melodyはドレミを1から8で表す5桁の数字列{count}個の配列。')
        raw, _, _ = translate(system, prompt)
        control.check()
        raw = raw.split('</think>')[-1]
        try:
            # Accept a fenced score and a final trailing comma without executing model text.
            doc=raw[raw.index('{'):raw.rindex('}')+1]
            try:
                obj=json.loads(doc)
            except json.JSONDecodeError:
                obj=json.loads(re.sub(r',\s*(?=[}\]])','',doc))
            lyrics = obj['lyrics']
            if isinstance(lyrics,str):
                lyrics = [v for v in re.split(r'[|｜\n]',lyrics) if v.strip()]
            if not isinstance(lyrics,list) or len(lyrics)!=count:
                raise ValueError()
            lines = [re.sub(r'[\s、。！？!?・,.♪♫〜「」…~♡☆★]', '',unicodedata.normalize('NFKC',line)) for line in lyrics]
            if not all(re.fullmatch('[ぁ-んァ-ヶ一-龥々ー]{2,15}',line) for line in lines) or len(set(lines))<min(count,5):
                raise ValueError()
            break
        except (TypeError, KeyError, ValueError):
            prompt += f'\nもう一度、短い日本語の歌詞{count}行をJSONのlyrics配列にしてください。'
    else:
        raise ValueError(f"歌詞を{count}行に整えられませんでした。題材を短くするかモデルを変えてください。")

    def sequence(key):
        values = obj.get(key)
        if isinstance(values,str):
            values=values.split()
        return values if isinstance(values,list) and len(values)==count else [None]*count

    progression = RNG.choice(["C G Am Em F C G C","Dm G C Am F G Em C","F G Em Am Dm G G7 C"]).split()
    if count == 3:
        progression = RNG.choice(["F G C","Dm G7 C","Am F C"]).split()
    rows=[]
    for i,(line,c,m) in enumerate(zip(lines,sequence('chords'),sequence('melody'))):
        chord=c if c in CHORDS else progression[i]
        if isinstance(m,list):
            m=''.join(map(str,m))
        if not re.fullmatch('[1-8]{3,9}',str(m)) or str(m) in [''.join(map(str,r['melody'])) for r in rows[-2:]]:
            m=RNG.choice(['135532','353235','531235','321321']) if i!=count-1 else '53211'
        notes=list(map(int,str(m)))
        for j in range(1,len(notes)):
            if abs(notes[j]-notes[j-1])>4:
                notes[j]=round((notes[j]+notes[j-1])/2)
        rows.append(dict(text=line,chord=chord,melody=notes))
    return str(obj.get("title") or lines[0])[:48],rows


@contextlib.contextmanager
def process_tree(proc):
    # Attach before providing the score. Closing this handle stops only this render and its children.
    k=ct.WinDLL("kernel32",use_last_error=True)
    k.CreateJobObjectW.restype=ct.c_void_p
    handle=ct.c_void_p(k.CreateJobObjectW(None,None))
    if not handle:
        proc.kill()
        raise ct.WinError(ct.get_last_error())
    try:
        info=ct.create_string_buffer(144)  # JOBOBJECT_EXTENDED_LIMIT_INFORMATION, Windows x64
        ct.c_uint32.from_buffer(info,16).value=0x2000
        if not (k.SetInformationJobObject(handle,9,info,len(info)) and
                k.AssignProcessToJobObject(handle,ct.c_void_p(int(proc._handle)))):
            proc.kill()
            raise ct.WinError(ct.get_last_error())
        yield
    finally:
        k.CloseHandle(handle)


def render(payload,control,emit):
    python=Path(sys.executable).with_name("python.exe")
    messages=queue.Queue()
    with subprocess.Popen([python,'-B','-X','utf8',ROOT/'sing_engine.py'], cwd=ROOT,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          creationflags=subprocess.CREATE_NO_WINDOW) as proc, process_tree(proc):
        def pipes():
            try:
                proc.stdin.write(json.dumps(payload).encode()+b'\n')
                proc.stdin.close()
                for line in proc.stdout:
                    messages.put(line)
            except (OSError,ValueError):
                pass
            finally:
                messages.put(None)
        reader=threading.Thread(target=pipes,daemon=True)
        reader.start()
        while True:
            control.check()
            try:
                line=messages.get(timeout=.08)
            except queue.Empty:
                continue
            if line is None:
                raise ValueError('歌唱エンジンが停止しました。CPU版とFFmpegを確認してください。')
            event=json.loads(line)
            if 'error' in event:
                raise ValueError(event['error'])
            if 'audio' in event:
                return event
            emit(event)


def store(folder,item,limit):
    key=item["id"]
    meta={k:v for k,v in item.items() if k!='audio'}
    with contextlib.closing(sqlite3.connect(folder/'songs.db')) as db, db:
        db.execute('CREATE TABLE IF NOT EXISTS songs(id TEXT UNIQUE, metadata TEXT, audio BLOB, star INTEGER)')
        db.execute('INSERT INTO songs VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET star=excluded.star',
                   (key,json.dumps(meta),base64.b64decode(item['audio']),int(item['star'])))
        if limit in (3,10):
            db.execute('DELETE FROM songs WHERE rowid IN (SELECT rowid FROM songs WHERE star=0 ORDER BY rowid DESC LIMIT -1 OFFSET ?)',(limit,))


def library(folder,args):
    global PREVIEW
    action=args.get('action','list')
    key=args.get('id','')
    with LOCK:
        path=folder/'songs.db'
        if action=='star' and PREVIEW.get('id')==key:
            item=dict(PREVIEW,star=True)
            store(folder,item,0)
            PREVIEW=item
            return {'star':True}
        if action=='discard':
            if PREVIEW.get('id')==key:
                PREVIEW={}
            return {}
        if not path.exists():
            if action=='list':
                return {'songs':[]}
            raise ValueError('試聴データがありません。')
        with contextlib.closing(sqlite3.connect(path)) as db, db:
            if action=='list':
                return {'songs':[dict(json.loads(meta),star=bool(star)) for meta,star in
                                 db.execute('SELECT metadata,star FROM songs ORDER BY star DESC,rowid DESC')]}
            if action=='delete':
                db.execute('DELETE FROM songs WHERE id=?',(key,))
                return {}
            if action in ('star','unstar'):
                cur=db.execute('UPDATE songs SET star=? WHERE id=?',(action=='star',key))
                if cur.rowcount:
                    return {'star':action=='star'}
            if action=='play':
                row=db.execute('SELECT audio FROM songs WHERE id=?',(key,)).fetchone()
                if row:
                    return {'audio':base64.b64encode(row[0]).decode()}
            raise ValueError('保存した曲が見つかりません。')


def generate(args,emit,control,translate,folder):
    global LAST, PREVIEW
    seconds=args.get('seconds',10)
    phrase_count(seconds)
    genre=args.get('genre','random')
    if genre=='random':
        genre=RNG.choice([g for g in GENRES if g!=LAST])
    limit=args.get('keep',0)
    if genre not in GENRES or limit not in (0,3,10,-1):
        raise ValueError('曲調と保存設定を確認してください。')
    import components
    if not components.ready('cpu') or not components.haas15_installed(components.engine('haas15_q4')):
        raise ValueError('「音声機能と診断」で CPU・PDD4 と Haas v1.5 を追加してください。')
    if not shutil.which('ffmpeg') or not (ROOT/'native/sing-live.exe').is_file():
        raise ValueError('歌唱にはFFmpegと歌唱エンジンが必要です。')
    options=dict(args['voice'],mode='fixed')
    voice=local_tts.synthesis_options(options)
    if options.get('reference'):
        voice['reference_wav']=voice_bank.audio(options['reference'])
    if not voice['speaker'] and not voice.get('voice_caption'):
        raise ValueError('歌う声を選んでください。')
    emit(dict(status=GENRES[genre]+'で作詞・作曲中'))
    title,rows=compose(translate,control,genre,str(args.get('topic',''))[:500],str(args.get('context',''))[-900:],seconds)
    control.check()
    payload=dict(genre=genre,rows=rows,voice=voice,check=args.get('check',True) is True)
    result=render(payload,control,emit)
    control.check()
    item=dict(id=uuid.uuid4().hex,seconds=seconds,title=title,genre=GENRES[genre],name=str(args['name'])[:50],
              lyrics=[r['text'] for r in rows],star=False,**result)
    with LOCK:
        if limit:
            store(folder,item,limit)
        LAST=genre
        PREVIEW=item
    emit({'song':item,'done':True})
