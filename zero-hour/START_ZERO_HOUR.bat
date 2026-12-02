@echo off
setlocal
cd /d "%~dp0"
echo ZERO HOUR - local practice rebuild
echo.
node --version
if errorlevel 1 (
  echo Node.js is not installed or is not on PATH.
  echo Install Node.js 18.20.8, then run this file again.
  pause
  exit /b 1
)
echo.
echo Open http://127.0.0.1:8080 in your browser.
echo Press Ctrl+C in this window to stop the server.
echo.
npm start
pause
