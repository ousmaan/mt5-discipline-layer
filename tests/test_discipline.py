from dataclasses import replace
from datetime import datetime, timedelta, timezone

import pytest

from signal_tunnel.domain.models import Deal, DecisionAction, MarketSnapshot, Position
from signal_tunnel.domain.signal import SignalIn
from signal_tunnel.risk.engine import RiskEngine
from signal_tunnel.risk.state import RiskState, RiskStateRepository

from .conftest import FakeBackend


def signal(**kwargs):
    values = {"symbol": "EURUSD", "side": "buy", "volume": 0.01, "sl": 1.09900, "tp": 1.10100}
    values.update(kwargs)
    return SignalIn(**values)


def snap(account, spec, **kwargs):
    values = {"account": account, "symbols": {"EURUSD": spec},
              "positions": (), "orders": (), "deals_today": ()}
    values.update(kwargs)
    return MarketSnapshot(**values)


def test_concurrent_trade_limit(risk_config, account, eurusd):
    risk_config.max_concurrent_trades = 2
    positions = tuple(
        Position(ticket=i, symbol="EURUSD", side="buy", volume=0.01, price_open=1.1,
                 sl=1.09, tp=1.11, profit=0, comment="x") for i in range(2)
    )
    result = RiskEngine(risk_config).evaluate(
        signal(), snap(account, eurusd, positions=positions), FakeBackend(account, eurusd)
    )
    assert result.action is DecisionAction.REJECT
    assert "max_concurrent_trades" in result.reason


def test_same_symbol_stack(risk_config, account, eurusd):
    position = Position(ticket=1, symbol="EURUSD", side="buy", volume=0.01, price_open=1.1,
                        sl=1.09, tp=1.11, profit=0, comment="x")
    result = RiskEngine(risk_config).evaluate(
        signal(), snap(account, eurusd, positions=(position,)), FakeBackend(account, eurusd)
    )
    assert result.action is DecisionAction.REJECT
    assert "same_symbol_stack" in result.reason


def test_daily_loss_limit_uses_floating(risk_config, account, eurusd):
    risk_config.max_daily_loss_usd = 10
    risk_config.allow_same_symbol_stack = True
    position = Position(ticket=1, symbol="EURUSD", side="buy", volume=0.5, price_open=1.1,
                        sl=1.09, tp=1.11, profit=-50, comment="x")
    result = RiskEngine(risk_config).evaluate(
        signal(), snap(account, eurusd, positions=(position,)),
        FakeBackend(account, eurusd),
    )
    assert result.action is DecisionAction.REJECT
    assert "daily_loss_limit" in result.reason


def test_loss_streak_cooldown_rejects(risk_config, account, eurusd):
    state = RiskState(cooldown_until=(datetime.now(timezone.utc) + timedelta(minutes=30)).isoformat())
    result = RiskEngine(risk_config).evaluate(
        signal(), snap(account, eurusd), FakeBackend(account, eurusd), state=state
    )
    assert result.action is DecisionAction.REJECT
    assert "loss_streak_cooldown" in result.reason


def test_multiplier_caps_size(risk_config, account, eurusd):
    risk_config.max_risk_per_trade_usd = 20
    risk_config.use_risk_multiplier = True
    state = RiskState(risk_multiplier=0.5)
    result = RiskEngine(risk_config).evaluate(
        signal(volume=0.1), snap(account, eurusd), FakeBackend(account, eurusd), state=state
    )
    assert result.action is DecisionAction.CAP
    assert result.allowed_volume == pytest.approx(0.05)


def test_multiplier_can_be_disabled(risk_config, account, eurusd):
    risk_config.max_risk_per_trade_usd = 20
    risk_config.use_risk_multiplier = False
    state = RiskState(risk_multiplier=0.25)
    result = RiskEngine(risk_config).evaluate(
        signal(volume=0.1), snap(account, eurusd), FakeBackend(account, eurusd), state=state
    )
    assert result.allowed_volume == pytest.approx(0.1)


def test_multiplier_floors_at_symbol_minimum(risk_config, account, eurusd):
    risk_config.max_risk_per_trade_usd = 3.03  # hard cap 0.03 lots
    risk_config.use_risk_multiplier = True
    state = RiskState(risk_multiplier=0.25)     # soft 0.0075 -> would snap to 0
    result = RiskEngine(risk_config).evaluate(
        signal(volume=0.05), snap(account, eurusd), FakeBackend(account, eurusd), state=state
    )
    assert result.action is DecisionAction.CAP
    assert result.allowed_volume == pytest.approx(0.01)
    assert any(c.name == "discipline_floor" for c in result.checks)


