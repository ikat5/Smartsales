"""Scores, conformal calibration and the replacement rule (docs/evaluation_design.md)."""

import numpy as np
import pandas as pd

from smartsales.forecast.dataset import months

QUANTILES = {"p10": 0.1, "p50": 0.5, "p90": 0.9}
CALIBRATION_MONTHS = 6


def wape(actual: np.ndarray, forecast: np.ndarray) -> float | None:
    """None when there is nothing to divide by."""
    total = np.abs(actual).sum()
    return None if total == 0 else float(np.abs(actual - forecast).sum() / total)


def coverage(actual: np.ndarray, low: np.ndarray, high: np.ndarray) -> float:
    return float(((actual >= low) & (actual <= high)).mean())


def pinball(actual: np.ndarray, forecast: np.ndarray, q: float) -> float:
    error = actual - forecast
    return float(np.maximum(q * error, (q - 1) * error).mean())


def naive_scale(history: pd.DataFrame) -> pd.Series:
    """Per series: mean absolute error of 'same month last year'. NaN or 0 means no scale."""
    last_year = history.groupby("unique_id")["y"].shift(12)
    scale = (history["y"] - last_year).abs().groupby(history["unique_id"]).mean()
    return scale.where(scale > 0)


def conformal_width(
    actual: np.ndarray, low: np.ndarray, high: np.ndarray, target: float = 0.8
) -> float:
    """How much to widen [low, high], on log1p values, to cover `target` of these actuals."""
    score = np.maximum(np.log1p(low) - np.log1p(actual), np.log1p(actual) - np.log1p(high))
    n = len(score)
    level = min(1.0, np.ceil((n + 1) * target) / n)
    return float(np.quantile(score, level, method="higher"))


def calibrate(preds: pd.DataFrame) -> pd.DataFrame:
    """Widen each target month's interval using only errors known at its origin.

    preds: unique_id, ds (target month), h, y, stockout, p10, p50, p90.
    """
    out = preds.copy()
    known = preds[preds["y"].notna() & ~preds["stockout"]]
    for (h, ds), rows in preds.groupby(["h", "ds"]):
        origin = ds - months(int(h))
        window = known[
            (known["h"] == h)
            & (known["ds"] <= origin)
            & (known["ds"] > origin - months(CALIBRATION_MONTHS))
        ]
        if window.empty:
            continue
        width = conformal_width(*(window[c].to_numpy() for c in ("y", "p10", "p90")))
        low = np.expm1(np.log1p(rows["p10"]) - width).clip(lower=0)
        high = np.expm1(np.log1p(rows["p90"]) + width)
        out.loc[rows.index, "p10"] = np.minimum(low, rows["p50"])
        out.loc[rows.index, "p90"] = np.maximum(high, rows["p50"])
    return out


def score(preds: pd.DataFrame, scale: pd.Series) -> dict[str, float | int | None]:
    """Metrics over the rows given (one dataset, one horizon)."""
    rows = preds[preds["y"].notna()]
    y, p50 = rows["y"].to_numpy(), rows["p50"].to_numpy()
    mae = (rows["y"] - rows["p50"]).abs().groupby(rows["unique_id"]).mean()
    scaled = (mae / scale.reindex(mae.index)).dropna()
    return {
        "rows": len(rows),
        "wape": wape(y, p50),
        "mase": float(scaled.mean()) if len(scaled) else None,
        "series_without_mase": int(len(mae) - len(scaled)),
        "bias": float(p50.sum() / y.sum()) if y.sum() else None,
        "pinball": float(
            np.mean([pinball(y, rows[c].to_numpy(), q) for c, q in QUANTILES.items()])
        ),
        "coverage": coverage(y, rows["p10"].to_numpy(), rows["p90"].to_numpy()),
    }


def replaces(
    candidate: dict[str, float | int | None], baseline: dict[str, float | int | None]
) -> bool:
    """At least 5% lower WAPE and coverage between 70% and 90%."""
    new, old, covered = candidate["wape"], baseline["wape"], candidate["coverage"]
    if new is None or old is None or covered is None:
        return False
    return bool(new <= 0.95 * old and 0.70 <= covered <= 0.90)
