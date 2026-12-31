@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Universal Website Image ^& Caption Crawler

echo ============================================================
echo   Universal Website Image ^& Caption Crawler - RUN
echo ============================================================
echo Working directory: "%CD%"
echo.

if not exist "main.py" (
    echo [ERROR] main.py was not found. Extract the complete project folder first.
    pause
    exit /b 1
)

where python >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python was not found in PATH.
    echo Install Python 3.10+ and enable "Add Python to PATH".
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
    echo [1/3] Creating virtual environment...
    python -m venv .venv
    if errorlevel 1 (
        echo [ERROR] Could not create the virtual environment.
        pause
        exit /b 1
    )
)

set "PY=.venv\Scripts\python.exe"

echo [2/3] Installing/verifying dependencies...
"%PY%" -m pip install -r requirements.txt
if errorlevel 1 (
    echo [ERROR] Dependency installation failed.
    pause
    exit /b 1
)

echo [3/3] Checking Playwright Chromium...
"%PY%" -m playwright install chromium
if errorlevel 1 (
    echo [WARNING] Chromium could not be installed.
    echo The app will still launch; JavaScript-rendered pages may use HTTP fallback.
)

echo.
echo Launching desktop application...
"%PY%" main.py
set "APP_EXIT=%ERRORLEVEL%"

if not "%APP_EXIT%"=="0" (
    echo.
    echo [ERROR] The application exited with code %APP_EXIT%.
)
echo.
pause
exit /b %APP_EXIT%
