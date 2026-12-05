"""Command line interface: init, serve, worker, check, status, send, close."""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

from .api.app import create_app
from .config import Settings, load_settings
from .domain.signal import OrderType, Side, SignalIn
from .execution.dry_run import DryRunBackend
from .execution.executor import ExecutionService
from .execution.mt5_backend import MT5Backend
from .logging import configure_logging, get_logger
from .risk.engine import RiskEngine
from .risk.state import RiskStateRepository
from .storage.database import Database
from .storage.repositories import (
    AccountSnapshotRepository, AuditRepository, HeartbeatRepository, SignalRepository,
)
from .worker.loop import Worker

log = get_logger("cli")


def make_backend(settings: Settings):
    live = MT5Backend(settings.mt5)
    return DryRunBackend(live) if settings.is_dry_run else live


def make_context(settings: Settings):
    db = Database(settings.db_path)
    db.init_schema()
    signals = SignalRepository(db)
    audit = AuditRepository(db, chain=settings.audit_chain)
    heartbeats = HeartbeatRepository(db)
    state_repo = RiskStateRepository(db)
    snapshots = AccountSnapshotRepository(db)
    return db, signals, audit, heartbeats, state_repo, snapshots


def cmd_init(settings: Settings, args: argparse.Namespace) -> int:
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    settings.log_dir.mkdir(parents=True, exist_ok=True)
    configure_logging(settings.log_dir)
    make_context(settings)
    target = settings.root / "config" / "config.yaml"
    if not target.exists():
        example = settings.root / "config" / "config.example.yaml"
        if example.exists():
            shutil.copyfile(example, target)
            print(f"Created {target} (edit it before going live)")
    print(f"Database : {settings.db_path}")
    print(f"Mode     : {settings.mode}")
    print(f"API      : http://{settings.api.host}:{settings.api.port}/terminal")
    print("Next: set ST_INGEST_TOKEN, then run 'serve' and 'worker' in two terminals.")
    return 0


def cmd_serve(settings: Settings, args: argparse.Namespace) -> int:
    import uvicorn

    configure_logging(settings.log_dir)
    _, signals, audit, heartbeats, state_repo, snapshots = make_context(settings)
    app = create_app(settings, signals, audit, heartbeats, snapshots, state_repo)
    uvicorn.run(app, host=args.host or settings.api.host, port=args.port or settings.api.port,
                log_level="info")
    return 0


def cmd_worker(settings: Settings, args: argparse.Namespace) -> int:
    configure_logging(settings.log_dir)
    _, signals, audit, heartbeats, state_repo, snapshots = make_context(settings)
    backend = make_backend(settings)
    risk = RiskEngine(settings.risk, state_repo=state_repo)
    executor = ExecutionService(backend, audit)
    worker = Worker(settings, signals, audit, heartbeats, backend, risk, executor,
                    state_repo, snapshots, args.worker_id)
    try:
        worker.run(once=args.once)
    except KeyboardInterrupt:
        worker.request_stop()
    return 0


def cmd_check(settings: Settings, args: argparse.Namespace) -> int:
    configure_logging(settings.log_dir)
    backend = make_backend(settings)
    backend.connect()
    try:
        account = backend.get_account_info()
        symbols = backend.get_symbols()
        positions = backend.get_positions()
        print(json.dumps({
            "mode": settings.mode,
            "account": account.__dict__,
            "symbol_count": len(symbols),
            "eurusd": symbols.get("EURUSD", {}).__dict__ if "EURUSD" in symbols else None,
            "open_positions": [p.__dict__ for p in positions],
            "open_orders": [o.__dict__ for o in backend.get_orders()],
        }, indent=2, default=str))
    finally:
        backend.disconnect()
    return 0


def cmd_status(settings: Settings, args: argparse.Namespace) -> int:
    configure_logging(settings.log_dir)
    _, signals, audit, heartbeats, _, _ = make_context(settings)
    print(json.dumps({
        "summary": signals.summary(),
        "workers": heartbeats.all(),
        "recent": [r.__dict__ for r in signals.list_signals(limit=args.limit)],
    }, indent=2, default=str))
    return 0


