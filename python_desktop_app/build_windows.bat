@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Downimg Suite - Windows Builder

echo ============================================================
echo   DOWNIMG SUITE - BUILD BOTH DESKTOP APPLICATIONS
echo ============================================================

REM Never delete a running application's files during a rebuild.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$p=Get-Process -Name DownimgNext,MediaHarvester -ErrorAction SilentlyContinue; if($p){$p | Select-Object ProcessName,Id | Format-Table -AutoSize; exit 2}else{exit 0}" >nul
if errorlevel 1 (
  echo [ERROR] Close DownimgNext and MediaHarvester before building.
  echo No running process was terminated automatically.
  exit /b 1
)

where py >nul 2>nul
if errorlevel 1 (echo [ERROR] Install Python 3.11 x64 and enable the Python Launcher.& exit /b 1)
if not exist ".venv\Scripts\python.exe" py -3.11 -m venv .venv
if errorlevel 1 goto :error
set "PY=%CD%\.venv\Scripts\python.exe"

echo [1/7] Checking the existing Python environment...
"%PY%" -c "import PySide6, playwright, aiohttp, aiofiles, bs4, lxml, PIL, openpyxl, fitz, requests, yt_dlp" >nul 2>nul
if errorlevel 1 (
  echo [INFO] Required build packages are missing; installing requirements.
  "%PY%" -m pip install -r requirements.txt
  if errorlevel 1 goto :error
) else (
  echo [OK] Required packages already exist.
)

echo [2/7] Checking Playwright Chromium cache...
set "PLAYWRIGHT_BROWSERS_PATH=%CD%\playwright-browsers"
if not exist "%PLAYWRIGHT_BROWSERS_PATH%" mkdir "%PLAYWRIGHT_BROWSERS_PATH%"
dir /b "%PLAYWRIGHT_BROWSERS_PATH%\chromium-*" >nul 2>nul
if errorlevel 1 (
  "%PY%" -m playwright install chromium
  if errorlevel 1 goto :error
) else (
  echo [OK] Chromium is already installed.
)

echo [3/7] Preparing output folders...
if exist "dist\DownimgNext" rmdir /s /q "dist\DownimgNext"
if exist "dist\DownimgNext" (echo [ERROR] Cannot clear dist\DownimgNext. Check file permissions or antivirus.& goto :error)
if exist "dist\MediaHarvester" rmdir /s /q "dist\MediaHarvester"
if exist "dist\MediaHarvester" (echo [ERROR] Cannot clear dist\MediaHarvester. Check file permissions or antivirus.& goto :error)

echo [4/7] Building DownimgNext...
"%PY%" -m PyInstaller --noconfirm --windowed --onedir --name DownimgNext --distpath dist --workpath build\DownimgNext --collect-all playwright --collect-all aiohttp --collect-all PIL --collect-all openpyxl --collect-all certifi main.py
if errorlevel 1 goto :error

echo [5/7] Building MediaHarvester...
"%PY%" -m PyInstaller --noconfirm --windowed --onedir --name MediaHarvester --distpath dist --workpath build\MediaHarvester --collect-all playwright --collect-all fitz --collect-all yt_dlp --collect-all requests --collect-all certifi mediaharvester_main.py
if errorlevel 1 goto :error

echo [6/7] Bundling Chromium with both applications...
if exist "dist\DownimgNext\playwright-browsers" rmdir /s /q "dist\DownimgNext\playwright-browsers"
if exist "dist\MediaHarvester\playwright-browsers" rmdir /s /q "dist\MediaHarvester\playwright-browsers"
xcopy "%PLAYWRIGHT_BROWSERS_PATH%" "dist\DownimgNext\playwright-browsers\" /E /I /H /Y >nul
if errorlevel 1 goto :error
xcopy "%PLAYWRIGHT_BROWSERS_PATH%" "dist\MediaHarvester\playwright-browsers\" /E /I /H /Y >nul
if errorlevel 1 goto :error

echo [7/7] Building the installer when Inno Setup 6 is available...
set "ISCC="
if exist "%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe" set "ISCC=%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe"
if not defined ISCC if exist "%ProgramFiles%\Inno Setup 6\ISCC.exe" set "ISCC=%ProgramFiles%\Inno Setup 6\ISCC.exe"
if defined ISCC (
  "%ISCC%" "installer\DownimgSuite.iss"
  if errorlevel 1 goto :error
  echo [OK] Installer created: dist\installer\DownimgSuite-Setup.exe
) else (
  echo [INFO] Inno Setup 6 not found; portable folders are ready for manual installation.
)

echo.
echo [SUCCESS] Both applications have been built.
echo DownimgNext:    dist\DownimgNext\DownimgNext.exe
echo MediaHarvester: dist\MediaHarvester\MediaHarvester.exe
echo Nothing will be launched automatically.
exit /b 0

:error
echo.
echo [ERROR] Build failed. No application was launched.
exit /b 1
