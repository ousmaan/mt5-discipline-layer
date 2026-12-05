import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronUp, Clock, Menu, SquarePlus, Wallet, X } from 'lucide-react'
import { api, useApp } from '../../store/appStore'
import { getSpec, positionPnlUsd } from '../../services/tradingApi'
import type { Position } from '../../types/trading'
import { fmtHM, fmtLots, fmtPlain, fmtUsd, groupPrice } from '../../lib/format'
import {
  RISK_LIMITS,
  calcLevels,
  validateOrder,
  type Violation,
} from '../../lib/risk'
import DottedRow, { ListHeader } from '../common/DottedRow'
import Sheet from '../common/Sheet'
import LevelField from '../common/LevelField'

export default function TradeTab() {
  const snap = useApp((s) => s.snap)
  const notify = useApp((s) => s.notify)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [modifyId, setModifyId] = useState<string | null>(null)

  const acc = snap.account
  const pos = snap.positions

  const floating = useMemo(
    () =>
      pos.map((p) => {
        const q = snap.quotes.find((x) => x.symbol === p.symbol)
        const spec = getSpec(p.symbol)
        const mark = q ? (p.type === 'BUY' ? q.bid : q.ask) : p.entry
        const pnl = positionPnlUsd(spec, p.type, p.entry, p.lots, mark) + p.swap
        const cur = q ? (p.type === 'BUY' ? q.bid : q.ask) : p.entry
        return { p, spec, pnl, cur, mark }
      }),
    [pos, snap.quotes],
  )

  const setDrawerOpen = useApp((s) => s.setDrawerOpen)
  const openOrderSheet = useApp((s) => s.openOrderSheet)

  const doClose = (id: string) => {
    const res = api.closePosition(id)
    notify(res.ok ? 'Position closed' : (res.error ?? 'Close failed'), res.ok ? 'ok' : 'err')
    setExpanded(null)
  }

  const modifyPos = modifyId ? pos.find((p) => p.id === modifyId) ?? null : null

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-14 shrink-0 items-center gap-1 px-1">
        <button
          aria-label="Open menu"
          onClick={() => setDrawerOpen(true)}
          className="flex h-11 w-11 items-center justify-center rounded-lg text-white canhover:bg-panel active:bg-panel"
        >
          <Menu size={22} strokeWidth={1.8} />
        </button>
        <div className="flex flex-1 justify-center">
          <span className="rounded-full bg-pill px-4 py-1.5 text-[13px] font-bold tabular-nums text-white">
            {fmtPlain(acc.equity)} <span className="font-medium text-txt2">USD</span>
          </span>
        </div>
        <button
          aria-label="New order"
          onClick={() => openOrderSheet()}
          className="flex h-11 w-10 items-center justify-center rounded-lg text-white canhover:bg-panel active:bg-panel"
        >
          <SquarePlus size={20} strokeWidth={1.8} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        {/* -- account summary (dotted leaders) -- */}
        <ListHeader>Account Summary</ListHeader>
        <div>
          <DottedRow label="Balance:" labelClass="font-semibold text-white" value={fmtPlain(acc.balance)} valueClass="font-semibold text-white" />
          <DottedRow label="Equity:" labelClass="font-semibold text-white" value={fmtPlain(acc.equity)} valueClass="font-semibold text-white" />
          <DottedRow label="Margin:" labelClass="font-semibold text-white" value={fmtPlain(acc.margin)} valueClass="font-semibold text-white" />
          <DottedRow label="Free margin:" labelClass="font-semibold text-white" value={fmtPlain(acc.freeMargin)} valueClass="font-semibold text-white" />
          <DottedRow
            label="Margin Level (%):"
            labelClass="font-semibold text-white"
            value={acc.marginLevel != null ? fmtPlain(acc.marginLevel) : '—'}
            valueClass="font-semibold text-white"
          />
        </div>

        {/* -- positions -- */}
        <ListHeader right={<span className="text-[11px] tabular-nums text-txt2">{pos.length}</span>}>
          Positions
        </ListHeader>
        {floating.length === 0 && (
          <div className="flex flex-col items-center gap-1.5 px-4 py-8">
            <Wallet size={22} strokeWidth={1.5} className="text-txt2/50" />
            <span className="text-[12px] text-txt2">No open positions</span>
          </div>
        )}
        {floating.map(({ p, spec, pnl, cur }) => {
          const open = expanded === p.id
          const up = pnl >= 0
          return (
            <div key={p.id} className="border-b border-hair">
              <button
                className="flex w-full items-center gap-2.5 px-3 py-2.5 canhover:bg-rowpress active:bg-rowpress"
                onClick={() => setExpanded(open ? null : p.id)}
              >
                <span className="min-w-0 flex-1 text-left">
                  <span className="block text-[14px] font-bold text-white">
                    {p.symbol},{' '}
                    <span className={p.type === 'BUY' ? 'text-mtblue' : 'text-mtred'}>
                      {p.type === 'BUY' ? 'buy' : 'sell'} {fmtLots(p.lots)}
                    </span>
                  </span>
                  <span className="block text-[12px] tabular-nums text-txt2">
                    {groupPrice(p.entry, spec.digits)} → {groupPrice(cur, spec.digits)}
                  </span>
                </span>
                <span className={`text-[15px] font-bold tabular-nums ${up ? 'text-mtblue' : 'text-mtred'}`}>
                  {pnl < 0 ? '-' : ''}
                  {Math.abs(pnl).toFixed(2)}
                </span>
                {open ? <ChevronUp size={16} className="text-txt2" /> : <ChevronDown size={16} className="text-txt2" />}
              </button>

              {open && (
                <div className="animate-fade-in border-t border-hair bg-sunken px-4 pb-3 pt-1">
                  <DottedRow
                    label="S/L"
                    value={p.sl != null ? groupPrice(p.sl, spec.digits) : 'not set'}
                    valueClass={p.sl != null ? 'text-slc' : 'text-txt2'}
                  />
                  <DottedRow
                    label="T/P"
                    value={p.tp != null ? groupPrice(p.tp, spec.digits) : 'not set'}
                    valueClass={p.tp != null ? 'text-tpc' : 'text-txt2'}
                  />
                  <DottedRow label="Swap" value={fmtUsd(p.swap)} />
                  <DottedRow label="Commission" value={fmtUsd(p.commission)} />
                  <DottedRow label="Open time" value={fmtHM(p.openTime)} />
                  {p.sl != null && p.tp != null && (
                    <DottedRow
                      label="R:R"
                      value={`1:${calcLevels(spec, p.type, p.entry, p.sl, p.tp, p.lots).rr.toFixed(2)}`}
                    />
                  )}
                  {p.comment && <DottedRow label="Comment" value={p.comment} />}
                  {(p.fillPolicy || p.expiration) && (
                    <DottedRow
                      label="Order props"
                      value={[p.fillPolicy, p.expiration].filter(Boolean).join(' • ')}
                    />
                  )}
                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    <button
                      onClick={() => doClose(p.id)}
                      className="rounded-lg bg-mtred py-2.5 text-[12px] font-bold text-white canhover:brightness-110 active:bg-mtreddeep"
                    >
                      Close Position
                    </button>
                    <button
                      onClick={() => setModifyId(p.id)}
                      className="rounded-lg bg-pill py-2.5 text-[12px] font-bold text-white canhover:bg-pillpress active:bg-pillpress"
                    >
                      Modify Position
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        })}

        {/* -- pending orders -- */}
        <ListHeader right={<span className="text-[11px] tabular-nums text-txt2">{snap.orders.length}</span>}>
          Orders
        </ListHeader>
        {snap.orders.length === 0 && (
          <div className="flex flex-col items-center gap-1.5 px-4 py-8">
            <Clock size={22} strokeWidth={1.5} className="text-txt2/50" />
            <span className="text-[12px] text-txt2">No pending orders</span>
          </div>
        )}
        {snap.orders.map((o) => {
          const spec = getSpec(o.symbol)
          const isBuy = o.type.startsWith('BUY')
          return (
            <div key={o.id} className="flex items-center gap-2.5 border-b border-hair px-3 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-bold text-white">
                  {o.symbol},{' '}
                  <span className={isBuy ? 'text-mtblue' : 'text-mtred'}>
                    {o.type.replace('_', ' ').toLowerCase()} {fmtLots(o.lots)}
                  </span>
                </span>
                <span className="block text-[11px] tabular-nums text-txt2">
                  {groupPrice(o.entry, spec.digits)}
                  {o.sl != null ? ` • SL ${groupPrice(o.sl, spec.digits)}` : ''}
                  {o.tp != null ? ` • TP ${groupPrice(o.tp, spec.digits)}` : ''}
                </span>
              </span>
              <button
                aria-label="Cancel order"
                onClick={() => {
                  const res = api.cancelOrder(o.id)
                  notify(res.ok ? 'Order canceled' : (res.error ?? 'Cancel failed'), res.ok ? 'ok' : 'err')
                }}
                className="rounded-lg bg-pill p-2 text-txt2 active:text-mtred"
              >
                <X size={14} />
              </button>
            </div>
          )
        })}
      </div>

      {/* -- modify position sheet (same risk clamps) -- */}
      <ModifySheet position={modifyPos} onClose={() => setModifyId(null)} />
    </div>
  )
}

function ModifySheet({ position, onClose }: { position: Position | null; onClose: () => void }) {
  const snap = useApp((s) => s.snap)
  const notify = useApp((s) => s.notify)
  const [sl, setSl] = useState<number | null>(null)
  const [tp, setTp] = useState<number | null>(null)

  useEffect(() => {
    if (position) {
      setSl(position.sl)
      setTp(position.tp)
    }
  }, [position?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const spec = position ? getSpec(position.symbol) : null

  const violations: Violation[] = useMemo(() => {
    if (!position || !spec) return []
    return validateOrder({
      spec,
      direction: position.type,
      lots: position.lots,
      entry: position.entry,
      sl,
      tp,
    }).filter((v) => ['SL_SIDE', 'SL_RISK', 'TP_SIDE', 'RR', 'SL_REQ', 'TP_REQ'].includes(v.code))
  }, [position, spec, sl, tp])

  if (!position || !spec) return null

  const levels = calcLevels(spec, position.type, position.entry, sl, tp, position.lots)

  return (
    <Sheet open onClose={onClose} maxHeight="70%">
      <div className="px-4 pb-5">
        <div className="flex items-baseline justify-between">
          <div className="text-[15px] font-bold text-white">Modify {position.symbol}</div>
          <div className="text-[11px] tabular-nums text-txt2">
            {position.type} {fmtLots(position.lots)} @ {groupPrice(position.entry, spec.digits)}
          </div>
        </div>

        <div className="mt-3 space-y-2.5">
          <LevelField
            kind="sl"
            label="Stop Loss"
            labelClass="text-slc"
            spec={spec}
            direction={position.type}
            entry={position.entry}
            lots={position.lots}
            value={sl}
            onChange={setSl}
            variant="plain"
            data-test="modify-sl"
          />
          <LevelField
            kind="tp"
            label="Take Profit"
            labelClass="text-tpc"
            spec={spec}
            direction={position.type}
            entry={position.entry}
            lots={position.lots}
            value={tp}
            onChange={setTp}
            variant="plain"
            data-test="modify-tp"
          />
        </div>

        <div className="mt-2.5 flex items-center justify-between rounded-lg bg-sunken px-3 py-2 text-[11px] font-medium tabular-nums">
          <span className={levels.riskUsd > RISK_LIMITS.riskPerTradeUsd + 1e-9 ? 'text-mtred' : 'text-slc'}>
            Risk: {fmtUsd(-levels.riskUsd)} / {fmtUsd(RISK_LIMITS.riskPerTradeUsd)} Max
          </span>
          <span className="text-tpc">Reward: {fmtUsd(levels.rewardUsd)}</span>
          <span className={levels.rr < RISK_LIMITS.minRewardRisk - 1e-9 ? 'text-mtred' : 'text-white'}>
            R:R = 1:{levels.rr.toFixed(2)}
          </span>
        </div>

        {violations.length > 0 && (
          <div className="mt-2.5 space-y-1 rounded-lg border border-mtred/50 bg-mtred/10 px-3 py-2">
            {violations.map((v) => (
              <div key={v.code} className="text-[11px] font-semibold text-mtred">
                {v.msg}
              </div>
            ))}
          </div>
        )}

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            onClick={onClose}
            className="rounded-lg bg-pill py-2.5 text-[13px] font-medium text-white canhover:bg-pillpress active:bg-pillpress"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              const res = api.modifyPosition(position.id, { sl, tp })
              if (res.ok) {
                notify('Position modified', 'ok')
                onClose()
              } else {
                notify(res.error ?? 'Modify rejected', 'err')
              }
            }}
            disabled={violations.length > 0}
            className={`rounded-lg py-2.5 text-[13px] font-bold text-white ${
              violations.length > 0
                ? 'cursor-not-allowed bg-mtblue opacity-40'
                : 'bg-mtblue canhover:brightness-110 active:bg-mtbluedeep'
            }`}
          >
            Save
          </button>
        </div>
      </div>
    </Sheet>
  )
}