import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, ChevronsUpDown } from 'lucide-react'
import { api, useApp } from '../../store/appStore'
import { getSpec, SYMBOL_SPECS } from '../../services/tradingApi'
import {
  RISK_LIMITS,
  autoLevels,
  calcLevels,
  estimateMargin,
  validateOrder,
} from '../../lib/risk'
import type { Direction, OrderType } from '../../types/trading'
import { fmtUsd, groupPrice } from '../../lib/format'
import Sheet from '../common/Sheet'
import NumField from '../common/NumField'
import LevelField from '../common/LevelField'

const TYPE_TABS: Array<{ id: OrderType; label: string }> = [
  { id: 'MARKET', label: 'Market Execution' },
  { id: 'BUY_LIMIT', label: 'Buy Limit' },
  { id: 'SELL_LIMIT', label: 'Sell Limit' },
  { id: 'BUY_STOP', label: 'Buy Stop' },
  { id: 'SELL_STOP', label: 'Sell Stop' },
]

const FILL_POLICIES = ['Fill or Kill', 'Return']
const EXPIRATIONS = ['GTC', 'Day', 'Speculative']

/** Stacked chevron spinner, MT5-style. */
function Spinner({
  onUp,
  onDown,
  upLabel,
  downLabel,
}: {
  onUp: () => void
  onDown: () => void
  upLabel: string
  downLabel: string
}) {
  return (
    <div className="ml-1 flex shrink-0 flex-col">
      <button
        aria-label={upLabel}
        onClick={onUp}
        className="flex h-4 w-6 items-center justify-center text-txt2 active:text-white"
      >
        <ChevronUp size={14} strokeWidth={2.4} />
      </button>
      <button
        aria-label={downLabel}
        onClick={onDown}
        className="flex h-4 w-6 items-center justify-center text-txt2 active:text-white"
      >
        <ChevronDown size={14} strokeWidth={2.4} />
      </button>
    </div>
  )
}

/** MT5 bordered settings row: label left, control right. */
function MtRow({
  label,
  labelClass = 'text-white',
  children,
}: {
  label: string
  labelClass?: string
  children: React.ReactNode
}) {
  return (
    <div className="flex items-center rounded-xl border border-leader px-3 py-2">
      <span className={`flex-1 text-[14px] ${labelClass}`}>{label}</span>
      {children}
    </div>
  )
}

