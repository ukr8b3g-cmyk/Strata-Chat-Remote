"""Shared engine for the local UI, CLI and batch generation."""
from __future__ import annotations
import local_env
import gc
import hashlib
import json
import math
import threading
import time
import uuid
from dataclasses import fields
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
from filelock import FileLock, Timeout
from irodori_tts.inference_runtime import InferenceRuntime, RuntimeKey, SamplingRequest
from irodori_tts.request import check_condition_inputs

GPU_ENGINES = {'gpu': (local_env.MODEL_ID, local_env.CHECKPOINT),
               'pdd4': (local_env.PDD4_MODEL_ID, local_env.PDD4_CHECKPOINT),
               'pdd2': (local_env.PDD2_MODEL_ID, local_env.PDD2_CHECKPOINT)}
ENGINES = ('gpu', 'cpu', 'cpu_balance', 'pdd4', 'pdd2')
PDD_STEPS = {'pdd4': 4, 'pdd2': 2, 'cpu_balance': 4}
PDD4_RF_ONLY_FIELDS = {'speaker_uncond_mode', 'speaker_kv_scale', 'speaker_kv_min_t',
                       'speaker_kv_max_layers', 't_schedule_mode', 'sway_coeff',
                       'truncation_factor', 'rescale_k', 'rescale_sigma', 'lora_adapter'}

REFERENCE_FIELDS = ('ref_wav', 'ref_wavs', 'ref_latent', 'ref_latents', 'ref_embed')

def migrate_request(data):
    """Translate v4 fields before constructing the upstream v5 request."""
    if data.pop('no_ref', False):
        for name in REFERENCE_FIELDS:
            data.pop(name, None)
    with_reference = any(data.get(name) for name in REFERENCE_FIELDS)
    kind = 'style' if with_reference else 'voice'
    for old_name, new_name in (
        ('caption', f'{kind}_caption'),
        ('max_caption_len', f'max_{kind}_len'),
        ('cfg_scale_caption', f'cfg_scale_{kind}'),
    ):
        if old_name in data:
            data.setdefault(new_name, data.pop(old_name))
    legacy_scale = data.pop('cfg_scale', None)
    if legacy_scale is not None:
        for condition in ('text', 'speaker', 'voice', 'style'):
            data[f'cfg_scale_{condition}'] = legacy_scale


