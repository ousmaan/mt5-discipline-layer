# Management & operations

## Processes

Two long-running processes do the work:

| Process | Role |
| --- | --- |
| `python -m signal_tunnel serve` | FastAPI ingest API + web terminal on port 8787 |
| `python -m signal_tunnel worker` | Claims queued signals, runs risk, executes, publishes snapshots |

`scripts\start.bat` starts both hidden; `scripts\stop.bat` stops only these two
(by command line match). Other Python programs on the machine are untouched.

## Health checks

```powershell
.\scripts\status.bat
python -m signal_tunnel status       # queue summary, worker heartbeats, recent signals
python -m signal_tunnel risk-state   # effective policy + streak state
curl http://127.0.0.1:8787/v1/health -H "Authorization: Bearer <token>"
```

Health reports `mode`, `worker_count`, `last_worker_seen`. A stale heartbeat
means the worker is down; queued signals stay durable and are claimed when it
returns (leases expire).

## Logs

- `logs\signal-tunnel.log` — structured application log (rotating).
- Audit chain: `python -m signal_tunnel verify-audit`.
- Every stage writes an event: `ingest → worker → risk → execution`.

## Data / backup

`data\signals.db` (SQLite WAL) holds queue state, signals, decisions, heartbeats
and audit. Stop both processes before copying it:

```powershell
.\scripts\stop.bat
Copy-Item data\signals.db data\backup-YYYYMMDD.db
.\scripts\start.bat
```

Never commit `data/` — it contains real trading history and tokens in payloads.

## Upgrades

```powershell
.\scripts\stop.bat
git pull
.\.venv\Scripts\python.exe -m pip install -e .
cd front-end\mt5-UI && npm ci && npm run build && cd ..\..
.\scripts\start.bat
python -m pytest
```

If the UI bundle was replaced by a release, no Node step is needed.

## Multiple workers

Run extra workers with distinct IDs for redundancy:

```powershell
python -m signal_tunnel worker --worker-id worker-2
```

`BEGIN IMMEDIATE` + leases prevent double execution. Usually one is enough.

## Recovery scenarios

| Scenario | Action |
| --- | --- |
| Worker died mid-order | Lease expires; another worker reconciles with MT5 before retrying, so no duplicate fill |
| API died | Restart `serve`; queued signals survive in SQLite |
| Bad config | Set `mode: dry_run`, restart, test, then restore |
| Lockout after losses | Risk state records streaks; inspect `risk-state`, wait out cooldown or reset only after reviewing rules |
| Token leaked | Edit `api.ingest_token`, restart `serve`, update devices |

## Daily / weekly checklist

- Daily: `status.bat`, confirm worker heartbeat, glance at risk state.
- Weekly: verify audit chain, review rejected signals, back up SQLite.
- After any config change: dry-run a signal.
- After any frontend change: rebuild `dist` and re-test token bootstrap.

## Uninstall / stop for a while

```powershell
.\scripts\tunnel-off.bat
.\scripts\stop.bat
```

Config, queue and logs stay on disk; `start.bat` resumes where you left off.
