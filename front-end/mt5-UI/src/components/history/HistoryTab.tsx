import { useMemo, useState } from 'react'
import { CalendarDays, ChartCandlestick, Clock, History as HistoryIcon, Menu, ReceiptText, RefreshCw, ArrowUpDown } from 'lucide-react'
import { useApp } from '../../store/appStore'
import { fmtFull, fmtLots, fmtPlain, fmtUsd, groupPrice } from '../../lib/format'
import { getSpec } from '../../services/tradingApi'
import DottedRow, { ListHeader } from '../common/DottedRow'

type SubTab = 'positions' | 'orders' | 'deals'

export default function HistoryTab() {
  const snap = useApp((s) => s.snap)
  const setTab = useApp((s) => s.setTab)
  const setDrawerOpen = useApp((s) => s.setDrawerOpen)
  const notify = useApp((s) => s.notify)
  const [sub, setSub] = useState<SubTab>('positions')

  // Dotted-leader summary aggregated from the deal journal.
  const summary = useMemo(() => {
    let profit = 0
    let swap = 0
    let commission = 0
    let deposit = 0
    for (const d of snap.deals) {
      if (d.kind === 'balance') deposit += d.profit
      else {
        profit += d.profit
        swap += d.swap
        commission += d.commission
      }
    }
    return { profit, swap, commission, deposit }
  }, [snap.deals])

  const canceled = snap.deals.filter((d) => d.comment === 'canceled')

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-14 shrink-0 items-center gap-0.5 px-1">
        <button
          aria-label="Open menu"
          onClick={() => setDrawerOpen(true)}
          className="flex h-11 w-10 shrink-0 items-center justify-center rounded-lg text-white canhover:bg-panel active:bg-panel"
        >
          <Menu size={21} strokeWidth={1.8} />
        </button>
        <div className="min-w-0 flex-1 pl-1">
          <div className="text-[15px] font-semibold leading-tight text-white">History</div>
          <div className="text-[11px] leading-tight text-txt2">All symbols</div>
        </div>
        <button
          aria-label="Refresh"
          onClick={() => notify('History refreshed', 'ok')}
          className="flex h-11 w-9 shrink-0 items-center justify-center rounded-lg text-white canhover:bg-panel active:bg-panel"
        >
          <RefreshCw size={17} strokeWidth={1.8} />
        </button>
        <button
          aria-label="Sort history"
          className="flex h-11 w-9 shrink-0 items-center justify-center rounded-lg text-white canhover:bg-panel active:bg-panel"
        >
          <ArrowUpDown size={16} strokeWidth={1.8} />
        </button>
        <button
          aria-label="Date filter"
          className="relative flex h-11 w-10 shrink-0 items-center justify-center rounded-lg text-white canhover:bg-panel active:bg-panel"
        >
          <CalendarDays size={17} strokeWidth={1.8} />
          <span className="absolute right-0 top-1 rounded-sm bg-pill px-1 text-[9px] font-bold tabular-nums text-mtblue">
            {snap.deals.length}
          </span>
        </button>
        <button
          aria-label="Open charts"
          onClick={() => setTab('charts')}
          className="flex h-11 w-10 shrink-0 items-center justify-center rounded-lg text-white canhover:bg-panel active:bg-panel"
        >
          <ChartCandlestick size={17} strokeWidth={1.8} />
        </button>
      </div>

      {/* sub-tabs */}
      <div className="grid shrink-0 grid-cols-3">
        {(
          [
            ['positions', 'Positions'],
            ['orders', 'Orders'],
            ['deals', 'Deals'],
          ] as Array<[SubTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setSub(id)}
            className={`py-2.5 text-[12px] font-bold uppercase tracking-wide ${
              sub === id
                ? 'border-b-[3px] border-mtblue text-mtblue'
                : 'border-b-[3px] border-transparent text-txt2'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        {/* summary */}
        <div>
          <DottedRow
            label="Profit:"
            labelClass="font-semibold text-white"
            value={fmtPlain(summary.profit)}
            valueClass={`font-semibold ${summary.profit >= 0 ? 'text-mtblue' : 'text-mtred'}`}
          />
          <DottedRow label="Deposit:" labelClass="font-semibold text-white" value={fmtPlain(summary.deposit)} valueClass="font-semibold text-white" />
          <DottedRow label="Swap:" labelClass="font-semibold text-white" value={fmtPlain(summary.swap)} valueClass="font-semibold text-white" />
          <DottedRow label="Commission:" labelClass="font-semibold text-white" value={fmtPlain(summary.commission)} valueClass="font-semibold text-white" />
          <DottedRow label="Balance:" labelClass="font-semibold text-white" value={fmtPlain(snap.account.balance)} valueClass="font-semibold text-white" />
        </div>

        {sub === 'positions' && (
          <>
            <ListHeader>Closed Positions</ListHeader>
            {snap.closedPositions.length === 0 && (
              <div className="flex flex-col items-center gap-1.5 px-4 py-8">
                <HistoryIcon size={22} strokeWidth={1.5} className="text-txt2/50" />
                <span className="text-[12px] text-txt2">No closed positions</span>
              </div>
            )}
            {snap.closedPositions.map((cp) => {
              const spec = getSpec(cp.symbol)
              const pnl = cp.profit + cp.swap + cp.commission
              const stripe = pnl > 0 ? 'bg-tpc' : pnl < 0 ? 'bg-mtred' : 'bg-mtblue'
              return (
                <div
                  key={cp.id}
                  className="relative flex items-center gap-2.5 border-b border-hair py-2.5 pl-4 pr-3"
                >
                  <span className={`absolute bottom-0 left-0 top-0 w-[3px] ${stripe}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-bold text-white">
                      {cp.symbol},{' '}
                      <span className={cp.type === 'BUY' ? 'text-mtblue' : 'text-mtred'}>
                        {cp.type === 'BUY' ? 'buy' : 'sell'} {fmtLots(cp.lots)}
                      </span>
                    </span>
                    <span className="block text-[12px] tabular-nums text-txt2">
                      {groupPrice(cp.entry, spec.digits)} → {groupPrice(cp.exit, spec.digits)}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-[11px] tabular-nums text-txt2">{fmtFull(cp.closeTime)}</span>
                    <span className={`block text-[13px] font-bold tabular-nums ${pnl >= 0 ? 'text-mtblue' : 'text-mtred'}`}>
                      {pnl < 0 ? '-' : ''}
                      {Math.abs(pnl).toFixed(2)}
                    </span>
                  </span>
                </div>
              )
            })}
          </>
        )}

        {sub === 'orders' && (
          <>
            <ListHeader>Canceled / Expired Orders</ListHeader>
            {canceled.length === 0 && (
              <div className="flex flex-col items-center gap-1.5 px-4 py-8">
                <Clock size={22} strokeWidth={1.5} className="text-txt2/50" />
                <span className="text-[12px] text-txt2">No canceled orders</span>
              </div>
            )}
            {canceled.map((d) => (
              <div key={d.id} className="relative flex items-center gap-2.5 border-b border-hair py-2.5 pl-4 pr-3">
                <span className="absolute bottom-0 left-0 top-0 w-[3px] bg-slc" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-bold text-white">
                    {d.symbol},{' '}
                    <span className={d.kind === 'buy' ? 'text-mtblue' : 'text-mtred'}>
                      {d.kind === 'buy' ? 'buy' : 'sell'} {fmtLots(d.lots)}
                    </span>
                  </span>
                  <span className="block text-[11px] tabular-nums text-txt2">
                    canceled @ {groupPrice(d.price, getSpec(d.symbol).digits)}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-[11px] tabular-nums text-txt2">{fmtFull(d.time)}</span>
                  <span className="block text-[13px] font-bold tabular-nums text-txt2">0.00</span>
                </span>
              </div>
            ))}
          </>
        )}

        {sub === 'deals' && (
          <>
            <ListHeader
              right={<ReceiptText size={13} className="text-txt2/70" />}
            >
              Deal Journal
            </ListHeader>
            {snap.deals.map((d) => {
              const isBal = d.kind === 'balance'
              const stripe = isBal ? 'bg-mtblue' : d.profit > 0 ? 'bg-tpc' : d.profit < 0 ? 'bg-mtred' : 'bg-leader'
              return (
                <div key={d.id} className="relative flex items-center gap-2.5 border-b border-hair py-2.5 pl-4 pr-3">
                  <span className={`absolute bottom-0 left-0 top-0 w-[3px] ${stripe}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-bold text-white">
                      {isBal ? 'Balance' : d.symbol}
                      {d.comment && d.comment !== 'in' && d.comment !== 'out' ? (
                        <span className="ml-1.5 text-[11px] font-normal text-txt2">{d.comment}</span>
                      ) : null}
                    </span>
                    <span className="block text-[11px] tabular-nums text-txt2">
                      {fmtFull(d.time)}
                      {d.lots > 0 ? ` • ${fmtLots(d.lots)} @ ${groupPrice(d.price, d.symbol ? getSpec(d.symbol).digits : 2)}` : ''}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span
                      className={`block text-[12px] font-bold tabular-nums ${
                        d.profit > 0 ? 'text-mtblue' : d.profit < 0 ? 'text-mtred' : 'text-txt2'
                      }`}
                    >
                      {d.profit !== 0 ? (d.profit < 0 ? '-' : '') + Math.abs(d.profit).toFixed(2) : '—'}
                    </span>
                    <span className="block text-[10px] tabular-nums text-txt2">bal {fmtPlain(d.balance)}</span>
                  </span>
                </div>
              )
            })}
          </>
        )}
      </div>
    </div>
  )
}