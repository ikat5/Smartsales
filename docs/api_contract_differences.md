# API contract differences (B10)

The backend's OpenAPI (`contracts/openapi.json`, generated from the FastAPI schemas) is the source of
truth for the backend. The frontend was built against `contracts/openapi.yaml`, from mock data. This
page lists where the two differ, so the frontend can be moved over one screen at a time.

Both use the base path `/api/v1`, camelCase JSON, `{items, total, page, pageSize}` lists, RFC 9457
problem+json errors with `traceId`, and `202 {jobId}` for long work.

## Number format

| Frontend `Measured` | Backend `Measured` | Note |
| --- | --- | --- |
| `value`, `unit`, `type`, `period{start,end,grain}` | same | Backend `unit` is free text ("pieces", "BDT per carton"); the frontend enum (units, cartons, BDT, minutes, km, visits) is too narrow for F3 and F5. |
| `type`: historical_target, actual_sales, forecast, approved_target, feasible_production | `forecast_demand` instead of `forecast`; adds `metric` and `parameter` | CLAUDE.md names the type `forecast_demand`. KPIs and parameters are not one of the five business number types, so they get their own. |
| `source{kind: upload/model/manual/erp, ref, runId}` | `source{label, ref}` | Backend gives the data-honesty label (PUBLIC_DATASET, PUBLIC_BENCHMARK, SYNTHETIC, ASSUMPTION, PARTNER), which the frontend contract lacks. |
| `range{p10,p50,p90}`, `confidence` | `range` only | No calibrated confidence score exists. |

## Paths the backend has and the frontend does not

| Backend path | Purpose |
| --- | --- |
| `GET /datasets` | Dataset catalogue with licence, label and limits. |
| `GET /parameters`, `PATCH /parameters/{key}` | Cost and planning parameter table. A change needs a reason, needs a manager, owner or admin, and is written to the audit log. A changed VERIFIED value becomes ASSUMPTION. |
| `GET /forecasts/leaderboard`, `/forecasts/drivers`, `/forecasts/map` | F1 backtest scores, driver texts, district map. |
| `GET /plans/{id}/targets`, `/plans/{id}/targets/{targetId}`, `POST .../override` | F2 shop targets. These are under the plan because a target id belongs to one plan version. |
| `POST /plans/{id}/allocate` | Recalculate a draft plan's targets (job). |
| `GET /plans/{id}/kpis`, `/plans/{id}/salesman-targets`, `/plans/{id}/fairness` | F2 summaries. |
| `POST /plans/{id}/approve`, `/plans/{id}/reject` | Approval steps (the frontend has one `/decision`). |
| `/network/*` | F3: scenarios, flows (GeoJSON), cost waterfall, tornado, Monte Carlo, frontier, district winners, TOPSIS with own weights. |
| `GET /beats/metrics` | F4: today against the plan. |
| `/trucks/*` | F5: plan job, KPIs, trips and legs, load plans, lane forecast CSV. |

## Frontend paths with a different backend shape

| Frontend | Backend | Difference |
| --- | --- | --- |
| `GET /targets`, `GET /targets/{id}`, `POST /targets/{id}/override` | `/plans/{planId}/targets...` | Plan id in the path. Override needs `If-Match` with the etag from GET (428 without it, 412 if stale), and a reason. |
| `POST /targets/allocate` | `POST /plans/{id}/allocate` | Per plan version. |
| `GET /plans/{id}/compare/{otherId}` | `GET /plans/{id}/compare?other=` | Query parameter. |
| `POST /plans/{id}/decision` | `POST /plans/{id}/approve` or `/reject` | Separate actions, each with a reason. |
| `GET /beats/{salesmanId}/{date}` | `GET /beats?salesman=&date=&territory=` | Filters instead of path segments. |
| `GET /reports/fairness` | `GET /plans/{id}/fairness` | Per plan version. |
| `GET /forecasts/{productId}` | `GET /forecasts?product=` | SKU number, not a database id. |
| `GET /forecasts/scenarios` | `GET /forecasts?scenario=cold\|normal\|mild` | The three weather scenarios are a filter. |
| `GET /beats/workload` | `GET /beats/metrics` | Area-level KPIs; per-territory workload is not served yet. |

## Frontend paths not built in the backend yet

`/auth/tenants`, `/auth/select-tenant`, `PATCH /auth/me`, `/me/today`, `/uploads*`, `/coverage`,
`/manual-queue`, `/shops*`, `/territories/scorecard`, `/territories/rebalance`,
`GET|PATCH /territories/{id}`, `/salesmen`, `/targets/reconciliation`, `/targets/{id}/accept`,
`/production*`, `/plans/{id}/checklist`, `/plans/{id}/approvals`, `/exports*`,
`/reports/overview`, `/reports/kpis`, `/settings/*`.

The data behind most of these exists (shops, territories, salesmen and the audit log are in the
database), but the endpoints were not in the B10 list of the backend spec. They are the next
candidates, in the order the frontend uses them: `/shops`, `/salesmen`, `/territories/{id}`,
`/plans/{id}/approvals` (from the audit log), `/reports/overview`.

## Behaviour to know

- Pipelines run only for the demo tenant ("Kohinoor Demo"). For any other tenant a job fails with
  `PermissionError`. Result files are kept per tenant in `data/results/<tenant id>/`.
- A salesman sees only the shops, targets, beats and deferred visits of their own territories.
  Network, truck, forecast and parameter endpoints need permissions a salesman does not have.
- Distances in F3, F4 and F5 are straight line times a circuity factor (ESTIMATE). OSRM is not
  running.
- Response times are 4 to 7 seconds per call from this machine, because each database query to
  Neon takes about 1 second. A database near the API server would remove most of this.
