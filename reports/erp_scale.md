# ERP Scale Check Report (Ticket #30 / A8 — SRS NFR-05, NFR-10)

**Target:** Report p95 < `2000 ms` (`report_p95_target_s` in `config/erp.yaml`).

## 1. Environment & Transparency

Timings below were measured against local **PostgreSQL 17.12 + PostGIS** (`ss-pg`, database `ss_a8`, 1 warm-up + 10 timed iterations per endpoint via FastAPI `TestClient`) because no Neon branch credentials (`NEON_API_KEY` / Neon `DATABASE_URL`) are configured in this workspace. All 15 currently mounted ERP report endpoints on `main` were benchmarked (16 test cases total, including both `group=overall` and worst-case `group=person` for `/factory/sr-targets/report`). Upcoming Lane B endpoints (B3 `/trade/reports/lifting`, `/trade/reports/daily-summary` and B6 `/trade/reports/primary-vs-secondary`, `/trade/reports/returns`) are auto-detected by `scale_check.py` and will be timed automatically once those PRs merge.

Re-run against a Neon branch once `DATABASE_URL` points to Neon:
```bash
cd backend && DATABASE_URL='postgresql+psycopg://<neon-user>:<pass>@<neon-host>/<db>?sslmode=require' alembic upgrade head && python -m simulator.erp.scale_seed --company scale-check-demo --reset && python -m simulator.erp.scale_check --company scale-check-demo --warmup 1 --iterations 10
```

## 2. Deterministic Seeded Dataset (`source_tag='simulated'`, `seed=20261220`)

| Table | Rows |
| --- | ---: |
| `products` | 100 |
| `dealers` | 100 |
| `salesmen` | 1,500 |
| `markets` | 100 |
| `routes` | 200 |
| `shops` | 3,000 |
| `route_shops` | 3,000 |
| `raw_materials` | 12 |
| `production_days` | 30 |
| `production_inputs` | 180 |
| `production_outputs` | 600 |
| `stock_adjustments` | 160 |
| `liftings` | 3,000 |
| `dealer_cash` | 1,200 |
| `sr_assignments` | 45,000 |
| `sr_targets` | 15,000 |
| `attendance` | 42,355 |
| `visits` | 150,000 |
| `orders` | 60,000 |
| `order_lines` | 120,000 |
| `deliveries` | 48,000 |
| `failed_pushes` | 15,000 |
| `returns` | 3,000 |
| `location_pings` | 180,000 |
| `alerts` | 26,633 |

## 3. Report Latency: Before (`0006`) vs After (`0007_scale_indexes`)

| Report | Endpoint | HTTP | Rows | Before p50 (ms) | Before p95 (ms) | After p50 (ms) | After p95 (ms) | After max (ms) | Status |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| RPT-01 Raw material consumption (30d) | `/factory/production/consumption` | 200 | 180 | 8.5 | 9.4 | 8.6 | 9.1 | 9.2 | **PASS** |
| RPT-02 Production wastage (30d) | `/factory/production/wastage` | 200 | 30 | 6.1 | 6.5 | 5.8 | 7.2 | 7.7 | **PASS** |
| RPT-03 Company stock ledger (30d) | `/factory/stock/ledger` | 200 | 100 | 79.2 | 126.3 | 80.6 | 144.7 | 194.2 | **PASS** |
| A7 SR target achievement (30d, overall) | `/factory/sr-targets/report` | 200 | 100 | 1329.1 | 1384.7 | 649.5 | 697.5 | 719.4 | **PASS** |
| A7 SR target achievement (30d, person) | `/factory/sr-targets/report` | 200 | 84,886 | 3177.5 | 3338.9 | 2467.2 | 2538.8 | 2548.9 | **FAIL** |
| RPT-07 SR orders (1d default, person) | `/trade/reports/sr-orders` | 200 | 1,500 | 101.3 | 104.7 | 101.9 | 103.9 | 104.1 | **PASS** |
| RPT-07 Products ordered (7d) | `/trade/reports/products-ordered` | 200 | 100 | 271.7 | 288.2 | 265.5 | 270.0 | 271.4 | **PASS** |
| RPT-08 Top sellers per route (7d) | `/trade/reports/top-sellers` | 200 | 600 | 440.7 | 452.7 | 417.6 | 425.1 | 425.9 | **PASS** |
| RPT-09 Failed pushes (7d) | `/trade/reports/failed-pushes` | 200 | 100 | 59.9 | 63.0 | 56.4 | 57.5 | 57.8 | **PASS** |
| RPT-13/14 Attendance (7d, person) | `/field/reports/attendance` | 200 | 1,500 | 650.2 | 735.1 | 582.7 | 629.5 | 660.4 | **PASS** |
| RPT-12 Geofence breaches (7d, person) | `/field/reports/breaches` | 200 | 210 | 35.1 | 36.5 | 35.1 | 49.0 | 55.6 | **PASS** |
| RPT-11 Visit time vs orders (7d, person) | `/field/reports/visit-time` | 200 | 1,500 | 336.4 | 385.8 | 343.4 | 377.6 | 379.8 | **PASS** |
| RPT-15 Live SR list (1,500 SRs today) | `/field/live` | 200 | 1,500 | 209.4 | 250.1 | 46.5 | 48.3 | 48.9 | **PASS** |
| C4 Live single-SR day & adherence | `/field/live/21` | 200 | 7 | 6.7 | 7.1 | 6.5 | 7.3 | 7.4 | **PASS** |
| F4 Alerts report (7d, overall) | `/reports/alerts` | 200 | 36 | 328.4 | 335.4 | 326.0 | 364.8 | 377.1 | **PASS** |
| F4 Management alert feed (limit=50) | `/alerts` | 200 | 50 | 10.5 | 11.7 | 8.4 | 9.4 | 9.5 | **PASS** |

