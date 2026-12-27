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

**Live site:** https://smartsales-web.onrender.com (free Render plan: the first visit after a quiet spell takes
about a minute to wake up). The sample company **G-Squad Cosmetics Ltd** has every analysis ready; ask the owner
for its sign-in.

Every figure carries a source badge: `real` (your data or a vendor quote), `estimated` (a model or a public
proxy), `simulated` (the demo company) or `quote_needed` (a cost still waiting for a vendor quote).

## How it works

1. **Upload** products, shops and sales as CSV (templates in [`sample_csv/`](sample_csv)). Each file is
   checked first, and you see a quality report before anything is saved.
2. **Run the analysis.** One click runs all six engines on your data (1–4 minutes).
   **No sales yet?** Run it anyway: you get a demand index (100 = average week), hotspots and possible shop
   locations from weather, festivals, census and existing shops.
3. **Act, then update.** At any time (the admin can set a limit per company), upload what
   changed: the sales of the day (column `date`) or of the week (column `week_start`) and, if you have them, shop stock, new shops or products, salesmen and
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
- **Routes:** Google OR-Tools for the visit order. Normal-season roads come from OSRM when it is running, else
  from our OpenStreetMap road graph. The monsoon always uses the graph, with flooded roads removed and boats added.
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
mobile/         the Android app (Kotlin) for shops, dealers and salesmen: the website's pages, and location tracking for the salesman
docker/         Redis compose file (optional, untested)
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

   Optional: OSRM for normal-season travel times (needs Docker). Without it the road graph is used.
   ```bash
   .venv/bin/python -m etl.osrm build && .venv/bin/python -m etl.osrm serve    # stop with: -m etl.osrm stop
   ```
   Limits and details are in [`PHASE_4_NOTES.md`](PHASE_4_NOTES.md).

3. **Start the three processes**, each in its own terminal:
   ```bash
   cd backend && .venv/bin/uvicorn app.main:app --port 8000     # API
   cd backend && .venv/bin/python -m app.jobs                    # worker: uploads and analyses
   cd frontend && npm install && npm run dev                     # website on http://localhost:3000
   ```
   For a production build, use `npm run build && npm run start`. The website forwards `/api/*` to the API
   (`API_URL`, default `http://127.0.0.1:8000`).

4. **Accounts.** Create an admin, then create companies and their users from the admin pages (the simulated
   demo company is used by the tests and is never shown on the website):
   ```bash
   cd backend
   SMARTSALES_PASSWORD='choose-a-strong-one' .venv/bin/python -m app.manage create-user you@example.com --role admin
   ```

## The Android app

One app for shop owners, dealers and salesmen. Everyone signs in with a mobile number or email and sees the website's pages of their own role;
a new shop taps **New shop? Join**. Only the salesman has the bar with Start and Stop work and is ever tracked.

A phone browser stops sending the location when the screen is off; the app in `mobile/android/` does not. The salesman signs in with the
same mobile number and password, taps **Start work** within the start radius of today's market, and **Stop work** at the end.
The app sends the position about once a minute, keeps the points while there is no internet, and stops by itself when the market's office
time ends. Management sees the way on Field > Live map. The pages inside the app are the website's own.

```bash
cd mobile/android && echo "sdk.dir=$HOME/Android/Sdk" > local.properties        # Java 21 and Android SDK 36; Android 8 or newer on the phone
JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 ./gradlew testDebugUnitTest assembleRelease    # app/build/outputs/apk/release/app-release.apk
./gradlew assembleDebug -Pserver=http://localhost:3000                   # against a local website, after `adb reverse tcp:3000 tcp:3000`
```

To build the APK for the phones on Expo (install page with a QR code at expo.dev, project `salesgate-salesman`):

```bash
cd mobile && EAS_NO_VCS=1 npx eas-cli build --platform android --profile preview
```

This needs `mobile/salesgate.jks` and `mobile/credentials.json` (the signing key, not in git). Keep a safe copy: without it a new
version cannot be installed over the old one. Raise `versionCode` in `mobile/android/app/build.gradle` for each new version.

The server needs the matching version (`/field/sr/pings`), so deploy the website before handing out the app.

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

## Deploy (Render, free)

Two web services from this repo, in the region nearest the database, and the Neon database:

