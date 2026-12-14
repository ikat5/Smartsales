"""District x month weather features from daily ERA5, plus a BMD station cross-check."""

from typing import Any

import numpy as np
import polars as pl

# BMD station name -> district in the boundary file.
STATION_DISTRICT = {
    "Ambaganctg": "Chittagong", "Barisal": "Barisal", "Bhola": "Bhola", "Bogra": "Bogra",
    "Chandpur": "Chandpur", "Chittagong": "Chittagong", "Chuadanga": "Chuadanga",
    "Comilla": "Comilla", "Coxsbazar": "Cox's Bazar", "Dhaka": "Dhaka", "Dinajpur": "Dinajpur",
    "Faridpur": "Faridpur", "Feni": "Feni", "Hatiya": "Noakhali", "Ishurdi": "Pabna",
    "Jessore": "Jessore", "Khepupara": "Patuakhali", "Khulna": "Khulna", "Kutubdia": "Cox's Bazar",
    "Madaripur": "Madaripur", "Mcourt": "Noakhali", "Mongla": "Bagerhat",
    "Mymensingh": "Mymensingh", "Patuakhali": "Patuakhali", "Rajshahi": "Rajshahi",
    "Rangamati": "Rangamati", "Rangpur": "Rangpur", "Sandwip": "Chittagong",
    "Satkhira": "Satkhira", "Sitakunda": "Chittagong", "Srimangal": "Maulvibazar",
    "Sydpur": "Nilphamari", "Sylhet": "Sylhet", "Tangail": "Tangail", "Teknaf": "Cox's Bazar",
}  # fmt: skip


def _saturation(temp_c: np.ndarray) -> np.ndarray:
    return np.asarray(6.112 * np.exp(17.62 * temp_c / (243.12 + temp_c)))


def heat_index_c(temp_c: np.ndarray, rh: np.ndarray) -> np.ndarray:
    """NOAA (Rothfusz) heat index, temperatures in Celsius, humidity in percent."""
    t = temp_c * 9 / 5 + 32
    simple = 0.5 * (t + 61 + (t - 68) * 1.2 + rh * 0.094)
    full = (
        -42.379 + 2.04901523 * t + 10.14333127 * rh - 0.22475541 * t * rh - 6.83783e-3 * t**2
        - 5.481717e-2 * rh**2 + 1.22874e-3 * t**2 * rh + 8.5282e-4 * t * rh**2
        - 1.99e-6 * t**2 * rh**2
    )  # fmt: skip
    dry = (rh < 13) & (t >= 80) & (t <= 112)
    damp = (rh > 85) & (t >= 80) & (t <= 87)
    root = np.sqrt(np.clip((17 - np.abs(t - 95)) / 17, 0, None))
    full = np.where(dry, full - (13 - rh) / 4 * root, full)
    full = np.where(damp, full + (rh - 85) / 10 * (87 - t) / 5, full)
    return np.asarray((np.where((simple + t) / 2 >= 80, full, simple) - 32) * 5 / 9)


def monthly_features(daily: pl.DataFrame, rules: dict[str, Any]) -> pl.DataFrame:
    tmean = daily["temperature_2m_mean"].to_numpy()
    tmax = daily["temperature_2m_max"].to_numpy()
    mean_rh = daily["relative_humidity_2m_mean"].to_numpy()
    # Humidity at the hottest hour: the dew point is roughly constant over a day.
    afternoon_rh = np.clip(mean_rh * _saturation(tmean) / _saturation(tmax), 0, 100)
    hot = heat_index_c(tmax, afternoon_rh) >= rules["hot_humid_heat_index_c"]["value"]
    cold = pl.col("temperature_2m_min") < rules["cold_day_min_temp_c"]["value"]

    monthly = (
        daily.with_columns(pl.Series("hot", hot), pl.col("date").dt.truncate("1mo").alias("month"))
        .group_by("district", "month")
        .agg(
            pl.col("temperature_2m_mean").mean().alias("temp_mean_c"),
            pl.col("temperature_2m_min").mean().alias("temp_min_c"),
            pl.col("temperature_2m_max").mean().alias("temp_max_c"),
            pl.col("relative_humidity_2m_mean").mean().alias("humidity_pct"),
            pl.col("precipitation_sum").sum().alias("rain_mm"),
            pl.col("hot").sum().alias("hot_humid_days"),
            cold.sum().alias("cold_days"),
        )
        .with_columns(pl.col("month").dt.month().alias("month_of_year"))
    )
    first, last = rules["normal_years"]["value"]
    measures = ("temp_mean_c", "humidity_pct", "rain_mm", "hot_humid_days", "cold_days")
    normals = (
        monthly.filter(pl.col("month").dt.year().is_between(first, last))
        .group_by("district", "month_of_year")
        .agg(pl.col(m).mean().alias(f"{m}_normal") for m in measures)
    )
    return (
        monthly.join(normals, on=["district", "month_of_year"], how="left")
        .with_columns((pl.col(m) - pl.col(f"{m}_normal")).alias(f"{m}_anomaly") for m in measures)
        .with_columns(pl.lit("PUBLIC_DATASET").alias("source_label"))
        .sort("district", "month")
    )


def station_check(monthly: pl.DataFrame, bmd: pl.DataFrame) -> pl.DataFrame:
    """Per station: how far ERA5 monthly values are from the station, over shared months."""
    stations = (
        bmd.with_columns(
            pl.date(pl.col("year"), pl.col("month"), 1).alias("month_start"),
            pl.col("station").replace_strict(STATION_DISTRICT, default=None).alias("district"),
        )
        .group_by("station", "district", "month_start")
        .agg(pl.col("temperature").mean(), pl.col("rainfall").sum(), pl.len().alias("days"))
        .filter(pl.col("days") >= 25)
    )
    joined = stations.join(
        monthly, left_on=["district", "month_start"], right_on=["district", "month"]
    )
    return (
        joined.group_by("station", "district")
        .agg(
            pl.len().alias("months"),
            (pl.col("temp_mean_c") - pl.col("temperature")).mean().alias("temp_bias_c"),
            (pl.col("temp_mean_c") - pl.col("temperature")).abs().mean().alias("temp_abs_error_c"),
            (pl.col("rain_mm").sum() / pl.col("rainfall").sum()).alias("rain_ratio"),
        )
        .sort("station")
    )
