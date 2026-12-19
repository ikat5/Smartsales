# STATE — orchestrator resume point (ERP upgrade)

For the main Claude session (label `azm1ne-claude`: orchestrator + foundation + lane C). Other agents: read `AGENTS.md`, not this file.
History lives in `PROGRESS_LOG.md` (append-only; this project's lab notebook). Plan: `docs/plan/MASTER_PLAN.md`.

## Phase (2026-12-20)

- Planning done: SRS reviewed, plan merged (PR #4), agent work queues and practices merged (PR #32).
- Tickets: 27 open issues #5–#31, 0 closed, 0 PRs in flight. Code changes: none yet.
- Ready now: only **#5 F1** (everything else is blocked by F1–F3 through native blocked-by links).

## Running

Nothing. No background jobs, no open PRs.

## Next

1. **Implement F1 (#5)**: claim it (`gh issue edit 5 --add-assignee @me`), branch `lane-f/F1-erp-schema` from `main`, migration `0006` + models + `config/erp.yaml` + generic tenancy test, test-first (issue's "Unit tests" list). Needs a `DATABASE_URL` for a Neon dev branch (ask the user; see Open 2).
2. Then F2 (#6) and F3 (#7) (both only need F1), then F4 (#8). F3 adds Vitest, ruff, pytest-cov and CI.
3. Own PRs: run a fresh-context review (mattpocock `code-review`) and wait for green CI before merging. Other agents' PRs: review against the issue + `AGENTS.md` engineering practices, migrate live Neon **before** merging any PR with a migration, squash-merge, append a `PROGRESS_LOG.md` entry.
4. After F1–F4: lane C (C1 #13 → C2 #22 → C3 #25 / C4 #26 → C5 #28 / C6 #29), then Z1 #31.

Find my ready work: the loop in `AGENTS.md` with `L=azm1ne-claude`.

## Open (gates progress)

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
