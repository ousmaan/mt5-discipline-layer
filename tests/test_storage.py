from datetime import timedelta

from signal_tunnel.domain.signal import SignalIn
from signal_tunnel.storage.repositories import utcnow


def sample(**kwargs):
    return SignalIn(symbol="EURUSD", side="buy", volume=0.01, sl=1.09, tp=1.11, **kwargs)


def test_insert_is_idempotent(repos):
    signals, _, _, _ = repos
    signal = sample(signal_id="idem-test-1")
    first, created = signals.insert_if_absent(signal)
    second, created_again = signals.insert_if_absent(signal)
    assert created is True
    assert created_again is False
    assert first.signal_id == second.signal_id


def test_claim_and_lease_release(repos):
    signals, _, _, db = repos
    signals.insert_if_absent(sample(signal_id="lease-test-1"))
    claimed = signals.claim("worker-a", lease_seconds=60)
    assert len(claimed) == 1
    assert claimed[0].status == "processing"
    assert signals.claim("worker-a", lease_seconds=60) == []

    conn = db.connect()
    conn.execute(
        "UPDATE signals SET lease_expires_at = ? WHERE signal_id = ?",
        ((utcnow() - timedelta(seconds=1)).isoformat(), "lease-test-1"),
    )
    conn.close()
    assert signals.release_expired_leases() == 1
    reclaimed = signals.claim("worker-b", lease_seconds=60)
    assert len(reclaimed) == 1


def test_audit_chain(repos):
    _, audit, _, db = repos
    audit.append("s1", "ingest", "received", "terminal-a", {"n": 1})
    audit.append("s1", "risk", "allow", "bot", {"n": 2})
    ok, detail = audit.verify_chain()
    assert ok, detail

    conn = db.connect()
    conn.execute("UPDATE audit_events SET detail = 'tampered' WHERE seq = 1")
    conn.close()
    ok, detail = audit.verify_chain()
    assert not ok
