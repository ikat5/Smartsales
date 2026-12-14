"""Salesman targets and the fairness report.

Stage B8 builds real territories. Until then salesmen are a SYNTHETIC stand-in: shops of one
distributor that lie close together, filled up to a monthly visit load.
"""

from typing import cast

import numpy as np
import pandas as pd

VISITS_PER_SALESMAN = 1000  # ASSUMPTION: 40 visits a day, 25 days a month
FLAG_GAP = 0.15


def _spread_bits(values: np.ndarray) -> np.ndarray:
    out = np.zeros_like(values)
    for bit in range(16):
        out |= ((values >> bit) & 1) << (2 * bit)
    return out


def near_order(latitude: np.ndarray, longitude: np.ndarray) -> np.ndarray:
    """Sort key (Z-order curve): points with close keys are usually close on the map."""

    def scaled(x: np.ndarray) -> np.ndarray:
        if np.isnan(x).all():
            return np.zeros(len(x), dtype=np.uint64)
        low, high = np.nanmin(x), np.nanmax(x)
        unit = (x - low) / (high - low or 1.0)
        return cast(np.ndarray, np.nan_to_num(unit * 65535, nan=65535).astype(np.uint64))

    across, up = _spread_bits(scaled(longitude)), _spread_bits(scaled(latitude))
    return cast(np.ndarray, across | (up << np.uint64(1)))


def provisional_salesmen(shops: pd.DataFrame) -> pd.Series:
    """shop_code -> salesman id. shops: shop_code, district, distributor, latitude, longitude,
    visits_per_month."""
    names = {}
    for (district, distributor), group in shops.groupby(["district", "distributor"], sort=True):
        key = near_order(group["latitude"].to_numpy(float), group["longitude"].to_numpy(float))
        ordered = group.iloc[np.argsort(key, kind="stable")]
        load = ordered["visits_per_month"].to_numpy(float)
        count = max(1, int(np.ceil(load.sum() / VISITS_PER_SALESMAN)))
        number = np.minimum(
            ((load.cumsum() - load / 2) / load.sum() * count).astype(int), count - 1
        )
        for code, n in zip(ordered["shop_code"], number, strict=True):
            names[code] = f"{district}|{distributor}|S{n + 1:02d}"
    return pd.Series(names, name="salesman")


def gini(values: np.ndarray) -> float:
    """0 = everyone equal, towards 1 = one person holds everything."""
    ordered = np.sort(np.asarray(values, dtype=float))
    total = ordered.sum()
    if total == 0:
        return 0.0
    n = len(ordered)
    return float((2 * np.arange(1, n + 1) - n - 1) @ ordered / (n * total))


def fairness(salesman_targets: pd.DataFrame) -> pd.DataFrame:
    """One row per salesman: target / potential against the district average.

    salesman_targets: district, sku_id, salesman, target, potential (potential is the same on
    every product row of a salesman).
    """
    table = salesman_targets.groupby(["district", "salesman"], as_index=False).agg(
        target=("target", "sum"), potential=("potential", "first")
    )
    table["ratio"] = table["target"] / table["potential"]
    group = table.groupby("district")
    average = group["target"].transform("sum") / group["potential"].transform("sum")
    table["ratio_to_average"] = table["ratio"] / average
    table["flag"] = np.select(
        [table["ratio_to_average"] > 1 + FLAG_GAP, table["ratio_to_average"] < 1 - FLAG_GAP],
        ["above", "below"],
        default="",
    )
    return table
