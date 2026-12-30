@echo off
setlocal
rem Run from a Visual Studio x64 Developer Command Prompt. Never replace an installed engine.
if "%~1"=="" (echo Usage: build-singing.cmd "WORLD source directory" & exit /b 2)
if not exist "%~f1\src\world\dio.h" (echo WORLD headers not found. & exit /b 2)
where cl.exe >nul 2>&1 || (echo Open a Visual Studio x64 Developer Command Prompt. & exit /b 2)
set "OUTPUT=%~dp0..\..\..\out\singing"
if not "%~2"=="" set "OUTPUT=%~f2"
if exist "%OUTPUT%\sing-live.exe" (echo Choose a new output directory. & exit /b 2)
if not exist "%OUTPUT%" mkdir "%OUTPUT%"
if not exist "%OUTPUT%" exit /b 3
set "SOURCE=%~f1\src"
pushd "%OUTPUT%" || exit /b 3
cl.exe /nologo /EHsc /O2 /MT /std:c++17 /utf-8 /I"%SOURCE%" /Fesing-live.exe "%~dp0sing_live.cpp" "%SOURCE%\*.cpp"
set "RESULT=%errorlevel%"
popd
exit /b %RESULT%
