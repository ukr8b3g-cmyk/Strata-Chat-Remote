"""Local file extraction. No network or external speech service."""
from io import BytesIO
from pathlib import Path
import os
import sys
import threading
from xml.etree import ElementTree
from zipfile import ZipFile

import components
import haas_gguf
speech_lock = threading.Lock()
model = None
haas_model = None
gguf_model = None



class RecognitionError(ValueError):
    pass


def decode_audio(data):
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
    from haas_ja.haas import Haas, inference_dtype, segments
    from haas_ja.packing import unpack
    samples = decode_audio(data)
    if samples is None:
        return ""
    if haas_model is None:
        torch.set_num_threads(min(8, torch.get_num_threads()))
        dtype = inference_dtype("cpu")
        haas_model = Haas(*unpack(components.models()/"haas"/"haas-ja-ternary.safetensors", dtype), "cpu", dtype)
    return "".join(haas_model.transcribe([chunk])[0] for chunk in segments(torch.from_numpy(samples))).strip()



# Drop CPU model tensors between sessions. The lock also protects in-flight recognition.
speech_idle = None


def close_gguf():
    global gguf_model
    if gguf_model is not None:
        gguf_model.close()
        gguf_model = None


def _release_recognizer(force=False):
    global model, haas_model, speech_idle
    with speech_lock:
        if force and speech_idle:speech_idle.cancel()
        if not force and speech_idle is not threading.current_thread():
            return
        close_gguf()
        model = haas_model = speech_idle = None


def transcribe(data, engine=haas_gguf.DEFAULT, mode="verbatim", keywords="", turn=None):
    global speech_idle, model, haas_model, gguf_model
    with speech_lock:
        if speech_idle:
            speech_idle.cancel()
        try:
            if components.busy():
                raise RecognitionError('音声機能をセットアップ中です。')
            if components.asr_pack(engine) not in components.ASR or not components.ready(engine):
                raise RecognitionError('「音声機能と診断」で選択中の音声認識を追加してください。')
            packages = str(components.engine(engine)/'packages')
            if packages not in sys.path:
                sys.path.insert(0, packages)
            if gguf_model is not None and gguf_model.engine != engine:
                close_gguf()
            if engine in haas_gguf.MODELS:
                if mode not in ("verbatim", "intended"):
                    raise ValueError("Unknown transcription mode")
                samples = decode_audio(data)
                if samples is None:
                    return ""
                model = haas_model = None
                if gguf_model is None:
                    gguf_model = haas_gguf.Recognizer(engine)
                texts = []
                for part in haas_gguf.chunks(samples):
                    text = gguf_model.run(part, mode, keywords)
                    texts.append(text)
                    # Clean-up can hide the hesitation that signals an unfinished turn.
                    if turn is not None and mode == "intended":
                        turn["tail"] = gguf_model.run(part, "verbatim", keywords)[-80:]
                return "".join(texts)
            if engine == "haas":
                model = None
            elif engine == "whisper":
                haas_model = None
            return _recognize(data, engine)
        except (RuntimeError, OSError) as error:
            if engine != haas_gguf.GPU:
                if engine in haas_gguf.MODELS:
                    close_gguf()
                    raise RecognitionError("Haas v1.5 を起動できません。「音声機能と診断」で追加・修復を実行してください。") from error
                raise
            close_gguf()
            raise haas_gguf.GPUError("GPU認識を開始または続行できません。Vulkan対応ドライバーと空きVRAMを確認するか、チャット設定の音声認識でQ8_0（CPU）に切り替えてください。") from error
        finally:
            speech_idle = threading.Timer(60, _release_recognizer)
            speech_idle.daemon = True
            speech_idle.start()


def _recognize(data, engine):
    global model
    if engine == "haas":
        return haas_transcribe(data)
    if engine != "whisper":
        raise ValueError("音声認識エンジンを選び直してください。")
    if model is None:
        os.environ["HF_HUB_OFFLINE"] = "1"
        from faster_whisper import WhisperModel
        model = WhisperModel(str(components.models()/"whisper"), device="cpu", compute_type="int8", local_files_only=True)
    segments, _ = model.transcribe(BytesIO(data), language="ja", beam_size=3,
                                   vad_filter=True, condition_on_previous_text=False)
    return "".join(s.text for s in segments).strip()


def document(data, kind):
    if kind == "pdf":
        from pypdf import PdfReader
        reader = PdfReader(BytesIO(data))
        return "\n\n".join(p.extract_text() or "" for p in reader.pages).strip()
    with ZipFile(BytesIO(data)) as doc:
        ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
        root = ElementTree.fromstring(doc.read("word/document.xml"))
        return "\n".join("".join(t.text or "" for t in p.iter(ns + 't'))
                         for p in root.iter(ns + 'p')).strip()


def extract(kind, raw, engine=haas_gguf.DEFAULT, mode="verbatim", keywords="", conversation=False):
    turn = {} if conversation else None
    try:
        text = transcribe(raw, engine, mode, keywords, turn) if kind == 'audio' else document(raw, kind)
    except haas_gguf.GPUError as error:
        raise ValueError(str(error)) from None
    except RecognitionError:
        raise
    except FileNotFoundError:
        raise ValueError("音声認識モデルが見つかりません。チャット設定でエンジンを変更してください。") from None
    except (ImportError, ModuleNotFoundError):
        raise ValueError("「音声機能と診断」で選択した音声認識の「追加・修復」を実行し、アプリを開き直してください。" if kind == "audio"
                         else "文書の読み取り用ライブラリが見つかりません。アプリを再インストールしてください。") from None
    except Exception:
        raise ValueError("音声を読み取れませんでした。録音や音声形式を確認してください。" if kind == "audio"
                         else "文書を読み取れません。形式とパスワード保護の有無を確認してください。") from None
    if not text and not (turn and turn.get("tail")):
        raise ValueError("声を検出できませんでした。もう一度お話しください。" if kind == "audio"
                         else "文字を抽出できません。スキャンしたページは画像で添付してください。")
    return {"text": text, **(turn or {})}

