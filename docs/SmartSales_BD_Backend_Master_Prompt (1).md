# SmartSales BD — Backend Master Prompt (Kohinoor Chemical Demo)

Version 2.0 · 13 December 2026 · Replaces the earlier backend prompt pack for the demo build.

This file is a staged prompt pack for **Claude Code**. It builds the full backend for the five functions:

1. Demand forecast (product × district × month, M1 and M2, with a range)
2. Shop and salesman targets
3. Distribution model comparison: A Direct vs B Three-tier vs C Hybrid, with a manager decision dashboard
4. Shop-to-salesman assignment and daily beats
5. Truck use and return loads (backhaul)

Deployment is **out of scope**. Everything runs locally: API on `localhost:8000`, Neon Postgres in the cloud, data and models in local folders.

---

## 0. Before you start

### 0.1 Kaggle key (do this first)
- The Kaggle key pasted into chat earlier is exposed. Revoke it at **kaggle.com → Settings → API** and create a new one.
- Put the new key **only** in a `.env` file at the repo root. Never paste it into Claude Code, a prompt, code or a commit.

```
# .env  (git-ignored; .env.example holds names only)
KAGGLE_API_TOKEN=            # new Kaggle token (KGAT_...)
DATABASE_URL=                # Neon pooled connection string (host contains -pooler)
DATABASE_URL_DIRECT=         # Neon direct connection string (migrations + worker)
JWT_SECRET=                  # openssl rand -hex 32
SEED_PASSWORD=               # password for demo users
HF_HOME=./.cache/huggingface # where Chronos-2 weights are cached
```

### 0.2 Kaggle competitions: accept the rules first
The API can only download competition data after you accept each competition's rules **on the Kaggle website**. These competitions are closed, so there is no "Join" button: click **Late Submission**, accept the rules, and the data becomes downloadable (your Kaggle account must be phone-verified). If the API still refuses, open the competition's **Data** tab, click **Download All**, and put the zip in `data/raw/kaggle/<competition-name>/`; the pipeline uses it from there.
- `m5-forecasting-accuracy`
- `rossmann-store-sales`
- `walmart-recruiting-sales-in-stormy-weather`
- `store-sales-time-series-forecasting`

Competition data is used for **internal method validation only**. It is never redistributed or shown to Kohinoor as Bangladeshi results.

### 0.3 Manual downloads (not on Kaggle)
Put these in `data/raw/` yourself:
- **Comprehensive Retail Network Dataset of Bangladesh**, Mendeley DOI 10.17632/mgzvngzng2.1 → `data/raw/bd_retail_network/`
- **BMD 35-station daily weather**, Mendeley `tbrhznpwg9` → `data/raw/bmd_weather/`
- **Bangladeshi retailer daily sales 2013–2017**, Mendeley `xwmbk7n3c8` → `data/raw/bd_retailer_daily/`
- **WorldPop Bangladesh** 100 m population grid (latest year, constrained) → `data/raw/worldpop/`
- **Bangladesh admin boundaries** (HDX COD-AB or geoBoundaries ADM1–ADM3) → `data/raw/boundaries/`
- **OpenStreetMap Bangladesh** extract from Geofabrik (`bangladesh-latest.osm.pbf`) → `data/raw/osm/`

Check and record the licence of each on its download page.

### 0.4 How to run the pack
1. Create the repo folder (or open the existing monorepo), run `claude`.
2. Paste **CLAUDE.md** (section 1) when Stage B0 asks for it.
3. Run one stage at a time. `/clear` between stages. Use Plan Mode (Shift+Tab) for B3, B5, B7, B8 and B9.
4. After each stage: `make lint test`, review, commit. If a check fails, paste the error back and ask for a fix before moving on.

---

## 1. CLAUDE.md (paste as-is in Stage B0)