export default function NewOrderSheet() {
  const sheet = useApp((s) => s.orderSheet)
  const close = useApp((s) => s.closeOrderSheet)
  const snap = useApp((s) => s.snap)
  const notify = useApp((s) => s.notify)

  // -- local form state -------------------------------------------------------
  const [symbol, setSymbol] = useState('XAUUSD')
  const [orderType, setOrderType] = useState<OrderType>('MARKET')
  const [side, setSide] = useState<Direction>('BUY')
  const [lots, setLots] = useState(0.01)
  const [entry, setEntry] = useState(0)
  const [sl, setSl] = useState<number | null>(null)
  const [tp, setTp] = useState<number | null>(null)
  const [fillPolicy, setFillPolicy] = useState(FILL_POLICIES[0])
  const [expiration, setExpiration] = useState(EXPIRATIONS[0])
  const [comment, setComment] = useState('')
  const [symOpen, setSymOpen] = useState(false)

  const spec = getSpec(symbol)
  const quote = snap.quotes.find((q) => q.symbol === symbol)
  const locked = snap.risk.lockout
  const openLots = snap.positions.reduce((a, p) => a + p.lots, 0)
  const direction: Direction =
    orderType === 'MARKET' ? side : orderType.startsWith('BUY') ? 'BUY' : 'SELL'

  // -- init / re-init when the sheet opens -------------------------------------
  useEffect(() => {
    if (!sheet.open) return
    const sym = sheet.symbol ?? 'XAUUSD'
    const q = snap.quotes.find((x) => x.symbol === sym)
    setSymbol(sym)
    setOrderType(sheet.orderType ?? 'MARKET')
    setSide('BUY')
    setLots(0.01)
    setFillPolicy(FILL_POLICIES[0])
    setExpiration(EXPIRATIONS[0])
    setComment('')
    setSymOpen(false)
    if (q) {
      const px = q.bid
      setEntry(Number(px.toFixed(getSpec(sym).digits)))
      // Market BUY fills at the ask, so anchor the auto levels to the price
      // the order will actually be validated against.
      const auto = autoLevels(getSpec(sym), 'BUY', q.ask, 0.01)
      setSl(auto.sl)
      setTp(auto.tp)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet.open])

  // -- policy re-derivation (SL = Max Risk, TP = Min R:R) -----------------------
  // Auto levels follow the live price so a moving market never pushes risk past
  // the limit or disables the buttons. A manual SL/TP edit pins them until the
  // symbol / side / volume / order type changes.
  const levelsTouched = useRef(false)
  useEffect(() => {
    levelsTouched.current = false
  }, [sheet.open, symbol, orderType, side, lots])

  useEffect(() => {
    if (!sheet.open || !quote || levelsTouched.current) return
    // Market orders fill at the ask (BUY) / bid (SELL); anchoring the levels to
    // that price keeps the spread from eating into the risk budget.
    const anchor = orderType === 'MARKET' ? (side === 'BUY' ? quote.ask : quote.bid) : entry
    const auto = autoLevels(spec, direction, anchor, lots)
    setSl(auto.sl)
    setTp(auto.tp)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet.open, symbol, orderType, side, lots, entry, quote?.ask, quote?.bid])

  if (!sheet.open || !quote) return null

  const execPrice = orderType === 'MARKET' ? (side === 'BUY' ? quote.ask : quote.bid) : entry
  // While the levels are untouched, derive them from the current quote in the
  // same render so the risk check never lags a tick behind the price.
  const autoNow =
    orderType === 'MARKET' && !levelsTouched.current
      ? autoLevels(spec, direction, execPrice, lots)
      : null
  const effSl = autoNow ? autoNow.sl : sl
  const effTp = autoNow ? autoNow.tp : tp
  const levels = calcLevels(spec, direction, execPrice, effSl, effTp, lots)
  const violations = validateOrder({
    spec,
    direction,
    lots,
    entry: execPrice,
    sl: effSl,
    tp: effTp,
    openLots,
    openCount: snap.positions.length,
    locked,
  })
  const blocked = violations.length > 0

  const stepPrice = (setter: (v: number | null) => void, val: number | null, dir: 1 | -1) => {
    if (val == null) return
    setter(Number((val + dir * 10 * spec.point).toFixed(spec.digits)))
  }
  const stepLots = (dir: 1 | -1) =>
    setLots((l) =>
      Math.min(RISK_LIMITS.maxLotsPerTrade, Math.max(0.01, Number((l + dir * 0.01).toFixed(2)))),
    )

  const exec = (asSide?: Direction) => {
    const d: Direction = orderType === 'MARKET' ? (asSide ?? side) : direction
    const execEntry = orderType === 'MARKET' ? (d === 'BUY' ? quote.ask : quote.bid) : entry
    const auto = orderType === 'MARKET' ? autoLevels(spec, d, execEntry, lots) : null
    const useSl = auto ? auto.sl : sl
    const useTp = auto ? auto.tp : tp

    const viols = validateOrder({
      spec,
      direction: d,
      lots,
      entry: execEntry,
      sl: useSl,
      tp: useTp,
      openLots,
      openCount: snap.positions.length,
      locked,
    })
    if (viols.length > 0) {
      notify(viols[0].msg, 'err')
      return
    }
    const res = api.placeOrder({
      symbol,
      direction: d,
      orderType,
      lots,
      price: orderType === 'MARKET' ? undefined : execEntry,
      sl: useSl,
      tp: useTp,
      comment: comment.trim() || undefined,
      fillPolicy: orderType === 'MARKET' ? fillPolicy : undefined,
      expiration: orderType === 'MARKET' ? undefined : expiration,
    })
    if (res.ok) {
      const lv = calcLevels(spec, d, execEntry, useSl, useTp, lots)
      notify(
        orderType === 'MARKET'
          ? `${d} ${lots.toFixed(2)} ${symbol} @ ${groupPrice(execEntry, spec.digits)} • SL ${fmtUsd(-lv.riskUsd)} / TP ${fmtUsd(lv.rewardUsd)}`
          : `${orderType.replace('_', ' ')} ${lots.toFixed(2)} ${symbol} placed`,
        'ok',
      )
      close()
    } else {
      notify(res.error ?? 'Order rejected', 'err')
    }
  }

  const margin = estimateMargin(spec, quote.ask, lots)

  return (
    <Sheet open onClose={close} maxHeight="92%">
      <div className="px-4 pb-5">
        {/* -- header: symbol picker + live bid/ask -- */}
        <div className="relative flex items-start justify-between">
          <div>
            <button
              onClick={() => setSymOpen((v) => !v)}
              className="flex items-center gap-1 text-[19px] font-bold text-mtblue active:opacity-70"
            >
              {symbol}
              <ChevronsUpDown size={16} strokeWidth={2.4} />
            </button>
            <div className="mt-0.5 text-[12px] text-txt2">{spec.title}</div>
            {symOpen && (
              <div className="absolute left-0 top-9 z-10 w-40 overflow-hidden rounded-xl border border-leader bg-panel shadow-xl shadow-black/60">
                {SYMBOL_SPECS.map((s) => (
                  <button
                    key={s.symbol}
                    onClick={() => {
                      setSymbol(s.symbol)
                      setSymOpen(false)
                      const q = snap.quotes.find((x) => x.symbol === s.symbol)
                      if (q) setEntry(Number(q.bid.toFixed(s.digits)))
                    }}
                    className={`flex w-full items-center justify-between px-3 py-2.5 text-[13px] font-semibold active:bg-pill ${
                      s.symbol === symbol ? 'text-mtblue' : 'text-white'
                    }`}
                  >
                    {s.symbol}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="flex gap-4 pt-0.5 text-[17px] font-bold tabular-nums text-mtblue">
            <span>{groupPrice(quote.bid, spec.digits)}</span>
            <span>{groupPrice(quote.ask, spec.digits)}</span>
          </div>
        </div>

        {/* -- order type tabs (plain MT5 text tabs) -- */}
        <div className="mt-3 flex gap-5 overflow-x-auto pb-1">
          {TYPE_TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setOrderType(t.id)}
              className={`shrink-0 whitespace-nowrap text-[15px] ${
                orderType === t.id ? 'font-bold text-mtblue' : 'font-medium text-inksoft'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* -- market side toggle -- */}
        {orderType === 'MARKET' && (
          <div className="mt-2 grid grid-cols-2 gap-1 rounded-lg bg-sunken p-1">
            {(['BUY', 'SELL'] as Direction[]).map((sd) => (
              <button
                key={sd}
                onClick={() => setSide(sd)}
                className={`rounded-md py-1.5 text-[12px] font-bold ${
                  side === sd
                    ? sd === 'BUY'
                      ? 'bg-mtblue/20 text-mtblue'
                      : 'bg-mtred/20 text-mtred'
                    : 'text-txt2'
                }`}
              >
                {sd === 'BUY' ? 'Buy @ Ask' : 'Sell @ Bid'}
              </button>
            ))}
          </div>
        )}

        {/* -- volume (MT5 bordered spinner row) -- */}
        <div className="mt-3 space-y-2.5">
          <MtRow label="Volume">
            <NumField
              aria-label="Volume in lots"
              data-test="nof-lots"
              bare
              value={lots}
              digits={2}
              onCommit={(v) =>
                setLots(Math.min(RISK_LIMITS.maxLotsPerTrade, Math.max(0.01, v ?? 0.01)))
              }
              className="w-20"
            />
            <Spinner onUp={() => stepLots(1)} onDown={() => stepLots(-1)} upLabel="Increase lots" downLabel="Decrease lots" />
            <span className="ml-2 border-l border-leader pl-3 text-[13px] text-txt2">Lots</span>
          </MtRow>

          <input
            type="range"
            min={0.01}
            max={RISK_LIMITS.maxLotsPerTrade}
            step={0.01}
            value={lots}
            onChange={(e) => setLots(parseFloat(e.target.value))}
            className="w-full"
            aria-label="Volume slider"
          />

          <div className="flex items-center justify-between text-[12px]">
            <span className="text-txt2">
              <span className="font-medium text-mtblue">Margin</span> ≈ {fmtUsd(margin)} USD
            </span>
            <span className="tabular-nums text-txt2">Free: {fmtUsd(snap.account.freeMargin)} USD</span>
          </div>

          {/* -- entry (limit/stop) -- */}
          {orderType !== 'MARKET' && (
            <MtRow label="Price">
              <NumField
                aria-label="Entry price"
                data-test="nof-entry"
                bare
                value={entry}
                digits={spec.digits}
                onCommit={(v) => {
                  if (v != null && v > 0) setEntry(v)
                }}
                className="w-28"
              />
              <Spinner
                onUp={() => stepPrice((v) => v != null && setEntry(v), entry, 1)}
                onDown={() => stepPrice((v) => v != null && setEntry(v), entry, -1)}
                upLabel="Raise entry price"
                downLabel="Lower entry price"
              />
            </MtRow>
          )}

          {/* -- mandatory SL / TP rows (USD | PRICE toggle) -- */}
          <LevelField
            kind="sl"
            label="Stop Loss"
            labelClass="text-slc"
            spec={spec}
            direction={direction}
            entry={execPrice}
            lots={lots}
            value={effSl}
            onChange={(v) => {
              levelsTouched.current = true
              setSl(v)
            }}
            variant="row"
            data-test="nof-sl"
          />
          <LevelField
            kind="tp"
            label="Take Profit"
            labelClass="text-tpc"
            spec={spec}
            direction={direction}
            entry={execPrice}
            lots={lots}
            value={effTp}
            onChange={(v) => {
              levelsTouched.current = true
              setTp(v)
            }}
            variant="row"
            data-test="nof-tp"
          />

          {/* -- live telemetry -- */}
          <div className="flex items-center justify-between rounded-lg bg-sunken px-3 py-2 text-[11px] font-medium tabular-nums">
            <span className={levels.riskUsd > RISK_LIMITS.riskPerTradeUsd + 1e-9 ? 'text-mtred' : 'text-slc'}>
              Risk: {fmtUsd(-levels.riskUsd)} / {fmtUsd(RISK_LIMITS.riskPerTradeUsd)} Max
            </span>
            <span className="text-txt2">
              Reward: <span className="text-tpc">{fmtUsd(levels.rewardUsd)}</span>
            </span>
            <span className="text-txt2">
              R:R ={' '}
              <span className={levels.rr < RISK_LIMITS.minRewardRisk - 1e-9 ? 'text-mtred' : 'text-white'}>
                1:{levels.rr.toFixed(2)}
              </span>
            </span>
          </div>

          {/* -- broker order properties -- */}
          {orderType === 'MARKET' ? (
            <button
              onClick={() =>
                setFillPolicy((f) => FILL_POLICIES[(FILL_POLICIES.indexOf(f) + 1) % FILL_POLICIES.length])
              }
              className="flex w-full items-center justify-between px-1 py-1 text-[13px] active:opacity-70"
            >
              <span className="text-txt2">Fill policy:</span>
              <span className="flex items-center gap-1 font-medium text-mtblue">
                {fillPolicy}
                <ChevronsUpDown size={13} />
              </span>
            </button>
          ) : (
            <button
              onClick={() =>
                setExpiration((f) => EXPIRATIONS[(EXPIRATIONS.indexOf(f) + 1) % EXPIRATIONS.length])
              }
              className="flex w-full items-center justify-between px-1 py-1 text-[13px] active:opacity-70"
            >
              <span className="text-txt2">Expiration:</span>
              <span className="flex items-center gap-1 font-medium text-mtblue">
                {expiration}
                <ChevronsUpDown size={13} />
              </span>
            </button>
          )}
          <div className="flex items-center justify-between px-1 py-1">
            <span className="text-[13px] text-txt2">Comment:</span>
            <input
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Add comment"
              aria-label="Order comment"
              className="w-48 bg-transparent text-right text-[13px] font-medium text-mtblue outline-none placeholder:text-mtblue/80"
            />
          </div>
        </div>

        {/* -- violations + actions -- */}
        {blocked && (
          <div className="mt-2.5 space-y-1 rounded-lg border border-mtred/50 bg-mtred/10 px-3 py-2">
            {violations.map((v) => (
              <div key={v.code} className="text-[11px] font-semibold leading-snug text-mtred">
                {v.msg}
              </div>
            ))}
          </div>
        )}

        <div className="mt-3 grid grid-cols-2 gap-2.5">
          {orderType === 'MARKET' ? (
            <>
              <button
                onClick={() => exec('SELL')}
                disabled={blocked}
                className={`rounded-xl py-3.5 text-[15px] font-bold text-white ${
                  blocked ? 'cursor-not-allowed bg-mtred opacity-40' : 'bg-mtred active:bg-mtreddeep'
                }`}
              >
                Sell
              </button>
              <button
                onClick={() => exec('BUY')}
                disabled={blocked}
                className={`rounded-xl py-3.5 text-[15px] font-bold text-white ${
                  blocked ? 'cursor-not-allowed bg-mtblue opacity-40' : 'bg-mtblue active:bg-mtbluedeep'
                }`}
              >
                Buy
              </button>
            </>
          ) : (
            <button
              onClick={() => exec()}
              disabled={blocked}
              className={`col-span-2 rounded-xl py-3.5 text-[15px] font-bold text-white ${
                blocked ? 'cursor-not-allowed bg-mtblue opacity-40' : 'bg-mtblue active:bg-mtbluedeep'
              }`}
            >
              Place {TYPE_TABS.find((t) => t.id === orderType)?.label}
            </button>
          )}
        </div>
        <div className="mt-2 text-center text-[10px] leading-relaxed text-txt2">
          SL auto-sets to {fmtUsd(RISK_LIMITS.riskPerTradeUsd)} Max Risk • TP auto-sets to 1:
          {RISK_LIMITS.minRewardRisk} Min R:R — tightening SL / extending TP is allowed, the
          reverse is blocked.
        </div>
      </div>
    </Sheet>
  )
}