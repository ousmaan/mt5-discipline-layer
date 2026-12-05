@echo off
echo Quick Cloudflare tunnel (URL changes on every restart).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tunnel.ps1" -Mode cloudflare
pause
