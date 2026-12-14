"""Stage B5: backtest every model on every dataset, then forecast the synthetic panel.

Run: make forecast   (--reuse keeps cached backtest predictions; --datasets picks a subset)
"""

import argparse
import logging
import math
from datetime import date
from pathlib import Path
from typing import Any

import pandas as pd
import polars as pl
from huggingface_hub import constants

from smartsales.forecast import backtest, baselines, chronos, drivers, ensemble, gbm, public
from smartsales.forecast.dataset import SCENARIOS, SEED, Dataset, months, synthetic
from smartsales.forecast.metrics import calibrate, naive_scale, replaces, score, wape
from smartsales.forecast.reconcile import COUNTRY, nodes, reconcile
from smartsales.registry.manifest import file_hash, git_commit, write_manifest

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "data" / "interim" / "forecast_cache"
DATASETS = ("synthetic", "m5", "favorita", "rossmann", "walmart")
PACKAGES = ["lightgbm", "statsforecast", "mlforecast", "hierarchicalforecast",
            "chronos-forecasting", "torch"]  # fmt: skip
LICENCES = {
    "lightgbm": "MIT",
    "statsforecast": "Apache-2.0",
    "mlforecast": "Apache-2.0",
    "hierarchicalforecast": "Apache-2.0",
    "chronos-forecasting": "Apache-2.0",
    "amazon/chronos-2": "Apache-2.0",
    "amazon/chronos-bolt-base": "Apache-2.0",
}
log = logging.getLogger("smartsales.forecast")

Preds = dict[str, pd.DataFrame]


def evaluate(data: Dataset, raw: Preds) -> dict[str, Any]:
    """Ensemble, calibrate, score and pick one model per horizon."""
    preds = backtest.with_actuals(data, raw)
    window = backtest.weight_months(data)
    weights = {
        h: ensemble.choose({n: p[p["h"] == h] for n, p in preds.items()}, window)
        for h in backtest.HORIZONS
    }
    preds["ensemble"] = pd.concat(
        [
            ensemble.combine({n: preds[n][preds[n]["h"] == h] for n in weights[h]}, weights[h])
            for h in backtest.HORIZONS
        ],
        ignore_index=True,
    )
    calibrated = {name: calibrate(p) for name, p in preds.items()}

    test = backtest.test_months(data)
    seen = data.frame[data.frame["ds"] <= test[0] - months(2)]
    scale = naive_scale(seen)
    board: list[dict[str, Any]] = []
    winners: dict[int, str] = {}
    for h in backtest.HORIZONS:
        scores = {}
        for name, table in calibrated.items():
            rows = table[(table["h"] == h) & table["ds"].isin(test)]
            clean = rows[~rows["stockout"]]
            scores[name] = score(clean, scale)
            board.append(
                {"dataset": data.name, "label": data.label, "horizon": h, "model": name}
                | scores[name]
                | {"wape_all_months": score(rows, scale)["wape"]}
            )
        errors = {n: math.inf if (w := s["wape"]) is None else float(w) for n, s in scores.items()}
        base = min(baselines.NAMES, key=errors.__getitem__)
        passing = [
            n for n in scores if n not in baselines.NAMES and replaces(scores[n], scores[base])
        ]
        winners[h] = min(passing, key=errors.__getitem__) if passing else base
        for row in board:
            if row["dataset"] == data.name and row["horizon"] == h:
                row["best_baseline"] = base
                row["passes_rule"] = row["model"] in passing
                row["chosen"] = row["model"] == winners[h]
    return {
        "preds": preds,
        "calibrated": calibrated,
        "weights": weights,
        "board": board,
        "winners": winners,
        "excluded": data.excluded,
    }


# --- synthetic panel: aggregates, reconciliation and the production forecast -------------------


def aggregated(data: Dataset) -> Dataset:
    """Division and national series per product, for base forecasts above district level."""
    frame = data.frame
    parts = []
    for columns in (["division"], []):
        summed = frame.groupby([*columns, "sku_id", "ds"], as_index=False)["y"].sum(min_count=1)
        node = COUNTRY + "/" + summed["division"] if columns else COUNTRY
        parts.append(summed.assign(node=node))
    table = pd.concat(parts, ignore_index=True)
    table["unique_id"] = table["node"] + "#" + table["sku_id"].astype(str)
    table["stockout"] = False
    return Dataset(name="aggregates", label=data.label, frame=table, future=[])


