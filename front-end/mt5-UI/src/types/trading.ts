/**
 * SIGNAL//TUNNEL — shared domain types.
 *
 * These interfaces are the contract between the UI and the backend layer.
 * A future developer wiring the Python/MT5 backend only needs to implement
 * `TradingApi` (see src/services/tradingApi.ts) — no UI component changes.
 */

// ---------------------------------------------------------------------------
// Symbols & market data
// ---------------------------------------------------------------------------

export type Timeframe = 'M3' | 'M5' | 'M15' | 'H1' | 'H4'

export const TIMEFRAMES: Timeframe[] = ['M3', 'M5', 'M15', 'H1', 'H4']

/** Instrument definition (static reference data from the broker). */
export interface SymbolSpec {
  symbol: string
  /** Human name shown under the chart ticker, e.g. "Gold vs US-Dollar". */
  title: string
  /** Decimal places of quoted prices (MT5 "digits"). */
  digits: number
  /** Size of one point in price units (e.g. 0.01 for XAUUSD). */
  point: number
  /** Typical spread in points (used to seed the simulator). */
  spreadPoints: number
  /** Reference price used to seed the simulator. */
  basePrice: number
  /** Random-walk sigma per M1 candle, in points (simulator seeding). */
  m1SigmaPts: number
  /** Random-walk sigma per 500ms tick, in points (simulator streaming). */
  tickSigmaPts: number
  /** USD value of ONE point for ONE lot — drives all $ risk math. */
  valuePerPointPerLot: number
  /** Contract size (used for margin estimation only). */
  contractSize: number
  /** Distance (points) from market used when spawning pending orders. */
  pendingOffsetPts: number
  /** Seeded daily change, in percent (simulator seeding). */
  seedChangePct: number
}

/** One live tick snapshot for a symbol. */
export interface Quote {
  symbol: string
  bid: number
  ask: number
  /** Spread expressed in points (MT5 "≍ 12"). */
  spreadPoints: number
  /** Change since daily open, in points. */
  changePoints: number
  /** Change since daily open, in percent. */
  changePct: number
  dayHigh: number
  dayLow: number
  /** Server time of the tick (unix seconds). */
  time: number
  /** Direction of the latest bid change (drives the flash color). */
  dir: 'up' | 'down' | 'flat'
}

/** OHLC candle. `time` is unix seconds (UTC). */
export interface Candle {
  time: number
  open: number
  high: number
  low: number
  close: number
}

/** Emitted whenever a candle of any timeframe gets a new tick or rolls over. */
export interface CandleEvent {
  symbol: string
  tf: Timeframe
  bar: Candle
}

// ---------------------------------------------------------------------------
// Trading
// ---------------------------------------------------------------------------

export type OrderType =
  | 'MARKET'
  | 'BUY_LIMIT'
  | 'SELL_LIMIT'
  | 'BUY_STOP'
  | 'SELL_STOP'

export type Direction = 'BUY' | 'SELL'

export interface Position {
  id: string
  symbol: string
  type: Direction
  lots: number
  entry: number
  /** Unix seconds. */
  openTime: number
  sl: number | null
  tp: number | null
  /** Accumulated swap in USD (negative). */
  swap: number
  commission: number
  comment: string
  /** Broker fill policy (e.g. "Fill or Kill") — pass-through for the backend. */
  fillPolicy?: string
  /** Order expiration (e.g. "GTC") — pass-through for the backend. */
  expiration?: string
}

export interface PendingOrder {
  id: string
  symbol: string
  type: OrderType // BUY_LIMIT | SELL_LIMIT | BUY_STOP | SELL_STOP
  lots: number
  /** Requested entry price. */
  entry: number
  sl: number | null
  tp: number | null
  placedTime: number
  comment: string
  fillPolicy?: string
  expiration?: string
}

export type DealKind = 'buy' | 'sell' | 'balance'

/** A single executed deal (MT5 "Deals" journal entry). */
export interface Deal {
  id: string
  time: number
  symbol: string
  kind: DealKind
  lots: number
  price: number
  profit: number
  swap: number
  commission: number
  /** Account balance right after the deal. */
  balance: number
  comment: string
}

/** A position that has been closed (MT5 "History → Positions"). */
export interface ClosedPosition {
  id: string
  symbol: string
  type: Direction
  lots: number
  entry: number
  exit: number
  openTime: number
  closeTime: number
  sl: number | null
  tp: number | null
  profit: number
  swap: number
  commission: number
}