def test_multiplier_rejects_when_hard_cap_below_minimum(risk_config, account, eurusd):
    risk_config.max_risk_per_trade_usd = 0.5   # hard cap 0.0049 < 0.01 min
    state = RiskState(risk_multiplier=1.0)
    result = RiskEngine(risk_config).evaluate(
        signal(volume=0.05), snap(account, eurusd), FakeBackend(account, eurusd), state=state
    )
    assert result.action is DecisionAction.REJECT


def test_trades_per_day(risk_config, account, eurusd):
    risk_config.max_trades_per_day = 1
    now = datetime.now(timezone.utc)
    deal = Deal(ticket=1, symbol="EURUSD", volume=0.01, profit=1, commission=0, swap=0,
                time=now, entry=1)
    result = RiskEngine(risk_config).evaluate(
        signal(), snap(account, eurusd, deals_today=(deal,)), FakeBackend(account, eurusd)
    )
    assert result.action is DecisionAction.REJECT
    assert "max_trades_per_day" in result.reason


def test_at_a_time_risk_limit(risk_config, account, eurusd):
    risk_config.max_at_a_time_risk_pct = 0.3  # 0.3% of 10000 = 30 USD
    risk_config.max_risk_per_trade_usd = 50
    risk_config.allow_same_symbol_stack = True
    position = Position(ticket=1, symbol="EURUSD", side="buy", volume=0.001,
                        price_open=1.1, sl=1.0, tp=1.2, profit=0, comment="x")
    # Existing risk = 0.001 * 0.1 * 100000 = 10 USD -> 20 USD headroom
    result = RiskEngine(risk_config).evaluate(
        signal(volume=1.0), snap(account, eurusd, positions=(position,)),
        FakeBackend(account, eurusd),
    )
    assert result.action is DecisionAction.CAP
    assert result.allowed_volume == pytest.approx(0.19, abs=0.01)

    heavy = Position(ticket=2, symbol="EURUSD", side="buy", volume=0.01,
                     price_open=1.1, sl=1.0, tp=1.2, profit=0, comment="x")
    result = RiskEngine(risk_config).evaluate(
        signal(), snap(account, eurusd, positions=(heavy,)), FakeBackend(account, eurusd)
    )
    assert result.action is DecisionAction.REJECT
    assert "at_a_time_risk" in result.reason


def test_state_sync_loss_streak_and_cooldown(db, risk_config):
    repo = RiskStateRepository(db)
    state = repo.load()
    risk_config.max_consecutive_losses = 2
    risk_config.cooldown_minutes_after_loss_streak = 60
    now = datetime.now(timezone.utc)
    deal = Deal(ticket=10, symbol="EURUSD", volume=0.01, profit=-2, commission=0, swap=0,
                time=now, entry=1)
    state, events = repo.sync_outcomes(state, (deal,), 1000.0, risk_config, now)
    assert state.consecutive_losses == 1
    assert state.risk_multiplier == risk_config.risk_multiplier_after_loss
    assert not events == []

    deal2 = replace(deal, ticket=11)
    state, events = repo.sync_outcomes(state, (deal, deal2), 1000.0, risk_config, now)
    assert state.consecutive_losses == 2
    assert state.cooldown_until is not None
    assert state.risk_multiplier == risk_config.risk_multiplier_after_two_losses
    assert any("cooldown" in e for e in events)


def test_state_sync_recovery_after_wins(db, risk_config):
    repo = RiskStateRepository(db)
    state = repo.load()
    state.consecutive_losses = 2
    state.risk_multiplier = 0.25
    now = datetime.now(timezone.utc)
    win = Deal(ticket=20, symbol="EURUSD", volume=0.01, profit=3, commission=0, swap=0,
               time=now, entry=1)
    state, _ = repo.sync_outcomes(state, (win,), 1000.0, risk_config, now)
    assert state.consecutive_losses == 0
    assert state.consecutive_wins == 1
    win2 = replace(win, ticket=21)
    state, _ = repo.sync_outcomes(state, (win, win2), 1000.0, risk_config, now)
    assert state.risk_multiplier == risk_config.initial_risk_multiplier
