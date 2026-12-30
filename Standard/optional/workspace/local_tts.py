from core.components import component
from core.layout import ROOT as APP_DIR
"""Read completed chat answers locally with the existing Irodori installation."""
import base64
import os
import sys
import voice_bank
import io
import json
import re
import subprocess
import tempfile
from time import monotonic
from pathlib import Path
from threading import Condition, Event, Lock
import wave
from collections import deque
from itertools import count
from queue import Queue, Empty
from threading import Thread, Timer, current_thread

ROOT = component("tts",Path(__file__).resolve().parent / 'components/Irodori-TTS')
PYTHON = ROOT / ".venv" / "Scripts" / "python.exe"
ENGINES = {"pdd2", "pdd4", "cpu_balance", "cpu_fast", "cpu_wsl_balance", "cpu_wsl_fast"}
VOICE_CAPTIONS = {
    "none": None,
    "woman_bright": "成人女性の声。少し高めの音域で、明るく響きが軽い。輪郭の澄んだ声質。近くのマイクで録音した、低音から高音まで自然に響くクリアなスタジオ音質。",
    "woman_bright_legacy": "成人女性の声。少し高めの音域で、明るく響きが軽い。輪郭の澄んだ声質。",
    "woman_soft": "成人女性の、やや高い音域の女声。細く軽やかな響きで、やわらかく、ふんわりした声質。",
    "cute_sweet": "若い成人女性の甘く可愛らしい声。少し高めで丸みがあり、やわらかな響きにほんのり息が混じる。近くのマイクで録音した、低音から高音まで自然に響くクリアなスタジオ音質。",
    "cute_pop": "若い成人女性の元気で可愛らしい声。高めの音域で、よく通る明るい地声。弾むような軽い響きと、くっきりした声の輪郭。近くのマイクで録音した、低音から高音まで自然に響くクリアなスタジオ音質。",
    "cute_bell": "若い成人女性の可憐な声。やや高めで、鈴のように澄んだ繊細な響き。息漏れが少なく、すっと伸びる透明感のある声質。近くのマイクで録音した、低音から高音まで自然に響くクリアなスタジオ音質。",
    "man_calm": "成人男性の声。低めの音域で胸に響く、深く温かみのある声質。",
    "man_clear": "成人男性の声。中低音域で胸に響く、芯のある澄んだ男声。輪郭がはっきりした声質。",
    "bright": "明るく親しみやすい、自然な中音域の声。",
    "calm": "落ち着きのある、穏やかで深い低音の声。",
    "soft": "やわらかく、耳当たりのやさしい中音域の声。",
    "clear": "輪郭がはっきりしていて、聞き取りやすい声。",
}
STYLE_CAPTIONS = {
    "none": None,
    "natural": "自然な会話調。力まず、普段どおりの抑揚で話す。",
    "quiet": "静かで落ち着いた語り口。短く間を取りながら、ゆったりと話す。",
    "cheerful": "明るく親しみやすい話し方。文の抑揚を自然につけ、軽やかに話す。",
    "guide": "案内放送のように、一語ずつはっきりと発音して聞き取りやすく話す。",
}
JOB_ID = re.compile(r"[0-9a-f-]{36}\Z")
lock = Lock()
prepared = Condition(lock)
warming = False
requested = None
selected_engine = None
active = {}
worker = None
idle = None
purge_seconds = 30
conversation_until = 0.0
last_activity = 0.0
MAX_TEXT = 4000


def available():
    return (PYTHON.is_file() and (ROOT / "generate.py").is_file()) or Path(__file__).with_name("cpu_voice.py").is_file()


def status():
    with lock:
        proc = worker[0] if worker and worker[0].poll() is None else None
        loaded = proc.loaded if proc else None
        phase = "preparing" if warming else "loading" if active and requested != loaded else (
            "speaking" if active else "ready" if loaded else "idle")
        return dict(selected=selected_engine, loaded=loaded, phase=phase, requested=requested if active or warming else None)


def speaking():
    with lock:
        return bool(active) or warming


def captions(preset, custom):
    if preset == "custom":
       if not isinstance(custom, str) or not 1 <= len(custom.strip()) <= 150:
           raise ValueError("声の説明を150文字以内で入力してください。")
       return custom.strip()
    if preset not in VOICE_CAPTIONS:
        raise ValueError("声のプリセットを選び直してください。")
    return VOICE_CAPTIONS[preset]