```text
# SmartSales BD backend — rules for every session

Product: planning assistant for a Bangladeshi cosmetics/FMCG company (demo for Kohinoor Chemical).
Five functions: F1 demand forecast, F2 shop & salesman targets, F3 distribution model comparison
(A Direct / B Three-tier / C Hybrid), F4 shop-to-salesman assignment & daily beats, F5 truck use & backhaul.
Repo: apps/api (FastAPI, package smartsales_api), packages/core (domain + ML + optimisation, package smartsales),
pipelines/ (CLI scripts), contracts/openapi.json, data/ (git-ignored), models/ (git-ignored), docs/.
Runs locally only. Deployment is OUT OF SCOPE until I ask: no hosting files, no uploads of data or models.

Secrets
- Read secrets only from env (.env): KAGGLE_API_TOKEN, DATABASE_URL, DATABASE_URL_DIRECT, JWT_SECRET,
  SEED_PASSWORD. Never print, log, hard-code or commit them. If one appears anywhere, stop and tell me.

Data honesty (non-negotiable)
- Every dataset, table, API response and chart carries a source label:
  PUBLIC_DATASET | PUBLIC_BENCHMARK | SYNTHETIC | ASSUMPTION | PARTNER.
- The Mendeley retail dataset's targets are company projections, NOT sales. Call models trained on them
  "potential / allocation models", never "sales models".
- Kaggle competition data (M5, Rossmann, Walmart weather, Favorita) is for method validation only.
  Never present it as Bangladeshi results. Never redistribute it.
- Synthetic Kohinoor-like sales are labelled SYNTHETIC everywhere, including API responses.
- Every cost parameter lives in a parameter table with value, unit, source and tag (VERIFIED or ASSUMPTION).
- Keep number types separate: historical_target, actual_sales, forecast_demand, approved_target,
  feasible_production. Every number has type, period, unit, source.
- Never silently drop rows: excluded rows go to manual_review with a reason.

Model licences
- Allowed: LightGBM, statsforecast/mlforecast/hierarchicalforecast (Apache-2.0), Amazon Chronos-2 and
  Chronos-Bolt (Apache-2.0), IBM Granite TTM-r2 (Apache-2.0), PyVRP (MIT), OR-Tools (Apache-2.0),
  HiGHS (MIT), PuLP.
- Do NOT use: Salesforce Moirai (CC-BY-NC), TimesFM 3.0 weights (non-commercial), Nixtla TimeGPT
  (data leaves our system). Check each model card's licence before adding any new model; ask me first.

ML and optimisation rules
- Baselines first. A complex model stays only if it beats the baseline on the frozen backtest in
  docs/evaluation_design.md. Always keep a no-weather model in the leaderboard.
- Fit every label-dependent transform inside training folds. Spatial CV by district for F2.
- Fixed seeds. Every trained model has a manifest (version, data version, git commit, metrics, licence).
- Optimisers always have a time limit and a feasible fallback; report status and gap.

API rules
- FastAPI + Pydantic v2 schemas are the OpenAPI source of truth; run `make contract` after schema changes.
- Every query filters by tenant_id and the user's territory scope (dependency, not ad hoc).
- Errors: RFC 9457 problem+json with traceId. Lists: {items,total,page,pageSize}. Long work: 202 {jobId}.
- Routers → services → packages/core. No business logic in routers.

Workflow
- Small changes. Before finishing: make lint, make test (and make contract if schemas changed).
  Tell me what changed and what is still unverified. Ask before adding a dependency or changing these rules.
```

---

## 2. Stage prompts

### B0 — Backend skeleton and tooling

```text
Read CLAUDE.md if it exists; otherwise create it from the text I paste next. This stage: skeleton only.

1. Layout: apps/api (smartsales_api: main.py, settings.py, deps.py, db/, security/, routers/, services/,
   jobs/, schemas/), packages/core (smartsales: data/, features/, forecast/, targets/, network/, beats/,
   backhaul/, common/, registry/), pipelines/, contracts/, data/{raw,interim,processed,synthetic,reference},
   models/, docs/, scripts/, tests/.
2. uv workspace, Python 3.12. Dependencies:
   core: pandas, polars, pyarrow, duckdb, numpy, scipy, geopandas, shapely, pyproj, rasterio, h3,
         scikit-learn, lightgbm, shap, optuna, statsforecast, mlforecast, hierarchicalforecast,
         chronos-forecasting (version with Chronos-2 support), torch (CPU build), pulp, highspy, ortools,
         pyvrp, holidays, kagglehub, requests, pandera, pydantic.
   api:  fastapi, uvicorn[standard], sqlalchemy[asyncio], asyncpg, geoalchemy2, alembic,
         pydantic-settings, pyjwt, pwdlib[argon2], python-multipart, sse-starlette, honcho.
   dev:  pytest, pytest-asyncio, httpx, hypothesis, ruff, mypy, schemathesis, pre-commit.
   Pin versions in uv.lock. Install torch from the CPU wheel index.
3. Makefile: setup, lint, test, api (uvicorn --reload :8000), worker, dev (api+worker via honcho),
   contract (export OpenAPI to contracts/openapi.json), data (run all pipelines in order).
4. settings.py with pydantic-settings reading .env; fail fast naming any missing variable (name only).
5. /api/v1/healthz and /api/v1/readyz (DB reachable, models loaded).
6. .env.example (names only), .gitignore (.env, data/*, models/*, .cache/, except data/reference and
   small synthetic samples), pre-commit (ruff, ruff-format, gitleaks, nbstripout).
7. GitHub Actions: lint + tests.

Acceptance: make setup, make lint, make test pass; make api serves /api/v1/healthz. Show me the tree.
```

