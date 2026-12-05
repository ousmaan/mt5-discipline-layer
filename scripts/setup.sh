#!/usr/bin/env bash
# Unix setup. NOTE: MT5 execution requires Windows; use this for tests / API study.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 --version
python3 -m venv .venv
. .venv/bin/activate
python -m pip install --upgrade pip
# On non-Windows, skip MetaTrader5 (not available) — tests use FakeBackend.
python - <<'PY'
import pathlib, sys
p = pathlib.Path('pyproject.toml')
t = p.read_text()
if sys.platform != 'win32':
    t = t.replace('  "MetaTrader5>=5.0",\n', '')
    pathlib.Path('pyproject.windows.toml').write_text(p.read_text())
    p.write_text(t)
PY
python -m pip install -e ".[dev]"
[ -f config/config.yaml ] || cp config/config.example.yaml config/config.yaml
python - <<'PY'
import pathlib, secrets
p = pathlib.Path('config/config.yaml')
t = p.read_text()
if 'change-me-to-a-long-random-string' in t:
    t = t.replace('change-me-to-a-long-random-string', secrets.token_hex(24))
    p.write_text(t)
    print('Generated ingest token (see config/config.yaml).')
PY
echo 'Next: ./scripts/start.sh  then open http://127.0.0.1:8787/'