def style_caption(preset, custom):
    if preset == "custom":
        if not isinstance(custom, str) or not 1 <= len(custom.strip()) <= 150:
            raise ValueError("話し方の説明を150文字以内で入力してください。")
        return custom.strip()
    if preset not in STYLE_CAPTIONS:
        raise ValueError("話し方を選び直してください。")
    return STYLE_CAPTIONS[preset]


def reading_parts(text, limit=75, fast_start=False, keep=None):
    if not isinstance(text, str) or len(text) > 20000:
        raise ValueError("長すぎる回答です。短い回答に分けて読み上げてください。")
    text = re.sub(r"(?ms)^[ \t]*(?:\x60{3,}|~{3,}).*?\n.*?(?:^[ \t]*(?:\x60{3,}|~{3,})[ \t]*$|\Z)", "", text)
    text = re.sub(r"!?\[([^\]]*)\]\(https?://[^)\s]+\)", r"\1", text)
    text = re.sub(r"https?://[^\s<>)]+", "", text)
    text = re.sub(r"(?m)^\s*(?:#{1,6}\s+|[-*>]\s+)", "", text)
    text = re.sub(r"[ \t]+\n|\n{2,}", "\n", text).strip()
    if not text:
        raise ValueError("読み上げられる本文がありません。")
    if len(text) > MAX_TEXT:
        raise ValueError(f"読み上げは{MAX_TEXT}文字までです。回答を分けてください。")
    # Start on a complete sentence. Once playback begins, longer batches keep
    # the synthesizer ahead of the listener without changing the decoder.
    if fast_start and len(text) > 40:
        cut = max(text.rfind(ch, 0, 34) for ch in "。！？!?\n") + 1
        if cut >= 16 and len(text) - cut >= 12 and text[cut] not in "」』）”！？!?":
            return [text[:cut].strip()] + _split_reading(text[cut:].strip(), limit, keep)
    return _split_reading(text, limit, keep)


def _split_reading(text, limit, keep=None):
    parts = []
    spans = []
    if keep is not None and len(text)>limit:
        from japanese_reading import boundaries
        spans = boundaries(text, keep, limit)
    offset = 0
    while len(text) > limit:
        cut = max(text.rfind(ch, 0, limit) for ch in "。！？\n!?")
        if cut < limit // 3:
            cut = max(text.rfind(ch, 0, limit) for ch in "、，, 　")
        cut = cut + 1 if cut >= limit // 3 else limit
        for a,b in spans:
            if a >= offset+cut:
                break
            if offset < a < offset+cut < b:
                cut = a-offset
                break
        parts.append(text[:cut].strip())
        rest = text[cut:].strip()
        offset += len(text)-len(rest)
        text = rest
    return [p for p in (*parts, text) if p]


TAIL_SECONDS = 90


def _forget_tail(proc):
    # Caller holds lock. Invalidate outstanding renders too, e.g. on conversation end.
    proc.tail = proc.link_job = proc.link_history = None
    timer = getattr(proc, "tail_timer", None)
    if timer:
        timer.cancel()
        proc.tail_timer = None


def _expire_tail(proc):
    with lock:
        if proc.tail_timer is current_thread():
            _forget_tail(proc)


def stop(job):
    with lock:
        if worker and getattr(worker[0], "link_job", None) == job:
            _forget_tail(worker[0])
        state = active.get(job)
        if state:
            state.set()
            prepared.notify_all()


def set_purge(enabled, seconds, engine=None):
    if type(enabled) is not bool or type(seconds) is not int or not 0 <= seconds <= 3600:
        raise ValueError("自動解放の時間は0〜3600秒で入力してください。")
    global purge_seconds, selected_engine
    with lock:
        # Report the selection separately from what is actually resident.
        if isinstance(engine, str) and (engine == "auto" or engine in ENGINES):
            selected_engine = engine
        purge_seconds = seconds if enabled else None
        if 'reading_engine' in sys.modules:
            sys.modules['reading_engine'].engine.configure(purge_seconds, conversation_until)
        _schedule()


