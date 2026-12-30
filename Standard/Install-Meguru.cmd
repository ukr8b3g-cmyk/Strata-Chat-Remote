@echo off
setlocal
cd /d "%~dp0"
"runtime\python.exe" -I -B -X utf8 tools\setup.py meguru
set result=%errorlevel%
pause
exit /b %result%
