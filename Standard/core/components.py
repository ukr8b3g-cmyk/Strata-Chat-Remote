"""Machine-local dependency locations. Never read paths from connection or web requests."""
import json
from pathlib import Path

from .layout import HOME as ROOT

def component(key,default):
    config=ROOT/'data/workspace-components.json'
    if not config.exists():return default
    selected=json.loads(config.read_text('utf-8-sig')).get(key)
    if selected and Path(selected).is_absolute() and Path(selected).exists():return Path(selected)
    return default


def whisper_weights():
    """Match the offline faster-whisper default, including the HF cache."""
    import os
    local = component('whisperModel', ROOT/'optional/workspace/components/whisper-base')
    if (local/'model.bin').is_file():
        return local
    home = Path(os.environ.get('HF_HOME') or Path(os.environ.get('XDG_CACHE_HOME') or Path.home()/'.cache')/'huggingface')
    hub = Path(os.environ.get('HF_HUB_CACHE') or os.environ.get('HUGGINGFACE_HUB_CACHE') or home/'hub')
    repo = hub/'models--Systran--faster-whisper-base'
    try:
        rev = (repo/'refs/main').read_text('ascii').strip()
        if len(rev)==40 and all(c in '0123456789abcdef' for c in rev):
            path = repo/'snapshots'/rev
            if (path/'model.bin').is_file():
                return path
    except (OSError, UnicodeError):
        pass
    return local
