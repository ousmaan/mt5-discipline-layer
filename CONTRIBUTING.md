# Contributing

Thanks for helping improve MT5 Discipline Layer.

## Development setup

```powershell
.\scripts\setup.bat
.\scripts\start.bat
python -m pytest
```

Frontend changes require Node 20+:

```powershell
cd front-end\mt5-UI
npm ci
npm run dev       # or npm run build to refresh the prebuilt dist/
```

The API serves `front-end/mt5-UI/dist` at `/`. If you change frontend source,
rebuild `dist` before testing through the API.

## Ground rules

- No account numbers, tokens, broker hostnames, personal URLs or real P&L in
  commits, issues, screenshots or tests.
- New risk rules need unit tests in `tests/` and a line in `docs/RISK-CONFIG.md`.
- Keep localhost as the default. Remote access is opt-in.
- Don't change the frontend risk constants without updating the backend rules
  and the docs — they must stay in sync.
- Run `python -m pytest` and `npm run build` before opening a PR.

## Commit / PR style

- Small, focused PRs. Describe *why*, not just *what*.
- Link issues. Add a before/after screenshot for UI changes.
- Update docs when behaviour changes.

## Reporting bugs

Use the bug template. Include OS, Python version, MT5 build, mode (live/dry_run),
and sanitised logs from `logs/signal-tunnel.log`.
