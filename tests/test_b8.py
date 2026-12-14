"""Stage B8 tests: every shop once, visits met or deferred, shifts respected, fallback works."""

from pathlib import Path

import numpy as np
import pandas as pd
import pytest
import yaml

from smartsales.beats import plan

ROOT = Path(__file__).resolve().parents[1]
PARAMS = {
    key: float(value[0])
    for key, value in yaml.safe_load(
        (ROOT / "data" / "reference" / "cost_parameters.yaml").read_text()
    ).items()
}
rng = np.random.default_rng(3)


def town(n: int, spread: float = 4000) -> np.ndarray:
    return rng.normal(0, spread, (n, 2))


def test_distributor_assignment_respects_capacity_and_covers_every_shop():
    xy = town(300)
    current = pd.Series(["a"] * 150 + ["b"] * 100 + [None] * 50)
    depots = pd.DataFrame({"organizer": ["a", "b"], "x": [-3000.0, 3000], "y": [0.0, 0]})
    chosen, status = plan.to_distributors(xy, current, depots, PARAMS)
    assert status == "optimal" and len(chosen) == 300
    counts = pd.Series(chosen).value_counts()
    assert counts["a"] <= np.ceil(150 / 250 * 300 * PARAMS["distributor_slack"])
    assert set(chosen) <= {"a", "b"}


def test_every_shop_in_exactly_one_balanced_territory():
    xy = town(900, 6000)
    visits = np.full(900, 4.0)
    work = plan.visit_minutes_per_month(xy, visits, PARAMS)
    potential = rng.gamma(2, 50, 900)
    current = np.array([f"s{i % 3}" for i in range(900)])
    result = plan.territories(xy, work, potential, current, PARAMS, time_limit=20)
    assert result.status in {"optimal", "feasible"}
    assert len(result.label) == 900
    k = int(np.ceil(work.sum() / plan.monthly_capacity(PARAMS)))
    assert set(result.label) == set(range(k))
    load = np.bincount(result.label, work) / (work.sum() / k)
    assert load.max() < 1.3 and load.min() > 0.7


def test_calendar_spreads_required_visits_over_the_week():
    xy = town(60, 1500)
    per_week = np.array([1] * 50 + [2] * 10)
    days = plan.calendar(xy, np.ones(60), per_week, 6)
    counts = days.groupby("shop").size()
    assert (counts.to_numpy() == per_week).all()
    twice = days[days["shop"] >= 50].groupby("shop")["day"].nunique()
    assert (twice == 2).all()
    assert plan.weekly_visits(np.array([4.0, 8, 30]), 6).tolist() == [1, 2, 6]


def test_route_keeps_the_shift_and_defers_what_does_not_fit():
    base = np.zeros(2)
    xy = town(80, 3000)
    day = plan.route(base, xy, PARAMS)
    assert not day.fallback
    assert day.minutes <= PARAMS["shift_minutes"] + 1e-6
    assert sorted([*day.order, *day.deferred]) == list(range(80))
    assert len(day.deferred) > 0  # 80 shops do not fit in one day
    assert (np.diff(day.arrival) > 0).all()


def test_fallback_route_is_flagged_and_still_valid():
    def broken(*_: object) -> None:
        raise RuntimeError("solver down")

    xy = town(20, 1000)
    day = plan.route(np.zeros(2), xy, PARAMS, solver=broken)
    assert day.fallback
    assert sorted([*day.order, *day.deferred]) == list(range(20))
    assert day.minutes <= PARAMS["shift_minutes"]


def test_solver_route_is_not_longer_than_nearest_neighbour():
    xy = town(20, 1500)
    good = plan.route(np.zeros(2), xy, PARAMS, time_limit=0.5)
    simple = plan.route(np.zeros(2), xy, PARAMS, solver=lambda *_: None)
    assert len(good.deferred) == len(simple.deferred) == 0
    assert good.km <= simple.km + 1e-6


@pytest.mark.parametrize("n", [0, 1])
def test_tiny_days(n):
    day = plan.route(np.zeros(2), town(n, 100), PARAMS)
    assert len(day.order) == n


def test_week_refill_moves_overflow_to_days_with_time_left():
    xy = town(70, 2500)
    full, light = np.arange(60), np.arange(60, 70)
    stops = [full, light]
    plain = plan.week(np.zeros(2), xy, stops, PARAMS, refill=False)
    refilled = plan.week(np.zeros(2), xy, stops, PARAMS)

    def visited(days):  # noqa: E306
        return [int(s[i]) for s, r in days for i in r.order]

    assert len(set(visited(refilled))) > len(set(visited(plain)))
    assert len(visited(refilled)) == len(set(visited(refilled)))  # nobody twice
    assert all(r.minutes <= PARAMS["shift_minutes"] for _, r in refilled)
