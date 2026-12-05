import type { ReactNode } from 'react'
import { Menu } from 'lucide-react'
import { useApp } from '../../store/appStore'

/** MT5 screen header: ☰ + title + optional right-side actions. */
export default function TopBar({
  title,
  right,
}: {
  title: string
  right?: ReactNode
}) {
  const setDrawerOpen = useApp((s) => s.setDrawerOpen)
  return (
    <div className="flex h-12 shrink-0 items-center gap-1 bg-black px-1">
      <button
        aria-label="Open menu"
        onClick={() => setDrawerOpen(true)}
        className="flex h-11 w-11 items-center justify-center text-white canhover:bg-panel active:bg-panel rounded-lg"
      >
        <Menu size={22} strokeWidth={1.8} />
      </button>
      <span className="flex-1 text-[17px] font-semibold tracking-tight">{title}</span>
      {right}
    </div>
  )
}

/** Square icon button used in top bars. */
export function TopBarIcon({
  onClick,
  label,
  active = false,
  children,
}: {
  onClick: () => void
  label: string
  active?: boolean
  children: ReactNode
}) {
  return (
    <button
      aria-label={label}
      onClick={onClick}
      className={`flex h-11 w-10 items-center justify-center rounded-lg canhover:bg-panel active:bg-panel ${
        active ? 'text-mtblue' : 'text-white'
      }`}
    >
      {children}
    </button>
  )
}