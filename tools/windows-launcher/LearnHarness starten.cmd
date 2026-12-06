@echo off
title LearnHarness starten
choice /c OF /n /m "[O] Original  [F] Fork: "
if errorlevel 3 exit /b 1
if errorlevel 2 goto fork
if errorlevel 1 goto original
exit /b 0

:fork
set "launcher_mode=Fork"
goto launch

:original
set "launcher_mode=Original"

:launch
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0LearnHarness-Wechsel.ps1" -Mode %launcher_mode%
set "launcher_exit=%errorlevel%"
if not "%launcher_exit%"=="0" pause
exit /b %launcher_exit%
