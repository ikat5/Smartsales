"""Weekly truck plan: pack loads, merge part loads into milk runs, fill return legs.

Distances are straight line x a circuity factor (ESTIMATE). Trucks are rear-loading, so a truck
picks up only after its last delivery. Distributor receiving hours are not modelled: trips at
the World Bank average speed often run over several days.
"""

from dataclasses import dataclass, field
from typing import Any

import numpy as np
import pandas as pd
from scipy.optimize import linear_sum_assignment

from smartsales.network.costing import per_km
from smartsales.network.graph import FACTORY, km_between

SEED = 20261214
TRUCKS = ("7t", "16t")
NO = 1e12  # cost of an impossible pairing
Params = dict[str, float]
Point = tuple[float, float]  # latitude, longitude


def capacity(params: Params, truck: str) -> tuple[float, float]:
    """(kg, m3) a truck can carry."""
    return params[f"truck_capacity_{truck}"] * 1000, params[f"truck_volume_{truck}"]


def road_km(a: Point, b: Point, params: Params) -> float:
    return float(km_between(np.array([a]), np.array([b]))[0, 0] * params["circuity_factor"])


def smallest_truck(kg: float, m3: float, params: Params) -> str:
    for truck in TRUCKS:
        cap_kg, cap_m3 = capacity(params, truck)
        if kg <= cap_kg + 1e-9 and m3 <= cap_m3 + 1e-9:
            return truck
    raise ValueError("load larger than the biggest truck")


# --- load planning ---------------------------------------------------------------------------


def pack(kg: np.ndarray, m3: np.ndarray, cap_kg: float, cap_m3: float) -> list[list[int]]:
    """First-fit decreasing on two limits at once (weight and volume). Returns item lists."""
    if ((kg > cap_kg + 1e-9) | (m3 > cap_m3 + 1e-9)).any():
        raise ValueError("a handling unit is larger than the truck")
    order = np.argsort(-np.maximum(kg / cap_kg, m3 / cap_m3), kind="stable")
    bins: list[list[int]] = []
    used: list[tuple[float, float]] = []
    for item in order:
        for b, (w, v) in enumerate(used):
            if w + kg[item] <= cap_kg + 1e-9 and v + m3[item] <= cap_m3 + 1e-9:
                bins[b].append(int(item))
                used[b] = (w + float(kg[item]), v + float(m3[item]))
                break
        else:
            bins.append([int(item)])
            used.append((float(kg[item]), float(m3[item])))
    return bins


def units(cartons: pd.DataFrame, per_unit: float) -> pd.DataFrame:
    """Split each product's cartons into handling units of at most `per_unit` cartons.

    cartons: lane, sku_id, cartons, kg (per carton), m3 (per carton).
    """
    rows = []
    for r in cartons.itertuples():
        left = float(r.cartons)
        while left > 1e-9:
            take = min(per_unit, left)
            rows.append((r.lane, r.sku_id, take, take * r.kg, take * r.m3))
            left -= take
    return pd.DataFrame(rows, columns=["lane", "sku_id", "cartons", "kg", "m3"])


@dataclass
class Load:
    truck: str
    lane: str
    kg: float
    m3: float
    contents: dict[str, float]  # sku -> cartons


def truck_loads(items: pd.DataFrame, params: Params) -> list[Load]:
    """One lane's handling units -> loads: pack into 16 t trucks, then put any load that fits
    a 7 t truck on one."""
    out = []
    for group in pack(items["kg"].to_numpy(), items["m3"].to_numpy(), *capacity(params, "16t")):
        part = items.iloc[group]
        kg, m3 = float(part["kg"].sum()), float(part["m3"].sum())
        contents = part.groupby("sku_id")["cartons"].sum()
        out.append(
            Load(smallest_truck(kg, m3, params), str(part["lane"].iat[0]), kg, m3,
                 {str(k): float(v) for k, v in contents.items()})
        )  # fmt: skip
    return out


def is_full(load: Load, params: Params) -> bool:
    cap_kg, cap_m3 = capacity(params, "16t")
    return max(load.kg / cap_kg, load.m3 / cap_m3) >= params["full_truck_fill"]


