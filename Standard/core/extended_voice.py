"""Options shared with the full desktop tools. No paths, commands or credentials."""
import base64
from functools import lru_cache
import io
import re
import uuid
import wave

from .layout import HOME

CHOICES = {
    'transcriptMode': ('verbatim','intended'),
    'voiceEngine': ('haas15_q4', 'haas15_q8', 'haas15_q8_gpu', 'haas', 'whisper'),
    'ttsEngine': ('cpu_balance', 'cpu_fast', 'pdd2', 'pdd4', 'cpu_wsl_balance', 'cpu_wsl_fast'),
    'ttsDialect': ('auto', 'standard', '大阪弁', '京都弁', '博多弁', '広島弁', '江戸弁'),
    'ttsAccent': ('auto','ja','en'),
    'ttsReadingMode': ('auto','dictionary','off'),
    'emotionLevel': ('off','subtle','natural','rich','anime'),
    'actingLevel': ('off','subtle','natural','rich'),
    'manualEmotion': ('joy','warm','surprise','sad','shy','serious','calm','laugh','troubled','sleepy'),
    'backchannel': ('off','natural','before'),
    'imageDetail': ('auto','hybrid','ocr','table','chart','people','off'),
}
SWITCHES = ('boostTerms','readingNumbers','readingContext','readingTech','readingPersonal','useTerms',
            'autoEmotion','webLoop','ttsTone','holdVoice','ttsPurgeEnabled')


