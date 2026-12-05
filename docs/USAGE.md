# Usage guide

## The five tabs

- **Quotes** — watchlist with live bid/ask, spread, daily range; tap a row for
  New Order / Chart / Symbol Properties.
- **Charts** — candles, crosshair OHLC, drawing tools, chart trading.
- **Trade** — account summary, open positions, pending orders, modify/close.
- **History** — recent deals / closed positions.
- **Risk** — current risk state, lockout status, effective policy.

The ☰ drawer holds account settings, candle theme, the Ask-line switch and
**Refresh App** (useful in installed PWAs where pull-to-refresh doesn't work).

## Placing a market order

1. Open the **New Order** sheet (＋ in chart toolbar, or Quotes → row → New Order).
2. Choose Market Execution, side, volume.
3. SL defaults to **max risk $7**; TP to **min R:R 1:1.5**. The `USD | PRICE`
   toggle changes only the display; stored values are always prices.
4. Warnings block Buy/Sell until the policy is satisfied. Tightening SL or
   extending TP is allowed; widening risk or shrinking reward is not.
5. Tap **Buy** (fills at ask) or **Sell** (fills at bid).

## Pending orders

Tap the clock icon in the chart toolbar to spawn a Buy/Sell Limit or Stop draft.
Drag the entry, SL and TP lines directly on the chart; they are clamped to the
same risk rules. Tap → to place it.

## Modifying an open position from the chart

Position lines are deliberately inert until you select the position:

1. Tap the **entry line** (the blue line at the fill price) — its label changes
   to `SL/TP armed` and drag handles appear.
2. Drag SL or TP. Both legs are always sent together, so editing one never
   clears the other.
3. Drag past the policy boundary and the line stops at it; a release that would
   still breach shows the exact violation and sends nothing.
4. Tap empty chart area to disarm; tap the entry line again to re-arm.

You can also modify from Trade → position → Modify sheet.

## Chart controls

- Timeframes: 3m / 5m / 15m / 1h / 4h / 1d.
- Crosshair icon toggles the crosshair; OHLC under the symbol follows the bar
  under the cursor and reverts to the newest bar when you leave the chart.
- EMA20 button toggles the overlay.
- Tap the symbol + ▾ to switch instruments directly from the chart.
- When you pan back past the newest candle, a `»` button appears bottom-right;
  tap it to return to the live edge.
- Drawing rail: select/pan, horizontal line, vertical line, rectangle. Rectangle
  is white at 15 % opacity with no border; lines are white at 50 %.
- Bid/ask lines are low-opacity dotted guides; hide the ask line in the drawer.

## Sending signals from another device (Country A)

Open the same URL on the remote device, bootstrap with
`https://<your-host>/?token=<token>`, then use the terminal normally. Orders go
to the ingest API, are queued, risk-checked and executed by the worker on the MT5
machine. Account state flows back every few seconds.

## Dry-run vs live

| Mode | What happens |
| --- | --- |
| `dry_run` | Full reads and full risk engine; the exact order call is logged, nothing is sent |
| `live` | Orders are sent to MT5 through the official Python API |

Change `mode` in `config/config.yaml` (or `ST_MODE`), then restart.

## Good habits

- Start every session with `scripts\status.bat`.
- Keep a single worker unless you deliberately want redundancy.
- Review `logs\signal-tunnel.log` after any rejected signal.
- Rotate the ingest token if you ever paste a tokenised URL in public.
- Never leave a public tunnel enabled unattended with a weak token.
