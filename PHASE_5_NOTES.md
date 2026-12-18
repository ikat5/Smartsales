# Phase 5 notes: frontend

**Built:** a Next.js 15 app in `frontend/` with sign-in ("Use demo company") and 8 pages: Company & products, Demand forecast, Hotspots, Distribution, Targets & salesmen, Route planner, Data upload, About the data. Every number carries a source badge (`data-tag`) with a tooltip naming the source and the date. The demo company shows a permanent "simulated" banner and is read-only.

**Run it**
1. `cd backend && .venv/bin/uvicorn app.main:app --port 8000`
2. `cd backend && .venv/bin/python -m app.jobs` (needed for Save-and-rerun, Rerun all and upload loads)
3. `cd frontend && npm run build && npm run start`, then open http://localhost:3000
4. Tests: `npx playwright test` (starts the servers itself when they are not already running)

**Backend additions:**
- `GET /geo/units` serves simplified boundaries, cached to a file per reference version.
- `POST /engines/hotspots/preview` recomputes potential from edited weights without saving.
- `GET /engines/routes` with territory, week and day returns the optimised legs, the baseline legs (same shops, nearest-next) and the dropped visits. It returns 404 when no route matches.
- The user/company lookup is cached for 30 s (`AUTH_CACHE_SECONDS`), because each Neon round trip costs 0.3–0.7 s.
- `/about-data` now includes the simulator assumptions.

**Checks:**
- Backend: 87 pytest passed, ruff clean.
- Frontend: tsc, eslint and the build are clean; npm audit finds 0 vulnerabilities.
- Playwright: 7 tests passed, on desktop 1366 px and mobile 390 px. They check that each page opens from the in-app cache in under 2 s, shows badges, has no horizontal overflow and logs no console errors. They also cover the tooltip, the monsoon toggle, the SFA CSV export, the what-if and the read-only upload.

**Known limits (honest):**
- The forecast horizon is 8 weeks (56 days), per engine spec 6.1, not the "60-day" in the Phase 5 text. The chart says so.
- "Opens in under 2 s" holds for repeat visits in the same tab (in-memory cache). The first visit to a page after sign-in can take up to ~2 s on the demo (Neon latency). A full browser reload empties the cache.
- Bangla labels are not done; English only. Place names show their Bangla form where the map data has one.
- Route and distribution lines follow the roads since 2026-12-18. Results from before that date still show straight lines until the analysis runs again.
- Changed user roles take effect within 30 s, not instantly.
- The basemap is OpenStreetMap raster tiles, so it needs internet.
- MapLibre's worker is copied to `public/` by `npm run worker`, which runs automatically before dev and build.
- Upload, rerun-all and delete-data were exercised only as far as the read-only demo allows. The full upload→confirm→rerun flow in the browser was not run with a writable company (the backend tests cover the API).

**Dependencies (pinned exact):** next 15.5.29, react 19.1.0, maplibre-gl 6.22.0, recharts 3.11.3, h3-js 4.5.0 (Apache-2.0), @playwright/test 1.66.0, tailwindcss 4.3.5, typescript 5.9.3, eslint 9.39.5; postcss overridden to 8.5.35. No new Python dependencies.
