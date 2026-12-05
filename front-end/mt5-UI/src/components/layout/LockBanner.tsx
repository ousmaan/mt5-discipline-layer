import { useApp } from '../../store/appStore'

/** Global red banner shown whenever the risk engine has locked trading. */
export default function LockBanner() {
  const snap = useApp((s) => s.snap)
  if (!snap.risk.lockout) return null
  const cd = snap.risk.cooldownUntil
  const msLeft = cd != null ? cd - Date.now() : 0
  return (
    <div className="flex shrink-0 items-center gap-2 bg-mtred px-3 py-1.5">
      <span className="text-[13px]">⛔</span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[12px] font-bold tracking-wide text-white">
          DAILY LOSS LIMIT BREACHED — TRADING DISABLED
        </div>
        <div className="truncate text-[10px] text-white/85">
          {snap.risk.lockReason ?? 'Risk limit breached'}
          {msLeft > 0 ? ` • cooldown ${Math.ceil(msLeft / 1000)}s` : ''}
        </div>
      </div>
    </div>
  )
}