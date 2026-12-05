"""Repositories: queue operations and hash-chained audit events."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable

from ..domain.models import AuditEvent
from ..domain.signal import SignalIn
from .database import Database

_UPDATABLE = frozenset(
    {
        "status", "decision", "decision_reason", "allowed_volume", "ticket",
        "error", "attempts", "next_attempt_at", "lease_owner", "lease_expires_at",
    }
)


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _iso(value: datetime) -> str:
    return value.isoformat()


@dataclass
class SignalRecord:
    signal_id: str
    created_at: str
    received_at: str
    updated_at: str
    source: str
    trader_id: str | None
    status: str
    payload: str
    attempts: int
    lease_owner: str | None
    lease_expires_at: str | None
    decision: str | None
    decision_reason: str | None
    allowed_volume: float | None
    ticket: str | None
    error: str | None
    next_attempt_at: str | None
    version: int

    def signal(self) -> SignalIn:
        return SignalIn.model_validate_json(self.payload)

    @classmethod
    def from_row(cls, row: Any) -> "SignalRecord":
        return cls(**{key: row[key] for key in cls.__dataclass_fields__})


class SignalRepository:
    def __init__(self, db: Database) -> None:
        self.db = db

    def insert_if_absent(self, signal: SignalIn) -> tuple[SignalRecord, bool]:
        now = _iso(utcnow())
        payload = signal.payload()
        with self.db.transaction() as conn:
            existing = conn.execute(
                "SELECT * FROM signals WHERE signal_id = ?", (signal.signal_id,)
            ).fetchone()
            if existing is not None:
                return SignalRecord.from_row(existing), False
            conn.execute(
                """
                INSERT INTO signals (
                  signal_id, created_at, received_at, updated_at, source, trader_id,
                  status, payload, attempts, version
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)
                """,
                (
                    signal.signal_id,
                    _iso(signal.created_at),
                    now,
                    now,
                    signal.source,
                    signal.trader_id,
                    "pending",
                    json.dumps(payload, ensure_ascii=False, sort_keys=True),
                ),
            )
            row = conn.execute(
                "SELECT * FROM signals WHERE signal_id = ?", (signal.signal_id,)
            ).fetchone()
            return SignalRecord.from_row(row), True

    def get(self, signal_id: str) -> SignalRecord | None:
        conn = self.db.connect()
        try:
            row = conn.execute("SELECT * FROM signals WHERE signal_id = ?", (signal_id,)).fetchone()
            return SignalRecord.from_row(row) if row else None
        finally:
            conn.close()

    def claim(self, worker_id: str, lease_seconds: int, limit: int = 1) -> list[SignalRecord]:
        now = utcnow()
        lease_expiry = _iso(now + timedelta(seconds=lease_seconds))
        with self.db.transaction() as conn:
            candidates = conn.execute(
                """
                SELECT signal_id FROM signals
                WHERE status IN ('pending', 'retry')
                  AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
                ORDER BY received_at ASC
                LIMIT ?
                """,
                (_iso(now), limit),
            ).fetchall()
            ids = [row["signal_id"] for row in candidates]
            for signal_id in ids:
                conn.execute(
                    """
                    UPDATE signals
                       SET status = 'processing', lease_owner = ?, lease_expires_at = ?,
                           updated_at = ?, version = version + 1
                     WHERE signal_id = ? AND status IN ('pending', 'retry')
                    """,
                    (worker_id, lease_expiry, _iso(now), signal_id),
                )
            if not ids:
                return []
            placeholders = ", ".join("?" for _ in ids)
            claimed = conn.execute(
                f"SELECT * FROM signals WHERE signal_id IN ({placeholders}) ORDER BY received_at",
                ids,
            ).fetchall()
            return [SignalRecord.from_row(row) for row in claimed]

    def update(self, signal_id: str, **changes: Any) -> None:
        unknown = set(changes) - _UPDATABLE
        if unknown:
            raise ValueError(f"Non-updatable signal fields: {sorted(unknown)}")
        now = _iso(utcnow())
        assignments = [f"{name} = ?" for name in changes]
        assignments.append("updated_at = ?")
        assignments.append("version = version + 1")
        params = list(changes.values()) + [now, signal_id]
        with self.db.transaction() as conn:
            conn.execute(
                f"UPDATE signals SET {', '.join(assignments)} WHERE signal_id = ?",
                params,
            )

    def release_expired_leases(self, max_attempts: int = 3) -> int:
        """Recover signals whose worker died mid-processing.

        Attempts are incremented here too, so a repeatedly crashing worker cannot
        keep a signal alive forever; it dead-letters at max_attempts.
        """
        now = _iso(utcnow())
        with self.db.transaction() as conn:
            cursor = conn.execute(
                """
                UPDATE signals
                   SET status = CASE WHEN attempts + 1 >= ? THEN 'dead' ELSE 'retry' END,
                       attempts = attempts + 1,
                       lease_owner = NULL, lease_expires_at = NULL,
                       next_attempt_at = ?, updated_at = ?, version = version + 1
                 WHERE status = 'processing' AND lease_expires_at < ?
                """,
                (max_attempts, now, now, now),
            )
            return cursor.rowcount

    def list_signals(self, status: str | None = None, limit: int = 50) -> list[SignalRecord]:
        conn = self.db.connect()
        try:
            if status:
                rows = conn.execute(
                    "SELECT * FROM signals WHERE status = ? ORDER BY received_at DESC LIMIT ?",
                    (status, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM signals ORDER BY received_at DESC LIMIT ?", (limit,)
                ).fetchall()
            return [SignalRecord.from_row(row) for row in rows]
        finally:
            conn.close()

    def summary(self) -> dict[str, int]:
        conn = self.db.connect()
        try:
            rows = conn.execute("SELECT status, COUNT(*) AS n FROM signals GROUP BY status").fetchall()
            return {row["status"]: row["n"] for row in rows}
        finally:
            conn.close()


class AuditRepository:
    def __init__(self, db: Database, chain: bool = True) -> None:
        self.db = db
        self.chain = chain

    @staticmethod
    def _hash(prev: str, ts: str, signal_id: str, stage: str, event: str, detail: str) -> str:
        material = "|".join((prev, ts, signal_id, stage, event, detail))
        return hashlib.sha256(material.encode("utf-8")).hexdigest()

    def append(
        self,
        signal_id: str,
        stage: str,
        event: str,
        actor: str,
        detail: dict[str, Any] | None = None,
    ) -> AuditEvent:
        ts = _iso(utcnow())
        detail_text = json.dumps(detail or {}, ensure_ascii=False, sort_keys=True, default=str)
        with self.db.transaction() as conn:
            row = conn.execute(
                "SELECT hash FROM audit_events ORDER BY seq DESC LIMIT 1"
            ).fetchone()
            prev = row["hash"] if row else "0" * 64
            digest = self._hash(prev, ts, signal_id, stage, event, detail_text) if self.chain else ""
            conn.execute(
                """
                INSERT INTO audit_events (signal_id, ts, stage, event, actor, detail, prev_hash, hash)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (signal_id, ts, stage, event, actor, detail_text, prev, digest),
            )
            seq = conn.execute("SELECT last_insert_rowid() AS n").fetchone()["n"]
        return AuditEvent(seq, signal_id, ts, stage, event, actor, detail or {}, prev, digest)

    def for_signal(self, signal_id: str) -> list[AuditEvent]:
        conn = self.db.connect()
        try:
            rows = conn.execute(
                "SELECT * FROM audit_events WHERE signal_id = ? ORDER BY seq", (signal_id,)
            ).fetchall()
            return [
                AuditEvent(
                    seq=row["seq"],
                    signal_id=row["signal_id"],
                    ts=row["ts"],
                    stage=row["stage"],
                    event=row["event"],
                    actor=row["actor"],
                    detail=json.loads(row["detail"]),
                    prev_hash=row["prev_hash"],
                    hash=row["hash"],
                )
                for row in rows
            ]
        finally:
            conn.close()

    def verify_chain(self) -> tuple[bool, str]:
        conn = self.db.connect()
        try:
            rows = conn.execute("SELECT * FROM audit_events ORDER BY seq").fetchall()
        finally:
            conn.close()
        prev = "0" * 64
        for row in rows:
            expected = self._hash(
                prev, row["ts"], row["signal_id"], row["stage"], row["event"], row["detail"]
            )
            if row["prev_hash"] != prev or row["hash"] != expected:
                return False, f"audit chain broken at seq {row['seq']}"
            prev = row["hash"]
        return True, f"{len(rows)} events verified"


