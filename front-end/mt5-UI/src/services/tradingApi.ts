/**
 * ============================================================================
 * SIGNAL//TUNNEL â€” tradingApi.ts  (THE backend handoff boundary)
 * ============================================================================
 *
 * Every external REST / WebSocket / data-mapping concern lives in THIS file.
 * UI components never talk to the network â€” they only consume the typed
 * `TradingApi` interface + `MarketSnapshot` pushed through the zustand store.
 *
 * Today this module ships `SimulatedTradingApi`: a realistic simulated live
 * market (500ms bid/ask ticks, live candles, positions, P&L, pending fills,
 * SL/TP triggers, risk engine). To hand off to the Python/MT5 backend:
 *
 *   1. Implement the `TradingApi` interface on top of your REST/WS client
 *      (skeleton: `LiveTradingApi` at the bottom of this file).
 *   2. In `createTradingApi()` return it when `settings.mode === 'live'`.
 *   3. Search for `TODO: WIRE LIVE BACKEND ENDPOINT` â€” 6 markers, done.
 *
 * No UI component needs to change.
 * ============================================================================
 */

import type {
  ApiResult,
  Candle,
  CandleEvent,
  ClosedPosition,
  ConnectionSettings,
  Deal,
  MarketSnapshot,
  NewOrderRequest,
  PendingOrder,
  Position,
  Quote,
  SymbolSpec,
  Timeframe,
  TradingApi,
} from '../types/trading'
import { TIMEFRAMES } from '../types/trading'
import { RISK_LIMITS, autoLevels, usdToPoints, validateOrder } from '../lib/risk'

// ---------------------------------------------------------------------------
// Instrument reference data
// ---------------------------------------------------------------------------

export const SYMBOL_SPECS: SymbolSpec[] = [
  {
    symbol: 'XAUUSD',
    title: 'Gold vs US-Dollar',
    digits: 2,
    point: 0.01,
    spreadPoints: 80,
    basePrice: 3749.86,
    m1SigmaPts: 26,
    tickSigmaPts: 2.4,
    valuePerPointPerLot: 10, // 70 pts Ã— $10 Ã— 0.01 lots = $7.00 risk
    contractSize: 2000,
    pendingOffsetPts: 260,
    seedChangePct: 2.48,
  },
  {
    symbol: 'NDX100',
    title: 'Nasdaq 100 Index',
    digits: 1,
    point: 0.1,
    spreadPoints: 15,
    basePrice: 19852.4,
    m1SigmaPts: 9,
    tickSigmaPts: 0.9,
    valuePerPointPerLot: 1, // 700 pts Ã— $1 Ã— 0.01 = $7.00 risk
    contractSize: 10,
    pendingOffsetPts: 120,
    seedChangePct: -0.22,
  },
  {
    symbol: 'SPX500',
    title: 'S&P 500 Index',
    digits: 2,
    point: 0.01,
    spreadPoints: 73,
    basePrice: 7349.4,
    m1SigmaPts: 60,
    tickSigmaPts: 1.5,
    valuePerPointPerLot: 0.1, // 7000 pts (70 index pts) × $0.10 × 0.01 = $7.00 risk
    contractSize: 10,
    pendingOffsetPts: 1200,
    seedChangePct: 0.42,
  },
  {
    symbol: 'EURUSD',
    title: 'Euro vs US-Dollar',
    digits: 5,
    point: 0.00001,
    spreadPoints: 12,
    basePrice: 1.08136,
    m1SigmaPts: 1.6,
    tickSigmaPts: 0.16,
    valuePerPointPerLot: 1, // 700 pts (7 pips) Ã— $1 Ã— 0.01 = $7.00
    contractSize: 100000,
    pendingOffsetPts: 140,
    seedChangePct: 0.11,
  },
  {
    symbol: 'USDJPY',
    title: 'US-Dollar vs Japanese Yen',
    digits: 3,
    point: 0.001,
    spreadPoints: 15,
    basePrice: 151.234,
    m1SigmaPts: 1.8,
    tickSigmaPts: 0.18,
    valuePerPointPerLot: 1,
    contractSize: 1000,
    pendingOffsetPts: 160,
    seedChangePct: -0.08,
  },
]

export function getSpec(symbol: string): SymbolSpec {
  const s = SYMBOL_SPECS.find((x) => x.symbol === symbol)
  if (!s) throw new Error(`Unknown symbol ${symbol}`)
  return s
}

const TF_SECONDS: Record<Timeframe, number> = { M3: 180, M5: 300, M15: 900, H1: 3600, H4: 14400 }

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

let gaussSpare: number | null = null
/** Standard normal via Boxâ€“Muller. */
function gauss(): number {
  if (gaussSpare != null) {
    const v = gaussSpare
    gaussSpare = null
    return v
  }
  let u = 0
  let v = 0
  while (u === 0) u = Math.random()
  while (v === 0) v = Math.random()
  const r = Math.sqrt(-2 * Math.log(u))
  const th = 2 * Math.PI * v
  gaussSpare = r * Math.sin(th)
  return r * Math.cos(th)
}

const roundP = (spec: SymbolSpec, p: number) => Number(p.toFixed(spec.digits))

