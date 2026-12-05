import {
  ArrowUpDown,
  CandlestickChart,
  History,
  RotateCw,
  Settings2,
  ShieldAlert,
  TrendingUp,
  X,
} from 'lucide-react'
import { useApp, type TabId } from '../../store/appStore'
import { fmtUsd } from '../../lib/format'

const LINKS: Array<{ id: TabId; label: string; icon: typeof ArrowUpDown }> = [
  { id: 'quotes', label: 'Quotes', icon: ArrowUpDown },
  { id: 'charts', label: 'Charts', icon: CandlestickChart },
  { id: 'trade', label: 'Trade', icon: TrendingUp },
  { id: 'history', label: 'History', icon: History },
  { id: 'risk', label: 'Risk', icon: ShieldAlert },
]

export default function AppDrawer() {
  const open = useApp((s) => s.drawerOpen)
  const setDrawerOpen = useApp((s) => s.setDrawerOpen)
  const setManageOpen = useApp((s) => s.setManageOpen)
  const setTab = useApp((s) => s.setTab)
  const tab = useApp((s) => s.tab)
  const settings = useApp((s) => s.settings)
  const patchSettings = useApp((s) => s.patchSettings)
  const snap = useApp((s) => s.snap)

  if (!open) return null

  const statusPill = snap.risk.lockout
    ? { text: 'LOCKED', cls: 'bg-mtred/15 text-mtred border-mtred/40' }
    : settings.mode === 'live'
      ? { text: 'LIVE — BROKER FEED', cls: 'bg-slc/15 text-slc border-slc/40' }
      : { text: 'CONNECTED (DEMO)', cls: 'bg-tpc/15 text-tpc border-tpc/40' }

  return (
    <div className="absolute inset-0 z-[70]">
      <div className="absolute inset-0 bg-black/60 animate-fade-in" onClick={() => setDrawerOpen(false)} />
      <aside className="absolute bottom-0 left-0 top-0 flex w-72 flex-col bg-drawerbg border-r border-hair shadow-2xl shadow-black">
        {/* Header / account summary */}
        <div className="border-b border-hair px-4 pb-4 pt-5">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-[15px] font-bold tracking-tight text-white">
                SIGNAL<span className="text-mtblue">//</span>TUNNEL
              </div>
              <div className="mt-0.5 text-[11px] text-txt2">MT5 Risk-Enforced Terminal</div>
            </div>
            <button
              onClick={() => setDrawerOpen(false)}
              aria-label="Close menu"
              className="-mr-1 -mt-1 rounded-lg p-1.5 text-txt2 canhover:bg-panel active:bg-panel"
            >
              <X size={18} />
            </button>
          </div>

          <div className="mt-4 rounded-xl bg-panel p-3">
            <div className="text-[13px] font-semibold text-white">{snap.account.label}</div>
            <div className="mt-1.5">
              <span
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-bold tracking-wide ${statusPill.cls}`}
              >
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
                {statusPill.text}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-y-1.5 text-[11px]">
              <span className="text-txt2">Trader ID</span>
              <span className="text-right font-medium tabular-nums text-white">
                {settings.traderId || 'operator'}
              </span>
              <span className="text-txt2">Login</span>
              <span className="text-right font-medium tabular-nums text-white">
                {snap.account.login}
              </span>
              <span className="text-txt2">Balance</span>
              <span className="text-right font-semibold tabular-nums text-white">
                {fmtUsd(snap.account.balance)}
              </span>
              <span className="text-txt2">Equity</span>
              <span className="text-right font-medium tabular-nums text-white">
                {fmtUsd(snap.account.equity)}
              </span>
              {settings.mode === 'live' && (
                <>
                  <span className="text-txt2">Endpoint</span>
                  <span className="truncate text-right font-medium text-white">
                    {settings.apiBaseUrl.replace(/^https?:\/\//, '')}
                  </span>
                </>
              )}
            </div>
          </div>

          <button
            onClick={() => {
              setDrawerOpen(false)
              setManageOpen(true)
            }}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-pill py-2.5 text-[13px] font-medium text-white canhover:bg-pillpress active:bg-pillpress"
          >
            <Settings2 size={15} /> Manage Accounts
          </button>

          {/* Installed PWAs ignore pull-to-refresh, so expose an explicit reload. */}
          <button
            aria-label="Refresh App"
            onClick={() => {
              const url = new URL(window.location.href)
              url.searchParams.set('_refresh', String(Date.now()))
              window.location.replace(url.toString())
            }}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-hair bg-panel/50 py-2.5 text-[13px] font-medium text-txt2 canhover:bg-panel active:bg-panel"
          >
            <RotateCw size={15} /> Refresh App
          </button>
        </div>

        {/* Quick links */}
        <nav className="flex-1 overflow-y-auto py-2">
          {LINKS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`flex w-full items-center gap-3 px-5 py-2.5 text-[14px] canhover:bg-panel active:bg-panel ${
                tab === id ? 'text-mtblue' : 'text-white'
              }`}
            >
              <Icon size={17} strokeWidth={1.8} />
              {label}
            </button>
          ))}

          {/* Candle theme */}
          <div className="mt-3 border-t border-hair px-5 pt-3">
            <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-txt2">
              Candle Theme
            </div>
            <div className="mt-2 grid grid-cols-2 gap-1 rounded-lg bg-panel p-1">
              {(
                [
                  ['bullbear', 'Teal / Red'],
                  ['classic', 'Classic B&W'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  onClick={() => patchSettings({ chartTheme: val })}
                  className={`rounded-md py-1.5 text-[11px] font-medium ${
                    settings.chartTheme === val
                      ? 'bg-pill text-white'
                      : 'text-txt2'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="mt-2 flex items-center gap-2 px-0.5">
              <span
                className="h-2.5 w-2.5 rounded-sm"
                style={{ background: settings.chartTheme === 'classic' ? '#FFFFFF' : '#26A69A' }}
              />
              <span
                className="h-2.5 w-2.5 rounded-sm border border-leader"
                style={{ background: settings.chartTheme === 'classic' ? '#8E8E93' : '#EF5350' }}
              />
              <span className="ml-1 text-[10px] text-txt2">
                {settings.chartTheme === 'classic'
                  ? 'MT5 classic: white bullish / gray bearish'
                  : 'Teal #26A69A / red #EF5350'}
              </span>
            </div>
          </div>

          {/* Chart overlays */}
          <div className="mt-3 flex items-center justify-between border-t border-hair px-5 pt-3">
            <div>
              <div className="text-[12px] font-medium text-white">Ask price line</div>
              <div className="text-[10px] text-txt2">Dotted guide on the chart</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.showAskLine}
              aria-label="Show ask price line"
              onClick={() => patchSettings({ showAskLine: !settings.showAskLine })}
              className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                settings.showAskLine ? 'bg-mtblue' : 'bg-pill'
              }`}
            >
              <span
                className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${
                  settings.showAskLine ? 'left-[22px]' : 'left-0.5'
                }`}
              />
            </button>
          </div>
        </nav>

        <div className="border-t border-hair px-5 py-3 text-[10px] leading-relaxed text-txt2">
          Leverage 1:500 • {snap.account.currency} • v1.0.0
          <div className="mt-1.5">
            This product includes software developed by{' '}
            <a
              href="https://www.tradingview.com/"
              target="_blank"
              rel="noreferrer"
              className="text-mtblue underline"
            >
              TradingView
            </a>{' '}
            (Lightweight Charts).
          </div>
        </div>
      </aside>
    </div>
  )
}