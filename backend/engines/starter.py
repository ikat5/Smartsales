"""Starter estimates for a company with no sales yet: a seasonal demand index and possible shop locations.

Pure module. Nothing here is learned from sales, so the forecast is an index (100 = the average week of the year),
never units or BDT. It applies planning assumptions (config: products.yaml sensitivities, simulator.yaml weather,
festival and monsoon effects) to the normal weather of each week, the calendar and where people live.
The first run after sales are loaded replaces it with the trained forecast.
"""
from __future__ import annotations

import h3
import numpy as np
import pandas as pd

from engines import forecast as F
from engines import hotspots as HS
from engines.roads import km_xy
from simulator.sim import WEATHER, festival_intensity

BASIS = "starter"
LABELS = {"cold": "Cold nights", "heat": "Daytime heat", "humidity": "Humidity", "monsoon": "Monsoon floods cutting access",
          **F.FESTIVALS, **F.WINDOWS}


def example_products(catalogue: list[dict], skus: list[str]) -> pd.DataFrame:
    """Typical products for a company that has none yet. Negative ids never clash with real products."""
    by = {p["sku"]: p for p in catalogue}
    cols = ("sku", "name", "category", "pack_type", "mrp", "ptr", "cogs", "case_size", "weight_g")
    return pd.DataFrame([dict({c: by[s][c] for c in cols}, product_id=-i, attrs={"sensitivity": by[s]["sensitivity"]},
                              source_tag="estimated") for i, s in enumerate(skus, 1)])


def _sensitivity(products: pd.DataFrame, catalogue: list[dict]) -> pd.DataFrame:
    """Per product: its own sensitivity if it has one, else the mean of its category in the catalogue (unknown
    category: the mean of all)."""
    s = pd.DataFrame([p["sensitivity"] for p in catalogue]).fillna(0.0)
    by = s.groupby([p["category"] for p in catalogue]).mean()
    return pd.DataFrame([(a or {}).get("sensitivity") or (by.loc[c] if c in by.index else s.mean()).to_dict()
                         for c, a in zip(products.category, products["attrs"])], index=products.product_id).fillna(0.0)


