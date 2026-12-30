@echo off
setlocal
cd /d "%~dp0"
if not exist "runtime\python.exe" (
 echo Missing runtime\python.exe. Extract the complete ZIP first.
 if /i not "%~1"=="--quiet" pause
 exit /b 1
)
"runtime\python.exe" -I -B -X utf8 tools\check_standard.py
set result=%errorlevel%
if /i not "%~1"=="--quiet" pause
exit /b %result%
