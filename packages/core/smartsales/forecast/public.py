"""Real public datasets as monthly `Dataset`s (PUBLIC_BENCHMARK: method validation only).

Kaggle data is never redistributed: only scores leave this code.
"""

from datetime import date
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import polars as pl

from smartsales.data import festivals
from smartsales.forecast.dataset import Dataset

LABEL = "PUBLIC_BENCHMARK"


def _interim(root: Path, name: str) -> Path:
    return root / "data" / "interim" / "kaggle" / name


def _month(column: str = "date") -> pl.Expr:
    return pl.col(column).str.to_date().dt.truncate("1mo").alias("ds")


def _dataset(
    name: str,
    table: pl.DataFrame,
    future: list[str],
    static: list[str],
    excluded: dict[str, int],
    weather: list[str] | None = None,
) -> Dataset:
    """Complete the month grid (missing y stays missing) and number the static ids."""
    frame = table.to_pandas()
    frame["ds"] = pd.to_datetime(frame["ds"])
    every_month = pd.date_range(frame["ds"].min(), frame["ds"].max(), freq="MS")
    grid = pd.MultiIndex.from_product(
        [sorted(frame["unique_id"].unique()), every_month], names=["unique_id", "ds"]
    )
    full = frame.set_index(["unique_id", "ds"]).reindex(grid).reset_index()
    full[static] = full.groupby("unique_id")[static].ffill()
    full[static] = full.groupby("unique_id")[static].bfill()
    for column in static:
        full[column] = full[column].astype("category").cat.codes
    # A month with no record has no promotions, holidays or open days.
    plain = [c for c in future if c not in (weather or [])]
    full[plain] = full[plain].fillna(0).astype(float)
    full["stockout"] = False
    return Dataset(
        name=name,
        label=LABEL,
        frame=full,
        future=future,
        weather=weather or [],
        static=static,
        excluded=excluded,
    )


def m5(root: Path) -> Dataset:
    folder = _interim(root, "m5-forecasting-accuracy")
    calendar = pl.read_parquet(folder / "calendar.parquet").with_columns(_month())
    sales = pl.read_parquet(folder / "sales_train_evaluation.parquet")
    days = [c for c in sales.columns if c.startswith("d_")]
    daily = (
        sales.group_by("store_id", "dept_id")
        .agg(pl.col(days).sum())
        .unpivot(on=days, index=["store_id", "dept_id"], variable_name="d", value_name="y")
        .join(calendar.select("d", "date", "ds", "wm_yr_wk"), on="d")
    )
    observed = daily.group_by("ds").agg(pl.col("date").n_unique().alias("days"))
    complete = observed.filter(pl.col("days") >= pl.col("ds").dt.month_end().dt.day())["ds"]
    partial = daily.filter(~pl.col("ds").is_in(complete.implode()))
    monthly = (
        daily.filter(pl.col("ds").is_in(complete.implode()))
        .group_by("store_id", "dept_id", "ds")
        .agg(pl.col("y").sum())
    )

    events = calendar.group_by("ds").agg(
        pl.col("event_name_1").is_not_null().sum().alias("event_days"),
        pl.col("snap_ca").sum(),
        pl.col("snap_tx").sum(),
        pl.col("snap_wi").sum(),
    )
    prices = (
        pl.read_parquet(folder / "sell_prices.parquet")
        .with_columns(pl.col("item_id").str.replace(r"_\d+$", "").alias("dept_id"))
        .join(calendar.select("wm_yr_wk", "ds").unique(), on="wm_yr_wk")
        .group_by("store_id", "dept_id", "ds")
        .agg(pl.col("sell_price").mean().alias("price"))
    )
    snap = (
        pl.when(pl.col("store_id").str.starts_with("CA"))
        .then("snap_ca")
        .when(pl.col("store_id").str.starts_with("TX"))
        .then("snap_tx")
        .otherwise("snap_wi")
    )
    table = (
        monthly.join(events, on="ds")
        .join(prices, on=["store_id", "dept_id", "ds"], how="left")
        .with_columns(
            snap.alias("snap_days"),
            pl.col("ds").dt.month_end().dt.day().alias("days_in_month"),
            (pl.col("store_id") + "|" + pl.col("dept_id")).alias("unique_id"),
        )
        .select(
            "unique_id",
            "ds",
            "y",
            "event_days",
            "snap_days",
            "price",
            "days_in_month",
            "store_id",
            "dept_id",
        )  # fmt: skip
    )
    return _dataset(
        "m5",
        table,
        ["event_days", "snap_days", "price", "days_in_month"],
        ["store_id", "dept_id"],
        {"days in a partial month": partial["date"].n_unique()},
    )


