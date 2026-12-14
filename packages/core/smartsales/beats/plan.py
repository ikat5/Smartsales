"""Shops -> distributors -> territories -> weekly days -> ordered daily routes.

Travel is straight line x a circuity factor at an assumed speed, labelled ESTIMATE: no road router
is installed. Positions are metres (UTM 46N).
"""

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd
import pulp
from ortools.graph.python import min_cost_flow
from scipy.spatial import cKDTree
from sklearn.cluster import KMeans, MiniBatchKMeans

SEED = 20261214
DISTANCE_LABEL = "ESTIMATE"
SHOPS_PER_CELL = 20
CANDIDATES = 4
TIME_LIMIT_S = 120
# A dropped visit costs as much as 100 km of driving: big enough that no visit is dropped
# for distance, small enough that the solver does not prefer a late (infeasible) route.
PRIZE_M = 100_000
WORK_PENALTY, VALUE_PENALTY = 10.0, 2.0  # per unit of slack, per shop
Params = dict[str, float]


def minutes(metres: np.ndarray, params: Params) -> np.ndarray:
    km = np.asarray(metres, dtype=float) / 1000 * params["road_circuity_local"]
    return np.asarray(km / params["salesman_speed"] * 60 * params["congestion_factor"])


def road_km(metres: np.ndarray, params: Params) -> np.ndarray:
    return np.asarray(np.asarray(metres, dtype=float) / 1000 * params["road_circuity_local"])


def visit_minutes_per_month(xy: np.ndarray, visits: np.ndarray, params: Params) -> np.ndarray:
    """Service plus an estimate of the travel to reach the shop (from its 2 nearest neighbours)."""
    if len(xy) < 3:
        travel = np.full(len(xy), 5.0)
    else:
        gaps = cKDTree(xy).query(xy, k=3)[0][:, 1:].mean(axis=1)
        travel = minutes(gaps, params)
    return np.asarray(visits * (params["service_minutes"] + travel))


def monthly_capacity(params: Params) -> float:
    """Planned working minutes of one salesman in a month."""
    day = params["shift_minutes"] - params["break_minutes"]
    return day * params["working_days_per_week"] * 52 / 12 * params["territory_utilisation"]


# --- shops to distributors -------------------------------------------------------------------


def to_distributors(
    xy: np.ndarray, current: pd.Series, depots: pd.DataFrame, params: Params
) -> tuple[np.ndarray, str]:
    """Min-cost assignment by travel time with capacity; moving a shop costs extra.

    current: organizer per shop (None = no distributor). depots: organizer, x, y.
    Returns (organizer per shop, status).
    """
    names = depots["organizer"].to_numpy()
    where = depots[["x", "y"]].to_numpy(float)
    n, d = len(xy), len(names)
    cost = minutes(np.linalg.norm(xy[:, None, :] - where[None, :, :], axis=2), params)
    churn = params["churn_penalty_km"] / params["salesman_speed"] * 60
    has = current.notna().to_numpy()
    moved = has[:, None] & (current.to_numpy()[:, None] != names[None, :])
    cost = cost + churn * moved
    now = current.value_counts().reindex(names, fill_value=0).to_numpy(float)
    share = now / now.sum() if now.sum() else np.full(d, 1 / d)
    capacity = np.ceil(np.maximum(share * n * params["distributor_slack"], 1)).astype(int)

    flow = min_cost_flow.SimpleMinCostFlow()
    shops, hubs, sink = np.arange(n), n + np.arange(d), n + d
    tails = np.concatenate([np.repeat(shops, d), hubs])
    heads = np.concatenate([np.tile(hubs, n), np.full(d, sink)])
    caps = np.concatenate([np.ones(n * d, dtype=int), capacity])
    costs = np.concatenate([np.round(cost.ravel() * 100).astype(int), np.zeros(d, dtype=int)])
    flow.add_arcs_with_capacity_and_unit_cost(tails, heads, caps, costs)
    flow.set_nodes_supplies(np.arange(n + d + 1), np.concatenate([np.ones(n), np.zeros(d), [-n]]))
    if flow.solve() != flow.OPTIMAL:
        return names[cost.argmin(axis=1)], "fallback"
    used = np.array([flow.flow(a) for a in range(n * d)]).reshape(n, d)
    return names[used.argmax(axis=1)], "optimal"


