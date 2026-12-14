# Demo evidence for the Kohinoor meeting

What the demo shows, what each number rests on, and what we need from Kohinoor to replace the
synthetic parts. Detailed results: `docs/forecast_results.md`, `docs/targets_results.md`,
`docs/distribution_results.md`, `docs/beats_results.md`, `docs/backhaul_results.md`. Limits:
`docs/limitations.md`. Rebuild everything with `uv run python scripts/run_demo_pipeline.py`. Check
the API with `uv run python scripts/demo_smoke.py`.

## Why it matters

Kohinoor's selling, marketing and distribution expense was **Tk 82.15 crore in FY25**, which is
**12.7% of net sales of Tk 646.97 crore** (year ended 30 June 2025; source: amarstock.com company
page, read 2026-12-13, see `data/reference/kohinoor_public.yaml`; not yet checked against the
audited annual report).

- A saving of 1% of net sales is about **Tk 6.5 crore a year**.
- A saving of 1% of this expense line is about Tk 0.82 crore a year. The line also holds
  marketing, so the share that is pure distribution is not public.

## What is real, synthetic or assumed

| Kind | Label | What |
| --- | --- | --- |
| Real Bangladeshi data | PUBLIC_DATASET | 37,432 shop locations in Narayanganj and Rangpur, with company target projections per shop (Mendeley retail network dataset). District boundaries, WorldPop population, OpenStreetMap markets and roads, Open-Meteo and BMD weather, one retailer's daily sales (Eid effect). |
| Method checks on foreign data | PUBLIC_BENCHMARK | Forecast backtests on M5 (US), Favorita (Ecuador), Rossmann (Germany), Walmart weather (US). Routing solver check on CVRPLIB and Solomon instances. Never presented as Bangladeshi results. |
| Kohinoor-like sales | SYNTHETIC | Monthly sales per district and product, and per shop in the two demo districts. Scaled to the FY25 net sales total. Built to show the method; it says nothing about real accuracy or savings. |
| Costs and operating rules | ASSUMPTION | 61 of 67 parameters (margins, hub costs, truck sizes, service times, own fleet size, supplier pickups). All editable in the app, each change audited. |
| Verified parameters | VERIFIED | Truck tariffs per tonne-km for 7 t and 16 t, 35% empty inter-district trips and 17 km/h average truck speed (World Bank, "Moving Forward", 2019). FY25 net sales and expense line (above). |

## F1 demand forecast (backtests)

Rule: a complex model is kept only if it beats the best simple baseline on the frozen backtest.
Scores are WAPE on held-out months, one month ahead (M1).

| Data | Label | Seasonal naive | Chosen model | Chosen WAPE |
| --- | --- | ---: | --- | ---: |
| M5 | PUBLIC_BENCHMARK | 0.145 | ensemble | 0.061 |
| Favorita | PUBLIC_BENCHMARK | 0.125 | Chronos-2 | 0.079 |
| Rossmann | PUBLIC_BENCHMARK | 0.063 | LightGBM | 0.055 |
| Walmart weather | PUBLIC_BENCHMARK | 0.291 | LightGBM without weather | 0.115 |
| Kohinoor-like | SYNTHETIC | 0.219 | AutoTheta (baseline kept) | 0.173 |

On the synthetic panel no complex model beat the baseline by the required margin, so the baseline
stays. On Walmart, the model without weather beat the model with weather: weather is not added by
default. Chosen models were picked on the test months, so their scores are slightly optimistic.

## F2 shop and salesman targets

- Shop potential model (on company projections, PUBLIC_DATASET, not sales): LightGBM R² (log)
  0.343 and Spearman 0.558, against 0.195 and 0.191 for the median baseline, with cross-validation
  by district.
- The district forecast was shared out to shops within sales-history limits for 40 of 40
  district-product plans. Every target shows its steps (plan share, potential, limits, rounding,
  manual change) and a fixed-text reason card in English and Bangla.
- Manual changes need a reason, are checked against the version the person read, and are written to
  the audit log.

## F3 distribution model comparison (SYNTHETIC demand, ASSUMPTION costs)

