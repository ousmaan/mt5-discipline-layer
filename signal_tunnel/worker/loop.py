"""Single-leader-capable worker loop with leases, retries and reconciliation."""

from __future__ import annotations

import threading
import uuid
from datetime import datetime, timedelta, timezone

from ..config import Settings
from ..domain.models import DecisionAction, MarketSnapshot, SignalStatus
from ..domain.signal import Side
from ..execution.base import ExecutionBackend, PermanentBackendError, TransientBackendError
from ..execution.executor import ExecutionService
from ..logging import get_logger
from ..risk.engine import RiskEngine
from ..risk.state import RiskStateRepository
from ..storage.repositories import (
    AccountSnapshotRepository, AuditRepository, HeartbeatRepository,
    SignalRecord, SignalRepository, utcnow,
)

log = get_logger("worker")


class Worker:
    def __init__(
        self,
        settings: Settings,
        signals: SignalRepository,
        audit: AuditRepository,
        heartbeats: HeartbeatRepository,
        backend: ExecutionBackend,
        risk: RiskEngine,
        executor: ExecutionService,
        state_repo: RiskStateRepository,
        snapshots: AccountSnapshotRepository,
        worker_id: str | None = None,
    ) -> None:
        self.settings = settings
        self.signals = signals
        self.audit = audit
        self.heartbeats = heartbeats
        self.backend = backend
        self.risk = risk
        self.executor = executor
        self.state_repo = state_repo
        self.snapshots = snapshots
        self.worker_id = worker_id or f"worker-{uuid.uuid4().hex[:8]}"
        self.stop = threading.Event()
        self.last_snapshot_at: datetime | None = None

    def request_stop(self) -> None:
        self.stop.set()

    def _snapshot(self) -> MarketSnapshot:
        now = utcnow()
        midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
        return MarketSnapshot(
            account=self.backend.get_account_info(),
            symbols=self.backend.get_symbols(),
            positions=self.backend.get_positions(),
            orders=self.backend.get_orders(),
            deals_today=self.backend.get_deals_since(midnight),
        )

    def _fail(self, record: SignalRecord, error: Exception, transient: bool) -> None:
        attempts = record.attempts + 1
        max_attempts = self.settings.worker.max_attempts
        exhausted = attempts >= max_attempts
        if not transient or exhausted:
            status = SignalStatus.DEAD
            next_at = None
        else:
            status = SignalStatus.RETRY
            delay = self.settings.worker.backoff_base_seconds * (2 ** (attempts - 1))
            next_at = (utcnow() + timedelta(seconds=delay)).isoformat()
        self.signals.update(
            record.signal_id,
            status=status.value,
            attempts=attempts,
            error=f"{type(error).__name__}: {error}",
            next_attempt_at=next_at,
            lease_owner=None,
            lease_expires_at=None,
        )
        self.audit.append(
            record.signal_id, "worker", "attempt_failed", self.worker_id,
            {"attempt": attempts, "transient": transient, "status": status.value, "error": str(error)},
        )
        log.warning("Signal %s failed (%s): %s", record.signal_id, status.value, error,
                    extra={"signal_id": record.signal_id, "stage": "worker"})

    def _process(self, record: SignalRecord) -> None:
        signal = record.signal()
        self.audit.append(record.signal_id, "worker", "claimed", self.worker_id,
                          {"source": signal.source, "symbol": signal.symbol})
        try:
            market = self._snapshot()
            state = self.state_repo.load()
            state, events = self.state_repo.sync_outcomes(
                state, market.deals_today, market.account.equity, self.settings.risk
            )
            if events:
                self.audit.append(record.signal_id, "risk", "state_sync", self.worker_id, {"events": events})
            decision = self.risk.evaluate(signal, market, self.backend, state=state)
            self.audit.append(record.signal_id, "risk", decision.action.value, self.worker_id, {
                "reason": decision.reason,
                "allowed_volume": decision.allowed_volume,
                "checks": [c.__dict__ for c in decision.checks],
            })
            if decision.action is DecisionAction.REJECT:
                self.signals.update(
                    record.signal_id,
                    status=SignalStatus.REJECTED.value,
                    decision=decision.action.value,
                    decision_reason=decision.reason,
                    error=None,
                    lease_owner=None,
                    lease_expires_at=None,
                )
                log.info("Signal rejected: %s", decision.reason, extra={"signal_id": record.signal_id})
                return

            outcome = self.executor.execute(signal, decision)
            if outcome.status in (SignalStatus.FILLED, SignalStatus.DRY_RUN) and signal.sl is not None:
                spec = market.symbols.get(signal.symbol)
                if spec is not None:
                    try:
                        entry = spec.ask if signal.side.value == "buy" else spec.bid
                        risk_usd = abs(self.backend.calc_profit(
                            signal.symbol, signal.side, decision.allowed_volume, entry, signal.sl
                        ))
                        self.state_repo.mark_trade(state, risk_usd)
                    except Exception:
                        log.exception("Could not update risk state after trade")
            self.signals.update(
                record.signal_id,
                status=outcome.status.value,
                decision=decision.action.value,
                decision_reason=decision.reason,
                allowed_volume=decision.allowed_volume,
                ticket=outcome.ticket,
                error=None,
                next_attempt_at=None,
                lease_owner=None,
                lease_expires_at=None,
            )
        except PermanentBackendError as exc:
            self._fail(record, exc, transient=False)
        except TransientBackendError as exc:
            self._fail(record, exc, transient=True)
        except Exception as exc:  # unknown failures are retried, but bounded
            log.exception("Unexpected worker error", extra={"signal_id": record.signal_id})
            self._fail(record, exc, transient=True)

    def _maybe_publish_snapshot(self) -> None:
        """Publish account/position state for the UI every ~5 seconds."""
        now = utcnow()
        if self.last_snapshot_at and (now - self.last_snapshot_at).total_seconds() < 5:
            return
        try:
            market = self._snapshot()
            symbols: dict = {}
            for name in dict.fromkeys(
                self.settings.risk.allowed_symbols + self.settings.risk.blocked_symbols
            ):
                spec = market.symbols.get(name)
                if spec is None:
                    continue
                try:
                    per_unit = abs(self.backend.calc_profit(name, Side.BUY, 1.0, spec.ask, spec.ask + 1.0))
                except Exception:
                    per_unit = 0.0
                symbols[name] = {
                    "digits": spec.digits,
                    "bid": spec.bid,
                    "ask": spec.ask,
                    "volume_min": spec.volume_min,
                    "volume_step": spec.volume_step,
                    "contract_size": spec.contract_size,
                    "currency_profit": spec.currency_profit,
                    "usd_per_price_unit": round(per_unit, 4),
                }
            deals = self.backend.get_deals_since(now - timedelta(days=7))
            closed = [
                {
                    "ticket": d.ticket, "symbol": d.symbol, "volume": d.volume,
                    "time": d.time.isoformat(), "entry": d.entry,
                    "profit": round(d.profit, 2), "commission": round(d.commission, 2),
                    "swap": round(d.swap, 2),
                    "net": round(d.profit + d.commission + d.swap, 2),
                }
                for d in sorted(deals, key=lambda x: x.time, reverse=True) if d.entry != 0
            ]
            daily_pnl = sum(
                d.profit + d.commission + d.swap for d in deals if d.entry != 0
            )
            self.snapshots.save(market.account, market.positions, market.orders,
                                symbols, closed, daily_pnl)
            self.last_snapshot_at = now
        except Exception:
            log.exception("Could not publish account snapshot")

    def run(self, once: bool = False) -> None:
        self.backend.connect()
        self.heartbeats.beat(self.worker_id, "starting")
        log.info("Worker %s started (mode=%s)", self.worker_id, self.settings.mode)
        try:
            while not self.stop.is_set():
                try:
                    self._maybe_publish_snapshot()
                    self.signals.release_expired_leases(self.settings.worker.max_attempts)
                    claimed = self.signals.claim(
                        self.worker_id, self.settings.worker.lease_seconds, limit=10
                    )
                    if not claimed:
                        self.heartbeats.beat(self.worker_id, "idle")
                        if once:
                            break
                        self.stop.wait(self.settings.worker.poll_interval_seconds)
                        continue
                    for record in claimed:
                        if self.stop.is_set():
                            break
                        self._process(record)
                    self.heartbeats.beat(self.worker_id, "working", f"processed {len(claimed)}")
                    if once:
                        break
                except Exception:
                    log.exception("Worker loop error")
                    self.heartbeats.beat(self.worker_id, "error")
                    self.stop.wait(max(1.0, self.settings.worker.poll_interval_seconds))
        finally:
            self.heartbeats.beat(self.worker_id, "stopped")
            self.backend.disconnect()
            log.info("Worker %s stopped", self.worker_id)
