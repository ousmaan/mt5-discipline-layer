import { splitPipette } from '../../lib/format'

interface PipPriceProps {
  value: number
  digits: number
  /** Base text color class, e.g. "text-white". */
  color?: string
  /** Tick direction — flashes MT5 blue on uptick, red on downtick. */
  flashDir?: 'up' | 'down' | 'flat'
  /** Extra classes for the whole span. */
  className?: string
  /** Hide the raised pipette (used where space is tight). */
  plain?: boolean
}

/**
 * MT5 mobile price rendering: the final fractional digit (the "pipette")
 * is raised as a superscript — e.g. 1.0813⁶ — with tabular-nums everywhere.
 */
export default function PipPrice({
  value,
  digits,
  color = 'text-white',
  flashDir,
  className = '',
  plain = false,
}: PipPriceProps) {
  const [base, pip] = splitPipette(value, digits)
  const flash =
    flashDir === 'up' ? 'text-mtblue' : flashDir === 'down' ? 'text-mtred' : null
  return (
    <span className={`tabular-nums ${flash ?? color} ${className}`}>
      {base}
      {!plain && (
        // Deterministic raise (UA `vertical-align: super` differs across
        // browsers) — pipette sits 0.25em above the baseline, MT5-like.
        <span className="relative top-[-0.25em] align-baseline text-[0.62em] leading-none">
          {pip}
        </span>
      )}
    </span>
  )
}

/** Bid price (MT5 green/teal). */
export function BidPrice(props: Omit<PipPriceProps, 'color'>) {
  return <PipPrice {...props} color="text-bidc" />
}

/** Ask price (MT5 red). */
export function AskPrice(props: Omit<PipPriceProps, 'color'>) {
  return <PipPrice {...props} color="text-askc" />
}