"""Global LightGBM: one direct model per horizon and quantile, on log1p units."""

from dataclasses import dataclass
from typing import cast

import lightgbm as lgb
import numpy as np
import pandas as pd
from mlforecast import MLForecast
from mlforecast.lag_transforms import RollingMean

from smartsales.forecast.dataset import SEED, Dataset, months

LAGS = [1, 2, 3, 12]
ROLLING = [3, 6, 12]
PARAMS = {
    "objective": "quantile",
    "learning_rate": 0.05,
    "num_leaves": 31,
    "min_data_in_leaf": 50,
    "feature_fraction": 0.9,
    "seed": SEED,
    "deterministic": True,
    "force_row_wise": True,
    "num_threads": 6,
    "verbosity": -1,
}
ROUNDS = 300


def history_features(data: Dataset) -> pd.DataFrame:
    """unique_id, ds, lag columns. The row for month t uses months before t only."""
    frame = data.frame[["unique_id", "ds", "y"]].copy()
    frame["y"] = np.log1p(frame["y"].fillna(0))  # unknown months are never used as a lag source
    engine = MLForecast(
        models=[],
        freq="MS",
        lags=LAGS,
        lag_transforms={1: [RollingMean(w, min_samples=1) for w in ROLLING]},
    )
    built = cast(pd.DataFrame, engine.preprocess(frame, static_features=[], dropna=False))
    return built.drop(columns="y")


@dataclass
class Fitted:
    data: Dataset
    origin: pd.Timestamp
    lags: pd.DataFrame
    weather: bool
    horizon: int
    boosters: dict[tuple[int, float], lgb.Booster]
    features: list[str]

    def design(self, h: int, rows: pd.DataFrame) -> pd.DataFrame:
        """Model inputs for target rows: history seen h months earlier, plus what is known."""
        anchor = self.lags.drop(columns="lag12").assign(ds=self.lags["ds"] + months(h - 1))
        keys = rows[["unique_id", "ds"]]
        table = (
            keys.merge(anchor, on=["unique_id", "ds"], how="left")
            .merge(self.lags[["unique_id", "ds", "lag12"]], on=["unique_id", "ds"], how="left")
        )  # fmt: skip
        for column in [*self.data.future, *self.data.static]:
            if column in self.data.weather and not self.weather:
                continue
            table[column] = rows[column].to_numpy()
        table["month_of_year"] = rows["ds"].dt.month.to_numpy()
        return table.drop(columns=["unique_id", "ds"])

    def rows(self, h: int, scenario: str) -> pd.DataFrame:
        seen = self.data.history(self.origin)["unique_id"].unique()
        frame = self.data.frame
        rows = frame[(frame["ds"] == self.origin + months(h)) & frame["unique_id"].isin(seen)]
        return self.data.at_forecast_time(rows, self.origin, scenario).reset_index(drop=True)

    def predict(self, scenario: str = "normal") -> pd.DataFrame:
        parts = []
        for h in range(1, self.horizon + 1):
            rows = self.rows(h, scenario)
            if rows.empty:  # the target is past the end of the data
                continue
            inputs = self.design(h, rows)[self.features]
            raw = np.stack([self.boosters[h, q].predict(inputs) for q in (0.1, 0.5, 0.9)])
            raw = np.clip(np.expm1(np.sort(raw, axis=0)), 0, None)  # quantiles never cross
            parts.append(rows[["unique_id", "ds"]].assign(p10=raw[0], p50=raw[1], p90=raw[2]))
        return pd.concat(parts, ignore_index=True)

    def contributions(self, h: int, rows: pd.DataFrame) -> pd.DataFrame:
        """SHAP values of the median model, in log units."""
        inputs = self.design(h, rows)[self.features]
        values = np.asarray(self.boosters[h, 0.5].predict(inputs, pred_contrib=True))
        return pd.DataFrame(values[:, :-1], columns=self.features)


def fit(
    data: Dataset,
    origin: pd.Timestamp,
    lags: pd.DataFrame,
    weather: bool = True,
    horizon: int = 2,
) -> Fitted:
    fitted = Fitted(data, origin, lags, weather and bool(data.weather), horizon, {}, [])
    frame = data.frame
    train = frame[(frame["ds"] <= origin) & frame["y"].notna() & ~frame["stockout"]]
    train = train.reset_index(drop=True)
    label = np.log1p(train["y"].to_numpy())
    categories = [c for c in [*data.static, "month_of_year"]]
    for h in range(1, horizon + 1):
        inputs = fitted.design(h, train)
        fitted.features = list(inputs.columns)
        # Months with no earlier history at all carry no lag information.
        usable = inputs["lag1"].notna().to_numpy()
        for q in (0.1, 0.5, 0.9):
            matrix = lgb.Dataset(
                inputs[usable], label=label[usable], categorical_feature=categories
            )
            fitted.boosters[h, q] = lgb.train(PARAMS | {"alpha": q}, matrix, num_boost_round=ROUNDS)
    return fitted
