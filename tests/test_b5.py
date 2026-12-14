"""Stage B5 tests on small made-up data. No model weights are downloaded."""

import numpy as np
import pandas as pd
import pytest

from smartsales.forecast import backtest, baselines, ensemble, gbm
from smartsales.forecast.dataset import WEATHER, Dataset, climate_scenarios, months
from smartsales.forecast.metrics import calibrate, conformal_width, coverage, replaces, wape
from smartsales.forecast.reconcile import nodes, reconcile

MONTHS = pd.date_range("2022-01-01", periods=36, freq="MS")
ORIGIN = MONTHS[29]


def small_dataset(seed: int = 0) -> Dataset:
    rng = np.random.default_rng(seed)
    parts = []
    for i in range(12):
        season = 1 + 0.4 * np.sin(2 * np.pi * MONTHS.month / 12)
        parts.append(
            pd.DataFrame(
                {
                    "unique_id": f"s{i}",
                    "ds": MONTHS,
                    "y": rng.poisson(100 * (i + 1) * season).astype(float),
                    "stockout": False,
                    "temp_mean_c": rng.normal(26, 3, len(MONTHS)),
                    "promotion": (rng.random(len(MONTHS)) < 0.1).astype(float),
                    "series_id": i,
                }
            )
        )
    frame = pd.concat(parts, ignore_index=True)
    climate = pd.concat(
        frame[["unique_id", "ds"]].assign(scenario=name, temp_mean_c=temp)
        for name, temp in (("cold", 20.0), ("normal", 26.0), ("mild", 32.0))
    )
    return Dataset(
        name="small",
        label="SYNTHETIC",
        frame=frame,
        future=["temp_mean_c", "promotion"],
        weather=["temp_mean_c"],
        climate=climate,
        static=["series_id"],
    )


def after_origin_changed(data: Dataset) -> Dataset:
    """Same data up to ORIGIN; sales and weather after it are different."""
    frame = data.frame.copy()
    later = frame["ds"] > ORIGIN
    frame.loc[later, "y"] = frame.loc[later, "y"] * 7 + 1000
    frame.loc[later, "temp_mean_c"] = 99.0
    return Dataset(**{**data.__dict__, "frame": frame})


def test_lightgbm_sees_nothing_after_the_origin():
    data, changed = small_dataset(), after_origin_changed(small_dataset())
    results = []
    for dataset in (data, changed):
        fitted = gbm.fit(dataset, ORIGIN, gbm.history_features(dataset))
        inputs = [fitted.design(h, fitted.rows(h, "normal")) for h in (1, 2)]
        results.append((inputs, fitted.predict()))
    for before, after in zip(results[0][0], results[1][0], strict=True):
        pd.testing.assert_frame_equal(before, after)
    pd.testing.assert_frame_equal(results[0][1], results[1][1])


def test_an_origin_one_month_before_the_end_forecasts_that_month_only():
    data = small_dataset()
    fitted = gbm.fit(data, MONTHS[-2], gbm.history_features(data))
    assert set(fitted.predict()["ds"]) == {MONTHS[-1]}


def test_lags_use_only_earlier_months():
    data = small_dataset()
    lags = gbm.history_features(data)
    series = data.frame[data.frame["unique_id"] == "s0"].reset_index(drop=True)
    row = lags[(lags["unique_id"] == "s0") & (lags["ds"] == MONTHS[20])].iloc[0]
    assert row["lag1"] == pytest.approx(np.log1p(series["y"][19]))
    assert row["lag12"] == pytest.approx(np.log1p(series["y"][8]))


def test_baselines_see_nothing_after_the_origin():
    before = baselines.predict(small_dataset(), ORIGIN)
    after = baselines.predict(after_origin_changed(small_dataset()), ORIGIN)
    for name, table in before.items():
        pd.testing.assert_frame_equal(table, after[name])
        assert (table["p10"] <= table["p50"]).all() and (table["p50"] <= table["p90"]).all()


def test_forecast_weather_is_the_climate_value_not_the_actual():
    data = small_dataset()
    rows = data.frame[data.frame["ds"] == ORIGIN + months(1)]
    for scenario, temp in (("cold", 20.0), ("mild", 32.0)):
        assert (data.at_forecast_time(rows, ORIGIN, scenario)["temp_mean_c"] == temp).all()


def test_climate_scenarios_use_2015_to_2024_only():
    years = range(2015, 2026)
    weather = pd.DataFrame({"district": "d", "ds": [pd.Timestamp(y, 1, 1) for y in years]})
    for column in WEATHER:
        weather[column] = [y - 2015 for y in years]
    weather.loc[weather["ds"].dt.year == 2025, WEATHER] = 1000
    out = climate_scenarios(weather, [pd.Timestamp("2027-01-01")]).set_index("scenario")
    assert out.loc["normal", "temp_mean_c"] == 4.5
    assert out.loc["cold", "temp_mean_c"] < 4.5 < out.loc["mild", "temp_mean_c"]
    assert out.loc["cold", "cold_days"] > out.loc["mild", "cold_days"]


