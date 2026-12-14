"""Stage B7 tests: costs add up, A and B routing, a feasible MILP, seeded Monte Carlo, TOPSIS."""

from pathlib import Path

import numpy as np
import pandas as pd
import pytest
import yaml

from smartsales.network import costing, decide, graph, optimize, simulate

ROOT = Path(__file__).resolve().parents[1]
PARAMS = {
    key: float(value[0])
    for key, value in yaml.safe_load(
        (ROOT / "data" / "reference" / "cost_parameters.yaml").read_text()
    ).items()
}
HUBS = {"Rajshahi": graph.HUBS["Rajshahi"], "Rangpur": graph.HUBS["Rangpur"]}


def network(**changes: float) -> costing.Network:
    mean = np.array([900.0, 1200, 700, 4000, 2500, 800])
    lanes = pd.DataFrame(
        {
            "organizer": list("abcdef"),
            "latitude": [25.8, 25.6, 24.4, 23.8, 23.6, 25.9],
            "longitude": [89.2, 89.0, 88.7, 90.4, 90.5, 88.9],
            "mean": mean,
            "sd": mean * 0.2,
            "kg": mean * 10,
            "m3": mean * 0.025,
            "value": mean * 3000,
            "shelf_days": 900.0,
        }
    )
    return costing.Network.build(lanes, PARAMS | changes, HUBS)


def test_cost_components_add_up_and_direct_has_no_hub_costs():
    net = network()
    direct = costing.evaluate(net, np.full(6, -1), PARAMS)
    total = costing.summarise(direct, PARAMS)
    assert total["total_cost"] == pytest.approx(sum(total[c] for c in costing.COMPONENTS))
    assert total["cost_per_carton"] == pytest.approx(total["total_cost"] / net.mean.sum())
    for name in ("hub_handling", "hub_fixed", "middle_margin", "secondary_freight"):
        assert total[name] == 0
    mixed = costing.summarise(costing.evaluate(net, np.array([1, 1, 0, -1, -1, 1]), PARAMS), PARAMS)
    assert mixed["total_cost"] == pytest.approx(sum(mixed[c] for c in costing.COMPONENTS))
    assert mixed["hub_fixed"] == pytest.approx(2 * PARAMS["hub_fixed_cost"])
    assert mixed["middle_margin"] > 0


def test_three_tier_uses_a_hub_everywhere_and_the_solver_is_feasible():
    net = network()
    plan = optimize.solve(net, PARAMS, every_lane_via_hub=True)
    assert plan.status == "optimal"
    assert (plan.route >= 0).all()
    for h in np.unique(plan.route):
        assert net.mean[plan.route == h].sum() <= PARAMS["hub_capacity"]


def test_hubs_are_opened_only_when_they_pay():
    costly = optimize.solve(network(), PARAMS | {"hub_fixed_cost": 1e9})
    assert (costly.route == -1).all()
    free = PARAMS | {"hub_fixed_cost": 0.0, "middle_distributor_margin": 0.0, "hub_handling": 0.0,
                     "credit_days_middle": 0.0}  # fmt: skip
    assert (optimize.solve(network(), free).route >= 0).any()
    exact = optimize.solve(network(), PARAMS, max_hubs=2, exact_hubs=True)
    assert exact.status == "optimal"
    tiered = optimize.solve(network(), PARAMS, every_lane_via_hub=True, max_hubs=2, exact_hubs=True)
    assert set(tiered.route) == {0, 1}


def test_impossible_capacity_falls_back_and_says_so():
    plan = optimize.solve(network(), PARAMS | {"hub_capacity": 10.0}, every_lane_via_hub=True)
    assert plan.status == "fallback"
    assert (plan.route >= 0).all()


def test_monte_carlo_repeats_with_the_seed():
    net, route = network(), np.array([1, 1, 0, -1, -1, 1])
    first = simulate.simulate(net, route, PARAMS, runs=200)
    again = simulate.simulate(net, route, PARAMS, runs=200)
    np.testing.assert_array_equal(first["cost_per_carton"], again["cost_per_carton"])
    assert ((first["fill_rate"] >= 0) & (first["fill_rate"] <= 1)).all()
    stats = simulate.summarise(first)["cost_per_carton"]
    assert stats["p05"] <= stats["p50"] <= stats["p95"]


def test_topsis_puts_a_dominated_option_last():
    table = pd.DataFrame(
        {"cost": [10, 12, 20], "service": [0.95, 0.97, 0.90], "risk": [2, 1, 5],
         "working_capital": [100, 120, 200], "control": [4, 3, 1], "co2": [5, 6, 9]},
        index=["x", "y", "dominated"],
    )  # fmt: skip
    assert decide.topsis(table, decide.WEIGHTS).index[-1] == "dominated"
    for change in decide.thresholds(table, decide.WEIGHTS):
        assert 0 <= change["weight"] <= 1 and change["from"] != change["to"]


def test_demand_is_conserved_from_district_to_lane():
    forecast = pd.DataFrame(
        {"district": ["x", "x", "y"], "sku_id": [1, 1, 1], "p10": 50.0, "p50": 100.0, "p90": 150.0}
    )
    products = pd.DataFrame(
        {"sku_id": [1], "units_per_carton": [10], "carton_weight_kg": [8.0],
         "carton_volume_m3": [0.02], "price_bdt": [70], "shelf_life_months": [36]}
    )  # fmt: skip
    demand = graph.district_demand(forecast, products)
    upazilas = pd.DataFrame(
        {"district": ["x", "x", "y"], "upazila": ["u1", "u2", "u3"],
         "latitude": [23.0, 25.0, 25.1], "longitude": [90.0, 89.0, 89.1], "population": [1, 3, 5]}
    )  # fmt: skip
    distributors = pd.DataFrame(
        {
            "organizer": ["nowhere", "south", "north"],
            "latitude": [np.nan, 23.1, 25.2],
            "longitude": [np.nan, 90.1, 89.2],
        }
    )
    lanes, nodes = graph.lanes(demand, upazilas, distributors)
    assert lanes["mean"].sum() == pytest.approx(30)
    assert lanes.set_index("organizer").at["south", "mean"] == pytest.approx(5)
    assert set(nodes["organizer"]) == {"south", "north"}
