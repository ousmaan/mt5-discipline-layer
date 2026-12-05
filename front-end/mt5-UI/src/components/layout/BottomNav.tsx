import { ArrowUpDown, CandlestickChart, History, ShieldAlert, TrendingUp } from 'lucide-react'
import { useApp, useNetPnl, type TabId } from '../../store/appStore'

const TABS: Array<{ id: TabId; label: string; icon: typeof ArrowUpDown }> = [
  { id: 'quotes', label: 'Quotes', icon: ArrowUpDown },
  { id: 'charts', label: 'Charts', icon: CandlestickChart },
  { id: 'trade', label: 'Trade', icon: TrendingUp },
  { id: 'history', label: 'History', icon: History },
  { id: 'risk', label: 'Risk', icon: ShieldAlert },
]

export default function BottomNav() {
  const tab = useApp((s) => s.tab)
  const setTab = useApp((s) => s.setTab)
  const netPnl = useNetPnl()

  return (
    <nav className="shrink-0 bg-black pb-[env(safe-area-inset-bottom)]">
      <div className="grid h-14 grid-cols-5">
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = tab === id
          const showPnl = id === 'trade' && Math.abs(netPnl) >= 0.005
          return (
            <button
              key={id}
              aria-label={label}
              aria-current={active ? 'page' : undefined}
              onClick={() => setTab(id)}
              className={`relative flex flex-col items-center justify-center gap-[3px] canhover:bg-rowpress active:bg-rowpress ${
                active ? 'text-mtblue' : 'text-white'
              }`}
            >
              <Icon size={22} strokeWidth={active ? 2 : 1.6} />
              {showPnl ? (
                // MT5 shows the net P&L as a pill in place of the tab label
                <span
                  className={`rounded-md px-1.5 py-[1px] text-[10px] font-bold leading-[13px] tabular-nums ${
                    netPnl < 0 ? 'bg-mtred/25 text-mtred' : 'bg-mtblue text-white'
                  }`}
                >
                  {netPnl < 0 ? '-' : ''}
                  {Math.abs(netPnl).toFixed(2)}
                </span>
              ) : (
                <span className="text-[11px] font-medium leading-[13px]">{label}</span>
              )}
            </button>
          )
        })}
      </div>
    </nav>
  )
}