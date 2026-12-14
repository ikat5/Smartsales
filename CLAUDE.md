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
