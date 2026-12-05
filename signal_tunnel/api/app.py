"""FastAPI app: ingest, status, health and the Country A terminal UI."""

from __future__ import annotations

import secrets
import time
from collections import defaultdict, deque
from dataclasses import asdict
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Query, Request, status as http_status
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel

from ..config import Settings
from ..domain.signal import SignalIn
from ..execution.chart import ChartError, get_candles
from . import bridge
from .bridge import BridgeError
from ..logging import get_logger
from ..risk.state import RiskStateRepository
from ..storage.repositories import (
    AccountSnapshotRepository, AuditRepository, HeartbeatRepository,
    SignalRecord, SignalRepository, utcnow,
)
from ..terminal.ui import HTML

log = get_logger("api")

_bearer = HTTPBearer(auto_error=False)


class IngestResponse(BaseModel):
    signal_id: str
    status: str
    status_url: str
    duplicate: bool


class BridgeOrder(BaseModel):
    symbol: str
    direction: str = "BUY"
    orderType: str = "MARKET"
    lots: float
    price: float | None = None
    sl: float | None = None
    tp: float | None = None
    comment: str | None = None
    traderId: str | None = None


class ModifyLevels(BaseModel):
    sl: float | None = None
    tp: float | None = None


def _view(record: SignalRecord) -> dict:
    signal = record.signal()
    return {
        "signal_id": record.signal_id,
        "received_at": record.received_at,
        "updated_at": record.updated_at,
        "source": record.source,
        "trader_id": record.trader_id,
        "status": record.status,
        "symbol": signal.symbol,
        "side": signal.side.value,
        "order_type": signal.order_type.value,
        "volume": signal.volume,
        "allowed_volume": record.allowed_volume,
        "sl": signal.sl,
        "tp": signal.tp,
        "decision": record.decision,
        "decision_reason": record.decision_reason,
        "ticket": record.ticket,
        "error": record.error,
        "attempts": record.attempts,
    }


