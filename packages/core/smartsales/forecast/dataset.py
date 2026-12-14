"""One shape for every forecasting problem: a monthly long table per series."""

from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pandas as pd

SEED = 20261214
WEATHER = ["temp_mean_c", "humidity_pct", "rain_mm", "hot_humid_days", "cold_days"]
FESTIVAL_COLUMNS = [
    "ramadan_days",
    "eid_al_fitr_days",
    "eid_al_adha_days",
    "durga_puja_days",
    "pohela_boishakh_days",
    "wedding_days",
    "pre_eid_days",
]
# Percentile used for each weather column in each scenario (docs/evaluation_design.md).
SCENARIOS = {
    "cold": {"temp_mean_c": 25, "hot_humid_days": 25, "cold_days": 75},
    "normal": {"temp_mean_c": 50, "hot_humid_days": 50, "cold_days": 50},
    "mild": {"temp_mean_c": 75, "hot_humid_days": 75, "cold_days": 25},
}
CLIMATE_YEARS = (2015, 2024)


def months(n: int) -> pd.DateOffset:
    return pd.DateOffset(months=n)


@dataclass(frozen=True)
class Dataset:
    name: str
    label: str
    # unique_id, ds (month start), y (NaN if unknown), stockout, future and static columns.
    frame: pd.DataFrame
    future: list[str]  # known before the month starts (weather columns included)
    weather: list[str] = field(default_factory=list)  # unknown: forecasts use `climate`
    climate: pd.DataFrame | None = None  # unique_id, ds, scenario, weather columns
    static: list[str] = field(default_factory=list)
    excluded: dict[str, int] = field(default_factory=dict)  # reason -> rows

    def at_forecast_time(
        self, rows: pd.DataFrame, origin: pd.Timestamp, scenario: str
    ) -> pd.DataFrame:
        """`rows` with weather replaced by what was knowable at `origin`."""
        if not self.weather:
            return rows
        if self.climate is not None:
            known = self.climate[self.climate["scenario"] == scenario]
            known = known[["unique_id", "ds", *self.weather]]
        else:  # no long climate record: the same calendar month before the origin
            past = self.frame[self.frame["ds"] <= origin]
            normal = past.groupby(["unique_id", past["ds"].dt.month])[self.weather].mean()
            normal.index.names = ["unique_id", "month"]
            known = rows[["unique_id", "ds"]].assign(month=rows["ds"].dt.month)
            known = known.join(normal, on=["unique_id", "month"]).drop(columns="month")
        merged = rows.drop(columns=self.weather).merge(known, on=["unique_id", "ds"], how="left")
        return merged[rows.columns]

    def history(self, origin: pd.Timestamp) -> pd.DataFrame:
        """What a model may see: months up to the origin, series with at least 3 months."""
        past = self.frame[self.frame["ds"] <= origin]
        counts = past.groupby("unique_id")["y"].count()
        return past[past["unique_id"].isin(counts[counts >= 3].index)]


def climate_scenarios(weather: pd.DataFrame, target_months: list[pd.Timestamp]) -> pd.DataFrame:
    """district, ds, scenario, weather columns: percentiles by calendar month over 2015-2024."""
    years = weather[weather["ds"].dt.year.between(*CLIMATE_YEARS)]
    grouped = years.groupby(["district", years["ds"].dt.month])
    parts = []
    for scenario, levels in SCENARIOS.items():
        table = pd.concat(
            {c: grouped[c].quantile(levels.get(c, 50) / 100) for c in WEATHER}, axis=1
        )
        table.index.names = ["district", "month"]
        wanted = pd.DataFrame({"ds": target_months})
        wanted["month"] = wanted["ds"].dt.month
        parts.append(
            table.reset_index()
            .merge(wanted, on="month")
            .drop(columns="month")
            .assign(scenario=scenario)
        )
    return pd.concat(parts, ignore_index=True)


def synthetic(root: Path, horizon: int = 2) -> Dataset:
    """The SYNTHETIC district x product panel, plus `horizon` empty months to forecast."""
    processed = root / "data" / "processed"
    panel = pd.read_parquet(root / "data" / "synthetic" / "sales_panel.parquet")
    panel["ds"] = pd.to_datetime(panel["month"])
    launched = panel[panel["on_sale"]]
    excluded = {"before product launch": int(len(panel) - len(launched))}

    last = launched["ds"].max()
    ahead = [last + months(h) for h in range(1, horizon + 1)]
    newest = launched[launched["ds"] == last]
    # ASSUMPTION: no promotion planned yet, and the list price stays where it is.
    future_rows = pd.concat(
        newest.assign(ds=d, promotion=False, stockout=False, sales_units=np.nan,
                      unit_price_bdt=newest["list_price_bdt"])
        for d in ahead
    )  # fmt: skip
    frame = pd.concat([launched, future_rows], ignore_index=True)

    festivals = pd.read_parquet(processed / "festival_monthly.parquet")
    festivals["ds"] = pd.to_datetime(festivals["month"])
    weather = pd.read_parquet(processed / "weather_monthly.parquet")
    weather["ds"] = pd.to_datetime(weather["month"])
    districts = pd.read_parquet(processed / "districts.parquet")[
        ["district", "division", "population"]
    ]

    n = len(frame)
    frame = (
        frame.merge(festivals[["ds", *FESTIVAL_COLUMNS]], on="ds", how="left")
        .merge(weather[["district", "ds", *WEATHER]], on=["district", "ds"], how="left")
        .merge(districts, on="district", how="left")
    )
    assert len(frame) == n and not frame[[*FESTIVAL_COLUMNS, "division"]].isna().any().any()
    frame["unique_id"] = frame["district"] + "|" + frame["sku_id"].astype(str)
    frame["y"] = frame["sales_units"]
    frame["promotion"] = frame["promotion"].astype(float)
    frame["district_id"] = frame["district"].astype("category").cat.codes
    frame["division_id"] = frame["division"].astype("category").cat.codes

    future = [*FESTIVAL_COLUMNS, "promotion", "unit_price_bdt", "population", *WEATHER]
    # Actual weather exists only up to the last complete month; later months use the climate.
    climate = climate_scenarios(weather, sorted(frame["ds"].unique()))
    keys = frame[["unique_id", "district", "ds"]]
    climate = keys.merge(climate, on=["district", "ds"]).drop(columns="district")
    missing = frame["temp_mean_c"].isna()
    normal = climate[climate["scenario"] == "normal"]
    filled = frame.loc[missing, ["unique_id", "ds"]].merge(
        normal, on=["unique_id", "ds"], how="left"
    )
    frame.loc[missing, WEATHER] = filled[WEATHER].to_numpy()

    frame = frame.sort_values(["unique_id", "ds"], ignore_index=True)
    columns = ["unique_id", "ds", "y", "stockout", *future, "sku_id", "district_id", "division_id",
               "district", "division", "category"]  # fmt: skip
    return Dataset(
        name="synthetic",
        label="SYNTHETIC",
        frame=frame[columns],
        future=future,
        weather=WEATHER,
        climate=climate,
        static=["sku_id", "district_id", "division_id"],
        excluded=excluded,
    )
