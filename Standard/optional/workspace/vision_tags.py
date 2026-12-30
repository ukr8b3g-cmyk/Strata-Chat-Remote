"""Optional WD ViT v3 INT8 hints. Original pixels remain the authority."""
import sys
import subprocess
import time
import importlib.util
from pathlib import Path
if __name__ == '__main__':
    here = Path(__file__).resolve().parents[2]
    sys.path.insert(0, str(here/'app' if (here/'app/core/components.py').is_file() else here))
from core.components import component
import base64
import csv
import re
import hashlib
import io
import threading

MODELS = component("vision",Path(__file__).resolve().parent / 'components/WD-Anima-Lab/models')
_lock = threading.Lock()
_session = _timer = None
_labels = ()
_threads = 0
_cache = {}


def enabled(model, mode):
    return mode == 'hybrid' or (mode == 'auto' and 'qwen' in str(model).lower())


def clear(owner=None):
    global _session, _timer
    with _lock:
        if owner is not None and owner is not _timer:
            return
        if _timer:
            _timer.cancel()
        _session = _timer = None
        _cache.clear()


def _load(threads):
    global _session, _labels, _threads
    import onnxruntime as ort
    if not _labels:
        with (MODELS / 'selected_tags.csv').open(encoding='utf-8-sig', newline='') as f:
            _labels = tuple(r['name'].replace('_', ' ') if r['category']=='0' else ''
                            for r in csv.DictReader(f))
    if _session is None or threads != _threads:
        _session = None
        opt = ort.SessionOptions()
        opt.intra_op_num_threads = threads
        opt.inter_op_num_threads = 1
        opt.enable_cpu_mem_arena = False
        opt.add_session_config_entry('session.intra_op.allow_spinning', '0')
        _session = ort.InferenceSession(str(MODELS / 'int8.onnx'), opt, providers=['CPUExecutionProvider'])
        _threads = threads
    return _session


def _external(python, url, control, voice):
    # Only the user-configured local interpreter can be invoked. No shell,
    # temporary image or model download. Terminate our worker on cancellation.
    start = time.monotonic()
    with subprocess.Popen([str(python), '-I', '-B', '-X', 'utf8', str(Path(__file__).resolve()),
                           'voice' if voice else 'image'],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0)) as proc:
        payload = url.encode('ascii')
        try:
            while time.monotonic()-start < 25:
                control.check()
                try:
                    out, _ = proc.communicate(payload, timeout=.15)
                    return out.decode('utf-8').strip()[:2048] if proc.returncode == 0 else ''
                except subprocess.TimeoutExpired:
                    payload = None
            return ''
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.communicate()


def _infer(url, control, voice):
    header, _, data = url.partition(',')
    if header not in ('data:image/jpeg;base64','data:image/png;base64','data:image/webp;base64') or len(data)>16000000:
        return ''
    raw = base64.b64decode(data, validate=True)
    key = hashlib.sha256(raw).digest()
    if key in _cache:
        return _cache[key]
    control.check()
    if not all((MODELS/file).is_file() for file in ('selected_tags.csv','int8.onnx')):
        return ''
    if __name__ != '__main__' and not all(importlib.util.find_spec(name) for name in ('numpy','PIL','onnxruntime')):
        python = component('optionalPython', None)
        if not python or python.resolve() == Path(sys.executable).resolve():
            return ''
        value = _external(python, url, control, voice)
        if value:
            if len(_cache) >= 16:
                _cache.pop(next(iter(_cache)))
            _cache[key] = value
        return value
    import numpy as np
    from PIL import Image, ImageOps
    with Image.open(io.BytesIO(raw), formats=['JPEG','PNG','WEBP']) as im:
        if max(im.size)>4096 or getattr(im,'is_animated',False):
            return ''
        im = ImageOps.exif_transpose(im).convert('RGBA')
        n = max(im.size)
        pic = Image.new('RGB',(n,n),'white')
        pic.paste(im,((n-im.width)//2,(n-im.height)//2),im.getchannel('A'))
        pixels = np.ascontiguousarray(np.array(pic.resize((448,448),Image.Resampling.BICUBIC),np.float32)[None,:,:,::-1])
    session = _load(4 if voice else 8)
    control.check()
    scores = session.run(None,{session.get_inputs()[0].name:pixels})[0][0]
    control.check()
    if len(scores)!=len(_labels):
        return ''
    tags = [_labels[i] for i in scores.argsort()[::-1] if scores[i]>.35 and _labels[i]]
    if len(_cache)>=16:
        _cache.pop(next(iter(_cache)))
    _cache[key] = ', '.join(tags[:32])
    return _cache[key]


def hints(url, control, voice=False):
    def work():
        global _timer
        with _lock:
            try:
                return _infer(url,control,voice)
            finally:
                if _timer:
                    _timer.cancel()
                timer = threading.Timer(60,lambda:clear(timer))
                timer.daemon = True
                _timer = timer
                timer.start()
    try:
        return control.run(work)
    except Exception:
        # Optional runtime or weights may be absent. Never swallow an interruption.
        control.check()
        return ''


def visible_traits(question):
    """Specific requests about appearance do not require object identification."""
    if re.search(r'種類|用途|名称|何という|なんという|名前|何が|何の|何を|どんなもの|どんな物|内容|文字|読み取|数え|なぜ|どうして|理由|印象|背景にある|プロンプト|描画|意味|補色|材料|使い方|作り方|変え|変更|似合|おすすめ|合わせ|混ぜ|比較|いくつ|何色も|塗る|背景色と|何個|個数|説明も|明るさ',question):
        return ''
    if re.search(r'何色|なん色|色だけ|色を(?:それぞれ)?(?:教え|答え|知りた)',question):
        return '質問された箇所の色だけを短く答えます。左右の質問なら「左は○色、右は○色です」の形で、物の名前や用途は付けません。'
    if re.search(r'色と形|形と色',question):
        return '色と形、尋ねられた範囲の背景を直接描写してください。見た目が似ているだけの物の名前、用途や種類は付けません。'
    return ''


def enrich(parts, control, voice=False):
    images = [p['image_url']['url'] for p in parts if p.get('type')=='image_url']
    if len(images)!=1:
        return False
    tags = hints(images[0],control,voice)
    if not tags:
        return False
    question = next((p for p in parts if p.get('type')=='text'),None)
    if not question:
        return False
    traits=visible_traits(question['text'])
    if traits:
        # Keep colour and shape hints only. A detector's object label can
        # bias the model towards a product not identified by visible pixels.
        attributes=re.findall(r'\b(?:red|blue|white|black|orange|green|yellow|pink|purple|brown|gray|silver|gold|rectangular|square|round|circular)\b',tags,re.I)
        if attributes:
            question['text']+='\n照合用の候補（原画像で再確認）　'+', '.join(dict.fromkeys(attributes))
        question['text']+='\n'+traits
        return True
    brief = ', '.join(tags.split(', ')[:12])
    question['text'] = (question['text']+'\n参考候補（誤りを含む）: '+brief+
        '\n候補は原画像で確認できたものだけ使う。配置の説明では「左に…、右に…」のように位置、色、個数を対象ごとに明記。分割画面や前後関係、小物も確認。形から推定した名称は決めつけず、文字や固有の特徴が見えない場合は形と色で呼ぶ。')
    return True


if __name__ == '__main__':
    class Local:
        @staticmethod
        def check():
            pass
    print(_infer(sys.stdin.read(16000100), Local(), sys.argv[1] == 'voice'))
