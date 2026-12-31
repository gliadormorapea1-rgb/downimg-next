@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"
title Downimg Suite - Manual Install

echo ============================================================
echo   DOWNIMG SUITE - BUILD AND INSTALL
echo ============================================================
echo This script installs the two applications only.
echo It does NOT launch them, enable startup, or start background tasks.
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
  echo [ERROR] Python 3.11 x64 was not found.
  pause
  exit /b 1
)

call build_windows.bat
if errorlevel 1 (
  echo [ERROR] Build failed. Nothing was installed or launched.
  pause
  exit /b 1
)

if exist "dist\installer\DownimgSuite-Setup.exe" (
  echo.
  echo [OK] Starting the Windows installer. The apps will remain closed.
  start "" /wait "dist\installer\DownimgSuite-Setup.exe"
  if errorlevel 1 (
    echo [WARNING] Setup did not finish. Run this file manually:
    echo %CD%\dist\installer\DownimgSuite-Setup.exe
    pause
    exit /b 1
  )
) else (
  echo.
  echo [INFO] Inno Setup 6 is not installed. Installing portable app folders
  echo into your user profile without administrator rights.
  set "INSTALL_DIR=%LOCALAPPDATA%\Programs\Downimg Suite"
  if not exist "%LOCALAPPDATA%\Programs" mkdir "%LOCALAPPDATA%\Programs"
  if not exist "!INSTALL_DIR!" mkdir "!INSTALL_DIR!"
  robocopy "dist\DownimgNext" "!INSTALL_DIR!\DownimgNext" /E /COPY:DAT /R:2 /W:1
  if errorlevel 8 goto :copy_error
  robocopy "dist\MediaHarvester" "!INSTALL_DIR!\MediaHarvester" /E /COPY:DAT /R:2 /W:1
  if errorlevel 8 goto :copy_error
  set "START_MENU=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Downimg Suite"
  if not exist "!START_MENU!" mkdir "!START_MENU!"
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=(New-Object -ComObject WScript.Shell); $d=$s.CreateShortcut($env:APPDATA+'\Microsoft\Windows\Start Menu\Programs\Downimg Suite\DownimgNext.lnk'); $d.TargetPath=$env:LOCALAPPDATA+'\Programs\Downimg Suite\DownimgNext\DownimgNext.exe'; $d.WorkingDirectory=$env:LOCALAPPDATA+'\Programs\Downimg Suite\DownimgNext'; $d.Save(); $m=$s.CreateShortcut($env:APPDATA+'\Microsoft\Windows\Start Menu\Programs\Downimg Suite\MediaHarvester.lnk'); $m.TargetPath=$env:LOCALAPPDATA+'\Programs\Downimg Suite\MediaHarvester\MediaHarvester.exe'; $m.WorkingDirectory=$env:LOCALAPPDATA+'\Programs\Downimg Suite\MediaHarvester'; $m.Save()"
  if errorlevel 1 goto :copy_error
  echo.
  echo [SUCCESS] Both apps were installed for the current Windows user.
  echo Start Menu: Downimg Suite
  echo No desktop shortcuts or startup entries were created.
)
echo.
echo Installation finished. Both applications are still closed.
echo Launch either app manually from the Start Menu when you choose.
pause
exit /b 0

:copy_error
echo [ERROR] Portable installation failed. Check disk space and permissions.
pause
exit /b 1
