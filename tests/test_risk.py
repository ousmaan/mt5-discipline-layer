from datetime import datetime, timedelta, timezone

import pytest

from signal_tunnel.domain.models import DecisionAction, MarketSnapshot
from signal_tunnel.domain.signal import SignalIn
from signal_tunnel.risk.engine import RiskEngine, snap_down

from .conftest import FakeBackend


def snapshot(account, spec) -> MarketSnapshot:
    return MarketSnapshot(
        account=account, symbols={"EURUSD": spec},
        positions=(), orders=(), deals_today=(),
    )


def signal(volume=0.01, sl=1.09900, tp=1.10100, **kwargs) -> SignalIn:
    return SignalIn(symbol="EURUSD", side="buy", volume=volume, sl=sl, tp=tp, **kwargs)


def test_allow(risk_config, account, eurusd):
    engine = RiskEngine(risk_config)
    backend = FakeBackend(account, eurusd)
    result = engine.evaluate(signal(), snapshot(account, eurusd), backend)
    assert result.action is DecisionAction.ALLOW
    assert result.allowed_volume == 0.01


def test_risk_caps_size_and_snaps_down(risk_config, account, eurusd):
    engine = RiskEngine(risk_config)
    backend = FakeBackend(account, eurusd)
    # 100 pips risk per lot = $1000/lot; max risk $5 -> 0.005 lots -> snaps to 0.00 -> reject
    result = engine.evaluate(signal(volume=0.5, sl=1.00000, tp=1.10100), snapshot(account, eurusd), backend)
    assert result.action is DecisionAction.REJECT

    # 10 pips from ask (1.10001) = $100/lot -> 0.05 lots allowed
    result = engine.evaluate(signal(volume=0.5, sl=1.09901, tp=1.10100), snapshot(account, eurusd), backend)
    assert result.action is DecisionAction.CAP
    assert result.allowed_volume == pytest.approx(0.05)


def test_stale_signal_rejected(risk_config, account, eurusd):
    engine = RiskEngine(risk_config)
    backend = FakeBackend(account, eurusd)
    old = signal(created_at=datetime.now(timezone.utc) - timedelta(hours=1))
    result = engine.evaluate(old, snapshot(account, eurusd), backend)
    assert result.action is DecisionAction.REJECT
    assert "stale_signal" in result.reason


def test_kill_switch(risk_config, account, eurusd):
    risk_config.kill_switch = True
    result = RiskEngine(risk_config).evaluate(signal(), snapshot(account, eurusd), FakeBackend(account, eurusd))
    assert result.action is DecisionAction.REJECT


def test_symbol_whitelist(risk_config, account, eurusd):
    s = SignalIn(symbol="GBPUSD", side="buy", volume=0.01, sl=1.29, tp=1.31)
    result = RiskEngine(risk_config).evaluate(s, snapshot(account, eurusd), FakeBackend(account, eurusd))
    assert result.action is DecisionAction.REJECT
    assert "symbol" in result.reason


def test_snap_down():
    assert snap_down(0.059, 0.01) == pytest.approx(0.05)
    assert snap_down(0.0501, 0.01) == pytest.approx(0.05)
