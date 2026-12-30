"""Avoid random initialization of parameters that PDD immediately replaces.

Only the dedicated, single-request GPU worker imports this adapter. No changes
to the user's installation. The codec and the watermark use normal loading.
"""
import os


class _StandardLoadRequired(Exception):
    pass


def load(engine, backend):
    if (backend not in ("pdd2", "pdd4") or engine.runtime_engine == backend
            or os.getenv("STRATA_PDD_INIT","").lower() in ("full","stock")):
        return engine._load(backend)
    try:
        import pdd4_engine as pdd
        from transformers.initialization import no_init_weights
        model_type = pdd.PDDModel
        # Leave other Irodori builds to their own loader.
        calls = pdd.PDDRuntime.load.__code__.co_names
    except (ImportError, AttributeError):
        return engine._load(backend)
    if not {"PDDModel","load_state_dict"}.issubset(calls):
        return engine._load(backend)

    class RestoredModel(model_type):
        restored = False

        def __init__(self, *args, **kwargs):
            # This affects only construction, not any sampling or inference.
            # The tokenizers and non-parameter buffers still need real storage.
            with no_init_weights():
                super().__init__(*args, **kwargs)

        def load_state_dict(self, state, *args, **kwargs):
            if kwargs.get("strict") is not True or kwargs.get("assign") is not True:
                raise _StandardLoadRequired()
            result = super().load_state_dict(state, *args, **kwargs)
            if (result.missing_keys or result.unexpected_keys or
                    any(name not in state for name, _ in self.named_parameters())):
                raise _StandardLoadRequired()
            self.restored = True
            return result

    pdd.PDDModel = RestoredModel
    try:
        runtime = engine._load(backend)
        if isinstance(getattr(runtime, "model", None), RestoredModel) and runtime.model.restored:
            return runtime
    except _StandardLoadRequired:
        pass
    finally:
        pdd.PDDModel = model_type
    # A compatible class name alone is insufficient. Never synthesize with
    # a partially loaded checkpoint or retry an actual CUDA/loading error here.
    engine.unload()
    return engine._load(backend)