def assemble(files):
    out = io.BytesIO()
    with wave.open(out, "wb") as writer:
        writer.setparams((1, 2, 48000, 0, "NONE", "not compressed"))
        for i, file in enumerate(files):
            with wave.open(str(file), "rb") as reader:
                if (reader.getnchannels(), reader.getsampwidth(), reader.getframerate()) != (1, 2, 48000):
                    raise ValueError("読み上げ音声の形式が48 kHzモノラルではありません。")
                if i:
                    writer.writeframesraw(bytes(4800 * 2))
                writer.writeframesraw(reader.readframes(reader.getnframes()))
    return base64.b64encode(out.getvalue()).decode("ascii")



def _close_worker():
    global worker, idle
    if idle is not None:
        idle.cancel()
        idle = None
    if worker:
        proc, _ = worker
        _forget_tail(proc)
        worker = None
        if proc.stdin:
            proc.stdin.close()
        try:
            proc.wait(timeout=3)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
        proc.stdout.close()
        if proc.reference:
            proc.reference[1].cleanup()


def close():
    with lock:
        for cancel in active.values():
            cancel.set()
        prepared.notify_all()
        _close_worker()
    release_reading()


def release_reading():
    if 'reading_engine' in sys.modules:
        sys.modules['reading_engine'].engine.close()


def reading_request(route, args):
    from reading_engine import engine
    engine.configure(purge_seconds, conversation_until)
    if route == '/reading-warm':
        engine.warm()
    elif route == '/reading-word':
        # Explicit kana questions only. A pronunciation is not necessarily the
        # written reading. Leave ambiguous vowels, incomplete spans and compounds alone.
        text = args.get('word')
        if not isinstance(text, str) or not re.fullmatch(r'[一-龯々ぁ-ん]{1,18}', text):
            raise ValueError('読みを確認する単語が必要です。')
        tokens = engine.analyze(text, wait=True)
        if tokens and len(tokens) == 1:
            a, b, pron = tokens[0]
            # A long /u/ in a native word is written with う. Never
            # guess お/う or え/い, e.g. 通り, 先生 and 大きい.
            pron = re.sub(r'(?<=[うくぐすずつづぬふぶぷむゆゅる])ー', 'う', pron)
            if a == 0 and b == len(text) and re.fullmatch(r'[ぁ-ん]{1,36}', pron):
                return {'kana': pron}
        return {'kana': ''}
    elif route == '/reading-preview':
        from japanese_reading import prepare as plan
        text = args.get('text')
        if not isinstance(text, str) or len(text) > MAX_TEXT:
            raise ValueError('読み方の確認は4,000文字以内で行ってください。')
        result = plan(text, args.get('reading'), dialect=bool(args.get('dialect') or args.get('english_accent')), wait=True)
        result['engine'] = engine.status()
        return result
    return {'engine':engine.status()}


def release():
    with lock:
        if warming:
            raise ValueError("音声の準備が終わってからメモリを解放してください。")
        if active:
            raise ValueError("読み上げを停止してからメモリを解放してください。")
        _close_worker()
    release_reading()


