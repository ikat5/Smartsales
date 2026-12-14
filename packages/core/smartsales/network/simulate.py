"""Monte Carlo: uncertain demand, fuel price, delays and festivals around one routing."""

import numpy as np

from smartsales.network.costing import COMPONENTS, Network, Params, evaluate

SEED = 20261214
RUNS = 1000
FUEL_SWING = 0.2
METRICS = {
    "cost_per_carton": "BDT per carton",
    "fill_rate": "share",
    "peak_stockout_days": "days",
    "expiry_bdt": "BDT per month",
}


def draws(net: Network, params: Params, runs: int, seed: int) -> dict[str, np.ndarray]:
    """The same draws are used for every scenario, so differences come from the routing."""
    rng = np.random.default_rng(seed)
    rho = params["demand_correlation"]
    noise = np.sqrt(rho) * rng.standard_normal((runs, 1)) + np.sqrt(1 - rho) * rng.standard_normal(
        (runs, len(net.mean))
    )
    festival = rng.random(runs) < params["festival_probability"]
    lift = 1 + params["festival_spike"] * festival[:, None]
    return {
        "demand": np.maximum(net.mean + noise * net.sd, 0.05 * net.mean) * lift,
        "festival": festival,
        "fuel": rng.uniform(1 - FUEL_SWING, 1 + FUEL_SWING, (runs, 1)),
        "delayed": rng.random((runs, len(net.mean))) < params["delay_probability"],
    }


def simulate(
    net: Network, route: np.ndarray, params: Params, runs: int = RUNS, seed: int = SEED
) -> dict[str, np.ndarray]:
    """One value per run for every metric."""
    random = draws(net, params, runs, seed)
    costs = evaluate(net, route, params, demand=random["demand"])
    fuel = 1 + params["fuel_share_of_freight"] * (random["fuel"] - 1)
    freight = (costs["primary_freight"] + costs["secondary_freight"]) * fuel
    other = sum(costs[c] for c in COMPONENTS if not c.endswith("_freight"))
    total = (freight + other).sum(axis=1)
    # Demand during the lead time against what the planned safety stock covers.
    lead = costs["lead_days"][0]
    late = lead + params["delay_days"] * random["delayed"]
    covered = net.mean * lead / 30 + costs["safety_stock"][0]
    short = np.maximum(random["demand"] * late / 30 - covered, 0) * costs["trips"]
    short = np.minimum(short, random["demand"]).sum(axis=1)
    missed = short / random["demand"].sum(axis=1)
    return {
        "cost_per_carton": total / random["demand"].sum(axis=1),
        "fill_rate": 1 - missed,
        "peak_stockout_days": 30 * missed,  # read on festival runs: see summarise
        "expiry_bdt": costs["expiry"].sum(axis=1),
        "festival": random["festival"],
    }


def summarise(result: dict[str, np.ndarray]) -> dict[str, dict[str, float]]:
    """Mean and P5/P50/P95; stock-out days are taken from the festival (peak) runs only."""
    out = {}
    for name in METRICS:
        values = result[name]
        if name == "peak_stockout_days" and result["festival"].any():
            values = values[result["festival"]]
        p05, p50, p95 = np.percentile(values, [5, 50, 95])
        out[name] = {"mean": float(values.mean()), "p05": float(p05), "p50": float(p50),
                     "p95": float(p95)}  # fmt: skip
    return out
