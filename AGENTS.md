# Agent guide

Start here. This repo is being upgraded from a sales-planning tool to an FMCG ERP.
Requirements: `docs/srs/SRS.md`. Design, decisions and file ownership: `docs/plan/MASTER_PLAN.md`.

## Your work queue is a label

| Label | Agent | Tickets |
| --- | --- | --- |
| `neon` | Antigravity (Gemini + Neon agent) | Lane A: factory and data (A1–A8); **Salesgate frontend rework SG-1 to SG-23**: read `docs/design/SALESGATE.md` first, branch `sg/<n>-<slug>`, PR title `[SG-<n>] …`; the project owner merges |
| `ikat5-claude` | ikat5's Claude agent | Lane B: trade (B1–B8) |
| `azm1ne-claude` | Main Claude session (also the orchestrator: reviews and merges every PR) | Foundation F1–F4, lane C (C1–C6), release Z1 |

When you are told **"implement the `<label>` issues"**, loop:

1. **Find ready work.** An issue is ready when it is open, has your label, has no assignee, and all its blockers are closed:
   ```bash
   L=<label>; R=ikat5/Smartsales
   for n in $(gh issue list -R $R --label "$L" --state open --search "no:assignee" --json number --jq '.[].number' | sort -n); do
     b=$(gh api repos/$R/issues/$n --jq .issue_dependencies_summary.blocked_by)
     if [ "$b" = 0 ]; then echo "#$n ready"; else echo "#$n waits on $b open blocker(s)"; fi
   done
   ```
   Take the **lowest** ready number (issues were created in dependency order). If nothing is ready, stop and report which open issues block yours.
2. **Claim it:** `gh issue edit <n> -R ikat5/Smartsales --add-assignee @me`, then read it: `gh issue view <n> -R ikat5/Smartsales --json number,title,body,labels,comments`.
3. **Read** the plan section the issue names, plan section 5 (rules for every PR), and the existing code it touches.
4. **Branch** from fresh `main`: `git switch main && git pull && git switch -c lane-<a|b|c|f>/<ticket>-<slug>` (example `lane-a/A1-production-entry`).
5. **Build it test-first** (see Engineering practices). Run the full checks locally.
6. **Open the PR:** title `[<ticket>] <title>`, add your label to the PR, body from the template below. Then go back to step 1. When the orchestrator asks for changes, fix them on the same branch before taking new work.

Never merge a PR yourself; the orchestrator merges. Never take an issue with another agent's label.

## Engineering practices (every PR)

1. **Tests first.** Turn each acceptance criterion and each line of the issue's "Unit tests" list into a failing test, then write the code (red, green, refactor).
2. **Unit tests for all logic.** Keep calculations and rules in pure functions with no database or HTTP, like the existing `backend/engines/` modules, and unit-test them. Always cover edge cases: empty input, zero, negative or missing values, exact boundaries (radius, start time, tolerance, threshold), duplicate rows, and messy upload text.
3. **Integration tests for every endpoint:** success, validation error (422), not signed in (401), wrong role (403), and another company's rows invisible (tenancy, NFR-01).
4. **Frontend:** put logic in `frontend/src/lib/` and unit-test it with Vitest; keep components thin. One Playwright smoke test per new page group, in your lane's own spec file.
5. **Coverage:** new logic ≥ 80 % line coverage (pytest-cov / Vitest); report the number in the PR.
6. **Lint, format, types clean:** backend `ruff check .`; frontend `npm run lint` and `npm run typecheck`. Zero warnings.
7. **Validate at the trust boundary:** a Pydantic model for every request body; uploads go through the quality report. The server decides `company_id`, role, prices and event times (check-in, visit, ping receive time); never trust the client for them.
8. **Errors:** no bare `except`; error messages tell the user what to fix; no silent fallback that hides lost or wrong data.
9. **Security and privacy:** parameterised SQL only; role and company checks in the backend, not only hidden in the UI; location stored only during working hours; no secrets, no `.env`, no client files (`kohinoor data/`) in git. This repo is public.
10. **Deterministic:** fixed random seeds in seeders and tests; inject "now" and "today" so no test depends on the clock.
11. **Small, reviewable PRs:** one ticket per PR; aim under about 400 changed lines excluding tests, fixtures and lockfiles. If a ticket is bigger, say so on the issue and the orchestrator splits it.
12. **Commits:** small, each one passing tests; message = one short sentence like the existing history.
13. **Docs:** new domain terms go in `GLOSSARY.md`. A design change from the plan needs the orchestrator's OK on the issue and a plan edit in the same PR.

