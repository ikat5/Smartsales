"""Weighted mean of the best models; weights come from months before the test period."""

from itertools import product

import numpy as np
import pandas as pd

from smartsales.forecast.metrics import wape

STEP = 10  # weights in tenths
COLUMNS = ["p10", "p50", "p90"]


def choose(
    preds: dict[str, pd.DataFrame], window: list[pd.Timestamp], size: int = 3
) -> dict[str, float]:
    """Best `size` models on the window, then the weight mix with the lowest WAPE there."""
    held = {
        name: p[p["ds"].isin(window) & p["y"].notna() & ~p["stockout"]].set_index(
            ["unique_id", "ds"]
        )
        for name, p in preds.items()
    }
    ranked = sorted(
        held, key=lambda n: wape(held[n]["y"].to_numpy(), held[n]["p50"].to_numpy()) or np.inf
    )
    members = ranked[:size]
    common = held[members[0]].index
    for name in members[1:]:
        common = common.intersection(held[name].index)
    actual = held[members[0]].loc[common, "y"].to_numpy()
    stack = np.stack([held[n].loc[common, "p50"].to_numpy() for n in members])
    grid = [w for w in product(range(STEP + 1), repeat=len(members)) if sum(w) == STEP]
    best = min(grid, key=lambda w: np.abs(actual - np.dot(np.array(w) / STEP, stack)).sum())
    return {name: w / STEP for name, w in zip(members, best, strict=True) if w}


def combine(preds: dict[str, pd.DataFrame], weights: dict[str, float]) -> pd.DataFrame:
    """Weighted quantiles over the rows every member has."""
    keys = ["unique_id", "ds"]
    frames = [preds[n].set_index(keys) for n in weights]
    common = frames[0].index
    for frame in frames[1:]:
        common = common.intersection(frame.index)
    out = frames[0].loc[common].copy()
    for column in COLUMNS:
        out[column] = sum(
            w * f.loc[common, column] for w, f in zip(weights.values(), frames, strict=True)
        )
    return out.reset_index()
