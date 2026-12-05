from signal_tunnel.domain.models import DecisionAction, MarketSnapshot, Position, RiskDecision
from signal_tunnel.domain.signal import SignalIn
from signal_tunnel.execution.executor import ExecutionService
from signal_tunnel.domain.models import SignalStatus

from .conftest import FakeBackend


def decision():
    return RiskDecision(DecisionAction.ALLOW, "ok", 0.01)


def test_send_and_verify(repos, account, eurusd):
    _, audit, _, _ = repos
    backend = FakeBackend(account, eurusd)
    service = ExecutionService(backend, audit)
    signal = SignalIn(signal_id="exec-test-1", symbol="EURUSD", side="buy", volume=0.01,
                      sl=1.09, tp=1.11)
    outcome = service.execute(signal, decision())
    assert outcome.status is SignalStatus.FILLED
    assert outcome.ticket == "555"
    assert len(backend.sent) == 1
    assert backend.sent[0][2] == signal.client_tag


def test_no_duplicate_order_when_already_present(repos, account, eurusd):
    _, audit, _, _ = repos
    backend = FakeBackend(account, eurusd)
    signal = SignalIn(signal_id="exec-test-2", symbol="EURUSD", side="buy", volume=0.01,
                      sl=1.09, tp=1.11)
    backend.positions = [Position(
        ticket=777, symbol="EURUSD", side="buy", volume=0.01,
        price_open=1.1, sl=1.09, tp=1.11, profit=0.0, comment=signal.client_tag,
    )]
    service = ExecutionService(backend, audit)
    outcome = service.execute(signal, decision())
    assert outcome.status is SignalStatus.ALREADY_PRESENT
    assert outcome.ticket == "777"
    assert backend.sent == []
