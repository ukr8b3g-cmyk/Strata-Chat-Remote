"""Local speech.cpp adapter. The caller holds media.speech_lock across model use."""
import ctypes as c
import os
from pathlib import Path

from core.components import component
from core.layout import ROOT as APP_DIR
ROOT = Path(__file__).resolve().parents[2] / "models/asr"
DEFAULT = "haas15_q4"
GPU = "haas15_q8_gpu"
MODELS = {DEFAULT: "Q4_K", "haas15_q8": "Q8_0", GPU: "Q8_0"}


class GPUError(RuntimeError):
    pass


def library(gpu=False):
    # The separate CPU library never initializes Vulkan or requires a GPU driver.
    lib = c.CDLL(str(component("haasQ8",ROOT) / "speech-vulkan.dll" if gpu else APP_DIR / "native/speech.dll"))
    ptr, string, num = c.c_void_p, c.c_char_p, c.c_int
    out = c.POINTER(ptr)

    def bind(name, result, *params):
        func = getattr(lib, 'speech_' + name)
        func.argtypes, func.restype = params, result

    bind('last_error', string)
    bind('load_params_new', num, out)
    bind('load_params_free', None, ptr)
    bind('load_params_set_device', num, ptr, string)
    bind('load_params_set_threads', num, ptr, num)
    bind('model_load', num, string, ptr, out)
    bind('model_free', None, ptr)
    bind('model_get_info', num, ptr, out)
    bind('model_info_free', None, ptr)
    bind('model_info_device', string, ptr)
    bind('model_info_threads', num, ptr)
    bind('request_new', num, ptr, out)
    bind('request_free', None, ptr)
    bind('request_set_audio', num, ptr, ptr, c.c_size_t, num)
    bind('request_set_string', num, ptr, num, string)
    bind('option_from_name', num, string, c.POINTER(num))
    bind('transcribe', num, ptr)
    bind('request_result', ptr, ptr)
    bind('result_text', string, ptr)
    return lib


def chunks(samples):
    # Bound full attention on attachments. Split near a low-energy 40 ms window.
    import numpy as np
    while len(samples) > 20 * 16000:
        region = samples[14*16000:19*16000].reshape(-1, 640)
        cut = 14*16000 + int(np.square(region).mean(1).argmin())*640 + 320
        yield samples[:cut]
        samples = samples[cut:]
    yield samples


def cpu_threads():
    # Respect process limits. Leave headroom for the UI and concurrent synthesis.
    logical = getattr(os, "process_cpu_count", os.cpu_count)() or 1
    return min(logical, 12, max(8, logical // 2))


class Recognizer:
    def __init__(self, engine):
        self.engine = engine
        path = (ROOT if engine==DEFAULT else component("haasQ8",ROOT)) / f"Haas-616M-ja-v1.5-{MODELS[engine]}.gguf"
        if not path.is_file():
            raise FileNotFoundError(path)
        self.lib = lib = library(engine == GPU)
        self.model = c.c_void_p()
        params = c.c_void_p()
        self.check(lib.speech_load_params_new(c.byref(params)))
        try:
            self.check(lib.speech_load_params_set_device(params, b'gpu' if engine == GPU else b'cpu'))
            # Vulkan runs the encoder on the GPU. More CPU workers slow its small decode steps.
            threads = 2 if engine == GPU else cpu_threads()
            self.check(lib.speech_load_params_set_threads(params, threads))
            self.check(lib.speech_model_load(str(path).encode(), params, c.byref(self.model)))
        finally:
            lib.speech_load_params_free(params)
        info = c.c_void_p()
        try:
            self.check(lib.speech_model_get_info(self.model, c.byref(info)))
            self.device = (lib.speech_model_info_device(info) or b'').decode()
            self.threads = lib.speech_model_info_threads(info)
            if engine == GPU and not self.device.startswith("Vulkan"):
                raise GPUError("Vulkan device not active")
        except Exception:
            self.close()
            raise
        finally:
            if info:
                lib.speech_model_info_free(info)

    def close(self):
        if self.model:
            self.lib.speech_model_free(self.model)
            self.model = None

    def check(self, status):
        if status:
            raise RuntimeError((self.lib.speech_last_error() or b'ASR failed').decode(errors='replace'))

    def run(self, samples, mode, keywords):
        from adapters.pcm import Mono
        lib = self.lib
        req = c.c_void_p()
        self.check(lib.speech_request_new(self.model, c.byref(req)))
        try:
            if isinstance(samples,Mono):
                ptr,count=samples.data.buffer_info()
                self.check(lib.speech_request_set_audio(req,ptr,count,samples.rate))
            else:
                import numpy as np
                pcm = np.ascontiguousarray(samples, dtype=np.float32)
                self.check(lib.speech_request_set_audio(req, pcm.ctypes.data, pcm.size, 16000))
            for name, value in [(b'transcript_mode', mode), (b'keywords', keywords)]:
                if value:
                    opt = c.c_int()
                    self.check(lib.speech_option_from_name(name, c.byref(opt)))
                    self.check(lib.speech_request_set_string(req, opt, value.encode()))
            self.check(lib.speech_transcribe(req))
            result = lib.speech_request_result(req)
            if not result:
                raise RuntimeError('Missing ASR result')
            return (lib.speech_result_text(result) or b'').decode().strip()
        finally:
            lib.speech_request_free(req)
