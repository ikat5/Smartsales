"""Zero-shot foundation models on CPU: Chronos-2 (with covariates) and Chronos-Bolt.

Both model cards say apache-2.0 (checked 2026-12-14). Do not add other model ids here.
"""

from functools import lru_cache
from typing import Any

import pandas as pd

from smartsales.forecast.dataset import Dataset, months

MODELS = {"chronos2": "amazon/chronos-2", "chronos_bolt": "amazon/chronos-bolt-base"}


@lru_cache(maxsize=1)
def pipeline(name: str) -> Any:
    import torch
    from chronos import BaseChronosPipeline

    torch.manual_seed(0)
    return BaseChronosPipeline.from_pretrained(MODELS[name], device_map="cpu")


def predict(
    name: str, data: Dataset, origin: pd.Timestamp, scenario: str = "normal", horizon: int = 2
) -> pd.DataFrame:
    history = data.history(origin)
    ids = history["unique_id"].unique()
    arguments: dict[str, Any] = {}
    if name == "chronos2":
        context = history[["unique_id", "ds", "y", "stockout", *data.future]].copy()
        context["stockout"] = context["stockout"].astype(float)  # past only
        frame = data.frame
        wanted = [origin + months(h) for h in range(1, horizon + 1)]
        ahead = frame[frame["ds"].isin(wanted) & frame["unique_id"].isin(ids)]
        ahead = data.at_forecast_time(ahead, origin, scenario)
        # Series that stop before the target have no planned row; repeat their latest one.
        full = pd.MultiIndex.from_product([ids, wanted], names=["unique_id", "ds"])
        ahead = ahead.set_index(["unique_id", "ds"])[data.future].reindex(full)
        ahead = ahead.groupby(level=0).ffill().groupby(level=0).bfill()
        latest = context.groupby("unique_id")[data.future].last()
        ahead = ahead.fillna(latest.reindex(ahead.index.get_level_values(0)).set_axis(ahead.index))
        arguments["future_df"] = ahead.reset_index()
    else:
        context = history[["unique_id", "ds", "y"]]
    out = pipeline(name).predict_df(
        context,
        id_column="unique_id",
        timestamp_column="ds",
        target="y",
        prediction_length=horizon,
        quantile_levels=[0.1, 0.5, 0.9],
        **arguments,
    )
    result = out[["unique_id", "ds"]].copy()
    for column, level in (("p10", "0.1"), ("p50", "0.5"), ("p90", "0.9")):
        result[column] = out[level].clip(lower=0)
    return result
