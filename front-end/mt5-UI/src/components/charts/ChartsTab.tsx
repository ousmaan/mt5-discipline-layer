import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CandlestickSeries,
  ColorType,
  createChart,
  CrosshairMode,
  LineSeries,
  type CandlestickData,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type LineData,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts'
import {
  DrawingManager,
  factoryStyleFor,
  setDefaultStyleOverride,
  type Drawing,
  type DrawingKind,
} from 'lightweight-charts-drawing'
import {
  ChevronDown,
  ChevronUp,
  ChevronsRight,
  Clock,
  Crosshair,
  FunctionSquare,
  Menu,
  Minus,
  MousePointer2,
  Square,
  SquarePlus,
  Target,
  Trash2,
} from 'lucide-react'
import { api, useApp } from '../../store/appStore'
import { getSpec } from '../../services/tradingApi'
import { TIMEFRAMES, type Direction, type OrderType, type Timeframe } from '../../types/trading'
import { autoLevels, calcLevels, usdToPoints, validateOrder, RISK_LIMITS, type Violation } from '../../lib/risk'
import { fmtUsd, groupPrice, TF_SECONDS } from '../../lib/format'
import { C, candlePalette, symbolIcon } from '../../lib/theme'
import NumField from '../common/NumField'
import Sheet from '../common/Sheet'
import type { Candle } from '../../types/trading'

// ---------------------------------------------------------------------------
// Pending-order draft (chart trading mode)
// ---------------------------------------------------------------------------

type PendingType = 'BUY_LIMIT' | 'SELL_LIMIT' | 'BUY_STOP' | 'SELL_STOP'

interface PendingDraft {
  orderType: PendingType
  lots: number
  entry: number
  sl: number | null
  tp: number | null
  slOn: boolean
  tpOn: boolean
}

const PENDING_LABEL: Record<PendingType, string> = {
  BUY_LIMIT: 'Buy Limit',
  SELL_LIMIT: 'Sell Limit',
  BUY_STOP: 'Buy Stop',
  SELL_STOP: 'Sell Stop',
}

/** A draggable overlay line: a pending-order draft level or an open position's SL/TP. */
type DragTarget =
  | { kind: 'draft'; level: 'entry' | 'sl' | 'tp' }
  | { kind: 'pos'; id: string; level: 'sl' | 'tp' }

// ---------------------------------------------------------------------------
// Chart drawings (lightweight-charts-drawing)
// ---------------------------------------------------------------------------

/** The tools exposed by the rail. The library ships 86; these are the three
 *  the desk asked for, plus the select/pan pointer (null). */
const DRAW_TOOLS: Array<{ id: DrawingKind | null; label: string }> = [
  { id: 'horizontal-line', label: 'Horizontal line' },
  { id: 'vertical-line', label: 'Vertical line' },
  { id: 'rectangle', label: 'Rectangle' },
]

const DRAW_LINE = 'rgba(255,255,255,0.5)' // white, 50 % opacity
const DRAW_FILL = '#FFFFFF' // fill colour — opacity comes from `transparency`
const DRAW_NO_BORDER = 'rgba(255,255,255,0)' // fully transparent stroke

/** Theme the library defaults once, globally (lazy — only for our tools).
 *  `factoryStyleFor` (not `defaultStyleFor`) is required here: the latter
 *  applies this very override and would recurse forever. */
setDefaultStyleOverride((kind) => {
  if (kind === 'horizontal-line' || kind === 'vertical-line') {
    return { ...factoryStyleFor(kind as DrawingKind), color: DRAW_LINE, textColor: DRAW_LINE }
  }
  if (kind === 'rectangle') {
    return {
      ...factoryStyleFor(kind as DrawingKind),
      color: DRAW_NO_BORDER, // border removed entirely
      width: 0,
      backgroundColor: DRAW_FILL,
      transparency: 85, // opacity = (100 − 85) / 100 = 15 %
    }
  }
  return undefined
})

const drawingsKey = (symbol: string) => `st.drawings.v1:${symbol}`

/** Re-apply the house style to a saved drawing (geometry untouched), so
 *  drawings made before a colour change pick up the new palette. */
function themedDrawing(d: Drawing): Drawing {
  if (d.kind === 'rectangle') {
    return {
      ...d,
      style: {
        ...d.style,
        color: DRAW_NO_BORDER,
        width: 0,
        backgroundColor: DRAW_FILL,
        transparency: 85,
      },
    }
  }
  if (d.kind === 'horizontal-line' || d.kind === 'vertical-line') {
    return { ...d, style: { ...d.style, color: DRAW_LINE, textColor: DRAW_LINE } }
  }
  return d
}

/** Load a symbol's saved drawings and normalise their palette. */
function loadDrawings(dm: DrawingManager, symbol: string) {
  try {
    dm.importJSON(localStorage.getItem(drawingsKey(symbol)) ?? '[]')
  } catch {
    dm.importJSON('[]')
    return
  }
  for (const d of [...dm.drawings()]) {
    const themed = themedDrawing(d)
    if (themed !== d) dm.update(themed)
  }
  // Persist the normalised styles so storage matches what is drawn.
  try {
    localStorage.setItem(drawingsKey(symbol), dm.exportJSON())
  } catch {
    /* ignore */
  }
}

/** Icon per tool — `null` is the select/pan pointer. */
function DrawIcon({ id, size = 16 }: { id: DrawingKind | null; size?: number }) {
  if (id === null) return <MousePointer2 size={size} strokeWidth={2} />
  if (id === 'horizontal-line') return <Minus size={size} strokeWidth={2.4} />
  if (id === 'vertical-line') return <Minus size={size} strokeWidth={2.4} className="rotate-90" />
  return <Square size={size - 2} strokeWidth={2} />
}

function emaSeries(closes: number[], period = 20): Array<{ i: number; value: number }> {
  const out: Array<{ i: number; value: number }> = []
  if (closes.length < period) return out
  const k = 2 / (period + 1)
  let ema = closes.slice(0, period).reduce((a, b) => a + b, 0) / period
  out.push({ i: period - 1, value: ema })
  for (let i = period; i < closes.length; i++) {
    ema = closes[i] * k + ema * (1 - k)
    out.push({ i, value: ema })
  }
  return out
}

