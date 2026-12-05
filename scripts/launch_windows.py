#!/usr/bin/env python
"""Windows launcher for MT5 Discipline Layer (PyInstaller one-file).

Build with:
    pyinstaller --onefile --console scripts/launch_windows.py \
        --add-data "config/config.example.yaml;config" \
        --add-data "front-end/mt5-UI/dist;front-end/mt5-UI/dist" \
        --collect-all signal_tunnel \
        --name launch_windows --clean

The bundled executable:
  1. Sets up a per-user runtime directory (%APPDATA%\MT5 Discipline Layer\)
  2. Generates / config.yaml from the bundled template
  3. Starts the FastAPI server + MT5 worker in background threads (single process)
  4. Opens http://127.0.0.1:8787/ in the default browser
  5. Supports --stop and --status flags (via psutil)
"""

import ctypes
import os
import shutil
import sys
import threading
import time
import webbrowser
from pathlib import Path

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------

APP_NAME = "MT5 Discipline Layer"


def is_admin():
    try:
        return ctypes.windll.shell32.IsUserAnAdmin() != 0
    except Exception:
        return False


def app_data_dir() -> Path:
    base = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
    return Path(base) / APP_NAME


def bundle_dir() -> Path:
    """Directory where PyInstaller extracts its payload at runtime."""
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        return Path(meipass)
    return Path.cwd()


def source_root() -> Path:
    """Repo root that contains the signal_tunnel package (non-frozen only)."""
    # When running from scripts/launch_windows.py, the package lives one level up.
    return Path(__file__).resolve().parent.parent


def ensure_import_path():
    """Make signal_tunnel importable whether frozen or running from source."""
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        # In frozen mode, add the MEIPASS dir so bundled packages are importable
        p = Path(meipass)
        if p.is_dir() and str(p) not in sys.path:
            sys.path.insert(0, str(p))
    else:
        root = source_root()
        if root.is_dir() and str(root) not in sys.path:
            sys.path.insert(0, str(root))


# ---------------------------------------------------------------------------
# Utility helpers
# ---------------------------------------------------------------------------

def copy_tree(src: Path, dst: Path):
    if not src.is_dir():
        return
    dst.mkdir(parents=True, exist_ok=True)
    for entry in src.iterdir():
        s = entry
        d = dst / entry.name
        if s.is_dir():
            copy_tree(s, d)
        elif not d.is_file():
            d.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(str(s), str(d))


def ensure_config(runtime_dir: Path, bundle: Path) -> Path:
    cfg = runtime_dir / "config.yaml"
    example = bundle / "config" / "config.example.yaml"
    if cfg.is_file():
        return cfg

    cfg.parent.mkdir(parents=True, exist_ok=True)
    if example.is_file():
        shutil.copy2(str(example), str(cfg))
    else:
        cfg.write_text(
            "api:\n  host: 127.0.0.1\n  port: 8787\n  ingest_token: change-me-to-a-long-random-string\n\n"
            "mode: dry_run\n\n"
            "risk:\n  account_initial_balance: 6000\n  max_daily_drawdown_usd: 300\n  "
            "max_daily_drawdown_pct: 5\n  max_total_drawdown_usd: 6000\n  "
            "max_total_drawdown_pct: 10\n  max_risk_per_trade_usd: 7\n  "
            "min_rr: 1.5\n  max_lots_per_trade: 0.5\n  max_total_lots: 1.0\n  "
            "max_open_positions: 5\n  allowed_symbols:\n"
            "  - SPX500\n  - XAUUSD\n  - NDX100\n  - EURUSD\n  - USDJPY\n",
            encoding="utf-8",
        )
    return cfg


def generate_token(config_path: Path):
    text = config_path.read_text(encoding="utf-8")
    marker = "change-me-to-a-long-random-string"
    if marker in text:
        import secrets
        token = secrets.token_hex(32)
        text = text.replace(marker, token, 1)
        config_path.write_text(text, encoding="utf-8")
        print(f"[launcher] Generated ingest token: {token}")


def ensure_ui_dist(runtime_dir: Path, bundle: Path) -> Path:
    src = bundle / "front-end" / "mt5-UI" / "dist"
    dst = runtime_dir / "dist"
    if not dst.is_dir():
        copy_tree(src, dst)
    return dst


# ---------------------------------------------------------------------------
# In-process server + worker (run in threads)
# ---------------------------------------------------------------------------

# Global state for clean shutdown
_server_thread = None
_worker_thread = None
_stop_event = threading.Event()
_server_ready = threading.Event()