# --- territories -----------------------------------------------------------------------------


@dataclass(frozen=True)
class Territories:
    label: np.ndarray  # territory number per shop
    status: str
    gap: float | None


def _seeds(xy: np.ndarray, weight: np.ndarray, k: int) -> tuple[np.ndarray, np.ndarray]:
    """Size-constrained k-means: an extra distance on heavy centres pushes cells to lighter
    ones until every centre carries about the same weight. Returns (centres, label)."""
    centres = KMeans(k, n_init=4, random_state=SEED).fit(xy, sample_weight=weight).cluster_centers_
    scale = float(np.median(np.linalg.norm(xy - xy.mean(axis=0), axis=1))) or 1.0
    extra = np.zeros(k)
    best, best_spread = np.zeros(len(xy), dtype=int), np.inf
    for step in range(300):
        distance = np.linalg.norm(xy[:, None] - centres[None], axis=2) + extra
        label = distance.argmin(axis=1)
        load = np.bincount(label, weights=weight, minlength=k) / (weight.sum() / k)
        spread = float(np.abs(load - 1).max())
        if spread < best_spread:
            best, best_spread = label.copy(), spread
        extra += 0.1 * scale * (load - 1) / (1 + step / 50)
        if step % 10 == 9:
            for t in range(k):
                if (label == t).any():
                    centres[t] = np.average(xy[label == t], axis=0, weights=weight[label == t])
    return np.asarray(centres), best


def territories(
    xy: np.ndarray,
    work: np.ndarray,
    potential: np.ndarray,
    current: np.ndarray,
    params: Params,
    time_limit: float = TIME_LIMIT_S,
) -> Territories:
    """Shops of one distributor -> territories that balance workload and potential.

    Shops are grouped into small cells, seeded by size-constrained k-means, then a MILP (HiGHS)
    moves cells between nearby territories: compact, within the balance band where possible
    (slack is penalised), and with a cost for each shop that changes salesman.
    """
    n = len(xy)
    k = max(1, int(np.ceil(work.sum() / monthly_capacity(params))))
    if k == 1:
        return Territories(np.zeros(n, dtype=int), "single", 0.0)
    cells = max(k, int(np.ceil(n / SHOPS_PER_CELL)))
    cell = MiniBatchKMeans(cells, random_state=SEED, n_init=3).fit_predict(xy)
    cells = int(cell.max()) + 1
    cell_work = np.bincount(cell, work, cells)
    cell_pot = np.bincount(cell, potential, cells)
    cell_shops = np.bincount(cell, minlength=cells).astype(float)
    keep = cell_shops > 0
    cell_xy = np.zeros((cells, 2))
    for axis in (0, 1):
        cell_xy[:, axis] = np.bincount(cell, xy[:, axis], cells) / np.maximum(cell_shops, 1)
    centres, start = _seeds(cell_xy[keep], cell_work[keep], k)
    seed_label = np.zeros(cells, dtype=int)
    seed_label[keep] = start

    distance = np.linalg.norm(cell_xy[:, None] - centres[None], axis=2) / 1000
    near = np.argsort(distance, axis=1)[:, :CANDIDATES]
    near[:, -1] = np.where((near == seed_label[:, None]).any(axis=1), near[:, -1], seed_label)
    # The current salesman of each new territory: the one with most of its shops at the seed.
    owners = (
        pd.DataFrame({"t": seed_label[cell], "who": current})
        .groupby("t")["who"]
        .agg(lambda s: s.value_counts().index[0])
    )
    same = pd.crosstab(cell, current)
    moved = np.zeros((cells, k))
    for t, who in owners.items():
        kept = same[who].reindex(range(cells), fill_value=0).to_numpy() if who in same else 0
        moved[:, int(t)] = cell_shops - kept
    moved[:, [t for t in range(k) if t not in owners.index]] = cell_shops[:, None]

    band = params["balance_band"]
    model = pulp.LpProblem("territories", pulp.LpMinimize)
    pairs = [(c, int(t)) for c in range(cells) if keep[c] for t in near[c]]
    x = model.add_variable_dicts("x", pairs, cat="Binary")
    slack = model.add_variable_dicts("s", (range(k), range(4)), lowBound=0)
    avg_work, avg_pot = cell_work.sum() / k, cell_pot.sum() / k
    model += pulp.lpSum(
        x[c, t] * (cell_shops[c] * distance[c, t] + params["churn_penalty_km"] * moved[c, t])
        for c, t in pairs
    ) + float(cell_shops.sum()) * pulp.lpSum(
        WORK_PENALTY * (slack[t][0] + slack[t][1]) + VALUE_PENALTY * (slack[t][2] + slack[t][3])
        for t in range(k)
    )
    for c in range(cells):
        if keep[c]:
            model += pulp.lpSum(x[c, int(t)] for t in near[c]) == 1
    for t in range(k):
        mine = [(c, s) for c, s in pairs if s == t]
        load = pulp.lpSum(cell_work[c] * x[c, s] for c, s in mine) / avg_work
        value = pulp.lpSum(cell_pot[c] * x[c, s] for c, s in mine) / max(avg_pot, 1e-9)
        model += load <= 1 + band + slack[t][0]
        model += load >= 1 - band - slack[t][1]
        model += value <= 1 + band + slack[t][2]
        model += value >= 1 - band - slack[t][3]
    for c, t in pairs:  # warm start from the seeds
        x[c, t].setInitialValue(1 if seed_label[c] == t else 0)
    stats = model.solve(pulp.HiGHS(msg=False, timeLimit=time_limit, warmStart=True, gapRel=0.01))
    if not stats.has_solution:
        return Territories(seed_label[cell], "fallback", None)
    chosen = seed_label.copy()
    for c, t in pairs:
        if (x[c, t].value() or 0) > 0.5:
            chosen[c] = t
    status = "optimal" if stats.status.name == "Optimal" else "feasible"
    return Territories(chosen[cell], status, stats.gap_rel)


