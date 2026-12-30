$ErrorActionPreference = "Stop"
$homeDir = (Resolve-Path "$PSScriptRoot\..\..").Path
$appDir = if(Test-Path "$homeDir\app\app.py"){"$homeDir\app"}else{$homeDir}
$compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$icon = "$appDir\desktop\moon.ico"
$tempExe = Join-Path $env:TEMP ("strata-icon-"+[guid]::NewGuid().ToString("N")+".exe")
try {
    & $compiler /nologo /target:exe /r:System.Drawing.dll "/out:$tempExe" "$PSScriptRoot\Moon.cs"
    if($LASTEXITCODE){throw "Icon build failed"}
    & $tempExe $icon "$appDir\desktop\moon.png"
    if($LASTEXITCODE){throw "Icon generation failed"}
} finally {
    if(Test-Path -LiteralPath $tempExe){Remove-Item -LiteralPath $tempExe}
}
& $compiler /nologo /codepage:65001 /platform:x64 /target:winexe /optimize+ /r:System.Windows.Forms.dll /r:Microsoft.CSharp.dll "/win32icon:$icon" "/out:$homeDir\Strata Chat.exe" "$PSScriptRoot\Launcher.cs"
if($LASTEXITCODE){throw "Launcher build failed"}
Get-Item "$homeDir\Strata Chat.exe",$icon|Select-Object Name,Length
