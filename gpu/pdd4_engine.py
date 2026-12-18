"""Local DeNA v5 PDD integration; upstream runtimes remain unmodified."""
from dataclasses import replace
import math

import torch
from torch import nn

from irodori_tts.checkpoint import load_checkpoint, load_tokenizer, read_v5_model_config
from irodori_tts.codec import DACVAECodec
from irodori_tts.dataset import pad_latents
from irodori_tts.devices import elapsed_seconds, move_module, resolve_runtime_device, resolve_runtime_dtype, start_timer
from irodori_tts.generation import _crop_histories
from irodori_tts.inference_runtime import InferenceRuntime, _record_stage, _right_pad_cat
from irodori_tts.model import TextToLatentRFDiT
from irodori_tts.rf import draw_initial_noise

STEPS = 4


class PDDModel(TextToLatentRFDiT):
    def __init__(self, *args, steps=STEPS, **kwargs):
        super().__init__(*args, **kwargs)
        self.pdd_steps = steps
        out = self.out_proj
        self.out_proj = nn.Linear(out.in_features, steps * out.out_features)


def schedule(steps=STEPS):
    if steps not in (2, 4):
        raise ValueError("PDD requires 2 or 4 steps.")
    # Same 128-interval cosine grid and block boundaries as DeNA's released sampler.
    grid = torch.cos(torch.arange(129, dtype=torch.float64) * math.pi / 256)
    grid[0], grid[-1] = 1.0, 0.0
    return grid.float()[::128 // steps]


@torch.inference_mode()
def sample_pdd(model, conditions, latent_mask, noise, *, use_cache=True, callback=None, steps=STEPS):
    x = noise.float()
    ctx = model.project_context(conditions) if use_cache else None
    times = schedule(steps).to(x.device)
    for i in range(steps):
        t = times[i].expand(x.shape[0]).to(model.dtype)
        out = model.velocity(x.to(model.dtype), t, conditions, latent_mask, context_kv=ctx)
        velocity = out.reshape(*x.shape[:2], steps, x.shape[2])[:, :, i].float()
        x = x + (times[i + 1] - times[i]) * velocity
        if callback is not None:
            callback(i + 1, steps)
    return x.to(model.dtype)


class PDDRuntime(InferenceRuntime):
    @classmethod
    def load(cls, key, *, tokenizer_checkpoint, steps=STEPS):
        schedule(steps)
        device = resolve_runtime_device(key.model_device)
        codec_device = resolve_runtime_device(key.codec_device)
        checkpoint = load_checkpoint(key.checkpoint)
        cfg = read_v5_model_config(checkpoint.model_config)
        if cfg.flow_parameterization != "rf_velocity" or checkpoint.state["out_proj.weight"].shape[0] != steps * cfg.latent_dim:
            raise ValueError(f"Expected the DeNA v5 PDD {steps}-step checkpoint ({steps} output heads).")
        model = PDDModel(
            cfg, steps=steps,
            pretrained_backbone_config=checkpoint.text_encoder_config,
            load_pretrained_backbone_weights=False,
        )
        model.load_state_dict(checkpoint.state, assign=True, strict=True)
        model = move_module(
            model, device=device, dtype=resolve_runtime_dtype(precision=key.model_precision, device=device)
        ).eval()
        # DeNA retained the official tokenizer and encoder. Reuse the bundled local v5 tokenizer.
        tokenizer = load_tokenizer(tokenizer_checkpoint, cfg)
        codec = DACVAECodec.load(
            repo_id=key.codec_repo, device=str(codec_device),
            dtype=resolve_runtime_dtype(precision=key.codec_precision, device=codec_device),
            deterministic_encode=key.codec_deterministic_encode,
            deterministic_decode=key.codec_deterministic_decode,
        )
        if cfg.latent_dim != codec.latent_dim or codec.sample_rate != 48000:
            raise ValueError("PDD requires the existing compatible 48 kHz DACVAE codec.")
        return cls(key=key, model_cfg=cfg, train_cfg=checkpoint.train_config, model=model,
                   tokenizer=tokenizer, codec=codec)

    @torch.inference_mode()
    def _generate(self, plans, *, tag_scale, step_callback, log_fn):
        model = self.model
        started = start_timer(self.model_device)
        first = plans[0]
        batch = {key: _right_pad_cat([p.condition_batch[key] for p in plans])
                 for key in first.condition_batch}
        rows = [(p.target_frames, p.used_seed + i * 100000)
                for p in plans for i in range(p.num_candidates)]
        lengths, seeds = zip(*rows)
        prefix_limit, clip_limit = self.defaults.max_prefix_frames, self.defaults.max_clip_frames
        if min(lengths) <= 0 or max(lengths) > clip_limit:
            raise ValueError(f"PDD target length is outside the 1–{clip_limit} frame limit.")
        conditions = model.encode_conditions(batch, include_prefix=False).drop_rows(batch)
        history, history_mask = pad_latents(
            _crop_histories(batch, lengths, max_prefix_frames=prefix_limit, max_clip_frames=clip_limit)
        )
        prefix, mask, positions, target_start = model.encode_prefix(
            history.to(model.device), history_mask.to(model.device)
        )
        conditions = replace(conditions, prefix=prefix, prefix_mask=mask,
                             prefix_positions=positions, target_start=target_start)
        latent_mask = (torch.arange(max(lengths), device=model.device)[None, :]
                       < torch.tensor(lengths, device=model.device)[:, None])
        noise, _ = pad_latents([
            draw_initial_noise(seed, (1, n, model.cfg.latent_dim), device=model.device, dtype=model.dtype)[0][0]
            for n, seed in rows
        ])
        latents = sample_pdd(model, conditions, latent_mask, noise,
                            use_cache=first.req.context_kv_cache, callback=step_callback, steps=model.pdd_steps)
        _record_stage(plans, f"sample_pdd{model.pdd_steps}", elapsed_seconds(started, self.model_device), log_fn)
        return latents.masked_fill(~latent_mask[..., None], 0)