def create_app(
    settings: Settings,
    signals: SignalRepository,
    audit: AuditRepository,
    heartbeats: HeartbeatRepository,
    snapshots: AccountSnapshotRepository,
    state_repo: RiskStateRepository,
) -> FastAPI:
    app = FastAPI(title="signal-tunnel", version="0.1.0")
    static_dir = Path(__file__).resolve().parents[1] / "static"
    if static_dir.exists():
        app.mount("/static", StaticFiles(directory=str(static_dir)), name="static")

    # Production build of the React terminal is mounted at the origin root
    # (see the end of create_app) so an installed PWA opens the new UI.

    # Browsers probe /favicon.ico at the origin root.
    @app.get("/favicon.ico", include_in_schema=False)
    def favicon() -> RedirectResponse:
        return RedirectResponse(url="/favicon.svg", status_code=307)

    # Basic per-IP rate limiting (in-process; swap for a shared store when scaling out).
    hits: dict[str, deque[float]] = defaultdict(deque)

    @app.middleware("http")
    async def rate_limit(request: Request, call_next):
        if request.url.path.startswith("/v1/"):
            key = request.client.host if request.client else "unknown"
            bucket = hits[key]
            now = time.monotonic()
            window = 60.0
            while bucket and bucket[0] < now - window:
                bucket.popleft()
            if len(bucket) >= settings.api.rate_limit_per_minute:
                raise HTTPException(http_status.HTTP_429_TOO_MANY_REQUESTS, "rate limit exceeded")
            bucket.append(now)
        return await call_next(request)

    def authorize(
        credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    ) -> str:
        if credentials is None or not secrets.compare_digest(
            credentials.credentials, settings.api.ingest_token
        ):
            raise HTTPException(http_status.HTTP_401_UNAUTHORIZED, "invalid token")
        return credentials.credentials

    # The React terminal used to live under /app. Keep old links, bookmarks and
    # already-installed PWAs working by redirecting to the new root location.
    @app.get("/app", include_in_schema=False)
    @app.get("/app/{rest:path}", include_in_schema=False)
    def legacy_app(request: Request, rest: str = "") -> RedirectResponse:
        target = "/" + rest
        if request.url.query:
            target += "?" + request.url.query
        return RedirectResponse(url=target, status_code=307)

    @app.get("/terminal", response_class=HTMLResponse, include_in_schema=False)
    def terminal() -> str:
        return HTML

    @app.post("/v1/signals", response_model=IngestResponse, status_code=http_status.HTTP_202_ACCEPTED)
    def ingest(signal: SignalIn, _token: str = Depends(authorize)) -> IngestResponse:
        record, created = signals.insert_if_absent(signal)
        audit.append(
            signal.signal_id, "ingest", "received" if created else "duplicate",
            signal.source, {"symbol": signal.symbol, "side": signal.side.value, "volume": signal.volume},
        )
        log.info("Signal ingested", extra={"signal_id": signal.signal_id, "stage": "ingest",
                                           "event": "received" if created else "duplicate"})
        return IngestResponse(
            signal_id=record.signal_id,
            status=record.status,
            status_url=f"/v1/signals/{record.signal_id}",
            duplicate=not created,
        )

    @app.get("/v1/signals")
    def list_signals(
        status_filter: str | None = Query(default=None, alias="status"),
        limit: int = Query(default=50, ge=1, le=200),
        _token: str = Depends(authorize),
    ) -> list[dict]:
        return [_view(r) for r in signals.list_signals(status=status_filter, limit=limit)]

    @app.get("/v1/signals/{signal_id}")
    def get_signal(signal_id: str, _token: str = Depends(authorize)) -> dict:
        record = signals.get(signal_id)
        if record is None:
            raise HTTPException(http_status.HTTP_404_NOT_FOUND, "unknown signal_id")
        return {
            **_view(record),
            "payload": record.signal().payload(),
            "audit": [e.__dict__ for e in audit.for_signal(signal_id)],
        }

    @app.get("/v1/chart")
    def chart(
        symbol: str = "EURUSD",
        timeframe: str = "5m",
        _token: str = Depends(authorize),
    ) -> dict:
        """MT5 OHLC candles for the chart panel."""
        try:
            return get_candles(symbol.upper(), timeframe, settings.risk.allowed_symbols)
        except ChartError as exc:
            raise HTTPException(http_status.HTTP_400_BAD_REQUEST, str(exc))

    # ---- React terminal (mt5-UI) bridge -----------------------------------
    @app.get("/v1/snapshot")
    def bridge_snapshot(_token: str = Depends(authorize)) -> dict:
        try:
            return bridge.build_snapshot(settings, state_repo)
        except BridgeError as exc:
            raise HTTPException(http_status.HTTP_503_SERVICE_UNAVAILABLE, str(exc))

    @app.post("/v1/orders")
    def bridge_place_order(order: BridgeOrder, _token: str = Depends(authorize)) -> dict:
        try:
            return bridge.place_order(order.model_dump(), settings, signals, audit)
        except BridgeError as exc:
            return {"ok": False, "id": None, "error": str(exc)}

    @app.post("/v1/positions/{ticket}/close")
    def bridge_close_position(ticket: int, _token: str = Depends(authorize)) -> dict:
        try:
            return bridge.close_position(ticket, settings, audit)
        except BridgeError as exc:
            return {"ok": False, "id": None, "error": str(exc)}

    @app.patch("/v1/positions/{ticket}")
    def bridge_modify_position(ticket: int, levels: ModifyLevels,
                               _token: str = Depends(authorize)) -> dict:
        try:
            provided = levels.model_dump(exclude_unset=True)
            with bridge.MT5_LOCK:
                bridge.ensure_connected()
                import MetaTrader5 as mt5
                current = {p.ticket: p for p in (mt5.positions_get(ticket=ticket) or [])}
                if not current:
                    raise BridgeError(f"position {ticket} not found")
                p = current[ticket]
                sl = provided["sl"] if "sl" in provided else (p.sl or None)
                tp = provided["tp"] if "tp" in provided else (p.tp or None)
            return bridge.modify_position(ticket, sl, tp, settings, audit)
        except BridgeError as exc:
            return {"ok": False, "id": None, "error": str(exc)}

    @app.delete("/v1/orders/{ticket}")
    def bridge_cancel_order(ticket: int, _token: str = Depends(authorize)) -> dict:
        try:
            return bridge.cancel_order(ticket, settings, audit)
        except BridgeError as exc:
            return {"ok": False, "id": None, "error": str(exc)}

    @app.get("/v1/account")
    def account(_token: str = Depends(authorize)) -> dict:
        """Latest MT5 account/position snapshot published by the worker."""
        snapshot = snapshots.latest()
        if snapshot is None:
            raise HTTPException(http_status.HTTP_503_SERVICE_UNAVAILABLE, "no snapshot yet; is the worker running?")
        return {
            **snapshot,
            "mode": settings.mode,
            "risk": asdict(state_repo.load()),
            "policy": asdict(settings.risk),
        }

    @app.get("/v1/health")
    def health(_token: str = Depends(authorize)) -> dict:
        beats = heartbeats.all()
        freshest = max((b["last_seen"] for b in beats), default=None)
        return {
            "status": "ok",
            "mode": settings.mode,
            "time": utcnow().isoformat(),
            "worker_count": len(beats),
            "worker_states": {b["worker_id"]: b["state"] for b in beats},
            "last_worker_seen": freshest,
        }

    # Production build of the React terminal (front-end/mt5-UI), served at the
    # origin root. Mounted last so /v1, /static, /terminal, /app redirects and
    # the API docs all take precedence over the catch-all static handler.
    dist_dir = Path(__file__).resolve().parents[2] / "front-end" / "mt5-UI" / "dist"
    if dist_dir.exists():
        app.mount("/", StaticFiles(directory=str(dist_dir), html=True), name="app")

    return app