def favorita(root: Path) -> Dataset:
    folder = _interim(root, "store-sales-time-series-forecasting")
    daily = pl.read_parquet(folder / "train.parquet").with_columns(_month())
    cut = date(2017, 8, 1)  # the data stops on 15 August 2017
    partial = daily.filter(pl.col("ds") >= cut).height
    holidays = (
        pl.read_parquet(folder / "holidays_events.parquet")
        .filter((pl.col("locale") == "National") & ~pl.col("transferred"))
        .with_columns(_month())
        .group_by("ds")
        .agg(pl.col("date").n_unique().alias("holiday_days"))
    )
    table = (
        daily.filter(pl.col("ds") < cut)
        .group_by("store_nbr", "family", "ds")
        .agg(pl.col("sales").sum().alias("y"), pl.col("onpromotion").sum())
        .join(holidays, on="ds", how="left")
        .with_columns(
            pl.col("holiday_days").fill_null(0),
            pl.col("ds").dt.month_end().dt.day().alias("days_in_month"),
            (pl.col("store_nbr").cast(pl.String) + "|" + pl.col("family")).alias("unique_id"),
        )
        .select(
            "unique_id",
            "ds",
            "y",
            "onpromotion",
            "holiday_days",
            "days_in_month",
            "store_nbr",
            "family",
        )  # fmt: skip
    )
    return _dataset(
        "favorita",
        table,
        ["onpromotion", "holiday_days", "days_in_month"],
        ["store_nbr", "family"],
        {"daily rows in the partial month": partial},
    )


def rossmann(root: Path) -> Dataset:
    daily = pl.read_parquet(_interim(root, "rossmann-store-sales") / "train.parquet")
    daily = daily.with_columns(_month())
    is_open = pl.col("open") == 1
    table = (
        daily.group_by("store", "ds")
        .agg(
            pl.col("sales").filter(is_open).mean().alias("y"),  # mean sales per open day
            is_open.sum().alias("open_days"),
            pl.col("promo").sum().alias("promo_days"),
            pl.col("school_holiday").sum().alias("school_holiday_days"),
            (pl.col("state_holiday") != "0").sum().alias("state_holiday_days"),
        )
        .with_columns(
            pl.col("store").cast(pl.String).alias("unique_id"), pl.col("store").alias("store_id")
        )
        .drop("store")
    )
    future = ["open_days", "promo_days", "school_holiday_days", "state_holiday_days"]
    closed = daily.filter(~is_open).height
    return _dataset(
        "rossmann", table, future, ["store_id"], {"closed days (not in the daily mean)": closed}
    )


