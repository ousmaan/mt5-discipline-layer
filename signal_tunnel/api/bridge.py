"""Live MT5 bridge: builds MarketSnapshot for the React terminal and executes
orders/position actions through the same risk-enforced pipeline.

All MT5 access in the API process goes through the shared MT5_LOCK.
"""

from __future__ import annotations

import time
from datetime import datetime, timedelta, timezone
from typing import Any

import MetaTrader5 as mt5

from ..config import Settings
from ..domain.models import MarketSnapshot
from ..domain.signal import OrderType as SignalOrderType
from ..domain.signal import Side, SignalIn
from ..execution.chart import MT5_LOCK, ensure_connected
from ..execution.mt5_backend import MT5Backend
from ..logging import get_logger
from ..risk.engine import RiskEngine
from ..risk.state import RiskStateRepository
from ..storage.repositories import AuditRepository, SignalRepository

log = get_logger("api.bridge")

HISTORY_DAYS = 7
HISTORY_CACHE_SECONDS = 30.0
DEAL_LIMIT = 200


class BridgeError(Exception):
    """User-visible failure mapped onto ApiResult.error."""


_backend: MT5Backend | None = None
_prev_bid: dict[str, float] = {}
_history_cache: dict[str, Any] = {"ts": 0.0, "deals": [], "closed": []}


def backend(settings: Settings) -> MT5Backend:
    global _backend
    if _backend is None:
        _backend = MT5Backend(settings.mt5)
    return _backend


def _account_view(info) -> dict[str, Any]:
    margin_level = (info.equity / info.margin * 100) if info.margin > 0 else None
    return {
        "login": info.login,
        "label": info.name,
        "server": info.server,
        "leverage": getattr(info, "leverage", 0) or 0,
        "currency": info.currency,
        "balance": round(float(info.balance), 2),
        "equity": round(float(info.equity), 2),
        "margin": round(float(info.margin), 2),
        "freeMargin": round(float(info.margin_free), 2),
        "marginLevel": round(margin_level, 2) if margin_level else None,
    }


def _quotes_view(settings: Settings) -> list[dict[str, Any]]:
    allowed = settings.risk.allowed_symbols
    out: list[dict[str, Any]] = []
    with MT5_LOCK:
        ensure_connected()
        infos = {s.name: s for s in (mt5.symbols_get() or []) if s.name in allowed}
        for name in allowed:
            info = infos.get(name)
            if info is None:
                continue
            tick = mt5.symbol_info_tick(name)
            if tick is None or tick.bid <= 0:
                continue
            prev = _prev_bid.get(name)
            direction = "flat" if prev is None or tick.bid == prev else ("up" if tick.bid > prev else "down")
            _prev_bid[name] = tick.bid
            point = float(info.point) or 1e-5
            day_open = float(getattr(info, "price_open", 0.0) or tick.bid)
            out.append({
                "symbol": name,
                "bid": float(tick.bid),
                "ask": float(tick.ask),
                "spreadPoints": round((tick.ask - tick.bid) / point, 1),
                "changePoints": round((tick.bid - day_open) / point, 1),
                "changePct": round((tick.bid - day_open) / day_open * 100, 3) if day_open else 0.0,
                "dayHigh": float(getattr(info, "bid_high", tick.bid) or tick.bid),
                "dayLow": float(getattr(info, "bid_low", tick.bid) or tick.bid),
                "time": int(tick.time),
                "dir": direction,
            })
    return out


def _positions_view() -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    positions: list[dict[str, Any]] = []
    orders: list[dict[str, Any]] = []
    with MT5_LOCK:
        ensure_connected()
        for p in mt5.positions_get() or []:
            positions.append({
                "id": str(p.ticket),
                "symbol": p.symbol,
                "type": "BUY" if p.type == mt5.POSITION_TYPE_BUY else "SELL",
                "lots": float(p.volume),
                "entry": float(p.price_open),
                "openTime": int(p.time),
                "sl": float(p.sl) if p.sl else None,
                "tp": float(p.tp) if p.tp else None,
                "swap": float(p.swap),
                "commission": 0.0,
                "comment": p.comment or "",
            })
        _ORDER_KIND = {
            mt5.ORDER_TYPE_BUY_LIMIT: "BUY_LIMIT", mt5.ORDER_TYPE_SELL_LIMIT: "SELL_LIMIT",
            mt5.ORDER_TYPE_BUY_STOP: "BUY_STOP", mt5.ORDER_TYPE_SELL_STOP: "SELL_STOP",
        }
        for o in mt5.orders_get() or []:
            orders.append({
                "id": str(o.ticket),
                "symbol": o.symbol,
                "type": _ORDER_KIND.get(o.type, "BUY_LIMIT"),
                "lots": float(o.volume_current),
                "entry": float(o.price_open),
                "sl": float(o.sl) if o.sl else None,
                "tp": float(o.tp) if o.tp else None,
                "placedTime": int(o.time_setup),
                "comment": o.comment or "",
            })
    return positions, orders