def validate(settings):
    if not isinstance(settings,dict):
        raise ValueError('詳細設定の形式を確認してください。')
    for key,value in settings.items():
        if key in CHOICES:
            ok = value in CHOICES[key]
        elif key in SWITCHES:
            ok = type(value) is bool
        elif key in ('voiceTerms','readTerms'):
            ok = isinstance(value,str) and '\x00' not in value and len(value.encode()) <= 32768
        elif key=='initiative':
            flags={'eco','On','Chat','Done','Gpu','Alarm','Tone','Quiet'}
            ok=(isinstance(value,dict) and set(value)==flags|{'Mode','Pace','Start','End'}
                and all(type(value[k]) is bool for k in flags)
                and value['Pace'] in ('low','normal','high') and value['Mode'] in ('text','voice','both')
                and all(isinstance(value[k],str) and re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d',value[k]) for k in ('Start','End')))
        elif key=='ttsPurgeSeconds':
            ok = type(value) is int and 0<=value<=3600
        elif key=='loopSteps':
            ok = type(value) is int and 1<=value<=8
        else:
            ok = False
        if not ok:
            raise ValueError('詳細設定の項目を確認してください。')


def dictionary(text):
    for line in text.splitlines():
        pair = re.split(r'\s*(?:→|->|=>|=|＝|\t)\s*',line.strip(),maxsplit=1)
        if len(pair)==2 and all(pair):
            yield pair


def asr_options(detail):
    """Use the same vocabulary format as the detailed settings.
    Recognition hints are distinct from literal, one-pass substitutions.
    """
    terms=dict(dictionary(detail.get('voiceTerms','')))
    native=detail.get('voiceEngine','haas15_q4').startswith('haas15_')
    mode=detail.get('transcriptMode','verbatim') if native else 'verbatim'
    by_word={}
    if native and detail.get('boostTerms',False):
        for reading,word in terms.items():
            if re.search(r'[=,\r\n\0]',reading+word):continue
            by_word.setdefault(word,[]).append(reading)
    hints='\n'.join(word+'='+','.join(sounds) for word,sounds in by_word.items())
    if len(hints.encode())>32768:
        raise ValueError('認識時に使える辞書は32 KBまでです。語数を減らすか、認識時の辞書をオフにしてください。')
    return mode,hints,terms


def apply_terms(text,terms):
    if not terms:return text
    pattern='|'.join(re.escape(w) for w in sorted(terms,key=len,reverse=True))
    return re.sub(pattern,lambda m:terms[m[0]],text)


def recognize(session, data, options, connection=None):
    mode,keywords,terms=asr_options(options)
    headers = {'X-Voice-Engine':options['voiceEngine'], 'X-Voice-Turn':'1', 'X-Transcript-Mode':mode,
               'X-Voice-Keywords':base64.b64encode(keywords.encode()).decode('ascii')}
    if connection and options['voiceEngine'] in ('haas15_q8','haas15_q8_gpu'):
        from .speech import recognition_domains
        mask = recognition_domains(session.spoken_context(connection))
        if mask:
            headers['X-Voice-Domains'] = str(mask)
    event = session.workspace.local(session,'audio',data,headers=headers)[0]
    return apply_terms(event['text'].strip(),terms)


@lru_cache(maxsize=1)
def captions():
    # Character descriptions in the shared, shipped voice bank. No JS execution.
    path = HOME/'optional/workspace/characters.js'
    descriptions = {}
    for line in path.read_text('utf8').splitlines():
        row = line.strip().strip("',").split('|')
        if len(row)>=6 and re.fullmatch(r'[a-z][a-z0-9_-]+',row[0]):
            descriptions[row[0]] = row[2]
    return descriptions


def merge_wav(events):
    segments = [base64.b64decode(row['wav'],validate=True) for row in events if row.get('wav')]
    if not segments or not events[-1].get('done'):
        raise ValueError('読み上げを最後まで生成できませんでした。')
    if len(segments)==1:
        return segments[0]
    signature = None
    target = io.BytesIO()
    for wav in segments:
        with wave.open(io.BytesIO(wav),'rb') as current:
            fmt = current.getparams()[:3]
            if signature is None:
                signature = fmt
                audio = bytearray()
            elif signature != fmt:
                raise ValueError('読み上げの音声形式が途中で変わりました。')
            audio.extend(current.readframes(current.getnframes()))
    with wave.open(target,'wb') as combined:
        combined.setparams((*signature,0,'NONE','not compressed'))
        combined.writeframes(audio)
    return target.getvalue()


def preview_options(prefs, style):
    """A preview can vary delivery, never the speaker bank, model or saved settings."""
    if style is None:
        return prefs
    from .config import tuning
    delivery={'ttsTone','ttsDialect','voiceTerms','useTerms','readingContext','readingTech','readingNumbers','ttsReadingMode'}
    reading={'characterMode','pronunciations','userReading','userName','skipLinks'}
    if not isinstance(style,dict) or set(style)-(delivery|reading):
        raise ValueError('試聴する口調と読み方を確認してください。')
    detail={**prefs.get('detail',{}),**{k:v for k,v in style.items() if k in delivery}}
    return tuning({**prefs,**{k:v for k,v in style.items() if k in reading},'detail':detail})


def voice_profile(voice, options, character='auto'):
    from .config import MODELS, CHARACTERS
    spec = next(row for row in MODELS['voices'] if row['id']==voice)
    role = CHARACTERS['roles'].get(voice if character=='auto' else character,{})
    dialect = options.get('ttsDialect','auto')
    if dialect == 'auto':
        dialect = role.get('dialect','')
    tone=options.get('ttsTone',True)
    if dialect=='standard' or not tone:
        dialect = ''
    if not tone:
        role={}
    elif role.get('dialect','')!=dialect:
        role=next((v for v in CHARACTERS['roles'].values() if dialect and v['dialect']==dialect),{})
    accent = options.get('ttsAccent','auto')
    engine = options.get('ttsEngine','cpu_balance')
    bank = engine in ('cpu_balance','cpu_fast')
    manual = not options.get('autoEmotion',True) and options.get('actingLevel')!='off'
    moods = {'joy':'delighted','warm':'warm','surprise':'surprised','sad':'sad',
             'shy':'shy','serious':'serious','calm':'calm','laugh':'cheerful',
             'troubled':'concerned','sleepy':'sleepy'}
    return dict(engine=engine,
                gender=spec['gender'],english_accent=accent=='en' or accent=='auto' and voice in ('emma','kei'),
                mode='fixed' if bank else 'direct',speaker=voice if bank else None,
                preset='custom',custom=captions().get(voice,spec['hint']),
                style='custom', style_custom=role.get('style') or '自然な話し言葉で。',
                dialect=dialect,manual=False,delivery=moods.get(options.get('manualEmotion'),'') if manual else '')

def sync_purge(session, options):
    """Keep the user-selected release policy after restarting the optional worker."""
    if 'ttsPurgeEnabled' not in options and 'ttsPurgeSeconds' not in options:
        return
    session.workspace.local(session,'tts-purge',dict(
        enabled=options.get('ttsPurgeEnabled',True),seconds=options.get('ttsPurgeSeconds',30),
        engine=options.get('ttsEngine','cpu_balance')))


def synthesize(session, job, spoken, voice, options, character='auto'):
    args=voice_profile(voice,options,character)
    args.update(job=str(uuid.uuid4()),text=spoken)
    sync_purge(session,options)
    job.check()
    events = session.workspace.local(session,'tts',args,job=job)
    return merge_wav(events)