def walmart(root: Path, first_scored: date = date(2013, 4, 1)) -> Dataset:
    folder = _interim(root, "walmart-recruiting-sales-in-stormy-weather")
    daily = pl.read_parquet(folder / "train.parquet").with_columns(_month())
    pairs = ["store_nbr", "item_nbr"]
    # Chosen from sales before the first scored month, so the choice cannot see the test period.
    sold = daily.filter(pl.col("ds") < first_scored).group_by(pairs).agg(pl.col("units").sum())
    sold = sold.filter(pl.col("units") > 0).select(pairs)
    kept = daily.join(sold, on=pairs)

    def number(column: str) -> pl.Expr:  # "T" is a trace of rain, "M" is missing
        return pl.col(column).str.strip_chars().replace("T", "0").cast(pl.Float64, strict=False)

    weather = (
        pl.read_parquet(folder / "weather.parquet")
        .with_columns(
            _month(),
            ((number("tavg") - 32) * 5 / 9).alias("temp"),
            (number("preciptotal") * 25.4).alias("rain"),
        )
        .group_by("station_nbr", "ds")
        .agg(
            pl.col("temp").mean().alias("temp_mean_c"),
            (pl.col("rain").mean() * 30).alias("rain_mm"),
        )
    )
    pair_id = pl.col("store_nbr").cast(pl.String) + "|" + pl.col("item_nbr").cast(pl.String)
    table = (
        kept.group_by("store_nbr", "item_nbr", "ds")
        .agg(pl.col("units").mean().alias("y"))  # test-window days are missing from the file
        .join(pl.read_parquet(folder / "key.parquet"), on="store_nbr")
        .join(weather, on=["station_nbr", "ds"], how="left")
        .with_columns(
            pair_id.alias("unique_id"),
            pl.col("ds").dt.month().alias("month_number"),
            pl.col("store_nbr").alias("store_id"),
            pl.col("item_nbr").alias("item_id"),
        )
        .select(
            "unique_id",
            "ds",
            "y",
            "temp_mean_c",
            "rain_mm",
            "month_number",
            "store_id",
            "item_id",
        )  # fmt: skip
    )
    excluded = daily.select(pairs).unique().height - sold.height
    return _dataset(
        "walmart",
        table,
        ["month_number", "temp_mean_c", "rain_mm"],
        ["store_id", "item_id"],
        {"item x store pairs with no sale before the first scored month": excluded},
        weather=["temp_mean_c", "rain_mm"],
    )


LOADERS = {"m5": m5, "favorita": favorita, "rossmann": rossmann, "walmart": walmart}


def eid_effect(root: Path, lags: int = 14) -> pd.DataFrame:
    """Percent change in one Bangladeshi retailer's daily sales during Ramadan and around Eid.

    Least squares on log(sales + 1) with weekday, trend and annual-cycle controls; intervals use
    Newey-West standard errors because daily sales are autocorrelated.
    """
    daily = pd.read_parquet(root / "data" / "interim" / "bd_retailer_daily" / "dataset.parquet")
    daily = daily.sort_values("date", ignore_index=True)
    events = festivals.calendar(int(daily["date"].dt.year.min()), int(daily["date"].dt.year.max()))
    flags: dict[str, set[date]] = {"ramadan": set(), "pre_eid_14_days": set(), "eid_days": set()}
    for row in events.iter_rows(named=True):
        span = pd.date_range(row["start"], row["end"]).date
        if row["festival"] == "ramadan":
            flags["ramadan"].update(span)
        elif row["festival"].startswith("eid_"):
            flags["eid_days"].update(span)
            before = pd.date_range(end=row["start"], periods=festivals.EID_BUILD_UP_DAYS + 1)[:-1]
            flags["pre_eid_14_days"].update(before.date)
    days = daily["date"].dt.date
    x: dict[str, Any] = {name: days.isin(found).astype(float) for name, found in flags.items()}
    year = 2 * np.pi * daily["date"].dt.dayofyear / 365.25
    x |= {"constant": 1.0, "trend": np.arange(len(daily)) / 365.25}
    x |= {"sin": np.sin(year), "cos": np.cos(year)}
    x |= {f"weekday_{d}": (daily["date"].dt.dayofweek == d).astype(float) for d in range(1, 7)}
    design = pd.DataFrame(x)
    matrix, y = design.to_numpy(), np.log1p(daily["sales"].to_numpy(dtype=float))
    beta = np.linalg.lstsq(matrix, y, rcond=None)[0]
    scores = matrix * (y - matrix @ beta)[:, None]
    middle = scores.T @ scores
    for lag in range(1, lags + 1):
        cross = scores[lag:].T @ scores[:-lag]
        middle += (1 - lag / (lags + 1)) * (cross + cross.T)
    bread = np.linalg.pinv(matrix.T @ matrix)
    error = np.sqrt(np.diag(bread @ middle @ bread))
    rows = []
    for i, name in enumerate(design.columns[: len(flags)]):
        rows.append(
            {
                "period": name,
                "days": int(design[name].sum()),
                "effect_pct": 100 * np.expm1(beta[i]),
                "low_95_pct": 100 * np.expm1(beta[i] - 1.96 * error[i]),
                "high_95_pct": 100 * np.expm1(beta[i] + 1.96 * error[i]),
            }
        )
    return pd.DataFrame(rows)