### B1 — Data acquisition (Kaggle API + manual + open APIs)

```text
Read CLAUDE.md. Stage B1: get all raw data. No cleaning yet.

Write pipelines/download.py (idempotent, logs file name, size, sha256 and licence note to
docs/data_inventory.md). Never print the Kaggle token.

1. Kaggle via kagglehub (it reads KAGGLE_API_TOKEN from the environment):
   - competitions: m5-forecasting-accuracy, rossmann-store-sales,
     walmart-recruiting-sales-in-stormy-weather, store-sales-time-series-forecasting
   - dataset: search "bangladesh weather 1901" and show me the hits; download only the one I confirm.
   Save under data/raw/kaggle/<name>/. Before calling the API, check whether data/raw/kaggle/<name>/
   already holds the files or a .zip I downloaded by hand from the competition's Data tab; if so, unzip
   and use them instead of downloading. On 403, print "Accept this competition's rules on kaggle.com
   (for closed competitions: Late Submission → accept rules), or download the zip from its Data tab
   into data/raw/kaggle/<name>/, then rerun" and continue with the others. A missing benchmark dataset
   must not stop the pipeline: later stages skip it and say so. Never use unofficial re-uploads.
2. Check that the manual downloads exist (Mendeley retail network, BMD weather, Bangladeshi retailer
   daily sales, WorldPop, admin boundaries, OSM extract). For any missing one, print where to get it
   and the target folder; continue.
3. Open-Meteo historical API (ERA5): for each of the 64 district centroids (from the boundary file),
   download daily temperature_2m_mean/min/max, relative_humidity_2m_mean, precipitation_sum from
   2015-01-01 to the latest complete month. Throttle requests, cache responses to
   data/raw/open_meteo/<district>.parquet, resume on failure. Record in docs/data_sources.md that the
   free tier is for non-commercial use and a paid plan or BMD data is needed for a commercial product.
4. Convert each raw CSV/Excel to typed parquet in data/interim/ keeping original column names
   (snake_cased). Write row counts, columns, dtypes and null counts to docs/data_inventory.md.
5. docs/data_sources.md: one row per source with link, licence, use, label (PUBLIC_DATASET /
   PUBLIC_BENCHMARK) and limitation.

Acceptance: every available source downloaded with a hash; missing ones listed with instructions;
no secret printed.
```

### B2 — Audit, cleaning and reference data (Plan Mode)

```text
Read CLAUDE.md. Plan mode first. Stage B2: clean the Bangladesh data and build reference tables.

1. Retail network dataset (packages/core/smartsales/data/retail_network.py + tests):
   - Audit: duplicate shop codes, shops without targets, targets without shops, the 832,881 vs 719,817
     vs 613,656 counts, GPS outside Bangladesh or outside the stated district (point-in-polygon),
     missing GPS by district and shop type, product/SKU mapping (17 vs 18 products), Total vs sum of
     products. Write docs/audit_retail_network.md with numbers.
   - Clean: parse visit frequency text into visits_per_month; GPS quality flag (exact / imputed at
     upazila centroid / missing); keep every excluded row in manual_review with a reason.
   - Organizers: the 62 organizers become candidate end distributors, placed at the median of their
     shops' coordinates. Label ASSUMPTION.
2. Geography: districts and upazilas from the boundary file, matched to the dataset's names (write a
   name-mapping table and ask me about ambiguous matches). WorldPop population summed per upazila and
   per 1 km around each shop.
3. Weather features per district per month (from Open-Meteo, with BMD stations as a cross-check where
   a station is in the district): mean/min/max temperature, humidity, rain, count of hot-humid days
   (e.g. heat index above a threshold), count of cold days (min temp below a threshold), anomaly vs the
   district's 2015–2024 monthly normal. Thresholds in a config file.
4. Festival calendar 2015–2027 in data/reference/bd_festivals.csv: Ramadan start/end, Eid-ul-Fitr,
   Eid-ul-Adha, Durga Puja, Pohela Boishakh, winter wedding season (Dec–Feb, ASSUMPTION). Generate with
   the `holidays` package where possible; list dates for me to check by hand. Monthly features:
   days of each festival in the month, days before Eid in the month.
5. Kohinoor reference (data/reference/kohinoor_public.yaml, each value with source and date):
   factory = Tejgaon I/A, Dhaka (36 Shahid Tajuddin Ahmed Sarani); FY25 net sales Tk 646.97 crore;
   FY25 selling, marketing and distribution expense Tk 82.15 crore; summer care and winter care
   product lists from the company website; latest public product-category sales split. Mark anything
   unverified (outlet count, depot count, sales-force size) as ASSUMPTION.
6. Write everything to data/processed/ with a VERSION file (date + input hashes).

Acceptance: audit numbers reconcile (input = processed + manual_review); district matching complete or
listed; tests for the visit-frequency parser and audit functions pass.
```

