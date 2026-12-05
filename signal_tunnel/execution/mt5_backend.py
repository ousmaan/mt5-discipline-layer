"""Live backend using the official MetaTrader5 Python API on the Country B PC."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import MetaTrader5 as mt5

from ..config import MT5Config
from ..domain.models import AccountInfo, Deal, Order, OrderResult, Position, SymbolSpec
from ..domain.signal import OrderType, SignalIn, Side
from .base import PermanentBackendError, TransientBackendError

_MAGIC = 20261203
_INVALID_FILL = getattr(mt5, "TRADE_RETCODE_INVALID_FILL", 10014)

_PENDING_TYPE = {
    (OrderType.LIMIT, Side.BUY): mt5.ORDER_TYPE_BUY_LIMIT,
    (OrderType.LIMIT, Side.SELL): mt5.ORDER_TYPE_SELL_LIMIT,
    (OrderType.STOP, Side.BUY): mt5.ORDER_TYPE_BUY_STOP,
    (OrderType.STOP, Side.SELL): mt5.ORDER_TYPE_SELL_STOP,
    (OrderType.STOP_LIMIT, Side.BUY): mt5.ORDER_TYPE_BUY_STOP_LIMIT,
    (OrderType.STOP_LIMIT, Side.SELL): mt5.ORDER_TYPE_SELL_STOP_LIMIT,
}


def _retcode_done() -> int:
    return mt5.TRADE_RETCODE_DONE


class MT5Backend:
    def __init__(self, config: MT5Config) -> None:
        self.config = config

    def connect(self) -> None:
        kwargs: dict = {"timeout": self.config.timeout_ms}
        if self.config.terminal_path:
            kwargs["path"] = self.config.terminal_path
        if self.config.login is not None:
            kwargs["login"] = self.config.login
        if self.config.password:
            kwargs["password"] = self.config.password
        if self.config.server:
            kwargs["server"] = self.config.server
        if not mt5.initialize(**kwargs):
            raise TransientBackendError(f"mt5.initialize failed: {mt5.last_error()}")
        if self.config.login is not None and mt5.account_info().login != self.config.login:
            raise PermanentBackendError("MT5 logged into a different account than configured")

    def disconnect(self) -> None:
        mt5.shutdown()

    # ---- reads -------------------------------------------------------
    def get_account_info(self) -> AccountInfo:
        info = mt5.account_info()
        if info is None:
            raise TransientBackendError(f"account_info unavailable: {mt5.last_error()}")
        return AccountInfo(
            login=info.login,
            balance=float(info.balance),
            equity=float(info.equity),
            margin=float(info.margin),
            free_margin=float(info.margin_free),
            currency=info.currency,
            server=info.server,
            name=info.name,
            kind=str(getattr(info, "trade_mode", getattr(info, "type", ""))),
            trade_allowed=bool(getattr(info, "trade_allowed", True)),
        )

    @staticmethod
    def _spec(info) -> SymbolSpec:
        return SymbolSpec(
            symbol=info.name,
            digits=int(info.digits),
            point=float(info.point),
            contract_size=float(getattr(info, "trade_contract_size", 0) or getattr(info, "contract_size", 0)),
            volume_min=float(info.volume_min),
            volume_max=float(info.volume_max),
            volume_step=float(info.volume_step),
            tick_size=float(info.trade_tick_size),
            tick_value=float(getattr(info, "trade_tick_value", 0)),
            trade_mode=int(info.trade_mode),
            bid=float(info.bid),
            ask=float(info.ask),
            currency_profit=info.currency_profit,
            currency_base=info.currency_base,
        )

    def get_symbols(self) -> dict[str, SymbolSpec]:
        infos = mt5.symbols_get()
        if infos is None:
            raise TransientBackendError(f"symbols_get failed: {mt5.last_error()}")
        return {info.name: self._spec(info) for info in infos}

    def ensure_symbol(self, symbol: str) -> SymbolSpec:
        info = mt5.symbol_info(symbol)
        if info is None:
            raise PermanentBackendError(f"Unknown symbol: {symbol}")
        if not info.visible and not mt5.symbol_select(symbol, True):
            raise TransientBackendError(f"Could not select symbol {symbol}: {mt5.last_error()}")
        info = mt5.symbol_info(symbol)
        return self._spec(info)

    def get_positions(self) -> tuple[Position, ...]:
        rows = mt5.positions_get()
        if rows is None:
            raise TransientBackendError(f"positions_get failed: {mt5.last_error()}")
        return tuple(
            Position(
                ticket=int(r.ticket), symbol=r.symbol,
                side="buy" if r.type == mt5.POSITION_TYPE_BUY else "sell",
                volume=float(r.volume), price_open=float(r.price_open),
                sl=float(r.sl), tp=float(r.tp), profit=float(r.profit),
                comment=r.comment or "",
            )
            for r in rows
        )

    def get_orders(self) -> tuple[Order, ...]:
        rows = mt5.orders_get()
        if rows is None:
            raise TransientBackendError(f"orders_get failed: {mt5.last_error()}")
        return tuple(
            Order(
                ticket=int(r.ticket), symbol=r.symbol,
                side="buy" if r.type in (mt5.ORDER_TYPE_BUY, mt5.ORDER_TYPE_BUY_LIMIT,
                                         mt5.ORDER_TYPE_BUY_STOP, mt5.ORDER_TYPE_BUY_STOP_LIMIT) else "sell",
                volume=float(r.volume_current), price_open=float(r.price_open),
                sl=float(r.sl), tp=float(r.tp), state=str(r.state),
                comment=r.comment or "",
            )
            for r in rows
        )

    def get_deals_since(self, since: datetime) -> tuple[Deal, ...]:
        if since.tzinfo is None:
            since = since.replace(tzinfo=timezone.utc)
        # Deal times come back in broker-local time, which can be ahead of UTC;
        # extend the upper bound so today's deals are not excluded.
        rows = mt5.history_deals_get(since, datetime.now(timezone.utc) + timedelta(days=2))
        if rows is None:
            raise TransientBackendError(f"history_deals_get failed: {mt5.last_error()}")
        return tuple(
            Deal(
                ticket=int(r.ticket), symbol=r.symbol, volume=float(r.volume),
                profit=float(r.profit), commission=float(r.commission),
                swap=float(r.swap), time=datetime.fromtimestamp(r.time, tz=timezone.utc),
                entry=int(r.entry),
            )
            for r in rows
        )

    def calc_profit(self, symbol: str, side: Side, volume: float, entry: float, exit: float) -> float:
        action = mt5.ORDER_TYPE_BUY if side is Side.BUY else mt5.ORDER_TYPE_SELL
        result = mt5.order_calc_profit(action, symbol, volume, entry, exit)
        if result is None:
            raise TransientBackendError(f"order_calc_profit failed: {mt5.last_error()}")
        # Some builds return (profit, retcode), others return a bare float.
        if isinstance(result, tuple):
            profit, retcode = result
        else:
            profit, retcode = result, _retcode_done()
        if retcode != _retcode_done():
            raise PermanentBackendError(f"order_calc_profit retcode {retcode}")
        return float(profit)

    # ---- writes ------------------------------------------------------
    @staticmethod
    def _result(res, volume: float) -> OrderResult:
        return OrderResult(
            retcode=int(res.retcode),
            retcode_details=str(res.comment),
            order=int(res.order),
            deal=int(res.deal),
            volume=float(res.volume or volume),
            price=float(res.price or 0.0),
            comment=str(res.comment or ""),
        )

    def _send(self, request: dict) -> OrderResult:
        last = None
        for filling in (mt5.ORDER_FILLING_FOK, mt5.ORDER_FILLING_IOC, mt5.ORDER_FILLING_RETURN):
            request["type_filling"] = filling
            res = mt5.order_send(request)
            if res is None:
                raise TransientBackendError(f"order_send returned None: {mt5.last_error()}")
            if res.retcode == _INVALID_FILL:
                last = res
                continue
            return self._result(res, float(request.get("volume", 0.0)))
        assert last is not None
        return self._result(last, float(request.get("volume", 0.0)))

    def send_market_order(self, signal: SignalIn, volume: float, comment: str) -> OrderResult:
        spec = self.ensure_symbol(signal.symbol)
        tick = mt5.symbol_info_tick(signal.symbol)
        if tick is None:
            raise TransientBackendError(f"No tick for {signal.symbol}: {mt5.last_error()}")
        price = tick.ask if signal.side is Side.BUY else tick.bid
        request = {
            "action": mt5.TRADE_ACTION_DEAL,
            "symbol": signal.symbol,
            "volume": volume,
            "type": mt5.ORDER_TYPE_BUY if signal.side is Side.BUY else mt5.ORDER_TYPE_SELL,
            "price": price,
            "sl": signal.sl or 0.0,
            "tp": signal.tp or 0.0,
            "deviation": 30,
            "magic": _MAGIC,
            "comment": comment,
            "type_time": mt5.ORDER_TIME_GTC,
        }
        return self._send(request)

    def send_pending_order(self, signal: SignalIn, volume: float, comment: str) -> OrderResult:
        self.ensure_symbol(signal.symbol)
        key = (signal.order_type, signal.side)
        if key not in _PENDING_TYPE:
            raise PermanentBackendError(f"Unsupported pending order type: {signal.order_type}")
        request = {
            "action": mt5.TRADE_ACTION_PENDING,
            "symbol": signal.symbol,
            "volume": volume,
            "type": _PENDING_TYPE[key],
            "price": float(signal.price or 0.0),
            "sl": signal.sl or 0.0,
            "tp": signal.tp or 0.0,
            "magic": _MAGIC,
            "comment": comment,
            "type_time": mt5.ORDER_TIME_GTC,
        }
        if signal.order_type is OrderType.STOP_LIMIT:
            request["stoplimit"] = float(signal.stoplimit or 0.0)
        if signal.expiration is not None:
            request["type_time"] = mt5.ORDER_TIME_SPECIFIED
            request["expiration"] = int(signal.expiration.timestamp())
        return self._send(request)

    def modify_sl_tp(
        self, symbol: str, position_ticket: int | None, order_ticket: int | None,
        sl: float | None, tp: float | None,
    ) -> OrderResult:
        request: dict = {
            "action": mt5.TRADE_ACTION_SLTP,
            "symbol": symbol,
            "sl": sl or 0.0,
            "tp": tp or 0.0,
        }
        if position_ticket is not None:
            request["position"] = position_ticket
        elif order_ticket is not None:
            request["order"] = order_ticket
        else:
            raise PermanentBackendError("modify_sl_tp needs a position or order ticket")
        return self._send(request)

    def close_position(self, symbol: str, ticket: int) -> OrderResult:
        positions = mt5.positions_get(ticket=ticket)
        if not positions:
            raise PermanentBackendError(f"Position {ticket} not found")
        position = positions[0]
        spec = self.ensure_symbol(symbol)
        tick = mt5.symbol_info_tick(symbol)
        if tick is None:
            raise TransientBackendError(f"No tick for {symbol}")
        is_buy = position.type == mt5.POSITION_TYPE_BUY
        request = {
            "action": mt5.TRADE_ACTION_DEAL,
            "symbol": symbol,
            "volume": float(position.volume),
            "type": mt5.ORDER_TYPE_SELL if is_buy else mt5.ORDER_TYPE_BUY,
            "position": ticket,
            "price": tick.bid if is_buy else tick.ask,
            "deviation": 30,
            "magic": _MAGIC,
            "comment": "ST-CLOSE",
            "type_time": mt5.ORDER_TIME_GTC,
        }
        return self._send(request)

    def delete_order(self, symbol: str, ticket: int) -> OrderResult:
        return self._send({
            "action": mt5.TRADE_ACTION_REMOVE,
            "symbol": symbol,
            "order": ticket,
            "magic": _MAGIC,
        })
