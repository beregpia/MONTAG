@echo off
setlocal
powershell.exe -NoLogo -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0assistant.ps1"
if errorlevel 1 (
  echo.
  echo The assistant could not start. See the error above.
  pause
)
endlocal
