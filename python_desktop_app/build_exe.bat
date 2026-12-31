@echo off
setlocal
cd /d "%~dp0"
echo build_exe.bat is now the compatibility alias for the combined suite builder.
call build_windows.bat
exit /b %ERRORLEVEL%