let idCounter = 1000
const nextId = (prefix: string) => `${prefix}${++idCounter}`

/** USD P&L of a position opened at `entry`, currently at `price`. */
export function positionPnlUsd(
  spec: SymbolSpec,
  type: 'BUY' | 'SELL',
  entry: number,
  lots: number,
  price: number,
): number {
  const sign = type === 'BUY' ? 1 : -1
  return ((sign * (price - entry)) / spec.point) * spec.valuePerPointPerLot * lots
}

// ---------------------------------------------------------------------------
// Simulated live-market backend
// ---------------------------------------------------------------------------

interface SymbolRuntime {
  spec: SymbolSpec
  bid: number
  ask: number
  dir: Quote['dir']
  dayOpen: number
  dayHigh: number
  dayLow: number
  /** Per-timeframe candle series, oldest â†’ newest. */
  series: Record<Timeframe, Candle[]>
  /** Internal 1-minute base bars every timeframe is aggregated from. */
  base1m: Candle[]
}

const COMMISSION_PER_LOT = 2 // $2.00 per lot round-turn (â‰ˆ $0.02 on 0.01)

export class SimulatedTradingApi implements TradingApi {
  private snapListeners = new Set<(s: MarketSnapshot) => void>()
  private candleListeners = new Set<(e: CandleEvent) => void>()
  private rt = new Map<string, SymbolRuntime>()
  private positions: Position[] = []
  private orders: PendingOrder[] = []
  private deals: Deal[] = []
  private closed: ClosedPosition[] = []
  private balance = 0
  private dailyRealized = 0
  private lockout = false
  private lockReason: string | null = null
  private cooldownUntil: number | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private snap!: MarketSnapshot

  constructor() {
    this.seed()
    this.recomputeRisk()
    this.snap = this.buildSnapshot()
  }

  // -- lifecycle ------------------------------------------------------------

  start(): void {
    if (this.timer != null) return
    this.timer = setInterval(() => this.tick(), 500)
  }

  stop(): void {
    if (this.timer != null) clearInterval(this.timer)
    this.timer = null
  }

  // -- subscription ----------------------------------------------------------

  getSnapshot(): MarketSnapshot {
    return this.snap
  }

  subscribe(cb: (s: MarketSnapshot) => void): () => void {
    this.snapListeners.add(cb)
    return () => this.snapListeners.delete(cb)
  }

  onCandle(cb: (e: CandleEvent) => void): () => void {
    this.candleListeners.add(cb)
    return () => this.candleListeners.delete(cb)
  }

  getSeries(symbol: string, tf: Timeframe): Candle[] {
    const r = this.rt.get(symbol)
    if (!r) return []
    return r.series[tf].slice(-400)
  }

  // -- trading actions ---------------------------------------------------------

  placeOrder(req: NewOrderRequest): ApiResult<{ id: string }> {
    const r = this.rt.get(req.symbol)
    if (!r) return { ok: false, error: `Unknown symbol ${req.symbol}` }
    const q = this.quoteOf(r)
    const entry =
      req.orderType === 'MARKET'
        ? req.direction === 'BUY'
          ? q.ask
          : q.bid
        : (req.price ?? 0)
    if (entry <= 0) return { ok: false, error: 'Invalid entry price' }

    // MARKET orders without explicit levels always carry policy-compliant
    // SL/TP (Max Risk / Min R:R) â€” filled BEFORE validation.
    let sl = req.sl ?? null
    let tp = req.tp ?? null
    if (req.orderType === 'MARKET' && (sl == null || tp == null)) {
      const auto = autoLevels(r.spec, req.direction, entry, req.lots)
      sl = auto.sl
      tp = auto.tp
    }

    // Server-side mirror of the frontend risk guards (defense in depth).
    const violations = validateOrder({
      spec: r.spec,
      direction: req.direction,
      lots: req.lots,
      entry,
      sl,
      tp,
      openLots: this.openLots(),
      openCount: this.positions.length,
      locked: this.lockout,
    })
    if (violations.length > 0) return { ok: false, error: violations[0].msg }

    if (req.orderType === 'MARKET') {
      const pos: Position = {
        id: nextId('P'),
        symbol: req.symbol,
        type: req.direction,
        lots: req.lots,
        entry: roundP(r.spec, entry),
        openTime: Math.floor(Date.now() / 1000),
        sl,
        tp,
        swap: 0,
        commission: -COMMISSION_PER_LOT * req.lots,
        comment: req.comment ?? '',
        fillPolicy: req.fillPolicy,
        expiration: req.expiration,
      }
      this.positions.push(pos)
      this.deals.push({
        id: nextId('D'),
        time: pos.openTime,
        symbol: pos.symbol,
        kind: pos.type === 'BUY' ? 'buy' : 'sell',
        lots: pos.lots,
        price: pos.entry,
        profit: 0,
        swap: 0,
        commission: pos.commission,
        balance: this.balance,
        comment: 'in',
      })
      this.emit()
      return { ok: true, id: pos.id }
    }

    const ord: PendingOrder = {
      id: nextId('O'),
      symbol: req.symbol,
      type: req.orderType,
      lots: req.lots,
      entry: roundP(r.spec, entry),
      sl,
      tp,
      placedTime: Math.floor(Date.now() / 1000),
      comment: req.comment ?? '',
      fillPolicy: req.fillPolicy,
      expiration: req.expiration,
    }
    this.orders.push(ord)
    this.emit()
    return { ok: true, id: ord.id }
  }