def _refresh_history() -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    now = time.monotonic()
    if now - _history_cache["ts"] < HISTORY_CACHE_SECONDS:
        return _history_cache["deals"], _history_cache["closed"]
    end = datetime.now(timezone.utc) + timedelta(days=2)
    start = end - timedelta(days=HISTORY_DAYS)
    with MT5_LOCK:
        ensure_connected()
        raw = mt5.history_deals_get(start, end) or []
    deals: list[dict[str, Any]] = []
    by_position: dict[int, dict[str, Any]] = {}
    for d in sorted(raw, key=lambda x: x.time):
        kind = {0: "buy", 1: "sell", 2: "balance"}.get(int(d.type), "balance")
        deals.append({
            "id": str(d.ticket),
            "time": int(d.time),
            "symbol": d.symbol or "",
            "kind": kind,
            "lots": float(d.volume),
            "price": float(d.price),
            "profit": round(float(d.profit), 2),
            "swap": round(float(d.swap), 2),
            "commission": round(float(d.commission), 2),
            "balance": round(float(getattr(d, "balance", 0.0)), 2),
            "comment": d.comment or "",
        })
        pid = int(getattr(d, "position_id", 0) or 0)
        if pid:
            slot = by_position.setdefault(pid, {"entry_deal": None, "exit_deal": None})
            if d.entry == mt5.DEAL_ENTRY_IN:
                slot["entry_deal"] = d
            elif d.entry in (mt5.DEAL_ENTRY_OUT, mt5.DEAL_ENTRY_OUT_BY):
                slot["exit_deal"] = d

    closed: list[dict[str, Any]] = []
    for pid, slot in by_position.items():
        entry_d, exit_d = slot["entry_deal"], slot["exit_deal"]
        if entry_d is None or exit_d is None:
            continue
        closed.append({
            "id": str(pid),
            "symbol": exit_d.symbol or entry_d.symbol,
            "type": "BUY" if entry_d.type == mt5.DEAL_TYPE_BUY else "SELL",
            "lots": float(exit_d.volume),
            "entry": float(entry_d.price),
            "exit": float(exit_d.price),
            "openTime": int(entry_d.time),
            "closeTime": int(exit_d.time),
            "sl": None,
            "tp": None,
            "profit": round(float(exit_d.profit), 2),
            "swap": round(float(exit_d.swap), 2),
            "commission": round(float(entry_d.commission) + float(exit_d.commission), 2),
        })
    closed.sort(key=lambda x: x["closeTime"], reverse=True)
    deals.sort(key=lambda x: x["time"], reverse=True)
    _history_cache.update(ts=now, deals=deals[:DEAL_LIMIT], closed=closed[:DEAL_LIMIT])
    return _history_cache["deals"], _history_cache["closed"]


def _specs_view(settings: Settings) -> list[dict[str, Any]]:
    allowed = settings.risk.allowed_symbols
    out: list[dict[str, Any]] = []
    with MT5_LOCK:
        ensure_connected()
        infos = {s.name: s for s in (mt5.symbols_get() or []) if s.name in allowed}
        for name in allowed:
            info = infos.get(name)
            if info is None:
                continue
            point = float(info.point) or 1e-5
            tick_size = float(getattr(info, "trade_tick_size", 0.0) or 0.0)
            tick_value = float(getattr(info, "trade_tick_value", 0.0) or 0.0)
            if tick_size > 0 and tick_value > 0:
                value_per_point = tick_value * point / tick_size
            else:
                try:
                    per_unit = abs(mt5.order_calc_profit(mt5.ORDER_TYPE_BUY, name, 1.0, info.ask, info.ask + 1.0) or 0)
                except Exception:
                    per_unit = 0.0
                value_per_point = per_unit * point
            out.append({
                "symbol": name,
                "title": info.description or name,
                "digits": int(info.digits),
                "point": point,
                "valuePerPointPerLot": round(value_per_point, 5),
                "contractSize": float(getattr(info, "trade_contract_size", 0) or 0),
            })
    return out