| Service | Root | Build | Start |
|---|---|---|---|
| API | `backend` | `pip install -r requirements.lock.txt` | see below |
| Website | `frontend` | `npm ci && npm run build` | `npx next start -p $PORT` |

- **API environment:** `DATABASE_URL`, `JWT_SECRET`, `SITE_COMPANY=<slug of the one company of this site>`, `PYTHON_VERSION=3.12.8`; health
  check `/health`. Without `SITE_COMPANY` shops cannot sign up. `FIREBASE_KEY` (the whole text of the Firebase service-account JSON, a secret)
  turns on push messages to the Android app; set it only here, so that no local server writes to real phones.
- **Website environment:** `NODE_VERSION=22`, `API_URL=<the API's URL>`. It is read at build time, so redeploy
  after a change.
- Run `alembic upgrade head` against the database once, from any machine.
- **Results on a wiped disk:** Render wipes the disk on every deploy. Analysis results, uploaded files and the
  road graph are therefore also stored in the database (table `blobs`, see `app/blobs.py`) and pulled back on
  first use. Load the road graph once from a machine that has the OSM file: `python -m engines.run roads`.
- **Memory:** the free plan has 512 MB. A full analysis needs about 600 MB, so the API runs alone and serves
  one request at a time (peak about 450 MB). It loads uploads on a thread of its own:
  ```bash
  MALLOC_ARENA_MAX=2 ARROW_DEFAULT_MEMORY_POOL=system API_THREADS=1 API_JOB_KINDS=load_upload \
    uvicorn app.main:app --host 0.0.0.0 --port $PORT
  ```
- **Analysis:** "Run analysis" and data updates run on any bigger machine with the same `DATABASE_URL`:
  ```bash
  cd backend && .venv/bin/python -m app.jobs --kinds engine_run
  ```
- **Check the deployed site:** `E2E_BASE_URL=<website URL> E2E_EMAIL=... E2E_PASSWORD=... npx playwright test live`
  (see [Tests](#tests)).

## Demo company (Kohinoor)

One command makes the company `kohinoor` with 1 management, 1 production, 2 dealer and 3 SR logins (dealers and SRs
sign in by phone), imports the client's price list through the A5 path and fills every lane with demo flows tagged
`simulated`. Opening stock stays `simulated` until the client's stock sheet arrives. A second run changes nothing.
Run these in order, from `backend/`, with `DATABASE_URL` and `JWT_SECRET` set:

```bash
.venv/bin/alembic upgrade head
SMARTSALES_PASSWORD='choose-a-strong-one' .venv/bin/python -m app.manage create-user you@example.com --role admin
.venv/bin/python -m simulator.erp.kohinoor --price-list "/path/to/12. Effective Ex.Fac.Price ( December - 2026 ).xls"
cd ../frontend && E2E_BASE_URL=https://smartsales-web.onrender.com E2E_EMAIL=management@kohinoor.demo E2E_PASSWORD=... npx playwright test live-erp
```

`live-erp` checks one flow per lane and the badges of the demo company; `live` (no suffix) is the older check of an analysed company and does not fit Kohinoor.
The bootstrap prints each new user's random password once, at the end (or set `SMARTSALES_DEMO_PASSWORD` to give
them all the same one). The price list is client data: pass its path, never commit or copy it into the repo. Without
`--price-list` the company gets only simulated products. The demo shops are copies of the public ones.

## Known limits

- The demo company's sales are **simulated** (see [`SIMULATOR_ASSUMPTIONS.md`](SIMULATOR_ASSUMPTIONS.md)).
  Accuracy on real company data is not proven yet.
- Travel times are estimates (OSRM car speeds or set speeds per road class), not measured in Sylhet.
- Several warehousing and 3PL costs are estimates marked `quote_needed` until vendors quote.
- Union and ward population is the census district total spread by population density (`estimated`).
- English only; place names show their Bangla form where the map data has one.
- The basemap uses OpenStreetMap tiles, so maps need internet.
- On the free Render plan, "Run analysis" and data updates wait until a worker runs on a bigger machine
  (see [Deploy](#deploy-render-free)). Pages load one request at a time there, so they are slower under load.

Maps and road data © OpenStreetMap contributors.
