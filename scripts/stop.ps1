$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$procs = @(Get-CimInstance Win32_Process -Filter "Name='python.exe'" |
  Where-Object { $_.CommandLine -like '*signal_tunnel serve*' -or $_.CommandLine -like '*signal_tunnel worker*' })

if ($procs.Count -eq 0) { Write-Host 'Nothing to stop.' -ForegroundColor Yellow; exit 0 }

foreach ($p in $procs) {
  Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
  Write-Host "Stopped PID $($p.ProcessId): $($p.CommandLine)" -ForegroundColor Green
}
Write-Host 'API and worker stopped. Tunnel config was not changed.' -ForegroundColor Yellow
Write-Host 'If you enabled a tunnel, also run scripts\tunnel-off.bat'
