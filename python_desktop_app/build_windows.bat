@echo off
setlocal EnableExtensions
cd /d "%~dp0"

where py >nul 2>nul
if errorlevel 1 (
  echo Python launcher "py" was not found. Install Python 3.11+ first.
  exit /b 1
)

py -3 -m venv .venv
if errorlevel 1 exit /b 1
call .venv\Scripts\activate.bat
if errorlevel 1 exit /b 1

python -m pip install --upgrade pip
if errorlevel 1 exit /b 1
python -m pip install -r requirements.txt
if errorlevel 1 exit /b 1

rem Keep Playwright Chromium beside the packaged runtime so the app can render JS pages.
set PLAYWRIGHT_BROWSERS_PATH=0
python -m playwright install chromium
if errorlevel 1 (
  echo Chromium installation failed. The app can still use HTTP mode if JS rendering is disabled.
  exit /b 1
)

python -m PyInstaller --noconfirm --clean --windowed --onedir ^
  --name DownimgNext ^
  --collect-all PySide6 ^
  --collect-all playwright ^
  --collect-all PIL ^
  main.py
if errorlevel 1 exit /b 1

echo.
echo Build finished: %CD%\dist\DownimgNext\DownimgNext.exe
echo This is an onedir package. Distribute the complete DownimgNext folder, not the EXE alone.
endlocal