## 4. Additive Indexes Added (`0007_scale_indexes.py`)

| Index | Target | Purpose |
| --- | --- | --- |
| `ix_visits_company_left_at` | `visits(company_id, left_at)` | Filters ended visits (`left_at IS NOT NULL`) per tenant for visit-time reports (RPT-11). |
| `ix_visits_company_visit_ts` | `visits(company_id, visit_ts)` | Supports company-wide date-range visit queries without requiring a leading salesman_id. |
| `ix_alerts_company_kind_day_salesman` | `alerts(company_id, kind, day, salesman_id)` | Eliminated the 26,623-row seq scan and 202 ms JIT overhead in `/field/live` (5.2x p95 speedup: 250.1 ms -> 48.3 ms) and speeds `/field/reports/breaches` + `sync_breach`. |
| `ix_alerts_company_seen_at` | `alerts(company_id, seen_at)` | Speeds `unread_count` (`company_id = :cid AND seen_at IS NULL`) on `/alerts` and 30s bell polling. |
| `ix_order_lines_company_order` | `order_lines(company_id, order_id)` | Avoids full-table `order_lines` scans across tenants when joining filtered `orders` in trade & SR-target reports. |
| `ix_sr_assignments_company_salesman_day` | `sr_assignments(company_id, salesman_id, day)` | Supports `DISTINCT ON (salesman_id) ... ORDER BY salesman_id, day DESC` in `/factory/sr-targets/report` and per-SR-day joins. |
| `ix_liftings_company_product_day` | `liftings(company_id, product_id, day)` | Supports product-level stock ledger and upcoming B6 primary-vs-secondary queries. |
| `ix_liftings_company_dealer_day` | `liftings(company_id, dealer_id, day)` | Supports dealer-level lifting and upcoming B3/B6 trade reports. |
| `ix_returns_company_product_day` | `returns(company_id, product_id, day)` | Supports product-level stock ledger and upcoming B6 RPT-10 returns queries. |
| `ix_route_shops_company_shop` | `route_shops(company_id, shop_id)` | Supports reverse `shop_id -> route_id` lookup during geofence breach detection (`ROUTE_SQL`). |

## 5. Analysis & Remaining Notes

- **15 of 16 benchmark cases pass `p95 < 2000 ms`** (all 15 mounted endpoints pass in their default grouping, with max default p95 = `697.5 ms`).
- **`/field/live` (1,500 SRs)** improved **5.2x** (`250.1 ms -> 48.3 ms` p95): adding `ix_alerts_company_kind_day_salesman` dropped the planner cost estimate on `SubPlan 2` from `983,014` to index-lookup range, eliminating both the 26,623-row `alerts` seq scan and 202 ms of PostgreSQL LLVM JIT compilation.
- **`/factory/sr-targets/report` (30d, default `group=overall`)** improved **2.0x** (`1,384.7 ms -> 697.5 ms` p95) after replacing the 84,886-iteration correlated `admin_units` subquery in `_ACHIEVEMENT_SQL` with a `LEFT JOIN` and adding `ix_order_lines_company_order` + `ix_sr_assignments_company_salesman_day`.
- **Remaining gap — `/factory/sr-targets/report` (30d, `group=person`, 84,886 rows):** improved from `3,338.9 ms` to `2,538.8 ms` p95 (-24%), still `538.8 ms` above the `2,000 ms` target. Profiling shows SQL+DataFrame fetch is now ~600 ms, while ~1,940 ms is spent in Python (`report_frame.build` pandas groupby + dict construction + FastAPI `jsonable_encoder` serializing 84,886 unpaginated rows / 19.1 MB JSON). Root cause is unpaginated `SR x SKU` payload size rather than missing indexes; adding server-side pagination (e.g., `limit`/`offset`) or streaming JSON in a follow-up will bring even this 85k-row stress query under 1 s.
- **`/field/reports/attendance` (`629.5 ms` p95) and `/reports/alerts` (`364.8 ms` p95)** both pass `< 2,000 ms`; `EXPLAIN ANALYZE` shows their main remaining cost is `market_region()` running as a correlated subquery per row (600k–1M shared buffer hits). Pre-aggregating market regions in a CTE would cut those further if Neon network/CPU headroom ever tightens.
