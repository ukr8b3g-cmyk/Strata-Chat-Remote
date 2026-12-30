@echo off
setlocal
cd /d "%~dp0"
if exist "Strata Chat.exe" (
  start "" "%~dp0Strata Chat.exe"
  exit /b 0
)
if not exist "runtime\python.exe" (
 echo Missing runtime\python.exe. Please restore the complete Standard folder.
 pause
 exit /b 1
)
"runtime\python.exe" -I -B -X utf8 app.py
if errorlevel 1 pause