# --- trips -----------------------------------------------------------------------------------


@dataclass
class Leg:
    kind: str  # "loaded" | "empty"
    origin: str
    destination: str
    km: float
    kg: float
    m3: float
    path: list[Point]


@dataclass
class Trip:
    truck: str
    day: int
    stops: list[str]  # deliveries, in order
    legs: list[Leg] = field(default_factory=list)
    loads: list[Load] = field(default_factory=list)
    pickups: list[str] = field(default_factory=list)
    hired: bool = False

    @property
    def km(self) -> float:
        return sum(leg.km for leg in self.legs)


def delivery_trip(
    truck: str, day: int, loads: list[Load], where: dict[str, Point], params: Params
) -> Trip:
    """Factory -> each stop in order -> back to the factory (empty for now)."""
    stops = list(dict.fromkeys(load.lane for load in loads))
    kg = sum(load.kg for load in loads)
    m3 = sum(load.m3 for load in loads)
    cap_kg, cap_m3 = capacity(params, truck)
    if kg > cap_kg + 1e-6 or m3 > cap_m3 + 1e-6:
        raise ValueError("trip over capacity")
    trip = Trip(truck, day, stops, loads=list(loads))
    at, name = FACTORY, "factory"
    for stop in stops:
        km = road_km(at, where[stop], params)
        trip.legs.append(Leg("loaded", name, stop, km, kg, m3, [at, where[stop]]))
        kg -= sum(load.kg for load in loads if load.lane == stop)
        m3 -= sum(load.m3 for load in loads if load.lane == stop)
        at, name = where[stop], stop
    trip.legs.append(
        Leg("empty", name, "factory", road_km(at, FACTORY, params), 0, 0, [at, FACTORY])
    )
    return trip


def milk_runs(
    loads: list[Load],
    where: dict[str, Point],
    params: Params,
    day: int,
    seconds: float = 2.0,
    solver: Any = None,
) -> tuple[list[Trip], bool]:
    """Part loads of one zone and day merged into multi-stop trips (PyVRP: mixed fleet, weight
    and volume limits, longest trip in hours). Falls back to one trip per load.
    Returns (trips, used_fallback)."""
    if len(loads) <= 1:
        return [delivery_trip(load.truck, day, [load], where, params) for load in loads], False
    try:
        routes = (solver or _pyvrp_runs)(loads, where, params, seconds)
    except Exception:  # any solver failure: keep the loads apart and carry on
        routes = None
    if routes is None:
        return [delivery_trip(load.truck, day, [load], where, params) for load in loads], True
    trips = [
        delivery_trip(truck, day, [loads[i] for i in members], where, params)
        for truck, members in routes
    ]
    return trips, False


def _pyvrp_runs(
    loads: list[Load], where: dict[str, Point], params: Params, seconds: float
) -> list[tuple[str, list[int]]] | None:
    from pyvrp import Model
    from pyvrp.stop import MaxRuntime

    points = np.array([FACTORY, *(where[load.lane] for load in loads)])
    km = km_between(points, points) * params["circuity_factor"]
    model = Model()
    places = [model.add_location(float(p[1]), float(p[0])) for p in points]
    depot = model.add_depot(places[0])
    for truck in TRUCKS:
        kg, m3 = capacity(params, truck)
        model.add_vehicle_type(
            len(loads), capacity=[int(kg), int(m3 * 1000)], start_depot=depot, end_depot=depot,
            unit_distance_cost=max(1, round(per_km(params, truck) / 10)),
            shift_duration=int(params["max_trip_hours"] * 3600), name=truck,
        )  # fmt: skip
    for place, load in zip(places[1:], loads, strict=True):
        model.add_client(place, delivery=[int(np.ceil(load.kg)), int(np.ceil(load.m3 * 1000))])
    for i, a in enumerate(places):
        for j, b in enumerate(places):
            same = i == j  # a self loop must be zero
            model.add_edge(
                a, b, distance=0 if same else int(round(km[i, j] * 10)),
                duration=0 if same else int(km[i, j] / params["truck_speed"] * 3600),
            )  # fmt: skip
    result = model.solve(MaxRuntime(seconds), seed=SEED, display=False)
    if not result.best.is_feasible():
        return None
    return [
        (TRUCKS[route.vehicle_type()], [a.idx for a in route if a.is_client()])
        for route in result.best.routes()
    ]