  closePosition(id: string): ApiResult {
    const idx = this.positions.findIndex((p) => p.id === id)
    if (idx < 0) return { ok: false, error: 'Position not found' }
    const pos = this.positions[idx]
    const r = this.rt.get(pos.symbol)!
    const q = this.quoteOf(r)
    const exit = pos.type === 'BUY' ? q.bid : q.ask
    this.settlePosition(pos, exit, Math.floor(Date.now() / 1000))
    this.positions.splice(idx, 1)
    this.emit()
    return { ok: true }
  }

  modifyPosition(id: string, levels: { sl?: number | null; tp?: number | null }): ApiResult {
    const pos = this.positions.find((p) => p.id === id)
    if (!pos) return { ok: false, error: 'Position not found' }
    const spec = getSpec(pos.symbol)
    const sl = levels.sl !== undefined ? levels.sl : pos.sl
    const tp = levels.tp !== undefined ? levels.tp : pos.tp
    const violations = validateOrder({
      spec,
      direction: pos.type,
      lots: pos.lots,
      entry: pos.entry,
      sl,
      tp,
    })
    // Only SL/TP-side violations are relevant when modifying an open position.
    const relevant = violations.filter((v) =>
      ['SL_SIDE', 'SL_RISK', 'TP_SIDE', 'RR', 'SL_REQ', 'TP_REQ'].includes(v.code),
    )
    if (relevant.length > 0) return { ok: false, error: relevant[0].msg }
    pos.sl = sl
    pos.tp = tp
    this.emit()
    return { ok: true }
  }

  cancelOrder(id: string): ApiResult {
    const idx = this.orders.findIndex((o) => o.id === id)
    if (idx < 0) return { ok: false, error: 'Order not found' }
    const [ord] = this.orders.splice(idx, 1)
    this.deals.push({
      id: nextId('D'),
      time: Math.floor(Date.now() / 1000),
      symbol: ord.symbol,
      kind: ord.type.startsWith('BUY') ? 'buy' : 'sell',
      lots: ord.lots,
      price: ord.entry,
      profit: 0,
      swap: 0,
      commission: 0,
      balance: this.balance,
      comment: 'canceled',
    })
    this.emit()
    return { ok: true }
  }

  simulateDailyLossLockout(): void {
    // Push realized P&L down to the daily limit with a synthetic adjustment
    // deal so the Risk tab telemetry matches the banner.
    const deficit = -RISK_LIMITS.dailyLossLimitUsd - this.dailyRealized
    if (deficit >= 0) return // already at/below the limit â€” nothing to adjust
    this.balance += deficit
    this.deals.push({
      id: nextId('D'),
      time: Math.floor(Date.now() / 1000),
      symbol: 'XAUUSD',
      kind: 'sell',
      lots: 0.01,
      price: this.rt.get('XAUUSD')!.bid,
      profit: deficit,
      swap: 0,
      commission: 0,
      balance: this.balance,
      comment: 'RISK ADJ (simulated breach)',
    })
    this.recomputeRisk()
    this.triggerLockout('Daily loss limit ($50.00) breached â€” simulated')
    this.emit()
  }

  // -- internals ---------------------------------------------------------------

  private triggerLockout(reason: string): void {
    this.lockout = true
    this.lockReason = reason
    // Demo behaviour: cooldown countdown then auto-clear so the terminal can
    // be re-tested. A real backend keeps the lock until the next trading day.
    this.cooldownUntil = Date.now() + 120_000
  }

  private openLots(): number {
    return this.positions.reduce((a, p) => a + p.lots, 0)
  }

  private quoteOf(r: SymbolRuntime): Quote {
    return {
      symbol: r.spec.symbol,
      bid: r.bid,
      ask: r.ask,
      spreadPoints: Math.round((r.ask - r.bid) / r.spec.point),
      changePoints: (r.bid - r.dayOpen) / r.spec.point,
      changePct: ((r.bid - r.dayOpen) / r.dayOpen) * 100,
      dayHigh: r.dayHigh,
      dayLow: r.dayLow,
      time: Math.floor(Date.now() / 1000),
      dir: r.dir,
    }
  }

  private settlePosition(pos: Position, exit: number, closeTime: number): void {
    const spec = getSpec(pos.symbol)
    const profit = positionPnlUsd(spec, pos.type, pos.entry, pos.lots, exit)
    const cp: ClosedPosition = {
      id: pos.id,
      symbol: pos.symbol,
      type: pos.type,
      lots: pos.lots,
      entry: pos.entry,
      exit: roundP(spec, exit),
      openTime: pos.openTime,
      closeTime,
      sl: pos.sl,
      tp: pos.tp,
      profit,
      swap: pos.swap,
      commission: pos.commission,
    }
    this.balance += profit + pos.swap + pos.commission
    this.closed.push(cp)
    this.deals.push({
      id: nextId('D'),
      time: closeTime,
      symbol: pos.symbol,
      kind: pos.type === 'BUY' ? 'sell' : 'buy',
      lots: pos.lots,
      price: cp.exit,
      profit,
      swap: pos.swap,
      commission: 0,
      balance: this.balance,
      comment: 'out',
    })
  }

