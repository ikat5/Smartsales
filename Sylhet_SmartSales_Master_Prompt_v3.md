# Sylhet SmartSales: Master Build Prompt (v3)

Paste this into your AI coding agent. Build **one phase per session**. Do not start the next phase until the current phase's acceptance checks pass. At the start of each session, paste sections 0–6 plus the one phase you are building.

---

## 0. Role, goal and rules

You are a senior full-stack engineer and data scientist. Build **Sylhet SmartSales** (website name), a web-only demo for Bangladeshi cosmetics and personal-care companies, covering Sylhet Division down to **union and ward level**: 4 districts, 41 upazilas, all unions (rural), all pourashava wards, the 42 Sylhet City Corporation (SCC) wards, and 60+ named localities. Wherever this prompt says "Sylhet BeautyOps AI", use the name Sylhet SmartSales.

**Business goal:** impress companies with a working platform built on public data and simulated sales, so they share real sales data for a paid pilot. When they upload their data, the same pipeline runs on it.

**Hard rules:**

1. **Source tags.** Every number in the UI and API carries a tag: `real`, `estimated`, `simulated`, `quote_needed` or `benchmark`. Show it as a small badge with a tooltip naming the source and date.
2. **No hardcoded answers.** Hotspot places, winning distribution options, salesman counts and savings are always computed. Never write expected place names or winners into model logic.
3. **One pipeline.** Demo (simulated) data and uploaded company data use the same code; only the data source changes.
4. **Reproducible.** Fixed random seeds in config. Every engine run stores inputs, parameters, code version and outputs.
5. **Config, not code.** Costs, products, calendar, simulator settings and hotspot weights live in `config/*.yaml`. Every value has `value`, `unit`, `source`, `as_of` and `tag`.
6. **Data separation.** Every company-owned row has `company_id`; every query filters by it; tests prove company A cannot read company B.
7. **Secrets in `.env` only:** `DATABASE_URL` (Neon), `KAGGLE_USERNAME`, `KAGGLE_KEY`, `JWT_SECRET`. Never commit `.env`; provide `.env.example`.
8. **Licences.** Record attribution for every dataset; show them on an "About the data" page.
9. Each phase ends with passing tests, `PHASE_N_NOTES.md`, an updated `PROGRESS_LOG.md` and pinned dependency versions.
10. **Progress log (mandatory).** Keep `PROGRESS_LOG.md` in the repo root, append-only. Add an entry (a) when a phase starts, (b) after every major step (each ETL script, each engine, each page), (c) whenever a test fails or a decision changes, and (d) when the phase ends. Each entry: date and time, phase, what was done, files created or changed, test results (pass/fail counts), problems found, decisions made, and the next step. Never rewrite old entries. If a session stops halfway, the last entry must say exactly where to resume. Also save command output of acceptance checks to `reports/phase_N_acceptance.txt`.

### Handover files (what each is for)

- `PHASE_N_NOTES.md`: a short summary written once at the end of phase N. It lists what was built, important files and commands, database tables added, how to run the tests, known gaps and what the next phase needs. The next session reads it first. Keep it under 1 page.
- `PROGRESS_LOG.md`: the running diary of the whole project, described in rule 10.

---

## 1. Product positioning (what makes this different)

Existing route-to-market platforms (Bizom, FieldAssist, BeatRoute from India; SalesLead and similar in Bangladesh) are **execution tools**. They need a field force to adopt a mobile app, then give order capture, distributor management, GPS visit tracking, beat plans, claims and dashboards.

Sylhet SmartSales is a **planning and intelligence layer** that works from a CSV, with no app rollout:

| Question | Execution SFA/DMS tools | Sylhet SmartSales |
| --- | --- | --- |
| Where should I sell this product in Sylhet? | Outlet lists, past sales | Product-specific hotspots and untapped areas, from population, age, sex, income, universities, weather |
| How much will sell in the next 60 days? | Some offer forecasts | Forecast per area with weather, Eid, Puja, monsoon and reasons |
| Direct, rent, build, 3PL or distributor? | Not covered | Cost comparison of 7 options per zone + rent vs build calculator |
| How many salesmen, and which areas? | Beat planning inside the app | Headcount and balanced territories before hiring |
| Monsoon in Sunamganj? | Not covered | Flood-aware routes and stock buffer |

