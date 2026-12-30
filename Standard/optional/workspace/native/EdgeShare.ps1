param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$key = 'HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\jp.strata.standard.share'
$file = Join-Path $PSScriptRoot 'EdgeShare.json'
$exe = Join-Path $PSScriptRoot 'EdgeShare.exe'
$existing = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\Microsoft\Edge\NativeMessagingHosts\jp.strata.standard.share')
if($null -ne $existing){
    try {$registered = $existing.GetValue('')} finally {$existing.Close()}
    if($registered -ne $file){throw '別のStandardが登録されています。そちらの登録を先に解除してください。'}
    if($Remove){Remove-Item -LiteralPath $key; Write-Host 'このStandardの登録を解除しました。';return}
}
if($Remove){return}
if(!(Test-Path -LiteralPath $exe)){throw 'EdgeShare.exe が見つかりません。'}
$manifest = @{name='jp.strata.standard.share';description='Strata Chat page receiver';path=$exe;type='stdio';allowed_origins=@('chrome-extension://bfpohdfelipmedpdjplhlchagdappman/')}
[IO.File]::WriteAllText($file,($manifest | ConvertTo-Json),[Text.UTF8Encoding]::new($false))
New-Item -Path $key -Force | Out-Null
Set-Item -LiteralPath $key -Value $file
Write-Host 'このユーザーの Edge 受信口を登録しました。edge://extensions で開発者モードを有効にし「展開して読み込み」で次の場所を選択してください。'
Write-Host (Resolve-Path -LiteralPath "$PSScriptRoot\..\edge-share").Path
