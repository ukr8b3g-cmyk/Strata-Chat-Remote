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

    def test_av_compatibility(self):
        for name in ('haas','whisper'):
            self.assertIn('av==16.1.0',(c.APP/(name+'.txt')).read_text().splitlines())

if __name__=='__main__':unittest.main()
