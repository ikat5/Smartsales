"""Demo-only validation: compare the forecast with the simulator's true expected demand (spec 6.1, "in demo mode").

The truth files in data/derived/simulator/ are never engine inputs. Here they rebuild the noise-free expected
demand mu for the backtest weeks, using the same formula as simulator/sim.py:
  mu = k * potential * area_mult * weather_effect * festival * monsoon_access * promo_lift * trend   (carried only)
The rebuild is checked against the stored `true_expected` of the rows the simulator wrote.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from app.config import DERIVED_DIR
from engines.forecast import wape

TRUTH = DERIVED_DIR / "simulator"


def available() -> bool:
    return (TRUTH / "series.parquet").exists()


def expected(keys: pd.DataFrame, weeks, sku_of: dict, weather_map: dict, sim_cfg: dict) -> np.ndarray:
    """mu for keys (shop_id, product_id) x weeks."""
    rd = lambda n: pd.read_parquet(TRUTH / f"{n}.parquet")  # noqa: E731
    ser = rd("series").set_index(["shop_id", "sku"])
    shops = rd("shops").set_index("shop_id")
    wx = rd("weather_effect")
    wx["week_start"] = pd.to_datetime(wx.week_start)
    fest = rd("festival").assign(week_start=lambda d: pd.to_datetime(d.week_start)).set_index("week_start")
    trend = rd("trend").assign(week_start=lambda d: pd.to_datetime(d.week_start)).set_index("week_start")
    promo = rd("promo").assign(week_start=lambda d: pd.to_datetime(d.week_start))
    k = rd("scale").set_index("sku").k
    sku = keys.product_id.map(sku_of).values
    idx = pd.MultiIndex.from_arrays([keys.shop_id.values, sku])
    s = ser.reindex(idx)
    sh = shops.reindex(keys.shop_id.values)
    wup = sh.upazila_id.map(lambda u: weather_map.get(u, u)).values
    wxi = wx.set_index(["upazila_id", "week_start"])
    mc, lift = sim_cfg["monsoon_access"], sim_cfg["promo"]["lift"]
    pset = set(zip(promo.district_id, promo.sku, promo.week_start))
    out = np.zeros((len(keys), len(weeks)))
    for j, w in enumerate(pd.to_datetime(weeks)):
        weff = wxi.reindex(pd.MultiIndex.from_arrays([wup, np.full(len(wup), w)]))
        we = weff.values[np.arange(len(sku)), [list(weff.columns).index(x) for x in sku]]
        mon = np.where(sh.haor.values.astype(bool) & (w.month in mc["months"]), mc["multiplier"], 1.0)
        pr = np.array([lift if (d, x, w) in pset else 1.0 for d, x in zip(sh.district_id.values, sku)])
        out[:, j] = (k.reindex(sku).values * s.potential.values * s.area_mult.values * we
                     * fest.loc[w].reindex(sku).values * trend.loc[w].reindex(sku).values * mon * pr
                     * s.carried.values.astype(float))
    return out


def compare(bts: pd.DataFrame, sku_of: dict, weather_map: dict, sim_cfg: dict, hier: pd.DataFrame,
            shop_unit: pd.Series) -> dict:
    """WAPE of forecast vs truth, and of truth vs actual (the noise floor no forecast can beat on average)."""
    keys = bts[["shop_id", "product_id"]].drop_duplicates().reset_index(drop=True)
    weeks = sorted(bts.week_start.unique())
    mu = expected(keys, weeks, sku_of, weather_map, sim_cfg)
    t = bts.merge(keys.assign(i=range(len(keys))), on=["shop_id", "product_id"])
    t["truth"] = mu[t.i.values, pd.Index(weeks).get_indexer(t.week_start)]
    # Check the rebuild on the rows the simulator stored.
    swt = pd.read_parquet(TRUTH / "sales_with_truth.parquet", columns=["shop_id", "sku", "week_start", "true_expected"])
    swt["week_start"] = pd.to_datetime(swt.week_start)
    chk = t.assign(sku=t.product_id.map(sku_of)).merge(swt, on=["shop_id", "sku", "week_start"])
    rebuild_err = float(np.nanmax(np.abs(chk.truth - chk.true_expected))) if len(chk) else None
    obs = t[t.actual.notna()]
    up = hier.reindex(shop_unit.reindex(obs.shop_id.values).values).upazila_id.values
    g = obs.assign(u=up).groupby(["u", "product_id", "week_start"])[["actual", "forecast", "truth"]].sum()
    d = obs.groupby(["product_id", "week_start"])[["actual", "forecast", "truth"]].sum()
    out = {"rebuild_max_abs_error": None if rebuild_err is None else round(rebuild_err, 4),
           "rebuild_rows_checked": int(len(chk))}
    for name, x in (("series", obs), ("upazila_product_week", g), ("division_product_week", d)):
        out[name] = {"wape_forecast_vs_actual": wape(x.actual, x.forecast),
                     "wape_truth_vs_actual": wape(x.actual, x.truth),
                     "wape_forecast_vs_truth": wape(x.truth, x.forecast)}
    return out
