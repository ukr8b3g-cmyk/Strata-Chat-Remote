[CmdletBinding()]
param([switch]$InstallRuntime,[switch]$RuntimeOnly,[switch]$HaasRuntime)
# Strata Chat also checks the OpenMP runtime for standalone Haas recognition.
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
if(![Environment]::Is64BitProcess){throw 'Windows x64 の PowerShell で実行してください。'}
function Test-NativeRuntime {
    if($HaasRuntime -and !(Test-Path -LiteralPath (Join-Path ([Environment]::SystemDirectory) 'vcomp140.dll'))){return $false}
    foreach($dll in 'vcruntime140.dll','vcruntime140_1.dll','msvcp140.dll'){
        if(!(Test-Path -LiteralPath (Join-Path ([Environment]::SystemDirectory) $dll))){return $false}
    }
    return $true
}
if(!(Test-NativeRuntime)){
    if(!$InstallRuntime){Write-Output 'Microsoft Visual C++ x64 が必要です。'; exit 42}
    $vc=Join-Path $env:TEMP ('irodori-'+[guid]::NewGuid().ToString()+'.exe')
    try {
        & "$env:SystemRoot\System32\curl.exe" --proto '=https' --proto-redir '=https' -fsSL --retry 3 -o $vc 'https://aka.ms/vs/17/release/vc_redist.x64.exe'
        if($LASTEXITCODE){throw 'Microsoft からのダウンロードに失敗しました。'}
        $sig=Get-AuthenticodeSignature -LiteralPath $vc
        if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '(^|, )CN=Microsoft Corporation(,|$)'){throw 'Microsoft の署名を検証できません。'}
        $p=Start-Process -FilePath $vc -ArgumentList '/install','/quiet','/norestart' -Wait -PassThru -WindowStyle Hidden
        if($p.ExitCode -eq 3010){Write-Output 'Windows が再起動を要求しています。自動では再起動しません。'}
        if($p.ExitCode -notin 0,3010,1638 -or !(Test-NativeRuntime)){throw "VC++ のセットアップに失敗しました。終了コード $($p.ExitCode)"}
    } finally {if(Test-Path -LiteralPath $vc){Remove-Item -LiteralPath $vc}}
}
if($HaasRuntime){exit 0}
& (Join-Path $PSScriptRoot 'irodori-cpu.exe') --version
if($LASTEXITCODE){throw "エンジンを起動できません。Visual C++ x64 を修復してください。"}
