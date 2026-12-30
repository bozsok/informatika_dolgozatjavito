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

netstat -ano | findstr ":3500 " | findstr "LISTENING" >nul 2>nul
if not errorlevel 1 (
    echo A szerver mar fut. Bongeszo megnyitasa...
    start "" "http://localhost:3500"
    exit /b 0
)

echo ========================================================
echo   Excel-dolgozat javito inditasa (http://localhost:3500)
echo   A leallitashoz zard be ezt az ablakot.
echo ========================================================
echo.

start "" "http://localhost:3500"
"%NODE_BIN%" "%~dp0server.js"
pause