def _ensure_worker(backend):
    cpu = backend.startswith("cpu_")
    identity = backend if cpu else "gpu"
    global worker, idle
    if idle is not None:
        idle.cancel()
        idle = None
    if worker and worker[0].poll() is None and worker[0].identity == identity:
        return worker
    _close_worker()
    if cpu:
        base = Path(__file__).resolve().parent
        decoder = "w384-48k" if backend.endswith("_fast") else "w768-48k"
        if backend.startswith("cpu_wsl_"):
            command = ["wsl.exe", "-d", "Ubuntu", "--exec", "python3", "-B", "-X", "utf8", "cpu_voice.py", decoder]
        else:
            base_native = base.parents[1]
            linked_bin = APP_DIR / "native" / "irodori-linked.exe"
            optimized = APP_DIR / "native" / "irodori-speech.exe"
            if os.environ.get("STRATA_SPEECH_OPT") != "0" and optimized.is_file():
                linked_bin = optimized
            binary = (linked_bin if os.environ.get("STRATA_LINK_ENGINE") != "0" and linked_bin.is_file()
                      else base / "native" / "irodori-cpu.exe")
            model = base_native / "models/tts" / "Irodori-TTS-1.3B-PDD-4step-v5-Q8_0.gguf"
            if not binary.is_file() or not model.is_file():
                raise ValueError("Windows版の音声エンジンまたはモデルが見つかりません。")
            command = [str(Path(sys.executable).with_name("python.exe")), "-B", "-X", "utf8",
                       "cpu_voice.py", decoder, str(binary), str(model)]
    else:
        base = ROOT
        command = [str(PYTHON), "-B", "-X", "utf8", str(Path(__file__).with_name("tts_worker.py"))]
    proc = subprocess.Popen(
        command, cwd=base, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        encoding="utf-8", text=True, bufsize=1, creationflags=subprocess.CREATE_NO_WINDOW,
    )
    proc.link_engine = cpu and not backend.startswith("cpu_wsl_") and binary == linked_bin
    proc.cpu_voice = cpu
    proc.identity = identity
    proc.loaded = proc.reference = None
    q = Queue()
    def reader():
        try:
            for line in proc.stdout:
                q.put(line)
        finally:
            q.put(None)
    Thread(target=reader, daemon=True).start()
    worker = proc, q
    return worker


def conversation(active_now):
    """Renew only on actual voice activity. Expire even after an unclean browser exit."""
    global conversation_until, last_activity
    with lock:
        now = monotonic()
        if not active_now and worker:
            _forget_tail(worker[0])
        if not active_now and conversation_until:
            last_activity = now
        conversation_until = now + 180 if active_now else 0
        if 'reading_engine' in sys.modules:
            sys.modules['reading_engine'].engine.configure(purge_seconds, conversation_until)
        _schedule()


def _schedule():
    """Caller holds lock. Playback uses the browser copy and needs no GPU worker."""
    global idle, last_activity
    if idle is not None:
        idle.cancel()
        idle = None
    if worker is None or active or warming or purge_seconds is None:
        return
    now = monotonic()
    deadline = max(last_activity + purge_seconds, conversation_until)
    idle = Timer(max(0, deadline - now), _settle)
    idle.daemon = True
    idle.start()


def _settle():
    with lock:
        if idle is not current_thread():
            return
        if worker and not active and not warming and purge_seconds is not None and monotonic() >= max(last_activity + purge_seconds, conversation_until):
            _close_worker()
        else:
            _schedule()


class SegmentFailure(ValueError):
    """The worker replied but could not synthesize this text."""


def _generate_segment(proc, replies, job):
    # Send the reference only on a worker/voice change. The CPU process
    # keeps one copy in case its child engine needs to restart.
    user_ref = job.get("speaker") if proc.cpu_voice and str(job.get("speaker")).startswith("user-") else None
    if user_ref and user_ref != getattr(proc, "user_ref", None):
        job["reference_wav"] = voice_bank.audio(user_ref[5:])
    try:
        proc.stdin.write(json.dumps(job, ensure_ascii=False) + "\n")
        proc.stdin.flush()
        raw = replies.get(timeout=5 if job.get("prime") else 120)
    except (OSError, Empty):
        raw = None
    if raw is None:
        with lock:
            _close_worker()
        raise ValueError("読み上げが中断されました。もう一度お試しください。")
    result = json.loads(raw)
    proc.loaded = result.get("engine")
    if job.get("prime"):
        return result.get("history") if result.get("ok") and proc.loaded == proc.identity else None
    if proc.cpu_voice:
        proc.user_ref = user_ref if result.get("ok") else None
    if result.get("ok"):
        expected = proc.identity if proc.cpu_voice else job["engine"]
        if proc.loaded != expected:
            raise ValueError("読み込んだエンジンが選択と異なります。メモリを解放してお試しください。")
        proc.timing = result.get("timing", {})
        return result.get("wav")
    if proc.cpu_voice:
        raise SegmentFailure("CPU版で合成できませんでした。声の説明を短くするか、エンジンを切り替えてください。")
    message = str(result.get("error", ""))
    if "Another Irodori process" in message:
        raise ValueError("Irodori-TTS Studioがモデルを使用中です。Studioの「GPUメモリを解放」を押してからお試しください。")
    if "CUDA GPU is unavailable" in message or "out of memory" in message.lower():
        with lock:
            _close_worker()
        raise ValueError("メインPCのGPUに空きがありません。処理が終わってからお試しください。")
    if "モデルが未取得" in message:
        raise ValueError("選んだIrodoriの重みが見つかりません。")
    raise SegmentFailure("Irodoriで読み上げを生成できませんでした。文章を短くするか、別の声でお試しください。")


