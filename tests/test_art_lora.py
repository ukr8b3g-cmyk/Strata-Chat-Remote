import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import art_engine as engine



class LoRATest(unittest.TestCase):
    def test_only_direct_children(self):
        with tempfile.TemporaryDirectory() as work, patch.object(engine, 'LORA_DIR', Path(work)):
            root = Path(work)
            name = '風景 01.SAFETENSORS'
            (root / name).touch()
            (root / 'notes.txt').touch()
            (root / 'sub.safetensors').mkdir()
            self.assertEqual(engine.lora_list()['names'], [name])
            self.assertEqual(engine.lora_settings({}), {})
            self.assertEqual(engine.lora_settings({'lora': name})['loraStrength'], .6)
            for invalid in ['../a.safetensors', str(root / name), 'sub.safetensors', 'notes.txt', None]:
                with self.assertRaises(ValueError):
                    engine.lora_settings({'lora': invalid})
            for invalid in [True, None, '1', 0, 2.1, float('nan')]:
                with self.assertRaises(ValueError):
                    engine.lora_settings({'lora': name, 'loraStrength': invalid})
            (root / name).unlink()
            with self.assertRaises(ValueError):
                engine.lora_settings({'lora': name})

    def test_engine_must_confirm_application(self):
        for log in [b'', b'(0 / 1184) LoRA tensors have been applied']:
            with self.assertRaises(ValueError):
                engine.lora_result(io.BytesIO(log))
        self.assertEqual(engine.lora_result(io.BytesIO(b'diffusion: (1182 / 1184) LoRA tensors have been applied')),
                         dict(loraApplied=1182, loraTotal=1184))
        with self.assertRaises(ValueError):
            engine.render_image('a boat <lora:other:1>', 1, 'gpu', Mock(), 512, 512)
