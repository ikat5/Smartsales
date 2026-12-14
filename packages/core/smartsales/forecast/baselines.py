"""Seasonal naive, AutoETS and AutoTheta."""

from typing import cast

import numpy as np
import pandas as pd
from statsforecast import StatsForecast
from statsforecast.models import AutoETS, AutoTheta, Naive, SeasonalNaive

from smartsales.forecast.dataset import Dataset

NAMES = {"seasonal_naive": "SeasonalNaive", "auto_ets": "AutoETS", "auto_theta": "AutoTheta"}


def predict(data: Dataset, origin: pd.Timestamp, horizon: int = 2) -> dict[str, pd.DataFrame]:
    """model -> unique_id, ds, p10, p50, p90."""
    history = data.history(origin)[["unique_id", "ds", "y"]].copy()
    # These models take no gaps: carry the last known month forward.
    history["y"] = history.groupby("unique_id")["y"].ffill().bfill()
    engine = StatsForecast(
        models=[
            SeasonalNaive(season_length=12),
            AutoETS(season_length=12),
            AutoTheta(season_length=12),
        ],
        freq="MS",
        n_jobs=-1,
        fallback_model=Naive(),
    )
    raw = cast(pd.DataFrame, engine.forecast(df=history, h=horizon, level=[80]))
    last = history.groupby("unique_id")["y"].last()
    out = {}
    for name, column in NAMES.items():
        p50 = raw[column].fillna(raw["unique_id"].map(last)).clip(lower=0)
        low = raw.get(f"{column}-lo-80", p50).fillna(p50)
        high = raw.get(f"{column}-hi-80", p50).fillna(p50)
        out[name] = pd.DataFrame(
            {
                "unique_id": raw["unique_id"],
                "ds": raw["ds"],
                "p10": np.clip(np.minimum(low, p50), 0, None),
                "p50": p50,
                "p90": np.maximum(high, p50),
            }
        )
    return out
