"""Short text for why the LightGBM median differs from a series' usual level (from SHAP)."""

import numpy as np
import pandas as pd

from smartsales.forecast.dataset import FESTIVAL_COLUMNS, WEATHER
from smartsales.forecast.gbm import Fitted

GROUPS = {
    "weather": WEATHER,
    "festival": FESTIVAL_COLUMNS,
    "price": ["promotion", "unit_price_bdt"],
}
MIN_PCT = 3.0
# feature -> (phrase when above this series' average, phrase when below)
PHRASES = {
    "temp_mean_c": ("warmer than average", "cooler than average"),
    "humidity_pct": ("more humid than average", "drier than average"),
    "rain_mm": ("more rain than average", "less rain than average"),
    "hot_humid_days": ("more hot humid days than average", "fewer hot humid days than average"),
    "cold_days": ("more cold days than average", "fewer cold days than average"),
    "ramadan_days": ("Ramadan", "no Ramadan"),
    "eid_al_fitr_days": ("Eid al-Fitr", "no Eid al-Fitr"),
    "eid_al_adha_days": ("Eid al-Adha", "no Eid al-Adha"),
    "durga_puja_days": ("Durga Puja", "no Durga Puja"),
    "pohela_boishakh_days": ("Pohela Boishakh", "no Pohela Boishakh"),
    "wedding_days": ("wedding season", "outside the wedding season"),
    "pre_eid_days": ("Eid run-up days", "no Eid run-up"),
    "promotion": ("promotion planned", "no promotion planned"),
    "unit_price_bdt": ("price above its average", "price below its average"),
}


def describe(fitted: Fitted, h: int, scenario: str = "normal") -> pd.DataFrame:
    """unique_id, ds, drivers (list of short texts, strongest first)."""
    frame = fitted.data.frame
    past = frame[(frame["ds"] <= fitted.origin) & frame["y"].notna()].reset_index(drop=True)
    rows = fitted.rows(h, scenario)
    now, before = fitted.contributions(h, rows), fitted.contributions(h, past)
    usual = before.groupby(past["unique_id"].to_numpy()).mean().reindex(rows["unique_id"])
    extra = now - usual.to_numpy()
    features = [f for group in GROUPS.values() for f in group if f in now.columns]
    typical = past.groupby("unique_id")[features].mean().reindex(rows["unique_id"])
    found: list[list[tuple[float, str]]] = [[] for _ in range(len(rows))]
    for group in GROUPS.values():
        columns = [f for f in group if f in now.columns]
        if not columns:
            continue
        percent = 100 * np.expm1(extra[columns].sum(axis=1).to_numpy())
        # The feature that pushed most in the direction of the group's total effect.
        main = (extra[columns].to_numpy() * np.sign(percent)[:, None]).argmax(axis=1)
        for i, value in enumerate(percent):
            if abs(value) >= MIN_PCT:
                name = columns[main[i]]
                above = rows[name].iat[i] > typical[name].iat[i]
                found[i].append((value, PHRASES[name][0 if above else 1]))
    texts = [[f"{v:+.0f}%: {why}" for v, why in sorted(f, key=lambda x: -abs(x[0]))] for f in found]
    return rows[["unique_id", "ds"]].assign(drivers=texts)