# --- weekly calendar and daily routes --------------------------------------------------------


def weekly_visits(visits_per_month: np.ndarray, days: int) -> np.ndarray:
    return np.asarray(np.clip(np.round(visits_per_month * 12 / 52), 1, days).astype(int))


def calendar(xy: np.ndarray, work: np.ndarray, per_week: np.ndarray, days: int) -> pd.DataFrame:
    """(shop, day) rows. Sweep around the territory centre and cut into days of equal workload;
    a shop seen k times a week is also put on the days spread evenly after its first day."""
    angle = np.arctan2(*(xy - xy.mean(axis=0)).T[::-1])
    order = np.argsort(angle, kind="stable")
    share = np.cumsum(work[order] / per_week[order]) / (work / per_week).sum()
    first = np.empty(len(xy), dtype=int)
    first[order] = np.minimum((share - 1e-12) * days, days - 1).astype(int)
    rows = [
        (shop, (first[shop] + j * days // per_week[shop]) % days)
        for shop in range(len(xy))
        for j in range(per_week[shop])
    ]
    return pd.DataFrame(rows, columns=["shop", "day"])


@dataclass(frozen=True)
class Route:
    order: np.ndarray  # stop indices in visit order
    arrival: np.ndarray  # minutes after shift start, per visited stop
    deferred: np.ndarray  # stops not visited
    km: float
    minutes: float  # until back at base, including the break
    fallback: bool


def _timed(order: np.ndarray, base: np.ndarray, xy: np.ndarray, params: Params) -> Route:
    """Walk an order from the base; stops that would end the day late are deferred."""
    limit = params["shift_minutes"]
    clock, at, km = params["break_minutes"], base, 0.0
    visited, arrival = [], []
    for stop in order:
        leg = float(np.linalg.norm(xy[stop] - at))
        back = float(np.linalg.norm(xy[stop] - base))
        reach = clock + float(minutes(np.array([leg]), params)[0])
        end = reach + params["service_minutes"] + float(minutes(np.array([back]), params)[0])
        if end > limit:
            continue
        visited.append(stop)
        arrival.append(reach)
        km += float(road_km(np.array([leg]), params)[0])
        clock, at = reach + params["service_minutes"], xy[stop]
    home = float(np.linalg.norm(at - base))
    km += float(road_km(np.array([home]), params)[0])
    clock += float(minutes(np.array([home]), params)[0])
    done = np.array(visited, dtype=int)
    rest = np.setdiff1d(np.arange(len(xy)), done)
    return Route(done, np.array(arrival), rest, km, clock, False)


def nearest_neighbour(base: np.ndarray, xy: np.ndarray) -> np.ndarray:
    left, at, order = list(range(len(xy))), base, []
    while left:
        nxt = min(left, key=lambda i: float(np.linalg.norm(xy[i] - at)))
        order.append(nxt)
        left.remove(nxt)
        at = xy[nxt]
    return np.array(order, dtype=int)


def route(
    base: np.ndarray, xy: np.ndarray, params: Params, time_limit: float = 0.2, solver: Any = None
) -> Route:
    """Shortest day route (PyVRP, prize-collecting VRPTW). Falls back to nearest neighbour."""
    if len(xy) == 0:
        return Route(np.zeros(0, dtype=int), np.zeros(0), np.zeros(0, dtype=int), 0.0, 0.0, False)
    order = None
    for seconds in (time_limit, 5 * time_limit):  # a second, longer try before falling back
        try:
            order = (solver or _pyvrp)(base, xy, params, seconds)
        except Exception:  # any solver failure: use the simple route and say so
            order = None
        if order is not None:
            break
    if order is None:
        timed = _timed(nearest_neighbour(base, xy), base, xy, params)
        return Route(timed.order, timed.arrival, timed.deferred, timed.km, timed.minutes, True)
    return _timed(order, base, xy, params)


def _pyvrp(
    base: np.ndarray, xy: np.ndarray, params: Params, time_limit: float
) -> np.ndarray | None:
    from pyvrp import Model
    from pyvrp.stop import MaxRuntime

    points = np.vstack([base, xy])
    metres = np.linalg.norm(points[:, None] - points[None], axis=2)
    seconds = np.round(minutes(metres, params) * 60).astype(int)
    metres = np.round(metres).astype(int)
    service = int(params["service_minutes"] * 60)
    # One minute of margin for the rounding to whole seconds.
    day = int((params["shift_minutes"] - params["break_minutes"] - 1) * 60)
    model = Model()
    places = [model.add_location(float(x), float(y)) for x, y in points]
    depot = model.add_depot(places[0])
    model.add_vehicle_type(1, start_depot=depot, end_depot=depot, shift_duration=day)
    for place in places[1:]:
        model.add_client(place, service_duration=service, prize=PRIZE_M, required=False)
    for i, a in enumerate(places):
        for j, b in enumerate(places):
            same = i == j  # a self loop must be zero
            model.add_edge(
                a,
                b,
                distance=0 if same else int(metres[i, j]),
                duration=0 if same else int(seconds[i, j]),
            )
    result = model.solve(MaxRuntime(time_limit), seed=SEED, display=False)
    if not result.best.is_feasible():
        return None
    routes = result.best.routes()
    if not routes:
        return np.zeros(0, dtype=int)
    return np.array([a.idx for a in routes[0] if a.is_client()], dtype=int)


REFILL_TRAVEL_MIN = 3.0  # rough travel per added visit when choosing a day with spare time


def week(
    base: np.ndarray,
    xy: np.ndarray,
    stops_by_day: list[np.ndarray],
    params: Params,
    solver: Any = None,
    refill: bool = True,
) -> list[tuple[np.ndarray, Route]]:
    """Route every day; then offer visits that did not fit to the days with most time left.

    Returns per day (its stop list, its route); route indices point into that stop list.
    """
    out = [(stops, route(base, xy[stops], params, solver=solver)) for stops in stops_by_day]
    if not refill:
        return out
    moving = [int(stops[i]) for stops, result in out for i in result.deferred]
    spare = np.array([params["shift_minutes"] - result.minutes for _, result in out])
    cost = params["service_minutes"] + REFILL_TRAVEL_MIN
    extra: dict[int, list[int]] = {}
    for shop in moving:
        options = [d for d, (stops, r) in enumerate(out) if shop not in set(stops[r.order])]
        if not options:
            continue
        day = max(options, key=lambda d: spare[d])
        if spare[day] < cost:
            continue
        extra.setdefault(day, []).append(shop)
        spare[day] -= cost
    for day, more in extra.items():
        stops, result = out[day]
        widened = np.concatenate([stops[result.order], np.array(more, dtype=int)])
        again = route(base, xy[widened], params, solver=solver)
        if len(again.order) > len(result.order):
            out[day] = (widened, again)
    return out
