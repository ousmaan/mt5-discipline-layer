"""Dry-run wrapper: performs all reads for real, logs writes instead of sending them."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from ..domain.models import AccountInfo, Deal, Order, OrderResult, Position, SymbolSpec
from ..domain.signal import SignalIn, Side
from ..logging import get_logger
from .base import ExecutionBackend

log = get_logger("execution.dry_run")


class DryRunBackend:
    """Delegates reads, intercepts writes. Safe end-to-end rehearsal."""

    def __init__(self, delegate: ExecutionBackend) -> None:
        self.delegate = delegate
        self.calls: list[dict[str, Any]] = []

    def connect(self) -> None:
        self.delegate.connect()

    def disconnect(self) -> None:
        self.delegate.disconnect()

    def get_account_info(self) -> AccountInfo:
        return self.delegate.get_account_info()

    def get_symbols(self) -> dict[str, SymbolSpec]:
        return self.delegate.get_symbols()

    def get_positions(self) -> tuple[Position, ...]:
        return self.delegate.get_positions()

    def get_orders(self) -> tuple[Order, ...]:
        return self.delegate.get_orders()

    def get_deals_since(self, since: datetime) -> tuple[Deal, ...]:
        return self.delegate.get_deals_since(since)

    def calc_profit(self, symbol: str, side: Side, volume: float, entry: float, exit: float) -> float:
        return self.delegate.calc_profit(symbol, side, volume, entry, exit)

    def ensure_symbol(self, symbol: str) -> SymbolSpec:
        return self.delegate.ensure_symbol(symbol)

    def _record(self, op: str, **kwargs: Any) -> OrderResult:
        entry = {"op": op, **kwargs}
        self.calls.append(entry)
        log.info("DRY-RUN %s", op, extra={"event": op, "signal_id": kwargs.get("signal_id", "")})
        return OrderResult(
            retcode=0,
            retcode_details="dry_run",
            order=0,
            deal=0,
            volume=float(kwargs.get("volume", 0.0)),
            price=float(kwargs.get("price", 0.0)),
            comment=str(kwargs.get("comment", "")),
            dry_run=True,
        )

    def send_market_order(self, signal: SignalIn, volume: float, comment: str) -> OrderResult:
        return self._record(
            "send_market_order", signal_id=signal.signal_id, symbol=signal.symbol,
            side=signal.side.value, volume=volume, sl=signal.sl, tp=signal.tp, comment=comment,
        )

    def send_pending_order(self, signal: SignalIn, volume: float, comment: str) -> OrderResult:
        return self._record(
            "send_pending_order", signal_id=signal.signal_id, symbol=signal.symbol,
            side=signal.side.value, order_type=signal.order_type.value, volume=volume,
            price=signal.price, stoplimit=signal.stoplimit, sl=signal.sl, tp=signal.tp,
            comment=comment,
        )

    def modify_sl_tp(
        self, symbol: str, position_ticket: int | None, order_ticket: int | None,
        sl: float | None, tp: float | None,
    ) -> OrderResult:
        return self._record(
            "modify_sl_tp", symbol=symbol, position_ticket=position_ticket,
            order_ticket=order_ticket, sl=sl, tp=tp,
        )

    def close_position(self, symbol: str, ticket: int) -> OrderResult:
        return self._record("close_position", symbol=symbol, ticket=ticket)

    def delete_order(self, symbol: str, ticket: int) -> OrderResult:
        return self._record("delete_order", symbol=symbol, ticket=ticket)