def cmd_send(settings: Settings, args: argparse.Namespace) -> int:
    configure_logging(settings.log_dir)
    _, signals, audit, _, _, _ = make_context(settings)
    body = {
        "source": "cli",
        "trader_id": args.trader,
        "symbol": args.symbol.upper(),
        "side": args.side,
        "order_type": args.order_type,
        "volume": args.volume,
        "comment": args.comment,
    }
    if args.price is not None:
        body["price"] = args.price
    if args.sl is not None:
        body["sl"] = args.sl
    if args.tp is not None:
        body["tp"] = args.tp
    signal = SignalIn.model_validate(body)
    record, created = signals.insert_if_absent(signal)
    audit.append(signal.signal_id, "ingest", "received" if created else "duplicate", "cli",
                 {"symbol": signal.symbol, "side": signal.side.value, "volume": signal.volume})
    print(json.dumps({"signal_id": record.signal_id, "status": record.status, "duplicate": not created}, indent=2))
    return 0


def cmd_close(settings: Settings, args: argparse.Namespace) -> int:
    configure_logging(settings.log_dir)
    backend = make_backend(settings)
    backend.connect()
    try:
        positions = [p for p in backend.get_positions() if p.ticket == args.ticket]
        if not positions:
            print(f"Position {args.ticket} not found", file=sys.stderr)
            return 1
        position = positions[0]
        print(f"Closing #{position.ticket} {position.symbol} {position.side} {position.volume} lots "
              f"(mode={settings.mode})")
        if settings.is_live and not args.yes:
            answer = input("Type 'yes' to confirm: ").strip().lower()
            if answer != "yes":
                print("Aborted")
                return 1
        result = backend.close_position(position.symbol, position.ticket)
        print(json.dumps(result.__dict__, indent=2))
        return 0 if result.ok else 1
    finally:
        backend.disconnect()


def cmd_risk_state(settings: Settings, args: argparse.Namespace) -> int:
    configure_logging(settings.log_dir)
    _, _, _, _, state_repo, _ = make_context(settings)
    from dataclasses import asdict
    print(json.dumps({
        "state": asdict(state_repo.load(args.key)),
        "policy": asdict(settings.risk),
        "note": "FundedNext-derived fields at 0.0 are unconfirmed placeholders",
    }, indent=2))
    return 0


def cmd_verify_audit(settings: Settings, args: argparse.Namespace) -> int:
    configure_logging(settings.log_dir)
    _, _, audit, _, _, _ = make_context(settings)
    ok, detail = audit.verify_chain()
    print(json.dumps({"ok": ok, "detail": detail}, indent=2))
    return 0 if ok else 1


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="signal-tunnel", description=__doc__)
    parser.add_argument("--config", help="path to YAML config")
    parser.add_argument("--root", help="project root (defaults to cwd)")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("init", help="create directories, schema and config.yaml")
    serve = sub.add_parser("serve", help="run the ingest API (Country B)")
    serve.add_argument("--host")
    serve.add_argument("--port", type=int)
    worker = sub.add_parser("worker", help="run the signal worker")
    worker.add_argument("--worker-id")
    worker.add_argument("--once", action="store_true", help="process one batch then exit")
    sub.add_parser("check", help="verify MT5 connectivity and read account state")
    status = sub.add_parser("status", help="show queue summary and recent signals")
    status.add_argument("--limit", type=int, default=20)
    send = sub.add_parser("send", help="inject a manual signal into the queue")
    send.add_argument("--symbol", default="EURUSD")
    send.add_argument("--side", choices=[s.value for s in Side], default="buy")
    send.add_argument("--order-type", choices=[t.value for t in OrderType], default="market")
    send.add_argument("--volume", type=float, default=0.01)
    send.add_argument("--price", type=float)
    send.add_argument("--sl", type=float)
    send.add_argument("--tp", type=float)
    send.add_argument("--comment", default="manual")
    send.add_argument("--trader", default="operator")
    close = sub.add_parser("close", help="close a position by ticket")
    close.add_argument("ticket", type=int)
    close.add_argument("--yes", action="store_true", help="skip confirmation (live mode)")
    risk_state = sub.add_parser("risk-state", help="show risk state and effective policy")
    risk_state.add_argument("--key", default="default")
    sub.add_parser("verify-audit", help="verify the audit hash chain")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    settings = load_settings(args.config, args.root)
    handlers = {
        "init": cmd_init,
        "serve": cmd_serve,
        "worker": cmd_worker,
        "check": cmd_check,
        "status": cmd_status,
        "send": cmd_send,
        "close": cmd_close,
        "risk-state": cmd_risk_state,
        "verify-audit": cmd_verify_audit,
    }
    return handlers[args.command](settings, args)
