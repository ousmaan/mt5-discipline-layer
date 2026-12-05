# Risk configuration

The backend risk engine is authoritative. The UI mirrors a conservative subset
so buttons can be disabled before a request is sent. **Keep them in sync.**

## Where things live

| Setting | Backend | Frontend |
| --- | --- | --- |
| Max risk / trade | `risk.max_risk_per_trade_usd` | `src/lib/risk.ts` → `RISK_LIMITS.riskPerTradeUsd` |
| Min R:R | `risk.min_rr` | `RISK_LIMITS.minRewardRisk` |
| Max lots / trade | `risk.max_lots_per_trade` | `RISK_LIMITS.maxLotsPerTrade` |
| Max gross lots | `risk.max_total_lots` | `RISK_LIMITS.maxExposureLots` |
| Max positions | `risk.max_open_positions` | `RISK_LIMITS.maxConcurrentPositions` |
| Daily loss gate | `risk.max_daily_loss_usd` | `RISK_LIMITS.dailyLossLimitUsd` |
| Symbols | `risk.allowed_symbols` | `RISK_LIMITS.allowedSymbols` + `src/services/tradingApi.ts` `SYMBOL_SPECS` |
| Symbol digits / point / contract | MT5 symbol info | `SYMBOL_SPECS`, overridden by backend snapshot `specs` |

## Mapping your prop-firm rules

1. **Initial balance** — set `risk.account_initial_balance` to the balance your
   firm uses for drawdown math. Many firms fix it at the starting balance.
2. **Daily loss limit (DLL)** — if the firm says "5 % of initial", set both
   `max_daily_drawdown_usd` (= 0.05 × initial) and `max_daily_drawdown_pct`.
3. **Maximum loss limit (MLL)** — same for 10 %, plus `max_total_drawdown_pct`.
4. **Static vs trailing** — this engine uses the configured initial balance for
   total drawdown. If your firm uses trailing peak equity, adjust your limits to
   be at least as strict, or treat the firm's rule as a manual stop.
5. **Profit target** — `max_profit_target_usd` + `halt_at_profit_target` stop new
   signals once the phase target is hit.
6. **Extra discipline** — `max_daily_loss_usd` is deliberately tighter than the
   firm ceiling in the example (a self-imposed stop).
7. **Risk multiplier** — `use_risk_multiplier: false` by default; loss streaks
   only trigger cooldowns, never bigger lots.

## Per-trade gates

- Every order requires an SL (`require_sl: true`) and a compliant R:R.
- SL risk is `|entry − SL| × point value × lots`, capped at `max_risk_per_trade_usd`.
- TP reward must be at least `min_rr × risk`.
- Volume is capped per trade, per symbol and in aggregate; positions and pending
  orders are capped by `max_concurrent_trades`.
- `max_spread_pips`, `trading_windows_utc`, `news_blackout_utc`, `allow_weekend`
  and `min_seconds_between_trades` add time/quality gates.
- `kill_switch: true` rejects everything without deleting config.

## Discipline state

- `max_consecutive_losses` + `cooldown_minutes_after_loss_streak` pause trading
  after a losing streak.
- Risk multiplier is disabled by default; enabling it changes lot sizing after
  wins/losses — do so only if you understand the consequence.

## Chart-drag enforcement

Dragging SL/TP on an open position uses the same rules:

- The line is clamped while dragging: SL can't exceed max risk, TP can't fall
  below min R:R of the current SL.
- On release the level is re-validated; any violation is shown and no broker
  request is sent.
- SL and TP are always sent together so editing one never clears the other.

## Testing a config change

```powershell
# 1. switch to dry_run, restart
python -m signal_tunnel check
.\scripts\stop.bat
.\scripts\start.bat
python -m signal_tunnel status
# 2. send a small test signal from the terminal
# 3. inspect logs\signal-tunnel.log and audit
python -m signal_tunnel verify-audit
```

## Disclaimer

The engine enforces **your configured numbers**. Prop-firm rulebooks differ and
change. Verify your account's rules yourself; this tool is not a compliance
guarantee.
