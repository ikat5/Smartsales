# STATE — orchestrator resume point (ERP upgrade)

For the main Claude session (label `azm1ne-claude`: orchestrator + foundation + lane C). Other agents: read `AGENTS.md`, not this file.
History lives in `PROGRESS_LOG.md` (append-only; this project's lab notebook). Plan: `docs/plan/MASTER_PLAN.md`.

## Phase (2026-12-20, end of session)

- Every ticket except Z1 (#31) is merged and closed: F1-F4, A1-A8, B1-B8, C1-C6. `main` Alembic head is 0007. Z1's code half is merged (#65, `python -m simulator.erp.kohinoor`); its live steps are not done.
- Local review database: docker container `ss-pg` (Postgres 17 + PostGIS + H3, port 55432, user postgres / password dev, scratch only). Baseline with no ETL data: 28 failed + 1 error; `main` has 914 passed.
- Review script (scratchpad, not in repo): merge the PR into `main` locally, build a fresh database from the migrations, run the suite and diff failures against the baseline, then ruff, ESLint, tsc and Vitest.
- Verified live: the Render API already serves the new routes (inbox, field markets, liftings in its OpenAPI), so `main` auto-deploys. Not verified: whether the live database has the tables (no login or `DATABASE_URL`).

## Running

Nothing. No background process belongs to this session. Git stash `WIP F2` is stale (F2 merged by Gemini); safe to drop.

## Next

1. Z1 live (#31), in order, with the live `DATABASE_URL`: `cd backend && alembic upgrade head`; `python -m app.manage create-user <email> --role admin`; `python -m simulator.erp.kohinoor --price-list "<kohinoor data>/12. Effective Ex.Fac.Price ( December - 2026 ).xls"` (prints each demo password once); `E2E_BASE_URL=https://smartsales-web.onrender.com E2E_EMAIL=management@kohinoor.demo E2E_PASSWORD=... npx playwright test live-erp` in `frontend/`. Then PROGRESS_LOG entry and close #31.
2. Re-run the A8 scale check on a Neon branch (`reports/erp_scale.md` timings are local); `/factory/sr-targets/report?group=person` is 2.5 s against a 2 s target.
3. Look at the lane B and C pages in a real browser and on a phone at 360 px (only Playwright and unit tests so far), including the print view.
4. Fix stale `live.spec.ts` (expects 9 dashboard boxes, shows 5) and make A3's test cleanup unconditional.

## Open (gates progress)

0. **Live Neon branch is not migrated (0006, 0007)** (no access from this session). Until then "delete all my data" fails live and the new pages have no tables.
1. **CI secrets**: owner ikat5 must add secret `NEON_API_KEY` and variable `NEON_PROJECT_ID` (user's account has write, not admin). Gates F3's acceptance.
2. **Neon dev branches** `dev-lane-a/b/c` from main, connection strings to each agent. Not created. Gates all testing.
3. **Advisor confirmations**: the interpreted numbers in plan section 2 (radius 100 m, fence buffer 300 m, wastage 15 %, visit tolerance ±10 min, ping 60 s, return reasons).
4. Advisor's stock-in-cartons sheet (SRS open Q14) not received; until then opening stock is `simulated`.
5. Re-listen to recording L95, L113–L125, L215–L217 (SRS open Q15): person task.

## Claims ledger

| Claim | Evidence | Status |
| --- | --- | --- |
| Plan covers all 96 SRS IDs, invents none | script diff SRS vs plan, 2026-12-20 | VERIFIED |
| Tickets cover every SRS ID except built / won't (+ NFR-04 on C1) | script diff over ticket texts | VERIFIED |
| FR-TGT-01 is not built (SRS said built) | `backend/engines/targets.py`: no per-SR target input | VERIFIED (code read) |
| FR-LOG-01..06, FR-HOT-01, FR-TGT-02, FR-RTE-01/02 built | engine module docstrings and routers read | VERIFIED (code read, not run) |
| Ready-issue query in AGENTS.md works | ran for all 3 labels: only #5 ready | VERIFIED |
| Existing pytest suite passes on `main` | not run (no DATABASE_URL) | NOT VERIFIED |
| Gemini CLI follows `@./AGENTS.md` in GEMINI.md | not tested | NOT VERIFIED |

## Budget

No quota-bound jobs. Free Render (512 MB, one request at a time) limits live GPS load; see plan section 11.

## Not used

`bracu_preli_main/Smartsales` (Vite SPA, unrelated git history) and `bracu_preli_main/kohinoor data/` (client files; never commit, repo is public).
