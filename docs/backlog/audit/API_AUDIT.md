# API audit (AUD-004)

152 endpoints, listed from the running code on 2026-12-27 with the roles each one accepts. FastAPI, no version prefix. The website reaches them under `/api`. What each business area can and cannot do is in `FEATURE_GAP.md`.

- Request bodies are Pydantic models; a wrong value gives 422 with a message.
- Another company's or dealer's record gives 404 or 403.
- Reports share one frame with dates, search, grouping and CSV (`backend/app/report_frame.py`).
- Not there yet: paging on most lists, and a general key against sending the same request twice. GPS points and visits already handle a repeat.

## /about-data

| Method | Path | Roles |
|---|---|---|
| GET | `/about-data` | public |

## /admin

| Method | Path | Roles |
|---|---|---|
| GET | `/admin/companies` | admin |
| POST | `/admin/companies` | admin |
| GET | `/admin/companies/{cid}` | admin |
| DELETE | `/admin/companies/{cid}` | admin |
| DELETE | `/admin/companies/{cid}/data` | admin |
| PUT | `/admin/companies/{cid}/update-window` | admin |
| POST | `/admin/companies/{cid}/users` | admin |
| PUT | `/admin/costs/{key}` | admin |
| GET | `/admin/overview` | admin |
| DELETE | `/admin/users/{uid}` | admin |
| POST | `/admin/users/{uid}/password` | admin |
| POST | `/admin/vendor-quotes` | admin |

## /alerts

| Method | Path | Roles |
|---|---|---|
| GET | `/alerts` | company_user |
| POST | `/alerts/seen` | company_user |

## /auth

| Method | Path | Roles |
|---|---|---|
| POST | `/auth/demo` | public |
| POST | `/auth/login` | public |
| GET | `/auth/me` | signed-in |

## /benchmarks

| Method | Path | Roles |
|---|---|---|
| GET | `/benchmarks` | signed-in |

## /company

| Method | Path | Roles |
|---|---|---|
| GET | `/company` | company_user |
| DELETE | `/company/data` | company_user |
| PUT | `/company/profile` | company_user |
| GET | `/company/sales-history` | company_user |
| GET | `/company/shop-sales` | company_user |
| POST | `/company/weekly-update` | company_user |

## /costs

| Method | Path | Roles |
|---|---|---|
| GET | `/costs` | company_user |

## /engines

| Method | Path | Roles |
|---|---|---|
| GET | `/engines` | company_user |
| GET | `/engines/distribution` | company_user |
| POST | `/engines/distribution/what-if` | company_user |
| GET | `/engines/forecast` | company_user |
| GET | `/engines/forecast/metrics` | company_user |
| GET | `/engines/forecast/shops/{shop_id}` | company_user |
| GET | `/engines/hotspots` | company_user |
| POST | `/engines/hotspots/preview` | company_user |
| GET | `/engines/inventory` | company_user |
| GET | `/engines/inventory/assortment` | company_user |
| GET | `/engines/inventory/export.csv` | company_user |
| GET | `/engines/inventory/items` | company_user |
| GET | `/engines/inventory/overstock` | company_user |
| GET | `/engines/inventory/shops/{shop_id}` | company_user |
| GET | `/engines/inventory/stockout-risk` | company_user |
| GET | `/engines/products` | company_user |
| GET | `/engines/routes` | company_user |
| GET | `/engines/runs` | company_user |
| GET | `/engines/targets` | company_user |
| GET | `/engines/targets/export.csv` | company_user |
| POST | `/engines/targets/new-shop` | company_user |
| POST | `/engines/{engine}/run` | company_user |

## /factory

| Method | Path | Roles |
|---|---|---|
| POST | `/factory/import` | company_user |
| GET | `/factory/import/mappings` | company_user |
| POST | `/factory/import/preview` | company_user |
| GET | `/factory/production` | company_user, production |
| GET | `/factory/production/consumption` | company_user |
| GET | `/factory/production/options` | company_user, production |
| GET | `/factory/production/wastage` | company_user |
| PUT | `/factory/production/{day}` | company_user, production |
| GET | `/factory/raw-materials` | company_user, production |
| POST | `/factory/raw-materials` | company_user, production |
| PUT | `/factory/raw-materials/{raw_material_id}` | company_user, production |
| GET | `/factory/sr-targets` | company_user |
| PUT | `/factory/sr-targets` | company_user |
| DELETE | `/factory/sr-targets` | company_user |
| GET | `/factory/sr-targets/report` | company_user |
| GET | `/factory/stock/adjustments` | company_user, production |
| POST | `/factory/stock/adjustments` | company_user, production |
| DELETE | `/factory/stock/adjustments/{adj_id}` | company_user |
| GET | `/factory/stock/ledger` | company_user |

## /field