def aggregate_forecasts(data: Dataset, origins: list[pd.Timestamp]) -> pd.DataFrame:
    """node, sku_id, ds, h, p50 from AutoETS at every origin."""
    upper = aggregated(data)
    parts = []
    for origin in origins:
        preds = baselines.predict(upper, origin)["auto_ets"]
        for h in backtest.HORIZONS:
            parts.append(preds[preds["ds"] == origin + months(h)].assign(h=h))
    out = pd.concat(parts, ignore_index=True)
    out[["node", "sku_id"]] = out["unique_id"].str.split("#", expand=True)
    out["sku_id"] = out["sku_id"].astype(int)
    return out[["node", "sku_id", "ds", "h", "p50"]]


def node_table(rows: pd.DataFrame, value: str) -> pd.Series:
    """value of every node and month, from district rows of one product."""
    table = nodes(rows, value)[0]
    return table.set_index(["unique_id", "ds"])["y"]


def residual_frame(past: pd.DataFrame, upper: pd.DataFrame, origin: pd.Timestamp) -> pd.DataFrame:
    """Actuals and forecasts per node for months already known at the origin."""
    past = past[past["ds"] <= origin]
    actual, fitted = node_table(past, "y"), node_table(past, "p50")
    given = upper[upper["ds"] <= origin].set_index(["node", "ds"])["p50"]
    given.index.names = ["unique_id", "ds"]
    fitted.update(given.reindex(fitted.index).dropna())
    return pd.DataFrame({"y": actual, "model": fitted}).reset_index()


def reconcile_all(
    hat: pd.DataFrame, past: pd.DataFrame, upper: pd.DataFrame, extra: pd.DataFrame | None = None
) -> pd.DataFrame:
    """Reconcile district forecasts product by product, horizon by horizon, month by month."""
    parts = []
    for (sku, h, ds), rows in hat.groupby(["sku_id", "h", "ds"]):
        rows = rows.reset_index(drop=True)
        history = past[(past["sku_id"] == sku) & (past["h"] == h)]
        known = upper[(upper["sku_id"] == sku) & (upper["h"] == h)]
        base = known[known["ds"] == ds].rename(columns={"node": "unique_id"})
        if extra is not None:  # carry the weather scenario up to the aggregate base forecasts
            shift = extra[(extra["sku_id"] == sku) & (extra["h"] == h) & (extra["ds"] == ds)]
            move = node_table(shift, "shift").reset_index()
            base = base.merge(move, on=["unique_id", "ds"], how="left")
            base["p50"] = (base["p50"] + base["y"].fillna(0)).clip(lower=0)
        origin = ds - months(int(h))
        parts.append(reconcile(rows, base, residual_frame(history, known, origin)))
    return pd.concat(parts, ignore_index=True)


def with_keys(data: Dataset, preds: pd.DataFrame) -> pd.DataFrame:
    keys = data.frame[["unique_id", "ds", "district", "division", "sku_id"]]
    return preds.merge(keys, on=["unique_id", "ds"], how="left")


def reconciliation_check(
    data: Dataset, result: dict[str, Any], upper: pd.DataFrame
) -> list[dict[str, Any]]:
    """Test-month WAPE before and after MinT, at each level."""
    test = backtest.test_months(data)
    chosen = pd.concat(
        [
            result["calibrated"][m][result["calibrated"][m]["h"] == h]
            for h, m in result["winners"].items()
        ]
    )
    past = with_keys(data, chosen)
    hat = past[past["ds"].isin(test)]
    after = reconcile_all(hat, past, upper)
    out = []
    for h in backtest.HORIZONS:
        for level, columns in (
            ("district", ["division", "district"]),
            ("division", ["division"]),
            ("national", []),
        ):
            row: dict[str, Any] = {"horizon": h, "level": level}
            for name, table in (("before", hat), ("after", after)):
                sums = (
                    table[table["h"] == h].groupby([*columns, "sku_id", "ds"])[["y", "p50"]].sum()
                )
                row[name] = wape(sums["y"].to_numpy(), sums["p50"].to_numpy())
            out.append(row)
    return out


