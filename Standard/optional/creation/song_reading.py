"""Optional built-in Japanese readings. Never pass lyrics as command text."""
import json
import os
from pathlib import Path
import re
import subprocess as sp
import unicodedata

_COMMAND = r"""
$ErrorActionPreference='Stop'
[Console]::InputEncoding=[Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$reader=[Windows.Globalization.JapanesePhoneticAnalyzer,Windows.Globalization,ContentType=WindowsRuntime]
$batch=ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd())
foreach($phrase in $batch.lines){
    $yomi=($reader::GetWords([string]$phrase) | ForEach-Object {$_.YomiText}) -join ''
    [Console]::WriteLine($yomi)
}
"""


def readings(lines):
    if not lines:
        return []
    try:
        exe = Path(os.environ['SystemRoot']) / 'System32/WindowsPowerShell/v1.0/powershell.exe'
        result = sp.run([exe,'-NoProfile','-NonInteractive','-Command',_COMMAND],
                        input=json.dumps(dict(lines=lines)).encode(),capture_output=True,
                        timeout=5,check=True,creationflags=sp.CREATE_NO_WINDOW)
        values = result.stdout.decode('utf-8-sig').splitlines()
        if len(values)==len(lines):
            return [re.sub(r'[\s　]', '', unicodedata.normalize('NFKC', y)) or line
                    for line,y in zip(lines,values)]
    except (OSError, KeyError, UnicodeError, sp.SubprocessError):
        pass
    return list(lines)


def alternate(text,kana):
    # A second take can clarify a difficult kanji reading. Keep particles in context.
    if kana==text or not re.fullmatch('[ぁ-んァ-ヶー]{3,17}',kana):
        return text
    if re.search('[はへ]', text):
        return text
    return kana



def articulate(text,kana):
    """Give a difficult phrase a breath at a particle or a script boundary."""
    bases=[text,alternate(text,kana)]
    for source in bases[::-1]:
        cuts=[m.end() for m in re.finditer('[をがのにでと]',source)
              if 2<=m.end()<=len(source)-2 and source[m.end()] not in 'っゃゅょャュョー']
        if cuts:
            i=min(cuts,key=lambda x:abs(x-len(source)*.5))
            return source[:i]+'、'+source[i:]
    return re.sub(r'([ぁ-ん])(?=[ァ-ヶ一-龥])',r'\1、',text,count=1)

