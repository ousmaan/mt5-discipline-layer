# MT5 Discipline Layer

**Composable risk rules & discipline enforcement for MetaTrader 5.**

A self-hosted bridge that lets a trader send manual signals from a phone/browser
to a MetaTrader 5 terminal, with a full composable risk engine between. Every
signal passes through 25+ rules — daily loss, drawdown, max risk per trade, min
R:R, symbol allow-list, kill switch, cooldowns — before any order reaches the
broker. The web terminal is a mobile-first PWA that looks and feels like MT5.

![GitHub license](https://img.shields.io/badge/license-MIT-brightgreen.svg)
![GitHub repo size](https://img.shields.io/github/repo-size/ousmaan/mt5-discipline-layer)
![GitHub last commit](https://img.shields.io/github/last-commit/ousmaan/mt5-discipline-layer)
![GitHub Actions](https://github.com/ousmaan/mt5-discipline-layer/actions/workflows/tests.yml/badge.svg)

---

## Table of Contents

| Section | Description |
|---|---|
| [Quick Start](#quick-start) | Install, start, and connect in under 5 minutes |
| [Features](#features) | What the terminal can do |
| [Architecture](#architecture) | How the system works |
| [Risk Configuration](#risk-configuration) | 25+ composable rules |
| [Setup & Installation](#setup--installation) | Step-by-step guide |
| [Configuration](#configuration) | Customising rules and symbols |
| [Remote Access (Tunnels)](#remote-access-tunnels) | Tailscale, Funnel, Cloudflare |
| [Testing & Verification](#testing--verification) | Running the test suite |
| [Contributing](#contributing) | How to help |
| [License](#license) | MIT |

---

## Quick Start

### Prerequisites

- **Windows 10/11** (required for MT5 Python API execution)
- Python **3.11 or newer** from python.org
- MetaTrader 5 installed and logged in, **Algo Trading enabled**
- Optional: Node 20+ only if you plan to rebuild the UI

### Installation (Windows)

#### Option A — Build from source (recommended)

```powershell
# 1. Clone the repo
git clone https://github.com/ousmaan/mt5-discipline-layer.git
cd mt5-discipline-layer

# 2. One-click setup (creates venv, installs deps, copies config, generates token)
.\scripts\setup.bat

# 3. Start API + worker (hidden processes)
.\scripts\start.bat

# 4. Verify
.\scripts\status.bat

# 5. Open the terminal
#    http://127.0.0.1:8787/
```

#### Option B — Standalone Windows executable (one-click, no Python install needed)

A single `launch_windows.exe` bundles Python, the API server, worker, and the web UI
into one executable. It sets up everything automatically in `%APPDATA%\MT5 Discipline Layer\`.

```powershell
# 1. Build the executable (requires Python 3.11+, pip, and PyInstaller)
pip install pyinstaller
pyinstaller --onefile --console scripts/launch_windows.py `
    --add-data "config/config.example.yaml;config" `
    --add-data "front-end/mt5-UI/dist;front-end/mt5-UI/dist" `
    --collect-all signal_tunnel `
    --name launch_windows --clean

# 2. Run it — config is generated, server+worker start, browser opens
.\dist\launch_windows.exe

# 3. Stop when done
.\dist\launch_windows.exe --stop
#   (or press Ctrl+C in the running window)
```

**What happens on first run:** The exe generates a random ingest token, copies the React UI bundle,
starts the API server and MT5 worker in background threads, and opens `http://127.0.0.1:8787/`
in your default browser. Subsequent runs reuse the same config and data directory.

### First run: dry-run rehearsal

In `config/config.yaml`, set `mode: dry_run`. The worker still runs every risk
check but only logs the order it would send. Switch to `mode: live` when confident.

### Connecting from another device

```powershell
# Private (recommended): tailnet only
.\scripts\tunnel-on.bat

# Public: anyone with the URL (requires a long random token)
.\scripts\tunnel-public.bat   # type PUBLIC to confirm
```

Then open the printed URL with `?token=<your-token>` once. The terminal stores
the token in that browser. **Treat the tokenised URL as a password.**

---

## Features

| Feature | Description |
|---|---|
| **Localhost by default** | API binds `127.0.0.1:8787`; nothing leaves your PC until you enable a tunnel |
| **Composable risk engine** | 25+ rules: daily loss, total drawdown, per-trade risk, min R:R, max lots, symbol allow-list, kill switch, cooldowns, discipline multiplier disabled |
| **Official MT5 Python API** | Real orders against your logged-in terminal; `dry_run` rehearses without sending |
| **Modern terminal UI** | Mobile-first PWA: live balance/equity/positions, chart trading, SL/TP dragging, drawings |
| **No cloud account required** | Just Python, MT5, and optionally Tailscale |
| **Durable queue** | SQLite WAL, lease-based claiming, retry with backoff, dead-letter |
| **Audit chain** | Hash-chained events give tamper-evident history |
| **Snapshot publishing** | Worker pushes account/positions/deals/risk state every few seconds |
| **Bar-close countdown** | Uses broker-local clock (`snap.serverTime`) |
| **Chart timeframes** | 3m / 5m / 15m / 1h / 4h / 1d |
| **Crosshair OHLC** | Legend follows bar under cursor, reverts to newest on leave |
| **Symbol picker** | Click symbol+▾ → bottom sheet with live bids, daily change |
| **SL/TP USD ↔ Price** | `USD | PRICE` toggle; stored value always price |
| **Auto-level enforcement** | Dragging SL/TP clamped to risk policy; release re-validated |
| **Drawings** | Horizontal line, vertical line, translucent rectangle (15% white fill) |
| **Bid/ask guide lines** | Low-opacity dotted guides; hideable ask line in settings |
| **PWA installable** | Add to home screen; 192/512 PNG icons, manifest |
| **Refresh App button** | Forces cache-busting navigation (useful in installed PWAs) |

---

## Architecture

```text
 Country A (phone / laptop browser)
   browser → PWA terminal ──token──┐
                                   │ HTTPS (optional tunnel)
 Country B (this machine)          ▼
   FastAPI ingest ─→ SQLite queue ─→ worker ─→ risk engine ─→ MT5 Python API
        │                                                        │
        └────────────── snapshot / account / history ◀────────────┘
```

- **API** — FastAPI serving React dist at `/`, legacy UI at `/token`, `/terminal`
- **Queue** — SQLite WAL with lease-based claiming; 60s lease expiry for crash recovery
- **Worker** — Claims queued signals, runs snapshot → risk → execute → record
- **MT5 backend** — Official `MetaTrader5` Python API; `ExecutionBackend` protocol

### Design choices

- Durable queue: signal written before acknowledgement; restart does not lose a signal.
- Reconcile before retry: possibly-filled order checked against MT5 before resending.
- Single risk source: backend rules are authoritative; UI mirrors them only to disable controls early.
- Audit chain: hash-chained events give tamper-evident history.
- Snapshot publishing: worker pushes account state every few seconds; UI polls rather than hammers MT5.
- Broker clock: chart countdown uses the freshest quote time from the backend.
- Localhost-first: no tunnel configured by default; remote access is a separate, explicit script.

---

## Risk Configuration

The **backend risk engine** is authoritative. The UI mirrors a conservative subset
so buttons can be disabled before a request is sent. **Keep them in sync.**

### 25+ composable rules

| Rule | Backend Setting | UI Mirror |
|---|---|---|
| Max risk / trade | `risk.max_risk_per_trade_usd` | `RISK_LIMITS.riskPerTradeUsd` |
| Min R:R | `risk.min_rr` | `RISK_LIMITS.minRewardRisk` |
| Max lots / trade | `risk.max_lots_per_trade` | `RISK_LIMITS.maxLotsPerTrade` |
| Max gross exposure | `risk.max_total_lots` | `RISK_LIMITS.maxExposureLots` |
| Max positions | `risk.max_open_positions` | `RISK_LIMITS.maxConcurrentPositions` |
| Daily loss (USD) | `risk.max_daily_loss_usd` | `RISK_LIMITS.dailyLossLimitUsd` |
| Daily loss (% ) | `risk.max_daily_drawdown_pct` | — |
| Total drawdown (USD) | `risk.max_total_drawdown_usd` | — |
| Total drawdown (%) | `risk.max_total_drawdown_pct` | — |
| Kill switch | `risk.kill_switch` | UI blocks all orders |
| Discipline multiplier | `use_risk_multiplier: false` | — |
| Cooldown after loss streak | `max_consecutive_losses`, `cooldown_minutes_after_loss_streak` | UI disables trading during cooldown |
| Symbol allow-list | `risk.allowed_symbols` | Frontend + backend |
| Max spread (pips) | `risk.max_spread_pips` | — |
| Trading windows (UTC) | `risk.trading_windows_utc` | — |
| News blackout (UTC) | `risk.news_blackout_utc` | — |
| Min seconds between trades | `min_seconds_between_trades` | — |
| Profit target halt | `max_profit_target_usd`, `halt_at_profit_target` | UI stops new signals at target |

### Mapping your prop-firm rules

1. **Initial balance** — set `risk.account_initial_balance` to the balance your firm uses for drawdown math.
2. **Daily loss limit (DLL)** — set both `max_daily_drawdown_usd` (= 0.05 × initial) and `max_daily_drawdown_pct`.
3. **Maximum loss limit (MLL)** — same for 10 %, plus `max_total_drawdown_pct`.
4. **Static vs trailing** — this engine uses the configured initial balance for total drawdown.
5. **Profit target** — `max_profit_target_usd` + `halt_at_profit_target` stop new signals once the phase target is hit.
6. **Risk multiplier** — disabled by default (`use_risk_multiplier: false`); enabling it changes lot sizing after wins/losses.

### Testing a config change

```powershell
# 1. Switch to dry_run, restart
python -m signal_tunnel check
.\scripts\stop.bat
.\scripts\start.bat
python -m signal_tunnel status

# 2. Send a small test signal from the terminal
# 3. Inspect logs\signal-tunnel.log and audit
python -m signal_tunnel verify-audit
```

---

## Setup & Installation

### Windows

```powershell
# Clone
git clone https://github.com/ousmaan/mt5-discipline-layer.git
cd mt5-discipline-layer

# One-click setup (creates venv, installs deps, copies config, random token)
.\scripts\setup.bat

# Start API + worker (hidden)
.\scripts\start.bat

# Verify
.\scripts\status.bat

# Open terminal
# http://127.0.0.1:8787/
```

### Unix/macOS (API study only; MT5 execution requires Windows)

```bash
./scripts/setup.sh
./scripts/start.sh
./scripts/status.sh
./scripts/stop.sh
```

### First-run checklist

- [ ] `config/config.yaml` edited: account rules, symbols, initial balance
- [ ] MT5 Algo Trading enabled
- [ ] `status.bat` shows worker heartbeat
- [ ] Open `http://127.0.0.1:8787/` — account data should appear
- [ ] First signal sent in `dry_run` mode
- [ ] Audit chain verified: `python -m signal_tunnel verify-audit`

---

## Configuration

### `config/config.yaml`

The central config file (gitignored) holds everything. Edit after running `setup.bat`.

```yaml
# Ingest
api:
  host: 127.0.0.1
  port: 8787
  ingest_token: change-me-to-a-long-random-string   # replaced at setup

# Mode
mode: dry_run   # or live

# Risk
risk:
  account_initial_balance: 6000
  max_daily_drawdown_usd: 300
  max_daily_drawdown_pct: 5
  max_total_drawdown_usd: 6000
  max_total_drawdown_pct: 10
  max_risk_per_trade_usd: 7
  min_rr: 1.5
  max_lots_per_trade: 0.5
  max_total_lots: 1.0
  max_open_positions: 5
  allowed_symbols:
    - SPX500
    - XAUUSD
    - NDX100
    - EURUSD
    - USDJPY

# Symbol specs (override per symbol via backend snapshot)
symbols:
  SPX500:
    digits: 2
    point: 0.01
    contract: 10
    value_per_point_per_lot: 0.1
  # ... etc
```

### Environment overrides (`ST_*` env vars)

| Var | Effect |
|---|---|
| `ST_MODE=live` | Switch to live API mode |
| `ST_INGEST_TOKEN=<token>` | Override token from config |
| `ST_ACCOUNT_LOGIN=<id>` | Override MT5 login |
| `ST_ACCOUNT_PASSWORD=<pw>` | Override MT5 password |
| `ST_ACCOUNT_SERVER=<name>` | Override MT5 server |

### Per-symbol specs

The backend publishes symbol specs (digits, point, contract, value per point per lot)
once per session via `patchSpecs`. These override the frontend constants. If you
change symbols in config, also update `src/lib/risk.ts` `SYMBOL_SPECS` so the UI
buttons agree with the backend.

---

## Remote Access (Tunnels)

### Comparison table

| Option | Public? | URL Stable? | Setup | Best for |
|---|---|---|---|---|
| **Localhost** | No | Yes | None | Same PC only |
| **Tailscale Serve** | No (tailnet only) | Yes | `scripts\tunnel-on.bat` | Your own phone/laptop, safest |
| **Tailscale Funnel** | Yes | Yes | `scripts\tunnel-public.bat` (type `PUBLIC`) | Access from anywhere without installing client |
| **Cloudflare quick** | Yes | No (changes each restart) | `scripts\tunnel-cloudflare.bat` | Temporary demos |
| **Cloudflare named** | Yes | Yes | Manual DNS setup | Long-term public hosting |

### Recommended: private Tailscale

1. Install Tailscale and log in on the MT5 machine and your phone.
2. `scripts\tunnel-on.bat` → runs `tailscale serve --bg 8787`.
3. Open `https://<machine-name>.<tailnet-name>.ts.net/?token=<token>`.
4. Only devices on your tailnet can connect. No public exposure.

### Public but stable: Tailscale Funnel

1. **Set a long random token first** (`config/config.yaml` → `api.ingest_token`).
2. `scripts\tunnel-public.bat`, type `PUBLIC` to confirm.
3. `tailscale funnel status` prints the URL.
4. Open `https://<funnel-url>/?token=<token>` on the remote device.
5. Anyone with the URL and token can place orders. Treat both as secrets.
6. Turn it off when not needed: `scripts\tunnel-off.bat`.

### Ephemeral: Cloudflare quick tunnel

`scripts\tunnel-cloudflare.bat` requires `cloudflared` on PATH and prints a
random `*.trycloudflare.com` URL. The URL changes every restart; use it only for
short sessions.

### Hardening checklist (public exposure)

- [ ] Token is 32+ random characters and not the example value
- [ ] `mode: dry_run` until the first live test succeeds
- [ ] Risk gates in config match your account rules
- [ ] MT5 runs on a dedicated machine/account with limited permissions
- [ ] No tokenised URL in chat, screenshot, issue or commit
- [ ] Tunnel stopped when not in use
- [ ] OS firewall allows only the tunnel process, not a raw port forward

### Turning off a tunnel

```powershell
.\scripts\tunnel-off.bat
```

This runs `tailscale funnel reset` and `tailscale serve reset`. The API keeps
running on localhost.

---

## Testing & Verification

### Python tests

```powershell
python -m pytest
```

27 tests pass (FakeBackend, no MT5 needed). Backend changes need server restart;
frontend rebuild only (StaticFiles reads dist from disk).

### Health checks

```powershell
# API health
curl http://127.0.0.1:8787/v1/health -H "Authorization: Bearer <token>"

# Worker status
python -m signal_tunnel status

# Risk state
python -m signal_tunnel risk-state
```

### Verifying the audit chain

```powershell
python -m signal_tunnel verify-audit
```

### Frontend build

```powershell
cd front-end\mt5-UI
npm ci
npm run build
```

---

## Contributing

1. Fork the repo and create a feature branch: `git checkout -b feature/foo`
2. Make your changes; ensure `python -m pytest` passes and `npm run build` succeeds
3. Update docs in the same PR
4. Run secret scan: no tokens, `.ts.net`, or account IDs should appear
5. Commit with a clear message; push and open a Pull Request

**Development setup:**

```powershell
# Install dev deps
cd front-end\mt5-UI
npm ci   # installs dev dependencies including typescript

# Run tests
python -m pytest

# Lint / format (if configured)
```

All contributions must follow the **definition of done**:

- Tests pass, UI builds
- Docs updated in the same PR
- No personal data introduced
- Default behaviour unchanged unless explicitly documented
- `dry_run` rehearsal recorded for risk/execution changes

---

## Repository Map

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

## License

[MIT](LICENSE). No warranties. Trading involves risk — start in `dry_run`.

---

## Contact & Support

- **GitHub Issues**: bug reports, feature requests, risk-rule examples (no real account data)
- **Security**: Do not post secrets in issues. If you discover a security issue, email privately or follow the [SECURITY.md](SECURITY.md) guidelines.
- **Community**: Join the discussion category for risk-rule examples and setup help.

---

*Generated with ❤️ for the trading community. Start every session with `scripts\status.bat`.*