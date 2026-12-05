from __future__ import annotations

from datetime import datetime, timezone

import pytest

from signal_tunnel.config import RiskConfig
from signal_tunnel.domain.models import AccountInfo, SymbolSpec
from signal_tunnel.storage.database import Database
from signal_tunnel.storage.repositories import AuditRepository, HeartbeatRepository, SignalRepository


@pytest.fixture
def db(tmp_path):
    database = Database(tmp_path / "test.db")
    database.init_schema()
    return database


@pytest.fixture
def repos(db):
    return (
        SignalRepository(db),
        AuditRepository(db, chain=True),
        HeartbeatRepository(db),
        db,
    )


@pytest.fixture
def account() -> AccountInfo:
    return AccountInfo(
        login=123, balance=10_000.0, equity=10_000.0, margin=0.0,
        free_margin=10_000.0, currency="USD", server="Test", name="Test",
        kind="real", trade_allowed=True,
    )


@pytest.fixture
def eurusd() -> SymbolSpec:
    return SymbolSpec(
        symbol="EURUSD", digits=5, point=0.00001, contract_size=100_000,
        volume_min=0.01, volume_max=40.0, volume_step=0.01,
        tick_size=0.00001, tick_value=1.0, trade_mode=4,
        bid=1.10000, ask=1.10001, currency_profit="USD", currency_base="EUR",
    )


@pytest.fixture
def risk_config() -> RiskConfig:
    return RiskConfig(
        enabled=True, kill_switch=False,
        max_lots_per_trade=1.0, max_total_lots=10.0, max_open_positions=10,
        max_daily_loss_usd=500.0, max_total_drawdown_pct=20.0,
        max_risk_per_trade_usd=5.0, max_concurrent_trades=5,
        allowed_symbols=["EURUSD"], blocked_symbols=[], allow_weekend=True,
        signal_max_age_seconds=180, trading_windows_utc=["00:00-23:59"],
        min_free_margin_usd=100.0, require_sl=True,
    )


class FakeBackend:
    """Minimal backend for risk/executor tests. No MT5 dependency."""

    def __init__(self, account, spec):
        self.account = account
        self.spec = spec
        self.positions = []
        self.orders = []
        self.deals = []
        self.sent = []

    def connect(self): pass
    def disconnect(self): pass
    def get_account_info(self): return self.account
    def get_symbols(self): return {self.spec.symbol: self.spec}
    def get_positions(self): return tuple(self.positions)
    def get_orders(self): return tuple(self.orders)
    def get_deals_since(self, since): return tuple(self.deals)
    def calc_profit(self, symbol, side, volume, entry, exit):
        return abs(entry - exit) * self.spec.contract_size * volume
    def ensure_symbol(self, symbol): return self.spec

    def send_market_order(self, signal, volume, comment):
        from signal_tunnel.domain.models import OrderResult
        self.sent.append((signal, volume, comment))
        return OrderResult(10009, "Done", 555, 555, volume, self.spec.ask, comment)

    def send_pending_order(self, signal, volume, comment):
        return self.send_market_order(signal, volume, comment)

    def modify_sl_tp(self, *args, **kwargs): raise NotImplementedError
    def close_position(self, *args, **kwargs): raise NotImplementedError
    def delete_order(self, *args, **kwargs): raise NotImplementedError
