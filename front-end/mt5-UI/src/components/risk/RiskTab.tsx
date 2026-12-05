import { useApp } from '../../store/appStore'
import { fmtCountdown, fmtLots, fmtUsd } from '../../lib/format'
import { RISK_LIMITS } from '../../lib/risk'
import TopBar from '../layout/TopBar'
import DottedRow, { ListHeader } from '../common/DottedRow'

/**
 * RISK tab — 100% READ-ONLY discipline monitor.
 *
 * HARD RULE: this screen must never render an <input>, slider, or toggle.
 * Risk parameters are enforced by backend source code; the terminal only
 * reports them. The demo lockout trigger lives exclusively in the
 * Manage Accounts modal.
 */
export default function RiskTab() {
  const snap = useApp((s) => s.snap)
  const risk = snap.risk
  const limits = snap.limits ?? RISK_LIMITS

  const cooldownMs = risk.cooldownUntil != null ? risk.cooldownUntil - Date.now() : 0
  const streakText =
    risk.streak.kind === 'none'
      ? 'none'
      : `${risk.streak.count} ${risk.streak.kind}${risk.streak.count > 1 ? 's' : ''} in a row`

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TopBar title="Risk" />
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        {/* read-only lock badge */}
        <div className="mx-3 mt-3 flex items-center gap-2 rounded-lg border border-inputline bg-panel px-3 py-2">
          <span className="text-[13px]">🔒</span>
          <span className="text-[11px] font-medium leading-snug text-txt2">
            Read-Only — Risk parameters are enforced by backend source code
          </span>
        </div>

        {/* Section 1 — RISK STATE */}
        <div className="mt-3">
          <ListHeader
            right={
              risk.lockout ? (
                <span className="rounded bg-mtred px-1.5 py-0.5 text-[10px] font-bold text-white">LOCKED</span>
              ) : (
                <span className="rounded bg-tpc/15 px-1.5 py-0.5 text-[10px] font-bold text-tpc">NORMAL</span>
              )
            }
          >
            Risk State
          </ListHeader>
          <DottedRow
            label="Daily realized P&L"
            value={fmtUsd(risk.dailyRealizedUsd, true)}
            valueClass={risk.dailyRealizedUsd >= 0 ? 'text-mtblue' : 'text-mtred'}
          />
          <DottedRow label="Wins / Losses (today)" value={`${risk.wins} / ${risk.losses}`} />
          <DottedRow
            label="Loss streak"
            value={risk.streak.kind === 'loss' ? `${risk.streak.count}` : '0'}
            valueClass={risk.streak.kind === 'loss' ? 'text-mtred' : 'text-white'}
          />
          <DottedRow label="Streak" value={streakText} />
          <DottedRow
            label="Cooldown"
            value={cooldownMs > 0 ? fmtCountdown(cooldownMs) : 'none'}
            valueClass={cooldownMs > 0 ? 'text-slc' : 'text-white'}
          />
          <DottedRow label="Multiplier" value={risk.multiplier} valueClass="text-tpc" />
          <DottedRow
            label="Open exposure"
            value={`${fmtLots(risk.openLots)} / ${limits.maxExposureLots.toFixed(2)} lots`}
            valueClass={risk.openLots > limits.maxExposureLots ? 'text-mtred' : 'text-white'}
          />
        </div>

        {/* Section 2 — ACTIVE LIMITS */}
        <div className="mt-3">
          <ListHeader>Active Limits</ListHeader>
          <DottedRow label="Risk / trade" value={fmtUsd(limits.riskPerTradeUsd)} valueClass="text-slc" />
          <DottedRow
            label="Max lots / trade"
            value={`${limits.maxLotsPerTrade.toFixed(2)} lots`}
          />
          <DottedRow label="Max exposure" value={`${limits.maxExposureLots.toFixed(2)} lots`} />
          <DottedRow label="Max concurrent" value={String(limits.maxConcurrentPositions)} />
          <DottedRow label="Daily loss limit" value={fmtUsd(limits.dailyLossLimitUsd)} valueClass="text-mtred" />
          <DottedRow label="Min R:R" value={`1:${limits.minRewardRisk.toFixed(2)}`} valueClass="text-tpc" />
          <DottedRow label="Stop loss" value="REQUIRED" valueClass="text-slc" />
          <DottedRow label="Allowed symbols" value={limits.allowedSymbols.join(', ')} />
        </div>

        <div className="px-4 pt-4 text-center text-[10px] leading-relaxed text-txt2">
          This monitor has no editable controls by design. Breaching the daily loss
          limit disables every execution path in the terminal until the cooldown
          expires (persistent on the live backend).
        </div>
      </div>
    </div>
  )
}