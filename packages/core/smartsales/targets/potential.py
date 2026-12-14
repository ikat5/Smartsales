"""Shop potential model. It learns the company's target values, which are NOT sales:
call it a potential or allocation model, never a sales model.
"""

from typing import Any, cast

import lightgbm as lgb
import numpy as np
import pandas as pd
from scipy.spatial import cKDTree
from scipy.stats import spearmanr
from sklearn.model_selection import GroupKFold

from smartsales.features.shop_spatial import CATEGORICAL, FEATURES, project

SEED = 20261214
FOLDS = 5
NEIGHBOURS = 10
# Set before the first run: LightGBM replaces the median baseline only if it wins by this much.
MIN_R2_GAIN, MIN_SPEARMAN_GAIN = 0.05, 0.02
PARAMS = {
    "objective": "regression",
    "learning_rate": 0.05,
    "num_leaves": 63,
    "min_data_in_leaf": 200,
    "feature_fraction": 0.9,
    "bagging_fraction": 0.8,
    "bagging_freq": 1,
    "seed": SEED,
    "deterministic": True,
    "force_row_wise": True,
    "num_threads": 6,
    "verbosity": -1,
}
ROUNDS = 400


def encode(features: pd.DataFrame) -> pd.DataFrame:
    """Category names -> codes (missing = NaN). Uses no target value."""
    out = features[FEATURES].copy()
    for column in CATEGORICAL:
        codes = features[column].astype("category").cat.codes
        out[column] = codes.where(codes >= 0, np.nan)
    return out.astype(float)


def median_baseline(train: pd.DataFrame, value: np.ndarray, rows: pd.DataFrame) -> np.ndarray:
    """Median of shops of the same type and importance, learned from the training rows only."""
    keys = ["shop_type", "shop_importance"]
    table = train[keys].fillna("unknown").assign(value=value)
    medians = table.groupby(keys)["value"].median()
    wanted = pd.MultiIndex.from_frame(rows[keys].fillna("unknown"))
    found = medians.reindex(wanted).fillna(np.median(value))
    return cast(np.ndarray, found.to_numpy())


def neighbour_estimate(train: pd.DataFrame, value: np.ndarray, rows: pd.DataFrame) -> np.ndarray:
    """Mean of the 10 nearest training shops (of the same type when known), for shops whose
    attributes are missing. Without GPS: the district median, else the overall median."""
    districts = pd.Series(value).groupby(train["district"].fillna("?").to_numpy()).median()
    out = rows["district"].fillna("?").map(districts).fillna(np.median(value)).to_numpy(float)
    placed = (train["gps_quality"] == "exact").to_numpy()
    kinds = train["shop_type"].fillna("unknown").to_numpy()
    wanted = rows["shop_type"].fillna("unknown").to_numpy()
    with_gps = (rows["gps_quality"] == "exact").to_numpy()
    for kind in np.unique(wanted[with_gps]):
        here = with_gps & (wanted == kind)
        pool = placed & (kinds == kind) if kind != "unknown" else placed
        if not pool.any():
            pool = placed
        if not pool.any():
            continue
        tree = cKDTree(project(train.loc[pool, "longitude"], train.loc[pool, "latitude"]))
        k = min(NEIGHBOURS, int(pool.sum()))
        found = tree.query(
            project(rows.loc[here, "longitude"], rows.loc[here, "latitude"]), k=k, workers=-1
        )[1].reshape(-1, k)
        out[here] = value[pool][found].mean(axis=1)
    return cast(np.ndarray, out)


def _train(inputs: pd.DataFrame, value: np.ndarray) -> lgb.Booster:
    data = lgb.Dataset(inputs, label=np.log1p(value), categorical_feature=CATEGORICAL)
    return lgb.train(PARAMS, data, num_boost_round=ROUNDS)


