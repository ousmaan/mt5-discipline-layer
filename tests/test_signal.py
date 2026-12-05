import pytest
from pydantic import ValidationError

from signal_tunnel.domain.signal import OrderType, SignalIn, Side


def test_signal_defaults_and_tag():
    s = SignalIn(signal_id="abc-12345", symbol="eurusd", side="buy", volume=0.01, sl=1.09, tp=1.11)
    assert s.symbol == "EURUSD"
    assert s.side is Side.BUY
    assert s.client_tag.startswith("ST-")
    assert len(s.client_tag) == 15


def test_pending_requires_price():
    with pytest.raises(ValidationError):
        SignalIn(symbol="EURUSD", side="buy", order_type=OrderType.LIMIT, volume=0.01)


def test_buy_sl_must_be_below_tp():
    with pytest.raises(ValidationError):
        SignalIn(symbol="EURUSD", side="buy", volume=0.01, sl=1.11, tp=1.09)


def test_extra_fields_forbidden():
    with pytest.raises(ValidationError):
        SignalIn(symbol="EURUSD", side="buy", volume=0.01, password="secret")
