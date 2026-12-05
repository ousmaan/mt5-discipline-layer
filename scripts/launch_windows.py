#!/usr/bin/env python
"""Windows launcher for MT5 Discipline Layer (PyInstaller one-file).

Build with:
    pyinstaller --onefile --console scripts/launch_windows.py \
        --add-data "config/config.example.yaml;config" \
        --add-data "front-end/mt5-UI/dist;front-end/mt5-UI/dist" \
        --add-data "signal_tunnel;signal_tunnel" \
        --name launch_windows --clean

The bundled executable:
  1. Sets up a per-user runtime directory (%APPDATA%\\MT5 Discipline Layer\\)
  2. Generates / config.yaml from the bundled template
  3. Starts the FastAPI server and MT5 worker as background child processes
  4. Opens http://127.0.0.1:8787/ in the default browser
  5. Supports --stop and --status flags
"""

import ctypes
import os
import shutil
import subprocess
import sys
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
# Child process helpers (launched via subprocess.Popen)
# ---------------------------------------------------------------------------

def _start_serve(config_path: str, root: str, serve_pid_ref):
    """Run the FastAPI server as a background subprocess."""
    env = {k: str(v) for k, v in os.environ.items()}
    python_dir = Path(sys.executable).parent
    scripts_dir = python_dir / "Scripts"
    env["PATH"] = str(python_dir) + ";" + str(scripts_dir) + ";" + env.get("PATH", "")
    env["PYTHONPATH"] = str(Path(root) / "signal_tunnel")
    env["ROOT"] = str(root)
    env["ST_CONFIG_PATH"] = str(config_path)
    env["ST_UI_DIST"] = str(Path(root) / "dist")
    proc = subprocess.Popen(
        [sys.executable, "-m", "signal_tunnel", "serve"],
        cwd=str(root),
        env=env,
        creationflags=subprocess.CREATE_NEW_CONSOLE,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    serve_pid_ref.append(proc.pid)
    return proc


def _start_worker(config_path: str, root: str, serve_pid_ref):
    """Run the MT5 worker as a background subprocess."""
    env = {k: str(v) for k, v in os.environ.items()}
    python_dir = Path(sys.executable).parent
    scripts_dir = python_dir / "Scripts"
    env["PATH"] = str(python_dir) + ";" + str(scripts_dir) + ";" + env.get("PATH", "")
    env["PYTHONPATH"] = str(Path(root) / "signal_tunnel")
    env["ROOT"] = str(root)
    env["ST_CONFIG_PATH"] = str(config_path)
    env["ST_UI_DIST"] = str(Path(root) / "dist")
    proc = subprocess.Popen(
        [sys.executable, "-m", "signal_tunnel", "worker"],
        cwd=str(root),
        env=env,
        creationflags=subprocess.CREATE_NEW_CONSOLE,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    serve_pid_ref.append(proc.pid)
    return proc


# ---------------------------------------------------------------------------
# Process management
# ---------------------------------------------------------------------------

def find_processes_by_name(name_substring: str):
    try:
        import psutil
        result = []
        for proc in psutil.process_iter(["pid", "name", "cmdline"]):
            try:
                cmdline = " ".join(proc.info["cmdline"] or "")
                if name_substring in cmdline:
                    result.append(proc.info["pid"])
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                pass
        return result
    except ImportError:
        return []


def stop_processes():
    try:
        import psutil
        killed = 0
        for proc in psutil.process_iter(["pid", "name", "cmdline"]):
            try:
                cmdline = " ".join(proc.info["cmdline"] or "")
                if "signal_tunnel" in cmdline:
                    proc.kill()
                    killed += 1
                    print(f"[launcher] Killed PID {proc.pid}")
            except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
                pass
        print(f"[launcher] Stopped {killed} process(es).")
    except ImportError:
        print("[launcher] psutil not available; cannot stop processes programmatically.")


def status():
    print("[launcher] Running processes:")
    found = False
    try:
        import psutil
        for proc in psutil.process_iter(["pid", "name", "cmdline"]):
            try:
                cmdline = " ".join(proc.info["cmdline"] or "")
                if "signal_tunnel" in cmdline:
                    print(f"    PID {proc.pid}: {cmdline}")
                    found = True
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                pass
    except ImportError:
        pass
    if not found:
        print("    None.")


def wait_for_server(max_wait=60):
    import time
    deadline = time.time() + max_wait
    while time.time() < deadline:
        try:
            urllib.request.urlopen("http://127.0.0.1:8787/", timeout=2)
            return True
        except Exception:
            time.sleep(1)
    return False


# ---------------------------------------------------------------------------
# Main entry point
# ---------------------------------------------------------------------------

def main():
    print("=" * 60)
    print(" MT5 Discipline Layer — Windows Launcher ")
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
    # 3. Start API server + worker
    # ------------------------------------------------------------------
    serve_pids = []
    if find_processes_by_name("signal_tunnel serve"):
        print("[launcher] API server already running — skipping start.")
    else:
        print("[launcher] Starting API + worker …")
        serve_proc = _start_serve(config_path, str(runtime_dir), serve_pids)
        worker_proc = _start_worker(config_path, str(runtime_dir), serve_pids)
        # The processes are started; the Popen objects are held to keep alive.
        # We only keep the pid refs.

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
    print("=" * 60)
    print()
    print("To stop:     launch_windows.exe --stop")
    print("To check:    launch_windows.exe --status")
    print()


if __name__ == "__main__":
    if "--stop" in sys.argv:
        stop_processes()
    elif "--status" in sys.argv:
        status()
    else:
        main()