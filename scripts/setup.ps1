$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host '== MT5 Discipline Layer setup ==' -ForegroundColor Cyan

$python = Get-Command python -ErrorAction SilentlyContinue
if (-not $python) { throw 'Python 3.11+ is required. Install from https://python.org and re-run.' }
$version = & python -c 'import sys; print("%d.%d" % sys.version_info[:2])'
if ([version]$version -lt [version]'3.11') { throw "Python 3.11+ required (found $version)." }
Write-Host "Python $version OK"

if (-not (Test-Path '.venv\Scripts\python.exe')) {
  Write-Host 'Creating .venv ...'
  python -m venv .venv
}
$venvPy = Join-Path $root '.venv\Scripts\python.exe'
& $venvPy -m pip install --upgrade pip
& $venvPy -m pip install -e '.'

if (-not (Test-Path 'config\config.yaml')) {
  Copy-Item 'config\config.example.yaml' 'config\config.yaml'
  Write-Host 'Created config\config.yaml from the example.' -ForegroundColor Green
}

$path = Join-Path $root 'config\config.yaml'
$text = [System.IO.File]::ReadAllText($path)
if ($text -like '*change-me-to-a-long-random-string*') {
  $token = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
  $text = $text.Replace('change-me-to-a-long-random-string', $token)
  $utf8 = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($path, $text, $utf8)
  Write-Host "Generated ingest token: $token" -ForegroundColor Green
  Write-Host 'Use this token in the terminal connection settings and in the one-tap URL.' -ForegroundColor Yellow
} else {
  Write-Host 'Existing ingest token kept.'
}

if (-not (Test-Path 'front-end\mt5-UI\dist\index.html')) {
  Write-Warning 'Prebuilt terminal dist is missing. Run npm ci && npm run build in front-end\mt5-UI.'
}

Write-Host ''
Write-Host 'Next:' -ForegroundColor Cyan
Write-Host '  1. (Optional) edit config\config.yaml — drawdown, risk gates, symbols.'
Write-Host '  2. Run scripts\start.bat'
Write-Host '  3. Open http://127.0.0.1:8787/ on this PC.'
Write-Host '  4. First run: set ST_MODE=dry_run in .env to rehearse without sending orders.'