def voice_settings(args):
    preset = args.get("preset", "none")
    voice = captions(preset, args.get("custom", ""))
    style = style_caption(args.get("style", "none"), args.get("style_custom", ""))
    gender = args.get("gender", "auto")
    if gender not in ("auto", "female", "male"):
        raise ValueError("声の性別を選び直してください。")
    dialect = args.get("dialect", "")
    if dialect not in ("", "大阪弁", "京都弁", "博多弁", "広島弁", "江戸弁"):
        raise ValueError("方言を選び直してください。")
    # Dialect is resolved by the UI, never bake it into the speaker reference.
    if preset == "custom":
        voice = re.sub(r"(?:関西|大阪|京都|博多|広島|江戸)弁(?:の|で)?", "", voice).strip(" 　。、")
    if args.get("english_accent") is True:
        style = "英語を母語とする話者のアクセントで、強弱をつけて日本語を話す。" + (style or "")
    elif dialect:
        style = f"{dialect}の自然なアクセントとイントネーションで話す。" + (style or "")
    if gender == "auto" and preset == "custom":
        if re.search("女性|女声|女の人|女の子", voice):
            gender = "female"
        elif re.search("男性|男声|男の人|男の子", voice):
            gender = "male"
    seed = 1234 if preset in ("woman_bright", "cute_sweet", "cute_pop", "cute_bell") else 42
    if gender != "auto":
        opposite = "男性|男声|男の人|男の子" if gender == "female" else "女性|女声|女の人|女の子"
        if (preset.startswith("man_") if gender == "female" else preset.startswith(("woman_", "cute_"))):
            voice = None
        if style:
            style = re.sub(rf"(?:成人)?(?:{opposite})(?:っぽい|の声|の)?", "", style)
        # Keep compatible timbre details without duplicating speaker labels.
        detail = re.sub(r"(?:成人)?(?:男性|女性|男声|女声|男の人|女の人|男の子|女の子)(?:っぽい|の声|の)?", "", voice or "")
        detail = detail.strip(" 　。、")
        if gender == "female":
            voice, seed = "若い成人女性の明るい女声。高めの音域で、鈴のように澄んだ軽やかで可愛らしい声。", 1234
        else:
            voice, seed = "成人男性の低い男声。太く深い低音で、胸に響く落ち着いた重厚な声。", 314
        # Preserve a deliberately low female or high male voice without giving opposite pitch cues.
        if gender == "female" and re.search("低め|低い|低音|落ち着|大人|年配|中低|太い|中音|深み", detail):
            voice = "成人女性の自然な女声。"
        if gender == "male" and re.search("高め|高い|高音|中音|軽やか|明るい|少年|若い", detail):
            voice = "成人男性の自然な男声。"
        if "スタジオ音質" not in detail:
            voice += "近くのマイクで録音した、低音から高音まで自然に響くクリアなスタジオ音質。"
        # Do not drop the gender description just because a voice mentions pitch.
        if detail:
            voice += detail + "。"
    return voice, style, seed


# A stable file per worker keeps Irodori's path/mtime-based reference cache valid.
# Only the synthesized sample is kept. Microphone audio and answers are never cached.
REFERENCE_TEXT = "こんにちは。今日はどんなお話をしましょうか。ゆっくり、一緒に考えてみましょう。"


NAMED_SPEAKERS = frozenset('little maid nanoda kind osaka hakata ai butler gent rin emma kei nobunaga yui miu'.split())