**Borrow these familiar ideas** so companies recognise the platform:

- Outlet segmentation (Tier A/B/C)
- Visit frequency by tier
- Coverage map (served vs unserved shops)
- KPIs: productive call %, lines per call, target achievement %
- Suggested order lines per shop (top SKUs a shop should stock, from similar shops)
- An "export to your SFA" CSV of territories, beats and shop targets

---

## 2. Tech stack

| Layer | Choice |
| --- | --- |
| Backend | Python 3.12, FastAPI, SQLAlchemy 2 + GeoAlchemy2, Alembic, Pydantic v2, pandera |
| Database | Neon PostgreSQL (`DATABASE_URL`), extensions `postgis`, `postgis_raster`, `h3`, `h3_postgis` |
| Jobs | Redis + RQ (or arq). Engine runs return a job id; UI polls status |
| Forecasting | LightGBM, statsforecast (ADIDA, CrostonOptimized, SeasonalNaive), SHAP |
| Spatial | h3-py, geopandas, shapely, rasterio, PySAL `esda` + `libpysal`, scikit-learn HDBSCAN |
| Optimisation | `scipy.optimize.milp` (HiGHS), numpy-financial, Google OR-Tools |
| Roads | OSRM in Docker, two graphs: `normal` and `monsoon` |
| Data download | `kaggle` Python package (reads `KAGGLE_USERNAME` / `KAGGLE_KEY`), `requests` for public APIs |
| Frontend | Next.js 15 (App Router, TypeScript), Tailwind CSS, MapLibre GL JS, Recharts |
| Tests | pytest, Playwright |

Repository layout:

```
/backend       app/, engines/, etl/, simulator/, tests/
/frontend      Next.js app
/config        costs.yaml, products.yaml, calendar_bd.yaml, simulator.yaml,
               hotspot_profiles.yaml, zones.yaml, vendors.yaml
/data/raw      downloads (git-ignored)
/data/derived  processed files (git-ignored)
/docker        osrm/, redis compose
/reports       validation plots and notes
```

---

## 3. Sylhet invariants

- **Geography levels (all must be supported):** division → district → upazila → **union (rural) or ward (pourashava / SCC)** → H3 cell (res 8) → shop. Unions and wards are the base unit for demand, hotspots, targets, headcount and territories; upazila and district are roll-ups. Each shop stores its `union_or_ward_id`.
- **Union and ward data:** use BBS Census 2022 union/ward tables (codes and population). Boundaries come from HDX/OSM; note that union (ADM4) polygons are not part of the official COD set and may not match BBS codes, so reconcile by name and code, log unmatched units to `reports/union_match.csv`, and tag unmatched geometries `estimated` (fall back to H3 cells assigned by nearest union centroid).
- **Upazilas (41):** Sylhet 13 (includes Osmani Nagar), Sunamganj 12 (includes Madhyanagar and Shantiganj), Habiganj 9 (includes Shayestaganj), Moulvibazar 7. **SCC wards:** 42.
- ETL fails if Osmani Nagar, Madhyanagar, Shayestaganj or SCC wards 28–42 are missing. If boundary files lack them, split from the parent unit using OSM boundaries and tag the geometry `estimated`.
- **Logistics zones** (`zones.yaml`):
  - A: Sylhet Metro and nearby upazilas
  - B: Moulvibazar and Sreemangal
  - C: Habiganj
  - D: Sunamganj and haor
- **Localities:** at least 60 named points from OSM (bazars, university areas, town centres, tea-estate hubs, industrial parks, ghats). Used only to **name** computed results.

---

## 4. Data sources

### 4.1 Public data (real)