  private recomputeRisk(): void {
    const dayStart = new Date()
    dayStart.setHours(0, 0, 0, 0)
    const dayStartSec = Math.floor(dayStart.getTime() / 1000)

    const todaysDeals = this.deals.filter((d) => d.kind !== 'balance' && d.time >= dayStartSec)
    this.dailyRealized = todaysDeals.reduce((a, d) => a + d.profit + d.swap + d.commission, 0)

    const todaysClosed = this.closed
      .filter((c) => c.closeTime >= dayStartSec)
      .sort((a, b) => a.closeTime - b.closeTime)
    const wins = todaysClosed.filter((c) => c.profit > 0).length
    const losses = todaysClosed.filter((c) => c.profit <= 0).length
    let streak: { kind: 'win' | 'loss' | 'none'; count: number } = { kind: 'none', count: 0 }
    if (todaysClosed.length > 0) {
      const last = todaysClosed[todaysClosed.length - 1]
      const kind: 'win' | 'loss' = last.profit > 0 ? 'win' : 'loss'
      let count = 0
      for (let i = todaysClosed.length - 1; i >= 0; i--) {
        const k = todaysClosed[i].profit > 0 ? 'win' : 'loss'
        if (k !== kind) break
        count++
      }
      streak = { kind, count }
    }

    // Daily loss limit â†’ lockout (sticky until cooldown clears, see above).
    if (!this.lockout && this.dailyRealized <= -RISK_LIMITS.dailyLossLimitUsd) {
      this.triggerLockout('Daily loss limit ($50.00) breached')
    }
    if (this.lockout && this.cooldownUntil != null && Date.now() >= this.cooldownUntil) {
      this.lockout = false
      this.lockReason = null
      this.cooldownUntil = null
    }

    this._streak = streak
    this._wins = wins
    this._losses = losses
  }

  private _streak: { kind: 'win' | 'loss' | 'none'; count: number } = { kind: 'none', count: 0 }
  private _wins = 0
  private _losses = 0

  private tick(): void {
    const nowSec = Math.floor(Date.now() / 1000)

    for (const r of this.rt.values()) {
      const spec = r.spec
      const prevBid = r.bid
      // Random-walk the bid, keep spread constant in points.
      let nb = r.bid + gauss() * spec.tickSigmaPts * spec.point
      if (nb <= 0) nb = r.bid
      r.bid = roundP(spec, nb)
      r.ask = roundP(spec, r.bid + spec.spreadPoints * spec.point)
      r.dir = r.bid > prevBid ? 'up' : r.bid < prevBid ? 'down' : 'flat'
      if (r.bid > r.dayHigh) r.dayHigh = r.bid
      if (r.bid < r.dayLow) r.dayLow = r.bid

      // Update the internal 1-minute base bar, then roll up to every TF.
      const m1 = r.base1m
      const bucket = Math.floor(nowSec / 60) * 60
      const last = m1[m1.length - 1]
      if (!last || last.time < bucket) {
        const bar: Candle = {
          time: bucket,
          open: last ? last.close : r.bid,
          high: Math.max(last ? last.close : r.bid, r.bid),
          low: Math.min(last ? last.close : r.bid, r.bid),
          close: r.bid,
        }
        m1.push(bar)
        if (m1.length > 1500) m1.shift()
      } else {
        last.close = r.bid
        if (r.bid > last.high) last.high = r.bid
        if (r.bid < last.low) last.low = r.bid
      }
      for (const tf of TIMEFRAMES) this.rollTf(r, tf)
    }

    this.checkTriggers(nowSec)
    this.recomputeRisk()
    this.emit()
  }

  private rollTf(r: SymbolRuntime, tf: Timeframe): void {
    const src = r.base1m
    const bar = src[src.length - 1]
    if (!bar) return
    const sec = TF_SECONDS[tf]
    const bucket = Math.floor(bar.time / sec) * sec
    const arr = r.series[tf]
    const last = arr[arr.length - 1]
    if (!last || last.time < bucket) {
      arr.push({ time: bucket, open: bar.open, high: bar.high, low: bar.low, close: bar.close })
      if (arr.length > 1200) arr.shift()
    } else {
      last.close = bar.close
      if (bar.high > last.high) last.high = bar.high
      if (bar.low < last.low) last.low = bar.low
    }
    const e: CandleEvent = { symbol: r.spec.symbol, tf, bar: { ...last! } }
    this.candleListeners.forEach((cb) => cb(e))
  }

