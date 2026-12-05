# SIGNAL//TUNNEL — MT5 Mobile Terminal Frontend

A pixel-faithful, dark-mode, mobile-first PWA replicating the MetaTrader 5 Android
trading terminal as a **strict risk-enforced execution frontend**.

Runs 100% in the browser via an active **Simulated Live Market Mode** (500ms bid/ask
ticks, real-time candles, positions, P&L, pending fills, SL/TP triggers, risk engine).

## Stack

- React 18 + TypeScript (strict) + Vite
- Tailwind CSS (MT5 dark tokens)
- `lightweight-charts` v4 (candlesticks)
- `zustand` (store) · `lucide-react` (icons)

## Run

```bash
npm install
npm run dev      # http://localhost:5173 (binds 0.0.0.0 for the sandbox preview)
npm run build    # tsc --noEmit + vite build — zero errors
```

## Architecture — backend handoff boundary

All external I/O is isolated in **one file**: `src/services/tradingApi.ts`.
Contracts live in `src/types/trading.ts`. UI components never touch the network.

To wire the Python/MT5 backend:

1. Implement the `TradingApi` interface on `LiveTradingApi` (skeleton included).
2. Flip on the factory in `createTradingApi()` (`settings.mode === 'live'`).
3. Search for `TODO: WIRE LIVE BACKEND ENDPOINT` — the markers list the planned
   REST/WS routes (`/snapshot`, `/stream`, `/orders`, …).

No UI component changes are required.

## Risk policy (mirrored in `src/lib/risk.ts`, enforced backend-side)

| Rule | Value |
|---|---|
| Max Risk / Trade (SL) | $7.00 |
| Min R:R | 1:1.50 (TP $10.50 at default SL) |
| Max lots / trade | 0.50 |
| Max exposure | 1.00 lots |
| Max concurrent positions | 5 |
| Daily loss limit | $50.00 → global lockout banner |
| Stop loss | REQUIRED |
| Allowed symbols | EURUSD, USDJPY, XAUUSD, NDX100 |

Users may **tighten SL** or **extend TP**; the reverse disables every execution
button with an inline violation message. The **Risk** tab is 100% read-only by
design (no inputs of any kind). The `Simulate Daily Loss Lockout` demo trigger
lives only in the Manage Accounts modal.

## Screens

Quotes · Charts (one-click strip + draggable pending/SL/TP lines + live OHLC
legend) · Trade (positions/orders + risk-clamped modify) · History
(positions/orders/deals) · Risk (read-only discipline monitor) · slide-out
drawer + Manage Accounts (connection settings).

## Design system (round 2)

- **Tokens**: every surface/line/semantic color is a Tailwind token
  (`tailwind.config.js`); chart-layer string colors live in `src/lib/theme.ts`
  (single source, mirrors the tokens). No scattered hex values.
- **Type scale**: 10 / 11 / 12 / 13 / 14 / 15 / 16 / 17 (+18 icons) — no
  sub-pixel sizes (they blur on non-integer Android DPR).
- **Feedback**: `active:` pressed states everywhere; `canhover:` variant
  (pointer:fine-gated) adds hover feedback on desktop without sticky hover on
  touch. Global 120ms transitions + `prefers-reduced-motion` opt-out +
  `:focus-visible` rings.
- **Inputs**: `NumField` (buffered text, commit on blur/Enter, `inputMode=
  decimal`, aria-labeled) replaces `type=number` so decimal points survive
  typing. All numeric fields across New Order / Modify use it.
- **Safe areas**: bottom nav, sheets and toasts respect
  `env(safe-area-inset-bottom)` (`viewport-fit=cover`).

## MT5 Android fidelity (round 3)

Matched against 9 official MetaTrader 5 Android screenshots:

- **Quotes**: Bid/Ask columns are right-aligned white with pipettes; `L:` sits
  under the Bid column and `H:` under the Ask column; left column carries
  direction-colored change (`%` + points), symbol, and `time ⨝ spread`.
- **Bottom nav**: white labels (1.6 stroke, 2 when active); the Trade item is
  replaced by a live net-P&L pill (blue positive / red negative) in place of
  the label. Buttons are `aria-label`ed for a11y + tests.
- **Trade**: two-line header (`Trade` + live net P&L in USD), menu and
  new-order icons; summary rows are bold white with colons and plain grouped
  numbers; position rows read `XAUUSD, buy 0.01` (direction inline-colored),
  second line `entry → current`, right-aligned plain P&L.
- **History**: header icons (menu / refresh / sort / calendar+count / charts),
  dotted summary with colons, closed rows with a full-height left stripe
  (green profit / red loss / blue balance), `2026.09.21 12:34:23`-format
  close timestamps, plain P&L figures.
- **New Order sheet**: MT5 bordered spinner rows (`Volume 0.01 ⇅ | Lots`,
  `Stop Loss`, `Take Profit`), thin volume slider, blue `Margin ≈ … USD` +
  `Free: … USD` telemetry line, plain-text order-type tabs, `Fill policy:`
  (market) / `Expiration: GTC` (pending) cycler, blue `Comment: Add comment`
  field, red `Sell` + blue `Buy` side-by-side market footer or one wide blue
  `Place …` button. Fill policy / expiration / comment round-trip through
  `PlaceOrderRequest` → `Position` (persisted by the simulator).
- **Charts**: `☰ + f(x) M5 … 🕓` toolbar (the clock icon doubles as the
  bar-close countdown); overlay header `XAUUSD ▾ M5` + gray instrument name;
  DOM last-price tag (red box) with a teal bar-close countdown box beneath
  (`02:12`); open-position lines carry dotted strokes, full-width text titles
  (`SL, -7.00 USD, 70 points`) and colored axis labels; draft lines use
  left-aligned colored labels, hollow-ring drag handles, and bordered axis
  price tags; classic theme candles are solid white/gray (official MT5).
- **One-click strip**: blue SELL/BUY panels with caps label above the price;
  center black cell uses chevron glyphs `⌄ 0.01 ^`.

## Refinements (round 4 — user feedback pass)

- **Separators removed** to match the official app: none between Quotes rows,
  under the top bar, above the persistent bottom nav, above the Trade /
  History section headers, or around the History sub-tab bar. History's
  active sub-tab underline thickened to 3px.
- **Drawer account card**: server name and `CONNECTED (DEMO)` badge now stack
  on separate lines (no mid-word wrapping); badge is `whitespace-nowrap`.
- **Charts**: grid lines disabled; the TradingView attribution logo is
  disabled via `layout.attributionLogo: false` — per the library licence the
  attribution link ("software developed by TradingView") lives in the drawer
  footer instead.
- **One-click strip**: SELL is red, BUY stays blue; the lot value is a
  keyboard-editable `NumField` (clamped to 0.01–0.50 on commit) between the
  chevron steppers.
- **Trade header**: the "Trade" title + P&L line is replaced by a centred
  account-equity chip (`5 954.34 USD` pill); menu and new-order icons kept.
- **Dotted summary leaders**: crisp radial-gradient dots (clearly visible,
  MT5-style) via `C.leaderDot` in `src/lib/theme.ts`.
- **Candle theme default**: teal `#26A69A` bullish / red `#EF5350` bearish is
  now the boot default; the white/gray MT5 classic palette remains selectable
  in the drawer's Candle Theme toggle (first option, swatches kept in sync).

## Headless engine test

```bash
npx esbuild scripts/smoke.ts --bundle --platform=node --format=cjs --outfile=/tmp/smoke.cjs && node /tmp/smoke.cjs
```