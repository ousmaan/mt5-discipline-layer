#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
PY=python3
[ -x .venv/bin/python ] && PY=.venv/bin/python
"$PY" -m signal_tunnel status
"$PY" -m signal_tunnel risk-state
curl -s -o /dev/null -w 'root: %{http_code}\n' http://127.0.0.1:8787/ || true
