# Phase 1 Notes: Repo, database, public data and calendar

**Built:** repo skeleton, Neon schema (all section-5 tables + `admin_units.stats`), 11 idempotent ETL scripts + `report.py`, `run_all.py`, 25 tests. Every ETL run is recorded in `engine_runs` (params, inputs, code sha, outputs).

**Run**
```bash
cd backend && uv venv -p 3.12 .venv && VIRTUAL_ENV=.venv uv pip install -r requirements.lock.txt
.venv/bin/alembic upgrade head            # enables postgis, postgis_raster, h3, h3_postgis
.venv/bin/python -m etl.run_all           # full ETL, ~25 min; --from <step> to resume; --m5 for M5
.venv/bin/pytest -q                       # needs DATABASE_URL (Neon)
.venv/bin/uvicorn app.main:app            # /health, /about-data
```
`.env`: spec names (`DATABASE_URL`, `KAGGLE_*`, `JWT_SECRET`) or the legacy local names `neo_db_db_url`, `kagle_api_token` (aliases in `app/config.py`). Docker is not installed here; `docker/docker-compose.yml` is untested.

**Tables filled:** `admin_units` (1 division, 4 districts, 41 upazilas, 1 SCC, 333 unions, 19 pourashavas, 42 SCC wards), `h3_cells` (15,735 res-8, 52 features + tags), `pois` (1,435), `localities` (399), `ghats` (52), `shops` (38,314 Mendeley, `company_id NULL`), `flood_polygons` (6,685), `weather_daily` (74,046; 41 upazilas, 2022-01-01 → 2026-12-11), `calendar_events` (80), `cost_items` (34 seeds), `engine_runs`.

**Key numbers:** union/ward match rate 379/379 (100%); 13.58% of Mendeley rows (all outside Sylhet) dropped for missing GPS, 0% of Sylhet-labelled rows; reports in `reports/` (`union_match.csv`, `shop_counts_*.csv`, `phase_1_data_summary.json`).

**Known gaps (read before Phase 2)**
- **Population:** COD-PS 2022 is a USCB projection, so it was not used. Union/ward/upazila population = BBS Census 2022 *district* totals spread by Meta 2020 density, tag `estimated`. A machine-readable BBS union table was not found.
- **SCC wards 28–42:** no official or OSM geometry. The city was grown by buffer to 79.5 km² (`etl.yaml: scc_extension`, from news reports), and the new ring was split into 15 equal-area sectors. Tag `estimated`, `bbs_code` NULL, ward numbering arbitrary. Replace with the gazette map.
- **Pourashava wards:** not in any source. The 19 pourashavas are single base units.
- **Census indicators** are district-level only. Union boundaries are 2020 (geoBoundaries) vs 2025 upazilas; unions were reassigned to new upazilas by largest overlap.
- **OSM is thin** for beauty parlours (1), girls' hostels (3) and cosmetics shops (1).
- `haor_flag` = ≥50% flooded on 18/19 Jun 2022 (52% of cells): a flood-prone flag, not a true haor map.
- Flood polygons are whole parts touching the division (unclipped). M5 is not fetched (needs rules accepted + `--m5`).
- Bangladesh Bank remittance and BBS Poverty Map 2022 are not machine-readable. Affluence = Flowminder 2013 modelled income (rank); census remittance-household share is a district feature.

**Next phase needs:** `h3_cells.features` (population, shares, affluence, POI distances, flood), `weather_daily`, `calendar_events`, Mendeley `shops` as the shop universe (tier is still NULL), `config/` YAMLs. Phase 2 adds `products.yaml`, `simulator.yaml` and the `demo` company.
