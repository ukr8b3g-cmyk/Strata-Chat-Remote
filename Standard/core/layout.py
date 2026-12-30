"""Location of read-only code and the portable user data. No platform imports."""
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
HOME=ROOT.parent if (ROOT/'portable.layout').is_file() else ROOT
def resource(path):
    return (HOME if Path(path).parts[0] in ('optional','tools','models','data') else ROOT)/path
