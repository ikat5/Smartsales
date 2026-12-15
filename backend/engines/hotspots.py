"""Product hotspots engine (spec 6.2): potential vs sales on H3 res-8 cells, Gi* checks, clusters, named results.

Pure module. Names come only from the localities and admin_units tables at run time; nothing here knows a place.
- Potential 0-100: weighted standardised cell features (weights per category in hotspot_profiles.yaml), ranked
  across populated cells. Sales score: last 12 weeks' sales value (or the forecast), ranked across selling cells.
- Gi* (kNN k=8, Benjamini-Hochberg FDR 0.05) on the combined score marks significant hot and cold cells.
- Local Moran's I on sales flags high-low outliers (a likely wholesale shop amid low sales).
- HDBSCAN clusters shop points, each repeated by its sales weight (capped).
- Opportunity cells: high potential, low sales. Top lists skip cells too close to one already listed.
"""
from __future__ import annotations

import warnings
from dataclasses import dataclass, field

import h3
import numpy as np
import pandas as pd
from scipy import stats
from scipy.spatial import cKDTree

from engines.roads import km_xy


@dataclass
class HotspotInput:
    cells: pd.DataFrame        # index h3; features, union_or_ward_id, upazila_id, district_id, lat, lon
    weather: pd.DataFrame      # weekly per upazila
    weather_map: dict
    units: pd.DataFrame        # id, level, name
    localities: pd.DataFrame   # name, kind, lon, lat
    shops: pd.DataFrame        # shop_id, h3, lon, lat
    sales: pd.DataFrame        # shop_id, product_id, week_start, qty, value
    products: pd.DataFrame     # product_id, sku, name, category, pack_type
    profiles: dict             # hotspot_profiles.yaml
    cfg: dict
    weights: dict | None = None        # {category: {feature: weight}} overrides
    forecast: pd.DataFrame | None = None   # shop_id, product_id, qty, value (use instead of recent sales)
    tag: str = "estimated"


@dataclass
class HotspotResult:
    cells: pd.DataFrame
    units: pd.DataFrame
    top: pd.DataFrame
    clusters: pd.DataFrame
    meta: dict = field(default_factory=dict)
    features: pd.DataFrame | None = None   # standardised features per cell + `populated`, for weight previews


