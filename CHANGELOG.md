# Changelog

All notable changes are documented here. Format follows
[Keep a Changelog](https://keepachangelog.com/) and versions follow SemVer.

## [Unreleased]

### Added

- Public open-source package: localhost-first setup, optional tunnel scripts,
  one-command start/stop/status management.
- Sanitised example config (no tokens, account IDs or personal URLs).
- Documentation set: setup, usage, management, tunnels, risk config, architecture
  and release plan.
- GitHub CI (backend tests + frontend build), issue templates and security policy.

### Changed

- Default bind stays `127.0.0.1`; remote access is opt-in via `scripts/tunnel*.bat`.
- Prebuilt React terminal shipped in `front-end/mt5-UI/dist` so Node is optional.

## [0.1.0] - 2026-12-03

### Added

- Manual signal ingest API, durable SQLite queue, lease-based worker, dead-letter
  handling and hash-chained audit trail.
- Composable risk engine with allow / reject / cap decisions.
- Official MetaTrader5 Python execution backend plus dry-run mode.
- React/PWA terminal: live account snapshot, chart trading, drawings, order
  modification and risk gates mirrored in the UI.