# --- backhaul --------------------------------------------------------------------------------


@dataclass
class Job:
    """Something to bring back to the factory."""

    name: str
    origin: str
    kg: float
    m3: float
    day: int


def supplier_jobs(
    supplier_tonnes: dict[str, tuple[float, float]], params: Params, days: int
) -> list[Job]:
    """Supplier pickups split into jobs a 16 t truck can carry, spread over the week.
    supplier_tonnes: place -> (tonnes per week, m3 per tonne)."""
    big_kg, big_m3 = capacity(params, "16t")
    out = []
    for place, (tonnes, m3_per_tonne) in supplier_tonnes.items():
        kg, m3 = tonnes * 1000, tonnes * m3_per_tonne
        n = max(1, int(np.ceil(max(kg / big_kg, m3 / big_m3))))
        for k in range(n):
            out.append(Job(f"{place} pickup {k + 1}", place, kg / n, m3 / n, k * days // n))
    return out


def detour_km(trip: Trip, job: Job, where: dict[str, Point], params: Params) -> float:
    last = where[trip.stops[-1]]
    there = where[job.origin]
    return (
        road_km(last, there, params)
        + road_km(there, FACTORY, params)
        - road_km(last, FACTORY, params)
    )


def assign_backhaul(
    trips: list[Trip], jobs: list[Job], where: dict[str, Point], params: Params, days: int
) -> list[int | None]:
    """Min-cost matching of jobs to returning trucks; a job may instead get its own round trip.

    A trip takes at most one job, after its last delivery, only within the allowed day shift
    and only if the job fits. Returns the trip index per job (None = its own trip).
    """
    if not jobs:
        return []
    cost = np.full((len(jobs), len(trips) + len(jobs)), NO)
    for j, job in enumerate(jobs):
        home = road_km(where[job.origin], FACTORY, params)
        own_truck = smallest_truck(job.kg, job.m3, params)
        cost[j, len(trips) + j] = per_km(params, own_truck) * 2 * home
        for t, trip in enumerate(trips):
            gap = abs(trip.day - job.day)
            gap = min(gap, days - gap)
            cap_kg, cap_m3 = capacity(params, trip.truck)
            if not trip.stops or gap > params["flex_days"] or job.kg > cap_kg or job.m3 > cap_m3:
                continue
            cost[j, t] = per_km(params, trip.truck) * max(detour_km(trip, job, where, params), 0)
    rows, cols = linear_sum_assignment(cost)
    chosen: list[int | None] = [None] * len(jobs)
    for j, c in zip(rows, cols, strict=True):
        if c < len(trips) and cost[j, c] < cost[j, len(trips) + j]:
            chosen[j] = int(c)
    return chosen


def add_pickup(trip: Trip, job: Job, where: dict[str, Point], params: Params) -> None:
    """Replace the return leg with: last stop -> pickup -> factory (loaded)."""
    back = trip.legs.pop()
    at, there = where[trip.stops[-1]], where[job.origin]
    trip.legs.append(
        Leg("loaded" if back.kg > 0 else "empty", back.origin, job.origin,
            road_km(at, there, params), back.kg, back.m3, [at, there])
    )  # fmt: skip
    trip.legs.append(
        Leg("loaded", job.origin, "factory", road_km(there, FACTORY, params),
            back.kg + job.kg, back.m3 + job.m3, [there, FACTORY])
    )  # fmt: skip
    trip.pickups.append(job.name)


def dedicated_trip(job: Job, where: dict[str, Point], params: Params) -> Trip:
    """A truck goes out empty to the pickup and comes back loaded."""
    km = road_km(FACTORY, where[job.origin], params)
    trip = Trip(smallest_truck(job.kg, job.m3, params), job.day, [], pickups=[job.name])
    trip.legs = [
        Leg("empty", "factory", job.origin, km, 0, 0, [FACTORY, where[job.origin]]),
        Leg("loaded", job.origin, "factory", km, job.kg, job.m3, [where[job.origin], FACTORY]),
    ]
    return trip


def carry_returns(trip: Trip, returns: dict[str, tuple[float, float]]) -> tuple[float, float]:
    """The last distributor's returns ride home on the return leg (the rear door is free).
    Returns what was taken (kg, m3). Earlier stops' returns wait for a trip ending there."""
    if not trip.stops:
        return 0.0, 0.0
    kg, m3 = returns.get(trip.stops[-1], (0.0, 0.0))
    for leg in trip.legs[len(trip.stops) :]:
        leg.kg += kg
        leg.m3 += m3
        if kg > 0:
            leg.kind = "loaded"
    return kg, m3


# --- cost and measures -----------------------------------------------------------------------


def trip_days(trip: Trip, params: Params) -> float:
    return float(
        max(1.0, np.ceil(trip.km / params["truck_speed"] / params["driving_hours_per_day"]))
    )


def use_fleet(trips: list[Trip], params: Params, days: int) -> None:
    """Own trucks give `days` truck-days a week each; trips beyond that are hired (3PL)."""
    for truck in TRUCKS:
        left = params[f"own_trucks_{truck}"] * days
        for trip in sorted((t for t in trips if t.truck == truck), key=lambda t: -t.km):
            need = trip_days(trip, params)
            trip.hired = need > left
            if not trip.hired:
                left -= need


def trip_cost(trip: Trip, params: Params) -> float:
    rate = per_km(params, trip.truck) * (1 + params["hired_rate_premium"] * trip.hired)
    return rate * trip.km


def fill(trip: Trip, leg: Leg, params: Params) -> float:
    """Share of the truck used on a leg: the tighter of weight and volume."""
    kg, m3 = capacity(params, trip.truck)
    return max(leg.kg / kg, leg.m3 / m3)


def runs_empty(trip: Trip, leg: Leg, params: Params) -> bool:
    """Empty or nearly so (a few returns on board do not make a leg loaded)."""
    return fill(trip, leg, params) < params["near_empty_fill"]


def measures(trips: list[Trip], params: Params) -> dict[str, float]:
    """Per month (a week x 52/12). Fill is averaged over loaded km, weighted by distance."""
    weeks = 52 / 12
    legs = [(trip, leg) for trip in trips for leg in trip.legs]
    km = sum(leg.km for _, leg in legs)
    empty = sum(leg.km for trip, leg in legs if runs_empty(trip, leg, params))
    loaded = [(trip, leg) for trip, leg in legs if not runs_empty(trip, leg, params)]
    cap = [capacity(params, trip.truck) for trip, _ in loaded]
    weight = sum(leg.kg * leg.km for _, leg in loaded)
    volume = sum(leg.m3 * leg.km for _, leg in loaded)
    cost = sum(trip_cost(trip, params) for trip in trips)
    tonne_km = sum(leg.kg * leg.km for _, leg in legs) / 1000
    weight_cap = sum(c[0] * leg.km for c, (_, leg) in zip(cap, loaded, strict=True))
    volume_cap = sum(c[1] * leg.km for c, (_, leg) in zip(cap, loaded, strict=True))
    return {
        "empty_km_pct": 100 * empty / max(km, 1e-9),
        "weight_fill_pct": 100 * weight / max(weight_cap, 1e-9),
        "volume_fill_pct": 100 * volume / max(volume_cap, 1e-9),
        "trips_per_month": len(trips) * weeks,
        "km_per_month": km * weeks,
        "cost_per_month_bdt": cost * weeks,
        "bdt_per_tonne_km": cost / max(tonne_km, 1e-9),
        "co2_tonnes_per_month": km * params["co2_per_truck_km"] / 1000 * weeks,
        "hired_trips_per_month": sum(t.hired for t in trips) * weeks,
    }
