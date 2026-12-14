"""Stage B6 tests: exact totals, caps, infeasibility, ledger, salesmen, neighbour features."""

import numpy as np
import pandas as pd
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from smartsales.features.shop_spatial import project, spatial_features
from smartsales.targets import allocate, ledger, potential, salesmen

shop = st.tuples(st.floats(0, 1000), st.integers(0, 50), st.integers(0, 50))


@settings(max_examples=300, deadline=None)
@given(st.lists(shop, min_size=1, max_size=40), st.floats(0, 1))
def test_allocation_is_exact_and_inside_the_caps(shops, where):
    weights = np.array([w for w, _, _ in shops])
    low = np.array([lo for _, lo, _ in shops])
    high = low + np.array([extra for _, _, extra in shops])
    total = int(low.sum() + round(where * (high.sum() - low.sum())))
    result = allocate.allocate(total, weights, low, high)
    assert result.status == "ok"
    assert result.units.sum() == total
    assert (result.units >= low).all() and (result.units <= high).all()


def test_allocation_follows_weight_when_no_cap_binds():
    result = allocate.allocate(10, np.array([1, 1, 2]), np.zeros(3), np.full(3, 100))
    assert result.units.sum() == 10
    assert result.units[2] == 5


@pytest.mark.parametrize(("total", "shortfall"), [(25, 5), (3, -7)])
def test_impossible_totals_are_reported_not_forced(total, shortfall):
    result = allocate.allocate(total, np.ones(2), np.array([5, 5]), np.array([10, 10]))
    assert result.status == "infeasible"
    assert result.shortfall == shortfall
    assert result.units.sum() == 0


def test_caps_for_old_and_new_shops():
    last = np.array([10.0, 3.0, 0.0])
    low, high = allocate.caps(last, pd.Series(["a", "a", "a"]))
    assert low.tolist() == [5, 1, 0]
    assert high[:2].tolist() == [20, 6]
    assert high[2] == 10  # 90th percentile of selling shops of the same type, rounded up


def district_shops() -> pd.DataFrame:
    rng = np.random.default_rng(0)
    return pd.DataFrame(
        {
            "shop_code": [f"s{i:02d}" for i in range(30)],
            "distributor": ["d1"] * 18 + ["d2"] * 12,
            "potential": rng.gamma(2, 5, 30),
            "last": rng.integers(0, 20, 30).astype(float),
            "shop_type": rng.choice(["a", "b"], 30),
        }
    )


def test_district_total_is_exact_and_the_ledger_adds_up():
    shops = district_shops()
    total = int(shops["last"].sum())
    result, top = allocate.allocate_district(total, shops)
    assert top.status == "ok" and result is not None
    assert result["units"].sum() == total
    book = ledger.new_ledger(result)
    assert np.allclose(book[ledger.STEPS].sum(axis=1), book["final"])
    long = ledger.steps_long(book, ["shop_code"])
    assert np.allclose(long.groupby("shop_code")["value"].sum().sort_index(), book["final"])


def test_override_needs_a_reason_and_is_logged():
    result, _ = allocate.allocate_district(int(district_shops()["last"].sum()), district_shops())
    book = ledger.new_ledger(result)
    with pytest.raises(ValueError, match="reason"):
        ledger.override(book, "s00", 5, "  ", "Rahim")
    changed = ledger.override(book, "s00", 99, "new fridge installed", "Rahim")
    row = changed[changed["shop_code"] == "s00"].iloc[0]
    assert row["final"] == 99
    assert (row["override_reason"], row["override_actor"]) == ("new fridge installed", "Rahim")
    assert sum(row[s] for s in ledger.STEPS) == pytest.approx(99)
    assert book["manual_override"].abs().sum() == 0  # the original is untouched
    for language in ("en", "bn"):
        assert "99" in ledger.card(row, "Demo Soap", language)


def test_salesmen_cover_every_shop_and_sum_to_their_shops():
    n = 700
    rng = np.random.default_rng(1)
    shops = pd.DataFrame(
        {
            "shop_code": [f"s{i}" for i in range(n)],
            "district": "x",
            "distributor": rng.choice(["d1", "d2"], n),
            "latitude": rng.uniform(23, 24, n),
            "longitude": rng.uniform(90, 91, n),
            "visits_per_month": 4.0,
        }
    )
    who = salesmen.provisional_salesmen(shops)
    assert len(who) == n and who.index.is_unique
    visits = shops.assign(who=shops["shop_code"].map(who)).groupby("who")["visits_per_month"].sum()
    assert visits.max() <= salesmen.VISITS_PER_SALESMAN * 1.01
    assert who[shops[shops.distributor == "d1"].shop_code].str.contains("d1").all()


def test_gini_and_fairness_flags():
    assert salesmen.gini(np.array([5, 5, 5])) == pytest.approx(0)
    assert salesmen.gini(np.array([0, 0, 9])) == pytest.approx(2 / 3)
    table = pd.DataFrame(
        {"district": "x", "sku_id": 1, "salesman": ["a", "b", "c"],
         "target": [100.0, 130.0, 70.0], "potential": [100.0, 100.0, 100.0]}
    )  # fmt: skip
    assert salesmen.fairness(table)["flag"].tolist() == ["", "above", "below"]


def test_neighbour_counts_and_missing_gps():
    shops = pd.DataFrame(
        {
            "shop_code": list("abcd"),
            "latitude": [23.0, 23.001, 23.0, np.nan],  # b is about 111 m north of a
            "longitude": [90.0, 90.0, 90.006, np.nan],  # c is about 615 m east of a
            "gps_quality": ["exact", "exact", "exact", "missing"],
            "shop_type": ["x", "y", "x", "x"],
            "population_1km": [100.0, 20000.0, np.nan, np.nan],
            "visits_per_month": 4.0,
        }
    )
    for column in ("shop_style", "shop_importance", "ss_importance", "place_nature"):
        shops[column] = "p"
    shops["organizer"], shops["district"], shops["upazila"] = "o", "d", "u"
    roads = project(np.array([90.0]), np.array([23.0]))
    out = spatial_features(shops, np.zeros((0, 2)), roads).set_index("shop_code")
    assert out.loc["a", "shops_250m"] == 1 and out.loc["a", "shops_1000m"] == 2
    assert out.loc["a", "same_type_1000m"] == 1
    assert out.loc["a", "main_road_m"] == pytest.approx(0, abs=1)
    assert pd.isna(out.loc["d", "shops_250m"])
    assert out.loc["b", "urban"] == 1 and out.loc["a", "urban"] == 0


def test_median_baseline_learns_from_training_rows_only():
    train = pd.DataFrame({"shop_type": ["a", "a", "b"], "shop_importance": ["1", "1", "1"]})
    rows = pd.DataFrame({"shop_type": ["a", "c"], "shop_importance": ["1", "1"]})
    out = potential.median_baseline(train, np.array([2.0, 4.0, 10.0]), rows)
    assert out.tolist() == [3.0, 4.0]  # unseen group gets the overall median
