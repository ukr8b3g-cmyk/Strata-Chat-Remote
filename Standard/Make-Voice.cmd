@echo off
setlocal
cd /d "%~dp0"
"runtime\python.exe" -I -B -X utf8 tools\create_voice.py %*
set result=%errorlevel%
pause
exit /b %result%
