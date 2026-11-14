@echo off
rem Written as Code Studio - double-click to open. Starts the local server if it is not running.
cd /d "%~dp0"
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:7800/api/config -TimeoutSec 1 | Out-Null; exit 0 } catch { exit 1 }"
if errorlevel 1 start "Written as Code Studio" /min node server.js
timeout /t 2 /nobreak >nul
start "" http://127.0.0.1:7800
