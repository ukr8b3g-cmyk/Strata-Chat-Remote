param([string]$Scenario)
$ErrorActionPreference='Stop'
if ($env:USERNAME -ne 'WDAGUtilityAccount' -or !(Test-Path C:\ChatResult) -or !(Test-Path C:\ChatDist)) {throw 'This test only runs inside Windows Sandbox'}
function Record-Test([string]$Message) {Add-Content C:\ChatResult\result.txt -Encoding utf8 -Value ("$(Get-Date -Format HH:mm:ss) "+$Message)}
Record-Test "Sandbox $Scenario"
try {
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class GuestWindow {
 [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr w,int id);
 [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr w,uint msg,IntPtr wp,IntPtr lp);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string cls,string title);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr w);
}
"@
$dir="$env:LOCALAPPDATA\Programs\StrataChatRemote"
$data="$env:LOCALAPPDATA\StrataChatRemote"
$exe="$dir\app\StrataChat.exe"
$installer='C:\ChatDist\StrataChat-Setup.exe'
if((Test-Path $dir) -or (Test-Path $data)){throw 'Not clean'}
if($Scenario -ne 'baseline'){
 $copyDir=New-Item -Type Directory -Path "$env:USERPROFILE\Downloads\Strata Chat $([char]0x65e5)$([char]0x672c)"
 $installer=(Copy-Item -LiteralPath $installer -Destination $copyDir -PassThru).FullName
}
Record-Test "clean, sha256 $((Get-FileHash $installer).Hash)"
function Install-Chat([int]$First,[int]$Finish,[string]$Title='Strata Chat Remote'){
 $app=Start-Process -FilePath $installer -WindowStyle Hidden -PassThru
 $seen=@()
 for($i=0;$i -lt 500;$i++){
  Start-Sleep -Milliseconds 150
  $app.Refresh()
  if($app.HasExited){break}
  $w=$app.MainWindowHandle
  if($w -eq 0 -or $seen -contains $w){continue}
  if($app.MainWindowTitle -ne $Title){continue}
  $id=if($seen.Count -eq 0){$First}else{$Finish}
  $item=[GuestWindow]::GetDlgItem($w,$id)
  $other=[GuestWindow]::GetDlgItem($w,$(if($seen.Count -eq 0){2}else{7}))
  if(!$item.ToInt64() -or !$other.ToInt64()){continue}
  $seen+=$w
  Record-Test "Setup dialog id $id"
  [void][GuestWindow]::PostMessage($w,273,[IntPtr]$id,$item)
 }
 if(!$app.HasExited -or $app.ExitCode -ne 0 -or $seen.Count -ne $(if($First -eq 2){1}else{2})){throw "Setup failed, dialogs $($seen.Count)"}
}
function Check-Links([string]$Title='Strata Chat Remote') {
 if(!(Test-Path $exe)){throw 'missing executable'}
 $shell=New-Object -ComObject WScript.Shell
 foreach($folder in 'DesktopDirectory','Programs'){
  $linkPath=Join-Path ([Environment]::GetFolderPath($folder)) "$Title.lnk"
  $link=$shell.CreateShortcut($linkPath)
  if($link.TargetPath -ne $exe -or $link.WorkingDirectory -ne "$dir\app"){throw 'shortcut'}
 }
 if((Get-Content -LiteralPath "$dir\app\remote-package.txt" -Raw).Trim() -ne 'Strata Chat Remote 0.3.0'){throw 'Wrong package version'}
 Record-Test "PASS $Title v0.3.0 desktop + Start"
}
$url='http://127.0.0.1:49373'
function Check-Chat {
 for($i=0;$i -lt 90;$i++){
  try{$html=(Invoke-WebRequest "$url/" -UseBasicParsing -TimeoutSec 2).Content;if($html -match 'name="session" content="([a-f0-9]+)"'){break}}catch{}
  Start-Sleep -Milliseconds 500
 }
 if(!$html){throw 'local server unavailable'}
 $script:headers=@{Origin=$url;'X-Session'=$Matches[1]}
 $init=Invoke-RestMethod "$url/init" -Headers $headers -Method Post -ContentType 'application/json' -Body '{}'
 if(!$init.desktop -or $init.saved){throw 'init failed'}
 if(!$init.agentLoop -or $html -notmatch '<button type="button" id="webLoop"'){throw 'Research toggle missing'}
 foreach($asset in 'companion.js','avatar-actions.png'){
  if((Invoke-WebRequest "$url/$asset" -UseBasicParsing).RawContentLength -lt 1000){throw "Asset missing: $asset"}
 }
 Record-Test 'PASS research toggle, companion and avatar actions'
 Record-Test 'PASS bundled runtime, empty initial settings'
 for($i=0;$i -lt 80;$i++){
  $handle=[GuestWindow]::FindWindow('Chrome_WidgetWin_1','Strata Chat Remote')
  if($handle.ToInt64() -and [GuestWindow]::IsWindowVisible($handle)){Record-Test 'PASS visible window';return}
  Start-Sleep -Milliseconds 500
 }
 throw 'No visible Edge window'
}
function Exit-Chat {
 Invoke-RestMethod "$url/exit" -Headers $headers -Method Post -ContentType 'application/json' -Body '{}'|Out-Null
 for($i=0;$i -lt 40;$i++){
  if(!(Get-Process pythonw -ErrorAction SilentlyContinue)){return}
  Start-Sleep -Milliseconds 300
 }
 throw 'exit timeout'
}
function Test-SignIn {
 $reg='HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
 $saved=(Invoke-RestMethod "$url/init" -Headers $headers -Method Post -ContentType 'application/json' -Body '{}').autoLaunch
 if($saved -ne $false){throw 'expected default OFF'}
 $post='{"autoLaunch":true,"startup":"normal","tray":true,"closeTray":true}'
 $r=Invoke-RestMethod "$url/window" -Headers $headers -Method Post -ContentType 'application/json' -Body $post
 if($r.error){throw $r.error}
 $cmd=(Get-ItemPropertyValue -LiteralPath $reg -Name StrataChatRemote)
 if($cmd -ne ('"'+$exe+'"')){throw 'wrong sign-in target'}
 Record-Test 'PASS sign-in default off + registration'
 Exit-Chat
 Start-Process -FilePath $cmd.Trim('"') -WindowStyle Hidden
 Check-Chat
 $saved=(Invoke-RestMethod "$url/init" -Headers $headers -Method Post -ContentType 'application/json' -Body '{}').autoLaunch
 if($saved -ne $true){throw 'expected ON after restart'}
 $post='{"autoLaunch":false,"startup":"normal","tray":true,"closeTray":true}'
 $r=Invoke-RestMethod "$url/window" -Headers $headers -Method Post -ContentType 'application/json' -Body $post
 if($r.error -or (Get-ItemProperty -LiteralPath $reg).StrataChatRemote){throw 'cannot disable sign-in startup'}
 Record-Test 'PASS launch registered target, persisted on, unregister'
}
function Test-ModelSwitch {
 $dir="$env:LOCALAPPDATA\Programs\StrataModelSwitchRemote"
 $exe="$dir\app\StrataModelSwitch.exe"
 $installer='C:\ChatDist\StrataModelSwitch-Setup.exe'
 if((Test-Path $dir) -or (Test-Path "$env:LOCALAPPDATA\StrataModelSwitchRemote")){throw 'Switch not clean'}
 Record-Test "Switch clean, sha256 $((Get-FileHash $installer).Hash)"
 Install-Chat 1 6 'Strata Model Switch'
 Check-Links 'Strata Model Switch'
 for($i=0;$i -lt 70;$i++){
  $proc=Get-Process -Name StrataModelSwitch -ErrorAction SilentlyContinue
  if($proc -and $proc.Path -eq $exe -and $proc.MainWindowTitle -like 'Strata Model Switch *' -and [GuestWindow]::IsWindowVisible($proc.MainWindowHandle)){break}
  Start-Sleep -Milliseconds 300
 }
 if($i -ge 70){throw 'Switch window unavailable'}
 $client=New-Object Net.Sockets.TcpClient
 try {
  $client.Connect('127.0.0.1',49375)
  $stream=$client.GetStream()
  $stream.ReadTimeout=5000
  if((New-Object IO.StreamReader($stream)).ReadLine() -notmatch '^[0-9a-f]{32}$'){throw 'Switch greeting'}
 }finally{$client.Dispose()}
 Record-Test 'PASS visible Switch, local handshake'
 if(!$proc.CloseMainWindow() -or !$proc.WaitForExit(10000)){throw 'Switch exit'}
}
if($Scenario -in 'baseline','reinstall'){Test-ModelSwitch}
if($Scenario -eq 'cancel'){
 Install-Chat 2 7
 if(Test-Path $dir){throw 'cancel wrote data'}
 Record-Test 'PASS cancel'
}
if($Scenario -eq 'baseline'){Install-Chat 1 6}else{Install-Chat 1 7}
Check-Links
if($Scenario -ne 'baseline'){Start-Process -FilePath (Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Strata Chat Remote.lnk') -WindowStyle Hidden}
Check-Chat
if($Scenario -eq 'update' -or $Scenario -eq 'reinstall'){
 Set-Content "$data\preserve.txt" -Value 'keep'
 $post='{"startup":"normal","tray":false,"closeTray":false}'
 $r=Invoke-RestMethod "$url/window" -Headers $headers -Method Post -ContentType 'application/json' -Body $post
 if($r.error){throw $r.error}
 Exit-Chat
 Install-Chat 1 7
 Check-Links
 if((Get-Content "$data\preserve.txt") -ne 'keep' -or @(Get-ChildItem "$dir\previous-*\StrataChat.exe").Count -ne 1){throw 'Update failed'}
 Start-Process -FilePath (Join-Path ([Environment]::GetFolderPath('Programs')) 'Strata Chat Remote.lnk') -WindowStyle Hidden
 Check-Chat
 $prefs=Get-Content "$data\window.json" -Raw | ConvertFrom-Json
 if($prefs.startup -ne 'normal' -or $prefs.tray -ne $false -or $prefs.closeTray -ne $false){throw 'Lost window preferences'}
 Record-Test 'PASS reinstall, window settings and preserved data'
}
if($Scenario -in 'cancel','reinstall','login'){Test-SignIn}
Exit-Chat
Record-Test 'COMPLETE'
}catch{ Record-Test "FAIL $($_.Exception.Message) at $($_.InvocationInfo.ScriptLineNumber)" } finally { Set-Content -LiteralPath C:\ChatResult\finished.txt -Value $Scenario }
