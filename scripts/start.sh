#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
PY=python3
[ -x .venv/bin/python ] && PY=.venv/bin/python
nohup "$PY" -m signal_tunnel serve > logs/api.out 2>&1 &
echo $! > logs/api.pid
nohup "$PY" -m signal_tunnel worker > logs/worker.out 2>&1 &
echo $! > logs/worker.pid
echo 'Started API and worker. Open http://127.0.0.1:8787/'
