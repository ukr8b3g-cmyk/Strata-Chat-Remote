@echo off
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0native\EdgeShare.ps1" %*
pause