### B3 — Synthetic Kohinoor-like sales panel (Plan Mode)

```text
Read CLAUDE.md and docs/audit_retail_network.md. Plan mode first.
Stage B3: a realistic SYNTHETIC monthly sales panel, because no public Bangladeshi cosmetics sales data
exists. Everything produced here is labelled SYNTHETIC.

1. Product list (data/reference/demo_products.csv): about 20 SKUs modelled on Kohinoor's public
   categories (summer care: talcum, prickly-heat powder; winter care: petroleum jelly, glycerin, snow,
   pomade, lip balm; all-year: toilet soap, shampoo, hair oil), with pack size, carton size (units,
   weight kg, volume m³), price, shelf life months. Values are ASSUMPTION unless public.
2. Generator (packages/core/smartsales/data/synthetic.py), 64 districts × SKUs × 60 months:
   demand = base(district population × shop count × urban share)
            × seasonal effect driven by REAL district weather (summer-care up with heat index and
              hot-humid days; winter-care up with cold days and low humidity)
            × festival lift (Eid, Puja, Boishakh; pre-Eid build-up)
            × price/pack effect × trend × noise (negative binomial).
   Add promotions, a few stock-out months (observed sales capped), and new-SKU launches.
   Effect sizes live in a config with ASSUMPTION tags. Scale national annual totals so that the
   category mix and total roughly match Kohinoor's public revenue and product split.
3. Also generate a shop-level split for one pilot district (e.g. Narayanganj) and one far district
   (e.g. Rangpur): monthly sales per shop using the retail-network shops, shop type and potential.
4. Save data/synthetic/*.parquet plus a small committed CSV sample. Write docs/synthetic_data.md:
   formulas, parameters, and a clear statement that results on it show the METHOD, not accuracy.
5. Tests: reproducible with seed; no negative sales; national totals within ±5% of the scaling target;
   weather-driven seasonality visible (correlation check per category).

Acceptance: panel generated in under 2 minutes; doc explains every assumption.
```

### B4 — Database, auth, RBAC and job system

```text
Read CLAUDE.md. Stage B4: database and platform foundation. No ML.

1. SQLAlchemy 2 async + Alembic on Neon. First migration: CREATE EXTENSION IF NOT EXISTS postgis.
   App uses DATABASE_URL (pooled); Alembic and the worker use DATABASE_URL_DIRECT. For asyncpg, strip
   sslmode from the URL and pass ssl='require'; make the prepared-statement cache configurable.
2. Tables (all with tenant_id where relevant):
   tenants, users, user_territory_scope, refresh_tokens, audit_log (append-only trigger),
   jobs (kind, status queued|running|cancelling|cancelled|failed|succeeded|succeeded_with_fallback,
   progress, stage, cancel_requested, params, result_ref, error), parameters (key, value, unit, source,
   tag VERIFIED|ASSUMPTION, editable), model_registry,
   districts, upazilas (geom), shops (geom, type, importance, visits_per_month, gps_quality,
   distributor_id), distributors (geom, tier end|middle|hub, capacity, margin_pct), depots/hubs,
   products/skus, salesmen,
   plan_versions (draft → pending_approval → approved → published → superseded),
   forecasts (product, district, month, horizon, p10, p50, p90, model_version, source_label),
   forecast_backtests (model, metric, value, dataset, label),
   targets + target_ledger_steps + target_shap, territories, territory_shops, beats, beat_visits,
   network_scenarios, scenario_results (kpi, value, unit, scenario, zone), scenario_flows (geom lines),
   montecarlo_summaries, trips, trip_legs (loaded|empty), load_plans, manual_review.
   Keep shops in Neon only for the demo districts plus a national aggregate; full national shops stay in
   parquet (Neon free tier is about 1 GB). Report DB size after seeding.
3. Auth: login (Argon2), 15-min access JWT, rotating refresh token in httpOnly cookie, /auth/me with
   user, tenant, roles (owner, manager, planner, salesman, admin, auditor), permissions, territory scope.
4. RBAC scope dependency used by every query; tests: salesman can't read another territory; cross-tenant
   access is refused; audit_log rejects UPDATE/DELETE.
5. Job worker (python -m smartsales_api.jobs.worker): SELECT ... FOR UPDATE SKIP LOCKED, progress and
   stage updates, cancel checked between stages, time limits, stale running jobs marked failed on start.
   Endpoints: GET /jobs, GET /jobs/{id}, GET /jobs/{id}/events (SSE), POST /jobs/{id}/cancel.
6. Seed script: tenant "Kohinoor Demo", one user per role (SEED_PASSWORD), demo districts' shops,
   distributors, products, parameters (from kohinoor_public.yaml and the cost table in B7).
7. Errors as problem+json with traceId; structured logs without secrets.

Acceptance: migrations apply on Neon; seed fits the free tier; RBAC, audit and job-cancel tests pass.
```