def test_wape_zero_denominator_is_missing_not_zero():
    assert wape(np.zeros(3), np.ones(3)) is None
    assert wape(np.array([10.0, 0.0]), np.array([8.0, 1.0])) == pytest.approx(0.3)


def test_coverage_and_conformal_width():
    actual = np.array([1.0, 5.0, 9.0, 20.0])
    assert coverage(actual, np.full(4, 2.0), np.full(4, 10.0)) == 0.5
    low, high = np.full(100, 100.0), np.full(100, 100.0)
    values = np.linspace(50, 200, 100)
    width = conformal_width(values, low, high)
    widened = (np.expm1(np.log1p(low) - width), np.expm1(np.log1p(high) + width))
    assert coverage(values, *widened) == pytest.approx(0.8, abs=0.02)


def test_calibration_uses_only_months_known_at_the_origin():
    preds = pd.DataFrame(
        {"unique_id": "a", "ds": MONTHS[:12], "h": 2, "y": 100.0, "stockout": False,
         "p10": 90.0, "p50": 100.0, "p90": 110.0}
    )  # fmt: skip
    target = preds["ds"] == MONTHS[11]
    changed = preds.copy()
    changed.loc[changed["ds"] > MONTHS[9], "y"] = 100_000.0  # after the origin of month 11
    one, two = calibrate(preds)[target], calibrate(changed)[target]
    assert one[["p10", "p90"]].to_numpy().tolist() == two[["p10", "p90"]].to_numpy().tolist()


def test_replacement_rule():
    base = {"wape": 0.20, "coverage": 0.5}
    assert replaces({"wape": 0.19, "coverage": 0.8}, base)
    assert not replaces({"wape": 0.195, "coverage": 0.8}, base)  # under 5% better
    assert not replaces({"wape": 0.10, "coverage": 0.6}, base)  # band too narrow
    assert not replaces({"wape": None, "coverage": 0.8}, base)


def test_ensemble_weights_come_from_the_window_only():
    def table(window_error: float, test_error: float) -> pd.DataFrame:
        error = np.where(MONTHS[:12] < MONTHS[6], window_error, test_error)
        return pd.DataFrame(
            {"unique_id": "a", "ds": MONTHS[:12], "y": 100.0, "stockout": False,
             "p10": 90.0, "p50": 100.0 + error, "p90": 120.0}
        )  # fmt: skip

    preds = {"good_then_bad": table(1, 500), "bad_then_good": table(50, 0)}
    assert ensemble.choose(preds, list(MONTHS[:6])) == {"good_then_bad": 1.0}


def test_test_months_follow_the_weight_months():
    data = small_dataset()
    assert len(backtest.test_months(data)) == 12
    assert backtest.weight_months(data)[-1] == backtest.test_months(data)[0] - months(2)


def test_reconciliation_is_coherent_and_moves_toward_the_upper_forecasts():
    rng = np.random.default_rng(1)
    place = {"d1": "north", "d2": "north", "d3": "south"}
    history = pd.concat(
        pd.DataFrame(
            {"division": div, "district": d, "ds": MONTHS[:12],
             "y": rng.normal(100, 10, 12), "p50": rng.normal(100, 10, 12)}
        )
        for d, div in place.items()
    )  # fmt: skip
    actual = nodes(history, "y")[0].set_index(["unique_id", "ds"])["y"]
    fitted = nodes(history, "p50")[0].set_index(["unique_id", "ds"])["y"]
    insample = pd.DataFrame({"y": actual, "model": fitted}).reset_index()
    first_month = history[history["ds"] == MONTHS[0]]["y"].sum()
    assert actual["Bangladesh", MONTHS[0]] == pytest.approx(first_month)

    hat = pd.DataFrame(
        {"division": list(place.values()), "district": list(place), "ds": MONTHS[12],
         "p10": 80.0, "p50": 100.0, "p90": 120.0}
    )  # fmt: skip
    upper = pd.DataFrame({"unique_id": ["Bangladesh"], "ds": [MONTHS[12]], "p50": [360.0]})
    out = reconcile(hat, upper, insample)
    assert 300 < out["p50"].sum() <= 360 + 1e-6
    assert (out["p10"] <= out["p50"]).all() and (out["p50"] <= out["p90"]).all()

    agreeing = upper.assign(p50=300.0)
    assert reconcile(hat, agreeing, insample)["p50"].to_numpy() == pytest.approx(100.0, abs=1e-6)
