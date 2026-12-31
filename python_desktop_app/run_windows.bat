@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Downimg Suite - Launcher
:menu
cls
echo ============================================================
echo   DOWNIMG SUITE
echo ============================================================
echo   1. DownimgNext - Image crawler, captions and image library
echo   2. MediaHarvester - Images, PDFs and videos from many sites
echo   3. Exit
echo.
choice /c 123 /n /m "Choose an application [1-3]: "
if errorlevel 3 goto :end
if errorlevel 2 goto :mediaharvester
if errorlevel 1 goto :downimgnext
:downimgnext
if exist "dist\DownimgNext\DownimgNext.exe" (start "" /wait "dist\DownimgNext\DownimgNext.exe" & goto :after)
call :prepare_python
if errorlevel 1 goto :after
"%PY%" main.py
goto :after
:mediaharvester
if exist "dist\MediaHarvester\MediaHarvester.exe" (start "" /wait "dist\MediaHarvester\MediaHarvester.exe" & goto :after)
call :prepare_python
if errorlevel 1 goto :after
"%PY%" mediaharvester_main.py
goto :after
:prepare_python
where py >nul 2>nul
if errorlevel 1 (echo [ERROR] Install Python 3.11 x64 and enable the Python Launcher.& exit /b 1)
if not exist ".venv\Scripts\python.exe" py -3.11 -m venv .venv
if errorlevel 1 exit /b 1
set "PY=%CD%\.venv\Scripts\python.exe"
"%PY%" -c "import PySide6, playwright, aiohttp, aiofiles, bs4, lxml, PIL, openpyxl, fitz, requests, yt_dlp" >nul 2>nul
if errorlevel 1 (
  echo [INFO] Installing missing Python packages...
  "%PY%" -m pip install -r requirements.txt
  if errorlevel 1 exit /b 1
) else (
  echo [OK] Reusing the existing Python packages.
)
set "PLAYWRIGHT_BROWSERS_PATH=%CD%\playwright-browsers"
if not exist "%PLAYWRIGHT_BROWSERS_PATH%" mkdir "%PLAYWRIGHT_BROWSERS_PATH%"
dir /b "%PLAYWRIGHT_BROWSERS_PATH%\chromium-*" >nul 2>nul
if errorlevel 1 (
  "%PY%" -m playwright install chromium
  if errorlevel 1 echo [WARNING] Chromium install failed; JavaScript scanning may be unavailable.
) else (
  echo [OK] Reusing the existing Chromium browser.
)
exit /b 0
:after
echo.
echo Application closed. Press any key to return to the launcher.
pause >nul
goto :menu
:end
endlocal
exit /b 0
