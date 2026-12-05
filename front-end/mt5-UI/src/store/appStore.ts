import { create } from 'zustand'
import type {
  MarketSnapshot,
  OrderType,
  Timeframe,
  TradingApi,
} from '../types/trading'
import { createTradingApi, getSpec, positionPnlUsd } from '../services/tradingApi'
import type { ConnectionSettings } from '../types/trading'

export type TabId = 'quotes' | 'charts' | 'trade' | 'history' | 'risk'

export interface OrderSheetState {
  open: boolean
  symbol?: string
  orderType?: OrderType
}

interface Toast {
  msg: string
  kind: 'ok' | 'err' | 'info'
}

interface AppState {
  // -- connection settings (Manage Accounts modal) --------------------------
  settings: ConnectionSettings
  patchSettings: (p: Partial<ConnectionSettings>) => void

  // -- navigation -------------------------------------------------------------
  tab: TabId
  setTab: (t: TabId) => void
  drawerOpen: boolean
  setDrawerOpen: (v: boolean) => void
  manageOpen: boolean
  setManageOpen: (v: boolean) => void

  // -- chart / symbol context ---------------------------------------------------
  activeSymbol: string
  setActiveSymbol: (s: string) => void
  timeframe: Timeframe
  setTimeframe: (t: Timeframe) => void
  ema20: boolean
  setEma20: (v: boolean) => void
  symbolOrder: string[]
  moveSymbol: (symbol: string, dir: -1 | 1) => void
  hiddenSymbols: string[]
  toggleSymbolVisible: (symbol: string) => void

  // -- modals -------------------------------------------------------------------
  orderSheet: OrderSheetState
  openOrderSheet: (symbol?: string, orderType?: OrderType) => void
  closeOrderSheet: () => void
  propsSymbol: string | null
  setPropsSymbol: (s: string | null) => void

  // -- toast ----------------------------------------------------------------------
  toast: Toast | null
  notify: (msg: string, kind?: Toast['kind']) => void

  // -- live market snapshot (pushed by tradingApi) ---------------------------------
  snap: MarketSnapshot
}

const STORE_KEY = 'mt5ui.settings'

const INITIAL_SETTINGS: ConnectionSettings = {
  apiBaseUrl: typeof location !== 'undefined' ? location.origin : '',
  token: '',
  traderId: 'operator',
  mode: 'demo',
  chartTheme: 'bullbear',
  showAskLine: true,
}

function loadSettings(): ConnectionSettings {
  let s = { ...INITIAL_SETTINGS }
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (raw) s = { ...s, ...(JSON.parse(raw) as Partial<ConnectionSettings>) }
  } catch {
    /* corrupt state — fall back to defaults */
  }
  return s
}

/**
 * One-tap live bootstrap: opening /app?token=… switches straight into Live API
 * mode, persists it, and scrubs the secret from the URL. After the first visit
 * the saved settings keep the terminal in live mode automatically.
 */
function bootstrapSettings(): ConnectionSettings {
  let s = loadSettings()
  try {
    const q = new URLSearchParams(location.search)
    const t = q.get('token')
    if (t) {
      s = { ...s, token: t, mode: 'live' }
      persistSettings(s)
      history.replaceState(null, '', location.pathname)
    }
  } catch {
    /* URL API unavailable — keep loaded settings */
  }
  return s
}

function persistSettings(s: ConnectionSettings): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(s))
  } catch {
    /* storage unavailable */
  }
}

/**
 * The single API instance the whole app talks to. Swapping simulation → live
 * backend happens inside src/services/tradingApi.ts (createTradingApi); the
 * binding is live so every importer picks up a recreated instance.
 */
export let api: TradingApi = createTradingApi(bootstrapSettings())
let unsubSnap: () => void = api.subscribe((snap) => useApp.setState({ snap }))
api.start()

/** Rebuild the API client after connection settings changed (mode/URL/token). */
export function recreateApi(): void {
  api.stop()
  unsubSnap()
  api = createTradingApi(useApp.getState().settings)
  unsubSnap = api.subscribe((snap) => useApp.setState({ snap }))
  useApp.setState({ snap: api.getSnapshot() })
  api.start()
}

let toastTimer: ReturnType<typeof setTimeout> | null = null

export const useApp = create<AppState>((set, get) => ({
  settings: loadSettings(),
  patchSettings: (p) => {
    const prev = get().settings
    set((s) => ({ settings: { ...s.settings, ...p } }))
    const next = get().settings
    persistSettings(next)
    if (
      next.mode !== prev.mode ||
      next.apiBaseUrl !== prev.apiBaseUrl ||
      next.token !== prev.token ||
      next.traderId !== prev.traderId
    ) {
      recreateApi()
    }
  },

  // MT5 opens on the chart of the last active symbol, not the watchlist.
  tab: 'charts',
  setTab: (t) => set({ tab: t, drawerOpen: false }),
  drawerOpen: false,
  setDrawerOpen: (v) => set({ drawerOpen: v }),
  manageOpen: false,
  setManageOpen: (v) => set({ manageOpen: v }),

  activeSymbol: 'XAUUSD',
  setActiveSymbol: (sym) => set({ activeSymbol: sym }),
  timeframe: 'M5',
  setTimeframe: (t) => set({ timeframe: t }),
  ema20: false,
  setEma20: (v) => set({ ema20: v }),
  symbolOrder: ['XAUUSD', 'NDX100', 'SPX500', 'EURUSD', 'USDJPY'],
  moveSymbol: (symbol, dir) =>
    set((s) => {
      const arr = [...s.symbolOrder]
      const i = arr.indexOf(symbol)
      const j = i + dir
      if (i < 0 || j < 0 || j >= arr.length) return s
      ;[arr[i], arr[j]] = [arr[j], arr[i]]
      return { symbolOrder: arr }
    }),
  hiddenSymbols: [],
  toggleSymbolVisible: (symbol) =>
    set((s) => ({
      hiddenSymbols: s.hiddenSymbols.includes(symbol)
        ? s.hiddenSymbols.filter((x) => x !== symbol)
        : [...s.hiddenSymbols, symbol],
    })),

  orderSheet: { open: false },
  openOrderSheet: (symbol, orderType) =>
    set({ orderSheet: { open: true, symbol, orderType }, propsSymbol: null }),
  closeOrderSheet: () => set((s) => ({ orderSheet: { ...s.orderSheet, open: false } })),
  propsSymbol: null,
  setPropsSymbol: (sym) => set({ propsSymbol: sym }),

  toast: null,
  notify: (msg, kind = 'info') => {
    if (toastTimer) clearTimeout(toastTimer)
    set({ toast: { msg, kind } })
    toastTimer = setTimeout(() => set({ toast: null }), 2600)
  },

  snap: api.getSnapshot(),
}))

/** Convenience selectors */
export const useQuote = (symbol: string) =>
  useApp((s) => s.snap.quotes.find((q) => q.symbol === symbol))

/** Total floating P&L (USD) across open positions — drives the Trade badge. */
export const useNetPnl = () =>
  useApp((s) => {
    let pnl = 0
    for (const p of s.snap.positions) {
      const q = s.snap.quotes.find((x) => x.symbol === p.symbol)
      if (!q) continue
      const mark = p.type === 'BUY' ? q.bid : q.ask
      pnl += positionPnlUsd(getSpec(p.symbol), p.type, p.entry, p.lots, mark) + p.swap
    }
    return pnl
  })