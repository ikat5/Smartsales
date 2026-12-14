"""SYNTHETIC monthly sales panel. It shows the method; it is not evidence about any real market."""

from datetime import date
from typing import Any

import numpy as np
import polars as pl


def month_range(start: date, months: int) -> list[date]:
    first = start.year * 12 + start.month - 1
    return [date(m // 12, m % 12 + 1, 1) for m in range(first, first + months)]


def _grid(frame: pl.DataFrame, districts: list[str], months: list[date], column: str) -> np.ndarray:
    """District x month matrix; refuses to guess a missing cell."""
    index = pl.DataFrame({"district": districts}).join(
        pl.DataFrame({"month": months}), how="cross", maintain_order="left_right"
    )
    joined = index.join(frame, on=["district", "month"], how="left", maintain_order="left")
    values = joined[column].to_numpy().astype(float)
    if np.isnan(values).any():
        missing = joined.filter(pl.col(column).is_null())["district"].unique().sort().to_list()
        raise ValueError(f"no {column} for: {', '.join(missing)}")
    return values.reshape(len(districts), len(months))


def generate(
    districts: pl.DataFrame,  # district, population, shops, urban_share
    weather: pl.DataFrame,  # district, month, temp_mean_c, humidity_pct, hot_humid_days, cold_days
    festivals: pl.DataFrame,  # month, <festival>_days, pre_eid_days
    products: pl.DataFrame,
    split: dict[str, float],  # category -> share of net sales
    net_sales_bdt: float,
    config: dict[str, Any],
) -> tuple[pl.DataFrame, pl.DataFrame]:
    """(panel of observed sales, true demand). Arrays are district x sku x month."""
    rng = np.random.default_rng(config["seed"])
    months = month_range(config["start_month"], config["months"])
    names = districts["district"].to_list()
    skus = products.sort("sku_id")
    n_d, n_s, n_t = len(names), skus.height, len(months)
    groups = skus["season_group"].to_list()
    categories = skus["category"].to_list()

    exponent = config["base"]["population_exponent"]
    base = (
        districts["population"].to_numpy() ** exponent
        * districts["shops"].to_numpy() ** (1 - exponent)
        * (1 + districts["urban_share"].to_numpy())
    )
    taste = rng.lognormal(0, config["base"]["district_taste_sigma"], (n_d, n_s))

    drivers = {
        "hot_humid": _grid(weather, names, months, "hot_humid_days") / 30,
        "temp": _grid(weather, names, months, "temp_mean_c") - config["temp_reference_c"],
        "cold": _grid(weather, names, months, "cold_days") / 30,
        "dry": np.clip(
            config["humidity_reference_pct"] - _grid(weather, names, months, "humidity_pct"),
            0,
            None,
        ),
    }
    season = np.stack(
        [np.exp(sum(config["season"][g][k] * v for k, v in drivers.items())) for g in groups],
        axis=1,
    )

    calendar = pl.DataFrame({"month": months}).join(
        festivals, on="month", how="left", maintain_order="left"
    )
    lift = sum(
        coefficient * calendar[f"{name}_days"].to_numpy().astype(float)
        for name, coefficient in config["festival_per_day"].items()
    )
    weight = np.array([config["festival_category_weight"][c] for c in categories])
    festival = 1 + weight[:, None] * np.asarray(lift)[None, :]

    promo_rule = config["promotion"]
    promo = rng.random((n_s, n_t)) < promo_rule["probability"]
    price_index = 1 - promo_rule["discount"] * promo
    price_lift = price_index ** promo_rule["elasticity"]

    # Years from the middle of the scaling window, for price and volume trends.
    first, last = config["scale_window"]
    window = np.array([first <= m <= last for m in months])
    years = (np.arange(n_t) - np.flatnonzero(window).mean()) / 12
    increase = config["annual_price_increase"]
    list_price = skus["price_bdt"].to_numpy()[:, None] * (1 + increase) ** years[None, :]
    volume_trend = ((1 + config["annual_value_growth"]) / (1 + increase)) ** years

    ramp = config["launch_ramp_months"]
    launch = np.ones((n_s, n_t))
    for s, month in enumerate(skus["launch_month"].to_list()):
        if month is not None:
            since = np.array([(m.year - month.year) * 12 + m.month - month.month for m in months])
            launch[s] = np.clip((since + 1) / ramp, 0, 1)

    shape = (
        base[:, None, None]
        * taste[:, :, None]
        * season
        * (festival * price_lift * volume_trend * launch)[None, :, :]
    )

    # Scale each SKU so its expected value in the window equals its share of net sales.
    listed = {c: split[c] for c in set(categories)}
    mix = skus["mix_weight"].to_numpy()
    totals = {c: mix[[x == c for x in categories]].sum() for c in listed}
    target = np.array(
        [
            net_sales_bdt * listed[c] / sum(listed.values()) * mix[s] / totals[c]
            for s, c in enumerate(categories)
        ]
    )
    paid = list_price * price_index
    value = (shape * paid[None, :, :])[:, :, window].sum(axis=(0, 2))
    mean = shape * (target / value)[None, :, None]

    k = config["noise_dispersion"]
    demand = rng.negative_binomial(k, k / (k + mean))
    stock = config["stockout"]
    stockout = (rng.random(mean.shape) < stock["probability"]) & (demand > 0)
    low, high = stock["share_sold"]
    share = rng.uniform(float(low), float(high), mean.shape)
    sold = np.where(stockout, np.floor(demand * share), demand).astype(np.int64)

    d, s, t = (a.ravel() for a in np.indices((n_d, n_s, n_t)))
    keys = {
        "month": pl.Series(months)[t],
        "district": pl.Series(names)[d],
        "sku_id": skus["sku_id"].to_numpy()[s],
    }
    panel = pl.DataFrame(
        keys
        | {
            "category": pl.Series(categories)[s],
            "sales_units": sold.ravel(),
            "value_bdt": (sold * paid[None, :, :]).ravel().round(2),
            "list_price_bdt": list_price[s, t].round(2),
            "unit_price_bdt": paid[s, t].round(2),
            "promotion": promo[s, t],
            "stockout": stockout.ravel(),
            "on_sale": launch[s, t] > 0,
        }
    ).with_columns(
        pl.lit("actual_sales").alias("number_type"),
        pl.lit("month").alias("period_type"),
        pl.lit("pieces").alias("unit"),
        pl.lit("SYNTHETIC").alias("source_label"),
    )
    truth = pl.DataFrame(
        keys | {"latent_demand_units": demand.ravel().astype(np.int64)}
    ).with_columns(pl.lit("SYNTHETIC").alias("source_label"))
    return panel, truth


def shop_weights(shops: pl.DataFrame, population_exponent: float) -> np.ndarray:
    """Potential of each shop: company target value, else the median of similar shops."""
    value = pl.when(pl.col("target_total") > 0).then(pl.col("target_total"))
    filled = shops.with_columns(value.alias("potential")).with_columns(
        pl.coalesce(
            "potential",
            pl.col("potential").median().over("shop_type", "shop_importance"),
            pl.col("potential").median().over("shop_type"),
            pl.col("potential").median(),
            pl.lit(1.0),
        ).alias("potential")
    )
    nearby = filled["population_1km"].fill_null(filled["population_1km"].median()).fill_null(1.0)
    crowd = (nearby.to_numpy() + 1) / (float(np.median(nearby.to_numpy())) + 1)
    return np.asarray(filled["potential"].to_numpy() * crowd**population_exponent)


def split_to_shops(
    panel: pl.DataFrame, shops: pl.DataFrame, config: dict[str, Any], seed: int
) -> pl.DataFrame:
    """Share one district's units out to its shops. Only non-zero rows are returned."""
    rng = np.random.default_rng([config["seed"], seed])
    rule = config["shop"]
    weights = shop_weights(shops, rule["population_exponent"])
    weights = weights * rng.lognormal(0, rule["taste_sigma"], len(weights))
    weights = weights / weights.sum()
    codes = shops["shop_code"]
    parts = []
    for month, sku, units in panel.select("month", "sku_id", "sales_units").iter_rows():
        counts = rng.multinomial(units, weights)
        hit = np.flatnonzero(counts)
        parts.append(
            pl.DataFrame({"shop_code": codes.gather(hit), "sales_units": counts[hit]}).with_columns(
                pl.lit(month).alias("month"), pl.lit(sku).alias("sku_id")
            )
        )
    return pl.concat(parts).with_columns(
        pl.lit("actual_sales").alias("number_type"),
        pl.lit("pieces").alias("unit"),
        pl.lit("SYNTHETIC").alias("source_label"),
    )
