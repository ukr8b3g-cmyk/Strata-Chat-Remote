from core.components import component, whisper_weights
"""Local file extraction. No network or external speech service."""
from io import BytesIO
from pathlib import Path
import os
import haas_gguf
from adapters import pcm,haas
from core.config import ASR as STANDARD_ASR
import sys
import threading
from xml.etree import ElementTree
from zipfile import ZipFile

ASR = component('whisper',Path(__file__).resolve().parent / 'components/faster_whisper')
PDF = component("pdf",Path(__file__).resolve().parent / 'components/site-packages')
speech_lock = threading.Lock()
model = None
haas_model = None
gguf_model = None
helper = None


def close_helper():
    global helper
    if helper:
        helper.close()
        helper = None


HAAS = component('haasLegacy',Path(__file__).resolve().parent / 'haas_ja') / 'haas-ja-ternary.safetensors'


def _mic_pcm(data):
    # Only the exact PCM16 mono WAV layout produced by voice_talk.wav.
    # Leave arbitrary RIFF chunks, compressed attachments and WebM to FFmpeg.
    if (not 44 < len(data) <= 44 + 20 * 2 * 96000 or len(data) % 2 or
            data[:4] != b'RIFF' or data[8:24] != b'WAVEfmt \x10\0\0\0\x01\0\x01\0' or
            data[32:40] != b'\x02\0\x10\0data' or
            int.from_bytes(data[4:8], 'little') != len(data)-8 or
            int.from_bytes(data[40:44], 'little') != len(data)-44):
        return None
    rate = int.from_bytes(data[24:28], 'little')
    if (rate not in (16000, 44100, 48000, 96000) or len(data) > 44 + 40*rate or
            int.from_bytes(data[28:32], 'little') != 2*rate):
        return None
    import numpy as np
    import av
    pcm = np.frombuffer(data, dtype='<i2', offset=44)
    if rate == 16000:
        return pcm.astype('float32') * (1 / 32768)
    frame = av.AudioFrame.from_ndarray(pcm.reshape(1,-1), format='s16', layout='mono')
    frame.sample_rate = rate
    resampler = av.AudioResampler(format='fltp', layout='mono', rate=16000)
    frames = resampler.resample(frame) + resampler.resample(None)
    return np.concatenate([x.to_ndarray().reshape(-1) for x in frames]) if frames else None


def decode_audio(data):
    samples = _mic_pcm(data)
    if samples is not None:
        return samples if max(samples.max(), -samples.min()) >= 0.0001 else None
    return _decode_container(data)


def _decode_container(data):
    import av
    import numpy as np
    # Edge records WebM/Opus. Decode in memory and flush the resampler at EOF.
    resampler = av.AudioResampler(format="fltp", layout="mono", rate=16000)
    with av.open(BytesIO(data)) as source:
        parts = [out.to_ndarray().reshape(-1) for frame in source.decode(audio=0)
                 for out in resampler.resample(frame)]
        parts.extend(out.to_ndarray().reshape(-1) for out in resampler.resample(None))
    if not parts:
        return None
    samples = np.concatenate(parts)
    if not np.isfinite(samples).all() or np.max(np.abs(samples)) < 0.0001:
        return None
    return samples


def haas_transcribe(data):
    global haas_model
    import torch
    if str(HAAS.parent.parent) not in sys.path:sys.path.append(str(HAAS.parent.parent))
    from haas_ja.haas import Haas, inference_dtype, segments
    from haas_ja.packing import unpack
    samples = decode_audio(data)
    if samples is None:
        return ""
    if haas_model is None:
        torch.set_num_threads(min(8, torch.get_num_threads()))
        dtype = inference_dtype("cpu")
        haas_model = Haas(*unpack(HAAS, dtype), "cpu", dtype)
    return "".join(haas_model.transcribe([chunk])[0] for chunk in segments(torch.from_numpy(samples))).strip()



# Drop inactive model tensors between sessions. The lock also protects in-flight recognition.
speech_idle = None


def close_gguf():
    global gguf_model
    if gguf_model is not None:
        gguf_model.close()
        gguf_model = None


def _release_recognizer():
    global model, haas_model, speech_idle
    with speech_lock:
        if speech_idle is not threading.current_thread():
            return
        close_gguf()
        close_helper()
        model = haas_model = speech_idle = None


def _schedule_release():
    global speech_idle
    if speech_idle:
        speech_idle.cancel()
    speech_idle = threading.Timer(60, _release_recognizer)
    speech_idle.daemon = True
    speech_idle.start()


def load_asr(engine):
    if engine==haas_gguf.DEFAULT:
        recognizer=haas.Recognizer(STANDARD_ASR)
        recognizer.engine=engine
        return recognizer
    return haas_gguf.Recognizer(engine)

def warm_asr(engine):
    """Refresh a time-limited lease. Never displace a different active engine."""
    global gguf_model
    if not isinstance(engine, str) or engine not in haas_gguf.MODELS:
        return False
    if not speech_lock.acquire(blocking=False):
        return False
    try:
        if model is not None or haas_model is not None or (gguf_model and gguf_model.engine != engine):
            return False
        if gguf_model is None:
            gguf_model = load_asr(engine)
        _schedule_release()
        return True
    except (ImportError, OSError, RuntimeError, haas_gguf.GPUError):
        # Warmup is optional. The first real request retries with normal error reporting.
        return False
    finally:
        speech_lock.release()


