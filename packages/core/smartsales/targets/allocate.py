"""Split a district plan into shop targets: bounded, whole units, totals exact."""

from dataclasses import dataclass

import numpy as np
import pandas as pd

CAP_LOW, CAP_HIGH = 0.5, 2.0  # times the shop's recent monthly sales
NEW_SHOP_PERCENTILE = 90


@dataclass(frozen=True)
class Allocation:
    status: str  # "ok" | "infeasible"
    units: np.ndarray  # whole units, sums to the total when ok
    fractional: np.ndarray  # after caps, before rounding
    uncapped: np.ndarray  # pure share of weight
    shortfall: int = 0  # >0: units that fit nowhere; <0: minimums exceed the total


def allocate(total: int, weights: np.ndarray, low: np.ndarray, high: np.ndarray) -> Allocation:
    """Share `total` in proportion to `weights` within [low, high] (whole numbers)."""
    weights = np.maximum(np.asarray(weights, dtype=float), 1e-12)
    low, high = np.asarray(low, dtype=float), np.asarray(high, dtype=float)
    uncapped = total * weights / weights.sum() if len(weights) else np.zeros(0)
    nothing = np.zeros(len(weights), dtype=np.int64)
    if total < low.sum() or total > high.sum():
        gap = total - high.sum() if total > high.sum() else total - low.sum()
        return Allocation("infeasible", nothing, nothing.astype(float), uncapped, int(gap))

    # Water filling: find the multiplier at which the clipped shares add up to the total.
    lower, upper = 0.0, float((high / weights).max()) + 1.0 if len(weights) else 1.0
    for _ in range(200):
        middle = (lower + upper) / 2
        if np.clip(middle * weights, low, high).sum() < total:
            lower = middle
        else:
            upper = middle
    fractional = np.clip(upper * weights, low, high)

    units = np.floor(fractional + 1e-9).astype(np.int64)
    remainder = int(total - units.sum())
    if remainder:
        part = fractional - units
        room = units < high if remainder > 0 else units > low
        order = np.argsort(-part if remainder > 0 else part, kind="stable")
        chosen = order[room[order]][: abs(remainder)]
        units[chosen] += np.sign(remainder)
    assert units.sum() == total and (units >= low).all() and (units <= high).all()
    return Allocation("ok", units, fractional, uncapped)


def caps(last: np.ndarray, shop_types: pd.Series) -> tuple[np.ndarray, np.ndarray]:
    """0.5x to 2x recent sales; a shop with none gets 0 to the usual level of its type."""
    last = np.asarray(last, dtype=float)
    selling = pd.Series(last).where(pd.Series(last) > 0)
    kinds = shop_types.reset_index(drop=True).fillna("unknown")
    by_type = selling.groupby(kinds).quantile(NEW_SHOP_PERCENTILE / 100)
    overall = selling.quantile(NEW_SHOP_PERCENTILE / 100)
    usual = kinds.map(by_type).fillna(overall).fillna(1.0).to_numpy()
    low = np.where(last > 0, np.floor(CAP_LOW * last), 0)
    high = np.where(last > 0, np.ceil(CAP_HIGH * last), np.maximum(np.ceil(usual), 1))
    return low.astype(np.int64), high.astype(np.int64)


def allocate_district(total: int, shops: pd.DataFrame) -> tuple[pd.DataFrame | None, Allocation]:
    """One product in one district: plan -> distributor (recent sales share) -> shop (potential).

    shops: shop_code, distributor, potential, last, shop_type.
    """
    shops = shops.sort_values(["distributor", "shop_code"], ignore_index=True)
    low, high = caps(shops["last"].to_numpy(), shops["shop_type"])
    groups = shops.assign(low=low, high=high).groupby("distributor", sort=True)
    totals = groups[["last", "potential", "low", "high"]].sum()
    share = totals["last"] if totals["last"].sum() > 0 else totals["potential"]
    top = allocate(total, share.to_numpy(), totals["low"].to_numpy(), totals["high"].to_numpy())
    if top.status != "ok":
        return None, top

    parts = []
    for units, (name, group) in zip(top.units, groups, strict=True):
        result = allocate(
            int(units),
            group["potential"].to_numpy(),
            group["low"].to_numpy(),
            group["high"].to_numpy(),
        )
        assert result.status == "ok", name  # the distributor total is within its shops' caps
        equal = units / len(group)
        parts.append(
            group[["shop_code", "distributor", "potential", "last", "low", "high"]].assign(
                plan_share=equal,
                potential_score=result.uncapped - equal,
                cap_adjustment=result.fractional - result.uncapped,
                rounding=result.units - result.fractional,
                units=result.units,
            )
        )
    return pd.concat(parts, ignore_index=True), top
