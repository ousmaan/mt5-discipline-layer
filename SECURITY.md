# Security policy

## Supported versions

Only the latest tagged release receives fixes.

## Reporting a vulnerability

Open a private security advisory on GitHub (do **not** file a public issue).
Include reproduction steps, affected version, and impact. You should get an
acknowledgement within 7 days.

## Security model (read before exposing the app)

- The shared `ingest_token` is the **only** authentication. Anyone holding it
  can place orders on the connected MT5 account. Treat it like a password.
- The default API bind is `127.0.0.1` — nothing is reachable from another device.
- The quick-start URL `http://127.0.0.1:8787/?token=...` is for your own device.
  The token is scrubbed from the address bar after load, but it is stored in
  that browser's local storage.
- Prefer a **private Tailscale Serve** URL over a public Funnel. If you enable
  public Funnel, generate a long random token and rotate it regularly.
- Never commit `config/config.yaml`, `.env`, `data/`, `logs/`, or a tokenised URL.
- `dry_run` mode runs every read and the full risk engine but sends no orders.
  Use it for first-time setup and after every config change.
- The risk engine is a guardrail, not a guarantee. The broker/FundedNext rules
  remain authoritative. Start small.

## Secrets in this repository

None. Example tokens are placeholders. Runtime state is gitignored.
