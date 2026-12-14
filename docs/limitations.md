# Limitations

Read this before showing any number from the demo. Each point says what is weak and what would fix it.

## Data

- **Shop targets are not sales.** The Mendeley retail network dataset gives company target
  projections per shop. The shop potential model is trained on them, so it is a potential or
  allocation model, never a sales model. Fix: Kohinoor's secondary sales by shop.
- **The Kohinoor-like sales panel is synthetic.** It is built from public shop locations,
  population, weather and festival effects, and scaled to FY25 net sales. Forecast accuracy, target
  fairness, beat savings and truck savings on it show that the method runs, not what Kohinoor would
  get. Fix: 36 months of secondary sales for two territories.
- **Kaggle data is foreign.** M5 and Walmart (US), Favorita (Ecuador) and Rossmann (Germany) are used
  only to check forecast methods. Their scores are not Bangladeshi results. Competition rules forbid
  sharing the data; it stays in `data/raw` and is git-ignored.
- **Freight tariffs date from 2018-2019** (World Bank "Moving Forward", 2019). They are converted at
  an assumed Tk 120 per USD and raised by an assumed factor of 1.6. Fix: 3 months of freight
  invoices.
- **Kohinoor facts are only partly verified.** FY25 net sales and the selling, marketing and
  distribution expense come from a market-data site, not the audited report. The factory location
  is taken from the company address. Product groups (summer, winter, all-year) and the category
  split are ours. Durga Puja dates in the festival calendar are placeholders. Depots, distributors
  and margins are not known.
- **Open-Meteo's free tier is for non-commercial use only.** A commercial product needs a paid plan
  or BMD data.
- **Distances are estimates.** No road router (OSRM) runs here. Road km is the straight line times a
  circuity factor (1.3 between districts, 1.4 in town), labelled ESTIMATE.

## Models

- **Covariates can hurt.** On the Walmart weather backtest the model without weather was better
  than the model with weather. Weather and festival features are added only when the backtest
  shows a gain, and a no-weather model is always on the leaderboard.
- **On the synthetic panel the simple baseline (AutoTheta) won.** No complex model passed the rule
  set before the run.
- **The chosen forecast model was picked on the test months**, so its reported score is slightly
  optimistic.
- **The cold, normal and mild forecasts are the same** on the synthetic panel, because the chosen
  model uses no weather.
- **Driver texts can explain a different model** from the one that made the forecast. The API says
  so in a note when this happens.
- **Shop potential reasons (SHAP)** explain the potential model, not the target itself.

## Optimisers

- **F3:** most cost parameters are ASSUMPTION. The winner (A Direct) depends mainly on the middle
  distributor margin and lane size. Hubs are candidates we chose (divisional towns and Bogura).
- **F4:** the "today" baseline is weak: shops in code order, no geography. 1,284 visits a week do not
  fit and are carried over. Service time is the same for every shop. Workload balance is checked
  only within distributors that have two or more territories.
- **F5:** own fleet size, supplier pickups and other shippers' loads are ASSUMPTION or SYNTHETIC.
  Empty km stays near 50% in the plan because few return loads exist.
- Every optimiser has a time limit and a fallback, and reports its status and gap. A fallback answer
  is marked (`succeededWithFallback` jobs, `usedFallback` beats).

## Software

- Runs locally only. No hosting, no backups beyond Neon's own.
- API responses take 4 to 7 seconds from this machine because each Neon query takes about 1
  second. A database close to the API server would fix most of this.
- Pipelines (forecast, network, beats, trucks) run only for the demo tenant, one job at a time.
  Large results are files under `data/`, not database rows.
- About 25 frontend paths are not built yet (`docs/api_contract_differences.md`).
- Bangla texts (reason cards, feature labels) need review by a native speaker.
- Security pass (2026-12-14): `pip-audit` (run with `uvx`, not a project dependency) found no known
  vulnerabilities; the CPU build of torch could not be checked. `gitleaks` is not installed; instead
  a script checked that no value from `.env` appears in any file of the repository (none found).