| Method | Path | Roles |
|---|---|---|
| GET | `/field/assignments` | company_user |
| PUT | `/field/assignments` | company_user |
| GET | `/field/coverage` | company_user |
| GET | `/field/day-routes` | company_user |
| GET | `/field/day-routes/{salesman_id}` | company_user |
| GET | `/field/live` | company_user |
| GET | `/field/live/{salesman_id}` | company_user |
| GET | `/field/markets` | company_user |
| POST | `/field/markets` | company_user |
| PUT | `/field/markets/{market_id}` | company_user |
| GET | `/field/markets/{market_id}` | company_user |
| PUT | `/field/markets/{market_id}/fence` | company_user |
| DELETE | `/field/markets/{market_id}/fence` | company_user |
| POST | `/field/markets/{market_id}/routes` | company_user |
| GET | `/field/reports/attendance` | company_user |
| GET | `/field/reports/breaches` | company_user |
| GET | `/field/reports/visit-time` | company_user |
| PUT | `/field/routes/{route_id}/shops` | company_user |
| GET | `/field/salesmen` | company_user |
| POST | `/field/salesmen` | company_user |
| PUT | `/field/salesmen/{salesman_id}` | company_user |
| POST | `/field/salesmen/{salesman_id}/login` | company_user |
| PUT | `/field/settings/demo-mode` | company_user |
| GET | `/field/settings/visit-time` | company_user |
| PUT | `/field/settings/visit-time` | company_user |
| GET | `/field/shops` | company_user |
| PUT | `/field/shops/{shop_id}/contact` | company_user |
| POST | `/field/sr/check-in` | sr |
| POST | `/field/sr/demo/reset` | sr |
| POST | `/field/sr/demo/step` | sr |
| POST | `/field/sr/directions` | sr |
| POST | `/field/sr/end-day` | sr |
| POST | `/field/sr/ping` | sr |
| POST | `/field/sr/pings` | sr |
| GET | `/field/sr/products` | sr |
| POST | `/field/sr/returns` | sr |
| GET | `/field/sr/route-map` | sr |
| GET | `/field/sr/routes` | sr |
| GET | `/field/sr/today` | sr |
| POST | `/field/sr/visits` | sr |
| POST | `/field/sr/visits/{visit_id}/end` | sr |

## /geo

| Method | Path | Roles |
|---|---|---|
| GET | `/geo/units` | signed-in |

## /health

| Method | Path | Roles |
|---|---|---|
| GET | `/health` | public |

## /jobs

| Method | Path | Roles |
|---|---|---|
| GET | `/jobs` | company_user |
| GET | `/jobs/{job_id}` | company_user |

## /products

| Method | Path | Roles |
|---|---|---|
| GET | `/products` | company_user |
| POST | `/products` | company_user |
| GET | `/products/{pid}` | company_user |
| PUT | `/products/{pid}` | company_user |
| DELETE | `/products/{pid}` | company_user |

## /reports

| Method | Path | Roles |
|---|---|---|
| GET | `/reports/alerts` | company_user |

## /trade

| Method | Path | Roles |
|---|---|---|
| GET | `/trade/cash` | company_user, dealer |
| POST | `/trade/cash` | company_user |
| DELETE | `/trade/cash/{entry_id}` | company_user |
| GET | `/trade/dealer/map` | company_user, dealer |
| GET | `/trade/dealer/orders` | company_user, dealer |
| GET | `/trade/dealer/orders/{order_id}` | company_user, dealer |
| POST | `/trade/dealer/orders/{order_id}/deliver` | company_user, dealer |
| GET | `/trade/dealers` | company_user |
| POST | `/trade/dealers` | company_user |
| GET | `/trade/dealers/{dealer_id}` | company_user, dealer |
| PUT | `/trade/dealers/{dealer_id}` | company_user |
| POST | `/trade/dealers/{dealer_id}/login` | company_user |
| PUT | `/trade/dealers/{dealer_id}/markets` | company_user |
| GET | `/trade/inbox` | dealer |
| GET | `/trade/inbox/orders/{order_id}` | dealer |
| GET | `/trade/liftings` | company_user |
| PUT | `/trade/liftings` | company_user |
| GET | `/trade/reports/daily-trade` | company_user |
| GET | `/trade/reports/dealer-lifting` | company_user |
| GET | `/trade/reports/failed-pushes` | company_user |
| GET | `/trade/reports/primary-vs-secondary` | company_user |
| GET | `/trade/reports/products-ordered` | company_user |
| GET | `/trade/reports/returns` | company_user |
| GET | `/trade/reports/sr-orders` | company_user |
| GET | `/trade/reports/top-sellers` | company_user |
| GET | `/trade/supply-map` | company_user |

## /uploads

| Method | Path | Roles |
|---|---|---|
| POST | `/uploads` | company_user |
| GET | `/uploads` | company_user |
| GET | `/uploads/templates` | public |
| GET | `/uploads/templates/{kind}.csv` | public |
| GET | `/uploads/{upload_id}` | company_user |
| POST | `/uploads/{upload_id}/confirm` | company_user |

## /vendor-quotes

| Method | Path | Roles |
|---|---|---|
| GET | `/vendor-quotes` | company_user |

## /vendors

| Method | Path | Roles |
|---|---|---|
| GET | `/vendors` | company_user |
