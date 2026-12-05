$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$venvPy = Join-Path $root '.venv\Scripts\python.exe'
$py = if (Test-Path $venvPy) { $venvPy } else { 'python' }

Write-Host '== Processes ==' -ForegroundColor Cyan
Get-CimInstance Win32_Process -Filter "Name='python.exe'" |
  Where-Object { $_.CommandLine -like '*signal_tunnel*' } |
  Select-Object ProcessId, CommandLine | Format-Table -AutoSize

Write-Host '== Queue ==' -ForegroundColor Cyan
& $py -m signal_tunnel status
& $py -m signal_tunnel risk-state

Write-Host '== Local HTTP ==' -ForegroundColor Cyan
try {
  $r = Invoke-WebRequest -Uri 'http://127.0.0.1:8787/' -UseBasicParsing -TimeoutSec 5
  Write-Host "root: $($r.StatusCode)"
} catch { Write-Host "root: unreachable ($($_.Exception.Message))" -ForegroundColor Red }

Write-Host '== Tunnel ==' -ForegroundColor Cyan
$ts = 'C:\Program Files\Tailscale\tailscale.exe'
if (Test-Path $ts) { & $ts funnel status } else { Write-Host 'Tailscale not found on PATH.' }
