# Phase 4 handover notes: engines

## Run
```bash
cd backend
.venv/bin/python -m engines.run roads                   # once: road graph from the Geofabrik PBF (~20 s)
.venv/bin/python -m engines.run all --company demo      # forecast, hotspots, distribution, targets, routes (~2.3 min)
.venv/bin/python -m engines.benchmark                   # Kaggle FMCG smoke test -> benchmarks table (~50 s)
.venv/bin/pytest -v                                     # 82 tests
```
API: `POST /engines/{engine|all}/run` (202 + job), `GET /engines`, `/engines/runs`, `/engines/forecast`, `/forecast/metrics`,
`/forecast/shops/{id}`, `/hotspots?product_id=`, `/distribution`, `POST /distribution/what-if`, `/targets`,
`POST /targets/new-shop`, `/targets/export.csv`, `/routes`, `/benchmarks`. The worker (`python -m app.jobs`) runs the `engine_run` jobs.

## What exists
- Engines are pure modules in `backend/engines/` with typed inputs and outputs. `engines/run.py` loads company data (`data.py`), runs an engine, writes `data/derived/engine_cache/<company_id>/results/<engine>/` and records `engine_runs` (code hash, seed, params, input fingerprint, output summary).
- All parameters are in `config/engines.yaml` and `config/hotspot_profiles.yaml`. 9 cost seeds were added to `costs.yaml` (3 of them `quote_needed`).
- Demo timings (cached snapshot): forecast 34 s, hotspots 3 s, distribution 0.3 s, targets 15 s, routes 67 s. A cold snapshot load adds ~170 s once, because Neon transfers slowly.

## Results to state honestly
- **Forecast.** It beats SeasonalNaive at every level. Division × product × week WAPE: 0.110 vs SeasonalNaive 0.122 and MA(8) 0.116. Upazila: 0.318 vs 0.419.
  - Sparse series (ADIDA) only tie SeasonalNaive (1.836 vs 1.840), and MA(8) is better (1.820).
  - Against simulator truth, the series-level WAPE (1.544) is near the noise floor (1.524).
- **Kaggle FMCG smoke test.** It runs through the real validator, loader and forecast: series WAPE 0.290 vs SeasonalNaive 0.404. The data is a synthetic public set, labelled `benchmark`. M5 was not run (competition rules not accepted).
- **Distribution.** It picks full 3PL in all zones (−49% vs all-direct). This depends on 3 `quote_needed` costs, so the banner is on.
  - The own-warehouse DCF shows NPV −3.9 M BDT and IRR 5.1%. Owning only pays above a rent of 39.5 BDT/sqft/month; today's rent is 14.75.
- **Targets.** 10 salesmen and 4 supervisors; field cost is 4.4% of revenue. Territories are balanced to ±10% in every zone.
  - Workload ranges from ~40% to 115% of a month, because the spec's headcount formula ignores travel.
- **Routes.** OR-Tools gets 1 s per salesman-day. Normal season: 2,292 of 2,563 visits fit. Monsoon week: 818 of 1,285 fit, with 54 boat legs.

## Known gaps / decisions
- **Roads:** since 2026-12-18 the normal season uses OSRM when it runs (next section). Our own PBF graph (scipy Dijkstra, class speeds tagged `estimated`) serves the monsoon and is the fallback.
  - Monsoon = edges in cells where the 2022 flood share is ≥0.5 are removed, plus estimated boat edges between ghats within 20 km.
- **Gi\*:** computed with our own formula. esda's analytic z-scores were too small in a planted-cluster check. esda is still used for local Moran.
- **No statsforecast/shap:** Croston, ADIDA and SeasonalNaive are written in numpy. SHAP values come from LightGBM `pred_contrib` on a seeded sample of 4,000 series.
- **Not used yet:** salesmen and visits uploads (KPIs and route baselines use estimates), stock uploads, and future promotions (the forecast assumes none are planned).
- **Fixed a Phase 3 bug:** the shops upload crashed when no row needed GPS imputation. `DELETE /company/data` now also removes the engine cache.
- **Stale results:** results stay cached until the next run. Nothing re-runs the engines automatically after an upload.
- **API responses:** large (hotspot cells ~2 MB per product). Each request takes ~1.2 s, mostly Neon auth round trips.

