"""Persistent risk state: loss streaks, cooldowns, risk multiplier, daily budgets."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Iterable

from ..config import RiskConfig
from ..domain.models import Deal
from ..logging import get_logger
from ..storage.database import Database
from ..storage.repositories import utcnow

if TYPE_CHECKING:
    pass

log = get_logger("risk.state")


@dataclass
class RiskState:
    key: str = "default"
    consecutive_losses: int = 0
    consecutive_wins: int = 0
    cooldown_until: str | None = None
    risk_multiplier: float = 1.0
    peak_equity: float = 0.0
    last_trade_at: str | None = None
    last_synced_deal_ticket: str | None = None
    day_key: str | None = None
    daily_risk_used: float = 0.0
    halted_reason: str | None = None
    updated_at: str = ""


class RiskStateRepository:
    def __init__(self, db: Database) -> None:
        self.db = db

    def load(self, key: str = "default") -> RiskState:
        conn = self.db.connect()
        try:
            row = conn.execute("SELECT * FROM risk_state WHERE key = ?", (key,)).fetchone()
        finally:
            conn.close()
        if row is None:
            state = RiskState(key=key, updated_at=utcnow().isoformat())
            self.save(state)
            return state
        return RiskState(**{name: row[name] for name in RiskState.__dataclass_fields__})

    def save(self, state: RiskState) -> None:
        state.updated_at = utcnow().isoformat()
        conn = self.db.connect()
        try:
            conn.execute(
                """
                INSERT INTO risk_state (
                  key, consecutive_losses, consecutive_wins, cooldown_until,
                  risk_multiplier, peak_equity, last_trade_at, last_synced_deal_ticket,
                  day_key, daily_risk_used, halted_reason, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET
                  consecutive_losses = excluded.consecutive_losses,
                  consecutive_wins = excluded.consecutive_wins,
                  cooldown_until = excluded.cooldown_until,
                  risk_multiplier = excluded.risk_multiplier,
                  peak_equity = excluded.peak_equity,
                  last_trade_at = excluded.last_trade_at,
                  last_synced_deal_ticket = excluded.last_synced_deal_ticket,
                  day_key = excluded.day_key,
                  daily_risk_used = excluded.daily_risk_used,
                  halted_reason = excluded.halted_reason,
                  updated_at = excluded.updated_at
                """,
                (
                    state.key, state.consecutive_losses, state.consecutive_wins,
                    state.cooldown_until, state.risk_multiplier, state.peak_equity,
                    state.last_trade_at, state.last_synced_deal_ticket, state.day_key,
                    state.daily_risk_used, state.halted_reason, state.updated_at,
                ),
            )
        finally:
            conn.close()

    @staticmethod
    def _reset_day_if_needed(state: RiskState, now: datetime) -> None:
        day = now.date().isoformat()
        if state.day_key != day:
            state.day_key = day
            state.daily_risk_used = 0.0

    def mark_trade(self, state: RiskState, risk_usd: float, now: datetime | None = None) -> None:
        """Called after an order is accepted, to budget risk and enforce spacing."""
        now = now or utcnow()
        self._reset_day_if_needed(state, now)
        state.last_trade_at = now.isoformat()
        state.daily_risk_used += max(0.0, risk_usd)
        self.save(state)

    def sync_outcomes(
        self,
        state: RiskState,
        deals: Iterable[Deal],
        equity: float,
        cfg: RiskConfig,
        now: datetime | None = None,
    ) -> tuple[RiskState, list[str]]:
        """Fold newly closed trades into streak/cooldown/multiplier state."""
        now = now or utcnow()
        self._reset_day_if_needed(state, now)
        if equity > state.peak_equity:
            state.peak_equity = equity
        elif state.peak_equity <= 0:
            state.peak_equity = equity

        last = state.last_synced_deal_ticket
        last_num = int(last) if last and last.isdigit() else -1
        newly = [d for d in sorted(deals, key=lambda x: x.ticket) if d.ticket > last_num]
        events: list[str] = []

        for deal in newly:
            if deal.entry == 0:  # entry deal, not a closed trade
                continue
            pnl = deal.profit + deal.commission + deal.swap
            if pnl < 0:
                state.consecutive_losses += 1
                state.consecutive_wins = 0
                if state.consecutive_losses == 1:
                    state.risk_multiplier = cfg.risk_multiplier_after_loss
                elif state.consecutive_losses >= 2:
                    state.risk_multiplier = cfg.risk_multiplier_after_two_losses
                events.append(f"loss {pnl:.2f} -> streak {state.consecutive_losses}, multiplier {state.risk_multiplier}")
                if state.consecutive_losses >= cfg.max_consecutive_losses:
                    state.cooldown_until = (
                        now + timedelta(minutes=cfg.cooldown_minutes_after_loss_streak)
                    ).isoformat()
                    state.halted_reason = "loss_streak"
                    events.append(f"cooldown until {state.cooldown_until}")
            elif pnl > 0:
                state.consecutive_wins += 1
                state.consecutive_losses = 0
                events.append(f"win {pnl:.2f} -> win streak {state.consecutive_wins}")
                if state.consecutive_wins >= cfg.wins_to_recover_risk:
                    state.risk_multiplier = cfg.initial_risk_multiplier
                    state.halted_reason = None
                    state.cooldown_until = None
                    events.append("risk multiplier restored")
            if newly:
                state.last_synced_deal_ticket = str(max(d.ticket for d in newly))

        if not newly:
            # Still advance past entry deals so they are not reprocessed.
            if deals:
                state.last_synced_deal_ticket = str(max(d.ticket for d in deals))

        self.save(state)
        if events:
            log.info("Risk state updated: %s", "; ".join(events))
        return state, events