  private checkTriggers(nowSec: number): void {
    // SL/TP hits on open positions.
    for (let i = this.positions.length - 1; i >= 0; i--) {
      const p = this.positions[i]
      const r = this.rt.get(p.symbol)!
      const bid = r.bid
      const ask = r.ask
      let hit: number | null = null
      if (p.type === 'BUY') {
        if (p.sl != null && bid <= p.sl) hit = p.sl
        else if (p.tp != null && bid >= p.tp) hit = p.tp
      } else {
        if (p.sl != null && ask >= p.sl) hit = p.sl
        else if (p.tp != null && ask <= p.tp) hit = p.tp
      }
      if (hit != null) {
        this.settlePosition(p, hit, nowSec)
        this.positions.splice(i, 1)
      }
    }
    // Pending order fills.
    for (let i = this.orders.length - 1; i >= 0; i--) {
      const o = this.orders[i]
      const r = this.rt.get(o.symbol)!
      const bid = r.bid
      const ask = r.ask
      const fills =
        (o.type === 'BUY_LIMIT' && ask <= o.entry) ||
        (o.type === 'SELL_LIMIT' && bid >= o.entry) ||
        (o.type === 'BUY_STOP' && ask >= o.entry) ||
        (o.type === 'SELL_STOP' && bid <= o.entry)
      if (fills) {
        this.orders.splice(i, 1)
        if (!this.lockout) {
          this.positions.push({
            id: nextId('P'),
            symbol: o.symbol,
            type: o.type.startsWith('BUY') ? 'BUY' : 'SELL',
            lots: o.lots,
            entry: o.entry,
            openTime: nowSec,
            sl: o.sl,
            tp: o.tp,
            swap: 0,
            commission: -COMMISSION_PER_LOT * o.lots,
            comment: o.comment || 'pending filled',
            fillPolicy: o.fillPolicy,
            expiration: o.expiration,
          })
        }
      }
    }
  }

  private buildSnapshot(): MarketSnapshot {
    const quotes: Quote[] = []
    let floating = 0
    let margin = 0
    for (const r of this.rt.values()) {
      quotes.push(this.quoteOf(r))
    }
    for (const p of this.positions) {
      const spec = getSpec(p.symbol)
      const r = this.rt.get(p.symbol)!
      const mark = p.type === 'BUY' ? r.bid : r.ask
      floating += positionPnlUsd(spec, p.type, p.entry, p.lots, mark) + p.swap
      margin += (mark * spec.contractSize * p.lots) / 500
    }
    const equity = this.balance + floating
    return {
      serverTime: Math.floor(Date.now() / 1000),
      status: 'connected-demo',
      account: {
        login: 51884021,
        label: 'FundedNext-Server 2',
        server: 'FundedNext-Server 2',
        leverage: 500,
        currency: 'USD',
        balance: this.balance,
        equity,
        margin,
        freeMargin: equity - margin,
        marginLevel: margin > 0 ? (equity / margin) * 100 : null,
      },
      quotes,
      positions: [...this.positions],
      orders: [...this.orders],
      deals: [...this.deals].sort((a, b) => b.time - a.time),
      closedPositions: [...this.closed].sort((a, b) => b.closeTime - a.closeTime),
      risk: {
        dailyRealizedUsd: this.dailyRealized,
        wins: this._wins,
        losses: this._losses,
        streak: this._streak,
        cooldownUntil: this.cooldownUntil,
        multiplier: 'OFF',
        openLots: this.openLots(),
        lockout: this.lockout,
        lockReason: this.lockReason,
      },
      limits: RISK_LIMITS,
    }
  }

  private emit(): void {
    this.snap = this.buildSnapshot()
    this.snapListeners.forEach((cb) => cb(this.snap))
  }

  // -- seeding -------------------------------------------------------------------