def forecast(products: pd.DataFrame, units: pd.DataFrame, cells: pd.DataFrame, hierarchy: pd.DataFrame,
             weather: pd.DataFrame, weather_map: dict, events: pd.DataFrame, catalogue: list[dict], effects: dict,
             first_week: pd.Timestamp, horizon: int) -> tuple[pd.DataFrame, pd.DataFrame, pd.DatetimeIndex]:
    """(agg, drivers, weeks) in the shape of engines.forecast, with p50 = index and no range or value."""
    # One full year ending with the last forecast week: the year the index is relative to.
    weeks = pd.date_range(end=first_week + pd.Timedelta(weeks=horizon - 1), periods=52, freq="W-MON")
    sens = _sensitivity(products, catalogue)
    base = hierarchy.union_or_ward_id.values
    pop = units.set_index("id").population.reindex(base).astype(float).fillna(0).values + 1e-6
    c = cells.assign(p=cells.pop_total.astype(float).fillna(0))
    haor = ((c.p * c.haor_flag.astype(float)).groupby(c.union_or_ward_id).sum()
            / c.groupby("union_or_ward_id").p.sum().replace(0, np.nan)).reindex(base).fillna(0).values

    # Factors, each (units or 1) x weeks x (products or 1).
    ups = sorted(set(weather_map.values()))
    clim = F._climatology(weeks, weather, ups)
    row = pd.Series(range(len(ups)), index=ups).loc[hierarchy.upazila_id.map(weather_map).fillna(ups[0])].values
    w = effects["weather"]
    level = {"cold": (w["cold"]["ref_tmin_c"] - clim["wx_tmin"]) / w["cold"]["scale_c"],
             "heat": (clim["wx_tmax"] - w["heat"]["ref_tmax_c"]) / w["heat"]["scale_c"],
             "humidity": (clim["wx_rh"] - w["humidity"]["ref_pct"]) / w["humidity"]["scale_pct"]}
    factor = {k: np.exp(w[k]["beta"] * np.maximum(0, level[k])[row][:, :, None] * sens[k].values) for k in WEATHER}
    wx = np.clip(np.prod([factor[k] for k in WEATHER], axis=0), *w["clip"])
    lift = {k: v.to_numpy()[None, :, None] * sens["festival"].values
            for k, v in festival_intensity(events, weeks, effects["festival"]).items()}
    factor.update({k: 1 + v for k, v in lift.items()})
    m = effects["monsoon_access"]
    factor["monsoon"] = 1 - (haor[:, None] * np.isin(weeks.month, m["months"]) * (1 - m["multiplier"]))[:, :, None]
    demand = wx * (1 + sum(lift.values())) * factor["monsoon"]

    ids = F._level_ids(hierarchy.set_index("union_or_ward_id"), base)
    pids = [0, *products.product_id]   # 0 = all products: the plain mean, because no sales say which sells more

    def relative(x: np.ndarray, lv: str) -> tuple[pd.Index, np.ndarray]:
        """Population-weighted mean per unit of the level, divided by its own year mean; products first mean = all."""
        code, names = pd.factorize(ids[lv], sort=True)
        x = np.broadcast_to(x, demand.shape)
        out = np.zeros((len(names), *demand.shape[1:]))
        np.add.at(out, code, x * pop[:, None, None])
        out = out / out.mean(axis=1, keepdims=True)
        return names, np.concatenate([out.mean(axis=2, keepdims=True), out], axis=2)[:, -horizon:]

    agg, drivers = [], []
    for lv in F.LEVELS:
        names, r = relative(demand, lv)
        idx = pd.MultiIndex.from_product([names, weeks[-horizon:], pids], names=["unit_id", "week_start", "product_id"])
        agg.append(pd.DataFrame({"p50": r.ravel() * 100}, index=idx).reset_index().assign(level=lv))
    for lv in ("district", "division"):
        eff = {}
        for k, x in factor.items():
            names, r = relative(x, lv)
            eff[k] = (r.mean(axis=1) - 1) * 100
        for u, name in enumerate(names):
            for p, pid in enumerate(pids):
                top = sorted(((v[u, p], k) for k, v in eff.items() if abs(v[u, p]) >= 0.5), key=lambda t: -abs(t[0]))[:4]
                drivers += [dict(level=lv, unit_id=name, product_id=pid, rank=i, driver=k, effect_pct=round(float(v), 1),
                                 text=f"{LABELS[k]} {v:+.0f}%") for i, (v, k) in enumerate(top, 1)]
    agg = pd.concat(agg, ignore_index=True).assign(kind="forecast", p10=np.nan, p90=np.nan, value_p50=np.nan)
    return (agg[["kind", "level", "unit_id", "product_id", "week_start", "p10", "p50", "p90", "value_p50"]],
            pd.DataFrame(drivers, columns=["level", "unit_id", "product_id", "rank", "driver", "effect_pct", "text"]),
            weeks[-horizon:])


def shop_locations(potential: pd.DataFrame, inp: HS.HotspotInput, public_shops: pd.DataFrame) -> pd.DataFrame:
    """Places to open or supply a shop: cells with the best mean potential over all products that already have shops.

    The point is the middle of the shops already trading in the cell, so it falls on a street, not in a field."""
    from scipy.spatial import cKDTree
    score = potential.groupby("h3").potential.mean()
    here = public_shops.groupby("h3").agg(lat=("lat", "median"), lon=("lon", "median"), n=("shop_id", "size"))
    df = here.join(score, how="inner").join(inp.cells[["pop_total", "dist_market_km"]]).reset_index()
    df = HS._pick(df.sort_values(["potential", "pop_total"], ascending=False), inp.cfg["top_hotspots"],
                  inp.cfg["min_separation_km"])
    loc = inp.localities.reset_index(drop=True)
    tree = cKDTree(km_xy(loc.lon.values, loc.lat.values))
    names = inp.units.set_index("id").name.to_dict()
    around = {c: h3.grid_disk(c, 1) for c in df.h3}
    people = inp.cells.pop_total.astype(float).fillna(0)
    return pd.DataFrame([dict(
        rank=i, h3=r.h3, lat=round(r.lat, 5), lon=round(r.lon, 5), potential=round(r.potential, 1),
        shops_nearby=int(here.n.reindex(around[r.h3]).sum()), people_nearby=int(people.reindex(around[r.h3]).sum()),
        market_km=None if pd.isna(r.dist_market_km) else round(float(r.dist_market_km), 1),
        **HS._name(r.lon, r.lat, r.h3, inp, tree, loc, names)) for i, r in enumerate(df.itertuples(), 1)])
