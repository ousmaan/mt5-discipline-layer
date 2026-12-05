"""Risk engine: run every rule, apply the strictest cap, snap down to the lot grid."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, ROUND_FLOOR

from ..config import RiskConfig
from ..domain.models import CheckResult, DecisionAction, MarketSnapshot, RiskDecision, SymbolSpec
from ..domain.signal import OrderType, SignalIn, Side
from ..execution.base import ExecutionBackend, TransientBackendError
from .rules import ALL_RULES, Rule, RuleContext, RuleResult
from .state import RiskState, RiskStateRepository


def snap_down(volume: float, step: float) -> float:
    """Snap volume DOWN to the broker grid (never round risk up)."""
    if step <= 0:
        return volume
    value, grid = Decimal(str(volume)), Decimal(str(step))
    return float((value / grid).to_integral_value(rounding=ROUND_FLOOR) * grid)


class RiskEngine:
    def __init__(
        self,
        config: RiskConfig,
        state_repo: RiskStateRepository | None = None,
        rules: tuple[Rule, ...] = ALL_RULES,
    ) -> None:
        self.config = config
        self.state_repo = state_repo
        self.rules = rules

    @staticmethod
    def _entry(signal: SignalIn, spec: SymbolSpec) -> float:
        if signal.order_type is not OrderType.MARKET and signal.price:
            return float(signal.price)
        return spec.ask if signal.side is Side.BUY else spec.bid

    def evaluate(
        self,
        signal: SignalIn,
        market: MarketSnapshot,
        backend: ExecutionBackend,
        state: RiskState | None = None,
        now: datetime | None = None,
    ) -> RiskDecision:
        now = now or datetime.now(timezone.utc)
        state = state or (self.state_repo.load() if self.state_repo else RiskState())
        spec = market.symbols.get(signal.symbol)
        if spec is None:
            return RiskDecision(
                DecisionAction.REJECT, f"unknown symbol: {signal.symbol}", 0.0,
                (CheckResult("symbol", False, "unknown symbol"),),
            )

        entry = self._entry(signal, spec)
        risk_per_lot = 0.0
        if signal.sl is not None:
            try:
                risk_per_lot = abs(backend.calc_profit(signal.symbol, signal.side, 1.0, entry, signal.sl))
            except Exception as exc:
                return RiskDecision(
                    DecisionAction.REJECT, f"risk calculation failed: {exc}", 0.0,
                    (CheckResult("risk_calculation", False, str(exc)),),
                )

        start_of_day = now.astimezone(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
        deals = tuple(d for d in market.deals_today if d.time >= start_of_day)
        exits = tuple(d for d in deals if d.entry != 0)
        realized = sum(d.profit + d.commission + d.swap for d in exits)
        floating = sum(p.profit for p in market.positions)
        day_start_equity = market.account.balance - realized

        ctx = RuleContext(
            signal=signal, market=market, backend=backend, state=state,
            config=self.config, now=now, spec=spec, entry=entry,
            risk_per_lot=risk_per_lot, realized_today=realized,
            floating=floating, exit_deals_today=exits, day_start_equity=day_start_equity,
        )

        checks: list[CheckResult] = []
        caps: list[float] = []
        for rule in self.rules:
            result: RuleResult = rule(ctx)
            checks.append(CheckResult(result.name, result.passed, result.detail, result.cap))
            if not result.passed:
                return RiskDecision(
                    DecisionAction.REJECT, f"{result.name}: {result.detail}", 0.0, tuple(checks)
                )
            if result.cap is not None and result.cap > 0:
                caps.append(result.cap)

        # Hard caps are the absolute ceiling; the discipline multiplier is a soft
        # reduction on top of them. It must never force a trade below the broker's
        # minimum lot when the hard caps would still permit that minimum.
        hard_allowed = min(signal.volume, *caps) if caps else signal.volume
        allowed = hard_allowed
        if self.config.use_risk_multiplier and state.risk_multiplier != 1.0:
            allowed *= state.risk_multiplier
            checks.append(CheckResult(
                "risk_multiplier", True,
                f"discipline multiplier {state.risk_multiplier:g}", allowed,
            ))
        allowed = snap_down(allowed, spec.volume_step)
        checks.append(CheckResult("volume_grid", True, f"snapped to {allowed:g}", allowed))

        if allowed < spec.volume_min:
            if spec.volume_min <= hard_allowed and spec.volume_min <= spec.volume_max:
                allowed = spec.volume_min
                checks.append(CheckResult(
                    "discipline_floor", True,
                    f"kept minimum {spec.volume_min:g} lots (hard caps allow {hard_allowed:g})",
                    spec.volume_min,
                ))
            else:
                return RiskDecision(
                    DecisionAction.REJECT,
                    f"allowed size {allowed:g} below symbol minimum {spec.volume_min:g}",
                    0.0, tuple(checks),
                )

        action = DecisionAction.CAP if allowed < signal.volume else DecisionAction.ALLOW
        reason = "all checks passed" if action is DecisionAction.ALLOW else (
            "; ".join(c.detail for c in checks if c.cap is not None and c.cap < signal.volume)
            or "size capped"
        )
        return RiskDecision(action, reason, allowed, tuple(checks))
