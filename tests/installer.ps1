# Only QA builds redirect shell folders and skip dialogs.
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
$cs="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$env:LIB=''
$root=Join-Path (Resolve-Path build) ('qa-install-'+[guid]::NewGuid().ToString('N'))
$env:STRATA_INSTALL_TEST=Join-Path $root 'Test User 日本語'
New-Item -ItemType Directory -Path $env:STRATA_INSTALL_TEST | Out-Null
$shell=New-Object -ComObject WScript.Shell
foreach ($kind in 'main','switch') {
    $flags='QA_INSTALL'
    $name='Strata Chat Remote'
    $exe='StrataChat'
    if ($kind -eq 'switch') {
        $flags+=',SWITCH'
        $name='Strata Model Switch'
        $exe='StrataModelSwitch'
    }
    $qa=Join-Path $root "$kind.exe"
    & $cs /nologo /codepage:65001 /r:Microsoft.CSharp.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll "/define:$flags" "/resource:build\$kind.zip,payload" "/out:$qa" packaging\Setup.cs
    if ($LASTEXITCODE) { throw 'QA compile failed' }
    $local=Join-Path $env:STRATA_INSTALL_TEST 'LocalApplicationData'
    $base=Join-Path $local "Programs\$($exe)Remote"
    $app=Join-Path $base 'app'
    $program=Join-Path $app "$exe.exe"
    $data=Join-Path $local "$($exe)Remote\settings.test"
    New-Item -ItemType File -Path $data -Force -Value 'keep' | Out-Null
    foreach ($run in 1,2) {
        & $qa
        if ($LASTEXITCODE -or !(Test-Path $program) -or (Get-Content $data -Raw) -ne 'keep') { throw "$kind install failed" }
        foreach ($dest in 'DesktopDirectory','Programs') {
            $path=Join-Path $env:STRATA_INSTALL_TEST "$dest\$name.lnk"
            if (!(Test-Path $path)) { throw "Missing $path" }
            $link=$shell.CreateShortcut($path)
            if ($link.TargetPath -ne $program -or $link.WorkingDirectory -ne $app) {throw 'Invalid shortcut'}
        }
        if ($run -eq 1) { Set-Content (Join-Path $app 'first.test') 'old' }
    }
    if (@(Get-ChildItem "$base\previous-*\first.test").Count -ne 1 -or (Test-Path "$app\first.test")) {throw 'Update isolation failed'}
    Rename-Item -LiteralPath "$app\remote-package.txt" -NewName 'foreign.test'
    & $qa
    if ($LASTEXITCODE -ne 1 -or !(Test-Path "$app\foreign.test") -or (Test-Path "$base\install-*")) {throw 'Foreign folder protection failed'}
    Write-Output "PASS $kind install, desktop, start menu, update, data, foreign folder refusal"
}
Write-Output $root
