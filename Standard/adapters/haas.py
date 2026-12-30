"""CPU-only Haas adapter for mono PCM from the browser."""
import ctypes as c
import os
from pathlib import Path
from . import pcm as wave_input

def library():
    if not c.windll.kernel32.IsProcessorFeaturePresent(40):
        raise ValueError('Haas v1.5 には AVX2 対応の CPU が必要です。')
    lib = c.CDLL(str(Path(__file__).resolve().parents[1]/'native'/'speech.dll'))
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


def cpu_threads():
    # Respect process limits. Leave headroom for the UI and concurrent synthesis.
    logical = getattr(os, "process_cpu_count", os.cpu_count)() or 1
    return min(logical, 12, max(8, logical // 2))


class Recognizer:
    def __init__(self, path):
        self.lib = lib = library()
        self.model = c.c_void_p()
        params = c.c_void_p()
        self.check(lib.speech_load_params_new(c.byref(params)))
        try:
            self.check(lib.speech_load_params_set_device(params, b'cpu'))
            threads = cpu_threads()
            self.check(lib.speech_load_params_set_threads(params, threads))
            self.check(lib.speech_model_load(str(path).encode(), params, c.byref(self.model)))
        finally:
            lib.speech_load_params_free(params)
        info = c.c_void_p()
        try:
            self.check(lib.speech_model_get_info(self.model, c.byref(info)))
            self.device = (lib.speech_model_info_device(info) or b'').decode()
            self.threads = lib.speech_model_info_threads(info)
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
        lib = self.lib
        req = c.c_void_p()
        self.check(lib.speech_request_new(self.model, c.byref(req)))
        try:
            pointer, n = samples.data.buffer_info()
            self.check(lib.speech_request_set_audio(req, pointer, n, samples.rate))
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