def _run_server(config_path: str, root: str, ui_dist: str):
    """Thread target: run the FastAPI server using uvicorn.Server."""
    # Must set env BEFORE importing signal_tunnel modules
    os.environ["ST_CONFIG_PATH"] = config_path
    os.environ["ST_UI_DIST"] = ui_dist
    os.environ["ROOT"] = root
    ensure_import_path()

    import uvicorn
    from signal_tunnel.config import load_settings
    from signal_tunnel.api.app import create_app
    from signal_tunnel.storage.database import Database
    from signal_tunnel.storage.repositories import (
        SignalRepository, AuditRepository, HeartbeatRepository,
        AccountSnapshotRepository,
    )
    from signal_tunnel.risk.state import RiskStateRepository
    from signal_tunnel.logging import configure_logging

    settings = load_settings(config_path, root)
    configure_logging(settings.log_dir)

    db = Database(settings.db_path)
    db.init_schema()
    signals = SignalRepository(db)
    audit = AuditRepository(db, chain=settings.audit_chain)
    heartbeats = HeartbeatRepository(db)
    state_repo = RiskStateRepository(db)
    snapshots = AccountSnapshotRepository(db)

    app = create_app(settings, signals, audit, heartbeats, snapshots, state_repo)

    # Use uvicorn.Server so we can run it in a thread and stop it gracefully
    config = uvicorn.Config(
        app,
        host=settings.api.host,
        port=settings.api.port,
        log_level="info",
        loop="asyncio",
    )
    server = uvicorn.Server(config)
    # Signal that server is starting
    _server_ready.set()
    # Run blocks until server.should_exit is True
    server.run()


def _run_worker(config_path: str, root: str):
    """Thread target: run the worker loop."""
    os.environ["ST_CONFIG_PATH"] = config_path
    os.environ["ROOT"] = root
    ensure_import_path()

    from signal_tunnel.config import load_settings
    from signal_tunnel.storage.database import Database
    from signal_tunnel.storage.repositories import (
        SignalRepository, AuditRepository, HeartbeatRepository,
        AccountSnapshotRepository,
    )
    from signal_tunnel.execution.dry_run import DryRunBackend
    from signal_tunnel.execution.mt5_backend import MT5Backend
    from signal_tunnel.execution.executor import ExecutionService
    from signal_tunnel.risk.engine import RiskEngine
    from signal_tunnel.risk.state import RiskStateRepository
    from signal_tunnel.worker.loop import Worker
    from signal_tunnel.logging import configure_logging

    settings = load_settings(config_path, root)
    configure_logging(settings.log_dir)

    db = Database(settings.db_path)
    db.init_schema()
    signals = SignalRepository(db)
    audit = AuditRepository(db, chain=settings.audit_chain)
    heartbeats = HeartbeatRepository(db)
    state_repo = RiskStateRepository(db)
    snapshots = AccountSnapshotRepository(db)

    live = MT5Backend(settings.mt5)
    backend = DryRunBackend(live) if settings.is_dry_run else live

    risk = RiskEngine(settings.risk, state_repo=state_repo)
    executor = ExecutionService(backend, audit)
    worker = Worker(settings, signals, audit, heartbeats, backend, risk, executor,
                    state_repo, snapshots, "default")

    try:
        # Wrap the run loop to respect our stop event
        while not _stop_event.is_set():
            try:
                worker._maybe_publish_snapshot()
                signals.release_expired_leases(settings.worker.max_attempts)
                claimed = signals.claim(
                    worker.worker_id, settings.worker.lease_seconds, limit=10
                )
                for rec in claimed:
                    worker._process_signal(rec)
            except Exception:
                import traceback
                traceback.print_exc()
            time.sleep(settings.worker.poll_seconds)
    except Exception:
        pass
    finally:
        worker.request_stop()
        backend.disconnect()


def _is_server_reachable() -> bool:
    """Check if the API server is already responding on 127.0.0.1:8787."""
    import urllib.request
    try:
        urllib.request.urlopen("http://127.0.0.1:8787/", timeout=2)
        return True
    except Exception:
        return False


def start_services(config_path: str, root: str, ui_dist: str):
    """Start server and worker threads."""
    global _server_thread, _worker_thread

    # Start server thread
    _server_thread = threading.Thread(
        target=_run_server,
        args=(config_path, root, ui_dist),
        name="signal_tunnel_server",
        daemon=True,
    )
    _server_thread.start()
    print("[launcher] API server thread started")

    # Start worker thread
    _worker_thread = threading.Thread(
        target=_run_worker,
        args=(config_path, root),
        name="signal_tunnel_worker",
        daemon=True,
    )
    _worker_thread.start()
    print("[launcher] Worker thread started")

    # Wait for server to signal readiness (or timeout)
    if not _server_ready.wait(timeout=10):
        print("[launcher] WARNING: Server thread didn't signal readiness in time")


