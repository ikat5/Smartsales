# STATE — orchestrator resume point (ERP upgrade)

For the main Claude session (label `azm1ne-claude`: orchestrator + foundation + lane C). Other agents: read `AGENTS.md`, not this file.
History lives in `PROGRESS_LOG.md` (append-only; this project's lab notebook). Plan: `docs/plan/MASTER_PLAN.md`.

## Phase (2026-12-20)

- Foundation F1-F4 and lane C (C1-C6) merged. Lane A: A1, A2, A5, A7 merged; A3 PR #43 waits on a seeder test fix; A4, A6, A8 and A3 remain. Lane B: B1, B8 merged; B2-B7 open.
- Local review database: docker container `ss-pg` (Postgres 17 + PostGIS + H3, port 55432, user postgres / password dev, scratch only). Baseline of failing tests with no ETL data: 30 (28 failed + 1 error + 1 more on older runs).
- Review script (scratchpad, not in repo): merge the PR into `main` locally, build a fresh database from the migrations, run the suite and diff failures against the baseline, then ruff, ESLint, tsc and Vitest.

## Running

Nothing from this session. Other agents work lane A and lane B.

## Next

1. Review and merge each new PR from other agents with the same method; send back any new failure with the exact trace.
2. Z1 (#31) release once the lane A and B tickets are closed: migrate the live Neon branch to the head, load the Kohinoor demo company, live check. Needs the live database access and the owner's CI secrets.
3. Fix `e2e/shell.spec.ts` for the SR location gate (grant geolocation in the test context).

## Open (gates progress)

0. **Live Neon branch is not migrated to 0006** (no access from this session): run `alembic upgrade head` there; until then "delete all my data" fails live.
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
