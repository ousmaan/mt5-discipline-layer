import { useEffect, useState } from 'react'
import { Eye, EyeOff, ShieldAlert, X } from 'lucide-react'
import { useApp } from '../../store/appStore'
import { api } from '../../store/appStore'

/**
 * Connection Settings ("Manage Accounts"). The ONLY place where the backend
 * endpoint / token / trader id / mode are configured. Switching to Live API
 * flips `settings.mode`; the actual wiring happens in src/services/tradingApi.ts
 * (see TODO markers there).
 */
export default function ManageAccountsModal() {
  const open = useApp((s) => s.manageOpen)
  const setOpen = useApp((s) => s.setManageOpen)
  const settings = useApp((s) => s.settings)
  const patchSettings = useApp((s) => s.patchSettings)
  const notify = useApp((s) => s.notify)

  const [draft, setDraft] = useState(settings)
  const [showToken, setShowToken] = useState(false)

  useEffect(() => {
    if (open) {
      setDraft(settings)
      setShowToken(false)
    }
  }, [open, settings])

  if (!open) return null

  const inputCls =
    'w-full rounded-lg bg-pill border border-inputline px-3 py-2.5 text-[13px] text-white placeholder-txt2 outline-none focus:border-mtblue'

  return (
    <div className="absolute inset-0 z-[80]">
      <div className="absolute inset-0 bg-black/70 animate-fade-in" onClick={() => setOpen(false)} />
      <div className="absolute inset-x-3 top-8 mx-auto max-w-[400px] animate-sheet-up rounded-2xl border border-sheetline bg-panel p-4 shadow-2xl shadow-black">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-white">Manage Accounts</h2>
          <button
            onClick={() => setOpen(false)}
            aria-label="Close"
            className="rounded-lg p-1 text-txt2 canhover:bg-pill active:bg-pill"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mt-3 space-y-3">
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-txt2">API Base URL</span>
            <input
              className={inputCls}
              value={draft.apiBaseUrl}
              onChange={(e) => setDraft({ ...draft, apiBaseUrl: e.target.value })}
              placeholder="https://bridge.example.com/v1"
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-txt2">Ingest Token</span>
            <div className="relative">
              <input
                className={`${inputCls} pr-10`}
                type={showToken ? 'text' : 'password'}
                value={draft.token}
                onChange={(e) => setDraft({ ...draft, token: e.target.value })}
                placeholder="st_live_…"
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
              />
              <button
                type="button"
                aria-label={showToken ? 'Hide token' : 'Show token'}
                onClick={() => setShowToken((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-txt2 active:text-white"
              >
                {showToken ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-txt2">Trader ID</span>
            <input
              className={inputCls}
              value={draft.traderId}
              onChange={(e) => setDraft({ ...draft, traderId: e.target.value })}
              placeholder="operator"
              spellCheck={false}
              autoCapitalize="off"
            />
          </label>

          <div>
            <span className="mb-1 block text-[11px] font-medium text-txt2">Connection Mode</span>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-sunken p-1">
              {(
                [
                  ['demo', 'Demo Simulation'],
                  ['live', 'Live API'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  onClick={() => setDraft({ ...draft, mode: val })}
                  className={`rounded-md py-2 text-[12px] font-semibold ${
                    draft.mode === val
                      ? val === 'demo'
                        ? 'bg-tpc/15 text-tpc'
                        : 'bg-mtblue/15 text-mtblue'
                      : 'text-txt2'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {draft.mode === 'live' && (
              <div className="mt-2 rounded-lg border border-mtblue/40 bg-mtblue/10 p-2.5 text-[11px] leading-snug text-mtblue">
                Live API mode streams your MT5 account through the signal-tunnel
                bridge. Set the API URL to the tunnel origin (or leave it as this
                page's origin) and paste your ingest token. Every order passes the
                backend risk engine before execution.
              </div>
            )}
          </div>

          {/* Demo-only risk preview (subtle, per spec) */}
          <button
            onClick={() => {
              api.simulateDailyLossLockout()
              notify('Simulated daily loss lockout — trading disabled', 'err')
              setOpen(false)
            }}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-mtred/40 py-2 text-[12px] font-medium text-mtred/90 active:bg-mtred/10"
          >
            <ShieldAlert size={13} /> Simulate Daily Loss Lockout
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            onClick={() => setOpen(false)}
            className="rounded-lg bg-pill py-2.5 text-[13px] font-medium text-white canhover:bg-pillpress active:bg-pillpress"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              patchSettings(draft)
              notify(
                draft.mode === 'live'
                  ? 'Saved — Live API mode connected'
                  : 'Saved — Demo Simulation mode',
                'ok',
              )
              setOpen(false)
            }}
            className="rounded-lg bg-mtblue py-2.5 text-[13px] font-semibold text-white canhover:brightness-110 active:bg-mtbluedeep"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  )
}