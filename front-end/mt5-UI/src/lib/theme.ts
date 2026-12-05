/**
 * Single source of truth for colors that must be plain strings
 * (lightweight-charts options, canvas painting, icon brand tints).
 * Mirrors the Tailwind tokens in tailwind.config.js — keep both in sync.
 */

export const C = {
  chartBg: '#0B0E11',
  grid: '#161B22',
  hair: '#1F1F23',
  panel: '#1C1C1E',
  pill: '#262629',
  txt2: '#8E8E93',
  leader: '#3A3A3E',
  leaderDot: '#5F5F67',
  blue: '#2979FF',
  red: '#FF3B30',
  bid: '#26A69A',
  ask: '#EF5350',
  sl: '#FF9500',
  tp: '#34C759',
  white: '#FFFFFF',
} as const

export type ChartTheme = 'classic' | 'bullbear'

export interface CandlePalette {
  upColor: string
  downColor: string
  borderVisible: boolean
  borderColor: string
  wickUpColor: string
  wickDownColor: string
}

/** MT5 classic: white bullish / black bearish candles with gray outline. */
export const CLASSIC_CANDLES: CandlePalette = {
  upColor: C.white,
  downColor: C.txt2, // solid mid-gray bearish bodies, like MT5 classic
  borderVisible: false,
  borderColor: C.txt2,
  wickUpColor: C.white,
  wickDownColor: C.txt2,
}

/** Bull/Bear: teal & red like TradingView defaults. */
export const BULLBEAR_CANDLES: CandlePalette = {
  upColor: C.bid,
  downColor: C.ask,
  borderVisible: false,
  borderColor: C.bid,
  wickUpColor: C.bid,
  wickDownColor: C.ask,
}

export function candlePalette(theme: ChartTheme): CandlePalette {
  return theme === 'classic' ? CLASSIC_CANDLES : BULLBEAR_CANDLES
}

/** Brand tints for the circular symbol icons on the Quotes tab. */
export const SYMBOL_ICONS: Record<string, { bg: string; fg: string; label: string }> = {
  XAUUSD: { bg: '#FFD60A', fg: '#000000', label: 'X' },
  NDX100: { bg: C.blue, fg: '#FFFFFF', label: 'N' },
  SPX500: { bg: '#34C759', fg: '#000000', label: 'S' },
  EURUSD: { bg: '#5E5CE6', fg: '#FFFFFF', label: '€' },
  USDJPY: { bg: C.sl, fg: '#000000', label: '¥' },
}

export function symbolIcon(symbol: string): { bg: string; fg: string; label: string } {
  return SYMBOL_ICONS[symbol] ?? { bg: C.pill, fg: '#FFFFFF', label: symbol.slice(0, 1) }
}