  private seed(): void {
    const nowSec = Math.floor(Date.now() / 1000)
    const dayStart = new Date()
    dayStart.setHours(0, 0, 0, 0)
    const dayOpenSec = Math.floor(dayStart.getTime() / 1000) + 3 * 3600 // 03:00 local open

    for (const spec of SYMBOL_SPECS) {
      // 1) Build 7 hours of M1 history ending now.
      const bars: Candle[] = []
      let price = spec.basePrice / (1 + spec.seedChangePct / 100)
      const startSec = nowSec - 7 * 3600
      for (let t = startSec; t <= nowSec; t += 60) {
        const drift = (spec.basePrice - price) * 0.002 // gentle pull to base
        const o = price
        let c = o + drift + gauss() * spec.m1SigmaPts * spec.point
        if (c <= 0) c = o
        const hi = Math.max(o, c) + Math.abs(gauss()) * spec.m1SigmaPts * 0.4 * spec.point
        const lo = Math.min(o, c) - Math.abs(gauss()) * spec.m1SigmaPts * 0.4 * spec.point
        bars.push({ time: Math.floor(t / 60) * 60, open: o, high: hi, low: Math.max(lo, 0.00001), close: c })
        price = c
      }
      // Force the last bar's close to the base price so quotes start there.
      if (bars.length > 0) {
        const lastBar = bars[bars.length - 1]
        lastBar.close = spec.basePrice
        lastBar.high = Math.max(lastBar.high, spec.basePrice)
        lastBar.low = Math.min(lastBar.low, spec.basePrice)
      }

      const dayOpen = roundP(spec, spec.basePrice / (1 + spec.seedChangePct / 100))
      let hi = spec.basePrice
      let lo = spec.basePrice
      for (const b of bars) {
        if (b.time >= dayOpenSec) {
          hi = Math.max(hi, b.high)
          lo = Math.min(lo, b.low)
        }
      }

      const r: SymbolRuntime = {
        spec,
        bid: spec.basePrice,
        ask: roundP(spec, spec.basePrice + spec.spreadPoints * spec.point),
        dir: 'flat',
        dayOpen,
        dayHigh: roundP(spec, hi * 1.0004),
        dayLow: roundP(spec, lo * 0.9996),
        series: { M3: [], M5: [], M15: [], H1: [], H4: [] },
        base1m: bars,
      }
      for (const tf of TIMEFRAMES) {
        const sec = TF_SECONDS[tf]
        let cur: Candle | null = null
        for (const b of bars) {
          const bucket = Math.floor(b.time / sec) * sec
          if (!cur || cur.time !== bucket) {
            cur = { time: bucket, open: b.open, high: b.high, low: b.low, close: b.close }
            r.series[tf].push(cur)
          } else {
            cur.high = Math.max(cur.high, b.high)
            cur.low = Math.min(cur.low, b.low)
            cur.close = b.close
          }
        }
        if (r.series[tf].length > 1200) r.series[tf] = r.series[tf].slice(-1200)
      }
      this.rt.set(spec.symbol, r)
    }

    // 2) Account history: deposit + 4 closed trades earlier today.
    this.balance = 6000
    this.deals.push({
      id: nextId('D'),
      time: dayOpenSec,
      symbol: '',
      kind: 'balance',
      lots: 0,
      price: 0,
      profit: 0,
      swap: 0,
      commission: 0,
      balance: 6000,
      comment: 'Deposit',
    })

    const seeds: Array<[string, 'BUY' | 'SELL', number, number, number, number, number]> = [
      // [symbol, dir, entry, exit, openAgoSec, closeAgoSec, lots]
      // XAUUSD: 0.70 price distance = 70 points Ã— $10/pt/lot Ã— 0.01 = -$7.00 (SL hit)
      ['XAUUSD', 'SELL', 3744.1, 3744.8, 5.4 * 3600, 4.9 * 3600, 0.01],
      // EURUSD: 270 points Ã— $1/pt/lot Ã— 0.03 = +$8.10
      ['EURUSD', 'BUY', 1.0782, 1.0809, 4.2 * 3600, 3.6 * 3600, 0.03],
      // USDJPY: 170 points Ã— $1/pt/lot Ã— 0.02 = +$3.40
      ['USDJPY', 'BUY', 150.85, 151.02, 3.1 * 3600, 2.4 * 3600, 0.02],
      // NDX100: 400 points Ã— $1/pt/lot Ã— 0.01 = +$4.00
      ['NDX100', 'SELL', 19920, 19880, 2.2 * 3600, 1.5 * 3600, 0.01],
    ]
    for (const [sym, dir, entry, exit, openAgo, closeAgo, lots] of seeds) {
      const spec = getSpec(sym)
      const profit = positionPnlUsd(spec, dir, entry, lots, exit)
      const commission = -COMMISSION_PER_LOT * lots
      const openTime = nowSec - openAgo
      const closeTime = nowSec - closeAgo
      this.balance += profit + commission
      const cp: ClosedPosition = {
        id: nextId('P'),
        symbol: sym,
        type: dir,
        lots,
        entry: roundP(spec, entry),
        exit: roundP(spec, exit),
        openTime,
        closeTime,
        sl: dir === 'BUY' ? roundP(spec, entry - usdToPoints(spec, 7, lots) * spec.point) : roundP(spec, entry + usdToPoints(spec, 7, lots) * spec.point),
        tp: dir === 'BUY' ? roundP(spec, entry + usdToPoints(spec, 10.5, lots) * spec.point) : roundP(spec, entry - usdToPoints(spec, 10.5, lots) * spec.point),
        profit,
        swap: 0,
        commission,
      }
      this.closed.push(cp)
      this.deals.push({
        id: nextId('D'),
        time: openTime,
        symbol: sym,
        kind: dir === 'BUY' ? 'buy' : 'sell',
        lots,
        price: cp.entry,
        profit: 0,
        swap: 0,
        commission,
        balance: this.balance,
        comment: 'in',
      })
      this.deals.push({
        id: nextId('D'),
        time: closeTime,
        symbol: sym,
        kind: dir === 'BUY' ? 'sell' : 'buy',
        lots,
        price: cp.exit,
        profit,
        swap: 0,
        commission: 0,
        balance: this.balance,
        comment: 'out',
      })
    }

    // 2b) One canceled pending order so History â†’ Orders is not empty.
    this.deals.push({
      id: nextId('D'),
      time: nowSec - 40 * 60,
      symbol: 'EURUSD',
      kind: 'sell',
      lots: 0.01,
      price: 1.089,
      profit: 0,
      swap: 0,
      commission: 0,
      balance: this.balance,
      comment: 'canceled',
    })

    // 3) One open position + one pending order so every list is alive.
    const gold = this.rt.get('XAUUSD')!
    this.positions.push({
      id: nextId('P'),
      symbol: 'XAUUSD',
      type: 'BUY',
      lots: 0.01,
      entry: 3748.9,
      openTime: nowSec - 25 * 60,
      sl: 3748.2, // 70 pts â†’ -$7.00 (Max Risk/Trade)
      tp: 3749.95, // 105 pts â†’ +$10.50 (Min R:R 1:1.5)
      swap: 0,
      commission: -COMMISSION_PER_LOT * 0.01,
      comment: '',
    })
    this.orders.push({
      id: nextId('O'),
      symbol: 'XAUUSD',
      type: 'BUY_LIMIT',
      lots: 0.01,
      entry: roundP(gold.spec, gold.bid - 260 * gold.spec.point),
      sl: roundP(gold.spec, gold.bid - 260 * gold.spec.point - 70 * gold.spec.point),
      tp: roundP(gold.spec, gold.bid - 260 * gold.spec.point + 105 * gold.spec.point),
      placedTime: nowSec - 8 * 60,
      comment: '',
    })
  }
}