def metrics(value: np.ndarray, estimate: np.ndarray) -> dict[str, float]:
    def r2(actual: np.ndarray, guess: np.ndarray) -> float:
        return float(1 - ((actual - guess) ** 2).sum() / ((actual - actual.mean()) ** 2).sum())

    top = np.argsort(-estimate, kind="stable")[: max(1, len(value) // 10)]
    return {
        "r2_log": r2(np.log1p(value), np.log1p(estimate)),
        "r2": r2(value, estimate),
        "spearman": float(spearmanr(value, estimate).statistic),
        "top_decile_lift": float(value[top].mean() / value.mean()),
    }


def cross_validate(
    shops: pd.DataFrame, inputs: pd.DataFrame, value: np.ndarray
) -> tuple[dict[str, dict[str, float]], str]:
    """5 folds grouped by district. Returns out-of-fold scores and the winner's name."""
    groups = shops["district"].fillna("?").to_numpy()
    guesses = {name: np.zeros(len(value)) for name in ("median_by_type", "lightgbm")}
    for train, test in GroupKFold(FOLDS).split(inputs, groups=groups):
        booster = _train(inputs.iloc[train], value[train])
        predicted = np.asarray(booster.predict(inputs.iloc[test]))
        guesses["lightgbm"][test] = np.clip(np.expm1(predicted), 0, None)
        guesses["median_by_type"][test] = median_baseline(
            shops.iloc[train], value[train], shops.iloc[test]
        )
    scores = {name: metrics(value, guess) for name, guess in guesses.items()}
    model, base = scores["lightgbm"], scores["median_by_type"]
    wins = (
        model["r2_log"] - base["r2_log"] >= MIN_R2_GAIN
        and model["spearman"] - base["spearman"] >= MIN_SPEARMAN_GAIN
    )
    return scores, "lightgbm" if wins else "median_by_type"


def fit_predict(
    shops: pd.DataFrame,  # all shops: shop_type, shop_importance, district, gps_quality, lat, lon
    features: pd.DataFrame,  # same order, from shop_spatial
    value: np.ndarray,  # company target total per shop; NaN where the dataset has none
) -> dict[str, Any]:
    """Cross-validate, fit on every shop with a target, score every shop."""
    inputs = encode(features)
    known = ~np.isnan(value)
    train, y = shops[known].reset_index(drop=True), value[known]
    scores, chosen = cross_validate(train, inputs[known].reset_index(drop=True), y)
    booster = _train(inputs[known], y)

    if chosen == "lightgbm":
        estimate = np.clip(np.expm1(np.asarray(booster.predict(inputs))), 0, None)
    else:
        estimate = median_baseline(train, y, shops)
    missing = shops["shop_type"].isna().to_numpy()
    if missing.any():
        estimate[missing] = neighbour_estimate(train, y, shops[missing])
    method = np.where(missing, "nearest_neighbours", chosen)
    return {
        "potential": estimate,
        "method": method,
        "scores": scores,
        "chosen": chosen,
        "booster": booster,
        "trained_on": int(known.sum()),
    }


def top_reasons(booster: lgb.Booster, features: pd.DataFrame, chunk: int = 100_000) -> pd.DataFrame:
    """Long table shop_code, rank 1-3, feature, contribution (SHAP, log units)."""
    inputs = encode(features)
    parts = []
    for start in range(0, len(inputs), chunk):
        block = inputs.iloc[start : start + chunk]
        values = np.asarray(booster.predict(block, pred_contrib=True))[:, :-1]
        order = np.argsort(-np.abs(values), axis=1, kind="stable")[:, :3]
        codes = features["shop_code"].iloc[start : start + chunk].to_numpy()
        parts.append(
            pd.DataFrame(
                {
                    "shop_code": np.repeat(codes, 3),
                    "rank": np.tile([1, 2, 3], len(block)),
                    "feature": np.array(FEATURES)[order].ravel(),
                    "contribution": np.take_along_axis(values, order, axis=1).ravel(),
                }
            )
        )
    return pd.concat(parts, ignore_index=True)