| Model | Cost per carton (Tk) | Monte Carlo 5% to 95% | Hubs |
| --- | ---: | --- | ---: |
| A Direct | 354.3 | 343 to 364 | 0 |
| B Three-tier | 513.5 | 502 to 526 | all lanes |
| C Hybrid (solver chooses) | 354.3 | 343 to 364 | 0 |

- TOPSIS with the default weights ranks A first. The middle distributor margin (3%, ASSUMPTION) is
  the main cost of B.
- Hubs start to pay only when lane demand is at most half of today's synthetic level, or when the
  middle margin is near zero (`docs/distribution_results.md`, "When do hubs pay?").
- The answer depends on these parameters, which are mostly ASSUMPTION:

| Parameter | Value | Tag |
| --- | --- | --- |
| Truck tariff 7 t / 16 t | USD 0.095 / 0.06 per tonne-km (2019) × 1.6 inflation | VERIFIED × ASSUMPTION |
| Empty inter-district trips | 35% | VERIFIED |
| Middle / end distributor margin | 3% / 8% of sales | ASSUMPTION |
| Hub fixed cost, capacity | Tk 3.5 lakh per month, 60,000 cartons | ASSUMPTION |
| Hub handling | Tk 4 per carton | ASSUMPTION |
| Holding cost, cost of capital | 21%, 12% a year | ASSUMPTION |
| Road distance | straight line × 1.3 | ASSUMPTION (ESTIMATE) |

## F4 territories and daily beats (Narayanganj and Rangpur, SYNTHETIC workload)

| Measure | Today (documented routine) | Plan |
| --- | ---: | ---: |
| Salesmen | 158 | 157 |
| Km per salesman-day | 73.7 | 7.4 |
| Shops per salesman-day | 7.4 | 38.4 |
| Shops visited at the required frequency | 18.6% | 96.6% |
| Cost per visit | Tk 186 | Tk 27 |
| Territories within ±10% of average workload | 100% | 92.9% |

"Today" is a weak baseline: shops visited in code order, without geography. Real beat sheets
would give a fairer comparison. 1,284 visits a week do not fit and are carried to the next week,
each with a reason. Solver check: PyVRP within 0 to 0.9% of the best known solutions on six
CVRPLIB and Solomon instances.

## F5 truck use and backhaul (SYNTHETIC loads, ASSUMPTION fleet and pickups)

| Measure | Baseline | Plan |
| --- | ---: | ---: |
| Trips per month | 286 | 152 |
| Weight fill | 63.8% | 71.4% |
| Empty km | 50.1% | 49.3% |
| Cost per month | Tk 1.10 crore | Tk 0.89 crore |
| Cost per tonne-km | Tk 36.6 | Tk 25.0 |
| Hired trips per month | 108 | 0 |

Saving on the synthetic case: Tk 21.1 lakh a month. 27 of 31 supplier pickups ride on returning
trucks. Empty km stays near 50% because most returns have nothing to carry; this is where shared
loads with other shippers (15 of 40 matched in a synthetic test) would help.

## What we ask Kohinoor for

1. **Secondary sales**, 36 months, monthly, by distributor (and by shop if available), for two
   territories. This replaces the synthetic panel and gives a real forecast backtest.
2. **Depot and distributor list** with locations, the territory each serves, and margins.
3. **Freight invoices**, 3 months: trip date, origin, destination, truck size, weight and cost.
   This replaces the 2019 tariffs and our fleet assumptions.
4. Beat sheets of the salesmen in the two territories, to replace the weak "today" baseline.

## Pilot success criteria (proposed, to agree with Kohinoor)

- Forecast: WAPE on 3 held-out months at least 10% better than seasonal naive, at district-product
  level, on Kohinoor's own sales.
- Targets: territory managers accept at least 80% of shop targets without a manual change.
- Beats: at least 90% of shops visited at the agreed frequency, with no more travel time than today.
- Trucks: at least 5% lower cost per tonne-km on the pilot lanes against the freight invoices.
- Everything audited: every number labelled, every manual change with a reason.