export default function ChartsTab() {
  const snap = useApp((s) => s.snap)
  const activeSymbol = useApp((s) => s.activeSymbol)
  const setActiveSymbol = useApp((s) => s.setActiveSymbol)
  const timeframe = useApp((s) => s.timeframe)
  const setTimeframe = useApp((s) => s.setTimeframe)
  const ema20 = useApp((s) => s.ema20)
  const setEma20 = useApp((s) => s.setEma20)
  const chartTheme = useApp((s) => s.settings.chartTheme)
  const setDrawerOpen = useApp((s) => s.setDrawerOpen)
  const openOrderSheet = useApp((s) => s.openOrderSheet)
  const notify = useApp((s) => s.notify)

  const spec = getSpec(activeSymbol)
  const quote = snap.quotes.find((q) => q.symbol === activeSymbol)
  const showAskLine = useApp((s) => s.settings.showAskLine)

  // -- chart refs -------------------------------------------------------------
  const wrapRef = useRef<HTMLDivElement>(null)
  const chartElRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const candleRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const emaRef = useRef<ISeriesApi<'Line'> | null>(null)
  const closesRef = useRef<number[]>([])
  const [ready, setReady] = useState(0)
  const [ohlc, setOhlc] = useState<Candle | null>(null)
  /** While the crosshair sits on a bar, the legend shows THAT bar (MT5 behavior). */
  const hoveredBarRef = useRef(false)
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000))

  // -- drawings -----------------------------------------------------------------
  const drawingsRef = useRef<DrawingManager | null>(null)
  const [drawTool, setDrawTool] = useState<DrawingKind | null>(null)
  const [drawSel, setDrawSel] = useState(0)
  const [drawCount, setDrawCount] = useState(0)
  const drawSaveTimer = useRef<number | null>(null)
  const drawHydrating = useRef(false)
  const drawSymbolRef = useRef<string | null>(null)

  // Keep latest symbol/tf available inside long-lived subscriptions.
  const ctxRef = useRef({ symbol: activeSymbol, tf: timeframe })
  ctxRef.current = { symbol: activeSymbol, tf: timeframe }

  // -- pending draft state ------------------------------------------------------
  const [draft, setDraft] = useState<PendingDraft | null>(null)
  const [lots, setLots] = useState(0.01)
  const [crosshairOn, setCrosshairOn] = useState(true)
  /** Chart-header symbol picker — no need to visit the Quotes tab. */
  const [symbolPickerOpen, setSymbolPickerOpen] = useState(false)
  /** TradingView-style "jump back to live" button appears once scrolled off the right edge. */
  const [scrolledBack, setScrolledBack] = useState(false)
  const dragRef = useRef<DragTarget | null>(null)
  /** Live preview of an SL/TP drag on an open position (before the API round-trip). */
  const [posDrag, setPosDrag] = useState<{ id: string; level: 'sl' | 'tp'; price: number } | null>(
    null,
  )
  /** MT5: an open position's SL/TP handles only wake up after its ENTRY line is tapped. */
  const [selectedPosId, setSelectedPosId] = useState<string | null>(null)

  const locked = snap.risk.lockout
  const openLots = snap.positions.reduce((a, p) => a + p.lots, 0)

  // -- create chart (once) -------------------------------------------------------
  useEffect(() => {
    const el = chartElRef.current
    const wrap = wrapRef.current
    // Charts is now the default tab: it mounts before the first quote arrives,
    // so wait for the quote and re-run once the DOM containers actually exist.
    if (!el || !wrap || !quote) return
    const chart = createChart(el, {
      autoSize: false,
      width: wrap.clientWidth,
      height: wrap.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: C.chartBg },
        textColor: C.txt2,
        fontSize: 10,
        // TradingView attribution logo removed per UI spec; the license
        // attribution link lives in the app drawer footer instead.
        attributionLogo: false,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { visible: false },
      },
      rightPriceScale: { borderColor: C.hair, minimumWidth: 64 },
      timeScale: { borderColor: C.hair, timeVisible: true, secondsVisible: false, rightOffset: 6 },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: C.leader, labelBackgroundColor: C.pill },
        horzLine: { color: C.leader, labelBackgroundColor: C.pill },
      },
    })
    // Without an explicit priceFormat LWC defaults to 2 decimals / 0.01 step,
    // which collapses FX pairs (1.08055) into a nearly flat line with a price
    // axis showing only 1.08 → 1.09 with nothing in between.
    const fmt0 = getSpec(ctxRef.current.symbol)
    const priceFormat0 = { type: 'price' as const, precision: fmt0.digits, minMove: fmt0.point }
    const candles = chart.addSeries(CandlestickSeries, {
      ...candlePalette(useApp.getState().settings.chartTheme),
      priceFormat: priceFormat0,
      priceLineVisible: false,
      lastValueVisible: false, // replaced by the DOM price+countdown tag
    })
    const ema = chart.addSeries(LineSeries, {
      color: C.blue,
      lineWidth: 1,
      priceFormat: priceFormat0,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      visible: false,
    })

    // Crosshair legend: show the OHLC of the bar under the cursor, not just the
    // newest bar. LWC hands us the hovered bar via seriesData.
    const onCrosshair: Parameters<typeof chart.subscribeCrosshairMove>[0] = (param) => {
      if (param.time == null) {
        if (hoveredBarRef.current) {
          hoveredBarRef.current = false
          const bars = barsRef.current
          if (bars.length > 0) setOhlc(bars[bars.length - 1])
        }
        return
      }
      const hovered = param.seriesData.get(candles) as CandlestickData<Time> | undefined
      const bar: Candle | null =
        hovered && 'open' in hovered
          ? {
              time: Number(hovered.time),
              open: hovered.open,
              high: hovered.high,
              low: hovered.low,
              close: hovered.close,
            }
          : barsRef.current.find((b) => b.time === Number(param.time)) ?? null
      if (bar) {
        hoveredBarRef.current = true
        setOhlc(bar)
      }
    }
    chart.subscribeCrosshairMove(onCrosshair)

    // Show the "back to live" arrow whenever the user pans away from the newest bar.
    const onVisibleRange = () => {
      const range = chart.timeScale().getVisibleLogicalRange()
      if (!range) return
      // The newest bar is still on screen while range.to >= its index. Only
      // show the arrow once panning has pushed that bar out of the viewport.
      setScrolledBack(range.to < barsRef.current.length - 1)
    }
    chart.timeScale().subscribeVisibleLogicalRangeChange(onVisibleRange)

    chartRef.current = chart
    candleRef.current = candles
    emaRef.current = ema

    // -- drawing engine (one manager per series) --------------------------------
    const drawings = new DrawingManager(chart, candles, {
      magnet: 'weak',
      dragToPlace: true, // press-drag-release = two corners on touch
      touchHitTolerance: 22, // 44 px finger targets
      clampToPane: true,
      stayInDrawingMode: false,
    })
    drawingsRef.current = drawings
    drawSymbolRef.current = activeSymbol
    drawHydrating.current = true
    loadDrawings(drawings, activeSymbol)
    drawHydrating.current = false

    // Persist (debounced: `change` fires on every drag frame).
    const save = () => {
      const sym = drawSymbolRef.current
      if (!sym) return
      try {
        localStorage.setItem(drawingsKey(sym), drawings.exportJSON())
      } catch {
        /* storage full / private mode — drawings stay in memory */
      }
    }
    const flush = () => {
      if (drawSaveTimer.current == null) return
      window.clearTimeout(drawSaveTimer.current)
      drawSaveTimer.current = null
      save()
    }
    const persist = () => {
      if (drawHydrating.current) return
      if (drawSaveTimer.current != null) window.clearTimeout(drawSaveTimer.current)
      drawSaveTimer.current = window.setTimeout(() => {
        drawSaveTimer.current = null
        save()
      }, 250)
    }
    // A phone backgrounding the app must not lose the last stroke.
    window.addEventListener('pagehide', flush)
    const offChange = drawings.on('change', persist)
    const offTool = drawings.on('tool', (k) => setDrawTool(k))
    const offSel = drawings.on('selection', (ids) => setDrawSel(ids.length))
    const syncCount = () => setDrawCount(drawings.drawings().length)
    const offAdd = drawings.on('add', syncCount)
    const offRemove = drawings.on('remove', syncCount)

    const ro = new ResizeObserver(() => {
      chart.applyOptions({ width: wrap.clientWidth, height: wrap.clientHeight })
    })
    ro.observe(wrap)
    setDrawCount(drawings.drawings().length)
    setReady((v) => v + 1)

    return () => {
      ro.disconnect()
      chart.unsubscribeCrosshairMove(onCrosshair)
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onVisibleRange)
      offChange()
      offTool()
      offSel()
      offAdd()
      offRemove()
      window.removeEventListener('pagehide', flush)
      flush() // pending drag → last save
      drawings.destroy()
      drawingsRef.current = null
      chart.remove()
      chartRef.current = null
      candleRef.current = null
      emaRef.current = null
    }
    // Created once the first quote mounts the chart DOM (default tab = charts).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote != null])

  // -- candle theme ---------------------------------------------------------------
  useEffect(() => {
    const s = candleRef.current
    if (!s) return
    s.applyOptions(candlePalette(chartTheme))
  }, [chartTheme, ready])

  // -- drawing tool selection → engine ------------------------------------------------
  useEffect(() => {
    const dm = drawingsRef.current
    if (!dm || dm.tool() === drawTool) return
    dm.setTool(drawTool)
  }, [drawTool, ready])

  // -- drawings are per symbol ----------------------------------------------------------
  useEffect(() => {
    const dm = drawingsRef.current
    if (!dm || ready === 0) return
    const prev = drawSymbolRef.current
    if (prev === activeSymbol) return
    if (prev) {
      try {
        localStorage.setItem(drawingsKey(prev), dm.exportJSON())
      } catch {
        /* ignore */
      }
    }
    drawHydrating.current = true
    loadDrawings(dm, activeSymbol)
    drawHydrating.current = false
    drawSymbolRef.current = activeSymbol
    setDrawCount(dm.drawings().length)
    dm.setTool(null)
    setDrawTool(null)
  }, [activeSymbol, ready])

  const deleteSelectedDrawings = () => {
    const dm = drawingsRef.current
    if (!dm) return
    const sel = dm.selection()
    if (sel.length === 0) {
      notify('Tap a drawing to select it, then delete', 'err')
      return
    }
    for (const id of sel) dm.remove(id)
    setDrawCount(dm.drawings().length)
    notify(sel.length === 1 ? 'Drawing deleted' : `${sel.length} drawings deleted`, 'ok')
  }

  const clearDrawings = () => {
    const dm = drawingsRef.current
    if (!dm || dm.drawings().length === 0) return
    if (!window.confirm(`Delete all drawings on ${activeSymbol}?`)) return
    dm.clear()
    setDrawCount(0)
    notify('All drawings cleared', 'ok')
  }

  // -- crosshair toggle --------------------------------------------------------------
  useEffect(() => {
    chartRef.current?.applyOptions({
      crosshair: { mode: crosshairOn ? CrosshairMode.Normal : CrosshairMode.Hidden },
    })
  }, [crosshairOn, ready])

  // -- load series data on symbol/timeframe change ------------------------------------
  useEffect(() => {
    const s = candleRef.current
    if (!s || ready === 0) return
    const bars = api.getSeries(activeSymbol, timeframe)
    closesRef.current = bars.map((b) => b.close)
    barsRef.current = bars
    hoveredBarRef.current = false
    setOhlc(bars.length > 0 ? bars[bars.length - 1] : null)
    // Symbol digits differ (EURUSD 5, USDJPY 3, XAUUSD 2) — reformat the axis
    // on every symbol switch, not just on chart creation.
    const priceFormat = { type: 'price' as const, precision: spec.digits, minMove: spec.point }
    s.applyOptions({ priceFormat })
    emaRef.current?.applyOptions({ priceFormat })
    s.setData(
      bars.map((b) => ({
        time: b.time as UTCTimestamp,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
      })) as CandlestickData<Time>[],
    )
    // EMA20 overlay
    const ema = emaRef.current
    if (ema) {
      const pts = emaSeries(closesRef.current)
      ema.setData(
        pts.map((p) => ({ time: bars[p.i].time as UTCTimestamp, value: p.value })) as LineData<Time>[],
      )
      ema.applyOptions({ visible: ema20 })
    }
    chartRef.current?.timeScale().scrollToPosition(0, false)
    const vr = chartRef.current?.timeScale().getVisibleLogicalRange()
    setScrolledBack(vr != null && vr.to < bars.length - 1)
    setReady((v) => v + 1) // bump → overlay coordinates recompute
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSymbol, timeframe, ready === 0 ? 0 : 1, chartTheme])

  // Keep EMA visibility in sync with the toggle
  useEffect(() => {
    emaRef.current?.applyOptions({ visible: ema20 })
  }, [ema20])

  // -- live candle stream -----------------------------------------------------------------
  const barsRef = useRef<Candle[]>([])
  useEffect(() => {
    return api.onCandle((e) => {
      const { symbol, tf } = ctxRef.current
      if (e.symbol !== symbol || e.tf !== tf) return
      const s = candleRef.current
      if (!s) return
      // A tick on the live bar must not stomp the bar the crosshair is resting on.
      if (!hoveredBarRef.current) setOhlc(e.bar)
      s.update({
        time: e.bar.time as UTCTimestamp,
        open: e.bar.open,
        high: e.bar.high,
        low: e.bar.low,
        close: e.bar.close,
      })
      // Mirror the bar into the local cache (used by the EMA overlay).
      const bars = barsRef.current
      const last = bars[bars.length - 1]
      if (last && last.time === e.bar.time) bars[bars.length - 1] = e.bar
      else bars.push(e.bar)
      // EMA20 overlay update
      const ema = emaRef.current
      if (ema && ema20Ref.current) {
        const closes = bars.map((b) => b.close)
        const pts = emaSeries(closes)
        if (pts.length > 0) {
          ema.update({
            time: bars[bars.length - 1].time as UTCTimestamp,
            value: pts[pts.length - 1].value,
          })
        }
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const ema20Ref = useRef(ema20)
  ema20Ref.current = ema20

  // -- 1s heartbeat for the bar-close countdown tag ---------------------------------
  // The countdown must run on the SAME clock the candles are stamped with.
  // Live mode: MT5 broker time (snap.serverTime, pushed every second).
  // Demo mode: the simulator stamps bars with Date.now(), so fall back to it.
  useEffect(() => {
    const id = window.setInterval(() => {
      const st = useApp.getState().snap.serverTime
      setNowSec(st > 0 ? st : Math.floor(Date.now() / 1000))
    }, 1000)
    return () => window.clearInterval(id)
  }, [])

  // Position entry / SL / TP are DOM overlays (see overlayLevels): the entry
  // line is the MT5-style selection handle that arms the SL/TP drag handles.

  // -- bid / ask guide lines (low opacity, dotted) ------------------------------
  const bidLineRef = useRef<IPriceLine | null>(null)
  const askLineRef = useRef<IPriceLine | null>(null)
  useEffect(() => {
    const s = candleRef.current
    if (!s || ready === 0 || !quote) return
    if (!bidLineRef.current) {
      bidLineRef.current = s.createPriceLine({
        price: quote.bid,
        color: 'rgba(38, 166, 154, 0.45)',
        lineWidth: 1,
        lineStyle: 1,
        axisLabelVisible: false,
        title: '',
      })
    }
    bidLineRef.current.applyOptions({ price: quote.bid })

    if (!showAskLine) {
      if (askLineRef.current) {
        s.removePriceLine(askLineRef.current)
        askLineRef.current = null
      }
      return
    }
    if (!askLineRef.current) {
      askLineRef.current = s.createPriceLine({
        price: quote.ask,
        color: 'rgba(239, 83, 80, 0.45)',
        lineWidth: 1,
        lineStyle: 1,
        axisLabelVisible: false,
        title: '',
      })
    }
    askLineRef.current.applyOptions({ price: quote.ask })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote?.bid, quote?.ask, ready, showAskLine])

  // -- pending draft helpers -----------------------------------------------------------------
  const spawnPending = useCallback(
    (orderType: PendingType, lotSize: number) => {
      if (!quote) return
      const direction = orderType.startsWith('BUY') ? 'BUY' : 'SELL'
      const offset = spec.pendingOffsetPts * spec.point
      const entry =
        orderType === 'BUY_LIMIT'
          ? quote.bid - offset
          : orderType === 'SELL_LIMIT'
            ? quote.ask + offset
            : orderType === 'BUY_STOP'
              ? quote.ask + offset
              : quote.bid - offset
      const auto = autoLevels(spec, direction, entry, lotSize)
      setDraft({
        orderType,
        lots: lotSize,
        entry: Number(entry.toFixed(spec.digits)),
        sl: auto.sl,
        tp: auto.tp,
        slOn: true,
        tpOn: true,
      })
    },
    [quote, spec],
  )

  const draftMath = useMemo(() => {
    if (!draft) return null
    const direction = draft.orderType.startsWith('BUY') ? 'BUY' : 'SELL'
    return calcLevels(spec, direction, draft.entry, draft.slOn ? draft.sl : null, draft.tpOn ? draft.tp : null, draft.lots)
  }, [draft, spec])

  const draftViolations: Violation[] = useMemo(() => {
    if (!draft) return []
    return validateOrder({
      spec,
      direction: draft.orderType.startsWith('BUY') ? 'BUY' : 'SELL',
      lots: draft.lots,
      entry: draft.entry,
      sl: draft.slOn ? draft.sl : null,
      tp: draft.tpOn ? draft.tp : null,
      openLots,
      openCount: snap.positions.length,
      locked,
    })
  }, [draft, spec, openLots, snap.positions.length, locked])

  const submitPending = () => {
    if (!draft) return
    if (draftViolations.length > 0) {
      notify(draftViolations[0].msg, 'err')
      return
    }
    const res = api.placeOrder({
      symbol: activeSymbol,
      direction: draft.orderType.startsWith('BUY') ? 'BUY' : 'SELL',
      orderType: draft.orderType as OrderType,
      lots: draft.lots,
      price: draft.entry,
      sl: draft.slOn ? draft.sl : null,
      tp: draft.tpOn ? draft.tp : null,
    })
    if (res.ok) {
      notify(`${PENDING_LABEL[draft.orderType]} ${draft.lots.toFixed(2)} placed @ ${groupPrice(draft.entry, spec.digits)}`, 'ok')
      setDraft(null)
    } else {
      notify(res.error ?? 'Order rejected', 'err')
    }
  }

  // -- one-click market execution ----------------------------------------------------------
  const oneClick = (side: 'BUY' | 'SELL') => {
    if (!quote) return
    const price = side === 'BUY' ? quote.ask : quote.bid
    const auto = autoLevels(spec, side, price, lots)
    const violations = validateOrder({
      spec,
      direction: side,
      lots,
      entry: price,
      sl: auto.sl,
      tp: auto.tp,
      openLots,
      openCount: snap.positions.length,
      locked,
    })
    if (violations.length > 0) {
      notify(violations[0].msg, 'err')
      return
    }
    const res = api.placeOrder({
      symbol: activeSymbol,
      direction: side,
      orderType: 'MARKET',
      lots,
      sl: auto.sl,
      tp: auto.tp,
    })
    if (res.ok) {
      notify(
        `${side} ${lots.toFixed(2)} ${activeSymbol} @ ${groupPrice(price, spec.digits)} • SL ${fmtUsd(-RISK_LIMITS.riskPerTradeUsd)} / TP ${fmtUsd(RISK_LIMITS.riskPerTradeUsd * RISK_LIMITS.minRewardRisk)}`,
        'ok',
      )
    } else {
      notify(res.error ?? 'Order rejected', 'err')
    }
  }

  // -- drag handling for overlay lines ----------------------------------------------------------
  const yToPrice = (clientY: number): number | null => {
    const s = candleRef.current
    const wrap = wrapRef.current
    if (!s || !wrap) return null
    const rect = wrap.getBoundingClientRect()
    const p = s.coordinateToPrice(clientY - rect.top)
    if (p == null) return null
    return Math.max(p, spec.point * 10)
  }

  /**
   * Hard policy clamp for ANY dragged protective level (open position or pending
   * draft): SL risk from entry may never exceed Max Risk/Trade ($7), and TP
   * reward must stay at least Min R:R (1:1.5) of that risk. Rounding is
   * direction-aware so a tick can never nudge a level past the limit.
   */
  const clampPriceToPolicy = (
    level: 'sl' | 'tp',
    raw: number,
    ctx: { direction: Direction; entry: number; lots: number; sl: number | null },
  ): number => {
    const sign = ctx.direction === 'BUY' ? 1 : -1
    let v = raw
    if (level === 'sl') {
      const maxDist = usdToPoints(spec, RISK_LIMITS.riskPerTradeUsd, ctx.lots) * spec.point
      const limit = ctx.entry - sign * maxDist
      const edge = ctx.entry - sign * spec.point
      v = sign > 0 ? Math.min(Math.max(v, limit), edge) : Math.max(Math.min(v, limit), edge)
    } else {
      const riskUsd =
        ctx.sl != null
          ? calcLevels(spec, ctx.direction, ctx.entry, ctx.sl, null, ctx.lots).riskUsd
          : RISK_LIMITS.riskPerTradeUsd
      const minDist = usdToPoints(spec, riskUsd * RISK_LIMITS.minRewardRisk, ctx.lots) * spec.point
      const limit = ctx.entry + sign * minDist
      v = sign > 0 ? Math.max(v, limit) : Math.min(v, limit)
    }
    const f = 10 ** spec.digits
    const safe = sign > 0 ? Math.ceil(v * f - 1e-9) / f : Math.floor(v * f + 1e-9) / f
    return Math.max(safe, spec.point * 10)
  }

  const clampLevelPrice = (id: string, level: 'sl' | 'tp', raw: number): number => {
    const p = snap.positions.find((x) => x.id === id)
    if (!p) return raw
    return clampPriceToPolicy(level, raw, {
      direction: p.type,
      entry: p.entry,
      lots: p.lots,
      sl: p.sl,
    })
  }

  const onDragMove = (e: React.PointerEvent) => {
    const target = dragRef.current
    if (!target) return
    const price = yToPrice(e.clientY)
    if (price == null) return
    const rounded = Number(price.toFixed(spec.digits))
    if (target.kind === 'draft') {
      setDraft((d) => {
        if (!d) return d
        if (target.level === 'entry') return { ...d, entry: rounded }
        return {
          ...d,
          [target.level]: clampPriceToPolicy(target.level, rounded, {
            direction: d.orderType.startsWith('BUY') ? 'BUY' : 'SELL',
            entry: d.entry,
            lots: d.lots,
            sl: d.sl,
          }),
        } as PendingDraft
      })
    } else {
      setPosDrag({ id: target.id, level: target.level, price: clampLevelPrice(target.id, target.level, rounded) })
    }
  }

  const startDrag = (target: DragTarget) => (e: React.PointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    dragRef.current = target
  }

  /** Validate and push a dragged SL/TP to the broker. */
  const commitPositionLevel = (id: string, level: 'sl' | 'tp', price: number) => {
    const p = snap.positions.find((x) => x.id === id)
    if (!p) return
    const q = snap.quotes.find((x) => x.symbol === p.symbol)
    // Levels are validated against the live price, not the entry: a position in
    // profit can trail its SL past breakeven.
    const ref = p.type === 'BUY' ? q?.bid : q?.ask
    const sl = level === 'sl' ? price : p.sl
    const tp = level === 'tp' ? price : p.tp

    // Same risk gate as New Order / Modify sheet — a drag is just another edit.
    const policyBreach = validateOrder({
      spec,
      direction: p.type,
      lots: p.lots,
      entry: p.entry,
      sl,
      tp,
    }).find((v) => ['SL_SIDE', 'SL_RISK', 'TP_SIDE', 'RR', 'SL_REQ', 'TP_REQ'].includes(v.code))
    if (policyBreach) {
      notify(policyBreach.msg, 'err')
      return
    }

    let msg: string | null = null
    if (level === 'sl' && ref != null) {
      if (p.type === 'BUY' ? price >= ref : price <= ref) {
        msg = `Stop Loss must be ${p.type === 'BUY' ? 'below' : 'above'} the current price`
      }
    }
    if (level === 'tp' && ref != null) {
      if (p.type === 'BUY' ? price <= ref : price >= ref) {
        msg = `Take Profit must be ${p.type === 'BUY' ? 'above' : 'below'} the current price`
      }
    }
    if (msg == null && sl != null && tp != null) {
      if (p.type === 'BUY' ? sl >= tp : sl <= tp) msg = 'Stop Loss and Take Profit are crossed'
    }
    if (msg != null) {
      notify(msg, 'err')
      return
    }

    // Send both legs: the live bridge treats a missing leg as "clear it".
    const res = api.modifyPosition(id, { sl, tp })
    if (res.ok) {
      notify(
        `${level === 'sl' ? 'SL' : 'TP'} moved to ${groupPrice(price, spec.digits)}`,
        'ok',
      )
    } else {
      notify(res.error ?? 'Modify rejected', 'err')
    }
  }

  const endDrag = (e: React.PointerEvent) => {
    const target = dragRef.current
    dragRef.current = null
    if (!target || target.kind !== 'pos' || !posDrag) return
    const price = yToPrice(e.clientY)
    // Always commit the policy-clamped preview — never a raw pointer price.
    const finalPrice =
      price != null
        ? clampLevelPrice(target.id, target.level, Number(price.toFixed(spec.digits)))
        : posDrag.price
    setPosDrag(null)
    commitPositionLevel(target.id, target.level, finalPrice)
  }

  const cancelDrag = () => {
    dragRef.current = null
    setPosDrag(null)
  }

  /** MT5: an entry line click selects the position and arms its SL/TP handles. */
  const selectPosition = (id: string) => (e: React.PointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setSelectedPosId((cur) => (cur === id ? null : id))
  }

  // A symbol / timeframe switch invalidates selection and any in-flight drag.
  useEffect(() => {
    setSelectedPosId(null)
    setPosDrag(null)
    hoveredBarRef.current = false
  }, [activeSymbol, timeframe])

  // A closed / vanished position disarms its handles.
  useEffect(() => {
    if (selectedPosId && !snap.positions.some((p) => p.id === selectedPosId)) {
      setSelectedPosId(null)
    }
  }, [snap.positions, selectedPosId])

  // -- overlay level rendering -------------------------------------------------------------------
  const overlayLevels = useMemo(() => {
    if (ready === 0) return []
    const s = candleRef.current
    if (!s) return []
    type Item = {
      key: string
      price: number
      color: string
      /** Small secondary text next to the price value on the left. */
      label: string
      /** Where the price value sits relative to its line. */
      valuePos: 'center' | 'below' | 'above'
      /** Blue volume box on the right of an entry line (MT5 style). */
      lotTag: string | null
      drag: DragTarget | null
      /** Hit strip / handle is live only for draft levels or the selected position. */
      active: boolean
      /** Entry lines select a position (MT5) instead of dragging a level. */
      isEntry: boolean
      posId: string | null
      /** Open-position levels are dimmed so the live bid/ask and draft stand out. */
      dim: boolean
    }
    const items: Item[] = []

    // Pending-order draft levels: always live while the draft exists.
    if (draft) {
      items.push({
        key: 'draft-entry',
        price: draft.entry,
        color: C.blue,
        label: PENDING_LABEL[draft.orderType].toUpperCase(),
        valuePos: 'center',
        lotTag: draft.lots.toFixed(2),
        drag: { kind: 'draft', level: 'entry' },
        active: true,
        isEntry: false,
        posId: null,
        dim: false,
      })
      if (draft.slOn && draft.sl != null && draftMath) {
        items.push({
          key: 'draft-sl',
          price: draft.sl,
          color: C.sl,
          label: `SL ${fmtUsd(-draftMath.riskUsd)} · ${Math.round(draftMath.slPoints)} pt`,
          valuePos: 'below',
          lotTag: null,
          drag: { kind: 'draft', level: 'sl' },
          active: true,
          isEntry: false,
          posId: null,
          dim: false,
        })
      }
      if (draft.tpOn && draft.tp != null && draftMath) {
        items.push({
          key: 'draft-tp',
          price: draft.tp,
          color: C.tp,
          label: `TP +${fmtUsd(draftMath.rewardUsd)} · ${Math.round(draftMath.tpPoints)} pt`,
          valuePos: 'above',
          lotTag: null,
          drag: { kind: 'draft', level: 'tp' },
          active: true,
          isEntry: false,
          posId: null,
          dim: false,
        })
      }
    }

    // Open positions: tap the ENTRY line to arm that position's SL/TP handles.
    for (const p of snap.positions) {
      if (p.symbol !== activeSymbol) continue
      const selected = selectedPosId === p.id
      items.push({
        key: `pos-${p.id}-entry`,
        price: p.entry,
        color: selected ? '#FFFFFF' : C.blue,
        label: selected ? 'SL/TP armed' : 'tap entry to edit SL/TP',
        valuePos: 'center',
        lotTag: p.lots.toFixed(2),
        drag: null,
        active: true,
        isEntry: true,
        posId: p.id,
        dim: true,
      })
      for (const level of ['sl', 'tp'] as const) {
        const base = level === 'sl' ? p.sl : p.tp
        if (base == null) continue
        const live =
          posDrag && posDrag.id === p.id && posDrag.level === level ? posDrag.price : base
        const sl = level === 'sl' ? live : p.sl
        const tp = level === 'tp' ? live : p.tp
        const fl = calcLevels(spec, p.type, p.entry, sl, tp, p.lots)
        items.push({
          key: `pos-${p.id}-${level}`,
          price: live,
          color: level === 'sl' ? C.sl : C.tp,
          label:
            level === 'sl'
              ? `${fmtUsd(-fl.riskUsd)} · ${Math.round(fl.slPoints)} pt`
              : `+${fmtUsd(fl.rewardUsd)} · ${Math.round(fl.tpPoints)} pt`,
          valuePos: level === 'sl' ? 'below' : 'above',
          lotTag: null,
          drag: { kind: 'pos', id: p.id, level },
          active: selected,
          isEntry: false,
          posId: p.id,
          dim: true,
        })
      }
    }

    return items
      .map((it) => ({ ...it, y: s.priceToCoordinate(it.price) }))
      .filter((it) => it.y != null) as Array<Item & { y: number }>
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, draftMath, ready, snap.positions, posDrag, selectedPosId, activeSymbol, spec])

  // -- bar-close countdown (official MT5 shows it under the last price tag) ----------
  const barSecs = useMemo(() => {
    const t0 = barsRef.current.length > 0 ? barsRef.current[barsRef.current.length - 1].time : 0
    return t0 > 0 ? Math.max(0, t0 + TF_SECONDS[timeframe] - nowSec) : null
  }, [nowSec, timeframe, ready])
  const mmss = (secs: number) =>
    `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`

  // -- live pixel position of the last price (for the DOM tag) -------------------------
  const lastPriceY = useMemo(() => {
    const s = candleRef.current
    if (!s || ready === 0 || !quote) return null
    return s.priceToCoordinate(quote.bid)
  }, [quote?.bid, ready])

  if (!quote) return null

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* -- toolbar -- */}
      <div className="flex h-12 shrink-0 items-center gap-0.5 border-b border-hair px-1">
        <button
          aria-label="Open menu"
          onClick={() => setDrawerOpen(true)}
          className="flex h-10 w-9 items-center justify-center text-white canhover:bg-panel active:bg-panel rounded-lg"
        >
          <Menu size={21} strokeWidth={1.8} />
        </button>
        <button
          aria-label="Crosshair"
          onClick={() => setCrosshairOn((v) => !v)}
          className={`flex h-10 w-9 items-center justify-center rounded-lg canhover:bg-panel active:bg-panel ${crosshairOn ? 'text-mtblue' : 'text-white'}`}
        >
          <Crosshair size={18} strokeWidth={1.8} />
        </button>
        <button
          aria-label="Indicators"
          onClick={() => setEma20(!ema20)}
          className={`flex h-10 w-10 items-center justify-center rounded-lg canhover:bg-panel active:bg-panel ${ema20 ? 'text-mtblue' : 'text-white'}`}
        >
          <FunctionSquare size={19} strokeWidth={1.8} />
        </button>
        <div className="mx-1 flex items-center gap-0.5 overflow-x-auto">
          {TIMEFRAMES.map((tf: Timeframe) => (
            <button
              key={tf}
              onClick={() => setTimeframe(tf)}
              className={`rounded-md px-2 py-1 text-[12px] font-semibold tabular-nums ${
                timeframe === tf ? 'bg-mtblue/15 text-mtblue' : 'text-txt2 canhover:bg-panel active:bg-panel'
              }`}
            >
              {tf}
            </button>
          ))}
        </div>
        <span className="ml-1 text-[14px] font-semibold tabular-nums text-white">{timeframe}</span>
        <div className="flex-1" />
        <button
          aria-label="Chart trading (pending order)"
          onClick={() => (draft ? setDraft(null) : spawnPending('BUY_LIMIT', lots))}
          className={`flex h-10 w-10 items-center justify-center rounded-lg canhover:bg-panel active:bg-panel ${draft ? 'text-mtred' : 'text-white'}`}
        >
          <Clock size={20} strokeWidth={1.8} />
        </button>
        <button
          aria-label="New order"
          onClick={() => openOrderSheet(activeSymbol, 'MARKET')}
          className="flex h-10 w-9 items-center justify-center text-white canhover:bg-panel active:bg-panel rounded-lg"
        >
          <SquarePlus size={19} strokeWidth={1.8} />
        </button>
      </div>

      {/* -- chart trading order bar -- */}
      {draft && (
        <div className="shrink-0 border-b border-hair bg-panel px-2 py-1.5">
          <div className="flex items-center gap-1.5">
            {/* symbol chip */}
            <span className="shrink-0 rounded-md bg-pill px-2 py-1 text-[11px] font-bold tabular-nums text-white">
              {activeSymbol}
            </span>
            {/* SL toggle */}
            <button
              onClick={() => setDraft((d) => (d ? { ...d, slOn: !d.slOn } : d))}
              className={`rounded-md border px-2 py-1 text-[11px] font-bold ${
                draft.slOn
                  ? 'border-slc bg-slc/15 text-slc'
                  : 'border-leader text-txt2'
              }`}
            >
              SL
            </button>
            {/* TP toggle */}
            <button
              onClick={() => setDraft((d) => (d ? { ...d, tpOn: !d.tpOn } : d))}
              className={`rounded-md border px-2 py-1 text-[11px] font-bold ${
                draft.tpOn
                  ? 'border-tpc bg-tpc/15 text-tpc'
                  : 'border-leader text-txt2'
              }`}
            >
              TP
            </button>
            {/* type pills */}
            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
              {(Object.keys(PENDING_LABEL) as PendingType[]).map((t) => (
                <button
                  key={t}
                  onClick={() => spawnPending(t, draft.lots)}
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    draft.orderType === t
                      ? 'bg-mtblue text-white'
                      : 'bg-pill text-txt2 canhover:bg-pillpress active:bg-pillpress'
                  }`}
                >
                  {PENDING_LABEL[t]}
                </button>
              ))}
            </div>
            {/* submit */}
            <button
              onClick={submitPending}
              disabled={draftViolations.length > 0}
              aria-label="Place pending order"
              className={`flex h-8 w-9 shrink-0 items-center justify-center rounded-lg text-[16px] font-bold ${
                draftViolations.length > 0
                  ? 'cursor-not-allowed bg-pill text-txt2 opacity-40'
                  : 'bg-mtblue text-white canhover:brightness-110 active:bg-mtbluedeep'
              }`}
            >
              →
            </button>
          </div>
          {/* live telemetry + violation */}
          {draftMath && (
            <div className="mt-1 flex items-center gap-2 px-0.5 text-[10px] tabular-nums">
              <span className={draftMath.riskUsd > RISK_LIMITS.riskPerTradeUsd + 1e-9 ? 'text-mtred' : 'text-slc'}>
                Risk: {fmtUsd(-draftMath.riskUsd)} / {fmtUsd(RISK_LIMITS.riskPerTradeUsd)} Max
              </span>
              <span className="text-txt2">•</span>
              <span className={draftMath.rr < RISK_LIMITS.minRewardRisk - 1e-9 ? 'text-mtred' : 'text-tpc'}>
                Reward: {fmtUsd(draftMath.rewardUsd)}
              </span>
              <span className="text-txt2">•</span>
              <span className={draftMath.rr < RISK_LIMITS.minRewardRisk - 1e-9 ? 'text-mtred' : 'text-white'}>
                R:R = 1:{draftMath.rr.toFixed(2)}
              </span>
            </div>
          )}
          {draftViolations.length > 0 && (
            <div className="mt-1 rounded-md border border-mtred/50 bg-mtred/10 px-2 py-1 text-[11px] font-medium text-mtred">
              {draftViolations[0].msg}
            </div>
          )}
        </div>
      )}

      {/* -- chart canvas + draggable overlay -- */}
      <div
        ref={wrapRef}
        className="relative min-h-0 flex-1 bg-chartbg"
        onPointerDown={() => setSelectedPosId(null)}
      >
        <div ref={chartElRef} data-test="chart-canvas" className="absolute inset-0" />

        {/* last price tag + bar-close countdown (DOM overlay, right axis lane) */}
        <div
          className="pointer-events-none absolute right-0 top-0 z-20 flex flex-col gap-px"
          style={{
            top:
              lastPriceY != null
                ? Math.max(2, Math.min(lastPriceY - 8, (wrapRef.current?.clientHeight ?? 240) - 46))
                : 8,
          }}
        >
          <span className="w-16 rounded-sm bg-mtred px-1 py-0.5 text-center text-[10px] font-bold leading-none tabular-nums text-white">
            {groupPrice(quote.bid, spec.digits)}
          </span>
          {barSecs != null && (
            <span className="w-16 rounded-sm bg-bidc px-1 py-0.5 text-center text-[9px] font-bold leading-none tabular-nums text-white">
              {mmss(barSecs)}
            </span>
          )}
        </div>

        {/* symbol / timeframe overlay + live OHLC legend (MT5 style) */}
        <div className="pointer-events-none absolute left-2 top-1.5 z-10">
          <div className="flex items-center gap-1 text-[13px] font-bold text-mtblue">
            <button
              type="button"
              aria-label="Change symbol"
              onClick={() => setSymbolPickerOpen(true)}
              className="pointer-events-auto flex items-center gap-1 rounded px-0.5 -mx-0.5 canhover:bg-panel active:bg-panel"
            >
              {activeSymbol}
              <ChevronDown size={13} strokeWidth={2.6} />
            </button>
            <span className="font-semibold">{timeframe}</span>
          </div>
          <div className="mt-0.5 text-[11px] text-txt2">{spec.title}</div>
          {ohlc && (
            <div
              data-test="ohlc"
              className="mt-0.5 flex gap-2 text-[10px] font-medium tabular-nums text-txt2"
            >
              {(
                [
                  ['O', ohlc.open],
                  ['H', ohlc.high],
                  ['L', ohlc.low],
                  ['C', ohlc.close],
                ] as const
              ).map(([k, v]) => (
                <span key={k}>
                  {k}{' '}
                  <span className={v >= ohlc.open ? 'text-white' : 'text-txt2'}>
                    {groupPrice(v, spec.digits)}
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* draggable pending / SL / TP lines */}
        <div
          className="pointer-events-none absolute inset-0 z-10"
          onPointerMove={onDragMove}
          onPointerUp={(e) => endDrag(e)}
          onPointerCancel={cancelDrag}
        >
          {overlayLevels.map((lv) => {
            const live = lv.active && !drawTool
            const onDown =
              lv.isEntry && lv.posId
                ? selectPosition(lv.posId)
                : live && lv.drag
                  ? startDrag(lv.drag)
                  : undefined
            return (
              <div key={lv.key} className="absolute left-0 right-0" style={{ top: lv.y - 7 }}>
                {/* hit strip — inert until the position entry line is tapped */}
                <div
                  className={`h-3.5 touch-none select-none ${
                    onDown
                      ? lv.isEntry
                        ? 'pointer-events-auto cursor-pointer'
                        : 'pointer-events-auto cursor-grab active:cursor-grabbing'
                      : 'pointer-events-none'
                  }`}
                  onPointerDown={onDown}
                />
                {/* dashed line */}
                <div
                  className="pointer-events-none absolute left-0 right-0 top-1/2 h-0 -translate-y-1/2 border-t border-dashed"
                  style={{
                    borderColor: lv.color,
                    opacity: lv.dim ? (lv.active ? 0.78 : 0.4) : 1,
                  }}
                />
                {/* secondary detail sits ABOVE the line, never over it */}
                {lv.label && (
                  <div
                    className="pointer-events-none absolute bottom-full left-2 mb-px whitespace-nowrap text-[9px] font-medium leading-[13px] tabular-nums"
                    style={{
                      color: lv.color,
                      opacity: lv.dim ? (lv.active ? 0.85 : 0.5) : 1,
                      textShadow: '0 1px 2px rgba(0,0,0,0.9)',
                    }}
                  >
                    {lv.label}
                  </div>
                )}
                {/* ring handle: entry = select, SL/TP = drag (armed only when selected) */}
                {live && (
                  <div
                    className={`absolute right-16 top-1/2 -translate-y-1/2 touch-none select-none rounded-full border-2 ${
                      lv.isEntry ? 'h-3.5 w-3.5 cursor-pointer' : 'h-4 w-4 cursor-grab active:cursor-grabbing'
                    }`}
                    style={{ borderColor: lv.color, background: C.chartBg }}
                    onPointerDown={onDown}
                  />
                )}
                {/* MT5 volume box on the right of the entry line: [ 0.01 ] */}
                {lv.lotTag && (
                  <div
                    className="pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 rounded-sm border px-1.5 py-px text-[10px] font-bold tabular-nums text-white"
                    style={{
                      borderColor: C.blue,
                      background: 'rgba(41, 121, 255, 0.20)',
                      opacity: lv.dim ? (lv.active ? 0.85 : 0.5) : 1,
                    }}
                  >
                    {lv.lotTag}
                  </div>
                )}
                {/* SL / TP price tags on the right axis: SL below its line, TP above */}
                {!lv.lotTag && (
                  <div
                    className="pointer-events-none absolute right-0 rounded-sm border px-1 py-px text-[10px] font-bold tabular-nums text-white"
                    style={{
                      borderColor: lv.color,
                      background: C.chartBg,
                      top: lv.valuePos === 'below' ? '100%' : undefined,
                      bottom: lv.valuePos === 'above' ? '100%' : undefined,
                      transform: lv.valuePos === 'below' ? 'translateY(2px)' : 'translateY(-2px)',
                      opacity: lv.dim ? (lv.active ? 0.85 : 0.5) : 1,
                    }}
                  >
                    {groupPrice(lv.price, spec.digits)}
                  </div>
                )}
              </div>
            )
          })}
        </div>

        {/* TradingView-style jump back to the live edge */}
        {scrolledBack && (
          <button
            type="button"
            aria-label="Scroll to latest candle"
            onClick={() => {
              chartRef.current?.timeScale().scrollToPosition(0, true)
              setScrolledBack(false)
            }}
            className="absolute bottom-8 right-[74px] z-30 flex h-8 w-8 items-center justify-center rounded-md border border-hair bg-panel/95 text-mtblue shadow-lg shadow-black/50 backdrop-blur canhover:bg-pill active:bg-pillpress"
          >
            <ChevronsRight size={19} strokeWidth={2.4} />
          </button>
        )}

        {/* -- drawing tools rail (bottom-left, thumb reach) -- */}
        {drawTool && (
          <div className="pointer-events-none absolute bottom-[74px] left-2 z-30 rounded-md bg-black/80 px-2 py-1 text-[10px] font-semibold text-white">
            {DRAW_TOOLS.find((t) => t.id === drawTool)?.label ?? 'Drawing'} — tap or drag on the chart
          </div>
        )}
        <div
          role="toolbar"
          aria-label="Chart drawings"
          className="absolute bottom-8 left-2 z-30 flex items-center gap-0.5 rounded-lg border border-hair bg-panel/95 p-1 shadow-lg shadow-black/50 backdrop-blur"
        >
          {[{ id: null as DrawingKind | null, label: 'Select / pan' }, ...DRAW_TOOLS].map((t) => {
            const active = drawTool === t.id
            return (
              <button
                key={t.label}
                type="button"
                aria-label={t.label}
                aria-pressed={active}
                onClick={() => setDrawTool(active && t.id !== null ? null : t.id)}
                className={`flex h-8 w-8 items-center justify-center rounded-md ${
                  active
                    ? 'bg-mtblue text-white'
                    : 'text-txt2 canhover:bg-pill active:bg-pillpress'
                }`}
              >
                <DrawIcon id={t.id} />
              </button>
            )
          })}
          <span className="mx-0.5 h-5 w-px bg-leader" />
          <button
            type="button"
            aria-label="Delete selected drawing"
            disabled={drawSel === 0}
            onClick={deleteSelectedDrawings}
            className={`flex h-8 w-8 items-center justify-center rounded-md ${
              drawSel === 0
                ? 'text-leader'
                : 'text-mtred canhover:bg-pill active:bg-pillpress'
            }`}
          >
            <Trash2 size={15} strokeWidth={2} />
          </button>
          <button
            type="button"
            aria-label="Delete all drawings"
            disabled={drawCount === 0}
            onClick={clearDrawings}
            className={`flex h-8 w-8 items-center justify-center rounded-md ${
              drawCount === 0
                ? 'text-leader'
                : 'text-txt2 canhover:bg-pill active:bg-pillpress'
            }`}
          >
            <span className="text-[11px] font-bold">ALL</span>
          </button>
        </div>
      </div>

      {/* -- one-click execution strip -- */}
      <div className="flex h-[52px] shrink-0 items-stretch border-t border-hair">
        <button
          onClick={() => oneClick('SELL')}
          disabled={locked}
          className={`flex w-[36%] flex-col items-center justify-center bg-mtred canhover:brightness-110 active:bg-mtreddeep ${locked ? 'opacity-40' : ''}`}
        >
          <span className="text-[10px] font-bold uppercase leading-none tracking-wide text-white/80">Sell</span>
          <span className="mt-1 text-[14px] font-bold leading-none tabular-nums text-white">
            {groupPrice(quote.bid, spec.digits)}
          </span>
        </button>
        <div className="flex flex-1 items-center justify-between bg-black px-2">
          <button
            aria-label="Decrease lots"
            onClick={() => setLots((l) => Math.max(0.01, Number((l - 0.01).toFixed(2))))}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-white canhover:bg-panel active:bg-panel"
          >
            <ChevronDown size={20} strokeWidth={2.2} />
          </button>
          <NumField
            aria-label="Lot size"
            data-test="strip-lots"
            bare
            allowEmpty={false}
            value={lots}
            digits={2}
            onCommit={(v) =>
              setLots(Math.min(RISK_LIMITS.maxLotsPerTrade, Math.max(0.01, v ?? lots)))
            }
            className="w-16 !text-center"
          />
          <button
            aria-label="Increase lots"
            onClick={() => setLots((l) => Math.min(RISK_LIMITS.maxLotsPerTrade, Number((l + 0.01).toFixed(2))))}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-white canhover:bg-panel active:bg-panel"
          >
            <ChevronUp size={20} strokeWidth={2.2} />
          </button>
        </div>
        <button
          onClick={() => oneClick('BUY')}
          disabled={locked}
          className={`flex w-[36%] flex-col items-center justify-center bg-mtblue canhover:brightness-110 active:bg-mtbluedeep ${locked ? 'opacity-40' : ''}`}
        >
          <span className="text-[10px] font-bold uppercase leading-none tracking-wide text-white/80">Buy</span>
          <span className="mt-1 text-[14px] font-bold leading-none tabular-nums text-white">
            {groupPrice(quote.ask, spec.digits)}
          </span>
        </button>
      </div>

      <Sheet
        open={symbolPickerOpen}
        onClose={() => setSymbolPickerOpen(false)}
        maxHeight="72%"
      >
        <div className="px-4 pb-5 pt-2">
          <div className="mb-2 text-[13px] font-semibold text-white">Select Symbol</div>
          <div className="overflow-hidden rounded-xl border border-hair">
            {snap.quotes.map((q) => {
              const ico = symbolIcon(q.symbol)
              const sp = getSpec(q.symbol)
              return (
                <button
                  key={q.symbol}
                  onClick={() => {
                    setActiveSymbol(q.symbol)
                    setSymbolPickerOpen(false)
                  }}
                  className={`flex w-full items-center gap-3 border-b border-hair px-3 py-2.5 text-left last:border-b-0 ${
                    q.symbol === activeSymbol ? 'bg-mtblue/10' : 'active:bg-panel'
                  }`}
                >
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold"
                    style={{ background: ico.bg, color: ico.fg }}
                  >
                    {ico.label}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold text-white">{q.symbol}</span>
                    <span className="block truncate text-[10px] text-txt2">{sp.title}</span>
                  </span>
                  <span className="text-right">
                    <span className="block text-[12px] font-semibold tabular-nums text-white">
                      {groupPrice(q.bid, sp.digits)}
                    </span>
                    <span
                      className={`block text-[10px] tabular-nums ${
                        q.changePct >= 0 ? 'text-tpc' : 'text-mtred'
                      }`}
                    >
                      {q.changePct >= 0 ? '+' : ''}
                      {q.changePct.toFixed(2)}%
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      </Sheet>
    </div>
  )
}