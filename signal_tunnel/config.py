"""Configuration loading: YAML file + ST_* environment overrides."""

from __future__ import annotations

import os
from dataclasses import dataclass, field, fields
from pathlib import Path
from typing import Any

import yaml

ENV_PREFIX = "ST_"


def _env(name: str, default: str | None = None) -> str | None:
    return os.environ.get(ENV_PREFIX + name, default)


def _subset(cls: type, data: Any) -> Any:
    """Build a dataclass from a dict, ignoring unknown keys."""
    if not isinstance(data, dict):
        return cls()
    known = {f.name for f in fields(cls)}
    return cls(**{k: v for k, v in data.items() if k in known})


@dataclass
class APIConfig:
    host: str = "127.0.0.1"
    port: int = 8787
    ingest_token: str = "change-me"
    rate_limit_per_minute: int = 240


@dataclass
class WorkerConfig:
    poll_interval_seconds: float = 1.0
    lease_seconds: int = 60
    max_attempts: int = 3
    backoff_base_seconds: float = 2.0


@dataclass
class MT5Config:
    terminal_path: str = r"C:\Program Files\MetaTrader 5\terminal64.exe"
    login: int | None = None
    password: str | None = None
    server: str | None = None
    timeout_ms: int = 60_000


@dataclass
class RiskConfig:
    """Policy thresholds.

    The first group mirrors FundedNext-style account rules; fill its values from
    the dashboard once the FundedNext connector is authorised. 0.0 means
    "disabled / not yet confirmed" for percent and target fields.
    """

    enabled: bool = True
    kill_switch: bool = False

    # --- account / prop-firm rules (FundedNext-derived) ---
    account_initial_balance: float = 0.0
    max_daily_drawdown_usd: float = 0.0
    max_daily_drawdown_pct: float = 5.0
    max_total_drawdown_usd: float = 0.0
    max_total_drawdown_pct: float = 10.0
    max_daily_loss_usd: float = 100.0
    max_profit_target_usd: float = 0.0
    halt_at_profit_target: bool = False
    min_trading_days: int = 0
    consistency_max_day_pct: float = 0.0
    quick_strike_max_pct: float = 0.0    # profit share from <30s trades (30% on this account)

    # --- size / exposure rules ---
    max_lots_per_trade: float = 0.10
    max_total_lots: float = 0.50
    max_symbol_lots: float = 0.0
    max_open_positions: int = 10
    max_concurrent_trades: int = 5
    max_trades_per_day: int = 20
    max_risk_per_trade_usd: float = 5.0
    max_at_a_time_risk_pct: float = 0.0   # FundedNext risk limit (3% on this account)
    max_daily_risk_usd: float = 0.0
    min_free_margin_usd: float = 100.0
    max_spread_pips: float = 0.0

    # --- instrument / time rules ---
    allowed_symbols: list[str] = field(default_factory=lambda: ["EURUSD"])
    blocked_symbols: list[str] = field(default_factory=list)
    require_sl: bool = True
    require_tp: bool = False
    min_rr: float = 0.0
    signal_max_age_seconds: int = 180
    trading_windows_utc: list[str] = field(default_factory=lambda: ["00:00-23:59"])
    news_blackout_utc: list[str] = field(default_factory=list)
    allow_weekend: bool = False
    min_seconds_between_trades: int = 0
    allow_same_symbol_stack: bool = False

    # --- discipline rules ---
    max_consecutive_losses: int = 3
    cooldown_minutes_after_loss_streak: int = 60
    risk_multiplier_after_loss: float = 0.5
    risk_multiplier_after_two_losses: float = 0.25
    wins_to_recover_risk: int = 2
    halt_after_daily_loss: bool = True
    use_risk_multiplier: bool = False
    initial_risk_multiplier: float = 1.0


@dataclass
class Settings:
    env: str = "dev"
    mode: str = "live"
    root: Path = field(default_factory=Path.cwd)
    data_dir: Path = field(default_factory=lambda: Path.cwd() / "data")
    db_path: Path = field(default_factory=lambda: Path.cwd() / "data" / "signals.db")
    log_dir: Path = field(default_factory=lambda: Path.cwd() / "logs")
    api: APIConfig = field(default_factory=APIConfig)
    worker: WorkerConfig = field(default_factory=WorkerConfig)
    mt5: MT5Config = field(default_factory=MT5Config)
    risk: RiskConfig = field(default_factory=RiskConfig)
    audit_chain: bool = True
    terminal_url: str = ""

    @property
    def is_live(self) -> bool:
        return self.mode.lower() == "live"

    @property
    def is_dry_run(self) -> bool:
        return not self.is_live