def speaker_source(proc, replies, backend, voice, seed, anchor_style, direct, speaker=None):
    if speaker and speaker.startswith("user-"):
        return {"ref_wav":str(voice_bank.path(speaker[5:]))}
    if speaker:
        return {"ref_wav": str(Path(__file__).resolve().parent / "voices" / (speaker + ".wav"))}
    if direct or not voice:
        return {"voice_caption": voice}
    key = (backend, voice, seed, anchor_style)
    if proc.loaded != backend or not proc.reference or proc.reference[0] != key:
        folder = tempfile.TemporaryDirectory(prefix="strata-speaker-")
        path = Path(folder.name) / "speaker.wav"
        try:
            _generate_segment(proc, replies, dict(engine=backend, text=REFERENCE_TEXT, seed=seed,
                                                  voice_caption=voice, style_caption=anchor_style,
                                                  output_wav=str(path)))
        except BaseException:
            folder.cleanup()
            raise
        if proc.reference:
            proc.reference[1].cleanup()
        proc.reference = key, folder
    return {"ref_wav": str(Path(proc.reference[1].name) / "speaker.wav")}


def backend_supports_bank(args,speaker):
    return args.get('engine','cpu_balance') in ('cpu_balance','cpu_fast') and (
        APP_DIR/'assets/voices'/(speaker+'.voice.gguf')).is_file()

def synthesis_options(args):
    voice, style, seed = voice_settings(args)
    anchor = style_caption("custom", args["anchor_style"]) if args.get("anchor_style") else None
    mode = args.get("mode", "fixed")
    if mode not in ("fixed", "direct"):
        raise ValueError("声の作り方を選び直してください。")
    speaker = args.get('speaker') if mode == 'fixed' else None
    if args.get("seed") is not None:
        seed = args["seed"]
        if type(seed) is not int or not 0 <= seed <= 2147483647:
            raise ValueError("シード値を確認してください。")
    ref = args.get("reference") if mode == "fixed" else None
    if speaker == "miu" and not ref:
        seed = 42  # Match the public preset's fixed synthesis seed.
    if ref:
        voice_bank.path(ref)
        speaker, voice = "user-" + ref, None
    elif speaker and (not isinstance(speaker, str) or speaker not in NAMED_SPEAKERS or
                    not ((Path(__file__).parent / 'voices' / (speaker + '.wav')).is_file() or
                         backend_supports_bank(args, speaker))):
        raise ValueError('固定音声が見つかりません。アプリの voices フォルダを確認してください。')
    return dict(speaker=speaker, voice_caption=voice, seed=seed, anchor_style=anchor,
                reference_text=REFERENCE_TEXT, direct=mode == "direct", style_caption=style)


def prime_history(chain):
    """Use the next LLM wait to encode the last segment. Never start a worker here."""
    global warming
    with prepared:
        if not worker or active or warming or not isinstance(chain, str) or not JOB_ID.fullmatch(chain):
            return False
        proc, replies = worker
        tail = getattr(proc, "tail", None)
        if (not getattr(proc, "link_engine", False) or not tail or tail[0][0] != chain
                or proc.link_history or monotonic() - tail[1] >= TAIL_SECONDS):
            return False
        warming = True
    try:
        encoded = _generate_segment(proc, replies, {"prime": tail[3]})
        with prepared:
            if encoded and proc.tail is tail:
                proc.link_history = encoded
                return True
        return False
    except ValueError:
        return False  # Keep the ordinary PCM path if preparation was unavailable.
    finally:
        with prepared:
            warming = False
            prepared.notify_all()
            _schedule()


def prepare(args):
    """First answers wait for preparation, without reserving a second model."""
    global warming, last_activity, requested
    backend = args.get("engine")
    if backend not in ENGINES:
        return False
    settings = synthesis_options(args)
    cpu = backend.startswith("cpu_")
    with prepared:
        if active or warming:
            return False
        proc, replies = _ensure_worker(backend)
        requested = backend
        warming = True
    try:
        if cpu:
            _generate_segment(proc, replies, dict(prepare=True, **settings))
        elif not settings["speaker"] and settings["voice_caption"] and not settings["direct"]:
            speaker_source(proc, replies, backend, settings["voice_caption"], settings["seed"],
                           settings["anchor_style"], False)
        else:
            cold = proc.loaded != backend
            _generate_segment(proc, replies, dict(prepare=True, engine=backend))
            # Loading weights alone leaves the GPU kernels cold. A real reply
            # queued while loading always takes precedence over this silent pass.
            with prepared:
                prime = (cold and args.get("prime_voice") is True and not active
                         and conversation_until > monotonic() and worker and worker[0] is proc)
            if prime:
                source = speaker_source(proc, replies, backend, settings["voice_caption"], settings["seed"],
                                        settings["anchor_style"], settings["direct"], settings["speaker"])
                with tempfile.TemporaryDirectory(prefix="strata-prime-") as folder:
                    _generate_segment(proc, replies, dict(engine=backend, text="はい。", **source,
                                      style_caption=settings["style_caption"], seed=settings["seed"],
                                      output_wav=str(Path(folder) / "prime.wav")))
        return True
    finally:
        with prepared:
            warming = False
            last_activity = monotonic()
            prepared.notify_all()
            _schedule()


