@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Downimg Suite - Manual Launcher

:menu
cls
echo ============================================================
echo   DOWNIMG SUITE - MANUAL LAUNCHER
echo ============================================================
echo   1. DownimgNext
echo   2. MediaHarvester
echo   3. Exit
echo.
choice /c 123 /n /m "Choose an application [1-3]: "
if errorlevel 3 goto :end
if errorlevel 2 goto :mediaharvester
if errorlevel 1 goto :downimgnext

:downimgnext
if exist "dist\DownimgNext\DownimgNext.exe" (
  start "" /wait "dist\DownimgNext\DownimgNext.exe"
  goto :after
)
echo [ERROR] Built DownimgNext was not found.
echo Run install_windows.bat first. This launcher does not install packages.
goto :after

:mediaharvester
if exist "dist\MediaHarvester\MediaHarvester.exe" (
  start "" /wait "dist\MediaHarvester\MediaHarvester.exe"
  goto :after
)
echo [ERROR] Built MediaHarvester was not found.
echo Run install_windows.bat first. This launcher does not install packages.
goto :after

:after
echo.
echo Application closed. Press any key to return to the menu.
pause >nul
goto :menu

:end
endlocal
exit /b 0
