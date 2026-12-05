"""Execution orchestration: reconcile first, send once, verify, record."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from ..domain.models import DecisionAction, RiskDecision, SignalStatus
from ..domain.signal import SignalIn
from ..logging import get_logger
from ..storage.repositories import AuditRepository
from .base import ExecutionBackend, PermanentBackendError, TransientBackendError

log = get_logger("execution.executor")

# Retcodes that are worth retrying after reconciliation.
_TRANSIENT = {10014, 10021, 10024, 10029, 10030, 10031, 10032, 10033, 10034,
              10035, 10036, 10037, 10038, 10039, 10040, 10041}


@dataclass(frozen=True)
class ExecutionOutcome:
    status: SignalStatus
    ticket: str | None
    detail: dict[str, Any]


class ExecutionService:
    def __init__(self, backend: ExecutionBackend, audit: AuditRepository, actor: str = "bot") -> None:
        self.backend = backend
        self.audit = audit
        self.actor = actor

    def _find_tagged(self, tag: str) -> int | None:
        for position in self.backend.get_positions():
            if position.comment == tag:
                return position.ticket
        for order in self.backend.get_orders():
            if order.comment == tag:
                return order.ticket
        return None

    def execute(self, signal: SignalIn, decision: RiskDecision) -> ExecutionOutcome:
        if decision.action is DecisionAction.REJECT:
            raise PermanentBackendError("refusing to execute a rejected signal")
        tag = signal.client_tag
        self.backend.ensure_symbol(signal.symbol)

        # Idempotency: a previous attempt may have filled before we crashed.
        existing = self._find_tagged(tag)
        if existing is not None:
            log.info("Signal already present on MT5", extra={"signal_id": signal.signal_id, "ticket": existing})
            self.audit.append(signal.signal_id, "execution", "already_present", self.actor,
                              {"ticket": existing, "tag": tag})
            return ExecutionOutcome(SignalStatus.ALREADY_PRESENT, str(existing), {"tag": tag})

        volume = decision.allowed_volume
        if signal.is_pending:
            result = self.backend.send_pending_order(signal, volume, tag)
        else:
            result = self.backend.send_market_order(signal, volume, tag)

        if not result.ok:
            error = f"MT5 retcode {result.retcode}: {result.retcode_details}"
            self.audit.append(signal.signal_id, "execution", "order_failed", self.actor,
                              {"retcode": result.retcode, "detail": result.retcode_details, "tag": tag})
            if result.retcode in _TRANSIENT:
                raise TransientBackendError(error)
            raise PermanentBackendError(error)

        # Verify against the terminal before declaring success.
        ticket = self._find_tagged(tag)
        ticket_value = str(ticket) if ticket is not None else (str(result.order) if result.order else None)
        status = SignalStatus.DRY_RUN if result.dry_run else SignalStatus.FILLED
        detail = {
            "tag": tag,
            "volume": volume,
            "retcode": result.retcode,
            "retcode_details": result.retcode_details,
            "verified_ticket": ticket,
            "result_order": result.order,
        }
        self.audit.append(signal.signal_id, "execution", status.value, self.actor, detail)
        log.info("Order placed", extra={"signal_id": signal.signal_id, "ticket": ticket_value, "stage": "execution"})
        return ExecutionOutcome(status, ticket_value, detail)