def transcribe(data, engine=haas_gguf.DEFAULT, mode="verbatim", keywords="", turn=None, domains=0):
    global speech_idle, model, haas_model, gguf_model, helper
    with speech_lock:
        if speech_idle:
            speech_idle.cancel()
        try:
            if helper and (helper.engine != engine or helper.worker.poll() is not None):
                close_helper()
            if gguf_model is not None and gguf_model.engine != engine:
                close_gguf()
            if engine in haas_gguf.MODELS:
                if mode not in ("verbatim", "intended"):
                    raise ValueError("Unknown transcription mode")
                native,samples=pcm.unpack(data)
                if not native:
                    import subprocess, array
                    converted=subprocess.run(['ffmpeg','-v','error','-protocol_whitelist','pipe','-i','pipe:0','-t','600','-ac','1','-ar','16000','-f','f32le','pipe:1'],input=data,capture_output=True,check=True,timeout=75,creationflags=subprocess.CREATE_NO_WINDOW)
                    if not converted.stdout:return ""
                    samples=pcm.Mono(array.array('f',converted.stdout),16000)
                if samples is None:
                    return ""
                model = haas_model = None
                if gguf_model is None:
                    gguf_model = load_asr(engine)
                texts = []
                for part in pcm.chunks(samples):
                    text = gguf_model.run(part, mode, keywords)
                    texts.append(text)
                # Only the final chunk can supply the hesitation at the end of the turn.
                if turn is not None and mode == "intended":
                    turn["tail"] = gguf_model.run(part, "verbatim", keywords)[-80:]
                result = "".join(texts)
                if turn is not None and len(texts)==1:
                    # Apply the main screen's audio checks before releasing the
                    # current decoder. Attachments remain verbatim.
                    from core.speech import correct_utterance
                    result = correct_utterance(gguf_model,samples,result.strip(),domains)
                return result
            if engine == "haas":
                model = None
            elif engine == "whisper":
                haas_model = None
            executable = component('optionalPython', None)
            if engine in ('whisper','haas') and executable and executable.resolve() != Path(sys.executable).resolve():
                if helper is None:
                    from core.recognizer_helper import Recognizer
                    helper = Recognizer(executable, engine)
                return helper.recognize(data)
            return _recognize(data, engine)
        except (RuntimeError, OSError) as error:
            if engine != haas_gguf.GPU:
                raise
            close_gguf()
            raise haas_gguf.GPUError("GPU認識を開始または続行できません。空きVRAMを確認するか、チャット設定の音声認識でQ8_0（CPU）に切り替えてください。") from error
        finally:
            _schedule_release()


def _recognize(data, engine):
    global model
    if engine == "haas":
        return haas_transcribe(data)
    if engine != "whisper":
        raise ValueError("音声認識エンジンを選び直してください。")
    if model is None:
        os.environ["HF_HUB_OFFLINE"] = "1"
        if str(ASR) not in sys.path:
            sys.path.append(str(ASR))
        from faster_whisper import WhisperModel
        weights = whisper_weights()
        if not (weights/'model.bin').is_file():
            raise ValueError("Whisper base のモデルが見つかりません。部品管理で保存先を確認してください。")
        model = WhisperModel(str(weights), device="cpu", compute_type="int8", local_files_only=True)
    segments, _ = model.transcribe(BytesIO(data), language="ja", beam_size=3,
                                   vad_filter=True, condition_on_previous_text=False)
    return "".join(s.text for s in segments).strip()


def document(data, kind):
    if kind == "pdf":
        if str(PDF) not in sys.path:
            sys.path.append(str(PDF))
        from pypdf import PdfReader
        reader = PdfReader(BytesIO(data))
        return "\n\n".join(p.extract_text() or "" for p in reader.pages).strip()
    with ZipFile(BytesIO(data)) as doc:
        ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
        root = ElementTree.fromstring(doc.read("word/document.xml"))
        return "\n".join("".join(t.text or "" for t in p.iter(ns + 't'))
                         for p in root.iter(ns + 'p')).strip()


def extract(kind, raw, engine=haas_gguf.DEFAULT, mode="verbatim", keywords="", conversation=False, domains=0):
    turn = {} if conversation else None
    try:
        text = transcribe(raw, engine, mode, keywords, turn, domains) if kind == 'audio' else document(raw, kind)
    except haas_gguf.GPUError as error:
        raise ValueError(str(error)) from None
    except FileNotFoundError:
        raise ValueError("音声認識モデルが見つかりません。チャット設定でエンジンを変更してください。") from None
    except (ImportError, ModuleNotFoundError):
        raise ValueError("このPCの読み取り用ライブラリが見つかりません。READMEの保存先を確認してください。") from None
    except Exception:
        raise ValueError("音声を読み取れませんでした。録音や音声形式を確認してください。" if kind == "audio"
                         else "文書を読み取れません。形式とパスワード保護の有無を確認してください。") from None
    if not text and not (turn and turn.get("tail")):
        raise ValueError("声を検出できませんでした。もう一度お話しください。" if kind == "audio"
                         else "文字を抽出できません。スキャンしたページは画像で添付してください。")
    return {"text": text, **(turn or {})}