### B5 — Function 1: demand forecast (Plan Mode)

```text
Read CLAUDE.md, docs/synthetic_data.md. Plan mode first. Stage B5: forecasting.

Part A — freeze docs/evaluation_design.md first:
- Rolling-origin backtest over the last 12 months; horizons M1 and M2 scored separately.
- Metrics: WAPE, MASE, bias (sum forecast / sum actual), pinball loss, P10–P90 coverage (target ~80%).
- Rule: a model replaces the baseline only if WAPE improves by at least 5% and coverage is 70–90%.

Part B — models in packages/core/smartsales/forecast/:
1. Baselines (statsforecast): seasonal naive, AutoETS, AutoTheta.
2. LightGBM global model (mlforecast): lags 1, 2, 3, 12; rolling means; month; product, district,
   division ids; population; weather and festival features; price/offer/stock-out flags.
   Direct models for M1 and M2. Quantile objectives at 0.1/0.5/0.9, then conformal calibration so the
   band covers ~80% on the backtest. Also train the same model WITHOUT weather features.
3. Chronos-2 zero-shot (model "amazon/chronos-2", Apache-2.0) with past and known-future covariates
   (festival days, planned price/offers, weather scenario). Check the installed chronos-forecasting
   package docs for the exact Chronos-2 pipeline API and pin the version. Run on CPU; cache weights in
   HF_HOME. Also Chronos-Bolt (univariate) as a second benchmark.
4. Ensemble: weighted mean of the best 2–3 models, weights chosen on the backtest.
5. Hierarchical reconciliation (hierarchicalforecast, MinT): product×district → division → national.
6. Future weather for M1/M2: three scenarios per district (cold / normal / mild = 25th/50th/75th
   percentile of the 2015–2024 monthly climate). Forecast returns all three.
7. SHAP on LightGBM: top drivers per product×district×month as short text, e.g.
   "Prickly heat powder +18% in Khulna: humid days above normal".
8. Fine-tune hook (not run now): a documented function to fine-tune Chronos-2 or IBM Granite TTM-r2 on
   partner data later, behind a flag. Do not train any foundation model from scratch.

Part C — validation on REAL public data (label PUBLIC_BENCHMARK):
- Run the same pipeline (aggregated to monthly) on M5 (store×department), Rossmann (store), Favorita
  (store×family) and Walmart weather (item×store, with weather). Report each model vs seasonal naive.
- Separately measure the Eid/Ramadan effect on the Bangladeshi retailer daily series.

Part D — outputs:
- pipelines/train_forecast.py → models/forecast/<version>/ with manifest (licence of every model used).
- docs/forecast_results.md: leaderboard per dataset and horizon, with labels SYNTHETIC / PUBLIC_BENCHMARK.
- Tests: no leakage across origins (features only from the past), WAPE zero-denominator rule,
  reconciliation sums, coverage calculation.

Acceptance: leaderboard reproducible with one command; on public data the best model beats seasonal
naive or the doc says plainly that it does not.
```

### B6 — Function 2: shop and salesman targets

```text
Read CLAUDE.md. Stage B6: shop potential, target allocation, salesman targets.

1. Shop features (label-free, in features/shop_spatial.py): shop type, style, importance, visits per
   month, organizer, district/upazila, urban/rural, WorldPop within 1 km, shop counts within 250 m /
   500 m / 1 km, same-type counts, distance to nearest market and main road (OSM), GPS quality flag.
2. Potential model: LightGBM regression on the dataset's per-shop target value (PUBLIC_DATASET label =
   "company allocation proxy, not sales"), 5-fold spatial CV grouped by district. Metrics: R², Spearman
   rank, decile lift. Compare against a baseline (median by shop type × importance). Keep the baseline if
   LightGBM doesn't clearly win. kNN (same type, nearest 10) for shops with missing features.
   SHAP top-3 reasons per shop, with English and Bangla labels in data/reference/feature_labels.csv
   (ask me to review the Bangla).
3. Allocation engine (targets/allocate.py): approved plan per product × month × district
   → distributor (share of forecast) → shop (share of potential) with caps 0.5×–2× last period (or
   type-based min/max for new shops) and largest-remainder rounding, so totals match exactly. If caps make
   the total impossible, return status "infeasible" with the shortfall. Property-based tests (hypothesis).
4. Salesman target = sum of his shops' targets. Fairness report: Gini of targets per salesman,
   target / potential ratio per salesman, flag salesmen more than 15% above or below the average ratio.
5. Decision ledger per target: plan share → potential score → cap adjustment → rounding → manual
   override (value + required reason + actor) → final. Final must equal the sum of steps.
   Reason card templates in English and Bangla (numbers inserted, never generated text).
6. Output tables: targets, target_ledger_steps, target_shap, salesman_targets, fairness_report.

Tests: totals exact, caps respected, infeasible case, override logged, ledger reconciles, salesman sum.
Write docs/targets_results.md.
```