## Rules from the plan (section 5)

- Edit only the files your lane owns (plan 5.1). `models.py`, Alembic migrations, `main.py`, `uploads.py`, `Shell.tsx` nav, `config/erp.yaml`, `PROGRESS_LOG.md` and `README.md` have one owner each.
- Migrations: additive only (new tables, nullable columns, indexes), exactly one Alembic head. Rebase on `main` and set `down_revision` to the current head before review.
- Databases: work on your own Neon branch made from main (`dev-lane-a`, `dev-lane-b`, `dev-lane-c`), never the live main branch. Put its URL in your local `.env` as `DATABASE_URL`.
- Every number carries a `source_tag` (`real`, `estimated`, `simulated`, ...) and shows the source badge; demo data is `simulated`.
- Every new page has loading and error states and works at 360 px.
- Your lane's demo seeder fills your new tables for the demo company.

Where your code plugs in (F3 made the slots, so you never edit the shared files):

- **Endpoints:** add routes to `backend/app/routers/<factory|trade|field>.py`; logic goes in `backend/app/<lane>/`.
- **Upload kinds:** call `app.uploads.register(...)` in `backend/app/<lane>/uploads.py`. Template, checks, worker and weekly update then know the kind.
- **Pages and menu:** the pages exist under `frontend/src/app/`; the menu of every role is `frontend/src/lib/nav.ts` (owner F3).

## Rules from the master prompt that still hold

- **No hardcoded answers.** Places, winners, rankings and savings are computed; no place names in engine code (a test checks).
- **One pipeline.** Simulated and uploaded data use the same tables and code; only the `source_tag` differs.
- **Config, not code.** Costs, thresholds and assumptions live in `config/*.yaml`, each with `value`, `unit`, `source`, `as_of`, `tag`.
- **Engine runs are stored** with inputs, parameters, code version and outputs.
- **Licences.** A new public dataset gets its attribution in `config/data_sources.yaml`.

## Commands

```bash
# backend (Python 3.12)
cd backend && uv venv -p 3.12 .venv && VIRTUAL_ENV=.venv uv pip install -r requirements-dev.txt
.venv/bin/ruff check .
.venv/bin/alembic upgrade head        # on YOUR Neon branch
.venv/bin/pytest -q                   # needs DATABASE_URL with the ETL reference data
.venv/bin/pytest -q tests/test_trade_dealers.py --cov=app.trade --cov-report=term-missing   # coverage of your own code
# frontend (Node 22)
cd frontend && npm ci && npm run lint && npm run typecheck && npm test -- --coverage && npm run build
npx playwright test                   # starts the servers if they are not running
```

CI (`.github/workflows/ci.yml`) runs all of this on every PR, on a temporary Neon branch that it deletes afterwards.

## PR template

```markdown
Closes #<issue>

SRS IDs: <list from the issue>

## Summary
<diagram, diff-sketch or tree of what changed>

## Evidence
- **Tests:** <pytest / Vitest summary: passed counts>, coverage of new logic <n> %
- **Before:** <screenshot / output / failing test>
  **After:** <screenshot / output / passing test>

## Merge Danger
**Door:** <one-way or two-way>
**Blast Radius:** <one word>
**Migration:** <none, or the revision id; additive only>
```

## Agent skills

### Issue tracker

Issues live in GitHub Issues on `ikat5/Smartsales`, with native blocking links. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the root. See `docs/agents/domain.md`.
