import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import NumField from './NumField'
import { pointsToUsd, priceToPoints, usdToPoints } from '../../lib/risk'
import type { Direction, SymbolSpec } from '../../types/trading'

type Kind = 'sl' | 'tp'
type Mode = 'usd' | 'price'

interface LevelFieldProps {
  /** Which protective level this field edits. */
  kind: Kind
  label: string
  labelClass?: string
  spec: SymbolSpec
  direction: Direction
  /** Reference price levels are measured from (order entry or position entry). */
  entry: number
  lots: number
  /** Current LEVEL PRICE (always the stored value; USD is derived). */
  value: number | null
  onChange: (price: number | null) => void
  /** 'row' = MT5 bordered row with chevrons; 'plain' = −/+ pill buttons. */
  variant?: 'row' | 'plain'
  'data-test'?: string
  /** Dollar step for the steppers in USD mode. */
  stepUsd?: number
}

/**
 * SL/TP entry with a USD | PRICE toggle.
 *
 * The stored value is always a PRICE (what the broker takes); USD is a view
 * computed from the symbol spec and lot size. Toggling never loses the level —
 * both sides of the conversion stay visible via the ≈ caption.
 */
export default function LevelField({
  kind,
  label,
  labelClass = 'text-white',
  spec,
  direction,
  entry,
  lots,
  value,
  onChange,
  variant = 'row',
  'data-test': dataTest,
  stepUsd = 0.5,
}: LevelFieldProps) {
  const [mode, setMode] = useState<Mode>('usd')
  const adverse = kind === 'sl'
  const isUsd = mode === 'usd'

  const usd =
    value != null && entry > 0 ? pointsToUsd(spec, priceToPoints(spec, entry, value), lots) : null

  const commitUsd = (u: number | null) => {
    if (u == null || u <= 0 || entry <= 0) {
      onChange(null)
      return
    }
    const pts = usdToPoints(spec, u, lots)
    const raw = (direction === 'BUY') === adverse ? entry - pts * spec.point : entry + pts * spec.point
    onChange(Number(raw.toFixed(spec.digits)))
  }

  const bumpUsd = (up: boolean) => {
    const cur = usd ?? 0
    commitUsd(Math.max(0.01, Number((cur + (up ? stepUsd : -stepUsd)).toFixed(2))))
  }

  const bumpPrice = (raise: boolean) => {
    if (value == null) return
    onChange(Number((value + (raise ? 1 : -1) * 10 * spec.point).toFixed(spec.digits)))
  }

  const upLabel = isUsd
    ? `Increase ${label} by $${stepUsd.toFixed(2)}`
    : `Raise ${label} price`
  const downLabel = isUsd
    ? `Decrease ${label} by $${stepUsd.toFixed(2)}`
    : `Lower ${label} price`

  const toggle = (
    <div className="flex rounded-md bg-sunken p-0.5" role="group" aria-label={`${label} entry mode`}>
      {(['usd', 'price'] as Mode[]).map((m) => (
        <button
          key={m}
          type="button"
          onClick={() => setMode(m)}
          aria-pressed={mode === m}
          className={`rounded px-1.5 py-0.5 text-[9px] font-bold tracking-wide ${
            mode === m ? 'bg-pill text-white' : 'text-txt2'
          }`}
        >
          {m === 'usd' ? 'USD' : 'PRICE'}
        </button>
      ))}
    </div>
  )

  const field = (
    <NumField
      aria-label={isUsd ? `${label} in USD` : `${label} price`}
      data-test={dataTest}
      value={isUsd ? usd : value}
      digits={isUsd ? 2 : spec.digits}
      onCommit={isUsd ? commitUsd : onChange}
      placeholder="REQUIRED"
      bare={variant === 'row'}
      className={variant === 'row' ? 'w-24' : 'flex-1'}
    />
  )

  const caption = isUsd
    ? value != null
      ? `≈ ${value.toFixed(spec.digits)}`
      : ''
    : usd != null
      ? `≈ $${usd.toFixed(2)}`
      : ''

  if (variant === 'plain') {
    return (
      <div>
        <div className="mb-1 flex items-center justify-between">
          <div>
            <div className={`text-[11px] font-bold ${labelClass}`}>{label}</div>
            <div className="text-[10px] tabular-nums text-txt2">{caption || '—'}</div>
          </div>
          {toggle}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={downLabel}
            onClick={() => (isUsd ? bumpUsd(false) : bumpPrice(false))}
            className="h-8 w-8 shrink-0 rounded-lg bg-pill canhover:bg-pillpress active:bg-pillpress text-[14px] font-bold text-white"
          >
            −
          </button>
          {field}
          <button
            type="button"
            aria-label={upLabel}
            onClick={() => (isUsd ? bumpUsd(true) : bumpPrice(true))}
            className="h-8 w-8 shrink-0 rounded-lg bg-pill canhover:bg-pillpress active:bg-pillpress text-[14px] font-bold text-white"
          >
            +
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex items-center rounded-xl border border-leader px-3 py-2">
      <div className="flex-1">
        <div className={`text-[14px] ${labelClass}`}>{label}</div>
        <div className="text-[10px] tabular-nums text-txt2">{caption || '—'}</div>
      </div>
      {toggle}
      <div className="ml-2 flex items-center">
        {field}
        <div className="ml-1 flex shrink-0 flex-col">
          <button
            type="button"
            aria-label={upLabel}
            onClick={() => (isUsd ? bumpUsd(true) : bumpPrice(true))}
            className="flex h-4 w-6 items-center justify-center text-txt2 active:text-white"
          >
            <ChevronUp size={14} strokeWidth={2.4} />
          </button>
          <button
            type="button"
            aria-label={downLabel}
            onClick={() => (isUsd ? bumpUsd(false) : bumpPrice(false))}
            className="flex h-4 w-6 items-center justify-center text-txt2 active:text-white"
          >
            <ChevronDown size={14} strokeWidth={2.4} />
          </button>
        </div>
      </div>
    </div>
  )
}
