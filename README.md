# Signal//Tunnel

**Manual signals in one place. Risk checks in the middle. MT5 execution somewhere else.**

Signal//Tunnel is a small, self-hosted bridge that lets a trader send orders from
a phone/browser (Country A) to a MetaTrader 5 terminal on another machine
(Country B). Every signal goes through a durable queue and a composable risk
engine before it reaches the broker. The web terminal is a mobile-first PWA that
looks and feels like MT5.

> **This is infrastructure, not a signal service.** It does not predict markets
> and it does not guarantee prop-firm compliance. You own every order it places.

---

## Highlights

- **Localhost by default** — `http://127.0.0.1:8787/`. Nothing leaves your PC
  until you explicitly enable a tunnel.
- **Optional remote access** — private Tailscale URL (recommended), public
  Tailscale Funnel, or a Cloudflare tunnel. One script each, nothing automatic.
- **Durable queue** — SQLite WAL, lease-based claiming, retry with backoff and
  dead-letter. A restart does not lose a signal.
- **Risk engine** — per-trade risk, volume, exposure, concurrency, daily loss,
  drawdown, R:R, cooldowns, symbol allow-list, kill switch. Each decision is
  recorded in a hash-chained audit log.
- **Official MT5 Python API** — real orders against the terminal you are logged
  into. `dry_run` mode rehearses everything without sending.
- **Modern terminal UI** — live balance/equity/positions, chart trading, SL/TP
  dragging with policy clamps, drawings (horizontal, vertical, rectangle),
  pending orders, history and risk status.
- **No cloud account required** — just Python, MT5 and (optionally) Tailscale.

---

## Architecture (30-second version)

```
 Country A (phone / second PC)
   browser → PWA terminal ──token──┐
                                   │ HTTPS (optional tunnel)
 Country B (this machine)          ▼
   FastAPI ingest ─→ SQLite queue ─→ worker ─→ risk engine ─→ MT5 Python API
        │                                                        │
        └────────────── snapshot / account / history ◀────────────┘
```

The API and worker are separate processes so you can restart either one
independently. Multiple workers are safe (lease-based claiming).

---

## Quick start (Windows)

**Prerequisites:** Python 3.11+, MetaTrader 5 installed and logged in, and the
MT5 terminal's **Algo Trading** enabled.

```powershell
# 1. From the repo root, double-click (or run in PowerShell):
.\scripts\setup.bat

# 2. Start API + worker (hidden windows):
.\scripts\start.bat

# 3. Open the terminal on THIS PC:
#    http://127.0.0.1:8787/
```

`setup.bat` creates `.venv`, installs dependencies, copies
`config/config.example.yaml` → `config/config.yaml` and generates a random
ingest token. Edit `config/config.yaml` to match **your** account rules.

### First run: rehearse before going live

In `config/config.yaml`, set `mode: dry_run` (or `ST_MODE=dry_run` in `.env`).
The worker still reads the account and runs every risk check, but only logs the
order it would send. Switch to `mode: live` when you are confident.

### Connecting from another device

Localhost is not reachable from your phone. Choose one:

```powershell
.\scripts\tunnel-on.bat          # PRIVATE: Tailscale Serve, tailnet only (recommended)
.\scripts\tunnel-public.bat      # PUBLIC:  Tailscale Funnel, anyone with the URL
.\scripts\tunnel-cloudflare.bat  # PUBLIC:  quick Cloudflare URL (changes on restart)
```

Then open the printed URL with `?token=<your-token>` once; the terminal stores
the token in that browser. **Treat the tokenised URL as a password** — don't
paste it into chats or screenshots.

Full comparison: [docs/TUNNELS.md](docs/TUNNELS.md).

---

## Day-to-day commands

