"""Local file extraction. No network or external speech service."""
from io import BytesIO
from pathlib import Path
import os
import sys
import threading
from xml.etree import ElementTree
from zipfile import ZipFile

import components
speech_lock = threading.Lock()
model = None
haas_model = None



def haas_transcribe(data):
    global haas_model
    import av
    import numpy as np
    import torch
    from haas_ja.haas import Haas, inference_dtype, segments
    from haas_ja.packing import unpack

    # Edge records WebM/Opus. Decode in memory and flush the resampler at EOF.
    resampler = av.AudioResampler(format="fltp", layout="mono", rate=16000)
    with av.open(BytesIO(data)) as source:
        parts = [out.to_ndarray().reshape(-1) for frame in source.decode(audio=0)
                 for out in resampler.resample(frame)]
        parts.extend(out.to_ndarray().reshape(-1) for out in resampler.resample(None))
    if not parts:
        return ""
    samples = np.concatenate(parts)
    if not np.isfinite(samples).all() or np.max(np.abs(samples)) < 0.0001:
        return ""
    if haas_model is None:
        torch.set_num_threads(min(8, torch.get_num_threads()))
        dtype = inference_dtype("cpu")
        haas_model = Haas(*unpack(components.models()/"haas"/"haas-ja-ternary.safetensors", dtype), "cpu", dtype)
    return "".join(haas_model.transcribe([chunk])[0] for chunk in segments(torch.from_numpy(samples))).strip()



# Drop CPU model tensors between sessions. The lock also protects in-flight recognition.
speech_idle = None


def _release_recognizer(force=False):
    global model, haas_model, speech_idle
    with speech_lock:
        if force and speech_idle:speech_idle.cancel()
        if not force and speech_idle is not threading.current_thread():
            return
        model = haas_model = speech_idle = None


def transcribe(data, engine="haas"):
    global speech_idle, model, haas_model
    with speech_lock:
        if speech_idle:
            speech_idle.cancel()
        if engine == "haas":
            model = None
        elif engine == "whisper":
            haas_model = None
        try:
            return _recognize(data, engine)
        finally:
            speech_idle = threading.Timer(60, _release_recognizer)
            speech_idle.daemon = True
            speech_idle.start()


def _recognize(data, engine):
    global model
    if engine not in ('haas','whisper') or not components.ready(engine):
        raise ValueError("接続設定の「音声機能と診断」で音声認識を追加してください。")
    packages=str(components.engine(engine)/'packages')
    if packages not in sys.path:sys.path.insert(0,packages)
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


def extract(kind, raw, engine="haas"):
    try:
        text = transcribe(raw, engine) if kind == 'audio' else document(raw, kind)
    except FileNotFoundError:
        raise ValueError("音声認識モデルが見つかりません。チャット設定でエンジンを変更してください。") from None
    except (ImportError, ModuleNotFoundError):
        raise ValueError("「音声機能と診断」で選択した音声認識の「追加・修復」を実行し、アプリを開き直してください。" if kind == "audio"
                         else "文書の読み取り用ライブラリが見つかりません。アプリを再インストールしてください。") from None
    except Exception:
        raise ValueError("音声を読み取れませんでした。録音や音声形式を確認してください。" if kind == "audio"
                         else "文書を読み取れません。形式とパスワード保護の有無を確認してください。") from None
    if not text:
        raise ValueError("声を検出できませんでした。もう一度お話しください。" if kind == "audio"
                         else "文字を抽出できません。スキャンしたページは画像で添付してください。")
    return {"text": text}

