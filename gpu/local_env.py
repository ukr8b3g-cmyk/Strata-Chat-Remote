"""Project-scoped paths; importing this never changes system/user settings."""
import os
from pathlib import Path

ROOT = Path(os.environ["STRATA_DATA"])/"gpu"
(ROOT/"logs").mkdir(parents=True,exist_ok=True)
MODELS=Path(os.environ["STRATA_MODELS"])
for key, value in {
    'HF_HOME': ROOT / 'cache' / 'hf',
    'HF_HUB_CACHE': ROOT / 'cache' / 'hf' / 'hub',
    'TORCH_HOME': ROOT / 'cache' / 'torch',
    'GRADIO_TEMP_DIR': ROOT / 'cache' / 'gradio',
    'NUMBA_CACHE_DIR': ROOT / 'cache' / 'numba',
    'MPLCONFIGDIR': ROOT / 'cache' / 'matplotlib',
}.items():
    os.environ[key] = str(value)
    Path(value).mkdir(parents=True, exist_ok=True)
os.environ['HF_HUB_DISABLE_TELEMETRY'] = '1'
os.environ['GRADIO_ANALYTICS_ENABLED'] = 'False'
os.environ['HF_HUB_DISABLE_SYMLINKS_WARNING'] = '1'
os.environ['TOKENIZERS_PARALLELISM'] = 'false'
os.environ.setdefault('HF_HUB_OFFLINE', '1')

MODEL_ID = 'Aratako/Irodori-TTS-v5-Small'
CHECKPOINT = MODELS/"pdd4/model.safetensors"
PDD4_MODEL_ID = 'dena-ai/Irodori-TTS-v5-Small-PDD-4step'
PDD4_CHECKPOINT = CHECKPOINT
PDD2_MODEL_ID = 'dena-ai/Irodori-TTS-v5-Small-PDD-2step'
PDD2_CHECKPOINT = MODELS/"pdd2/model.safetensors"
CODEC = MODELS/"codec/weights.pth"
