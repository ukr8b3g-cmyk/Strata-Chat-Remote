"""Small, offline, stdin-only helper. No Irodori/LLM dependencies."""
import json
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent / 'reading_runtime'
LIB = ROOT / 'pymecari-0.4.0'


def reply(**data):
    print(json.dumps(data, ensure_ascii=False, separators=(',', ':')), flush=True)


def main():
    os.environ.update(PYMECARI_OFFLINE='1', PYMECARI_CACHE_DIR=str(ROOT / 'models'))
    sys.path.insert(0, str(LIB))
    import pymecari
    if Path(pymecari.__file__).resolve().parent != LIB / 'pymecari':
        return
    with pymecari.Analyzer('prons', offline=True) as analyzer:
        analyzer.analyze('準備')
        reply(ready=True)
        for line in sys.stdin:
            try:
                req = json.loads(line)
                text = req['text']
                if not isinstance(text, str) or not 0 < len(text) <= 1000:
                    raise ValueError()
                result = analyzer.analyze(text)
                reply(id=req['id'], tokens=[[t.start, t.end, t.surface, t.pron] for t in result.tokens])
            except Exception:
                reply(error='analysis')


if __name__ == '__main__':
    main()