def production(data: Dataset, result: dict[str, Any], upper: pd.DataFrame, out: Path) -> None:
    """The next two months, three weather scenarios, reconciled, with drivers."""
    origin = data.frame.loc[data.frame["y"].notna(), "ds"].max()
    lags = gbm.history_features(data)
    fitted = gbm.fit(data, origin, lags)
    (out / "boosters").mkdir(parents=True, exist_ok=True)
    for (h, q), booster in fitted.boosters.items():
        booster.save_model(out / "boosters" / f"lgbm_h{h}_q{int(q * 100)}.txt")

    cache: dict[tuple[str, str], pd.DataFrame] = {}

    def member(name: str, scenario: str) -> pd.DataFrame:
        if name not in ("lgbm", "chronos2"):
            scenario = "normal"  # this model does not use weather
        if (name, scenario) not in cache:
            if name == "lgbm":
                table = fitted.predict(scenario)
            elif name == "lgbm_noweather":
                table = gbm.fit(data, origin, lags, weather=False).predict()
            elif name in chronos.MODELS:
                table = chronos.predict(name, data, origin, scenario)
            else:
                table = baselines.predict(data, origin)[name]
            cache[name, scenario] = table
        return cache[name, scenario]

    def model_forecast(name: str, h: int, scenario: str) -> pd.DataFrame:
        target = origin + months(h)
        if name == "ensemble":
            weights = result["weights"][h]
            parts = {n: member(n, scenario) for n in weights}
            table = ensemble.combine(parts, weights)
        else:
            table = member(name, scenario)
        return table[table["ds"] == target].assign(h=h)

    history = with_keys(
        data,
        pd.concat(
            [result["preds"][m][result["preds"][m]["h"] == h] for h, m in result["winners"].items()]
        ),
    )
    ahead: dict[str, pd.DataFrame] = {}
    for scenario in SCENARIOS:
        parts = []
        for h, name in result["winners"].items():
            new = model_forecast(name, h, scenario).assign(y=float("nan"), stockout=False)
            past = result["preds"][name]
            widened = calibrate(pd.concat([past[past["h"] == h], new], ignore_index=True))
            parts.append(widened[widened["ds"] == origin + months(h)])
        ahead[scenario] = with_keys(data, pd.concat(parts, ignore_index=True))

    calibrated_past = with_keys(
        data,
        pd.concat(
            [
                result["calibrated"][m][result["calibrated"][m]["h"] == h]
                for h, m in result["winners"].items()
            ]
        ),
    )
    assert len(history) == len(calibrated_past)
    base = ahead["normal"].set_index(["unique_id", "h"])["p50"]
    names = data.frame[["sku_id", "category"]].drop_duplicates()
    product_names = pd.read_csv(ROOT / "data" / "reference" / "demo_products.csv")
    names = names.merge(product_names[["sku_id", "name"]], on="sku_id")
    tables = []
    for scenario, hat in ahead.items():
        shift = hat.assign(
            shift=hat["p50"]
            - base.reindex(pd.MultiIndex.from_frame(hat[["unique_id", "h"]])).to_numpy()
        )
        coherent = reconcile_all(hat, calibrated_past, upper, extra=shift)
        why = pd.concat(
            [drivers.describe(fitted, h, scenario).assign(h=h) for h in backtest.HORIZONS]
        )
        coherent = coherent.merge(why, on=["unique_id", "ds", "h"], how="left")
        tables.append(coherent.assign(scenario=scenario))
    forecasts = pd.concat(tables, ignore_index=True).merge(names, on="sku_id", how="left")
    forecasts["drivers"] = [
        [f"{name} {text.split(': ')[0]} in {district}: {text.split(': ', 1)[1]}" for text in found]
        for name, district, found in zip(
            forecasts["name"], forecasts["district"], forecasts["drivers"], strict=True
        )
    ]
    forecasts = forecasts.rename(columns={"ds": "month", "h": "horizon", "name": "product"})
    forecasts["model"] = forecasts["horizon"].map(result["winners"])
    forecasts = forecasts.assign(
        origin=origin,
        unit="pieces",
        period_type="month",
        number_type="forecast_demand",
        drivers_model="lgbm",
        source_label=data.label,
    )
    columns = [
        "district", "division", "sku_id", "product", "category", "origin", "month", "horizon",
        "scenario", "p10", "p50", "p90", "unit", "period_type", "number_type", "model",
        "drivers", "drivers_model", "source_label",
    ]  # fmt: skip
    ordered = forecasts[columns].sort_values(
        ["scenario", "horizon", "district", "sku_id"], ignore_index=True
    )
    ordered.to_parquet(out / "forecasts.parquet")


