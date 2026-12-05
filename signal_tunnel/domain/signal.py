"""The signal contract between Country A (manual terminal) and Country B (bot)."""

from __future__ import annotations

import hashlib
import re
import uuid
from datetime import datetime, timezone
from enum import Enum

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class Side(str, Enum):
    BUY = "buy"
    SELL = "sell"


class OrderType(str, Enum):
    MARKET = "market"
    LIMIT = "limit"
    STOP = "stop"
    STOP_LIMIT = "stop_limit"


SYMBOL_RE = re.compile(r"^[A-Z0-9._-]{2,32}$")


class SignalIn(BaseModel):
    """A manual order signal. It is data only: no credentials, no trading rights."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    signal_id: str = Field(default_factory=lambda: str(uuid.uuid4()), min_length=8, max_length=64)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    source: str = "terminal-a"
    trader_id: str = "operator"
    symbol: str
    side: Side
    order_type: OrderType = OrderType.MARKET
    volume: float
    price: float | None = None
    stoplimit: float | None = None
    sl: float | None = None
    tp: float | None = None
    expiration: datetime | None = None
    comment: str = ""

    @field_validator("signal_id")
    @classmethod
    def _check_signal_id(cls, value: str) -> str:
        if not re.fullmatch(r"[A-Za-z0-9._-]{8,64}", value):
            raise ValueError("signal_id must be 8-64 chars of letters, digits, dot, dash or underscore")
        return value

    @field_validator("symbol")
    @classmethod
    def _check_symbol(cls, value: str) -> str:
        value = value.upper()
        if not SYMBOL_RE.fullmatch(value):
            raise ValueError("symbol must be 2-32 uppercase letters/digits/._-")
        return value

    @field_validator("volume")
    @classmethod
    def _check_volume(cls, value: float) -> float:
        if not (0 < value <= 1000):
            raise ValueError("volume must be greater than 0 and at most 1000")
        return value

    @model_validator(mode="after")
    def _cross_check(self) -> "SignalIn":
        if self.order_type in (OrderType.LIMIT, OrderType.STOP, OrderType.STOP_LIMIT):
            if self.price is None or self.price <= 0:
                raise ValueError("price is required and must be positive for pending orders")
        if self.order_type is OrderType.STOP_LIMIT and (self.stoplimit is None or self.stoplimit <= 0):
            raise ValueError("stoplimit is required for stop_limit orders")
        for label, value in (("sl", self.sl), ("tp", self.tp), ("price", self.price)):
            if value is not None and value <= 0:
                raise ValueError(f"{label} must be positive when provided")
        if self.sl is not None and self.tp is not None:
            if self.side is Side.BUY and not self.sl < self.tp:
                raise ValueError("for buy signals sl must be below tp")
            if self.side is Side.SELL and not self.sl > self.tp:
                raise ValueError("for sell signals sl must be above tp")
        if len(self.comment) > 31:
            raise ValueError("comment must be at most 31 characters")
        return self

    @property
    def client_tag(self) -> str:
        """Short deterministic tag stored in MT5's 31-char comment field."""
        digest = hashlib.sha256(self.signal_id.encode("utf-8")).hexdigest()[:12]
        return f"ST-{digest}"

    @property
    def is_pending(self) -> bool:
        return self.order_type is not OrderType.MARKET

    def payload(self) -> dict:
        return self.model_dump(mode="json")