def _risk_view(settings: Settings, state_repo: RiskStateRepository,
               deals: list[dict[str, Any]], open_lots: float) -> dict[str, Any]:
    state = state_repo.load()
    midnight = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    today_exit = [d for d in deals if d["kind"] != "balance" and d["time"] >= int(midnight.timestamp())]
    wins = sum(1 for d in today_exit if d["profit"] + d["swap"] + d["commission"] > 0)
    losses = sum(1 for d in today_exit if d["profit"] + d["swap"] + d["commission"] < 0)
    daily_realized = round(sum(d["profit"] + d["swap"] + d["commission"] for d in today_exit), 2)
    cooldown_ms = int(datetime.fromisoformat(state.cooldown_until).timestamp() * 1000) if state.cooldown_until else None
    now_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
    lockout = bool(cooldown_ms and cooldown_ms > now_ms) or daily_realized <= -abs(settings.risk.max_daily_loss_usd)
    reason = None
    if cooldown_ms and cooldown_ms > now_ms:
        reason = "cooldown after loss streak"
    elif daily_realized <= -abs(settings.risk.max_daily_loss_usd):
        reason = "daily loss limit reached"
    return {
        "dailyRealizedUsd": daily_realized,
        "wins": wins,
        "losses": losses,
        "streak": {
            "kind": "win" if state.consecutive_wins > 0 else ("loss" if state.consecutive_losses > 0 else "none"),
            "count": state.consecutive_wins or state.consecutive_losses or 0,
        },
        "cooldownUntil": cooldown_ms,
        "multiplier": "OFF",
        "openLots": round(open_lots, 2),
        "lockout": lockout,
        "lockReason": reason,
    }


def _limits_view(settings: Settings) -> dict[str, Any]:
    r = settings.risk
    return {
        "riskPerTradeUsd": r.max_risk_per_trade_usd,
        "maxLotsPerTrade": r.max_lots_per_trade,
        "maxExposureLots": r.max_total_lots,
        "maxConcurrentPositions": r.max_concurrent_trades,
        "dailyLossLimitUsd": r.max_daily_loss_usd,
        "minRewardRisk": r.min_rr,
        "stopLossRequired": r.require_sl,
        "allowedSymbols": list(r.allowed_symbols),
    }


def build_snapshot(settings: Settings, state_repo: RiskStateRepository) -> dict[str, Any]:
    deals, closed = _refresh_history()
    with MT5_LOCK:
        ensure_connected()
        info = mt5.account_info()
    if info is None:
        raise BridgeError(f"MT5 unavailable: {mt5.last_error()}")
    positions, orders = _positions_view()
    open_lots = sum(p["lots"] for p in positions)
    quotes = _quotes_view(settings)
    # All MT5 stamps (candles, deals, position times) are broker-local. The
    # countdown needs "now" on that same clock, so take the freshest tick.
    server_time = max((q["time"] for q in quotes), default=int(datetime.now(timezone.utc).timestamp()))
    return {
        "serverTime": server_time,
        "status": "live",
        "account": _account_view(info),
        "quotes": quotes,
        "positions": positions,
        "orders": orders,
        "deals": deals,
        "closedPositions": closed,
        "risk": _risk_view(settings, state_repo, deals, open_lots),
        "limits": _limits_view(settings),
        "specs": _specs_view(settings),
    }


_ORDER_TYPE_MAP = {
    ("MARKET", Side.BUY): SignalOrderType.MARKET,
    ("MARKET", Side.SELL): SignalOrderType.MARKET,
    ("BUY_LIMIT", Side.BUY): SignalOrderType.LIMIT,
    ("SELL_LIMIT", Side.SELL): SignalOrderType.LIMIT,
    ("BUY_STOP", Side.BUY): SignalOrderType.STOP,
    ("SELL_STOP", Side.SELL): SignalOrderType.STOP,
}