| Data | Source | Use |
| --- | --- | --- |
| Admin boundaries | HDX COD-AB Bangladesh (CC BY-IGO) + OSM | Map, joins |
| Roads, POIs (universities, colleges, girls' hostels, beauty parlours, markets, malls, pharmacies, ghats) | Geofabrik Bangladesh OSM extract (ODbL) | Features, OSRM, localities |
| Shops | Mendeley "Comprehensive Retail Network Dataset for Bangladesh", DOI 10.17632/mgzvngzng2.1 (CC BY 4.0) | Shop universe and types |
| Population by sex and age (women, men, youth 15–24, women 15–49) | Meta High Resolution Population Density Maps for Bangladesh (HDX); WorldPop age/sex 100 m (CC BY 4.0) | Hotspot features |
| Census tables | BBS Population and Housing Census 2022 (union and ward level where available, else upazila) | Students, housing, internet, banking |
| Income signals | Bangladesh Bank district remittance; Poverty Map 2022 | Affluence index |
| Weather | NASA POWER daily API (public domain), one point per upazila | Forecast features, simulator |
| Flood extent | UNOSAT 2022 Sylhet/Sunamganj flood water extent on HDX (check licence) | Monsoon routing, haor flag |

Do **not** use Open-Meteo's free API: its terms forbid commercial use.

### 4.2 Kaggle (via the provided API key)

Kaggle is used **only for testing and benchmarking**, never as Sylhet data. Download scripts live in `backend/etl/kaggle_fetch.py`.

1. **Pipeline smoke test:** `beatafaron/fmcg-daily-sales-data-to-2022-2024` (synthetic FMCG daily sales). Map its columns to our upload template, run the upload validator and forecast engine end-to-end, and confirm no crashes. Tag `benchmark`. Never show it as Sylhet sales.
2. **Forecast accuracy benchmark (optional):** the M5 Forecasting competition data (real intermittent retail sales). The user must first accept the competition rules on the Kaggle website. Check those rules allow this use; if not, skip. Run our forecast engine on a 500-series sample and report WAPE vs SeasonalNaive on an "Engine benchmark" page. This proves the method on real data without claiming it is Sylhet data.

If a Kaggle download fails (rules not accepted, bad key), log a clear message and continue; the demo must not depend on Kaggle.

### 4.3 Calendar (`calendar_bd.yaml`)

Bangladesh-observed dates. 2026–2027 dates were checked against Bangladesh news and the government 2027 holiday list; 2022–2025 are from records and should be re-checked once. Moon-dependent future dates are `expected` and can shift by a day.

```yaml
eid_ul_fitr:
  - {date: 2022-05-03, status: observed}
  - {date: 2023-04-22, status: observed}
  - {date: 2024-04-11, status: observed}
  - {date: 2025-03-31, status: observed}
  - {date: 2026-03-21, status: observed}
  - {date: 2027-03-10, status: expected}
eid_ul_adha:
  - {date: 2022-07-10, status: observed}
  - {date: 2023-06-29, status: observed}
  - {date: 2024-06-17, status: observed}
  - {date: 2025-06-07, status: observed}
  - {date: 2026-05-28, status: observed}
  - {date: 2027-05-17, status: expected}
durga_puja_bijoya_dashami:
  - {date: 2022-10-05, status: observed}
  - {date: 2023-10-24, status: observed}
  - {date: 2024-10-13, status: observed}
  - {date: 2025-10-02, status: observed}
  - {date: 2026-10-21, status: observed}
  - {date: 2027-10-10, status: expected}
pohela_boishakh: {month_day: "04-14"}
seasons:
  winter_wedding: {start: "12-01", end: "02-28"}
  haor_boro_harvest: {start: "04-01", end: "05-31"}
  monsoon_flood: {start: "05-15", end: "09-15"}
  winter_dry_skin: {start: "11-15", end: "02-28"}
  summer_heat: {start: "04-01", end: "09-30"}
```

Add a 30-day "Ramadan shopping run-up" before each Eid-ul-Fitr. Add university exam and vacation months as `estimated`.

### 4.4 Costs and vendors (`costs.yaml`, `vendors.yaml`)

Seed values below. Each must keep its source and tag. Show a **Vendor quotes** panel in the admin UI where the team can enter real quotes; a quote replaces the seed and changes the tag to `real`.

**Courier (small direct orders to Sylhet shops), outside Dhaka:**

| Vendor | 1 kg | Extra kg | COD | Tag |
| --- | --- | --- | --- | --- |
| Paperfly | BDT 130 (VAT incl.) | BDT 20 | 1% | real (published rate card) |
| Pathao Courier | BDT 130–140 | BDT 25 after 2 kg | 1% | estimated (help page shows 140; verify) |
| RedX | BDT 120 | verify | 1% | estimated (user-provided; verify) |
| Steadfast | BDT 135 | BDT 20 | 1% (VAT excluded) | estimated (user-provided; verify) |
| Express Pick N Safe | BDT 130 | verify | 1% | estimated (user-provided; verify) |

**Truck and covered van (line-haul):**

- Sources: Truck Lagbe, TruckBD71, Truckola
- Seed: Dhaka–Sylhet 5-ton covered van BDT 22,500/trip; 3-ton BDT 16,000/trip. Tag `estimated`.
- Loading and unloading labour is billed separately; waiting charges apply after 6 hours; detention about BDT 2,500 per 12 hours. Tag `estimated`.
- Loading BDT 12/case at the factory; unloading BDT 14/case at the depot. Tag `estimated`.

**Warehousing and 3PL** (all `quote_needed` until real quotes arrive):

| Option | Vendors to quote | Seed |
| --- | --- | --- |
| Shared warehouse, B2B 3PL | Nuport (nuport.io, WhatsApp quote), Express Pick N Safe, Continental Courier, APS Logistics, Uniworld Logistics | Per-pallet storage and per-case handling as placeholder ranges |
| Rented godown | Bikroy.com and BDHousing listings in Dakshin Surma, Kazitula, Sylhet Sadar, Moulvibazar | BDT 13.5–16/sq ft/month + 6–10 months' advance deposit (`estimated`) |
| Own warehouse | Turnkey pre-engineered building suppliers | BDT 2,200/sq ft build, 1.5× land footprint, 10% registration (`estimated`) |
| Local distributor | Field interviews | 8.5–10.5% effective margin + supervisor cost (`estimated`) |

**Finance and field force** (`estimated`):

- SME loan rate 13.5%; Bangladesh Bank refinance 9%
- Salesman fully loaded cost BDT 36,000/month; supervisor BDT 62,500/month
- Motorbike running cost BDT 6.5/km

---

## 5. Database (core tables)

- **Geography:** `admin_units`, `h3_cells` (res 8 + features JSONB), `localities`, `pois`, `flood_polygons`, `ghats`
- **Context:** `weather_daily`, `calendar_events`
- **Tenancy:** `companies`, `users`
- **Master data:** `products`, `shops`, `salesmen`
- **Facts:** `sales_weekly` (company, shop, product, week_start, qty, value, stockout_flag, promo_flag, source_tag), `stock_weekly`, `visits`
- **Costs:** `cost_items` (key, value, unit, source, as_of, tag, company_id nullable for company overrides), `vendor_quotes`
- **Runs:** `engine_runs`, `jobs`, `uploads`, `data_quality_reports`, `benchmarks`

SRID 4326 with GiST indexes; composite indexes start with `company_id`.

---

## 6. The five engines and two extras (specifications)

### 6.1 Demand forecast

- Weekly, shop × product, 8-week horizon. Results add up from shop to union/ward, upazila, district, zone and division.
- Stockout weeks count as missing demand, not zero.
- Model routing:
  - Series with sales in ≥15% of weeks: one global **LightGBM, Tweedie objective**
  - Sparser series: **ADIDA / CrostonOptimized**
  - Optional two-stage model (buy yes/no × how many) when zero share exceeds 70%; keep it only if it wins on validation
- Features:
  - Lags 1, 2, 4, 8 and rolling means
  - Weather: tmin, tmax, humidity, rain, solar
  - Weeks to Eid-ul-Fitr, Eid-ul-Adha and Puja; Ramadan run-up; season flags; monsoon/haor flag
  - Affluence, women and youth share, distance to students' POIs
  - Price, promo, shop type and tier
- Intervals: P10/P50/P90 (LightGBM quantile models or split-conformal).
- Explanations: SHAP, written in plain words ("Cold weather +18%", "Eid in 3 weeks +25%").
- Validation: rolling backtest on the last 8 weeks, WAPE vs SeasonalNaive. In demo mode, also compare with the simulator's true drivers.
- Cold start: a new product borrows the closest profile's seasonality; a new shop uses peer shops.

### 6.2 Product hotspots

- H3 resolution 8 across the division.
- **Potential score 0–100:** weighted standardised features, with weights per product category in `hotspot_profiles.yaml`, editable in the UI. Examples:
  - Lotion and cold cream: cold, affluence, pharmacy and cosmetics shop density
  - Face wash and sunscreen: women 15–29, youth, distance to universities, girls' hostels and beauty parlours
  - Sachets and soap: household density, tea-estate and industrial worker areas, rural markets
- **Sales score:** last 12 weeks (or forecast).
- **Checks:** Getis-Ord Gi* (kNN k=8, Benjamini–Hochberg FDR 0.05); Local Moran's I to flag wholesale outliers.
- **Clusters:** HDBSCAN on shop points weighted by sales.
- **Opportunity cells:** high potential, low sales.
- **Naming:** nearest locality + union/ward + upazila + district.
- Output:
  - Map layers, with a switch to view by H3 cell, union/ward or upazila
  - Top 20 hotspots and top 10 opportunities, each with reasons and bottle vs sachet mix (from affluence)
  - Products with no sales get potential only, labelled.

### 6.3 Distribution cost verdict

- Options per zone:
  1. Direct factory-to-retailer (truck, or courier for small orders)
  2. Rented warehouse
  3. Own warehouse
  4. Shared warehouse
  5. Full 3PL
  6. Sylhet hub + cross-dock
  7. Local distributor
- Monthly cost components:
  - Line-haul trips
  - Loading and unloading labour
  - Courier or last-mile delivery
  - Rent + deposit financing
  - Warehouse staff
  - Inventory carrying cost
  - Damage and returns
  - 3PL storage and handling
  - Distributor margin + supervisor
  - Monsoon buffer days + Sunamganj boat cost
- HiGHS MILP picks one option per zone at minimum cost. Constraints:
  - Monthly budget and capex budget
  - A shared hub binary for option 6
  - Capacity covers P90 volume
- **Own-warehouse DCF:** 15-year NPV and IRR vs renting, with break-even volume and break-even rent.
- Sensitivity: volume slider (300–35,000 units/day), fuel price, interest rate.
- Every cost line shows its tag. If a winning option depends on `quote_needed` values, show a banner: "Confirm with real quotes."

### 6.4 Shop targets, salesman count and territories

- **Potential:** empirical Bayes shrinkage toward peer shops (same type, size and similar H3 cells).
- **Allocation:** split each upazila's forecast across shops by potential × hotspot uplift, bounded 0.90×–1.35× of recent average. Solve exactly (water-filling or a small QP).
- **New shop:** median of the 10 nearest similar shops × hotspot factor; ramp 40% → 70% → 100% over 3 months.
- **Tiers and visits:** A weekly, B fortnightly, C through a wholesaler.
- **Suggested order lines:** top SKUs carried by similar shops but missing here.
- **Headcount:** computed per union/ward and rolled up to upazila, zone and division: `ceil((4·N_A + 2·N_B) / (26 × calls_per_day))`, with calls per day A 32, B and C 26, D 18 (configurable). Supervisors = ceil(salesmen / 9). Show field cost as % of revenue.
- **Territories:** capacitated p-median on H3 cells with OSRM times; workload (travel + 12 min/visit) within ±10%; cells separated by river or haor without a road never mix. Named from their largest localities and the unions/wards they contain; a union or ward is never split across two salesmen unless it is too big for one (then split by H3 cells).
- KPIs: target per salesman, productive call % target, lines per call target.

### 6.5 Routes

- OSRM `normal` and `monsoon` graphs (`monsoon` = roads crossing 2022 flood polygons removed, plus boat edges between ghats with configured speed and cost).
- OR-Tools VRPTW per salesman-day: shop hours, 12-minute visits, an 8-hour shift. On overflow, drop the lowest value-per-minute visits first.
- **Fair baseline:** the company's real visit order if uploaded; otherwise a nearest-neighbour route labelled `estimated baseline`.
- Output: route map, km/time/BDT before and after, dropped visits, boat legs.

### 6.6 CSV upload

- Templates:
  - Required: `shops.csv`, `products.csv`, `sales.csv`
  - Optional: `stock.csv`, `salesmen.csv`, `visits.csv`
- Checks:
  - Columns, dates, UTF-8 Bangla text, duplicates
  - Negative quantities (treated as returns)
  - Missing GPS (upazila centroid, flagged)
  - Shops outside Sylhet, unknown products
  - History under 3 months (warning) or under 6 weeks (forecast blocked)
- A quality report before loading; "delete all my data" at any time.

### 6.7 Engine benchmark page

Shows the Kaggle benchmark result (section 4.2), clearly labelled "public retail benchmark, not Sylhet data".

---

## 7. Build phases

### Phase 1: Repo, database, public data and calendar

1. Repo, `.env.example`, Docker Compose (Redis, OSRM placeholder), FastAPI skeleton, Alembic. Connect to Neon via `DATABASE_URL`; enable the extensions.
2. Idempotent ETL scripts: `boundaries.py`, `osm.py`, `shops.py`, `population.py`, `census.py`, `weather.py`, `flood.py`, `h3_features.py`, `calendar.py`, `costs.py` (loads YAML into `cost_items`), `kaggle_fetch.py`.
3. Print the Sylhet shop count per upazila and per union/ward, the share of Mendeley rows dropped for missing GPS, and the union/ward match rate.
4. Create `PROGRESS_LOG.md` and write the first entries.

**Acceptance:**

- The invariant test passes, and unions/wards load with BBS codes and population.
- H3 features have no nulls in required columns.
- Weather covers 41 upazilas.
- The calendar loads with statuses.
- The Kaggle fetch succeeds, or fails gracefully.

### Phase 2: Bangladesh-standard sales simulator

- `config/products.yaml`: about 12 SKUs typical of Bangladesh. Examples: body lotion 200 ml, petroleum jelly, cold cream, face wash 100 ml, sunscreen 50 ml, prickly heat powder, talcum powder, shampoo bottle, shampoo sachet, beauty soap, coconut hair oil, lip balm. Each has MRP, PTR, COGS, pack type, case size and weight (`estimated`), plus a sensitivity profile (cold, heat, humidity, festival, student, affluence, rural).
- Weekly demand per shop × product, from 2023-01-02 to the latest full week:

```
expected = base(shop_type, tier)
         × area_multiplier(affluence, women share, youth share, student POIs; weights from product profile)
         × weather_effect(actual NASA POWER weather vs product thresholds)
         × festival_lift(Ramadan run-up, Eid-ul-Fitr, Eid-ul-Adha, Puja, winter weddings)
         × monsoon_access(flood-prone haor cells, Jun–Aug)
         × promo_lift × trend
```

- **Purchase occurrence:** probability by tier, so many weeks are zero.
- **Quantity:** negative binomial when a purchase occurs.
- **Stockouts:** 3–5% of shop-weeks, censored.
- **Pack mix:** more sachets in poor, rural and tea-estate areas.
- **Scale:** division volume matches a mid-size brand (default 3,000 units/day, configurable).
- **Shop top-up:** add synthetic shops by population density only where Mendeley is thin; tag them `simulated`.
- Save the true multipliers for validation. Write `SIMULATOR_ASSUMPTIONS.md` in plain English.

**Acceptance:** plots of zero share, seasonality and Eid peaks in `reports/`; same seed gives identical output.

### Phase 3: Backend core

- JWT auth (roles `admin`, `company_user`); the demo user sees company `demo`.
- Company profile:
  - Factory city: Dhaka, Gazipur, Narayanganj, Chattogram or Sylhet
  - Budgets, financing option, current distribution method, current salesman count
- Product CRUD.
- Upload flow (section 6.6).
- Job system; cost and vendor-quote endpoints; admin-only cost editing.
- Tests: tenancy isolation, upload validation, auth.

### Phase 4: Engines

Build 6.1–6.5 and 6.7 as pure Python modules with typed inputs and outputs, golden-dataset unit tests and API endpoints. Run the Kaggle smoke test (4.2.1) through the upload validator and the forecast engine.

**Acceptance:**

- Each engine runs on company `demo` in under 2 minutes, with results precomputed and cached.
- The forecast beats SeasonalNaive in the backtest, reported honestly.
- No hardcoded place names (add a test that greps engine code for locality names).

### Phase 5: Frontend (7 pages + about)

1. **Company & Product Setup:** profile, products, "Use demo company".
2. **Demand Forecast:** filters, 60-day P10–P90 chart, plain-language drivers, accuracy vs baseline.
3. **Hotspots:** H3 map, clusters, opportunities, top-20 table with reasons and pack mix, editable weights.
4. **Distribution:** inputs, zone × option cost table with tags, chosen mix, savings, rent vs build break-even, vendor quote status.
5. **Targets & Salesmen:** shop targets (add a new shop), suggested order lines, headcount per zone, territory map with workload bars, KPI targets, "Export to SFA" CSV.
6. **Route Planner:** salesman/day picker, before/after map, km and BDT saved, monsoon toggle.
7. **Data Upload:** templates, upload, quality report, confirm, rerun all, delete data.
8. **About the data:** sources, licences, tags, simulator assumptions, engine benchmark.

**Every page:**

- Source badges on numbers
- English, with Bangla labels if time allows
- Mobile-friendly layout
- Opens in under 2 seconds from cache

### Phase 6: Demo stories, tests and deployment

1. **Five one-click demo stories:**
   1. Body lotion in winter, Moulvibazar–Sreemangal
   2. Face wash and sunscreen before Eid, Sylhet city student areas
   3. Monsoon in Sunamganj: buffer stock and boat routes
   4. Rent vs build a warehouse near Sylhet city
   5. Live upload of a sample company CSV, then rerun all
2. A Playwright test per story.
3. Deploy:
   - Frontend on Vercel
   - Backend, worker, Redis and OSRM on a small VPS (OSRM for Bangladesh needs a few GB of RAM)
   - Database on Neon
4. `README.md`: setup, data downloads, Kaggle setup, licences, demo reset.

---

## 8. Definition of done

- Every engine runs on both `demo` (simulated) and uploaded (real) data without code changes.
- Every number shows a tag; `quote_needed` costs are clearly flagged.
- The forecast engine shows its accuracy on the demo backtest and on the public benchmark.
- No place names, winners or savings are hardcoded.
- Tenancy isolation tests pass.


---

## 9. How a session ends (every phase)

1. Run all tests and save the output to `reports/phase_N_acceptance.txt`.
2. Write `PHASE_N_NOTES.md` (under 1 page).
3. Append the final entry to `PROGRESS_LOG.md`, including the exact first step of the next phase.
4. Print a short checklist: each acceptance check with PASS or FAIL. If any FAIL, say so plainly and do not claim the phase is done.