def _pct(x: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """Percentile rank 0-100 among masked entries; others 0."""
    out = np.zeros(len(x))
    if mask.any():
        out[mask] = stats.rankdata(x[mask]) / mask.sum() * 100
    return out


def gi_star(y: np.ndarray, xy: np.ndarray, k: int) -> np.ndarray:
    """Getis-Ord Gi* z-scores (Getis & Ord 1995) with binary weights: the cell and its k nearest neighbours."""
    y = np.asarray(y, float)
    n = len(y)
    _, nb = cKDTree(xy).query(xy, k=k + 1)  # includes the cell itself
    wsum = k + 1.0
    xbar, s = y.mean(), y.std()
    num = y[nb].sum(axis=1) - xbar * wsum
    den = s * np.sqrt((n * wsum - wsum ** 2) / (n - 1))
    return num / den if s > 0 else np.zeros(n)


def cell_features(cells: pd.DataFrame, weather: pd.DataFrame, weather_map: dict) -> pd.DataFrame:
    """Raw (unstandardised) features per cell, named as in hotspot_profiles.yaml."""
    w = weather[weather.days == 7].copy()
    m = pd.to_datetime(w.week_start).dt.month
    clim = pd.DataFrame({"winter_tmin": w[m.isin([12, 1, 2])].groupby("upazila_id").tmin_c.mean(),
                         "summer_tmax": w[m.between(4, 9)].groupby("upazila_id").tmax_c.mean(),
                         "summer_rh": w[m.between(4, 9)].groupby("upazila_id").humidity_pct.mean()})
    wup = cells.upazila_id.map(lambda u: weather_map.get(u, u))
    cl = clim.reindex(wup.values)
    g = lambda c: cells[c].astype(float).fillna(0).values if c in cells else np.zeros(len(cells))  # noqa: E731
    near = lambda c: -np.log1p(cells[c].astype(float).fillna(cells[c].max()).values)  # noqa: E731
    f = pd.DataFrame(index=cells.index)
    f["cold"] = -cl.winter_tmin.values
    f["heat"] = cl.summer_tmax.values
    f["humidity"] = cl.summer_rh.values
    f["affluence"] = g("affluence_index")
    f["women_15_49"] = g("women_15_49_share")
    f["youth"] = g("youth_share")
    f["women"] = g("women_share")
    f["pop_density"] = np.log1p(g("pop_density_km2"))
    for k in ("university", "college", "girls_hostel", "beauty_parlour", "market"):
        f[f"near_{k}"] = near(f"dist_{k}_km")
    f["pharmacy_density"] = np.log1p(g("n_pharmacy"))
    f["cosmetics_density"] = np.log1p(g("n_cosmetics_shop") + g("n_beauty_parlour") + g("n_hairdresser"))
    f["shop_density"] = np.log1p(g("n_shops_mendeley") + g("n_grocery") + g("n_supermarket"))
    f["market_density"] = np.log1p(g("n_market"))
    f["worker_areas"] = np.log1p(g("n_tea_estate") + g("n_industrial"))
    f["rural"] = -np.log1p(g("pop_density_km2"))
    f["students"] = g("census_students_5_29_share")
    return f.fillna(f.median())


def _shop_cells(shops: pd.DataFrame, cells_index: pd.Index) -> tuple[pd.Series, int]:
    """Shop -> cell in the grid; shops just outside the polyfill use the nearest ring cell."""
    have = set(cells_index)
    out, lost = {}, 0
    for sid, c in zip(shops.shop_id, shops.h3):
        if c not in have:
            c = next((r for k in range(1, 4) for r in h3.grid_ring(c, k) if r in have), None)
        if c is None:
            lost += 1
        else:
            out[sid] = c
    return pd.Series(out), lost


def _name(lon, lat, cell, inp: HotspotInput, loc_tree, loc, units) -> dict:
    kinds = inp.cfg["locality_kinds_for_names"]
    xy = km_xy([lon], [lat])[0]
    d, i = loc_tree.query(xy, k=min(10, len(loc)))
    cand = loc.iloc[np.atleast_1d(i)].assign(d=np.atleast_1d(d))
    cand = cand[cand.d <= 5] if (cand.d <= 5).any() else cand.iloc[:1]
    cand = cand.assign(pr=cand.kind.map({k: n for n, k in enumerate(kinds)}).fillna(len(kinds)))
    best = cand.sort_values(["pr", "d"]).iloc[0]
    c = inp.cells.loc[cell]
    parts = dict(locality=best["name"], locality_km=round(float(best.d), 1),
                 union_or_ward=units.get(c.union_or_ward_id), upazila=units.get(c.upazila_id),
                 district=units.get(c.district_id))
    parts["label"] = " · ".join(str(v) for v in (f"near {parts['locality']}", parts["union_or_ward"],
                                                  parts["upazila"], parts["district"]) if v)
    return parts


def _pick(df: pd.DataFrame, n: int, sep_km: float) -> pd.DataFrame:
    """Greedy top-n by order of df, skipping cells within sep_km of one already picked."""
    xy = km_xy(df.lon.values, df.lat.values)
    keep = []
    for i in range(len(df)):
        if all(np.hypot(*(xy[i] - xy[j])) >= sep_km for j in keep):
            keep.append(i)
            if len(keep) == n:
                break
    return df.iloc[keep]


def run(inp: HotspotInput) -> HotspotResult:
    from esda import Moran_Local
    from libpysal.weights import KNN
    from sklearn.cluster import HDBSCAN

    cfg = inp.cfg
    cells = inp.cells
    raw = cell_features(cells, inp.weather, inp.weather_map)
    pop = cells.pop_total.astype(float).fillna(0).values
    popm = pop > 0
    z = (raw - raw[popm].mean()) / raw[popm].std(ddof=0).replace(0, 1)
    z = z.clip(-4, 4)
    rawpct = pd.DataFrame({c: _pct(raw[c].values, popm) for c in raw.columns}, index=raw.index)
    labels = inp.profiles["features"]

    xy = km_xy(cells.lon.values, cells.lat.values)
    shop_cell, lost = _shop_cells(inp.shops, cells.index)

    s = inp.sales
    if inp.forecast is not None:
        recent = inp.forecast.groupby(["shop_id", "product_id"])[["qty", "value"]].sum()
        basis = "forecast"
    else:
        last = s.week_start.max()
        recent = s[s.week_start > last - pd.Timedelta(weeks=cfg["sales_weeks"])].groupby(
            ["shop_id", "product_id"])[["qty", "value"]].sum()
        basis = f"last {cfg['sales_weeks']} weeks"
    recent = recent.reset_index()
    recent["h3"] = recent.shop_id.map(shop_cell)
    recent = recent.dropna(subset=["h3"])

    loc = inp.localities.reset_index(drop=True)
    loc_tree = cKDTree(km_xy(loc.lon.values, loc.lat.values))
    units = inp.units.set_index("id").name.to_dict()
    mix = _pack_mix(recent, inp.products, cells, cfg)
    weights_used, out_cells, out_units, tops, clusters = {}, [], [], [], []
    for _, p in inp.products.iterrows():
        cat = p.category if p.category in inp.profiles["profiles"] else "default"
        wts = dict(inp.profiles["profiles"][cat])
        if inp.weights and cat in inp.weights:
            wts = {k: float(v) for k, v in inp.weights[cat].items() if k in raw.columns}
        weights_used[cat] = wts
        tot = sum(abs(v) for v in wts.values()) or 1.0
        potential = potential_score(z, popm, wts)
        sales = recent[recent.product_id == p.product_id].groupby("h3").value.sum().reindex(cells.index).fillna(0).values
        has_sales = bool((sales > 0).any())
        sales_pct = _pct(sales, sales > 0)
        combined = (potential + sales_pct) / 2 if has_sales else potential
        gz = gi_star(combined, xy, cfg["knn"])
        sig = stats.false_discovery_control(2 * stats.norm.sf(np.abs(gz))) < cfg["fdr_alpha"]
        gi = np.where(sig & (gz > 0), "hot", np.where(sig & (gz < 0), "cold", "not_significant"))
        outlier = np.zeros(len(cells), bool)
        sel = np.flatnonzero(sales > 0)
        if len(sel) > cfg["knn"] + 1:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                ml = Moran_Local(sales[sel], KNN.from_array(xy[sel], k=cfg["knn"]),
                                 permutations=cfg["moran_permutations"], seed=cfg.get("seed", 42))
            outlier[sel] = (ml.q == 4) & (ml.p_sim < 0.05)
        opp = popm & (potential >= cfg["opportunity"]["potential_min_pct"]) & \
            ((sales_pct <= cfg["opportunity"]["sales_max_pct"]) | (sales == 0))
        df = pd.DataFrame({"h3": cells.index, "product_id": p.product_id, "potential": potential.round(1),
                           "sales_value": sales.round(0), "sales_pct": sales_pct.round(1),
                           "combined": combined.round(1), "gi": gi, "gi_z": gz.round(2),
                           "opportunity": opp, "wholesale_outlier": outlier,
                           "lat": cells.lat.values, "lon": cells.lon.values, "pop": pop})
        out_cells.append(df.drop(columns=["lat", "lon", "pop"]))
        out_units.append(_units_layer(df, cells, p.product_id))
        contrib = pd.DataFrame({k: v * z[k].values / tot for k, v in wts.items()}, index=cells.index)

        def describe(row, kind):
            c = contrib.loc[row.h3].sort_values(ascending=False)
            reasons = []
            for k in c.index[:3]:
                if c[k] <= 0:
                    continue
                pct = rawpct.loc[row.h3, k]
                share = 100 - pct if wts[k] > 0 else pct
                reasons.append(f"{labels.get(k, k)}: top {max(1, round(share))}% of populated cells")
            if has_sales:
                reasons.append(f"Sales: top {max(1, round(100 - row.sales_pct))}% of selling cells"
                               if row.sales_value > 0 else "No sales recorded here yet")
            else:
                reasons.append("No sales of this product yet: potential only")
            q = mix["quintile"].loc[row.h3]
            return dict(kind=kind, product_id=int(p.product_id), h3=row.h3, lat=row.lat, lon=row.lon,
                        potential=row.potential, sales_value=row.sales_value, sales_pct=row.sales_pct,
                        gi=row.gi, population=int(row["pop"]), reasons=reasons, has_sales=has_sales,
                        sachet_share=round(float(mix["share"][q]), 2),
                        pack_mix=f"bottle {100 - round(mix['share'][q] * 100)}% / sachet {round(mix['share'][q] * 100)}%",
                        **_name(row.lon, row.lat, row.h3, inp, loc_tree, loc, units))

        hot = df[df.gi == "hot"] if (df.gi == "hot").any() else df[popm]
        hot = _pick(hot.sort_values(["combined", "pop"], ascending=False), cfg["top_hotspots"], cfg["min_separation_km"])
        tops += [dict(describe(r, "hotspot"), rank=i + 1) for i, (_, r) in enumerate(hot.iterrows())]
        oc = _pick(df[opp].sort_values(["potential", "pop"], ascending=False), cfg["top_opportunities"],
                   cfg["min_separation_km"])
        tops += [dict(describe(r, "opportunity"), rank=i + 1) for i, (_, r) in enumerate(oc.iterrows())]
        clusters += _clusters(recent[recent.product_id == p.product_id], inp.shops, p.product_id, cfg, HDBSCAN,
                              inp, loc_tree, loc, units)

    top = pd.DataFrame(tops)
    meta = dict(tag_potential="estimated", tag_sales=inp.tag, sales_basis=basis, weights=weights_used,
                shops_outside_grid=lost, populated_cells=int(popm.sum()), cells=int(len(cells)),
                pack_mix_source=mix["source"], pack_mix_by_affluence_quintile=[round(float(x), 3) for x in mix["share"]])
    return HotspotResult(pd.concat(out_cells, ignore_index=True), pd.concat(out_units, ignore_index=True), top,
                         pd.DataFrame(clusters), meta, z.astype("float32").assign(populated=popm).reset_index())


def potential_score(z: pd.DataFrame, popm: np.ndarray, wts: dict) -> np.ndarray:
    """Potential 0-100: sum(weight x standardised feature) / sum(|weight|), ranked across populated cells."""
    tot = sum(abs(v) for v in wts.values()) or 1.0
    score = sum(v * z[k].values for k, v in wts.items()) / tot
    return np.where(popm, _pct(np.asarray(score, float) + np.zeros(len(z)), popm), 0.0)


def _units_layer(df: pd.DataFrame, cells: pd.DataFrame, pid) -> pd.DataFrame:
    rows = []
    for level, col in (("union_or_ward", "union_or_ward_id"), ("upazila", "upazila_id")):
        d = df.assign(u=cells[col].values, wp=df.potential * df["pop"])
        g = d.groupby("u").agg(wp=("wp", "sum"), pop=("pop", "sum"), sales_value=("sales_value", "sum"),
                               opportunity_cells=("opportunity", "sum"), hot_cells=("gi", lambda s: (s == "hot").sum()))
        g["potential"] = (g.wp / g["pop"].replace(0, np.nan)).fillna(0).round(1)
        g["sales_pct"] = _pct(g.sales_value.values, g.sales_value.values > 0).round(1)
        rows.append(g.drop(columns="wp").reset_index().rename(columns={"u": "unit_id"})
                    .assign(level=level, product_id=pid))
    return pd.concat(rows, ignore_index=True)


def _pack_mix(recent: pd.DataFrame, products: pd.DataFrame, cells: pd.DataFrame, cfg: dict) -> dict:
    """Sachet share of units sold by affluence quintile, from the company's own sales; config fallback otherwise."""
    aff = cells.affluence_index.astype(float)
    quint = pd.Series(np.clip((stats.rankdata(aff) / len(aff) * 5).astype(int), 0, 4), index=cells.index)
    pr = products.set_index("product_id")
    # A family (attrs.family, else the first word of the name) with both a sachet and a non-sachet SKU, e.g. one
    # product line sold as bottle and sachet. Only those families tell the bottle/sachet choice.
    fam = pd.Series([(at or {}).get("family") or str(n).split()[0].lower() for at, n in zip(pr["attrs"], pr.name)],
                    index=pr.index)
    sach = pr.pack_type.eq("sachet")
    both = {f for f in fam.unique() if sach[fam == f].any() and (~sach[fam == f]).any()}
    r = recent[recent.product_id.map(fam).isin(both)]
    r = r.assign(sachet=r.product_id.map(sach), q=r.h3.map(quint))
    if r.sachet.any():
        g = r.groupby(["q", "sachet"]).qty.sum().unstack(fill_value=0)
        share = (g[True] / g.sum(axis=1)).reindex(range(5)).interpolate(limit_direction="both").values
        return {"quintile": quint, "share": share, "source": f"company sales, unit share within {sorted(both)}"}
    fb = cfg["sachet_mix_fallback"]
    return {"quintile": quint, "share": np.linspace(fb["poorest"], fb["richest"], 5), "source": "config fallback"}


def _clusters(recent, shops, pid, cfg, HDBSCAN, inp, loc_tree, loc, units) -> list[dict]:
    if len(recent) < cfg["hdbscan"]["min_cluster_size"]:
        return []
    sh = shops.set_index("shop_id").reindex(recent.shop_id.values)
    xy = km_xy(sh.lon.values, sh.lat.values)
    wgt = recent.value.values
    copies = np.clip(np.ceil(wgt / max(np.median(wgt), 1e-9)), 1, cfg["hdbscan"]["max_copies"]).astype(int)
    rep = np.repeat(np.arange(len(xy)), copies)
    lab = HDBSCAN(min_cluster_size=cfg["hdbscan"]["min_cluster_size"]).fit_predict(xy[rep])
    first = np.r_[0, np.cumsum(copies)[:-1]]
    lab = lab[first]
    out = []
    for c in sorted(set(lab) - {-1}):
        m = lab == c
        lon, lat = float(np.average(sh.lon.values[m], weights=wgt[m])), float(np.average(sh.lat.values[m], weights=wgt[m]))
        cell = h3.latlng_to_cell(lat, lon, 8)
        if cell not in inp.cells.index:
            cell = recent.h3.values[m][0]
        out.append(dict(product_id=int(pid), cluster=int(c), shops=int(m.sum()), sales_value=round(float(wgt[m].sum())),
                        lat=lat, lon=lon, **_name(lon, lat, cell, inp, loc_tree, loc, units)))
    return out
