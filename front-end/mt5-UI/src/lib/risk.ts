import type { Direction, RiskLimits, SymbolSpec } from '../types/trading'
import { fmtUsd } from './format'

/**
 * The risk policy. The UI displays these as READ-ONLY; the authoritative
 * enforcement lives in the backend. The frontend mirrors them here so the
 * execution buttons can be disabled *before* a request is ever sent.
 */
export const RISK_LIMITS: RiskLimits = {
  riskPerTradeUsd: 7.0,
  maxLotsPerTrade: 0.5,
  maxExposureLots: 1.0,
  maxConcurrentPositions: 5,
  dailyLossLimitUsd: 50.0,
  minRewardRisk: 1.5,
  stopLossRequired: true,
  allowedSymbols: ['EURUSD', 'USDJPY', 'XAUUSD', 'NDX100', 'SPX500'],
}

export interface Violation {
  code: string
  msg: string
}

export interface LevelMath {
  /** |entry − sl| converted to USD for the given lot size. */
  riskUsd: number
  rewardUsd: number
  /** reward / risk, e.g. 1.5 for 1:1.5 (0 when risk is 0). */
  rr: number
  slPoints: number
  tpPoints: number
}

/** Distance in points between two prices. */
export function priceToPoints(spec: SymbolSpec, a: number, b: number): number {
  return Math.abs(a - b) / spec.point
}

/** USD value of `points` distance for `lots` lots. */
export function pointsToUsd(spec: SymbolSpec, points: number, lots: number): number {
  return points * spec.valuePerPointPerLot * lots
}

/** USD distance that equals `usd` of risk for `lots` lots. */
export function usdToPoints(spec: SymbolSpec, usd: number, lots: number): number {
  return usd / (spec.valuePerPointPerLot * lots)
}

/**
 * Compute risk / reward / R:R for an order at `entry` with SL & TP levels.
 * `sl`/`tp` may be null (then reward or risk is reported as 0).
 */
export function calcLevels(
  spec: SymbolSpec,
  direction: Direction,
  entry: number,
  sl: number | null,
  tp: number | null,
  lots: number,
): LevelMath {
  const slPoints = sl != null ? priceToPoints(spec, entry, sl) : 0
  const tpPoints = tp != null ? priceToPoints(spec, entry, tp) : 0
  const riskUsd = pointsToUsd(spec, slPoints, lots)
  const rewardUsd = pointsToUsd(spec, tpPoints, lots)
  const rr = riskUsd > 0 ? rewardUsd / riskUsd : 0
  return { riskUsd, rewardUsd, rr, slPoints, tpPoints }
}

/**
 * Auto-populate SL/TP for a fresh order, per policy:
 *  - SL  = 100% of Max Risk/Trade ($7.00)
 *  - TP  = Min R:R (1:1.5 → $10.50)
 */
export function autoLevels(
  spec: SymbolSpec,
  direction: Direction,
  entry: number,
  lots: number,
): { sl: number; tp: number } {
  const slPts = usdToPoints(spec, RISK_LIMITS.riskPerTradeUsd, lots)
  const tpPts = slPts * RISK_LIMITS.minRewardRisk
  const sign = direction === 'BUY' ? 1 : -1
  const round = (p: number) => Number(p.toFixed(spec.digits))
  return {
    sl: round(entry - sign * slPts * spec.point),
    tp: round(entry + sign * tpPts * spec.point),
  }
}

export interface ValidateCtx {
  spec: SymbolSpec
  direction: Direction
  lots: number
  entry: number
  sl: number | null
  tp: number | null
  /** Total lots of already-open positions (exposure check). */
  openLots?: number
  /** Number of already-open positions (concurrency check). */
  openCount?: number
  /** True when a global lockout banner is active. */
  locked?: boolean
}

/**
 * Single source of truth for frontend execution guards. Returns [] when the
 * order is compliant. Mirrors (and must stay in sync with) backend rules.
 */
export function validateOrder(ctx: ValidateCtx): Violation[] {
  const { spec, direction, lots, entry, sl, tp } = ctx
  const v: Violation[] = []

  if (ctx.locked) {
    v.push({
      code: 'LOCKOUT',
      msg: '⛔ Trading disabled — daily loss limit breached. Cooldown active.',
    })
  }
  if (!RISK_LIMITS.allowedSymbols.includes(spec.symbol)) {
    v.push({ code: 'SYMBOL', msg: `⚠️ ${spec.symbol} is not in the allowed symbol list` })
  }
  if (lots <= 0) {
    v.push({ code: 'LOTS', msg: '⚠️ Volume must be greater than 0' })
  } else if (lots > RISK_LIMITS.maxLotsPerTrade) {
    v.push({
      code: 'LOTS',
      msg: `⚠️ Volume (${lots.toFixed(2)}) exceeds Max lots/trade (${RISK_LIMITS.maxLotsPerTrade.toFixed(2)})`,
    })
  }
  if (ctx.openCount != null && ctx.openCount >= RISK_LIMITS.maxConcurrentPositions) {
    v.push({
      code: 'CONCURRENT',
      msg: `⚠️ Max concurrent positions reached (${RISK_LIMITS.maxConcurrentPositions})`,
    })
  }
  if (ctx.openLots != null && ctx.openLots + lots > RISK_LIMITS.maxExposureLots + 1e-9) {
    v.push({
      code: 'EXPOSURE',
      msg: `⚠️ Exposure would exceed Max exposure (${RISK_LIMITS.maxExposureLots.toFixed(2)} lots)`,
    })
  }
  if (RISK_LIMITS.stopLossRequired && sl == null) {
    v.push({ code: 'SL_REQ', msg: '⚠️ Stop Loss is REQUIRED on every order' })
  }
  if (tp == null) {
    v.push({ code: 'TP_REQ', msg: '⚠️ Take Profit is REQUIRED on every order' })
  }

  const m = calcLevels(spec, direction, entry, sl, tp, Math.max(lots, 0.01))

  if (sl != null) {
    const wrongSide = direction === 'BUY' ? sl >= entry : sl <= entry
    if (wrongSide) {
      v.push({
        code: 'SL_SIDE',
        msg: `⚠️ Stop Loss must be ${direction === 'BUY' ? 'below' : 'above'} the entry price`,
      })
    } else if (m.riskUsd > RISK_LIMITS.riskPerTradeUsd + 1e-9) {
      v.push({
        code: 'SL_RISK',
        msg: `⚠️ Stop Loss risk (${fmtUsd(m.riskUsd)}) exceeds Max Risk/Trade (${fmtUsd(RISK_LIMITS.riskPerTradeUsd)})`,
      })
    }
  }
  if (tp != null) {
    const wrongSide = direction === 'BUY' ? tp <= entry : tp >= entry
    if (wrongSide) {
      v.push({
        code: 'TP_SIDE',
        msg: `⚠️ Take Profit must be ${direction === 'BUY' ? 'above' : 'below'} the entry price`,
      })
    } else if (m.rr < RISK_LIMITS.minRewardRisk - 1e-9 && m.riskUsd > 0) {
      v.push({
        code: 'RR',
        msg: `⚠️ R:R (1:${m.rr.toFixed(2)}) is below minimum 1:${RISK_LIMITS.minRewardRisk.toFixed(2)}`,
      })
    }
  }
  return v
}

/** Margin estimate used by the New Order sheet (leverage 1:500). */
export function estimateMargin(spec: SymbolSpec, price: number, lots: number): number {
  return (price * spec.contractSize * lots) / 500
}