## Next phase needs
- Read results only through `/engines/*`. Show `tag` on every number and the distribution `banner`. Label `/benchmarks` "public retail benchmark, not Sylhet data".
- After an upload or a profile change, enqueue `POST /engines/all/run` and poll `GET /jobs/{id}`.

## OSRM for the normal season (added 2026-12-18)

**Who routes what**

| Network | Engine | When OSRM is down |
|---|---|---|
| `normal` | OSRM (car profile, MLD) | road graph |
| `monsoon` | road graph: flooded roads removed, boats between ghats | no change |
| `monsoon_no_boat` | road graph: flooded roads removed | no change |

OSRM and the graph only give minutes, km and map lines. OR-Tools still decides the visit order.

**Run it** (Docker must already be running: `sudo systemctl start docker`)
```bash
cd backend
.venv/bin/python -m etl.osrm build                    # clip the Bangladesh PBF, then extract, partition, customize
.venv/bin/python -m etl.osrm serve                    # http://127.0.0.1:5000
.venv/bin/python -m engines.run distribution --company demo   # then targets, routes, inventory
.venv/bin/python -m etl.osrm_compare matrix           # validation report
.venv/bin/python -m etl.osrm_compare plan             # plans on both engines, same inputs; saves nothing to the app
.venv/bin/python -m etl.osrm stop
```

- **Data preparation:** `build` reads `bbox` from `config/etl.yaml` and adds `roads.bbox_pad_deg` from `config/engines.yaml`. It keeps `highway` ways and turn restrictions. It leaves ferries out, because the normal network is roads only. The source PBF is never changed.
- **One correction to the map data:** a leftover `construction` tag on a finished road is dropped (2 ways). It closed the Raniganj bridge on R241, open since 2022, and caused detours of about 110 km.
- **Reuse:** `data/derived/osrm/manifest.json` records the PBF hash, bbox, image, profile and file sizes. `build` does nothing while they match; `serve` refuses to start when they do not.
- **Limits:** every container runs with `--memory=3g --memory-swap=3g --cpus=2`, no restart policy, and the port bound to 127.0.0.1. `build` and `serve` print `free`, `df` and `docker ps` first, and stop when under 2 GB RAM is available or another container runs.
- **Settings:** `config/engines.yaml`, `roads.osrm`: `enabled`, `base_url`, `connect_timeout_s`, `request_timeout_s`, `fallback_to_graph`, `table_chunk`.
- **Fallback:** a refused connection, a timeout or an unusable answer switches that run to the graph with a warning in the log. `fallback_to_graph: false` stops with an error instead. A missing route is "unreachable", never zero.
- **Traceability:** every route, leg and map line names its `provider` (`osrm` or `graph`). Times carry `time_tag = estimated`. The targets, routes and distribution summaries name their source.
- **Map lines:** the routes result has a `paths` table and distribution has `links`. The road graph now also stores road shapes, so monsoon and fallback lines follow roads too.

**Know before using the numbers**
- OSRM's car speeds are fast for Sylhet: a median of 57 km/h between upazila centres, against 35 km/h in our graph. Neither is measured. With OSRM's speeds in the graph, the two agree within 1% (median).
- The normal season now uses the faster speeds and the monsoon the slower ones, so part of any normal-to-monsoon gap is the change of engine.
- OSRM's km are those of the fastest road; the graph's km are the shortest road. OSRM km are therefore higher (median +8%).
- The car profile does not use `track` and `path` ways (6,300 of 39,000 km). A salesman's motorbike may use them.
- In the monsoon, a shop whose roads are flooded is joined in a straight line to the nearest dry road at 10 km/h (existing rule). This is over 1 km for 78 of 858 visited demo shops, and up to 15 km.
- **Days with no visits cost nothing** since 2026-12-19. Older results still book the way from the base to the nearest dry road and back on such days; run the routes again to correct them (G-Squad monsoon week: 12,949 to 10,005 BDT).
