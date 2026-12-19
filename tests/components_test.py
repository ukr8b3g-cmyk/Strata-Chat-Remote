"""Offline regression tests for optional packages. Uses no real user data."""
import hashlib, io, sys, tempfile, unittest, urllib.error
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import components as c

class Downloads(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.target=self.root/'audio.bin'
        self.row={'url':'https://example.org/audio.bin','sha':hashlib.sha256(b'abc123').hexdigest(),'size':6}

    def response(self, data, offset=0):
        stream=io.BytesIO(data)
        stream.url=self.row['url']
        stream.status=206 if offset else 200
        stream.headers={'Content-Range':f'bytes {offset}-5/6'}
        return stream

    def test_retry_and_resume(self):
        replies=[urllib.error.URLError('DNS'),self.response(b'abc'),self.response(b'123',3)]
        with patch.object(c.urllib.request,'urlopen',side_effect=replies) as request,patch.object(c.time,'sleep'):
            c.download(self.row,self.target)
            self.assertEqual(request.call_args.args[0].get_header('Range'),'bytes=3-')
            self.assertEqual(self.target.read_bytes(),b'abc123')

    def test_hash_and_conflict(self):
        with patch.object(c.urllib.request,'urlopen',return_value=self.response(b'abc124')):
            with self.assertRaises(ValueError):c.download(self.row,self.target)
        self.assertFalse(self.target.exists())
        self.target.write_bytes(b'original')
        with self.assertRaises(ValueError):c.download(self.row,self.target)
        self.assertEqual(self.target.read_bytes(),b'original')

    def test_windows_certificate_download_still_checks_hash(self):
        error=urllib.error.URLError(c.ssl.SSLCertVerificationError())
        for data in (b'bad123', b'abc123'):
            def transfer(args, **kwargs):
                self.assertIn('--proto-redir', args)
                self.assertNotIn('--insecure', args)
                Path(args[args.index('--output')+1]).write_bytes(data)
                return c.subprocess.CompletedProcess(args,0)
            with patch.object(c.urllib.request,'urlopen',side_effect=error),patch.object(c.subprocess,'run',side_effect=transfer):
                if data==b'bad123':
                    with self.assertRaises(ValueError):c.download(self.row,self.target)
                    self.assertFalse(self.target.exists())
                else:
                    c.download(self.row,self.target)
                    self.assertEqual(self.target.read_bytes(),data)

    def test_import_environment(self):
        with patch.object(c,'DATA',self.root),patch.object(c.subprocess,'run') as call:
            c.install_packages('pdd4',self.root)
            env=call.call_args.kwargs['env']
            self.assertEqual(env['STRATA_DATA'],str(self.root))
            self.assertEqual(env['STRATA_MODELS'],str(self.root/'models'))
            self.assertIn('pdd4_engine',call.call_args.args[0][-1])

    def test_missing_speech_runtime(self):
        failure=c.subprocess.CalledProcessError(1,['smoke'])
        with patch.object(c,'DATA',self.root),patch.object(c.subprocess,'run',side_effect=[None,failure]),patch('ctypes.WinDLL',side_effect=OSError):
            with self.assertRaisesRegex(ValueError,'Visual C'):
                c.install_packages('whisper',self.root)

    def test_haas_runtime_only(self):
        system=self.root/'System32'
        system.mkdir()
        with patch.dict(c.os.environ, SystemRoot=str(self.root)), patch.object(c.subprocess,'run') as run:
            for dll in ['msvcp140.dll','vcruntime140.dll','vcruntime140_1.dll']:
                (system/dll).touch()
            self.assertTrue(c.native_runtime())
            self.assertFalse(c.native_runtime(haas=True))
            c.ensure_native_runtime(haas=True)
            self.assertIn('-HaasRuntime',run.call_args.args[0])
            (system/'vcomp140.dll').touch()
            c.ensure_native_runtime(haas=True)
            run.assert_called_once()

    def test_haas15_packs(self):
        import haas_gguf as h
        q8,q4='haas15_q8','haas15_q4'
        self.assertEqual(h.DEFAULT,q4)
        self.assertEqual(c.ASR[0],q4)
        with patch.object(c,'DATA',self.root),patch.object(c,'ENG',self.root/'engines'):
            self.assertEqual(c.engine(q8),c.engine(q4))
            self.assertEqual(c.asr_pack(h.GPU),q8)
            self.assertNotIn(h.GPU,c.PACKS)
            for key,quant in h.MODELS.items():
                self.assertTrue(c.MANIFEST[c.asr_pack(key)][0]['file'].endswith(quant+'.gguf'))
            packages=c.engine(q8)/'packages'
            for mod in ['av','numpy']:
                (packages/mod).mkdir(parents=True)
                (packages/mod/'__init__.py').touch()
            def step(keys,remove=False):
                self.assertTrue(c.LOCK.acquire(False))
                c.work(keys,remove)
                self.assertFalse(c.busy())
            def fake_transfer(row,path):
                path.parent.mkdir(parents=True,exist_ok=True)
                path.write_bytes(b'abc123')
            rows={k:[dict(self.row,file=k+'.gguf')] for k in (q8,q4)}
            with patch.dict(c.MANIFEST,rows),patch.object(c,'install_packages') as lib,patch.object(c,'download',side_effect=fake_transfer),patch.object(c,'check_avx2'),patch.object(c,'ensure_native_runtime') as runtime:
                step([q4])
                runtime.assert_called_once_with(haas=True)
                self.assertTrue(c.ready(q4))
                self.assertFalse(c.ready(h.GPU))
                step([q8])
                self.assertEqual(lib.call_count,2)
                self.assertTrue(c.ready(h.GPU))
                step([q4],True)
                self.assertTrue(c.ready(h.GPU))
                self.assertFalse(c.ready(q4))
                (packages/'av'/'__init__.py').unlink()
                self.assertFalse(c.ready(q8))
                step([q4,q8])
                self.assertEqual(lib.call_count,3)

    def test_haas15_repair_keeps_loaded_libraries(self):
        (self.root/'packages').mkdir()
        with patch.object(c,'DATA',self.root),patch.object(c.subprocess,'run') as run:
            c.install_packages('haas15_q8',self.root)
            run.assert_called_once()
            self.assertIn('haas_gguf.library()',run.call_args.args[0][-1])
            self.assertNotIn('pip',run.call_args.args[0])

    def test_gpu_error_and_missing_model(self):
        import haas_gguf as h,media
        with patch.object(c,'ready',return_value=False):
            with self.assertRaisesRegex(ValueError,'音声機能と診断'):
                media.extract('audio',b'')
        with patch.object(c,'ready',return_value=True),patch.object(media,'decode_audio',return_value=b'pcm'),patch.object(h,'Recognizer',side_effect=OSError('Vulkan unavailable')):
            with self.assertRaisesRegex(ValueError,'Vulkan.*CPU'):
                media.extract('audio',b'',h.GPU)
        self.assertIsNone(media.gguf_model)
        media._release_recognizer(force=True)

    def test_av_compatibility(self):
        for name in ('haas15','haas','whisper'):
            self.assertIn('av==16.1.0',(c.APP/(name+'.txt')).read_text().splitlines())

if __name__=='__main__':unittest.main()
