# Setup guide

## 1. Prerequisites

- Windows 10/11 (required for MT5 Python API execution).
- Python **3.11 or newer** from python.org. Tick "Add Python to PATH".
- MetaTrader 5 installed, logged into your account, **Algo Trading enabled**
  (the button/toolbar in MT5 must be active; automated trading allowed).
- Optional: Node 20+ if you plan to change the frontend.

## 2. Get the code

```powershell
git clone <your-fork-url> signal-tunnel
cd signal-tunnel
```

## 3. One-click setup

Double-click `scripts\setup.bat`. It will:

1. Create `.venv` and install `pyproject.toml` dependencies.
2. Copy `config\config.example.yaml` → `config\config.yaml`.
3. Replace the placeholder token with a random 64-character secret.
4. Check the prebuilt UI bundle exists.

If you prefer manual steps:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e .
Copy-Item config\config.example.yaml config\config.yaml
```

## 4. Configure your account rules

Open `config\config.yaml`. At minimum set:

- `risk.account_initial_balance` — the balance your firm measures drawdown from.
- `risk.max_daily_drawdown_usd` / `_pct` and `max_total_drawdown_*` — from your
  firm's rulebook.
- `risk.max_risk_per_trade_usd`, `min_rr`, `max_lots_per_trade`, `allowed_symbols`.
- `mt5.login` / `password` / `server` — leave `null` to use the terminal's
  currently logged-in account (recommended).

For a first run, leave `mode: dry_run`.

## 5. Start

```powershell
.\scripts\start.bat
```

This launches `python -m signal_tunnel serve` and `python -m signal_tunnel worker`
as hidden processes. Verify:

```powershell
.\scripts\status.bat
```

Open `http://127.0.0.1:8787/` in a browser on the same PC. You should see the
terminal with live balance/equity. If the numbers are blank, check MT5 is logged
in and the worker is running.

## 6. Connect the terminal (token)

The UI stores an ingest token in browser local storage. Easiest first-time
bootstrap:

```
http://127.0.0.1:8787/?token=<token-from-config>
```

The token is scrubbed from the URL after load. Alternatively open the drawer
(☰) → **Manage Accounts** → paste API base URL and token → **Live API**.

## 7. Optional remote access

Nothing is exposed until you run one of these:

```powershell
.\scripts\tunnel-on.bat        # private Tailscale (tailnet devices only)
.\scripts\tunnel-public.bat    # public URL, requires confirmation
.\scripts\tunnel-cloudflare.bat # public quick tunnel (ephemeral URL)
```

See [TUNNELS.md](TUNNELS.md) for trade-offs and hardening.

## 8. Rehearse, then go live

1. Keep `mode: dry_run`; send one test signal from the terminal.
2. Check `python -m signal_tunnel status` shows `dry_run`, and inspect
   `logs\signal-tunnel.log` for the exact order call.
3. Set `mode: live` and restart (`stop.bat`, `start.bat`).
4. Send a tiny order (0.01 lot) and confirm it appears in MT5.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| UI loads, no account data | Worker not running, or MT5 not logged in → `status.bat` |
| `MetaTrader5` import error | Run setup from the venv; Windows + Python 3.11 required |
| Order rejected `min_rr` | SL/TP too close; widen TP or tighten SL |
| `stale_signal` | Clock skew > 180s; sync system time |
| Can't open from phone | You're still on localhost; enable a tunnel |
| Port 8787 busy | Change `api.port` in config and open that port instead |
