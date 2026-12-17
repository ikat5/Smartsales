# Sylhet SmartSales

Sales planning for cosmetics and personal-care companies in **Sylhet Division, Bangladesh**.
A company uploads its shops, products and weekly sales. The app answers six planning questions,
each in plain words, with the method and the source of every number:

| Analysis | The question it answers |
|---|---|
| **Demand forecast** | How many units will each product sell in each area over the next 8 weeks, with a likely range and the main reasons? |
| **Hotspots** | Where should each product sell best (down to union and ward), and where are we missing sales? |
| **Distribution** | Where to put warehouses, whether to rent or build, and the cheapest way from the factory to every upazila. |
| **Targets & salesmen** | A monthly target for every shop, how many salesmen and supervisors, and balanced territories. |
| **Weekly routes** | Each salesman's week: which areas on which day, in the best order, in normal season and monsoon. |
| **Shop stock & range** | How much each shop should keep, what will run out and when, what is too much, which products to add or drop. |

Every figure carries a source badge: `real` (your data or a vendor quote), `estimated` (a model or a public
proxy), `simulated` (the demo company) or `quote_needed` (a cost still waiting for a vendor quote).

## How it works

1. **Upload** products, shops and sales as CSV (templates in [`sample_csv/`](sample_csv)). Each file is
   checked first, and you see a quality report before anything is saved.
2. **Run the analysis.** One click runs all six engines on your data (1–4 minutes).
3. **Act, then update.** Once every 7 days (the admin can change the interval per company), upload what
   changed: the last week's sales and, if you have them, shop stock, new shops or products, salesmen and
   visits. Every result is recomputed.

Pick one product on any page and every page (forecast, hotspots, distribution, targets, routes, stock)
shows that product.

## Methods and data

- **Forecast:** one global LightGBM model (Tweedie) for regular sellers, Croston or ADIDA for slow sellers;
  calendar (Eid, Durga Puja, Pohela Boishakh), weather and area features; conformal P10–P90 ranges; reasons
  from SHAP values. Backtested on the last 8 weeks against SeasonalNaive and an 8-week moving average.
- **Hotspots:** area potential from population, age, income, students and weather on Uber H3 cells,
  checked against sales; Getis-Ord Gi* hot and cold spots.
- **Distribution:** a mixed-integer model (HiGHS, through SciPy) over the delivery options, a DCF for own vs
  rented warehouses, and a what-if for volume, fuel price and interest rate.
- **Targets:** empirical-Bayes shop potential; capacitated p-median territories balanced to ±10%.
- **Routes:** Google OR-Tools on the OpenStreetMap road graph; a monsoon network with flooded roads removed
  and boat legs added.
- **Stock:** periodic-review policy with safety stock from the forecast range; stock-out risk, overstock,
  shop-to-shop moves and range changes.
- **Public data:** OpenStreetMap, BBS Census 2022, HDX boundaries, Meta population density, NASA POWER
  weather, flood polygons and the Bangladesh holiday calendar. Details are on the app's *About the data* page.

## Tech stack

| Part | Stack |
|---|---|
| Backend | Python 3.12, FastAPI, SQLAlchemy, Alembic, a job queue and worker in PostgreSQL |
| Database | PostgreSQL with PostGIS and H3 (Neon) |
| Engines | pandas, LightGBM, SciPy (HiGHS), OR-Tools, esda |
| Frontend | Next.js 15, React 19, Tailwind CSS 4, MapLibre GL, Recharts |
| Tests | pytest (backend), Playwright (end to end) |

## Repository layout

```
backend/
  app/          FastAPI app: auth, uploads, jobs worker, admin, engine endpoints
  engines/      forecast, hotspots, distribution, targets, routes, inventory (pure modules)
  etl/          public-data loaders (boundaries, population, OSM, weather, floods, calendar, costs)
  simulator/    synthetic sales for the demo company
  alembic/      database migrations
  tests/        pytest suite
frontend/       Next.js app (homepage, sign-in, company and admin areas)
config/         YAML settings: engines, zones, products, costs, vendors, calendar
sample_csv/     upload templates and sample files
docker/         Redis and OSRM compose file (optional, untested)
reports/        acceptance reports and data summaries per build phase
PHASE_*_NOTES.md, PROGRESS_LOG.md   build notes and decision log
```

