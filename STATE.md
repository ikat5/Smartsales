# STATE — resume point

History lives in `PROGRESS_LOG.md` (append-only; this project's lab notebook) and superseded `STATE.md` snapshots in `docs/archive/STATE_history.md`. Plan: `docs/plan/MASTER_PLAN.md`. Agent rules: `AGENTS.md`.

## Phase (2026-12-21, after UI overhaul & local preview wrap-up)

- **`origin/main` head:** `4f8da9d` (*#129 visited route lines & coverage map*), Alembic head `0008` (`sales_daily`).
- **ERP epic:** F1–F4, A1–A8, B1–B8, C1–C6 merged and closed; only **Z1 `#31`** remains open (code half merged in `#65`; live Neon check + Kohinoor bootstrap remain).
- **UI overhaul (`#67`):** **all closed** (`#67`, `#68`–`#81`). PRs `#82`–`#84`, `#87`–`#96` merged cleanly; final `e623ef8` check passed `eslint --max-warnings 0`, `tsc --noEmit`, 32/32 Vitest (400/400 tests), `next build`, and 86/86 Playwright across 16 mocked/static specs (1 pre-existing `slop-scan.sh` hit in `frontend/src/lib/excelImport.ts:14`).
- **Post-UI feature PRs on `main`:** `#85`, `#86`, `#97`–`#102`, `#129`.
- **New Salesgate rework queue (`#103`–`#127`):** **25 issues open** (`#103` epic, `#104` `[SG-0]` with open PR `#128` in `smartsales-sg`, and `#105`–`#127` `[SG-1]`..`[SG-23]` labeled `neon`).
- **Live Neon DB (read-only check 2026-12-21):** already at Alembic `0008` (`sales_daily` present), `141` `engine_runs`, `15` companies (`g-squad`, `demo`, `al-saim-group-ltd`, `bhai-bhai-group-ltd`, etc.), `28` users (main admin `admin@sylhet-smartsales.local`).

## Running (detached — survives session clear)

All processes below have `SESS != shell_sess` (`start_new_session=True`, `PPID=4913`):

1. **Local FastAPI backend (`:8000` -> live Neon DB)** — PID `1724888`, `SESS=1724888`, cwd `/home/azmine/Desktop/hackathons/bracu_preli_main/smartsales-local/backend` (commit `e0950d3`, 1 commit behind `4f8da9d`).
   - Log: `/home/azmine/.gemini/antigravity-cli/brain/72aafafd-f74b-4e8f-80cb-685d83bd9eea/scratch/local_backend.log`
   - Health / attach (read-only): `curl -s http://127.0.0.1:8000/health` and `tail -f /home/azmine/.gemini/antigravity-cli/brain/72aafafd-f74b-4e8f-80cb-685d83bd9eea/scratch/local_backend.log`
2. **Local Next.js frontend (`:3000` -> `/api/*` proxy to `:8000`)** — PID `1710808`, `SESS=1710808`, cwd `/home/azmine/Desktop/hackathons/bracu_preli_main/smartsales-local/frontend` (static `next start` build of `e0950d3`).
   - Log: `/home/azmine/.gemini/antigravity-cli/brain/72aafafd-f74b-4e8f-80cb-685d83bd9eea/scratch/local_frontend.log`
   - Health / attach: `curl -s http://127.0.0.1:3000/api/health` and `tail -f /home/azmine/.gemini/antigravity-cli/brain/72aafafd-f74b-4e8f-80cb-685d83bd9eea/scratch/local_frontend.log`
   - Alive check: `ps -o pid,ppid,sess,etime,cmd -p 1724888,1710808`
   - **Do not restart or rebuild** while the user is inspecting `http://localhost:3000`. **Do not remove `smartsales-ui-3`** while PID `1710808` runs (`smartsales-local/frontend/node_modules` symlinks into `smartsales-ui-3/frontend/node_modules`). Stop both with `kill 1724888 1710808` when done.
3. **Local Postgres Docker container `ss-pg`** (`127.0.0.1:55432`) — contains `ss_local` (migrated `0008`, Kohinoor demo seeded with 5-role password `SmartSales2026!`) and `ss_z1`.
4. **Other-session servers (do not kill):** `next-server` PID `1196496` (`:3100`, `smartsales-erp`) and PID `1276026` (`:3199`, `smartsales-base`).

## Next

1. **Rotate live credentials (security):** rotate the Neon DB password and `JWT_SECRET` pasted in chat on 2026-12-21, then update Render env vars and gitignored `smartsales-local/.env`.
2. **Salesgate rework (`#103`):** review and merge open PR `#128` (`[SG-0]`, branch `sg/0-design-docs` in `smartsales-sg`), then start `[SG-1]` (`#105`) from the `neon` queue (`#105`–`#127`).
3. **Finish Z1 (`#31`):** Neon is already at `0008`; run `python -m simulator.erp.kohinoor --price-list "<kohinoor data>/12. Effective Ex.Fac.Price ( December - 2026 ).xls"` against Neon if Kohinoor should live there, verify `E2E_BASE_URL=https://smartsales-web.onrender.com ... npx playwright test live-erp`, then close `#31`.
4. **Refresh local preview (if user wants `#129`):** stop `1724888 1710808`, checkout `origin/main` in `smartsales-local`, rebuild with `NODE_OPTIONS=--dns-result-order=ipv4first npm run build`, and restart detached.
5. **Backlog hygiene:** re-run A8 scale check on a Neon branch (`/factory/sr-targets/report?group=person` was 2.5 s locally vs 2 s target), fix stale `live.spec.ts` (expects 9 dashboard boxes, shows 5), and make A3's test cleanup unconditional.

## Open (gates progress)

1. **CI secrets:** owner `ikat5` must add `NEON_API_KEY` and `NEON_PROJECT_ID` (gates F3 CI Neon branch runs).
2. **Neon dev branches:** `dev-lane-a/b/c` not created yet.
3. **Render live SHA:** `https://smartsales-web.onrender.com` was not pinged to confirm whether `e0950d3`/`4f8da9d` is deployed.
4. **Advisor confirmations:** plan section 2 defaults (radius 100 m, fence buffer 300 m, wastage 15 %, visit tolerance ±10 min, ping 60 s, return reasons), stock-in-cartons sheet (SRS Q14), and recording L95/L113–L125/L215–L217 (SRS Q15).

## Claims ledger

| Claim | Evidence | Status |
| --- | --- | --- |
| Plan covers all 96 SRS IDs, invents none | script diff SRS vs plan, 2026-12-20 | VERIFIED |
| Tickets cover every SRS ID except built / won't (+ NFR-04 on C1) | script diff over ticket texts | VERIFIED |
| FR-TGT-01 is not built (SRS said built) | `backend/engines/targets.py`: no per-SR target input | VERIFIED (code read) |
| FR-LOG-01..06, FR-HOT-01, FR-TGT-02, FR-RTE-01/02 built | engine module docstrings and routers read | VERIFIED (code read, not run) |
| Ready-issue query in `AGENTS.md` works | ran for all 3 labels | VERIFIED |
| ~~Live Neon branch is not migrated (0006, 0007)~~ | superseded 2026-12-21 by live read-only check below | RETRACTED (resolved) |
| Live Neon DB is at migration `0008` (`sales_daily` exists, 141 `engine_runs`, 15 companies) | read-only SQL via `app.db.get_engine()`, 2026-12-21 | VERIFIED (read-only) |
| All 13 UI overhaul PRs (`#82`–`#84`, `#87`–`#96`) pass lint/tsc/Vitest/build/mocked E2E on `main` | `e623ef8`: 0 lint/tsc errors, 400/400 Vitest, 86/86 Playwright (16 specs), 1 pre-existing slop hit | VERIFIED |
| Local preview (`:3000` + `:8000`) serves `e0950d3` against Neon | `/health` & `/api/health` HTTP 200; PIDs `1724888` & `1710808` detached | VERIFIED |
| Kohinoor bootstrap on `ss_local` (`0008` + 79-row price list) authenticates all 5 roles | HTTP 200 on `/api/auth/login` for admin, management, production, dealer, sr | VERIFIED (local scratch DB) |
| Full-stack `e2e/app.spec.ts` and backend pytest pass after UI-0..UI-12 + `#129` | not run in this session | NOT VERIFIED |
| Render live deployment serves `4f8da9d` | not pinged | NOT VERIFIED |

**Explicitly NOT claimed:** live full-stack `app.spec.ts` against PostgreSQL, Neon A8 latency targets, signing into real Neon user accounts, or visual pixel-review across all routes (superseded by `[SG-3]`/`[SG-23]`).

## Budget & worktrees

- No quota-bound jobs running; free Render (512 MB, 1 request at a time) remains the runtime ceiling.
- Kept worktrees: `smartsales-erp` (`azm1ne-claude`, `ui/2-primitives`, untouched), `smartsales-sg` (open PR `#128`), `smartsales-local` (running preview `:3000`/`:8000`), `smartsales-ui-3` (provides `node_modules` symlink for `smartsales-local`), `smartsales-base` (running `:3199`). Removed 9 merged clean worktrees (`smartsales-ui-4`..`12`).
- Not used / never commit: `bracu_preli_main/Smartsales` (unrelated Vite SPA), `bracu_preli_main/kohinoor data/` (client data), `smartsales-local/.env`.
