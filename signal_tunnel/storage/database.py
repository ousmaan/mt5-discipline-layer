"""SQLite database with WAL, busy timeout and explicit immediate transactions."""

from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

SCHEMA = """
CREATE TABLE IF NOT EXISTS signals (
  signal_id          TEXT PRIMARY KEY,
  created_at         TEXT NOT NULL,
  received_at        TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  source             TEXT NOT NULL,
  trader_id          TEXT,
  status             TEXT NOT NULL,
  payload            TEXT NOT NULL,
  attempts           INTEGER NOT NULL DEFAULT 0,
  lease_owner        TEXT,
  lease_expires_at   TEXT,
  decision           TEXT,
  decision_reason    TEXT,
  allowed_volume     REAL,
  ticket             TEXT,
  error              TEXT,
  next_attempt_at    TEXT,
  version            INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_signals_queue ON signals(status, next_attempt_at, received_at);
CREATE INDEX IF NOT EXISTS idx_signals_status ON signals(status);

CREATE TABLE IF NOT EXISTS audit_events (
  seq        INTEGER PRIMARY KEY AUTOINCREMENT,
  signal_id  TEXT NOT NULL,
  ts         TEXT NOT NULL,
  stage      TEXT NOT NULL,
  event      TEXT NOT NULL,
  actor      TEXT NOT NULL,
  detail     TEXT NOT NULL,
  prev_hash  TEXT NOT NULL,
  hash       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_signal ON audit_events(signal_id, seq);

CREATE TABLE IF NOT EXISTS worker_heartbeat (
  worker_id   TEXT PRIMARY KEY,
  last_seen   TEXT NOT NULL,
  state       TEXT NOT NULL,
  detail      TEXT
);

CREATE TABLE IF NOT EXISTS account_snapshot (
  key         TEXT PRIMARY KEY,
  captured_at TEXT NOT NULL,
  account     TEXT NOT NULL,
  positions   TEXT NOT NULL,
  orders      TEXT NOT NULL,
  summary     TEXT NOT NULL,
  closed      TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS risk_state (
  key                     TEXT PRIMARY KEY,
  consecutive_losses      INTEGER NOT NULL DEFAULT 0,
  consecutive_wins        INTEGER NOT NULL DEFAULT 0,
  cooldown_until          TEXT,
  risk_multiplier         REAL NOT NULL DEFAULT 1.0,
  peak_equity             REAL NOT NULL DEFAULT 0.0,
  last_trade_at           TEXT,
  last_synced_deal_ticket TEXT,
  day_key                 TEXT,
  daily_risk_used         REAL NOT NULL DEFAULT 0.0,
  halted_reason           TEXT,
  updated_at              TEXT NOT NULL
);
"""


class Database:
    def __init__(self, path: str | Path) -> None:
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)

    def connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(
            self.path,
            timeout=30,
            check_same_thread=False,
            isolation_level=None,  # autocommit; transactions are explicit
        )
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA busy_timeout=30000")
        conn.execute("PRAGMA synchronous=NORMAL")
        conn.execute("PRAGMA foreign_keys=ON")
        return conn

    @contextmanager
    def transaction(self) -> Iterator[sqlite3.Connection]:
        conn = self.connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            yield conn
            conn.execute("COMMIT")
        except BaseException:
            conn.execute("ROLLBACK")
            raise
        finally:
            conn.close()

    def init_schema(self) -> None:
        conn = self.connect()
        try:
            conn.executescript(SCHEMA)
            # Lightweight migration for databases created before the closed-trades column.
            columns = {row["name"] for row in conn.execute("PRAGMA table_info(account_snapshot)")}
            if "closed" not in columns:
                conn.execute("ALTER TABLE account_snapshot ADD COLUMN closed TEXT NOT NULL DEFAULT '[]'")
        finally:
            conn.close()