class AccountSnapshotRepository:
    """Latest account/position state published by the worker for the UI."""

    def __init__(self, db: Database) -> None:
        self.db = db

    def save(self, account: Any, positions: Iterable[Any], orders: Iterable[Any],
             symbols: dict | None = None, closed: list | None = None,
             daily_pnl: float = 0.0) -> None:
        positions = list(positions)
        orders = list(orders)
        summary = {
            "balance": account.balance,
            "equity": account.equity,
            "unrealized_pnl": round(sum(p.profit for p in positions), 2),
            "margin": account.margin,
            "free_margin": account.free_margin,
            "currency": account.currency,
            "server": account.server,
            "login": account.login,
            "open_positions": len(positions),
            "pending_orders": len(orders),
            "gross_lots": round(sum(p.volume for p in positions) + sum(o.volume for o in orders), 2),
            "symbols": symbols or {},
            "daily_realized_pnl": round(daily_pnl, 2),
        }
        payload = {
            "account": account.__dict__,
            "positions": [p.__dict__ for p in positions],
            "orders": [o.__dict__ for o in orders],
        }
        now = _iso(utcnow())
        conn = self.db.connect()
        try:
            conn.execute(
                """
                INSERT INTO account_snapshot (key, captured_at, account, positions, orders, summary, closed)
                VALUES ('default', ?, ?, ?, ?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET
                  captured_at = excluded.captured_at, account = excluded.account,
                  positions = excluded.positions, orders = excluded.orders,
                  summary = excluded.summary, closed = excluded.closed
                """,
                (
                    now,
                    json.dumps(payload["account"], ensure_ascii=False),
                    json.dumps(payload["positions"], ensure_ascii=False),
                    json.dumps(payload["orders"], ensure_ascii=False),
                    json.dumps(summary, ensure_ascii=False),
                    json.dumps(closed or [], ensure_ascii=False, default=str),
                ),
            )
        finally:
            conn.close()

    def latest(self) -> dict | None:
        conn = self.db.connect()
        try:
            row = conn.execute("SELECT * FROM account_snapshot WHERE key = 'default'").fetchone()
        finally:
            conn.close()
        if row is None:
            return None
        return {
            "captured_at": row["captured_at"],
            **json.loads(row["summary"]),
            "positions": json.loads(row["positions"]),
            "orders": json.loads(row["orders"]),
            "closed_trades": json.loads(row["closed"] or "[]"),
        }


class HeartbeatRepository:
    def __init__(self, db: Database) -> None:
        self.db = db

    def beat(self, worker_id: str, state: str, detail: str = "") -> None:
        now = _iso(utcnow())
        conn = self.db.connect()
        try:
            conn.execute(
                """
                INSERT INTO worker_heartbeat (worker_id, last_seen, state, detail) VALUES (?, ?, ?, ?)
                ON CONFLICT(worker_id) DO UPDATE SET
                  last_seen = excluded.last_seen, state = excluded.state, detail = excluded.detail
                """,
                (worker_id, now, state, detail),
            )
        finally:
            conn.close()

    def all(self) -> list[dict[str, str]]:
        conn = self.db.connect()
        try:
            rows = conn.execute("SELECT * FROM worker_heartbeat ORDER BY worker_id").fetchall()
            return [dict(row) for row in rows]
        finally:
            conn.close()