def place_order(payload: dict[str, Any], settings: Settings,
                signals: SignalRepository, audit: AuditRepository) -> dict[str, Any]:
    """Pre-validate through the risk engine, then enqueue a signal for the worker."""
    symbol = str(payload.get("symbol", "")).upper()
    order_type = str(payload.get("orderType", "MARKET")).upper()
    direction = Side(str(payload.get("direction", "BUY")).lower())
    volume = float(payload.get("lots", 0.0) or 0.0)
    if volume <= 0:
        raise BridgeError("lots must be positive")
    mapped = _ORDER_TYPE_MAP.get((order_type, direction))
    if mapped is None:
        raise BridgeError(f"unsupported order type: {order_type} {direction.value}")

    b = backend(settings)
    with MT5_LOCK:
        ensure_connected()
        account = b.get_account_info()
        specs = b.get_symbols()
        positions = b.get_positions()
        orders = b.get_orders()
        midnight = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
        deals = b.get_deals_since(midnight)
    market = MarketSnapshot(account=account, symbols=specs, positions=positions,
                            orders=orders, deals_today=deals)
    engine = RiskEngine(settings.risk)
    try:
        signal = SignalIn(
            symbol=symbol,
            side=direction,
            order_type=mapped,
            volume=volume,
            price=payload.get("price"),
            sl=payload.get("sl"),
            tp=payload.get("tp"),
            comment=str(payload.get("comment") or "terminal")[:31],
            source="mt5-ui",
            trader_id=str(payload.get("traderId", "operator")),
        )
    except Exception as exc:
        raise BridgeError(f"invalid order: {exc}") from exc
    decision = engine.evaluate(signal, market, b)
    if decision.action.value == "reject":
        audit.append(signal.signal_id, "risk", "reject", "bridge", {"reason": decision.reason})
        raise BridgeError(decision.reason)

    signal = signal.model_copy(update={"volume": decision.allowed_volume})
    record, created = signals.insert_if_absent(signal)
    audit.append(signal.signal_id, "ingest", "received" if created else "duplicate", "mt5-ui", {
        "symbol": symbol, "side": direction.value, "volume": decision.allowed_volume,
        "decision": decision.action.value, "reason": decision.reason,
    })
    if not created:
        raise BridgeError("duplicate signal_id — order already queued")
    log.info("Bridge order queued", extra={"signal_id": signal.signal_id})
    return {"ok": True, "id": record.signal_id, "error": None}


def close_position(ticket: int, settings: Settings, audit: AuditRepository) -> dict[str, Any]:
    with MT5_LOCK:
        ensure_connected()
        positions = {p.ticket: p for p in (mt5.positions_get(ticket=ticket) or [])}
        if not positions:
            raise BridgeError(f"position {ticket} not found")
        result = backend(settings).close_position(positions[ticket].symbol, ticket)
    if not result.ok:
        raise BridgeError(f"MT5 retcode {result.retcode}: {result.retcode_details}")
    audit.append(str(ticket), "execution", "close_position", "bridge",
                  {"ticket": ticket, "retcode": result.retcode})
    return {"ok": True, "id": str(ticket), "error": None}


def modify_position(ticket: int, sl: float | None, tp: float | None,
                    settings: Settings, audit: AuditRepository) -> dict[str, Any]:
    with MT5_LOCK:
        ensure_connected()
        positions = {p.ticket: p for p in (mt5.positions_get(ticket=ticket) or [])}
        if not positions:
            raise BridgeError(f"position {ticket} not found")
        result = backend(settings).modify_sl_tp(positions[ticket].symbol, ticket, None, sl, tp)
    if not result.ok:
        raise BridgeError(f"MT5 retcode {result.retcode}: {result.retcode_details}")
    audit.append(str(ticket), "execution", "modify_position", "bridge",
                  {"ticket": ticket, "sl": sl, "tp": tp})
    return {"ok": True, "id": str(ticket), "error": None}


def cancel_order(ticket: int, settings: Settings, audit: AuditRepository) -> dict[str, Any]:
    with MT5_LOCK:
        ensure_connected()
        orders = {o.ticket: o for o in (mt5.orders_get(ticket=ticket) or [])}
        if not orders:
            raise BridgeError(f"order {ticket} not found")
        result = backend(settings).delete_order(orders[ticket].symbol, ticket)
    if not result.ok:
        raise BridgeError(f"MT5 retcode {result.retcode}: {result.retcode_details}")
    audit.append(str(ticket), "execution", "cancel_order", "bridge", {"ticket": ticket})
    return {"ok": True, "id": str(ticket), "error": None}
