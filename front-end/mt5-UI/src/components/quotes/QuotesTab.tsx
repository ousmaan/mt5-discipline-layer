import { useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CandlestickChart,
  Check,
  Info,
  Pencil,
  Plus,
  SquarePlus,
} from 'lucide-react'
import { useApp } from '../../store/appStore'
import { SYMBOL_SPECS, getSpec } from '../../services/tradingApi'
import { fmtClock, fmtPct, fmtPoints, fmtUsd, groupPrice } from '../../lib/format'
import TopBar, { TopBarIcon } from '../layout/TopBar'
import PipPrice from '../common/PipPrice'
import Sheet, { SheetAction } from '../common/Sheet'
import DottedRow from '../common/DottedRow'
import { symbolIcon } from '../../lib/theme'
import type { Quote } from '../../types/trading'

export default function QuotesTab() {
  const snap = useApp((s) => s.snap)
  const symbolOrder = useApp((s) => s.symbolOrder)
  const hiddenSymbols = useApp((s) => s.hiddenSymbols)
  const moveSymbol = useApp((s) => s.moveSymbol)
  const toggleSymbolVisible = useApp((s) => s.toggleSymbolVisible)
  const openOrderSheet = useApp((s) => s.openOrderSheet)
  const setActiveSymbol = useApp((s) => s.setActiveSymbol)
  const setTab = useApp((s) => s.setTab)
  const setPropsSymbol = useApp((s) => s.setPropsSymbol)
  const isLive = useApp((s) => s.settings.mode === 'live')

  const [sheetQuote, setSheetQuote] = useState<Quote | null>(null)
  const [filterOpen, setFilterOpen] = useState(false)
  const [editMode, setEditMode] = useState(false)

  const rows = symbolOrder
    .map((sym) => snap.quotes.find((q) => q.symbol === sym))
    .filter((q): q is Quote => !!q && !hiddenSymbols.includes(q.symbol))

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TopBar
        title="Quotes"
        right={
          <>
            <TopBarIcon label="Symbol filter" onClick={() => setFilterOpen(true)}>
              <Plus size={21} strokeWidth={1.8} />
            </TopBarIcon>
            <TopBarIcon
              label={editMode ? 'Done' : 'Reorder symbols'}
              active={editMode}
              onClick={() => setEditMode((v) => !v)}
            >
              {editMode ? <Check size={21} strokeWidth={2} /> : <Pencil size={19} strokeWidth={1.8} />}
            </TopBarIcon>
          </>
        }
      />

      <div className="min-h-0 flex-1 overflow-y-auto">
        {rows.map((q) => {
          const up = q.changePct >= 0
          const icon = symbolIcon(q.symbol)
          const digits = getSpec(q.symbol).digits
          return (
            <div
              key={q.symbol}
              className="flex cursor-pointer items-center gap-3 px-3 py-3.5 canhover:bg-rowpress active:bg-rowpress"
              onClick={() => !editMode && setSheetQuote(q)}
            >
              {editMode && (
                <div className="flex flex-col gap-0.5" onClick={(e) => e.stopPropagation()}>
                  <button
                    aria-label="Move up"
                    className="rounded p-0.5 text-txt2 active:text-white"
                    onClick={() => moveSymbol(q.symbol, -1)}
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    aria-label="Move down"
                    className="rounded p-0.5 text-txt2 active:text-white"
                    onClick={() => moveSymbol(q.symbol, 1)}
                  >
                    <ArrowDown size={14} />
                  </button>
                </div>
              )}

              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[14px] font-bold"
                style={{ background: icon.bg, color: icon.fg }}
              >
                {icon.label}
              </span>

              {/* left column: change / symbol / time+spread */}
              <div className="min-w-0 flex-1">
                <div
                  className={`text-[12px] font-semibold tabular-nums ${up ? 'text-mtblue' : 'text-mtred'}`}
                >
                  {fmtPct(q.changePct)} {fmtPoints(q.changePoints)}
                </div>
                <div className="mt-0.5 text-[16px] font-bold leading-tight text-white">
                  {q.symbol}
                </div>
                <div className="mt-1 text-[11px] tabular-nums text-txt2">
                  {fmtClock(q.time)} <span className="mx-0.5">⨝</span> {q.spreadPoints}
                </div>
              </div>

              {/* right column: bid / ask with pipettes + L:/H: under each */}
              <div className="flex shrink-0 items-start gap-4">
                <div className="flex flex-col items-end">
                  <PipPrice
                    value={q.bid}
                    digits={digits}
                    color="text-white"
                    flashDir={q.dir}
                    className="text-[18px] font-semibold leading-none"
                  />
                  <span className="mt-1.5 text-[10px] tabular-nums text-txt2">
                    L: {groupPrice(q.dayLow, digits)}
                  </span>
                </div>
                <div className="flex flex-col items-end">
                  <PipPrice
                    value={q.ask}
                    digits={digits}
                    color="text-white"
                    flashDir={q.dir}
                    className="text-[18px] font-semibold leading-none"
                  />
                  <span className="mt-1.5 text-[10px] tabular-nums text-txt2">
                    H: {groupPrice(q.dayHigh, digits)}
                  </span>
                </div>
              </div>
            </div>
          )
        })}
        <div className="px-4 py-6 text-center text-[11px] text-txt2">
          {isLive ? 'Live market • broker feed' : 'Simulated live market • ticks every 500ms'}
        </div>
      </div>

      {/* MT5 bottom action sheet */}
      <Sheet open={sheetQuote != null} onClose={() => setSheetQuote(null)} maxHeight="46%">
        {sheetQuote && (
          <>
            <div className="flex items-baseline justify-between px-5 pb-2 pt-1">
              <div>
                <div className="text-[16px] font-bold text-white">{sheetQuote.symbol}</div>
                <div className="text-[11px] text-txt2">{getSpec(sheetQuote.symbol).title}</div>
              </div>
              <div className="flex gap-3 text-right text-[15px] font-bold tabular-nums text-mtblue">
                <span>{groupPrice(sheetQuote.bid, getSpec(sheetQuote.symbol).digits)}</span>
                <span>{groupPrice(sheetQuote.ask, getSpec(sheetQuote.symbol).digits)}</span>
              </div>
            </div>
            <div className="border-t border-pill">
              <SheetAction
                icon={<SquarePlus size={17} className="text-mtblue" />}
                label="New Order"
                onClick={() => {
                  openOrderSheet(sheetQuote.symbol, 'MARKET')
                  setSheetQuote(null)
                }}
              />
              <SheetAction
                icon={<CandlestickChart size={17} className="text-mtblue" />}
                label="Chart"
                onClick={() => {
                  setActiveSymbol(sheetQuote.symbol)
                  setTab('charts')
                  setSheetQuote(null)
                }}
              />
              <SheetAction
                icon={<Info size={17} className="text-txt2" />}
                label="Symbol Properties"
                onClick={() => {
                  setPropsSymbol(sheetQuote.symbol)
                  setSheetQuote(null)
                }}
              />
            </div>
            <div className="h-2" />
          </>
        )}
      </Sheet>

      {/* Symbol filter */}
      <Sheet open={filterOpen} onClose={() => setFilterOpen(false)} maxHeight="52%">
        <div className="px-5 pb-1 pt-1 text-[13px] font-bold text-white">Symbols</div>
        {SYMBOL_SPECS.map((spec) => {
          const visible = !hiddenSymbols.includes(spec.symbol)
          return (
            <button
              key={spec.symbol}
              onClick={() => toggleSymbolVisible(spec.symbol)}
              className="flex w-full items-center justify-between px-5 py-3 canhover:bg-pill active:bg-pill"
            >
              <span className="flex items-center gap-3">
                <span
                  className="flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold"
                  style={{
                    background: symbolIcon(spec.symbol).bg,
                    color: symbolIcon(spec.symbol).fg,
                  }}
                >
                  {symbolIcon(spec.symbol).label}
                </span>
                <span className="text-left">
                  <span className="block text-[14px] font-semibold text-white">{spec.symbol}</span>
                  <span className="block text-[11px] text-txt2">{spec.title}</span>
                </span>
              </span>
              <span
                className={`flex h-5 w-5 items-center justify-center rounded border ${
                  visible ? 'border-mtblue bg-mtblue' : 'border-leader'
                }`}
              >
                {visible && <Check size={13} className="text-white" strokeWidth={3} />}
              </span>
            </button>
          )
        })}
        <div className="h-3" />
      </Sheet>

      {/* Symbol properties */}
      <PropsSheet symbol={useApp((s) => s.propsSymbol)} onClose={() => setPropsSymbol(null)} />
    </div>
  )
}

