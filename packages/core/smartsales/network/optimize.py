"""Which lanes go through which hub: a capacitated facility-location MILP (PuLP + HiGHS)."""

from dataclasses import dataclass

import numpy as np
import pulp

from smartsales.network.costing import COMPONENTS, Network, Params, evaluate, per_km

TIME_LIMIT_S = 60


@dataclass(frozen=True)
class Plan:
    route: np.ndarray  # hub index per lane, -1 = direct
    status: str  # "optimal" | "feasible" | "fallback"
    gap: float | None  # relative MIP gap when the solver reports one


def lane_costs(net: Network, params: Params) -> np.ndarray:
    """Cost of each lane on each option, columns: direct, then each hub (hub fixed cost excluded).

    The factory -> hub leg is priced per full truck load, since hubs consolidate many lanes.
    """
    free = params | {"hub_fixed_cost": 0.0, "demand_correlation": 1.0}
    lanes = len(net.mean)
    table = np.zeros((lanes, len(net.hub_names) + 1))
    for option in range(table.shape[1]):
        h = option - 1
        costs = evaluate(net, np.full(lanes, h), free)
        table[:, option] = sum(costs[c] for c in COMPONENTS)
        if h >= 0:
            # Replace "one truck shared by all lanes" with a pro-rata share of full trucks.
            load = np.maximum(
                net.mean * net.kg / (params["truck_capacity_16t"] * 1000 * params["truck_fill"]),
                net.mean * net.m3 / (params["truck_volume_16t"] * params["truck_fill"]),
            )
            share = load * net.inbound_km[h] * per_km(params, "16t")
            share /= 1 - params["empty_trip_share"]
            table[:, option] += share - costs["primary_freight"]
    return table


def fallback(table: np.ndarray, every_lane_via_hub: bool, max_hubs: int | None) -> np.ndarray:
    """Always feasible apart from capacity: cheapest option per lane."""
    if not every_lane_via_hub:
        return np.full(len(table), -1)
    hubs = table[:, 1:]
    if max_hubs is not None:
        kept = np.argsort(hubs.sum(axis=0))[:max_hubs]
        return kept[hubs[:, kept].argmin(axis=1)]
    return hubs.argmin(axis=1)


def solve(
    net: Network,
    params: Params,
    every_lane_via_hub: bool = False,
    max_hubs: int | None = None,
    exact_hubs: bool = False,
    time_limit: float = TIME_LIMIT_S,
) -> Plan:
    """C (Hybrid) by default; B with every_lane_via_hub=True."""
    table = lane_costs(net, params)
    lanes, options = table.shape
    hubs = range(options - 1)
    model = pulp.LpProblem("hubs", pulp.LpMinimize)
    x = model.add_variable_dicts("x", (range(lanes), range(options)), cat="Binary")
    y = model.add_variable_dicts("y", hubs, cat="Binary")
    model += pulp.lpSum(table[i, o] * x[i][o] for i in range(lanes) for o in range(options)) + (
        pulp.lpSum(params["hub_fixed_cost"] * y[h] for h in hubs)
    )
    for i in range(lanes):
        model += pulp.lpSum(x[i][o] for o in range(options)) == 1
        if every_lane_via_hub:
            model += x[i][0] == 0
        for h in hubs:
            model += x[i][h + 1] <= y[h]
    for h in hubs:
        model += (
            pulp.lpSum(net.mean[i] * x[i][h + 1] for i in range(lanes))
            <= params["hub_capacity"] * y[h]
        )
    if max_hubs is not None:
        opened = pulp.lpSum(y[h] for h in hubs)
        model += opened == max_hubs if exact_hubs else opened <= max_hubs
    if exact_hubs:  # an opened hub must serve a lane
        for h in hubs:
            model += pulp.lpSum(x[i][h + 1] for i in range(lanes)) >= y[h]
    stats = model.solve(pulp.HiGHS(msg=False, timeLimit=time_limit))
    if not stats.has_solution:
        return Plan(fallback(table, every_lane_via_hub, max_hubs), "fallback", None)
    route = np.array(
        [max(range(options), key=lambda o: x[i][o].value() or 0.0) - 1 for i in range(lanes)]
    )
    status = "optimal" if stats.status.name == "Optimal" else "feasible"
    return Plan(route, status, stats.gap_rel)
