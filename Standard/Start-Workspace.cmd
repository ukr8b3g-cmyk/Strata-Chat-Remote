@echo off
setlocal
cd /d "%~dp0optional\workspace"
start "" "%~dp0runtime\pythonw.exe" -I -B -X utf8 "%~dp0optional\workspace\app.py"