### B7 — Function 3: distribution model comparison (Plan Mode)

```text
Read CLAUDE.md. Plan mode first. Stage B7: compare A Direct, B Three-tier, C Hybrid and produce the data
for the manager's decision dashboard. Every cost parameter comes from the parameters table.

1. Parameter table (seed in B4; editable via API), each with source and tag:
   VERIFIED (World Bank "Moving Forward" 2019): 7-tonne truck about US$0.095 per tonne-km; 16-tonne
   about US$0.06; about 35% of inter-district truck trips run empty; average truck speed about 17 km/h.
   (Convert to Tk with an exchange-rate parameter and an inflation-to-today parameter, both ASSUMPTION.)
   VERIFIED (Kohinoor public): FY25 net sales Tk 646.97 crore; S&D expense Tk 82.15 crore.
   ASSUMPTION (editable): middle-distributor margin 2–5% (default 3%), end-distributor margin
   (default 8%), hub handling Tk/carton, holding cost rate 18–24%/year, service level z for 95% fill,
   lead time per leg, shelf life by product, cost of capital for credit days, CO₂ kg per truck-km.
2. Network graph (network/graph.py): factory = Tejgaon, Dhaka; candidate hubs = divisional towns
   (Chattogram, Rajshahi, Khulna, Barishal, Sylhet, Rangpur, Mymensingh, plus Bogura or Cumilla) —
   ASSUMPTION; end distributors = the 62 organizers; demand nodes = upazilas with monthly demand from
   the F1 forecast (P10/P50/P90). Road distance and time from OSRM (Bangladesh extract, run OSRM in
   Docker locally via a script) with a haversine × circuity fallback labelled ESTIMATE. Note that the
   Padma Bridge route matters for the southwest.
3. Cost model per scenario and per zone (network/costing.py), per carton and per month:
   primary freight (tonne-km × tariff × (1 + empty-return factor)), secondary freight, hub handling,
   channel margins, cycle stock + safety stock by echelon (z·σ·√L; pooled at hubs where relevant),
   holding cost, expiry/write-off risk (stock age vs shelf life), working capital (credit days × cost of
   capital), trucks and trips, % empty km, CO₂.
4. Optimisation (network/optimize.py): two-echelon capacitated facility-location MILP with PuLP + HiGHS.
   Scenario A = no hubs; B = every zone via a hub; C = MILP chooses per zone (that is the Hybrid).
   Time limit + fallback; return status and gap.
5. Monte Carlo (network/simulate.py): 1,000 runs per scenario sampling demand from the forecast range,
   fuel price ±20%, lead-time delays (ferry/flood days), festival spikes. Output distributions of cost per
   carton, fill rate, stock-out days in peak month, expiry Tk. Vectorised NumPy; under 60 s per scenario.
6. Sensitivity (tornado): cost per carton swing for fuel ±20%, demand ±15%, middle margin 2–5%, truck
   fill 65–90%, lead time +2 days.
7. Efficient frontier: cost per carton vs fill rate for A, B, C and MILP variants (e.g. 4, 6, 8 hubs).
8. Multi-criteria decision: TOPSIS over cost, service, risk, working capital, control (1–5 input),
   CO₂, with manager weights; return the ranking and the weight thresholds where the winner changes.
9. Zone recommendation: per district, the winning model and a one-line reason
   ("Rangpur: hub saves Tk X per carton through full-truck consolidation").
10. Store results in network_scenarios, scenario_results, scenario_flows, montecarlo_summaries.

Tests: cost components add up to landed cost; A has zero hubs; B routes every zone through a hub;
MILP solution feasible; Monte Carlo reproducible with seed; TOPSIS ranks a dominated scenario last.
Write docs/distribution_results.md with every result labelled SYNTHETIC/ASSUMPTION as relevant.
```

### B8 — Function 4: territories and daily beats (Plan Mode)

