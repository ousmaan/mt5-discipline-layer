@echo off
echo Starting PRIVATE Tailscale tunnel (tailnet only)...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tunnel.ps1" -Mode serve
echo.
pause