# --- report ----------------------------------------------------------------------------------


def number(value: Any, digits: int = 3) -> str:
    return "n/a (zero denominator)" if value is None or pd.isna(value) else f"{value:.{digits}f}"


def dataset_section(name: str, result: dict[str, Any]) -> list[str]:
    board = pd.DataFrame(result["board"])
    lines = [f"## {name} ({board['label'].iat[0]})", ""]
    if result["excluded"]:
        lines += [
            "Excluded before modelling: "
            + "; ".join(f"{r}: {n:,}" for r, n in result["excluded"].items())
            + ".",
            "",
        ]
    for h, rows in board.groupby("horizon"):
        chosen = result["winners"][h]
        lines += [
            f"### M{h}: {int(rows['rows'].iat[0]):,} scored series-months",
            "",
            "| model | WAPE | WAPE all months | MASE | bias | pinball | coverage | passes rule |",
            "| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |",
        ]
        for r in rows.sort_values("wape").itertuples():
            passes = (
                "baseline" if r.model in baselines.NAMES else ("yes" if r.passes_rule else "no")
            )
            mark = f"**{r.model}**" if r.chosen else r.model
            lines.append(
                f"| {mark} | {number(r.wape)} | {number(r.wape_all_months)} | {number(r.mase)} "
                f"| {number(r.bias)} | {number(r.pinball, 1)} "
                f"| {number(r.coverage, 2)} | {passes} |"
            )
        by_model = rows.set_index("model")["wape"]
        naive, best = by_model["seasonal_naive"], by_model.min()
        verdict = (
            f"The best model ({by_model.idxmin()}) beats seasonal naive by {1 - best / naive:.0%}."
            if best < naive
            else "No model beats seasonal naive."
        )
        lines += [
            "",
            f"Best baseline: {rows['best_baseline'].iat[0]}. Chosen: **{chosen}**. {verdict}",
            "Ensemble weights: "
            + ", ".join(f"{m} {w:.1f}" for m, w in result["weights"][h].items())
            + ".",
            "",
        ]
    return lines


def weather_note(result: dict[str, Any]) -> list[str]:
    """Say plainly when the three weather scenarios cannot differ."""
    same = [
        f"M{h}"
        for h, chosen in result["winners"].items()
        if not {"lgbm", "chronos2"}
        & set(result["weights"][h] if chosen == "ensemble" else [chosen])
    ]
    if not same:
        return []
    return [
        f"The model chosen for {' and '.join(same)} does not use weather, so its cold, normal and",
        "mild forecasts are identical. The driver texts in `forecasts.parquet` explain the",
        "LightGBM model, not the chosen one.",
        "",
    ]


