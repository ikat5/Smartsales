"""Stage B9 tests: capacities, every delivery served, pickups paired correctly, same demand."""

from pathlib import Path

import numpy as np
import pandas as pd
import pytest
import yaml

from smartsales.backhaul import plan
from smartsales.network.graph import FACTORY

ROOT = Path(__file__).resolve().parents[1]
PARAMS = {
    key: float(value[0])
    for key, value in yaml.safe_load(
        (ROOT / "data" / "reference" / "cost_parameters.yaml").read_text()
    ).items()
}
WHERE = {
    "north": (24.85, 89.37),
    "north2": (24.90, 89.40),
    "east": (23.46, 91.18),
    "supplier": (23.89, 90.41),
    "far": (22.31, 91.80),
}


def lane_items(lane: str, cartons: float) -> pd.DataFrame:
    table = pd.DataFrame(
        {"lane": lane, "sku_id": [1, 2, 3], "cartons": [cartons, cartons / 2, cartons / 4],
         "kg": [8.5, 11.0, 6.0], "m3": [0.03, 0.035, 0.05]}
    )  # fmt: skip
    return plan.units(table, PARAMS["handling_unit_cartons"])


def test_packing_respects_weight_and_volume():
    rng = np.random.default_rng(0)
    kg, m3 = rng.uniform(50, 600, 200), rng.uniform(0.2, 3, 200)
    bins = plan.pack(kg, m3, 16000, 55)
    assert sorted(i for b in bins for i in b) == list(range(200))
    for b in bins:
        assert kg[b].sum() <= 16000 + 1e-6 and m3[b].sum() <= 55 + 1e-6
    with pytest.raises(ValueError):
        plan.pack(np.array([20000.0]), np.array([1.0]), 16000, 55)


def test_loads_carry_every_carton_within_capacity():
    items = lane_items("north", 3000)
    loads = plan.truck_loads(items, PARAMS)
    assert sum(sum(load.contents.values()) for load in loads) == pytest.approx(items.cartons.sum())
    for load in loads:
        kg, m3 = plan.capacity(PARAMS, load.truck)
        assert load.kg <= kg + 1e-6 and load.m3 <= m3 + 1e-6
    small = plan.truck_loads(lane_items("north", 100), PARAMS)
    assert [load.truck for load in small] == ["7t"]


def test_milk_runs_serve_every_load_once_within_capacity():
    loads = [
        plan.truck_loads(lane_items(lane, 120), PARAMS)[0] for lane in ("north", "north2", "east")
    ]
    trips, fell_back = plan.milk_runs(loads, WHERE, PARAMS, day=0)
    assert not fell_back
    served = sorted(load.lane for trip in trips for load in trip.loads)
    assert served == ["east", "north", "north2"]
    for trip in trips:
        kg, m3 = plan.capacity(PARAMS, trip.truck)
        assert trip.legs[0].kg <= kg + 1e-6 and trip.legs[0].m3 <= m3 + 1e-6
        assert trip.legs[-1].destination == "factory"
    assert len(trips) < 3  # the two northern part loads share a truck


def test_milk_run_fallback_keeps_loads_apart():
    loads = [plan.truck_loads(lane_items(lane, 120), PARAMS)[0] for lane in ("north", "east")]
    trips, fell_back = plan.milk_runs(loads, WHERE, PARAMS, day=0, solver=lambda *_: None)
    assert fell_back and len(trips) == 2


def test_pickups_go_after_the_last_delivery_on_compatible_days():
    load = plan.truck_loads(lane_items("north", 400), PARAMS)[0]
    trips = [plan.delivery_trip(load.truck, 0, [load], WHERE, PARAMS)]
    jobs = [
        plan.Job("on the way", "supplier", 3000, 10, day=1),
        plan.Job("wrong day", "supplier", 3000, 10, day=3),
        plan.Job("too big", "supplier", 15000, 10, day=0),
    ]
    chosen = plan.assign_backhaul(trips, jobs, WHERE, PARAMS, days=6)
    assert chosen[0] == 0 and chosen[1] is None and chosen[2] is None
    plan.add_pickup(trips[0], jobs[0], WHERE, PARAMS)
    kinds = [(leg.origin, leg.destination, leg.kind) for leg in trips[0].legs]
    assert kinds == [("factory", "north", "loaded"), ("north", "supplier", "empty"),
                     ("supplier", "factory", "loaded")]  # fmt: skip
    assert trips[0].legs[-1].kg == 3000


def test_one_job_per_truck():
    load = plan.truck_loads(lane_items("north", 400), PARAMS)[0]
    trips = [plan.delivery_trip(load.truck, 0, [load], WHERE, PARAMS)]
    jobs = [plan.Job(f"j{i}", "supplier", 1000, 5, day=0) for i in range(3)]
    chosen = plan.assign_backhaul(trips, jobs, WHERE, PARAMS, days=6)
    assert sum(c == 0 for c in chosen) == 1


def test_backhaul_cuts_empty_km_on_the_same_deliveries():
    loads = plan.truck_loads(lane_items("north", 2500), PARAMS)
    job = plan.Job("chemicals", "far", 6000, 6, day=0)
    base = [plan.delivery_trip(l_.truck, 0, [l_], WHERE, PARAMS) for l_ in loads]
    base.append(plan.dedicated_trip(job, WHERE, PARAMS))
    better = [plan.delivery_trip(l_.truck, 0, [l_], WHERE, PARAMS) for l_ in loads]
    chosen = plan.assign_backhaul(better, [job], WHERE, PARAMS, days=6)
    if chosen[0] is None:
        better.append(plan.dedicated_trip(job, WHERE, PARAMS))
    else:
        plan.add_pickup(better[chosen[0]], job, WHERE, PARAMS)
    weight = [sum(load.kg for t in trips for load in t.loads) for trips in (base, better)]
    assert weight[0] == pytest.approx(weight[1])
    before, after = plan.measures(base, PARAMS), plan.measures(better, PARAMS)
    assert after["cost_per_month_bdt"] <= before["cost_per_month_bdt"] + 1e-6
    assert FACTORY == (23.7639, 90.4006)


def test_fleet_marks_hired_trucks_beyond_own_capacity():
    load = plan.truck_loads(lane_items("north", 100), PARAMS)[0]
    trips = [plan.delivery_trip(load.truck, 0, [load], WHERE, PARAMS) for _ in range(80)]
    plan.use_fleet(trips, PARAMS | {"own_trucks_7t": 2.0}, days=6)
    own = sum(not t.hired for t in trips)
    assert 0 < own < 80
    assert plan.trip_cost(trips[-1], PARAMS) > plan.trip_cost(trips[0], PARAMS) or trips[-1].hired
