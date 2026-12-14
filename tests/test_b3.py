from datetime import date
from pathlib import Path

import numpy as np
import polars as pl
import pytest
import yaml
from polars.testing import assert_frame_equal

from smartsales.data import festivals, synthetic

REFERENCE = Path(__file__).resolve().parents[1] / "data" / "reference"
CONFIG = yaml.safe_load((REFERENCE / "synthetic_effects.yaml").read_text())
PRODUCTS = pl.read_csv(REFERENCE / "demo_products.csv", try_parse_dates=True)
SPLIT = yaml.safe_load((REFERENCE / "kohinoor_public.yaml").read_text())["category_sales_split"][
    "value"
]
NET_SALES = 6_469_741_882.0
MONTHS = synthetic.month_range(CONFIG["start_month"], CONFIG["months"])


def inputs():
    districts = pl.DataFrame(
        {
            "district": ["A", "B", "C"],
            "population": [5e6, 2e6, 1e6],
            "shops": [9000, 4000, 2000],
            "urban_share": [0.8, 0.3, 0.1],
        }
    )
    # Hot in July, cold in January.
    weather = pl.DataFrame(
        [
            {
                "district": d,
                "month": m,
                "temp_mean_c": 25 - 6 * np.cos(2 * np.pi * (m.month - 1) / 12),
                "humidity_pct": 75 - 8 * np.cos(2 * np.pi * (m.month - 1) / 12),
                "hot_humid_days": 20.0 if 4 <= m.month <= 9 else 0.0,
                "cold_days": 20.0 if m.month in (12, 1, 2) else 0.0,
            }
            for d in districts["district"]
            for m in MONTHS
        ]
    )
    return districts, weather, festivals.monthly_features(festivals.calendar())


@pytest.fixture(scope="module")
def panel():
    return synthetic.generate(*inputs(), PRODUCTS, SPLIT, NET_SALES, CONFIG)


def test_shape_labels_and_no_negatives(panel):
    frame, truth = panel
    assert frame.height == truth.height == 3 * 20 * 60
    assert frame["sales_units"].min() >= 0
    assert frame["source_label"].unique().to_list() == ["SYNTHETIC"]
    assert "latent_demand_units" not in frame.columns
    assert (truth["latent_demand_units"] >= frame["sales_units"]).all()


def test_same_seed_same_panel(panel):
    again, _ = synthetic.generate(*inputs(), PRODUCTS, SPLIT, NET_SALES, CONFIG)
    assert_frame_equal(panel[0], again)


def test_scaled_to_net_sales(panel):
    first, last = CONFIG["scale_window"]
    total = panel[0].filter(pl.col("month").is_between(first, last))["value_bdt"].sum()
    assert abs(total / NET_SALES - 1) < 0.05


def test_weather_seasonality_per_category(panel):
    monthly = (
        panel[0]
        .filter(pl.col("month") >= date(2024, 1, 1))
        .group_by("category", "month")
        .agg(pl.col("sales_units").sum())
    )
    hot = {m: float(4 <= m.month <= 9) for m in MONTHS}
    cold = {m: float(m.month in (12, 1, 2)) for m in MONTHS}
    for category, driver in (("talc_and_prickly_heat", hot), ("skin_care", cold)):
        part = monthly.filter(pl.col("category") == category)
        flags = [driver[m] for m in part["month"]]
        assert np.corrcoef(part["sales_units"].to_numpy(), flags)[0, 1] > 0.6, category


def test_new_products_sell_nothing_before_launch(panel):
    before = panel[0].filter((pl.col("sku_id") == 14) & (pl.col("month") < date(2023, 7, 1)))
    assert before["sales_units"].sum() == 0
    assert not before["on_sale"].any()


def test_missing_weather_is_refused():
    districts, weather, events = inputs()
    with pytest.raises(ValueError, match="C"):
        synthetic.generate(
            districts,
            weather.filter(pl.col("district") != "C"),
            events,
            PRODUCTS,
            SPLIT,
            NET_SALES,
            CONFIG,
        )


def test_shop_split_adds_up_to_district(panel):
    district = panel[0].filter(pl.col("district") == "B")
    shops = pl.DataFrame(
        {
            "shop_code": [f"s{i}" for i in range(50)],
            "shop_type": ["t1"] * 50,
            "shop_importance": ["i1"] * 50,
            "population_1km": [1000.0] * 50,
            "target_total": [float(i % 5) for i in range(50)],
        }
    )
    split = synthetic.split_to_shops(district, shops, CONFIG, seed=0)
    assert split["sales_units"].sum() == district["sales_units"].sum()
    assert split["sales_units"].min() > 0
