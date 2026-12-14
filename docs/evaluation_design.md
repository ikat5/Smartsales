# Forecast evaluation design (Stage B5)

Frozen on 2026-12-14, before any forecasting model was run. Do not change it after seeing results;
if it must change, add a dated note that says what changed and why.

## What is forecast

Monthly units per series. M1 is the month after the forecast origin, M2 the month after that. The
origin is the last month whose sales are known. M1 and M2 are scored separately.

Synthetic panel: series = district x product (1,280), December 2021 to November 2026, label
SYNTHETIC. A series starts in its launch month; earlier rows are not history and are not scored.

## Backtest

- Test target months: the last 12 of each dataset (synthetic panel: December 2025 to November 2026).
  A forecast for month T at horizon h uses data up to T - h only.
- Calibration: the interval for month T is calibrated on the errors of the 6 target months that end
  at its origin T - h. Nothing after the origin is used.
- Ensemble weights: chosen on the 6 target months that end at the first M2 origin (synthetic panel:
  May to October 2025). No test month is used to choose anything inside a model.
- Every model is refitted at every origin. No hyperparameter search.
- Seed 20261214.

## Stock-outs

Sales in a stock-out month are below demand. LightGBM does not use such months as training labels.
Every model still sees the observed history. Scores are reported on months without a stock-out
(primary) and on all months. `latent_demand.parquet` is never read.

## What is known at forecast time

- Known in advance: month, festival days, series ids, and planned promotion and price
  (ASSUMPTION: promotions are planned before the month starts).
- Weather of the target month is NOT known. Models get the climate value: the median for that
  district and calendar month over 2015-2024. Training months use the weather that happened.
- Walmart has no 2015-2024 climate: the mean of the same calendar month before the origin.
- Three scenarios for the future: cold, normal and mild use the 25th, 50th and 75th percentile of
  temperature; hot-humid days follow temperature, cold days use the opposite percentile, humidity and
  rain stay at the median.

## Metrics

Over all scored series-months of a horizon:

| metric | definition |
| --- | --- |
| WAPE | sum \|actual - P50\| / sum \|actual\|. Zero denominator: reported as missing, with the reason |
| MASE | mean over series of MAE / in-sample seasonal-naive (12 month) MAE before the first test origin; series with no such scale are counted and left out |
| bias | sum P50 / sum actual |
| pinball | mean pinball loss at 0.1, 0.5 and 0.9, in units |
| coverage | share of actuals inside P10-P90 (target about 80%) |

P10 and P90 of every model get the same conformal calibration (on log1p values, so wide and narrow
series are comparable).

## Rule for replacing the baseline

Per dataset and horizon, the baseline is the best of seasonal naive, AutoETS and AutoTheta by test
WAPE. A model replaces it only if its WAPE is at least 5% lower (relative) AND its coverage is
between 70% and 90%. If no model passes, the baseline is used. Because the winner is picked on the
test months, its test score is slightly optimistic.

The leaderboard always includes LightGBM without weather features.

## Excluded rows

Partial first or last months of the public datasets are dropped before modelling. Every excluded
row is counted by reason in `docs/forecast_results.md`.
