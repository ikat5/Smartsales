from datetime import date, timedelta

import numpy as np
import polars as pl
from affine import Affine
from shapely.geometry import box

from smartsales.data import festivals, geography, retail_network
from smartsales.features import weather

AREAS = retail_network.Areas(
    districts={"A": box(0, 0, 1, 1), "B": box(1, 0, 2, 1)},
    upazila_points={("A", "a1"): (0.5, 0.5)},
)


def shops(**columns):
    base = {"shop_code": ["s1"], "freq_type": ["freq_7"], "visit_target": [None]}
    return pl.DataFrame(base | columns, strict=False)


def test_visits_use_target_else_default_and_keep_the_code():
    frame = shops(shop_code=["s1", "s2"], freq_type=["freq_140", None], visit_target=[12.0, None])
    out = retail_network.add_visits(frame, 4)
    assert out["visits_per_month"].to_list() == [12.0, 4.0]
    assert out["freq_code"].to_list() == [140, None]
    assert out["visits_source"].to_list() == ["PUBLIC_DATASET visit_target", "ASSUMPTION default"]


def test_gps_quality():
    frame = pl.DataFrame(
        {
            # inside, just over the edge, wrong district, no GPS, nothing known, GPS only
            "latitude": [0.2, 0.2, 0.2, None, None, 0.3],
            "longitude": [0.2, 1.005, 1.5, None, None, 1.5],
            "zila": ["A", "A", "A", "A", None, None],
            "upazila": ["a1", "a1", "a1", "a1", None, None],
        }
    )
    out = retail_network.locate(frame, AREAS)
    assert out["gps_quality"].to_list() == [
        "exact", "exact", "imputed_upazila", "imputed_upazila", "missing", "exact",
    ]  # fmt: skip
    assert out["district"].to_list() == ["A", "A", "A", "A", None, "B"]
    assert out["latitude"].to_list() == [0.2, 0.2, 0.5, 0.5, None, 0.3]


def test_every_row_is_kept_or_reviewed():
    shop_rows = pl.DataFrame({"shop_code": ["s1", "s1", "s2"]})
    target_rows = pl.DataFrame({"shop_code": ["s1", None, "zz", "s1"], "prod_1": [1, 2, 3, 4]})
    kept, review = retail_network.split_shops(shop_rows)
    assert (kept.height, review.height) == (2, 1)
    kept, review = retail_network.split_targets(target_rows, shop_rows)
    assert (kept.height, review.height) == (1, 3)
    assert review["row_number"].to_list() == [2, 3, 4]


def test_audit_counts():
    shop_rows = pl.DataFrame(
        {"shop_code": ["s1", "s2"], "latitude": [0.1, None], "zila": ["A", "A"]}
    )
    target_rows = pl.DataFrame(
        {"shop_code": ["s1", None], "prod_1": [1.0, 1.0], "prod_2": [2.0, 1.0], "total": [3.5, 2.0]}
    )
    products = pl.DataFrame({"product_id": [1, 2], "sku_id": [1, 2]})
    found = retail_network.audit(shop_rows, target_rows, products)
    assert found["shops without target values"] == 1
    assert found["target rows with no shop code"] == 1
    assert found["rows where total differs from the sum of products"] == 1


def test_population_within_radius_matches_brute_force():
    grid = np.arange(400, dtype=np.float32).reshape(20, 20)
    population = geography.Population.__new__(geography.Population)
    population.grid, population.transform = grid, Affine(0.001, 0, 90.0, 0, -0.001, 24.0)
    lat, lon = np.array([23.9895]), np.array([90.0105])
    rows, cols = np.mgrid[0:20, 0:20]
    north = (rows - 10) * 0.001 * 110_570
    east = (cols - 10) * 0.001 * 111_320 * np.cos(np.radians(lat[0]))
    expected = grid[np.hypot(north, east) <= 300].sum()
    assert population.within(lat, lon, radius_m=300)[0] == expected


def test_heat_index_matches_noaa_table():
    # NOAA: 90 F at 70 % is about 105 F.
    got = weather.heat_index_c(np.array([32.22]), np.array([70.0]))[0]
    assert abs(got - 40.8) < 0.7


def test_monthly_weather_features():
    days = [date(2015, 1, 1) + timedelta(i) for i in range(31)]
    daily = pl.DataFrame(
        {
            "district": ["A"] * 31,
            "date": days,
            "temperature_2m_mean": [18.0] * 31,
            "temperature_2m_min": [10.0] * 5 + [16.0] * 26,
            "temperature_2m_max": [24.0] * 31,
            "relative_humidity_2m_mean": [60.0] * 31,
            "precipitation_sum": [1.0] * 31,
        }
    )
    rules = {
        "hot_humid_heat_index_c": {"value": 41},
        "cold_day_min_temp_c": {"value": 15},
        "normal_years": {"value": [2015, 2024]},
    }
    row = weather.monthly_features(daily, rules).row(0, named=True)
    assert (row["cold_days"], row["hot_humid_days"], row["rain_mm"]) == (5, 0, 31.0)
    assert row["temp_mean_c_anomaly"] == 0.0


def test_festival_features():
    events = festivals.calendar()
    months = festivals.monthly_features(events)
    assert months.height == 13 * 12
    ramadans = events.filter(pl.col("festival") == "ramadan")
    assert ramadans["start"].dt.year().to_list() == list(range(2015, 2028))
    assert ramadans["year"].to_list() == list(range(2015, 2028))
    october = months.filter(pl.col("month") == date(2025, 10, 1)).row(0, named=True)
    assert october["durga_puja_days"] == 2  # 29 Sep - 2 Oct
    march = months.filter(pl.col("month") == date(2025, 3, 1)).row(0, named=True)
    assert march["ramadan_days"] == 29  # 2-30 March, Eid on 31 March
    assert march["eid_al_fitr_days"] == 1
    assert march["pre_eid_days"] == 14
    assert months.filter(pl.col("month") == date(2015, 1, 1))["wedding_days"][0] == 31
