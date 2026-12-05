"""Composable pre-trade rules. Each rule returns a pass, reject, or volume cap."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Callable

from ..config import RiskConfig
from ..domain.models import Deal, MarketSnapshot, SymbolSpec
from ..domain.signal import OrderType, Side, SignalIn
from ..execution.base import ExecutionBackend
from .state import RiskState


@dataclass
class RuleContext:
    signal: SignalIn
    market: MarketSnapshot
    backend: ExecutionBackend
    state: RiskState
    config: RiskConfig
    now: datetime
    spec: SymbolSpec
    entry: float
    risk_per_lot: float
    realized_today: float
    floating: float
    exit_deals_today: tuple[Deal, ...]
    day_start_equity: float

    @property
    def has_sl(self) -> bool:
        return self.signal.sl is not None

    @property
    def daily_pnl(self) -> float:
        return self.realized_today + self.floating

    @property
    def gross_lots(self) -> float:
        return sum(p.volume for p in self.market.positions) + sum(o.volume for o in self.market.orders)

    @property
    def open_count(self) -> int:
        return len(self.market.positions) + len(self.market.orders)


@dataclass
class RuleResult:
    name: str
    passed: bool
    detail: str
    cap: float | None = None

    @classmethod
    def ok(cls, name: str, detail: str = "") -> "RuleResult":
        return cls(name, True, detail)

    @classmethod
    def fail(cls, name: str, detail: str) -> "RuleResult":
        return cls(name, False, detail)

    @classmethod
    def capped(cls, name: str, detail: str, cap: float) -> "RuleResult":
        return cls(name, True, detail, cap)


Rule = Callable[[RuleContext], RuleResult]


def _in_window(now: datetime, windows: list[str]) -> bool:
    if not windows:
        return True
    minutes = now.hour * 60 + now.minute
    for window in windows:
        try:
            start, end = window.split("-", 1)
            sh, sm = (int(p) for p in start.strip().split(":"))
            eh, em = (int(p) for p in end.strip().split(":"))
        except (ValueError, AttributeError):
            continue
        a, b = sh * 60 + sm, eh * 60 + em
        if a <= b and a <= minutes <= b:
            return True
        if a > b and (minutes >= a or minutes <= b):
            return True
    return False


# --- account / platform -------------------------------------------------
def kill_switch(ctx: RuleContext) -> RuleResult:
    if ctx.config.kill_switch:
        return RuleResult.fail("kill_switch", "risk kill switch engaged")
    return RuleResult.ok("kill_switch")


def account_trade_allowed(ctx: RuleContext) -> RuleResult:
    if not ctx.market.account.trade_allowed:
        return RuleResult.fail("account_trade_allowed", "trading disabled on MT5 account")
    return RuleResult.ok("account_trade_allowed")


def free_margin(ctx: RuleContext) -> RuleResult:
    if ctx.market.account.free_margin < ctx.config.min_free_margin_usd:
        return RuleResult.fail(
            "free_margin",
            f"{ctx.market.account.free_margin:.2f} < {ctx.config.min_free_margin_usd:.2f}",
        )
    return RuleResult.ok("free_margin")


# --- time / signal ------------------------------------------------------
def signal_freshness(ctx: RuleContext) -> RuleResult:
    created = ctx.signal.created_at
    if created.tzinfo is None:
        created = created.replace(tzinfo=timezone.utc)
    age = (ctx.now - created).total_seconds()
    if age > ctx.config.signal_max_age_seconds:
        return RuleResult.fail("stale_signal", f"{age:.0f}s old (max {ctx.config.signal_max_age_seconds}s)")
    if age < -60:
        return RuleResult.fail("future_signal", "timestamp ahead of local clock")
    return RuleResult.ok("signal_freshness")


def trading_window(ctx: RuleContext) -> RuleResult:
    if not _in_window(ctx.now, ctx.config.trading_windows_utc):
        return RuleResult.fail("trading_window", f"{ctx.now.strftime('%H:%M')} UTC outside allowed windows")
    return RuleResult.ok("trading_window")


def news_blackout(ctx: RuleContext) -> RuleResult:
    if ctx.config.news_blackout_utc and _in_window(ctx.now, ctx.config.news_blackout_utc):
        return RuleResult.fail("news_blackout", "inside configured high-impact news window")
    return RuleResult.ok("news_blackout")


def weekend(ctx: RuleContext) -> RuleResult:
    if not ctx.config.allow_weekend and ctx.now.weekday() >= 5:
        return RuleResult.fail("weekend", "weekend trading disabled")
    return RuleResult.ok("weekend")


# --- instrument / order quality ----------------------------------------
def symbol_whitelist(ctx: RuleContext) -> RuleResult:
    symbol = ctx.signal.symbol
    if symbol in ctx.config.blocked_symbols:
        return RuleResult.fail("blocked_symbol", symbol)
    if ctx.config.allowed_symbols and symbol not in ctx.config.allowed_symbols:
        return RuleResult.fail("symbol_whitelist", f"{symbol} not in allowed_symbols")
    if not ctx.spec.tradable:
        return RuleResult.fail("symbol_disabled", f"trade_mode={ctx.spec.trade_mode}")
    return RuleResult.ok("symbol_whitelist")


def spread(ctx: RuleContext) -> RuleResult:
    if ctx.config.max_spread_pips <= 0:
        return RuleResult.ok("spread")
    pips = (ctx.spec.ask - ctx.spec.bid) / ctx.spec.point
    if pips > ctx.config.max_spread_pips:
        return RuleResult.fail("spread", f"{pips:.1f} pips > {ctx.config.max_spread_pips}")
    return RuleResult.ok("spread")


def stops_and_rr(ctx: RuleContext) -> RuleResult:
    signal = ctx.signal
    if ctx.config.require_sl and signal.sl is None:
        return RuleResult.fail("stop_loss_required", "signal has no stop loss")
    if ctx.config.require_tp and signal.tp is None:
        return RuleResult.fail("take_profit_required", "signal has no take profit")
    if ctx.config.min_rr > 0 and signal.sl is not None and signal.tp is not None:
        if signal.side is Side.BUY:
            risk = ctx.entry - signal.sl
            reward = signal.tp - ctx.entry
        else:
            risk = signal.sl - ctx.entry
            reward = ctx.entry - signal.tp
        if risk <= 0 or reward / risk < ctx.config.min_rr:
            return RuleResult.fail("min_rr", f"R:R below {ctx.config.min_rr}")
    return RuleResult.ok("stops_and_rr")


# --- exposure / frequency ------------------------------------------------
def concurrent_trades(ctx: RuleContext) -> RuleResult:
    if ctx.open_count >= ctx.config.max_concurrent_trades:
        return RuleResult.fail(
            "max_concurrent_trades", f"{ctx.open_count} >= {ctx.config.max_concurrent_trades}"
        )
    return RuleResult.ok("max_concurrent_trades")


def max_open_positions(ctx: RuleContext) -> RuleResult:
    if len(ctx.market.positions) >= ctx.config.max_open_positions:
        return RuleResult.fail("max_open_positions", "open position limit reached")
    return RuleResult.ok("max_open_positions")


def trades_per_day(ctx: RuleContext) -> RuleResult:
    count = len(ctx.exit_deals_today)
    if count >= ctx.config.max_trades_per_day:
        return RuleResult.fail("max_trades_per_day", f"{count} >= {ctx.config.max_trades_per_day}")
    return RuleResult.ok("max_trades_per_day")


def same_symbol_stack(ctx: RuleContext) -> RuleResult:
    if ctx.config.allow_same_symbol_stack:
        return RuleResult.ok("same_symbol_stack")
    symbol = ctx.signal.symbol
    if any(p.symbol == symbol for p in ctx.market.positions) or any(
        o.symbol == symbol for o in ctx.market.orders
    ):
        return RuleResult.fail("same_symbol_stack", f"already exposed to {symbol}")
    return RuleResult.ok("same_symbol_stack")


def cooldown_between_trades(ctx: RuleContext) -> RuleResult:
    if ctx.config.min_seconds_between_trades <= 0 or not ctx.state.last_trade_at:
        return RuleResult.ok("trade_spacing")
    last = datetime.fromisoformat(ctx.state.last_trade_at)
    elapsed = (ctx.now - last).total_seconds()
    if elapsed < ctx.config.min_seconds_between_trades:
        return RuleResult.fail(
            "trade_spacing", f"{elapsed:.0f}s since last trade, need {ctx.config.min_seconds_between_trades}s"
        )
    return RuleResult.ok("trade_spacing")


# --- loss control / discipline -----------------------------------------
def loss_streak_cooldown(ctx: RuleContext) -> RuleResult:
    if not ctx.state.cooldown_until:
        return RuleResult.ok("loss_streak_cooldown")
    until = datetime.fromisoformat(ctx.state.cooldown_until)
    if ctx.now < until:
        remaining = (until - ctx.now).total_seconds() / 60
        return RuleResult.fail("loss_streak_cooldown", f"{remaining:.0f} min remaining after loss streak")
    return RuleResult.ok("loss_streak_cooldown")


def daily_loss_limit(ctx: RuleContext) -> RuleResult:
    limit = abs(ctx.config.max_daily_loss_usd)
    if ctx.config.halt_after_daily_loss and ctx.daily_pnl <= -limit:
        return RuleResult.fail("daily_loss_limit", f"daily P&L {ctx.daily_pnl:.2f} <= -{limit:.2f}")
    return RuleResult.ok("daily_loss_limit")


def daily_drawdown(ctx: RuleContext) -> RuleResult:
    drawdown = max(0.0, ctx.day_start_equity - ctx.market.account.equity)
    cfg = ctx.config
    limit = cfg.max_daily_drawdown_usd if cfg.max_daily_drawdown_usd > 0 else (
        ctx.day_start_equity * cfg.max_daily_drawdown_pct / 100
    )
    if limit > 0 and drawdown >= limit:
        return RuleResult.fail("daily_drawdown", f"{drawdown:.2f} >= {limit:.2f}")
    return RuleResult.ok("daily_drawdown")


def total_drawdown(ctx: RuleContext) -> RuleResult:
    # Stellar 2-Step MLL is measured from the INITIAL balance, not a trailing peak.
    peak = cfg_initial(ctx.config) or ctx.state.peak_equity or ctx.market.account.equity
    drawdown = max(0.0, peak - ctx.market.account.equity)
    cfg = ctx.config
    limit = cfg.max_total_drawdown_usd if cfg.max_total_drawdown_usd > 0 else (
        peak * cfg.max_total_drawdown_pct / 100
    )
    if limit > 0 and drawdown >= limit:
        return RuleResult.fail("total_drawdown", f"{drawdown:.2f} >= {limit:.2f}")
    return RuleResult.ok("total_drawdown")


def cfg_initial(cfg: RiskConfig) -> float:
    return cfg.account_initial_balance


def profit_target(ctx: RuleContext) -> RuleResult:
    cfg = ctx.config
    if cfg.max_profit_target_usd <= 0 or not cfg.halt_at_profit_target:
        return RuleResult.ok("profit_target")
    baseline = cfg.account_initial_balance or ctx.day_start_equity
    if ctx.market.account.balance - baseline >= cfg.max_profit_target_usd:
        return RuleResult.fail("profit_target", "target reached; trading halted by policy")
    return RuleResult.ok("profit_target")


# --- size caps -----------------------------------------------------------
def exposure(ctx: RuleContext) -> RuleResult:
    cfg = ctx.config
    if ctx.gross_lots >= cfg.max_total_lots:
        return RuleResult.fail("max_exposure", f"gross {ctx.gross_lots:.2f} >= {cfg.max_total_lots:.2f}")
    headroom = cfg.max_total_lots - ctx.gross_lots
    return RuleResult.capped("exposure_headroom", f"headroom {headroom:g}", headroom)


def lot_size(ctx: RuleContext) -> RuleResult:
    cfg = ctx.config
    cap = min(cfg.max_lots_per_trade, ctx.spec.volume_max)
    if cfg.max_symbol_lots > 0:
        cap = min(cap, cfg.max_symbol_lots)
    symbol_lots = sum(
        p.volume for p in ctx.market.positions if p.symbol == ctx.signal.symbol
    ) + sum(o.volume for o in ctx.market.orders if o.symbol == ctx.signal.symbol)
    if cfg.max_symbol_lots > 0:
        cap = min(cap, max(0.0, cfg.max_symbol_lots - symbol_lots))
    if cap <= 0:
        return RuleResult.fail("lot_size", "no lot headroom left")
    return RuleResult.capped("lot_size", f"max {cap:g} lots", cap)


def risk_per_trade(ctx: RuleContext) -> RuleResult:
    if not ctx.has_sl:
        return RuleResult.ok("risk_per_trade", "no stop loss; monetary cap not applicable")
    if ctx.risk_per_lot <= 0:
        return RuleResult.fail("invalid_stop", "risk per lot could not be determined")
    cap = ctx.config.max_risk_per_trade_usd / ctx.risk_per_lot
    return RuleResult.capped("risk_per_trade", f"max {ctx.config.max_risk_per_trade_usd:g} USD risk", cap)


def _position_risk(backend: ExecutionBackend, symbol: str, side: str, volume: float,
                   price_open: float, sl: float) -> float:
    """Risk of an existing position/order in account currency."""
    try:
        if sl and sl > 0:
            return abs(backend.calc_profit(symbol, Side(side), volume, price_open, sl))
    except Exception:
        pass
    # No SL (or calculation failed): assume a 5% adverse move.
    return volume * price_open * 0.05


def at_a_time_risk(ctx: RuleContext) -> RuleResult:
    """FundedNext 'risk at a time' limit: 3% of balance across all open risk."""
    cfg = ctx.config
    if cfg.max_at_a_time_risk_pct <= 0:
        return RuleResult.ok("at_a_time_risk")
    limit = ctx.market.account.balance * cfg.max_at_a_time_risk_pct / 100
    current = sum(
        _position_risk(ctx.backend, p.symbol, p.side, p.volume, p.price_open, p.sl)
        for p in ctx.market.positions
    ) + sum(
        _position_risk(ctx.backend, o.symbol, o.side, o.volume, o.price_open, o.sl)
        for o in ctx.market.orders
    )
    remaining = limit - current
    if remaining <= 0:
        return RuleResult.fail("at_a_time_risk", f"open risk {current:.2f} >= {limit:.2f}")
    if not ctx.has_sl:
        notional = ctx.entry * ctx.signal.volume
        if notional > remaining:
            return RuleResult.fail("at_a_time_risk", "notional exceeds remaining risk budget")
        return RuleResult.ok("at_a_time_risk", f"{remaining:.2f} USD headroom")
    return RuleResult.capped("at_a_time_risk", f"{remaining:.2f} USD headroom", remaining / ctx.risk_per_lot)


def daily_risk_budget(ctx: RuleContext) -> RuleResult:
    cfg = ctx.config
    if cfg.max_daily_risk_usd <= 0 or not ctx.has_sl or ctx.risk_per_lot <= 0:
        return RuleResult.ok("daily_risk_budget")
    remaining = cfg.max_daily_risk_usd - ctx.state.daily_risk_used
    if remaining <= 0:
        return RuleResult.fail("daily_risk_budget", "daily risk budget exhausted")
    return RuleResult.capped("daily_risk_budget", f"{remaining:g} USD remaining", remaining / ctx.risk_per_lot)


ALL_RULES: tuple[Rule, ...] = (
    kill_switch,
    account_trade_allowed,
    signal_freshness,
    trading_window,
    news_blackout,
    weekend,
    symbol_whitelist,
    spread,
    stops_and_rr,
    free_margin,
    concurrent_trades,
    max_open_positions,
    trades_per_day,
    same_symbol_stack,
    cooldown_between_trades,
    loss_streak_cooldown,
    daily_loss_limit,
    daily_drawdown,
    total_drawdown,
    profit_target,
    exposure,
    lot_size,
    risk_per_trade,
    at_a_time_risk,
    daily_risk_budget,
)