## Run it locally

**Needs:** Python 3.12, Node.js 20+, [`uv`](https://docs.astral.sh/uv/) and a PostgreSQL database with
PostGIS and H3 (a free [Neon](https://neon.tech) project works).

1. **Settings.** Copy `.env.example` to `.env` in the repo root. Fill in `DATABASE_URL` and `JWT_SECRET`
   (any long random string). The Kaggle keys are only needed for the optional benchmark.

2. **Backend and data.** The full public-data ETL takes about 25 minutes, once.
   ```bash
   cd backend
   uv venv -p 3.12 .venv && VIRTUAL_ENV=.venv uv pip install -r requirements.lock.txt
   .venv/bin/alembic upgrade head                # tables + PostGIS and H3 extensions
   .venv/bin/python -m etl.run_all               # public data (--from <step> resumes)
   .venv/bin/python -m simulator.run             # demo company with simulated sales
   .venv/bin/python -m engines.run roads         # road graph, once
   .venv/bin/python -m engines.run all --company demo
   ```

3. **Start the three processes**, each in its own terminal:
   ```bash
   cd backend && .venv/bin/uvicorn app.main:app --port 8000     # API
   cd backend && .venv/bin/python -m app.jobs                    # worker: uploads and analyses
   cd frontend && npm install && npm run dev                     # website on http://localhost:3000
   ```
   For a production build, use `npm run build && npm run start`. The website forwards `/api/*` to the API
   (`API_URL`, default `http://127.0.0.1:8000`).

4. **Accounts.** "Use demo company" on the sign-in page opens the read-only demo. To manage real companies,
   create an admin, then create companies and their users from the admin pages:
   ```bash
   cd backend
   SMARTSALES_PASSWORD='choose-a-strong-one' .venv/bin/python -m app.manage create-user you@example.com --role admin
   ```

## Tests

```bash
cd backend && .venv/bin/pytest -q            # needs DATABASE_URL
cd frontend && npx tsc --noEmit && npx eslint src
cd frontend && npx playwright test           # starts the servers if they are not running
```

`e2e/app.spec.ts` is the full journey (needs `E2E_ADMIN_EMAIL` and `E2E_ADMIN_PASSWORD`; it creates a company and
deletes it). `e2e/live.spec.ts` only reads: it signs in as a company that already has results and checks every page,
the product filter, the exports and the API. Point it at the deployed site with `E2E_BASE_URL`:

```bash
E2E_BASE_URL=https://smartsales-web.onrender.com E2E_EMAIL=... E2E_PASSWORD=... npx playwright test live
```

Analysis results and the road graph are also stored in the database (table `blobs`), so a host whose disk is wiped
on every deploy, like Render, still has them.

## Known limits

- The demo company's sales are **simulated** (see [`SIMULATOR_ASSUMPTIONS.md`](SIMULATOR_ASSUMPTIONS.md)).
  Accuracy on real company data is not proven yet.
- Several warehousing and 3PL costs are estimates marked `quote_needed` until vendors quote.
- Union and ward population is the census district total spread by population density (`estimated`).
- English only; place names show their Bangla form where the map data has one.
- The basemap uses OpenStreetMap tiles, so maps need internet.
- A full analysis needs about 600 MB of memory, more than a 512 MB host (Render free) has. There the API runs alone
  and loads uploads itself, and the analysis runs from a bigger machine pointed at the same database:

  ```bash
  # Render start command (API only, about 450 MB at most)
  MALLOC_ARENA_MAX=2 ARROW_DEFAULT_MEMORY_POOL=system API_THREADS=1 API_JOB_KINDS=load_upload \
    uvicorn app.main:app --host 0.0.0.0 --port $PORT
  # on your own computer, with the same DATABASE_URL: runs "Run analysis" and data updates
  cd backend && .venv/bin/python -m app.jobs --kinds engine_run
  ```

  Results, uploaded files and the road graph live in the database, so either machine can read them.

Maps and road data © OpenStreetMap contributors.
