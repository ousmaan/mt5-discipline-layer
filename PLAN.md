# Master Plan — MT5 Discipline Layer

## Purpose

This plan defines the end-to-end work needed to reach a **v1.0.0 public release**
where a trader with Python 3.11+ and MetaTrader 5 can install, set up, and use the
system from scratch — zero secrets, zero ambiguity, localhost-first by default.

The plan is written for the maintainer (you) and follows the acceptance criteria
already defined in `docs/PLAN.md`. Each phase has a "Done" checklist.

---

## ✅ Phase 0 — Sanitise & fork (DONE)

- [x] Copy source, tests and frontend without `node_modules`, `__pycache__`,
      `dist` build caches, personal DB/logs/config.
- [x] Prebuilt UI included so Node is optional for end users.
- [x] Replace example token with placeholder; remove account IDs, personal
      URLs, prop-firm-specific comments from the example config.
- [x] Write new README, MIT license, SECURITY.md, CONTRIBUTING.md, CODE_OF_CONDUCT.md,
      CHANGELOG.md, LICENSE (MIT).
- [x] Add `.gitignore` for secrets, runtime state and build caches.
- [x] Add GitHub scaffolding: `.github/workflows/tests.yml`, issue/PR templates.
- [x] Keep the personal tunnel/config/database in the private copy untouched.
- [x] Stop personal services before the weekend (API, worker, Funnel).

**Acceptance:** `grep` for token/account/hostname in the public copy returns
nothing; `git status` shows no runtime files.

---

## 📦 Phase 1 — One-command setup (DONE)

- [x] `scripts/setup.bat` → venv, dependencies, config copy, random token.
- [x] `scripts/start.bat` / `stop.bat` / `status.bat` with process matching that
      leaves unrelated Python programs alone.
- [x] Unix equivalents for API study/tests (MT5 execution remains Windows-only).
- [x] Prebuilt `dist` served at `/`; legacy UI at `/terminal`.
- [x] Setup guide with troubleshooting table.

**Acceptance:** Fresh machine → `setup.bat`, `start.bat`, open localhost,
see live account data (or dry-run log).

---

## 📚 Phase 2 — Documentation that teaches (DONE)

- [x] README quick start + architecture + command table.
- [x] `docs/SETUP.md`, `USAGE.md`, `MANAGEMENT.md`, `TUNNELS.md`,
      `RISK-CONFIG.md`, `ARCHITECTURE.md`, `PLAN.md`.
- [x] Security model documented before any tunnel instructions.

**Acceptance:** A first-time user can answer "how do I open it on my phone?"
and "what happens if the worker dies?" from docs alone.

---

## 🔐 Phase 3 — Opt-in remote access (DONE)

- [x] `tunnel-on.bat` — private Tailscale Serve (recommended).
- [x] `tunnel-public.bat` — public Tailscale Funnel with typed confirmation.
- [x] `tunnel-cloudflare.bat` — ephemeral quick tunnel.
- [x] `tunnel-off.bat` removes tunnel config without touching the API.
- [x] Comparison table and hardening checklist.

**Acceptance:** After `setup.bat` and `start.bat`, nothing is listening publicly;
`funnel status` reports no config until the user opts in.

---

## ✅ Phase 4 — Verification & CI (NEXT)

**Goal:** Prove the copy works independently and keep it working.

- [ ] Secret scan of the whole tree (tokens, `.ts.net`, account numbers).
- [ ] Fresh-directory smoke: clone → `setup.bat` → `start.bat` → `status.bat`
      → `pytest` → UI loads → dry-run signal → audit verify.
- [ ] CI green on Windows (backend) and Ubuntu (frontend build).
- [ ] Confirm `npm run build` output matches the tracked `dist` hash or document
      that dist is refreshed on release.

**Acceptance:** A clean clone passes every check above with no manual edits
except filling in your own account rules.

---

## 🚀 Phase 5 — Repository launch

**Goal:** Publish safely to GitHub.

- [ ] Choose repo name/visibility; add description, topics (`metatrader5`,
      `trading`, `risk-management`, `fastapi`, `react`, `prop-firm`).
- [ ] Add screenshots/GIF (sanitised: demo account or blurred numbers).
- [ ] Tag `v0.1.0` (or `v1.0.0`), write GitHub Release notes from
      `CHANGELOG.md`.
- [ ] Optional: publish Python package to PyPI (rename if name is taken).
- [ ] Add a short demo video or Loom showing phone → MT5.
- [ ] Announce in relevant communities without implying investment advice.

**Acceptance:** Public repo has license, docs, CI badge and a release asset.

---

## 👥 Phase 6 — Community operations

**Goal:** Reduce maintainer load and keep quality.

- [ ] Triage labels (`bug`, `enhancement`, `question`, `security`, `docs`).
- [ ] PR checklist enforced by CI + template.
- [ ] Discussion category for risk-rule examples (no real account data).
- [ ] Monthly dependency updates (`pip-review`, `npm audit`).
- [ ] Security advisories private; rotate tokens on suspected exposure.

**Acceptance:** Issue response expectations documented; no secrets in public
threads.

---

## 🛤️ Roadmap (post-v1.0, indicative)

| Version | Theme | Ideas |
| --- | --- | --- |
| **1.1** | Setup polish | GUI config editor in the terminal, token rotation button, first-run wizard |
| **1.2** | Observability | Trade journal UI over the audit chain, rejection analytics, email/webhook alerts |
| **1.3** | Multi-account | Named account profiles, switch active MT5 terminal, per-account risk profiles |
| **1.4** | Risk depth | News calendar feed, consistency-rule tracking, trailing-drawdown mode |
| **2.0** | Packaging | One-file installer, optional Docker API/worker, signed Windows service |
| **2.x** | Brokers | Adapter protocol beyond MT5 (e.g. cTrader), paper-trading backend |

Each roadmap item needs its own design note and tests; none should compromise
the localhost-first or no-secrets principles.

---

## Definition of done for any change

- Tests pass (`python -m pytest`), UI builds (`npm run build`).
- Docs updated in the same PR.
- No personal data introduced.
- Default behaviour unchanged unless explicitly documented.
- `dry_run` rehearsal recorded for risk/execution changes.

---

## Current state

Phase 0–3 complete. **Phase 4 (verification & CI) is the next work session**:
initialise git, run the secret scan and a clean-clone smoke test, then publish.
After Phase 5 (repository launch), the project will be at v1.0.0 and ready
for public consumption.