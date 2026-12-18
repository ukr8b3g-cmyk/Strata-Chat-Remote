from pathlib import Path
import hashlib,urllib.request,zipfile
runtime=Path('build/bundle/runtime')
for name,url,sha in [
 ('embed','https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip','4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3'),
 ('pip','https://files.pythonhosted.org/packages/44/3c/d717024885424591d5376220b5e836c2d5293ce2011523c9de23ff7bf068/pip-25.3-py3-none-any.whl','9655943313a94722b7774661c21049070f6bbb0a1516bf02f7c8d5d9201514cd'),
 ('pillow','https://files.pythonhosted.org/packages/ff/cd/73a79ecdc822076002eb24b5e1e4a530b0bb5310fcb6d239abbec877110b/pillow-13.0.0-cp312-cp312-win_amd64.whl','ff3fe9eb621fbb9db4c4be33ab946f6bac5f98ab50ca8d3260503653656c961b'),
 ('pdf','https://files.pythonhosted.org/packages/f4/fa/3597fb3fb28f40bf8291fdddbc4dcd51ce52fccaf1cbfca10ee9db09c69a/pypdf-6.12.0-py3-none-any.whl','a8e104ab950e655d0bcf5fa5e71317c06474bc707987335da44a210f73a8883b')]:
 path=Path('build',name+'.zip')
 if not path.exists():urllib.request.urlretrieve(url,path)
 if hashlib.sha256(path.read_bytes()).hexdigest()!=sha:raise RuntimeError('hash mismatch '+name)
 with zipfile.ZipFile(path) as z:z.extractall(runtime)
(runtime/'python312._pth').write_text("python312.zip\n.\n..\nimport site\n","ascii")
