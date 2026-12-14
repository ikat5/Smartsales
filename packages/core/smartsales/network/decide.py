"""Sensitivity, multi-criteria ranking (TOPSIS) and the points where the winner changes."""

import numpy as np
import pandas as pd

from smartsales.network.costing import Network, Params, evaluate, summarise

# criterion: higher is better?
CRITERIA = {
    "cost": False,
    "service": True,
    "risk": False,
    "working_capital": False,
    "control": True,
    "co2": False,
}
# ASSUMPTION: manager weights and control scores (1-5), to be changed by the manager.
WEIGHTS = {"cost": 0.35, "service": 0.25, "risk": 0.1, "working_capital": 0.1, "control": 0.1,
           "co2": 0.1}  # fmt: skip
CONTROL = {"A": 4.0, "B": 2.0, "C": 3.0}


def topsis(table: pd.DataFrame, weights: dict[str, float]) -> pd.Series:
    """table: one row per option, one column per criterion. Returns closeness 0..1, best first."""
    values = table[list(CRITERIA)].to_numpy(float)
    norm = np.linalg.norm(values, axis=0)
    w = np.array([weights[c] for c in CRITERIA], dtype=float)
    scaled = values / np.where(norm == 0, 1, norm) * (w / w.sum())
    higher = np.array(list(CRITERIA.values()))
    best = np.where(higher, scaled.max(axis=0), scaled.min(axis=0))
    worst = np.where(higher, scaled.min(axis=0), scaled.max(axis=0))
    to_best = np.linalg.norm(scaled - best, axis=1)
    to_worst = np.linalg.norm(scaled - worst, axis=1)
    both = to_best + to_worst
    score = np.where(both == 0, 0.5, to_worst / np.where(both == 0, 1, both))
    return pd.Series(score, index=table.index).sort_values(ascending=False, kind="stable")


def thresholds(table: pd.DataFrame, weights: dict[str, float]) -> list[dict[str, object]]:
    """For each criterion, the weights (others kept in proportion) where the winner changes."""
    total = sum(weights.values())
    base = {k: v / total for k, v in weights.items()}
    changes = []
    for criterion in CRITERIA:
        rest = sum(v for k, v in base.items() if k != criterion)
        previous = None
        for share in np.linspace(0, 1, 101):
            trial = {
                k: float(share) if k == criterion else (1 - share) * v / (rest or 1)
                for k, v in base.items()
            }
            winner = topsis(table, trial).index[0]
            if previous is not None and winner != previous:
                changes.append(
                    {"criterion": criterion, "weight": round(float(share), 2),
                     "from": previous, "to": winner}
                )  # fmt: skip
            previous = winner
    return changes


def cases(params: Params) -> dict[str, tuple[Params, Params]]:
    """name: (low-case parameters, high-case parameters). Demand is scaled separately."""
    fuel = params["fuel_share_of_freight"]
    inflation = params["freight_inflation_factor"]
    lead = params["lead_time_per_leg"]
    return {
        "fuel price -20% / +20%": (
            params | {"freight_inflation_factor": inflation * (1 - 0.2 * fuel)},
            params | {"freight_inflation_factor": inflation * (1 + 0.2 * fuel)},
        ),
        "middle margin 2% / 5%": (
            params | {"middle_distributor_margin": 2.0},
            params | {"middle_distributor_margin": 5.0},
        ),
        "truck fill 90% / 65%": (params | {"truck_fill": 0.9}, params | {"truck_fill": 0.65}),
        "lead time +0 / +2 days": (params, params | {"lead_time_per_leg": lead + 2}),
    }


def tornado(net: Network, route: np.ndarray, params: Params) -> pd.DataFrame:
    """Cost per carton at the low and high end of each uncertain input."""

    def cost(p: Params, scale: float = 1.0) -> float:
        return summarise(evaluate(net, route, p, demand=net.mean * scale), p)["cost_per_carton"]

    base = cost(params)
    rows = [{"input": "demand -15% / +15%", "low": cost(params, 0.85), "high": cost(params, 1.15)}]
    rows += [
        {"input": name, "low": cost(low), "high": cost(high)}
        for name, (low, high) in cases(params).items()
    ]
    out = pd.DataFrame(rows).assign(base=base)
    out["swing"] = (out["high"] - out["low"]).abs()
    return out.sort_values("swing", ascending=False, ignore_index=True)
