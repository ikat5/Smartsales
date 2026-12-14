"""Rolling-origin backtest, the same way for every dataset."""

import logging
import time
from collections.abc import Callable
from pathlib import Path

import numpy as np
import pandas as pd

from smartsales.forecast import baselines, chronos, gbm
from smartsales.forecast.dataset import Dataset, months

log = logging.getLogger(__name__)
HORIZONS = (1, 2)
TEST_MONTHS = 12
WEIGHT_MONTHS = 6
KEYS = ["unique_id", "ds", "h"]


def target_months(data: Dataset) -> list[pd.Timestamp]:
    """Weight and calibration months, then the 12 test months (19 in all)."""
    last = data.frame.loc[data.frame["y"].notna(), "ds"].max()
    n = TEST_MONTHS + WEIGHT_MONTHS + 1
    return [last - months(i) for i in reversed(range(n))]


def test_months(data: Dataset) -> list[pd.Timestamp]:
    return target_months(data)[-TEST_MONTHS:]


def weight_months(data: Dataset) -> list[pd.Timestamp]:
    return target_months(data)[:WEIGHT_MONTHS]


def model_names(data: Dataset) -> list[str]:
    extra = ["lgbm_noweather"] if data.weather else []
    return [*baselines.NAMES, "lgbm", *extra, "chronos2", "chronos_bolt"]


Runner = Callable[[pd.Timestamp], dict[str, pd.DataFrame]]


def _runners(data: Dataset) -> dict[tuple[str, ...], Runner]:
    """Model names that are fitted together -> function of the origin."""
    lags = gbm.history_features(data)
    runners: dict[tuple[str, ...], Runner] = {
        tuple(baselines.NAMES): lambda o: baselines.predict(data, o),
        ("lgbm",): lambda o: {"lgbm": gbm.fit(data, o, lags).predict()},
        ("chronos2",): lambda o: {"chronos2": chronos.predict("chronos2", data, o)},
        ("chronos_bolt",): lambda o: {"chronos_bolt": chronos.predict("chronos_bolt", data, o)},
    }
    if data.weather:
        runners[("lgbm_noweather",)] = lambda o: {
            "lgbm_noweather": gbm.fit(data, o, lags, weather=False).predict()
        }
    return runners


def run(data: Dataset, cache: Path, reuse: bool = False) -> dict[str, pd.DataFrame]:
    """model -> raw predictions for every target month and horizon (no actuals in the files)."""
    targets = target_months(data)
    wanted = {(t - months(h), t, h) for t in targets for h in HORIZONS}
    origins = sorted({origin for origin, _, _ in wanted})
    cache.mkdir(parents=True, exist_ok=True)
    out: dict[str, pd.DataFrame] = {}
    for names, runner in _runners(data).items():
        paths = {n: cache / f"{data.name}_{n}.parquet" for n in names}
        if reuse and all(p.exists() for p in paths.values()):
            out |= {n: pd.read_parquet(p) for n, p in paths.items()}
            continue
        parts: dict[str, list[pd.DataFrame]] = {n: [] for n in names}
        started = time.monotonic()
        for i, origin in enumerate(origins, 1):
            for name, preds in runner(origin).items():
                for h in HORIZONS:
                    target = origin + months(h)
                    if (origin, target, h) in wanted:
                        parts[name].append(preds[preds["ds"] == target].assign(h=h))
            log.info(
                "%s %s origin %d/%d, %.0f s",
                data.name,
                "+".join(names),
                i,
                len(origins),
                time.monotonic() - started,
            )
        for name in names:
            out[name] = pd.concat(parts[name], ignore_index=True)
            out[name].to_parquet(paths[name])
    return {n: out[n] for n in model_names(data)}


def with_actuals(data: Dataset, preds: dict[str, pd.DataFrame]) -> dict[str, pd.DataFrame]:
    """Attach y and the stock-out flag, and keep only the rows every model forecast."""
    truth = data.frame[["unique_id", "ds", "y", "stockout"]]
    indexes = [pd.MultiIndex.from_frame(t[KEYS]) for t in preds.values()]
    common = indexes[0]
    for index in indexes[1:]:
        common = common.intersection(index)
    out = {}
    for name, table in preds.items():
        kept = table.set_index(KEYS).loc[common].reset_index()
        kept = kept.merge(truth, on=["unique_id", "ds"], how="left")
        kept["stockout"] = kept["stockout"].fillna(False).astype(bool)
        assert np.isfinite(kept[["p10", "p50", "p90"]].to_numpy()).all(), name
        out[name] = kept
    return out
