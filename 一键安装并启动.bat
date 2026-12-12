@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup_and_start.ps1"
if errorlevel 1 (
  echo.
  pause
)
