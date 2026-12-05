$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$venvPy = Join-Path $root '.venv\Scripts\python.exe'
$py = if (Test-Path $venvPy) { $venvPy } else { 'python' }

$running = @(Get-CimInstance Win32_Process -Filter "Name='python.exe'" |
  Where-Object { $_.CommandLine -like '*signal_tunnel serve*' -or $_.CommandLine -like '*signal_tunnel worker*' })
if ($running.Count -gt 0) {
  Write-Host "Already running: $($running.Count) process(es). Use scripts\stop.bat first, or status.bat to inspect." -ForegroundColor Yellow
  exit 0
}

foreach ($component in @('serve', 'worker')) {
  Start-Process -FilePath $py -ArgumentList @('-m', 'signal_tunnel', $component) -WorkingDirectory $root -WindowStyle Hidden
  Write-Host "Started $component" -ForegroundColor Green
}

Write-Host ''
Write-Host 'Localhost UI:  http://127.0.0.1:8787/' -ForegroundColor Cyan
Write-Host 'Legacy UI:     http://127.0.0.1:8787/terminal'
Write-Host 'API docs:      http://127.0.0.1:8787/docs'
Write-Host 'Stop:          scripts\stop.bat'
Write-Host 'Remote access: scripts\tunnel-on.bat (private) or tunnel-public.bat (public)'
