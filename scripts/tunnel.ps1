param(
  [ValidateSet('serve', 'funnel', 'off', 'cloudflare')]
  [string]$Mode = 'serve'
)

$ErrorActionPreference = 'Stop'
$ts = 'C:\Program Files\Tailscale\tailscale.exe'
if (-not (Test-Path $ts)) { $cmd = Get-Command tailscale -ErrorAction SilentlyContinue; if ($cmd) { $ts = $cmd.Source } }
if (-not (Test-Path $ts)) { throw 'Tailscale not found. Install from https://tailscale.com/download' }

switch ($Mode) {
  'serve' {
    & $ts serve --bg 8787
    Write-Host 'Private Tailscale URL active: https://<your-machine>.<tailnet>.ts.net/' -ForegroundColor Green
    Write-Host 'Reachable only on your tailnet. Use scripts\tunnel-off.bat to stop.' -ForegroundColor Yellow
  }
  'funnel' {
    Write-Warning 'PUBLIC access. Make sure config.yaml has a long random token before continuing.'
    $confirm = Read-Host 'Type PUBLIC to continue'
    if ($confirm -ne 'PUBLIC') { Write-Host 'Cancelled.'; exit 1 }
    & $ts funnel --bg 8787
    Write-Host 'Public Funnel active. Check the URL with: tailscale funnel status' -ForegroundColor Green
  }
  'off' {
    & $ts funnel reset 2>$null
    & $ts serve reset 2>$null
    Write-Host 'Tunnel config removed. Localhost still works.' -ForegroundColor Green
  }
  'cloudflare' {
    $cf = Get-Command cloudflared -ErrorAction SilentlyContinue
    if (-not $cf) { throw 'cloudflared not found. Install it, or use the Tailscale option.' }
    Write-Host 'Starting a quick Cloudflare tunnel in this window. URL changes on restart.'
    & $cf.Source tunnel --url http://127.0.0.1:8787
  }
}