// ---------------------------------------------------------------------------
// Live backend â€” REST client for the Python/MT5 bridge
// ---------------------------------------------------------------------------

/** Accepts "https://host", "https://host/" and "https://host/v1" entry styles. */
function normalizeBaseUrl(url: string): string {
  let u = (url || '').trim().replace(/\/+$/, '')
  if (u.toLowerCase().endsWith('/v1')) u = u.slice(0, -3)
  return u
}

const TF_TO_API: Record<Timeframe, string> = {
  M3: '3m',
  M5: '5m',
  M15: '15m',
  H1: '1h',
  H4: '4h',
}

interface BridgeCandle {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

interface LiveSpec {
  symbol: string
  title: string
  digits: number
  point: number
  valuePerPointPerLot: number
  contractSize: number
}

type BridgeSnapshot = MarketSnapshot & { specs?: LiveSpec[] }

async function jfetch<T>(url: string, token: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + token,
      ...(init?.headers ?? {}),
    },
  })
  const text = await r.text()
  let data: unknown = {}
  try {
    data = text ? JSON.parse(text) : {}
  } catch {
    data = {}
  }
  if (!r.ok) throw new Error((data as { detail?: string }).detail || `HTTP ${r.status}`)
  return data as T
}

/**
 * The TradingApi interface is synchronous for order actions, so trading calls
 * use XMLHttpRequest in synchronous mode. They are rare, user-initiated and
 * small â€” the sub-second block is the price of real server-side validation
 * (risk rejections arrive in the returned ApiResult, not later via toast).
 */