| Action | Windows | Unix/macOS |
| --- | --- | --- |
| Setup once | `scripts\setup.bat` | `./scripts/setup.sh` |
| Start API + worker | `scripts\start.bat` | `./scripts/start.sh` |
| Stop them | `scripts\stop.bat` | `./scripts/stop.sh` |
| Status / queue / risk state | `scripts\status.bat` | `./scripts/status.sh` |
| Private tunnel on/off | `scripts\tunnel-on.bat` / `tunnel-off.bat` | `./scripts/tunnel.sh serve` / `off` |
| Public tunnel | `scripts\tunnel-public.bat` | `./scripts/tunnel.sh funnel` |
| Run tests | `python -m pytest` | `python -m pytest` |
| Rebuild UI | `cd front-end\mt5-UI && npm ci && npm run build` | same |

A prebuilt UI is included in `front-end/mt5-UI/dist`, so Node is **not** needed
just to use the app.

---

## What you can do in the terminal

- Market Buy/Sell with auto SL (max risk) and TP (min 1:1.5), or manual levels.
- USD ↔ Price entry for SL/TP, lot sizing, live margin estimate.
- Pending orders (Buy/Sell Limit/Stop) with draggable entry/SL/TP lines.
- Open positions: tap the entry line to arm SL/TP drag handles; drags are
  clamped to the same risk policy as manual orders.
- Charts: 3m/5m/15m/1h/4h/1d, crosshair OHLC, bar-close countdown, bid/ask
  guides (ask line hideable in settings), EMA20, jump-to-live button.
- Drawings: horizontal line, vertical line, translucent rectangle.
- Live account snapshot, positions, deals and risk status.

---

## Configuration in 60 seconds

`config/config.yaml` (gitignored) holds everything. Key knobs:

| Section | What to change |
| --- | --- |
| `api.ingest_token` | Random secret; required before remote access |
| `api.host` / `api.port` | Defaults `127.0.0.1:8787`; use `0.0.0.0` only behind a tunnel/firewall |
| `mode` | `live` or `dry_run` |
| `risk.account_initial_balance` | **Your** starting balance |
| `risk.max_daily_drawdown_*`, `max_total_drawdown_*` | **Your** firm's DLL/MLL rules |
| `risk.max_risk_per_trade_usd`, `min_rr`, `max_lots_per_trade` | Your discipline gates |
| `risk.allowed_symbols` | Symbols your account may trade |

The frontend mirrors a conservative set of gates (`src/lib/risk.ts`). If you
change them in config, change the UI constants too so the buttons agree with the
backend. Details: [docs/RISK-CONFIG.md](docs/RISK-CONFIG.md).

---

## Repository map

```
signal_tunnel/            Python API, worker, risk engine, MT5 backend
front-end/mt5-UI/         React/PWA terminal (source + prebuilt dist)
tests/                    pytest suite (FakeBackend, no MT5 needed)
config/config.example.yaml  sanitised template (copy → config.yaml)
scripts/                  one-click setup / start / stop / status / tunnel
docs/                     setup, usage, management, tunnels, risk, architecture, plan
.github/                  CI, issue templates, PR template
```

---

## Documentation

1. [Setup guide](docs/SETUP.md)
2. [Usage guide](docs/USAGE.md)
3. [Management & operations](docs/MANAGEMENT.md)
4. [Remote access / tunnels](docs/TUNNELS.md)
5. [Risk configuration](docs/RISK-CONFIG.md)
6. [Architecture](docs/ARCHITECTURE.md)
7. [Project plan & roadmap](docs/PLAN.md)

Security notes: [SECURITY.md](SECURITY.md). Contributing: [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Requirements & limits

- Execution requires **Windows + MetaTrader 5** (the `MetaTrader5` Python package
  is Windows-only). The API, queue, risk engine and tests are portable.
- Python 3.11+; Node 20+ only if you want to rebuild the UI.
- MetaTrader5 must be logged in with Algo Trading enabled.

## License

[MIT](LICENSE). No warranties. Trading involves risk — start in `dry_run`.
