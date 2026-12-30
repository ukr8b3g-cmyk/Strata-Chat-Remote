"""Speech adapter boundary for the loopback server.

The application binds one recognizer and one speaker at startup. No imports
from user input, no network discovery, no models are opened by construction.
The server owns session checks, document decoding and Japanese reading rules.
"""
import base64


class LocalInput:
    """Haas / Whisper. The selected engine and correction mode belong to a turn."""

    def __init__(self, media):
        self.media = media

    def busy(self):
        return self.media.speech_lock.locked()

    def warm(self, engine, resources):
        m = self.media
        if engine == m.haas_gguf.GPU and m.gguf_model is None:
            free = resources().get("free")
            if free is not None and free < 1200:
                return False
        return m.warm_asr(engine)

    def recognize(self, raw, headers):
        m = self.media
        engine = headers.get("X-Voice-Engine", m.haas_gguf.DEFAULT)
        keywords = ""
        if engine in m.haas_gguf.MODELS:
            try:
                keywords = base64.b64decode(headers.get("X-Voice-Keywords", ""), validate=True).decode()
                if "\0" in keywords or len(keywords.encode()) > 32768:
                    raise ValueError()
            except ValueError:
                raise ValueError("音声認識の専門用語辞書を確認してください。") from None
        mask = headers.get("X-Voice-Domains","")
        domains = int(mask) if 0<len(mask)<=6 and mask.isascii() and mask.isdigit() else 0
        return m.extract("audio", raw, engine, headers.get("X-Transcript-Mode", "verbatim"),
                         keywords, headers.get("X-Voice-Turn") == "1", domains)


class LocalOutput:
    """Irodori CPU / GPU. Keep streaming, cancellation and resource ownership together."""

    def __init__(self, backend):
        self.backend = backend

    def available(self):
        return self.backend.available()

    def speaking(self):
        return self.backend.speaking()

    def read(self, args, emit):
        return self.backend.read(args, emit)

    def control(self, route, args, resources):
        service = self.backend
        if route == "/conversation":
            service.conversation(args.get("active") is True)
        elif route == "/tts-status":
            return service.status()
        elif route == "/tts-prime":
            return {"ready": service.prime_history(args.get("continuity"))}
        elif route == "/tts-prepare":
            engine = args.get("engine")
            if engine in ("pdd2", "pdd4") and service.status()["loaded"] != engine:
                if resources().get("free", 0) < 5000:
                    return {"ready": False, "low": True}
            return {"ready": service.prepare(args)}
        elif route == "/tts-purge":
            service.set_purge(args.get("enabled"), args.get("seconds"), args.get("engine"))
            if args.get("reading") in ("off", "dictionary"):
                service.release_reading()
        elif route == "/tts-stop":
            service.stop(args.get("job"))
        elif route == "/tts-release":
            service.release()
        else:
            raise ValueError("読み上げの操作を確認してください。")
        return {}

    def close(self):
        self.backend.close()
