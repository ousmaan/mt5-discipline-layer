@echo off
echo WARNING: this exposes the terminal to the PUBLIC internet.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tunnel.ps1" -Mode funnel
echo.
pause
