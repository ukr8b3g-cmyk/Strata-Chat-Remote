import tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from core import standalone as s

class Distribution(unittest.TestCase):
    def test_partial(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp).resolve()
            spec=s.ASSETS["standardLLM"]
            final=root/spec["file"]
            part=root/("."+final.name+"."+spec["sha"][:16]+".part")
            part.write_bytes(b"half")
            with patch.multiple(s,ROOT=root,MODEL_DIR=root):
                setup=s.LocalSetup()
                obj=dict(key="standardLLM",confirmed=True,stamp=str(part.stat().st_mtime_ns),size=4)
                for changes in (dict(confirmed=False),dict(size=5),dict(key="../data")):
                    with self.assertRaises(ValueError):setup.restart_download({**obj,**changes})
                self.assertTrue(part.exists())
                setup.restart_download(obj)
                self.assertFalse(part.exists())
                final.write_bytes(b"broken")
                self.assertFalse(next(s.recommendations())["ready"])
                with self.assertRaises(ValueError):setup.restart_download(obj)
                self.assertEqual(final.read_bytes(),b"broken")