export interface AccountInfo {
  login: number
  label: string
  server: string
  leverage: number
  currency: string
  balance: number
  equity: number
  margin: number
  freeMargin: number
  /** equity / margin * 100 — `null` when no margin is used. */
  marginLevel: number | null
}

// ---------------------------------------------------------------------------
// Risk engine (read-only in the UI — enforced by the backend)
// ---------------------------------------------------------------------------

export interface RiskLimits {
  /** Hard cap of USD risked per trade (Stop Loss distance × value). */
  riskPerTradeUsd: number
  maxLotsPerTrade: number
  maxExposureLots: number
  maxConcurrentPositions: number
  dailyLossLimitUsd: number
  /** Minimum reward:risk ratio, expressed as reward multiple (1.5 = 1:1.5). */
  minRewardRisk: number
  stopLossRequired: boolean
  allowedSymbols: string[]
}

export interface RiskState {
  /** Realized P&L today (profit + swap + commission), USD. */
  dailyRealizedUsd: number
  wins: number
  losses: number
  /** Current streak, e.g. { kind: 'win', count: 3 }. */
  streak: { kind: 'win' | 'loss' | 'none'; count: number }
  /** Unix ms until trading re-enables (null = no cooldown). */
  cooldownUntil: number | null
  /** Position-size multiplier — always 'OFF' in this terminal. */
  multiplier: 'OFF'
  /** Total lots of open positions. */
  openLots: number
  /** True when a limit is breached → every execution path is disabled. */
  lockout: boolean
  lockReason: string | null
}

// ---------------------------------------------------------------------------
// Snapshot & API surface
// ---------------------------------------------------------------------------

export interface MarketSnapshot {
  serverTime: number
  status: 'connected-demo' | 'live' | 'disconnected'
  account: AccountInfo
  quotes: Quote[]
  positions: Position[]
  orders: PendingOrder[]
  deals: Deal[]
  closedPositions: ClosedPosition[]
  risk: RiskState
  limits: RiskLimits
}

export interface NewOrderRequest {
  symbol: string
  direction: Direction
  orderType: OrderType
  lots: number
  /** Required for limit/stop orders; ignored for MARKET. */
  price?: number
  sl?: number | null
  tp?: number | null
  comment?: string
  /** e.g. "Fill or Kill" / "Return" (market) — pass-through. */
  fillPolicy?: string
  /** e.g. "GTC" / "Day" (pending) — pass-through. */
  expiration?: string
}

export interface ApiResult<T = undefined> {
  ok: boolean
  id?: string
  error?: string
  data?: T
}

export interface ConnectionSettings {
  /** e.g. https://bridge.example.com — TODO: WIRE LIVE BACKEND ENDPOINT. */
  apiBaseUrl: string
  /** Ingest token for the bridge (masked in UI). */
  token: string
  traderId: string
  mode: 'demo' | 'live'
  /** Candle palette: teal/red (default) vs MT5 classic white/gray. */
  chartTheme: 'classic' | 'bullbear'
  /** Show the dotted ask-price guide line on the chart. */
  showAskLine: boolean
}

/**
 * The single boundary the whole UI talks to. `SimulatedTradingApi` implements
 * it today; swapping in a REST/WebSocket client for the Python/MT5 backend
 * means implementing this same interface (see LiveTradingApi stub).
 */
export interface TradingApi {
  start(): void
  stop(): void
  getSnapshot(): MarketSnapshot
  /** Subscribe to full-snapshot pushes (~500ms cadence). */
  subscribe(cb: (snap: MarketSnapshot) => void): () => void
  /** Subscribe to candle updates (live bars for every timeframe). */
  onCandle(cb: (e: CandleEvent) => void): () => void
  /** Historical + live bars for a symbol/timeframe (oldest → newest). */
  getSeries(symbol: string, tf: Timeframe): Candle[]
  placeOrder(req: NewOrderRequest): ApiResult<{ id: string }>
  closePosition(id: string): ApiResult
  modifyPosition(id: string, levels: { sl?: number | null; tp?: number | null }): ApiResult
  cancelOrder(id: string): ApiResult
  /** Demo-only trigger used by "Manage Accounts" to preview a lockout. */
  simulateDailyLossLockout(): void
}