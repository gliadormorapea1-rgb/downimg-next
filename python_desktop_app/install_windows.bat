@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Downimg Suite - Build and Install

echo ============================================================
echo   DOWNIMG SUITE - BUILD AND INSTALL
echo ============================================================
echo This will build DownimgNext and MediaHarvester for Windows.
echo It may take several minutes on the first run.
echo.

where py >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Python Launcher was not found.
  echo Install Python 3.11 x64 and enable "Add Python to PATH".
  pause
  exit /b 1
)

py -3.11 --version >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Python 3.11 was not found.
  echo Install Python 3.11 x64, then run this file again.
  pause
  exit /b 1
)

call build_windows.bat
if errorlevel 1 (
  echo [ERROR] Build failed. See the message above.
  pause
  exit /b 1
)

if exist "dist\installer\DownimgSuite-Setup.exe" (
  echo.
  echo [OK] Starting the combined Windows installer...
  start "" /wait "dist\installer\DownimgSuite-Setup.exe"
  if errorlevel 1 (
    echo [WARNING] Installer did not complete. You can run it manually from:
    echo %CD%\dist\installer\DownimgSuite-Setup.exe
  )
) else (
  echo.
  echo [INFO] Inno Setup 6 was not found, so no Setup EXE was generated.
  echo The portable applications are ready in:
  echo %CD%\dist\DownimgNext
  echo %CD%\dist\MediaHarvester
  echo.
  echo Starting MediaHarvester now...
  if exist "dist\MediaHarvester\MediaHarvester.exe" (
    start "" "dist\MediaHarvester\MediaHarvester.exe"
  ) else (
    echo [ERROR] MediaHarvester.exe was not found.
  )
)
echo.
echo Finished.
pause
endlocal