```text
Read CLAUDE.md. Plan mode first. Stage B8: shop-to-salesman assignment and daily routes for one demo
district (Narayanganj) and one far district (Rangpur).

1. Travel times: OSRM table service from the local OSRM container (Bangladesh extract) with a
   time-of-day congestion factor (parameter, ASSUMPTION); haversine fallback labelled ESTIMATE.
   Never build a national dense matrix; partition by distributor.
2. Shops → distributors: min-cost assignment by road time with capacity (OR-Tools min-cost flow or MILP).
3. Territories: size-constrained k-means seeds, then a MILP refinement (OR-Tools CP-SAT or HiGHS) that
   balances workload (visits × service minutes by shop type + estimated travel) and sales potential
   (from F2) within ±10%, keeps territories compact and penalises moving shops from their current
   salesman (churn penalty).
4. Weekly beat calendar: spread each shop's visits across 6 working days by visits_per_month.
5. Daily routes: PyVRP (VRPTW: depot start/end, shift length, breaks, shop opening hours) with a time
   limit; OR-Tools routing as an alternative; nearest-neighbour fallback flagged as fallback.
6. Baseline "today" plan for comparison: territories by alphabetical shop code blocks and routes in
   code order (documented rule). Compare on identical shops and constraints.
7. Recalculate salesman targets (F2) from the new shop lists.
8. Metrics: km/day, shops/day, workload CV, potential CV, % shops visited at required frequency,
   worst-day minutes, cost per visit.
9. Solver validation appendix: run PyVRP on a few CVRPLIB X and Solomon instances and report gap to
   best-known (PUBLIC_BENCHMARK).

Tests: every shop assigned exactly once; required visits met or deferred with reason; no shift
violations; fallback works. Write docs/beats_results.md.
```

### B9 — Function 5: truck use and backhaul (Plan Mode)

```text
Read CLAUDE.md. Plan mode first. Stage B9: fill return trips.

1. Inputs (all SYNTHETIC/ASSUMPTION where not public): weekly outbound loads per lane from F3 flows;
   returns (1–3% of volume) and empty-carton reverse flow; supplier pickups (packaging suppliers in
   Gazipur/Narayanganj, imported chemicals via Chattogram port — ASSUMPTION); fleet list (own 7-tonne
   and 16-tonne trucks, hired 3PL trucks with rate card).
2. Load planning: bin packing by weight AND volume per carton type; choose truck size.
3. Routing: pickup-and-delivery VRP with time windows and heterogeneous fleet (OR-Tools; PyVRP where it
   supports the variant). Deliveries before pickups on rear-loading trucks; ±1 day flexibility on
   non-urgent orders as a parameter.
4. Consolidation / milk runs: merge distributor orders on fixed weekly days per zone.
5. Lane forecast: monthly tonnes per lane from the F1 forecast, exported as a table for 3PLs
   (origin, destination, week, tonnes, m³) — no prices or customer names.
6. Multi-shipper matching (demo): min-cost bipartite matching of our empty legs to simulated other
   shippers' loads.
7. Baseline: one-way trips, empty return (35% empty-km reference from the World Bank).
8. Metrics: % empty km, fill % (weight and volume), trips per month, Tk per tonne-km, CO₂, Tk saved.

Tests: capacities respected; every delivery served; pickups paired correctly; baseline vs plan on the
same demand. Write docs/backhaul_results.md.
```

### B10 — API surface and frontend contract

```text
Read CLAUDE.md. Stage B10: expose everything through the API. If the frontend has a draft contract
(apps/web contracts or MSW mocks), read it first and list differences before coding.

Endpoints (base /api/v1, RBAC + tenant scope on all, long work returns 202 {jobId}):
- Auth & platform: /auth/login, /auth/refresh, /auth/logout, /auth/me, /config, /jobs..., /audit,
  /parameters (GET, PATCH with reason; managers/admins only), /datasets (catalogue with labels).
- F1: POST /forecasts/run; GET /forecasts?product=&district=&scenario= (P10/P50/P90 for M1, M2, with
  source label and model version); GET /forecasts/leaderboard; GET /forecasts/drivers (SHAP text);
  GET /forecasts/map?product=&month= (district choropleth values).
- F2: POST /plans/{id}/allocate; GET /plans/{id}/targets (server-side paging/filter);
  GET /targets/{id} (ledger, reason card en/bn, SHAP); POST /targets/{id}/override (value + reason,
  If-Match); GET /plans/{id}/salesman-targets; GET /plans/{id}/fairness.
- F3 (one call per dashboard panel): POST /network/scenarios/run; GET /network/scenarios (cards: landed
  cost/carton, fill rate, inventory days, working capital, CO₂, delta vs baseline, best-in-row flags);
  GET /network/scenarios/{id}/flows (GeoJSON lines with volume and tier); GET /network/waterfall?scenario=;
  GET /network/tornado?scenario=; GET /network/montecarlo (distribution summaries per scenario);
  GET /network/frontier; GET /network/zones (winner per district + reason);
  POST /network/topsis (weights in → ranking + winner-change thresholds out).
- F4: POST /beats/optimize; GET /territories; GET /beats?salesman=&date= (ordered stops, times,
  GeoJSON path); GET /beats/metrics (before vs after); GET /beats/deferred.
- F5: POST /trucks/plan; GET /trucks/lanes (loaded/empty legs GeoJSON); GET /trucks/kpis (before vs
  after); GET /trucks/load-plans; GET /trucks/lane-forecast (3PL export, CSV with formula-safe cells).
- Plans & approval: create, compare, submit, approve, publish, restore (new version).
- Every numeric field: value, unit, type, period, source label.

Then: make contract → contracts/openapi.json; Schemathesis run; per-router tests (happy path, RBAC 403,
tenant isolation); job cancel end to end.
```

