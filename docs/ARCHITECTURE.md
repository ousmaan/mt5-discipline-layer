# Architecture

```
┌──────────────────── Country A ────────────────────┐
│  Phone / laptop browser (PWA)                     │
│  React terminal — quotes, charts, orders, risk    │
└──────────────────────┬────────────────────────────┘
                       │ HTTPS + Bearer token
              (optional tunnel, localhost by default)
┌──────────────────────▼────────────────────────────┐
│  Country B — FastAPI ingest API                   │
│  POST /v1/orders, /v1/signals, snapshots, tokens  │
│  serves React dist at / and legacy UI at /terminal│
└──────────────────────┬────────────────────────────┘
                       │ SQLite WAL queue
┌──────────────────────▼────────────────────────────┐
│  Worker (lease-based claim)                       │
│  snapshot → risk engine → execution → audit       │
└──────────────────────┬────────────────────────────┘
                       │ ExecutionBackend protocol
┌──────────────────────▼────────────────────────────┐
│  MetaTrader5 Python API → local MT5 terminal      │
└───────────────────────────────────────────────────┘
```

## Modules

| Path | Responsibility |
| --- | --- |
| `signal_tunnel/api/app.py` | FastAPI routes, auth, static mounts, redirects |
| `signal_tunnel/domain/` | Signal/order/account models and contract validation |
| `signal_tunnel/storage/` | SQLite schema, queue, leases, audit, heartbeats |
| `signal_tunnel/worker/loop.py` | Claim → snapshot → risk → execute → record |
| `signal_tunnel/risk/` | Composable rules; allow / reject / cap; discipline state |
| `signal_tunnel/execution/` | MT5 backend + dry-run backend |
| `signal_tunnel/config.py` | YAML + `ST_*` env overrides |
| `signal_tunnel/cli.py` | `serve`, `worker`, `check`, `status`, `send`, `close`, `risk-state`, `verify-audit` |
| `front-end/mt5-UI/src/` | React/PWA terminal, chart, drawings, order sheets |
| `front-end/mt5-UI/dist/` | Prebuilt bundle served by the API |

## Design choices

- **Durable queue** — a signal is written before acknowledgement. Leases (60 s)
  allow recovery from worker crashes; `max_attempts` and backoff bound retries.
- **Reconcile before retry** — a possibly-filled order is checked against MT5
  before resending, preventing duplicates.
- **Single risk source** — backend rules are authoritative; the UI mirrors them
  only to disable controls early.
- **Audit chain** — hash-chained events give tamper-evident history.
- **Snapshot publishing** — the worker pushes account/positions/deals/risk state
  every few seconds; the UI polls rather than hammering MT5.
- **Broker clock** — chart countdown uses the freshest quote time from the
  backend, not the visiting device's clock.
- **Localhost-first** — no tunnel is configured by default; remote access is a
  separate, explicit script.

## Extension points

- Add a broker by implementing the `ExecutionBackend` protocol and injecting it
  in `cli.make_backend()`.
- Add risk rules in `signal_tunnel/risk/` and tests in `tests/test_risk.py`.
- Add UI tools via `lightweight-charts-drawing` kinds in `DRAW_TOOLS`.
- Add transports without touching the queue/risk layers.

## Non-goals

- Market prediction or signal generation.
- Multi-account orchestration (single MT5 terminal per installation today).
- Cloud hosting / SaaS. This is self-hosted by design.
