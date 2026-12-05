"""Immutable-ish value objects passed between layers."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum
from typing import Any


class DecisionAction(str, Enum):
    ALLOW = "allow"
    CAP = "cap"
    REJECT = "reject"


class SignalStatus(str, Enum):
    PENDING = "pending"
    PROCESSING = "processing"
    RETRY = "retry"
    REJECTED = "rejected"
    DEAD = "dead"
    FILLED = "filled"
    DRY_RUN = "dry_run"
    ALREADY_PRESENT = "already_present"


@dataclass(frozen=True)
class AccountInfo:
    login: int
    balance: float
    equity: float
    margin: float
    free_margin: float
    currency: str
    server: str
    name: str
    kind: str
    trade_allowed: bool


@dataclass(frozen=True)
class SymbolSpec:
    symbol: str
    digits: int
    point: float
    contract_size: float
    volume_min: float
    volume_max: float
    volume_step: float
    tick_size: float
    tick_value: float
    trade_mode: int
    bid: float
    ask: float
    currency_profit: str
    currency_base: str

    @property
    def tradable(self) -> bool:
        # 4 == SYMBOL_TRADE_MODE_FULL
        return self.trade_mode == 4


@dataclass(frozen=True)
class Position:
    ticket: int
    symbol: str
    side: str
    volume: float
    price_open: float
    sl: float
    tp: float
    profit: float
    comment: str


@dataclass(frozen=True)
class Order:
    ticket: int
    symbol: str
    side: str
    volume: float
    price_open: float
    sl: float
    tp: float
    state: str
    comment: str


@dataclass(frozen=True)
class Deal:
    ticket: int
    symbol: str
    volume: float
    profit: float
    commission: float
    swap: float
    time: datetime
    entry: int


@dataclass(frozen=True)
class OrderResult:
    retcode: int
    retcode_details: str
    order: int
    deal: int
    volume: float
    price: float
    comment: str
    dry_run: bool = False

    @property
    def ok(self) -> bool:
        # 10008 = PLACED, 10009 = DONE
        return self.dry_run or self.retcode in (10008, 10009)


@dataclass(frozen=True)
class CheckResult:
    name: str
    passed: bool
    detail: str
    cap: float | None = None


@dataclass(frozen=True)
class RiskDecision:
    action: DecisionAction
    reason: str
    allowed_volume: float
    checks: tuple[CheckResult, ...] = field(default_factory=tuple)


@dataclass(frozen=True)
class MarketSnapshot:
    account: AccountInfo
    symbols: dict[str, SymbolSpec]
    positions: tuple[Position, ...]
    orders: tuple[Order, ...]
    deals_today: tuple[Deal, ...]


@dataclass(frozen=True)
class AuditEvent:
    seq: int
    signal_id: str
    ts: str
    stage: str
    event: str
    actor: str
    detail: dict[str, Any]
    prev_hash: str
    hash: str