### B11 — Demo hardening and evidence pack

```text
Read CLAUDE.md and all docs/*_results.md. No new tuning.
1. scripts/run_demo_pipeline.py: one command that rebuilds processed data, synthetic panel, forecasts,
   targets, network scenarios, beats and truck plans, and seeds the DB. Print total runtime.
2. scripts/demo_smoke.py: login as manager, call every dashboard endpoint, check labels are present and
   numbers are non-empty.
3. docs/demo_evidence.md for the Kohinoor meeting:
   - what is real (public data, solver benchmarks, Kaggle validation) vs synthetic vs assumption;
   - forecast leaderboard on public data; F3 decision summary with the parameter table;
   - beats and backhaul before/after on synthetic data;
   - "Distribution spend Tk 82.15 crore (FY25, 12.7% of net sales); each 1% saved ≈ Tk 6.5 crore/year"
     with the source;
   - the data we ask Kohinoor for (36 months secondary sales for 2 territories, depot and distributor
     list with margins, 3 months of freight invoices) and pilot success criteria.
4. docs/limitations.md: targets ≠ sales; Kaggle data is foreign; synthetic panel; 2018-era freight
   tariffs; unverified Kohinoor facts; Open-Meteo free tier is non-commercial; covariates can hurt.
5. Security pass: pip-audit, gitleaks, RBAC tests, audit-log immutability. make lint test contract.
```

---

## 3. Troubleshooting prompts

- **Kaggle 403:** "Stop. Tell me which competition rules I must accept on kaggle.com. Do not retry other ways."
- **Kaggle auth error:** "Check that KAGGLE_API_TOKEN is set in the environment (print only whether it is set, never the value) and that kagglehub is a version that supports token auth."
- **Chronos-2 import or API error:** "Show the installed chronos-forecasting version and its documented Chronos-2 usage; fix the call to match. Keep CPU-only."
- **Suspiciously good forecast:** "Check for leakage: future weather actuals used as features at forecast time, lags crossing the origin, conformal calibration on test data."
- **MILP too slow:** "Print model size, aggregate demand to upazila, reduce candidate hubs, set a time limit, return the best feasible solution and gap."
- **Neon full:** "Print table sizes; keep national shops in parquet only; move big intermediate tables out of Postgres."
- **Scope creep:** "Re-read CLAUDE.md and this stage's goal. Remove anything not asked for."
- **Before committing:** "Run make lint, make test and make contract. List changed files and write a short commit message."

## 4. Commit checkpoints
`b0-skeleton` · `b1-data` · `b2-audit-reference` · `b3-synthetic` · `b4-db-auth-jobs` · `b5-forecast` · `b6-targets` · `b7-distribution` · `b8-beats` · `b9-backhaul` · `b10-api` · `b11-demo-ready`

## 5. Key sources behind the choices
- Chronos-2 (Apache-2.0, covariates, fev-bench leader); Moirai CC-BY-NC; TimesFM 3.0 non-commercial: model cards and fev-bench / TiRex-2 papers (see research report).
- PyVRP 0.22% average gap on CVRP X instances; neural routing solvers still several % worse on realistic instances (research report).
- World Bank, *Moving Forward: Connectivity and Logistics to Sustain Bangladesh's Success* (2019): truck tariffs, 35% empty trips, speeds.
- Kohinoor FY25 net sales and S&D expense: audited statements via amarstock / DSE.
- Comprehensive Retail Network Dataset of Bangladesh: Mendeley DOI 10.17632/mgzvngzng2.1; Data in Brief vol. 64 (2026), 112326.
