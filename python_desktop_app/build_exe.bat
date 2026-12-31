@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Build Windows Executable - Universal Website Image ^& Caption Crawler

echo ============================================================
echo   Universal Website Image ^& Caption Crawler - BUILD
echo ============================================================
echo Working directory: "%CD%"
echo.

if not exist "main.py" (
    echo [ERROR] main.py was not found. Run this file from the extracted project folder.
    pause
    exit /b 1
)

where python >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python was not found in PATH. Install Python 3.10+ and enable Add Python to PATH.
    pause
    exit /b 1
)

python -c "import sys; raise SystemExit(0 if sys.version_info >= (3,10) else 1)"
if errorlevel 1 (
    echo [ERROR] Python 3.10 or newer is required.
    pause
    exit /b 1
)

if not exist ".venv\Scripts\python.exe" (
    echo [1/5] Creating virtual environment...
    python -m venv .venv
    if errorlevel 1 goto :error
)

set "PY=.venv\Scripts\python.exe"

echo [2/5] Updating pip...
"%PY%" -m pip install --upgrade pip
if errorlevel 1 goto :error

echo [3/5] Installing project dependencies...
"%PY%" -m pip install -r requirements.txt
if errorlevel 1 goto :error

echo [4/5] Installing Playwright Chromium...
"%PY%" -m playwright install chromium
if errorlevel 1 (
    echo [WARNING] Chromium installation failed. The application can open, but JavaScript-rendered crawling may not work until Chromium is installed.
)

echo [5/5] Building standalone application folder...
if exist "build" rmdir /s /q "build"
if exist "dist\UniversalImageCrawler" rmdir /s /q "dist\UniversalImageCrawler"

"%PY%" -m PyInstaller --noconfirm --clean --windowed --onedir ^
  --name "UniversalImageCrawler" ^
  --collect-all PySide6 ^
  --collect-all playwright ^
  --collect-all aiohttp ^
  --collect-all PIL ^
  --hidden-import "PySide6.QtCore" ^
  --hidden-import "PySide6.QtGui" ^
  --hidden-import "PySide6.QtWidgets" ^
  --hidden-import "playwright.async_api" ^
  --hidden-import "crawler.engine" ^
  --hidden-import "downloader.image_downloader" ^
  --hidden-import "database.db" ^
  --hidden-import "extractors.image_extractor" ^
  --hidden-import "extractors.caption_extractor" ^
  --hidden-import "exporters.excel_exporter" ^
  --hidden-import "utils.config" ^
  --hidden-import "utils.security" ^
  main.py

if errorlevel 1 goto :error

if not exist "dist\UniversalImageCrawler\UniversalImageCrawler.exe" (
    echo [ERROR] Build command finished but the EXE was not found.
    goto :error
)

echo.
echo [SUCCESS] Build completed.
echo EXE: "%CD%\dist\UniversalImageCrawler\UniversalImageCrawler.exe"
echo.
echo NOTE: Playwright Chromium is installed separately on this PC.
echo For another PC, run the Playwright Chromium installer there too,
echo or use run_windows.bat to run from Python instead.
pause
exit /b 0

:error
echo.
echo [ERROR] Build failed. Review the error shown above.
pause
exit /b 1