function PropsSheet({ symbol, onClose }: { symbol: string | null; onClose: () => void }) {
  const snap = useApp((s) => s.snap)
  const q = snap.quotes.find((x) => x.symbol === symbol)
  const spec = symbol ? getSpec(symbol) : null
  return (
    <Sheet open={!!symbol && !!spec} onClose={onClose} maxHeight="62%">
      {spec && q && (
        <>
          <div className="px-5 pb-2 pt-1">
            <div className="text-[16px] font-bold text-white">{spec.symbol}</div>
            <div className="text-[11px] text-txt2">{spec.title} • Symbol Properties</div>
          </div>
          <div className="border-t border-pill px-1 py-1">
            <DottedRow label="Spread" value={`${q.spreadPoints} points`} />
            <DottedRow label="Point size" value={String(spec.point)} />
            <DottedRow label="Digits" value={String(spec.digits)} />
            <DottedRow label="Contract size" value={String(spec.contractSize)} />
            <DottedRow
              label="Value per point / lot"
              value={fmtUsd(spec.valuePerPointPerLot)}
            />
            <DottedRow
              label="Margin per 0.01 lot (1:500)"
              value={fmtUsd((q.ask * spec.contractSize * 0.01) / 500)}
            />
            <DottedRow label="Daily range" value={`${groupPrice(q.dayLow, spec.digits)} — ${groupPrice(q.dayHigh, spec.digits)}`} />
            <DottedRow label="Session" value="23h / 5days" />
          </div>
          <div className="h-3" />
        </>
      )}
    </Sheet>
  )
}