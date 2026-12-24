"""Build the private worker from a pinned tree, never the standalone working copy."""
from pathlib import Path
import argparse, io, zipfile, subprocess, tempfile, shutil, os
here=Path(__file__).resolve().parent
rev="d8bd13897972be1508053ff2f3cd107f308bf395"
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument("repo",nargs="?",type=Path,default=here.parents[2]/"irodori-cpu-windows")
parser.add_argument("--baseline",action="store_true",help="Rebuild the original linked worker without speech optimizations")
args=parser.parse_args()
repo=args.repo
with tempfile.TemporaryDirectory(prefix="link-build-",dir=here) as d:
    root=Path(d)
    src=subprocess.check_output(["git","-C",str(repo),"archive","--format=zip",rev,"src","tools","CMakeLists.txt","utf8.manifest","build.cmd"])
    with zipfile.ZipFile(io.BytesIO(src)) as files:
        files.extractall(root)
    patches=["continuity.patch"] if args.baseline else ["continuity.patch","speech.patch"]
    for patch in patches:
        subprocess.run(["git","apply","--whitespace=error",str(here/patch)],check=True,cwd=root)
    subprocess.run([os.environ['COMSPEC'],'/d','/c','build.cmd'],check=True,cwd=root)
    target=here.parent/('irodori-linked.exe' if args.baseline else 'irodori-speech.exe')
    shutil.copyfile(root/'build'/'irodori-cpu.exe',target)
    print(target)