def wait_for_server(max_wait=60):
    import urllib.request
    deadline = time.time() + max_wait
    while time.time() < deadline:
        try:
            urllib.request.urlopen("http://127.0.0.1:8787/", timeout=2)
            return True
        except Exception:
            time.sleep(1)
    return False


# ---------------------------------------------------------------------------
# Process management (for --stop / --status)
# ---------------------------------------------------------------------------

def find_processes_by_name(name_substring: str):
    import psutil
    me = os.getpid()
    result = []
    for proc in psutil.process_iter(["pid", "name", "cmdline"]):
        try:
            if proc.pid == me:
                continue
            cmdline = " ".join(proc.info["cmdline"] or "")
            if name_substring in cmdline:
                result.append(proc.info["pid"])
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            pass
    return result


def stop_processes():
    import psutil
    me = os.getpid()
    killed = 0
    for proc in psutil.process_iter(["pid", "name", "cmdline"]):
        try:
            if proc.pid == me:
                continue
            name = (proc.info["name"] or "").lower()
            cmdline = " ".join(proc.info["cmdline"] or "")
            is_py = name in ("python.exe", "pythonw.exe")
            is_launcher = name == "launch_windows.exe"
            if (is_py and ("signal_tunnel" in cmdline or "launch_windows" in cmdline)) or \
               (is_launcher and "signal_tunnel" in cmdline):
                proc.kill()
                killed += 1
                print(f"[launcher] Killed PID {proc.pid}", flush=True)
        except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
            pass
    print(f"[launcher] Stopped {killed} process(es).", flush=True)


def status():
    import psutil
    me = os.getpid()
    print("[launcher] Running processes:")
    found = False
    for proc in psutil.process_iter(["pid", "name", "cmdline"]):
        try:
            if proc.pid == me:
                continue
            name = (proc.info["name"] or "").lower()
            cmdline = " ".join(proc.info["cmdline"] or "")
            is_py = name in ("python.exe", "pythonw.exe")
            is_launcher = name == "launch_windows.exe"
            if (is_py and ("signal_tunnel" in cmdline or "launch_windows" in cmdline)) or \
               (is_launcher and "signal_tunnel" in cmdline):
                print(f"    PID {proc.pid}: {cmdline}", flush=True)
                found = True
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            pass
    if not found:
        print("    None.")


# ---------------------------------------------------------------------------
# Main entry point
# ---------------------------------------------------------------------------

def main():
    print("=" * 60)
    print(" MT5 Discipline Layer — Windows Launcher")
    print("=" * 60)

    runtime_dir = app_data_dir()
    runtime_dir.mkdir(parents=True, exist_ok=True)
    print(f"[launcher] Runtime dir: {runtime_dir}")

    bundle = bundle_dir()

    # ------------------------------------------------------------------
    # 1. Ensure config.yaml
    # ------------------------------------------------------------------
    print("[launcher] Ensuring config.yaml …")
    config_path = ensure_config(runtime_dir, bundle)
    generate_token(config_path)

    # ------------------------------------------------------------------
    # 2. Ensure UI dist
    # ------------------------------------------------------------------
    print("[launcher] Ensuring UI dist …")
    ui_dist = ensure_ui_dist(runtime_dir, bundle)
    print(f"    UI dist at: {ui_dist}")

    # ------------------------------------------------------------------
    # 3. Start API server + worker in threads (if not already running)
    # ------------------------------------------------------------------
    if _is_server_reachable():
        print("[launcher] API already running at http://127.0.0.1:8787/ — skipping start.")
    else:
        print("[launcher] Starting API + worker in background threads …")
        start_services(str(config_path), str(runtime_dir), str(ui_dist))

    # ------------------------------------------------------------------
    # 4. Wait for server to be reachable
    # ------------------------------------------------------------------
    if wait_for_server():
        print("[launcher] API is up at http://127.0.0.1:8787/")
    else:
        print("[launcher] WARNING: API did not respond within 60 s.")

    # ------------------------------------------------------------------
    # 5. Open browser
    # ------------------------------------------------------------------
    print("[launcher] Opening terminal in default browser …")
    webbrowser.open("http://127.0.0.1:8787/")
    print()
    print("=" * 60)
    print("  Terminal opening in your browser. Leave this window running.")
    print("  Press Ctrl+C here to stop the server and worker.")
    print("=" * 60)
    print()

    # Keep the main thread alive (server runs in daemon thread)
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        print("\n[launcher] Shutdown requested …")
        _stop_event.set()
        # Give threads a moment to clean up
        time.sleep(2)
        print("[launcher] Stopped.")


if __name__ == "__main__":
    if "--stop" in sys.argv:
        stop_processes()
    elif "--status" in sys.argv:
        status()
    else:
        main()