/** MT5-style number / price formatting helpers. All money is USD. */

/** "3749.46" → "3 749.46" (MT5 uses thin space grouping). */
export function groupPrice(value: number, digits: number): string {
  const s = Math.abs(value).toFixed(digits)
  const [int, frac] = s.split('.')
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return (value < 0 ? '-' : '') + grouped + (frac ? '.' + frac : '')
}

/** Money with sign, e.g. "+$10.50" / "-$7.00". */
export function fmtUsd(v: number, withSign = false): string {
  const sign = v < 0 ? '-' : withSign && v > 0 ? '+' : ''
  return `${sign}$${Math.abs(v)
    .toFixed(2)
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`
}

/** Signed points, e.g. "+9070". */
export function fmtPoints(v: number): string {
  const r = Math.round(v)
  return `${r > 0 ? '+' : ''}${r}`
}

export function fmtPct(v: number): string {
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`
}

export function fmtLots(v: number): string {
  return v.toFixed(2)
}

/** Unix seconds → "22:30:39" (server clock). */
export function fmtClock(unixSec: number): string {
  const d = new Date(unixSec * 1000)
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}

/** Unix seconds → "22:30" (HH:MM). */
export function fmtHM(unixSec: number): string {
  const d = new Date(unixSec * 1000)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** Timeframe length in seconds (for the bar-close countdown). */
export const TF_SECONDS: Record<string, number> = { M3: 180, M5: 300, M15: 900, H1: 3600, H4: 14400 }

/** Unix seconds → "2026.09.21 12:34:23" (MT5 history timestamps). */
export function fmtFull(unixSec: number): string {
  const d = new Date(unixSec * 1000)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

/** Plain grouped number without currency symbol, e.g. "6 041.61". */
export function fmtPlain(v: number, digits = 2): string {
  return groupPrice(v, digits)
}

/** Unix seconds → "dd.MM hh:mm" for history rows. */
export function fmtDateShort(unixSec: number): string {
  const d = new Date(unixSec * 1000)
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} ${fmtHM(unixSec)}`
}

/** "1m 32s" countdown from ms remaining. */
export function fmtCountdown(ms: number): string {
  if (ms <= 0) return '0s'
  const s = Math.ceil(ms / 1000)
  const m = Math.floor(s / 60)
  const r = s % 60
  return m > 0 ? `${m}m ${r}s` : `${r}s`
}

/** Split "1.08136" into base + final pipette digit, e.g. ["1.0813", "6"]. */
export function splitPipette(value: number, digits: number): [string, string] {
  const s = Math.abs(value).toFixed(digits)
  return [s.slice(0, -1), s.slice(-1)]
}