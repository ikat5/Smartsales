# Phase 2 handover notes: sales simulator

## Run
```bash
cd backend
.venv/bin/python -m simulator.run        # ~2 min: demo company, products, top-up shops, sales, truth, plots
.venv/bin/pytest -v                      # 31 tests (6 new in tests/test_simulator.py)
```
Re-running is idempotent. Demo sales are deleted and rewritten, and synthetic shops are upserted on (company_id, source, ext_id). The same seed gives the same checksum (`9e3d88c407c18052`), which is stored in `engine_runs.outputs` (engine `etl.simulator`).

## What exists
- **Config:** `config/products.yaml` holds 12 SKUs (tag `estimated`) with a sensitivity profile. `config/simulator.yaml` holds every simulator setting (tag `simulated`).
- **Code:** `backend/simulator/sim.py` is the pure simulator: DataFrames in, DataFrames out, one seeded generator. `run.py` handles DB I/O. `plots.py` draws the plots.
- **DB:**
  - `companies` has slug `demo`.
  - `products` holds 12 rows for demo.
  - `shops` gains 2,095 rows with `source='simulator'`, `company_id=demo`, tag `simulated`, `attrs.synthetic=true`.
  - `sales_weekly` holds 955,546 rows for demo, 2023-01-02 to 2026-11-30 (205 weeks), tag `simulated`.
- **Storage format:** sparse. A missing row for a carried (shop, SKU) means 0 units. `stockout_flag` rows are censored: units sold < demand. `value` = qty × PTR.
- **Truth** (for Phase 4 validation), in `data/derived/simulator/*.parquet`:
  - `series`: tier, potential, area_mult, carried, stockout_rate per shop × SKU.
  - `shops`.
  - `weather_effect`.
  - `festival`, `festival_intensity`.
  - `trend`.
  - `promo`.
  - `scale`.
  - `area_drivers`.
  - `sales_with_truth`: true_expected and true_demand per stored row.
- **Reports:**
  - `reports/phase2_zero_share.png`, `phase2_seasonality.png`, `phase2_eid_peaks.png`, `phase2_pack_mix.png`.
  - `reports/phase_2_simulator_summary.json`.
  - `reports/phase_2_acceptance.txt`.
- **Docs:** `SIMULATOR_ASSUMPTIONS.md`, plain English.

## Key numbers
- **Volume:** expected 3,000.0 units/day; demand 2,997/day; sold 2,897/day.
- **Stockouts:** 4.0% of series-weeks.
- **Zero weeks:** the median zero-week share is 0.87 (tier A 0.78, B 0.89, C 0.96).
- **Coverage:** 3,000 covered shops (A 904, B 1,469, C 627); 24,334 carried series.
- **Eid:** pre-Eid weeks (−2, −1) index 1.08–1.52 by category, and every category is lower after Eid.
- **Pack mix:** the shampoo sachet share is 0.88 in the poorest affluence quintile and 0.59 in the richest.

## Known gaps / decisions
- `shops.tier` stays NULL for all shops. The true tier lives only in the truth parquet, so engines must infer it.
- Mendeley `shop_importance` / `shop_type` codes are anonymised. The tier mapping is an assumption, and `shop_type_multiplier` is flat (1.0).
- SCC wards have no NASA POWER point. They use the nearest upazila's weather (mapping built at run time).
- Weather has no rain effect. Monsoon access is the rain/flood channel.
- Lotion's Eid peak is weak because the 2023–26 Eids fall in Mar–Apr, when cold demand is fading. That is intended behaviour.
- The DB is now ~0.43 GB of the 1 GB Neon limit. `max_rows` in `simulator.yaml` guards growth.

## Next phase needs
- Read sales with `company_id` filter + join `products`; treat missing carried weeks as 0 and `stockout_flag` as censored.
- Carried set: series with any row (or use `series.parquet` only for validation, never as input).
- Validate recovered drivers against `data/derived/simulator/*.parquet`.