def load_settings(config_path: str | Path | None = None, root: str | Path | None = None) -> Settings:
    """Load config/config.yaml (or an explicit path), then apply ST_* overrides."""
    root_path = Path(root or _env("ROOT") or Path.cwd()).resolve()
    if config_path is None:
        candidate = root_path / "config" / "config.yaml"
        config_path = candidate if candidate.exists() else root_path / "config" / "config.example.yaml"

    raw: dict[str, Any] = {}
    path = Path(config_path)
    if path.exists():
        with path.open("r", encoding="utf-8") as fh:
            raw = yaml.safe_load(fh) or {}

    data_dir = Path(raw.get("data_dir", root_path / "data"))
    db_path = Path(raw.get("db_path", data_dir / "signals.db"))
    log_dir = Path(raw.get("log_dir", root_path / "logs"))

    settings = Settings(
        env=str(raw.get("env", "dev")),
        mode=str(raw.get("mode", "live")),
        root=root_path,
        data_dir=data_dir,
        db_path=db_path,
        log_dir=log_dir,
        api=_subset(APIConfig, raw.get("api", {})),
        worker=_subset(WorkerConfig, raw.get("worker", {})),
        mt5=_subset(MT5Config, raw.get("mt5", {})),
        risk=_subset(RiskConfig, raw.get("risk", {})),
        audit_chain=bool(raw.get("audit_chain", True)),
        terminal_url=str(raw.get("terminal_url", "")),
    )

    # Environment overrides
    def _set(obj: Any, attr: str, value: str, cast: type = str) -> None:
        if value is None:
            return
        if cast is bool:
            parsed = value.strip().lower() in {"1", "true", "yes", "on"}
        elif cast is int:
            parsed = int(value)
        elif cast is float:
            parsed = float(value)
        elif cast is list:
            parsed = [item.strip() for item in value.split(",") if item.strip()]
        else:
            parsed = value
        setattr(obj, attr, parsed)

    _set(settings, "mode", _env("MODE"))
    _set(settings, "env", _env("ENV"))
    _set(settings, "terminal_url", _env("TERMINAL_URL"))
    _set(settings.api, "host", _env("API_HOST"))
    _set(settings.api, "port", _env("API_PORT"), int)
    _set(settings.api, "ingest_token", _env("INGEST_TOKEN"))
    _set(settings.worker, "poll_interval_seconds", _env("POLL_INTERVAL"), float)
    _set(settings.worker, "lease_seconds", _env("LEASE_SECONDS"), int)
    _set(settings.worker, "max_attempts", _env("MAX_ATTEMPTS"), int)
    _set(settings.mt5, "terminal_path", _env("MT5_PATH"))
    _set(settings.mt5, "login", _env("MT5_LOGIN"), int)
    _set(settings.mt5, "password", _env("MT5_PASSWORD"))
    _set(settings.mt5, "server", _env("MT5_SERVER"))
    _set(settings.risk, "kill_switch", _env("KILL_SWITCH"), bool)
    _set(settings.risk, "account_initial_balance", _env("INITIAL_BALANCE"), float)
    _set(settings.risk, "max_lots_per_trade", _env("MAX_LOTS_PER_TRADE"), float)
    _set(settings.risk, "max_total_lots", _env("MAX_TOTAL_LOTS"), float)
    _set(settings.risk, "max_daily_loss_usd", _env("MAX_DAILY_LOSS_USD"), float)
    _set(settings.risk, "max_daily_drawdown_usd", _env("MAX_DAILY_DD_USD"), float)
    _set(settings.risk, "max_daily_drawdown_pct", _env("MAX_DAILY_DD_PCT"), float)
    _set(settings.risk, "max_total_drawdown_pct", _env("MAX_TOTAL_DD_PCT"), float)
    _set(settings.risk, "max_risk_per_trade_usd", _env("MAX_RISK_PER_TRADE"), float)
    _set(settings.risk, "max_at_a_time_risk_pct", _env("MAX_AT_A_TIME_RISK_PCT"), float)
    _set(settings.risk, "max_concurrent_trades", _env("MAX_CONCURRENT_TRADES"), int)
    _set(settings.risk, "max_trades_per_day", _env("MAX_TRADES_PER_DAY"), int)
    _set(settings.risk, "max_consecutive_losses", _env("MAX_CONSECUTIVE_LOSSES"), int)
    _set(settings.risk, "cooldown_minutes_after_loss_streak", _env("COOLDOWN_MINUTES"), int)
    _set(settings.risk, "allowed_symbols", _env("ALLOWED_SYMBOLS"), list)
    _set(settings.risk, "require_sl", _env("REQUIRE_SL"), bool)
    _set(settings.risk, "use_risk_multiplier", _env("USE_RISK_MULTIPLIER"), bool)
    _set(settings.risk, "min_rr", _env("MIN_RR"), float)
    _set(settings.risk, "news_blackout_utc", _env("NEWS_BLACKOUT"), list)
    if _env("DB_PATH"):
        settings.db_path = Path(_env("DB_PATH"))

    if settings.mode.lower() not in {"dry_run", "live"}:
        raise ValueError(f"Invalid ST_MODE: {settings.mode!r} (expected 'dry_run' or 'live')")

    return settings