def write_report(results: dict[str, dict[str, Any]], checks: list[dict[str, Any]]) -> None:
    lines = [
        "# Forecast results",
        "",
        "Generated by `pipelines/train_forecast.py`. Do not edit by hand. Method and rule:",
        "`docs/evaluation_design.md`.",
        "",
        "- **SYNTHETIC** results show that the method runs, not how accurate it would be on",
        "  real sales.",
        "- **PUBLIC_BENCHMARK** results are on non-Bangladeshi Kaggle data, for method",
        "  validation only.",
        "- The chosen model was picked on the test months, so its score is slightly optimistic.",
        "",
    ]
    missing = [d for d in DATASETS if d not in results]
    if missing:
        lines += [f"Not run in this report: {', '.join(missing)}.", ""]
    for name, result in results.items():
        lines += dataset_section(name, result)
        if name == "synthetic":
            lines += weather_note(result)
    if checks:
        lines += [
            "## Reconciliation (SYNTHETIC, chosen model, test months)",
            "",
            "| horizon | level | WAPE before MinT | WAPE after MinT |",
            "| --- | --- | ---: | ---: |",
            *(
                f"| M{c['horizon']} | {c['level']} "
                f"| {number(c['before'], 4)} | {number(c['after'], 4)} |"
                for c in checks
            ),
            "",
            "Scores here include stock-out months. Only P50 is reconciled; P10 and P90 move",
            "with it and do not add up across levels.",
            "",
        ]
    effect = public.eid_effect(ROOT)
    lines += [
        "## Eid and Ramadan effect (PUBLIC_BENCHMARK)",
        "",
        "One Bangladeshi retailer, daily sales 2013-2017, not cosmetics.",
        "Change against other days, with weekday, trend and annual-cycle controls;",
        "95% interval with Newey-West errors. Festival dates are partly calculated (ASSUMPTION).",
        "",
        "| period | days | effect | 95% interval |",
        "| --- | ---: | ---: | --- |",
        *(
            f"| {r.period} | {r.days} | {r.effect_pct:+.1f}% "
            f"| {r.low_95_pct:+.1f}% to {r.high_95_pct:+.1f}% |"
            for r in effect.itertuples()
        ),
        "",
    ]
    (ROOT / "docs" / "forecast_results.md").write_text("\n".join(lines))


def model_revision(repo: str) -> str:
    ref = Path(constants.HF_HUB_CACHE) / f"models--{repo.replace('/', '--')}" / "refs" / "main"
    return ref.read_text().strip() if ref.exists() else "unknown"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--datasets", nargs="+", default=list(DATASETS), choices=DATASETS)
    parser.add_argument("--reuse", action="store_true", help="use cached backtest predictions")
    args = parser.parse_args()
    logging.basicConfig(format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
    log.setLevel(logging.INFO)

    version = f"{date.today()}-{git_commit(ROOT)[:7]}"
    out = ROOT / "models" / "forecast" / version
    out.mkdir(parents=True, exist_ok=True)
    results: dict[str, dict[str, Any]] = {}
    checks: list[dict[str, Any]] = []
    for name in args.datasets:
        data = synthetic(ROOT) if name == "synthetic" else public.LOADERS[name](ROOT)
        log.info("%s: %d series", name, data.frame["unique_id"].nunique())
        results[name] = evaluate(data, backtest.run(data, CACHE, args.reuse))
        if name == "synthetic":
            targets = backtest.target_months(data)
            last = targets[-1]
            origins = sorted({t - months(h) for t in targets for h in backtest.HORIZONS} | {last})
            upper = aggregate_forecasts(data, origins)
            checks = reconciliation_check(data, results[name], upper)
            production(data, results[name], upper, out)
            pd.concat(p.assign(model=m) for m, p in results[name]["calibrated"].items()).to_parquet(
                out / "backtest.parquet"
            )
        board = [row for r in results.values() for row in r["board"]]
        pl.DataFrame(board, infer_schema_length=None).write_csv(out / "leaderboard.csv")
        write_report(results, checks)

    write_manifest(
        out,
        ROOT,
        PACKAGES,
        name="forecast",
        version=version,
        seed=SEED,
        data_version=file_hash(ROOT / "data" / "synthetic" / "sales_panel.parquet"),
        source_label="SYNTHETIC",
        licences=LICENCES,
        model_revisions={m: model_revision(m) for m in chronos.MODELS.values()},
        chosen={n: r["winners"] for n, r in results.items()},
        ensemble_weights={n: r["weights"] for n, r in results.items()},
        metrics={n: r["board"] for n, r in results.items()},
        reconciliation=checks,
    )
    log.info("wrote %s and docs/forecast_results.md", out.relative_to(ROOT))


if __name__ == "__main__":
    main()
