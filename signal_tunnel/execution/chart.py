"""MT5 OHLC feed for the chart panel. One lazy connection, small in-memory cache."""

from __future__ import annotations

import threading
import time
from typing import Any

import MetaTrader5 as mt5

from ..logging import get_logger

log = get_logger("execution.chart")

TIMEFRAMES: dict[str, tuple[int, int]] = {
    "1m": (mt5.TIMEFRAME_M1, 60),
    "3m": (mt5.TIMEFRAME_M3, 180),
    "5m": (mt5.TIMEFRAME_M5, 300),
    "15m": (mt5.TIMEFRAME_M15, 900),
    "1h": (mt5.TIMEFRAME_H1, 3600),
    "4h": (mt5.TIMEFRAME_H4, 14400),
    "1d": (mt5.TIMEFRAME_D1, 86400),
}

_lock = threading.Lock()
_cache: dict[tuple[str, str], tuple[float, dict[str, Any]]] = {}
_connected = False

BARS = 120
CACHE_SECONDS = 3.0


class ChartError(Exception):
    pass


def ensure_connected() -> None:
    """Process-wide MT5 connection, shared by chart + live bridge."""
    global _connected
    if _connected:
        return
    if not mt5.initialize():
        raise ChartError(f"mt5.initialize failed: {mt5.last_error()}")
    _connected = True


# The single MT5 lock for this process (chart + bridge share it).
MT5_LOCK = _lock


def get_candles(symbol: str, timeframe: str, allowed: list[str]) -> dict[str, Any]:
    if timeframe not in TIMEFRAMES:
        raise ChartError(f"unsupported timeframe: {timeframe}")
    if allowed and symbol not in allowed:
        raise ChartError(f"symbol not allowed: {symbol}")

    key = (symbol, timeframe)
    now = time.monotonic()
    cached = _cache.get(key)
    if cached and now - cached[0] < CACHE_SECONDS:
        return cached[1]

    tf_value, seconds = TIMEFRAMES[timeframe]
    with _lock:
        ensure_connected()
        rates = mt5.copy_rates_from_pos(symbol, tf_value, 0, BARS)
        tick = mt5.symbol_info_tick(symbol)
    if rates is None or len(rates) == 0:
        raise ChartError(f"no chart data for {symbol} {timeframe}: {mt5.last_error()}")

    candles = [
        {
            "time": int(r["time"]),
            "open": float(r["open"]),
            "high": float(r["high"]),
            "low": float(r["low"]),
            "close": float(r["close"]),
            "volume": int(r["tick_volume"]),
        }
        for r in sorted(rates, key=lambda x: x["time"])
    ]
    result = {
        "symbol": symbol,
        "timeframe": timeframe,
        "interval_seconds": seconds,
        "server_time": int(tick.time) if tick is not None else int(candles[-1]["time"]),
        "candles": candles,
    }
    _cache[key] = (now, result)
    return result
