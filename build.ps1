$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
New-Item -ItemType Directory -Force -Path build,dist,wheels,build\native |Out-Null
$env:LIB=''
$cs="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$flags=@('/nologo','/codepage:65001','/r:System.Web.Extensions.dll','/r:System.Security.dll','/r:Microsoft.CSharp.dll','/win32icon:StrataChat.ico','/t:winexe','/optimize+','/r:System.IO.Compression.dll','/r:System.IO.Compression.FileSystem.dll')
function Check-Result {if($LASTEXITCODE -ne 0){throw "Build failed ($LASTEXITCODE)"}}
python -B packaging/runtime.py
Check-Result
if(!(Test-Path 'wheels/argbind-0.3.9-*.whl') -or !(Test-Path 'wheels/randomname-0.2.1-*.whl')){
 python -B -m pip --isolated wheel --no-deps -w wheels argbind==0.3.9 randomname==0.2.1
 Check-Result
}
& $cs /nologo /codepage:65001 /target:exe /optimize+ /out:build\native\EdgeShare.exe native\EdgeShare.cs
Check-Result
& $cs @flags /out:build\StrataModelSwitch.exe ModelSwitch.cs
Check-Result
& $cs @flags /out:build\StrataChat.exe packaging\Launch.cs
Check-Result
python -B packaging/package.py
Check-Result
& $cs @flags /out:dist\StrataChat-Setup.exe /resource:build\main.zip,payload packaging\Setup.cs
Check-Result
& $cs @flags /define:SWITCH /out:dist\StrataModelSwitch-Setup.exe /resource:build\switch.zip,payload packaging\Setup.cs
Check-Result
Get-ChildItem dist -Filter '*.exe' |Get-FileHash |ForEach-Object {$_.Hash+'  '+[IO.Path]::GetFileName($_.Path)} |Set-Content dist\SHA256SUMS.txt -Encoding ASCII
Get-ChildItem dist | Select-Object Name,Length
