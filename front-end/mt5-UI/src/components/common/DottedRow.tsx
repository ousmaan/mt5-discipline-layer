import type { ReactNode } from 'react'
import { C } from '../../lib/theme'

/** MT5 dotted-leader summary row: "Balance ............ $6,013.13". */
export default function DottedRow({
  label,
  value,
  valueClass = 'text-white',
  labelClass = '',
}: {
  label: string
  value: ReactNode
  valueClass?: string
  labelClass?: string
}) {
  return (
    <div className="flex items-end px-4 py-[7px]">
      <span className={`text-[13px] text-txt2 ${labelClass}`}>{label}</span>
      <span
        aria-hidden
        className="mx-2 mb-[5px] h-[3px] flex-1"
        style={{
          backgroundImage: `radial-gradient(circle at 1.5px 1.5px, ${C.leaderDot} 1px, transparent 1.4px)`,
          backgroundSize: '6px 3px',
          backgroundRepeat: 'repeat-x',
        }}
      />
      <span className={`text-[13px] font-medium tabular-nums ${valueClass}`}>{value}</span>
    </div>
  )
}

/** Uppercase section header used across MT5 lists (e.g. "POSITIONS"). */
export function ListHeader({
  children,
  right,
}: {
  children: ReactNode
  right?: ReactNode
}) {
  return (
    <div className="flex items-center justify-between bg-panel px-4 py-1.5">
      <span className="text-[11px] font-semibold tracking-[0.08em] text-txt2">
        {children}
      </span>
      {right}
    </div>
  )
}