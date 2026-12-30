# Run from the Standard source checkout. The worker is embedded in the single EXE.
$ErrorActionPreference = 'Stop'
$src = Resolve-Path (Join-Path $PSScriptRoot '..\..\optional\strata_switch')
$compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$out = Join-Path $PSScriptRoot '..\..\out'
New-Item -ItemType Directory -Force -Path $out | Out-Null
& $compiler /nologo /target:winexe /codepage:65001 /r:System.Web.Extensions.dll /r:System.Security.dll /r:Microsoft.CSharp.dll "/resource:$src\owner_runtime.py,owner.py" "/out:$out\StrataModelSwitch-LAN.exe" "$src\ModelSwitch.cs"
if ($LASTEXITCODE) { throw 'Model Switch build failed' }
Get-FileHash -LiteralPath "$out\StrataModelSwitch-LAN.exe"