class TTSEngine:
    def __init__(self):
        self.runtime = None
        self.runtime_engine = None
        self.lock = threading.RLock()
        # Gradio may release the model on a different worker thread from generation.
        self.process_lock = FileLock(str(local_env.ROOT / 'logs' / 'gpu.lock'), thread_local=False)

    def unload(self):
        with self.lock:
            if self.runtime is not None:
                self.runtime.unload()
                self.runtime = None
                self.runtime_engine = None
                gc.collect()
                torch.cuda.empty_cache()
            self.process_lock.release()
        return 'モデルを解放しました。次回生成時に読み込みます。'

    def _load(self, backend):
        model_id, checkpoint = GPU_ENGINES[backend]
        if not torch.cuda.is_available():
            raise RuntimeError('CUDA GPU is unavailable. Run CheckEnvironment.bat.')
        if backend in PDD_STEPS and not checkpoint.is_file():
            raise FileNotFoundError(f'PDD {PDD_STEPS[backend]}ステップのモデルが未取得です。専用Pythonで download_models.py --{backend} を実行してください。')
        for p in (checkpoint, local_env.CODEC):
            if not p.is_file():
                raise FileNotFoundError(f'Missing model: {p}. Run download_models.py.')
        if self.runtime is not None and self.runtime_engine != backend:
            self.unload()
        if self.runtime is None:
            print(f'[model] {model_id} / BF16 / CUDA', flush=True)
            try:
                self.process_lock.acquire(timeout=0)
            except Timeout as exc:
                raise RuntimeError('Another Irodori process has the model loaded. Use Generate.bat --api, or release GPU memory in the UI.') from exc
            try:
                key = RuntimeKey(
                    checkpoint=str(checkpoint), model_device='cuda',
                    model_precision='bf16', codec_repo=str(local_env.CODEC),
                    codec_device='cuda', codec_precision='fp32')
                if backend in PDD_STEPS:
                    from pdd4_engine import PDDRuntime
                    self.runtime = PDDRuntime.load(key, tokenizer_checkpoint=checkpoint, steps=PDD_STEPS[backend])
                else:
                    self.runtime = InferenceRuntime.from_key(key)
                self.runtime_engine = backend
            except BaseException:
                self.process_lock.release()
                raise
        return self.runtime

    def generate(self, data: dict) -> dict:
        if not isinstance(data, dict):
            raise ValueError('Each request must be a JSON object.')
        data = dict(data)
        if not isinstance(data.get('text'), str) or not data['text'].strip():
            raise ValueError('text must be a non-empty string.')
        backend = data.pop('engine', 'gpu')
        if backend not in ENGINES:
            raise ValueError('engine must be gpu, cpu, cpu_balance, pdd4 or pdd2.')
        migrate_request(data)
        if backend in PDD_STEPS:
            if data.get('num_steps') not in (None, PDD_STEPS[backend]):
                raise ValueError(f'PDD uses exactly {PDD_STEPS[backend]} steps. Set num_steps accordingly or omit it.')
            unsupported = {k for k in data if data[k] is not None and
                           (k.startswith('cfg_') or k in PDD4_RF_ONLY_FIELDS)}
            if unsupported:
                raise ValueError(f'PDD does not support these standard sampler options: {sorted(unsupported)}')
            data['num_steps'] = PDD_STEPS[backend]
        allowed = {f.name for f in fields(SamplingRequest)} | {'output_wav'}
        unknown = set(data) - allowed
        if unknown:
            raise ValueError(f'Unknown request keys: {sorted(unknown)}')
        stamp = datetime.now().strftime('%Y%m%d-%H%M%S')
        output = Path(data.pop('output_wav', f'outputs/{stamp}-{uuid.uuid4().hex[:8]}.wav'))
        if not output.is_absolute():
            output = local_env.ROOT / output
        output = output.resolve()
        if output.suffix.lower() != '.wav':
            raise ValueError('output_wav must have a .wav suffix.')
        request = SamplingRequest(**data)
        check_condition_inputs(request)
        if request.num_steps is not None and not 1 <= request.num_steps <= 200:
            raise ValueError('num_steps must be between 1 and 200.')
        if not 1 <= request.num_candidates <= 8:
            raise ValueError('num_candidates must be between 1 and 8.')
        for key in ('seconds', 'duration_scale', 'max_seconds'):
            v = getattr(request, key)
            if v is not None and (not math.isfinite(v) or v <= 0):
                raise ValueError(f'{key} must be finite and positive.')
        if request.seconds is not None and request.seconds > 60:
            raise ValueError('Use continuation for audio longer than 60 seconds.')
        with self.lock:
            paths = [output] if request.num_candidates == 1 else [output.with_name(f'{output.stem}_{i:03d}.wav') for i in range(1, request.num_candidates+1)]
            for p in paths:
                if p.exists() or p.with_suffix('.json').exists():
                    raise FileExistsError(f'Refusing to overwrite: {p}')
            started = time.perf_counter()
            if backend in ('cpu', 'cpu_balance'):
                import cpu_engine
                if self.runtime is not None:
                    self.unload()
                balance = backend == 'cpu_balance'
                audio, rate, end = cpu_engine.synthesize(data, balance=balance)
                audios = [audio]
                details = dict(seed=end['seed'], model_precision='q8_0', compute_precision='int8' if balance else 'f32',
                               runtime='irodori-cpu 0.2.0 (f81ef58)' if balance else 'irodori-cpu 0.1.4', peak_cuda_allocated_mib=0,
                               watermarked=False, stage_timings=end.get('stages', {}), messages=[])
                if balance:
                    details.update(model=local_env.PDD4_MODEL_ID, sampler='pdd4',
                                   decoder=cpu_engine.BALANCE_DECODER, threads=cpu_engine.BALANCE_THREADS,
                                   model_file=Path(cpu_engine.BALANCE_MODEL).name)
            else:
                runtime = self._load(backend)
                torch.cuda.reset_peak_memory_stats()
                result = runtime.synthesize(request, log_fn=lambda s: print(s, flush=True))
                rate = result.sample_rate
                if backend in PDD_STEPS and rate != 48000:
                    raise RuntimeError(f'Expected the stock 48 kHz decoder; got {rate} Hz.')
                audios = (tensor.detach().float().cpu().numpy() for tensor in result.audios)
                details = dict(seed=result.used_seed, model_precision='bf16',
                               peak_cuda_allocated_mib=torch.cuda.max_memory_allocated() / 1024**2,
                               watermarked=runtime.watermarker.ready,
                               stage_timings=dict(result.stage_timings), messages=result.messages)
            elapsed = time.perf_counter() - started
            items = []
            for p, a in zip(paths, audios):
                if a.ndim == 2:
                    a = a.T
                if not np.isfinite(a).all() or a.size == 0:
                    raise RuntimeError('Generated audio contains invalid samples.')
                p.parent.mkdir(parents=True, exist_ok=True)
                # Atomic file creation avoids overwriting existing recordings.
                with p.open('xb') as handle:
                    sf.write(handle, a, rate, format='WAV', subtype='PCM_16')
                meta = {
                    'output_wav': str(p), 'sample_rate': rate,
                    'duration_seconds': len(a) / rate, 'engine': backend,
                    'model': GPU_ENGINES[backend][0] if backend in GPU_ENGINES else local_env.MODEL_ID,
                    'request': dict(data, engine=backend),
                    **({'sampler': backend, 'decoder': 'stock-dacvae-48khz'} if backend in ('pdd2', 'pdd4') else {}),
                    'elapsed_seconds': elapsed, **details,
                    'created_at': datetime.now(timezone.utc).isoformat(),
                    'wav_sha256': hashlib.sha256(p.read_bytes()).hexdigest(),
                }
                p.with_suffix('.json').write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding='utf-8')
                items.append(meta)
            return {'ok': True, 'outputs': items}
