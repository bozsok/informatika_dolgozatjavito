@echo off
setlocal
cd /d "%~dp0"

set "NODE_BIN="
if exist "%~dp0runtime\node.exe" set "NODE_BIN=%~dp0runtime\node.exe"
if "%NODE_BIN%"=="" (
    where node >nul 2>nul
    if not errorlevel 1 set "NODE_BIN=node"
)

if "%NODE_BIN%"=="" (
    echo [HIBA] Nem talalhato a runtime\node.exe es nincs telepitett Node.js sem.
    pause
    exit /b 1
)

powershell -NoProfile -Command "try { $r = Invoke-RestMethod -Uri 'http://127.0.0.1:3500/api/health' -TimeoutSec 1; if ($r.app -eq 'informatika-dolgozatjavito') { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>nul
if not errorlevel 1 (
    echo A szerver mar fut. Bongeszo megnyitasa...
    start "" "http://localhost:3500"
    exit /b 0
)

netstat -ano | findstr ":3500 " | findstr "LISTENING" >nul 2>nul
if not errorlevel 1 (
    echo [HIBA] A 3500-as portot mar egy masik program hasznalja.
    pause
    exit /b 1
)

echo ==============================================================
echo   Informatika dolgozatjavito inditasa (http://localhost:3500)
echo   A leallitashoz zard be ezt az ablakot.
echo ==============================================================
echo.

start "" /b powershell -NoProfile -Command "for ($i=0; $i -lt 30; $i++) { Start-Sleep -Milliseconds 400; try { $r = Invoke-RestMethod -Uri 'http://127.0.0.1:3500/api/health' -TimeoutSec 1; if ($r.app -eq 'informatika-dolgozatjavito') { Start-Process 'http://localhost:3500'; break } } catch {} }"
"%NODE_BIN%" "%~dp0server.js"
pause
