# System audit (AUD-001, AUD-005)

Commit `636100e`, checked on 2026-12-27. No product code was changed.

## Parts

| Part | Folder | Built with | Starts at | Build or start | Runs on |
|---|---|---|---|---|---|
| Website | `frontend/` | Next.js 15, React 19 | `src/app/` | `npm run build` | Render |
| API | `backend/app/` | FastAPI, Python 3.12 | `app/main.py` | `uvicorn app.main:app` | Render |
| Analyses | `backend/engines/` | pandas, OR-Tools | `engines/run.py` | `python -m engines.run all --company <slug>` | Laptop worker |
| Worker | `backend/app/jobs.py` | Postgres job table | `app/jobs.py` | `python -m app.jobs --kinds engine_run` | Laptop |
| Public data loading | `backend/etl/` | Python | `etl/run_all.py` | `python -m etl.run_all` | Laptop |
| Road times | `docker/` | OSRM in Docker | `etl/osrm.py` | `python -m etl.osrm serve` | Laptop, optional |
| Android app | `mobile/android/` | Kotlin, shows the website and sends GPS | `MainActivity.kt` | `./gradlew assembleDebug` | APK built on Expo |
| Database | `backend/alembic/` | Postgres 18, PostGIS, H3 | revision `0008` | `alembic upgrade head` | Neon |

There is one repository. `main` is pushed to `ikat5/Smartsales`, and Render redeploys from it. The second remote, `ikat5/sylhet-smart-sales`, holds the same `main`.

## Running state on 2026-12-27

- The live site answers. The first visit after a quiet spell took 50 seconds.
- The worker and OSRM are off, so "Run analysis" waits on the live site until the worker is started.

## Baseline

Backend tests ran on the Neon test branch, not on the live database.

| Check | Command | Result |
|---|---|---|
| Backend lint | `ruff check .` | Passed |
| Backend tests | `pytest -q`, in three groups at the same time | 1,028 passed, 4 failed, 25 errors, 1 skipped (about 30 minutes) |
| Website lint and types | `npm run lint`, `npm run typecheck` | Passed |
| Website unit tests | `npm test` | 551 passed |
| Website build | `npm run build` | Passed |
| Browser tests without a login | `npx playwright test` | 262 passed, 3 skipped |
| Android unit tests | `./gradlew testDebugUnitTest` | 4 passed |
| Android build | `./gradlew assembleDebug` | Passed |

Not run: browser tests that need a login on the live site, and the app on a real phone. No screenshots were kept.

## Failures that existed before this work

| Tests | Cause | Alone |
|---|---|---|
| 3 failures and all 25 errors, in `test_tenancy`, `test_field_markets_api`, `test_trade_delivery`, `test_trade_inbox`, `test_trade_reports`, `test_trade_reports_b6`, `test_starter`, `test_trade_cash`, `test_trade_liftings` | Test files share one throwaway company, and rows left by one file disturb the next | All pass |
| `test_trade_dealer_map::test_dealer_map_live_db_isolation_and_route_order` | It expects straight lines, which the app draws only when the road graph file is missing. This laptop has the file | Fails |

None of these is a fault in the product. Both belong to QA-001.

## Blocker

The backend job in CI stops at "Neon settings are present". The repository needs the secret `NEON_API_KEY` and the variable `NEON_PROJECT_ID`.
