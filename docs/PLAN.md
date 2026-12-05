# Project plan — from private tool to public, usable project

This document is the working plan for making Signal//Tunnel safe and pleasant
for an average trader to install from GitHub. It covers what is done, what is
next, and the acceptance criteria for each phase.

## Principles

1. **Safe by default** — localhost bind, `dry_run` option, mandatory token.
2. **Zero ambiguity** — one documented happy path; alternatives clearly ranked.
3. **No secrets in git** — tokens, accounts, URLs, P&L never committed.
4. **Separation** — public copy never reuses the maintainer's personal tunnel,
   config, database or logs.
5. **Explain the risk** — risk gates are configurable and must be understood.

---

## Phase 0 — Sanitise & fork (DONE)

Goal: a clean repo with no personal data and no running services.

- [x] Copy source, tests and frontend without `node_modules`, `__pycache__`,
      `dist` build caches, personal DB/logs/config.
- [x] Prebuilt UI included so Node is optional.
- [x] Replace example token with placeholder; remove account IDs, personal
      URLs, prop-firm-specific comments from the example config.
- [x] Write new README, MIT license, security policy, contributing guide,
      changelog, code of conduct.
- [x] Add `.gitignore` for secrets, runtime state and build caches.
- [x] Add CI, issue templates and PR template.
- [x] Keep the personal tunnel/config/database in the private copy untouched.
- [x] Stop personal services before the weekend (API, worker, Funnel).

**Acceptance:** `grep` for token/account/hostname in the public copy returns
nothing; `git status` shows no runtime files.

## Phase 1 — One-command setup (DONE)

Goal: a trader with Python 3.11 and MT5 can start in under five minutes.

- [x] `scripts\setup.bat` → venv, dependencies, config copy, random token.
- [x] `scripts\start.bat` / `stop.bat` / `status.bat` with process matching that
      leaves unrelated Python programs alone.
- [x] Unix equivalents for API study/tests (MT5 execution remains Windows-only).
- [x] Prebuilt `dist` served at `/`; legacy UI at `/terminal`.
- [x] Setup guide with troubleshooting table.

**Acceptance:** fresh machine → `setup.bat`, `start.bat`, open localhost, see
live account data (or dry-run log).

## Phase 2 — Documentation that teaches (DONE)

Goal: average user understands setup, usage, management and risk without reading
source.

- [x] README quick start + architecture + command table.
- [x] `docs/SETUP.md`, `USAGE.md`, `MANAGEMENT.md`, `TUNNELS.md`,
      `RISK-CONFIG.md`, `ARCHITECTURE.md`, `PLAN.md`.
- [x] Security model documented before any tunnel instructions.

**Acceptance:** a first-time user can answer "how do I open it on my phone?"
and "what happens if the worker dies?" from docs alone.

## Phase 3 — Opt-in remote access (DONE)

Goal: localhost stays the default; remote is one explicit command.

- [x] `tunnel-on.bat` — private Tailscale Serve (recommended).
- [x] `tunnel-public.bat` — public Tailscale Funnel with typed confirmation.
- [x] `tunnel-cloudflare.bat` — ephemeral quick tunnel.
- [x] `tunnel-off.bat` removes tunnel config without touching the API.
- [x] Comparison table and hardening checklist.

**Acceptance:** after `setup.bat` and `start.bat`, nothing is listening publicly;
`funnel status` reports no config until the user opts in.

## Phase 4 — Verification & CI (NEXT)

Goal: prove the copy works independently and keep it working.

- [ ] `git init`, initial commit, verify `.gitignore` with `git status --ignored`.
- [ ] Secret scan of the whole tree (tokens, `.ts.net`, account numbers).
- [ ] Fresh-directory smoke: clone → `setup.bat` → `start.bat` → `status.bat`
      → `pytest` → UI loads → dry-run signal → audit verify.
- [ ] CI green on Windows (backend) and Ubuntu (frontend build).
- [ ] Confirm `npm run build` output matches the tracked `dist` hash or document
      that dist is refreshed on release.

**Acceptance:** a clean clone passes every check above with no manual edits
except filling in your own account rules.

## Phase 5 — Repository launch

Goal: publish safely.

- [ ] Choose repo name/visibility; add description, topics (`metatrader5`,
      `trading`, `risk-management`, `fastapi`, `react`, `prop-firm`).
- [ ] Add screenshots/GIF (sanitised: demo account or blurred numbers).
- [ ] Tag `v1.0.0`, write GitHub Release notes from `CHANGELOG.md`.
- [ ] Optional: publish Python package to PyPI (rename if name is taken).
- [ ] Add a short demo video or Loom showing phone → MT5.
- [ ] Announce in relevant communities without implying investment advice.

**Acceptance:** public repo has license, docs, CI badge and a release asset.

## Phase 6 — Community operations

Goal: reduce maintainer load and keep quality.

- [ ] Triage labels (`bug`, `enhancement`, `question`, `security`, `docs`).
- [ ] PR checklist enforced by CI + template.
- [ ] Discussion category for risk-rule examples (no real account data).
- [ ] Monthly dependency updates (`pip-review`, `npm audit`).
- [ ] Security advisories private; rotate tokens on suspected exposure.

**Acceptance:** issue response expectations documented; no secrets in public
threads.

## Roadmap (post-v1.0, indicative)

| Version | Theme | Ideas |
| --- | --- | --- |
| 1.1 | Setup polish | GUI config editor in the terminal, token rotation button, first-run wizard |
| 1.2 | Observability | Trade journal UI over the audit chain, rejection analytics, email/webhook alerts |
| 1.3 | Multi-account | Named account profiles, switch active MT5 terminal, per-account risk profiles |
| 1.4 | Risk depth | News calendar feed, consistency-rule tracking, trailing-drawdown mode |
| 2.0 | Packaging | One-file installer, optional Docker API/worker, signed Windows service |
| 2.x | Brokers | Adapter protocol beyond MT5 (e.g. cTrader), paper-trading backend |

Each roadmap item needs its own design note and tests; none should compromise
the localhost-first or no-secrets principles.

## Definition of done for any change

- Tests pass (`python -m pytest`), UI builds (`npm run build`).
- Docs updated in the same PR.
- No personal data introduced.
- Default behaviour unchanged unless explicitly documented.
- `dry_run` rehearsal recorded for risk/execution changes.

## Current state

Phase 0–3 complete. Phase 4 is the next work session: initialise git, run the
secret scan and a clean-clone smoke test, then publish.
