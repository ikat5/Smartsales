# Database audit (AUD-002)

Read on 2026-12-27 from the test branch, a copy of the live database. PostgreSQL 18, PostGIS 3.6 and H3 on Neon. Alembic revision `0008`, one straight line of 8 migrations.

## Tables

| Group | Tables |
|---|---|
| Public reference data | `admin_units`, `h3_cells`, `localities`, `pois`, `flood_polygons`, `ghats`, `weather_daily`, `calendar_events`, and 38,314 `shops` rows with no company |
| Accounts | `companies`, `users` |
| Master data | `products`, `shops`, `salesmen`, `dealers`, `markets`, `routes`, `route_shops`, `raw_materials` |
| Sales and stock | `sales_weekly`, `sales_daily`, `stock_weekly`, `liftings`, `stock_adjustments`, `production_days`, `production_inputs`, `production_outputs` |
| Field work | `sr_assignments`, `sr_targets`, `attendance`, `location_pings`, `visits`, `alerts` |
| Orders and money | `orders`, `order_lines`, `deliveries`, `returns`, `failed_pushes`, `dealer_cash` |
| System | `uploads`, `data_quality_reports`, `jobs`, `engine_runs`, `blobs`, `benchmarks`, `cost_items`, `vendor_quotes` |

Every company row carries `company_id` with a foreign key. Every fact carries `source_tag`. There is no row-level security: the API code does the separation.

## Reuse, no second table

- Shops, orders, order lines, deliveries and returns already exist. A shop's order uses the same tables.
- Photos can use `blobs`; notices can use `alerts`.
- New tables are needed only for the shop's request, the visit evidence, and the history of requests and orders.

## Risks

| Risk | Detail | Answer |
|---|---|---|
| Size | 504 MB in total. `sales_weekly` is 222 MB, nearly all of it the simulated `demo` company. Neon's free plan has a limit of about 0.5 GB; check the plan in the console. | Shrink photos in the browser, limit their number. Deleting `demo` on the live database frees the most. |
| Distance | A query takes 0.06 ms in the database and about 300 ms with the trip from this laptop. | Few round trips per request. Another database type would not help. |
| `orders.salesman_id` is required | A shop cannot order without a salesman. | Make it optional in migration `0009`; reports use a left join. |
| Pending shops | Engines and maps read every row of `shops`. | Keep requests in their own table until approval. |
| No history | A changed status overwrites the old one. | Event tables for requests and orders. |
| Wrong source label | Test companies hold made-up sales tagged `real`, because uploads get that tag. | They are deleted with the old companies. |