def _stream_parts(parts, render, emit, cancel, manual, proc=None, keep=None, mark=False):
    pending = deque((part, manual) for part in parts)
    sent = 0
    while pending and not cancel.is_set():
        text, retry = pending.popleft()
        try:
            started = monotonic()
            data = render(text)
        except SegmentFailure:
            if cancel.is_set():
                return
            if not retry:
                raise
            # Only retry unplayed text. Keep the voice and the original segment order.
            smaller = _split_reading(text, max(12, min(36, (len(text) + 1) // 2)), keep)
            pending.extendleft((piece, False) for piece in reversed(smaller))
            continue
        if cancel.is_set():
            return
        sent += 1
        event = {"timing": segment_timing(proc, started), "wav": data, "segment": sent, "total": sent + len(pending)}
        if mark:
            event["segmentText"] = text
        emit(event)
    if not cancel.is_set():
        emit({"done": True})


def performed_text(text, args):
    # Only the first synthesis chunk receives direction. Keep split/retry text clean.
    delivery = args.get("delivery")
    prefix = "[" + delivery + "]" if isinstance(delivery, str) and re.fullmatch(r"[A-Za-z][a-zA-Z ,\-]{0,115}", delivery) else ""
    event = {"pause": "brief pause", "breath": "soft inhalation", "chuckle": "soft breathy chuckle"}.get(str(args.get("acting_event")))
    if event and not args.get("ack_pause"):
        boundary = re.search(r"[。！？!?、](?=\s*\S)", text)
        at = boundary.end() if boundary else 0
        text = text[:at] + "[" + event + "]" + text[at:]
    return prefix + text


def segment_timing(proc, start):
    return {**getattr(proc, "timing", {}), "wall_ms": round((monotonic() - start) * 1000, 1)}


def read(args, emit):
    global last_activity, requested
    job = args.get("job")
    if not isinstance(job, str) or not JOB_ID.fullmatch(job):
        raise ValueError("読み上げの要求をやり直してください。")
    backend = args.get("engine", "cpu_balance")
    if backend not in ENGINES:
        raise ValueError("読み上げエンジンを選び直してください。")
    settings = synthesis_options(args)
    voice, style, seed = settings["voice_caption"], settings["style_caption"], settings["seed"]
    limit = 36 if args.get("low_memory") else 75
    text = args.get("text")
    reading = args.get('reading')
    enhanced = isinstance(reading, dict) and reading.get('mode') in ('auto','dictionary')
    if not isinstance(text,str) or len(text)>20000:
        raise ValueError("長すぎる回答です。短い回答に分けて読み上げてください。")
    fast = backend.startswith("cpu_") and not args.get("preview")
    keep = None
    cast = args.get("cast_speakers")
    if isinstance(cast, list) and 1 < len(cast) <= len(NAMED_SPEAKERS) and all(
            isinstance(name, str) and name in NAMED_SPEAKERS for name in cast):
        settings["cast_speakers"] = sorted(set(cast))
    cpu = backend.startswith("cpu_")
    if not cpu and not (PYTHON.is_file() and (ROOT / "generate.py").is_file()):
        raise ValueError("メインPCにIrodori-TTSのローカル環境が見つかりません。")
    cancel = Event()
    with lock:
        # Register the replacement immediately so it too can be interrupted.
        # Only an already cancelled job may still own the worker.
        if job in active or any(not event.is_set() for event in active.values()):
            raise ValueError("先の読み上げを停止中です。少し待ってからお試しください。")
        active[job] = cancel
    try:
        revision = ''
        if enhanced and len(text)<=MAX_TEXT:
            from japanese_reading import prepare as plan, engine
            engine.configure(purge_seconds, conversation_until)
            revision = str(reading.get('revision',''))[:100]
            result = plan(text, reading, limit=limit, cancel=cancel,
                          dialect=bool(args.get('dialect') or args.get('english_accent')))
            text = result['spoken']
            keep = [e['reading'] for e in result['changes']]
            send = emit
            def emit(event):
                if event.get('segment') == 1:
                    event['timing'].update(reading_ms=result['ms'], reading_status=result['status'],
                                           reading_count=len(keep))
                    if reading['mode']=='auto' and reading.get('context',True):
                        event['timing']['reading_resident']=engine.running()
                send(event)
        if cancel.is_set():
            return
        parts = reading_parts(text, limit, fast_start=fast, keep=keep)
        if args.get("ack_pause") and text.startswith("であるか。") and text[5:].strip():
            parts = ["であるか。"] + reading_parts(text[5:], limit, keep=keep)
        with prepared:
            prepared.wait_for(lambda: cancel.is_set() or (not warming and next(iter(active)) == job))
            if cancel.is_set():
                return
            try:
                requested = backend
                proc, replies = _ensure_worker(backend)
            except OSError as exc:
                raise ValueError("音声エンジンを起動できません。選択したCPUエンジンの環境を確認してください。" if cpu else "GPU版を起動できません。") from exc
        manual = not args.get("preview")
        first = True

        def perform(text):
            nonlocal first
            if not first:
                return text
            first = False
            return performed_text(text, args)

        if cpu:
            chain = args.get("continuity")
            linked = (backend in ("cpu_balance", "cpu_fast") and isinstance(chain, str)
                      and JOB_ID.fullmatch(chain) and not args.get("preview") and not args.get("ack_pause"))
            identity = (chain, backend, settings["speaker"], voice, seed, settings["anchor_style"],
                        settings["direct"], style, args.get("delivery"), args.get("acting_event"),
                        args.get("gender"), args.get("dialect"), args.get("english_accent"))
            if enhanced:
                identity += (reading['mode'], revision)
            carry = args.get("preceding") is True

            def render_cpu(text):
                nonlocal carry
                spoken = perform(text)
                payload = dict(text=spoken, **settings)
                if proc is not None:
                    with lock:
                        previous = getattr(proc, "tail", None)
                        encoded = getattr(proc, "link_history", None)
                        _forget_tail(proc)
                        proc.link_job = job
                    if linked and carry and previous and previous[0] == identity and monotonic() - previous[1] <= TAIL_SECONDS:
                        payload["preceding_audio"] = previous[2:]
                        if encoded:
                            payload["encoded_history"] = encoded
                carry = False
                result = _generate_segment(proc, replies, payload)
                if linked and proc is not None and result and len(result) <= 1536060:
                    with lock:
                        if not cancel.is_set() and proc.link_job == job:
                            proc.tail = (identity, monotonic(), spoken, result)
                            proc.tail_timer = Timer(TAIL_SECONDS, _expire_tail, args=(proc,))
                            proc.tail_timer.daemon = True
                            proc.tail_timer.start()
                            carry = True
                return result
            _stream_parts(parts, render_cpu, emit, cancel, manual, proc, keep, args.get("markAudio") is True)
            return
        with tempfile.TemporaryDirectory(prefix="strata-tts-") as folder:
            path = Path(folder)
            source = speaker_source(proc, replies, backend, voice, seed, settings["anchor_style"], settings["direct"], settings["speaker"])
            sequence = count()

            def render_gpu(text):
                wav = path / f"segment_{next(sequence):03}.wav"
                _generate_segment(proc, replies, {"engine": backend, "text": perform(text),
                                                  **source, "style_caption": style,
                                                  "seed": seed, "output_wav": str(wav)})
                data = assemble([wav])
                wav.unlink()
                wav.with_suffix(".json").unlink(missing_ok=True)
                return data
            _stream_parts(parts, render_gpu, emit, cancel, manual, proc, keep, args.get("markAudio") is True)
    finally:
        with lock:
            active.pop(job, None)
            prepared.notify_all()
            last_activity = monotonic()
            _schedule()