function syncCall<T = undefined>(
  method: 'POST' | 'PATCH' | 'DELETE',
  url: string,
  token: string,
  body?: unknown,
): ApiResult<T> {
  try {
    const xhr = new XMLHttpRequest()
    xhr.open(method, url, false)
    xhr.setRequestHeader('Content-Type', 'application/json')
    xhr.setRequestHeader('Authorization', 'Bearer ' + token)
    xhr.send(body === undefined ? undefined : JSON.stringify(body))
    let data: { ok?: boolean; id?: string; error?: string; detail?: string } = {}
    try {
      data = xhr.responseText ? JSON.parse(xhr.responseText) : {}
    } catch {
      /* non-JSON body */
    }
    if (xhr.status >= 200 && xhr.status < 300 && data.ok !== false) {
      return { ok: true, id: data.id, data: (data as unknown) as T }
    }
    return { ok: false, error: data.error || data.detail || `HTTP ${xhr.status}` }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

export class LiveTradingApi implements TradingApi {
  private snapListeners = new Set<(s: MarketSnapshot) => void>()
  private candleListeners = new Set<(e: CandleEvent) => void>()
  private snap: MarketSnapshot
  private series = new Map<string, Candle[]>()
  private focus: { symbol: string; tf: Timeframe } = { symbol: 'XAUUSD', tf: 'M5' }
  private timers: ReturnType<typeof setInterval>[] = []
  private specsPatched = false

  constructor(private settings: ConnectionSettings) {
    this.snap = {
      serverTime: Math.floor(Date.now() / 1000),
      status: 'disconnected',
      account: {
        login: 0,
        label: 'connectingâ€¦',
        server: normalizeBaseUrl(settings.apiBaseUrl) || 'â€”',
        leverage: 0,
        currency: 'USD',
        balance: 0,
        equity: 0,
        margin: 0,
        freeMargin: 0,
        marginLevel: null,
      },
      quotes: [],
      positions: [],
      orders: [],
      deals: [],
      closedPositions: [],
      risk: {
        dailyRealizedUsd: 0,
        wins: 0,
        losses: 0,
        streak: { kind: 'none', count: 0 },
        cooldownUntil: null,
        multiplier: 'OFF',
        openLots: 0,
        lockout: false,
        lockReason: null,
      },
      limits: RISK_LIMITS,
    }
  }

  private get base(): string {
    return normalizeBaseUrl(this.settings.apiBaseUrl)
  }

  private get token(): string {
    return this.settings.token
  }

  start(): void {
    void this.pollSnapshot()
    void this.pollFocus()
    this.timers.push(setInterval(() => void this.pollSnapshot(), 1000))
    this.timers.push(setInterval(() => void this.pollFocus(), 1500))
  }

  stop(): void {
    for (const t of this.timers) clearInterval(t)
    this.timers = []
  }

  getSnapshot(): MarketSnapshot {
    return this.snap
  }

  subscribe(cb: (s: MarketSnapshot) => void): () => void {
    this.snapListeners.add(cb)
    return () => this.snapListeners.delete(cb)
  }

  onCandle(cb: (e: CandleEvent) => void): () => void {
    this.candleListeners.add(cb)
    return () => this.candleListeners.delete(cb)
  }

  getSeries(symbol: string, tf: Timeframe): Candle[] {
    this.focus = { symbol, tf }
    const cached = this.series.get(symbol + '|' + tf)
    if (!cached || cached.length === 0) {
      void this.fetchSeries(symbol, tf, true)
      return cached ?? []
    }
    return cached
  }

  private emitCandle(symbol: string, tf: Timeframe, bar: Candle): void {
    const e: CandleEvent = { symbol, tf, bar }
    for (const cb of this.candleListeners) cb(e)
  }

  private async fetchSeries(symbol: string, tf: Timeframe, emitAll: boolean): Promise<void> {
    const key = symbol + '|' + tf
    try {
      const d = await jfetch<{ candles: BridgeCandle[] }>(
        `${this.base}/v1/chart?symbol=${encodeURIComponent(symbol)}&timeframe=${TF_TO_API[tf]}`,
        this.token,
      )
      const bars: Candle[] = d.candles.map((c) => ({
        time: c.time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
      const prev = this.series.get(key) ?? []
      const lastTime = emitAll || prev.length === 0 ? -1 : prev[prev.length - 1].time
      this.series.set(key, bars)
      for (const bar of bars) {
        if (bar.time > lastTime) this.emitCandle(symbol, tf, bar)
      }
    } catch {
      /* transient â€” the next poll retries */
    }
  }

  private async pollFocus(): Promise<void> {
    const { symbol, tf } = this.focus
    if (!this.series.has(symbol + '|' + tf)) return
    await this.fetchSeries(symbol, tf, false)
  }

  private async pollSnapshot(): Promise<void> {
    try {
      const s = await jfetch<BridgeSnapshot>(`${this.base}/v1/snapshot`, this.token)
      this.snap = s
      if (!this.specsPatched && s.specs && s.specs.length > 0) {
        this.patchSpecs(s.specs)
        this.specsPatched = true
      }
      for (const cb of this.snapListeners) cb(s)
    } catch {
      if (this.snap.status !== 'disconnected') {
        this.snap = { ...this.snap, status: 'disconnected' }
        for (const cb of this.snapListeners) cb(this.snap)
      }
    }
  }

  /** Replace simulator reference data with real broker specs so $ math matches. */
  private patchSpecs(specs: LiveSpec[]): void {
    for (const sp of specs) {
      const target = SYMBOL_SPECS.find((x) => x.symbol === sp.symbol)
      if (!target) continue
      target.title = sp.title
      target.digits = sp.digits
      target.point = sp.point
      target.valuePerPointPerLot = sp.valuePerPointPerLot
      target.contractSize = sp.contractSize
    }
  }

  placeOrder(req: NewOrderRequest): ApiResult<{ id: string }> {
    const res = syncCall<{ id: string }>(
      'POST',
      `${this.base}/v1/orders`,
      this.token,
      {
        symbol: req.symbol,
        direction: req.direction,
        orderType: req.orderType,
        lots: req.lots,
        price: req.price ?? undefined,
        sl: req.sl ?? undefined,
        tp: req.tp ?? undefined,
        comment: req.comment ?? undefined,
        traderId: this.settings.traderId || 'operator',
      },
    )
    if (res.ok) void this.pollSnapshot()
    return res
  }

  closePosition(id: string): ApiResult {
    const res = syncCall('POST', `${this.base}/v1/positions/${encodeURIComponent(id)}/close`, this.token)
    if (res.ok) void this.pollSnapshot()
    return res
  }

  modifyPosition(id: string, levels: { sl?: number | null; tp?: number | null }): ApiResult {
    // Only send the legs the caller actually changed. The bridge preserves any
    // omitted leg from the broker position, so a partial SL drag can never
    // silently clear the TP (or vice versa).
    const body: Record<string, number | null> = {}
    if ('sl' in levels) body.sl = levels.sl ?? null
    if ('tp' in levels) body.tp = levels.tp ?? null
    const res = syncCall(
      'PATCH',
      `${this.base}/v1/positions/${encodeURIComponent(id)}`,
      this.token,
      body,
    )
    if (res.ok) void this.pollSnapshot()
    return res
  }

  cancelOrder(id: string): ApiResult {
    const res = syncCall('DELETE', `${this.base}/v1/orders/${encodeURIComponent(id)}`, this.token)
    if (res.ok) void this.pollSnapshot()
    return res
  }

  simulateDailyLossLockout(): void {
    /* demo-only feature â€” no-op against the live backend */
  }
}

// ---------------------------------------------------------------------------
// Factory â€” the ONLY place that decides which backend is active
// ---------------------------------------------------------------------------

export function createTradingApi(settings: ConnectionSettings): TradingApi {
  if (settings.mode === 'live' && settings.apiBaseUrl) {
    return new LiveTradingApi(settings)
  }
  return new SimulatedTradingApi()
}
