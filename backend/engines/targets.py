"""Shop targets, salesman headcount and territories (spec 6.4). Pure module; travel times come in as a function.

- Potential: empirical Bayes (normal-normal) shrinkage of each series' recent weekly units toward its peer group
  (same product, shop type, shop size code and affluence tercile of the shop's H3 cell).
- Allocation: each upazila x product monthly forecast is split across shops by potential x hotspot uplift, every
  shop bounded to 0.90-1.35x its recent average, solved exactly by water-filling (bisection on one multiplier).
  If the forecast falls outside the bounds' sum, every shop sits at its bound and the group is flagged.
- Tiers from cumulative value share (A, B, C); visits A weekly, B fortnightly, C through a wholesaler.
- Headcount: FTE per union/ward = (4 N_A + 2 N_B) / (26 x calls per day of its zone); FTE add up, headcount is
  rounded up per zone (division = sum of zones). Supervisors = ceil(salesmen / 9) per zone.
- Territories: capacitated p-median per zone over unions/wards (MILP, HiGHS, time limit), workload = visit minutes +
  travel within ±10% of the zone mean (relaxed to 15%, then 25% if infeasible; greedy fallback). A union/ward is split
  by H3 cells only when it is too big for one salesman. Pairs with no road path are never in one territory.
"""
from __future__ import annotations

import math
import time
from dataclasses import dataclass, field
from typing import Callable

import numpy as np
import pandas as pd
from scipy.optimize import Bounds, LinearConstraint, milp
from scipy.spatial import cKDTree

from engines.roads import km_xy

Times = Callable[[np.ndarray, np.ndarray, np.ndarray, np.ndarray], np.ndarray]


@dataclass
class TargetInput:
    sales: pd.DataFrame
    shops: pd.DataFrame          # shop_id, shop_type, shop_style, union_or_ward_id, h3, lon, lat
    products: pd.DataFrame
    cells: pd.DataFrame          # index h3; affluence_index
    potential: pd.DataFrame      # hotspot cells: h3, product_id, potential (0-100); may be empty
    forecast_agg: pd.DataFrame   # forecast agg (upazila x product weekly p50)
    hierarchy: pd.DataFrame      # union_or_ward_id, upazila_id, district_id, zone, division_id
    units: pd.DataFrame          # id, name
    localities: pd.DataFrame
    costs: dict
    cfg: dict
    times: Times | None = None
    tag: str = "estimated"


@dataclass
class TargetResult:
    shops: pd.DataFrame
    series: pd.DataFrame
    headcount: pd.DataFrame
    territories: pd.DataFrame
    groups: pd.DataFrame         # allocation status per upazila x product
    meta: dict = field(default_factory=dict)


def water_fill(total: float, w: np.ndarray, lo: np.ndarray, hi: np.ndarray, iters: int = 100) -> tuple[np.ndarray, str]:
    """x_i = clip(lam * w_i, lo_i, hi_i) with sum x = total (exact up to bisection tolerance)."""
    if total <= lo.sum():
        return lo.copy(), "floor" if total < lo.sum() - 1e-9 else "ok"
    if total >= hi.sum():
        return hi.copy(), "cap" if total > hi.sum() + 1e-9 else "ok"
    w = np.maximum(w, 1e-12)
    a, b = 0.0, 1.0
    while np.clip(b * w, lo, hi).sum() < total:
        b *= 2
    for _ in range(iters):
        m = (a + b) / 2
        a, b = (m, b) if np.clip(m * w, lo, hi).sum() < total else (a, m)
    return np.clip(b * w, lo, hi), "ok"


def eb_shrink(mean: np.ndarray, var: np.ndarray, n: np.ndarray, group: np.ndarray) -> np.ndarray:
    """Normal-normal empirical Bayes: theta = B mu_g + (1 - B) mean, B = (s2/n) / (s2/n + tau2_g)."""
    df = pd.DataFrame({"m": mean, "v": var, "n": np.maximum(n, 1), "g": group})
    s2 = df.groupby("g").v.transform("mean")           # pooled within-series variance per group
    se2 = s2 / df.n
    mu = df.groupby("g").m.transform("mean")
    tau2 = (df.groupby("g").m.transform("var").fillna(0) - df.assign(se2=se2).groupby("g").se2.transform("mean")).clip(lower=1e-6)
    B = se2 / (se2 + tau2)
    return (B * mu + (1 - B) * df.m).values


def _recent(sales: pd.DataFrame, weeks: int) -> pd.DataFrame:
    last = sales.week_start.max()
    wk = pd.date_range(last - pd.Timedelta(weeks=weeks - 1), last, freq="W-MON")
    r = sales[sales.week_start.isin(wk)]
    keys = sales[["shop_id", "product_id"]].drop_duplicates()
    obs = r.assign(units=np.where(r.stockout, np.nan, r.qty))
    g = obs.groupby(["shop_id", "product_id"]).agg(sum_units=("units", "sum"), so=("units", lambda s: s.isna().sum()),
                                                   sq=("units", lambda s: (s ** 2).sum()))
    g = keys.merge(g.reset_index(), how="left", on=["shop_id", "product_id"]).fillna(0)
    g["n"] = weeks - g.so  # observed weeks (missing rows = 0 units sold)
    g["mean"] = g.sum_units / g.n.clip(lower=1)
    g["var"] = (g.sq / g.n.clip(lower=1) - g["mean"] ** 2).clip(lower=0)
    return g


def run(inp: TargetInput) -> TargetResult:
    cfg = inp.cfg
    pr = inp.products.set_index("product_id")
    shops = inp.shops.set_index("shop_id")
    hier = inp.hierarchy.set_index("union_or_ward_id")
    rec = _recent(inp.sales, cfg["recent_weeks"])
    rec["upazila_id"] = rec.shop_id.map(shops.union_or_ward_id).map(hier.upazila_id)
    aff = shops.h3.map(inp.cells.affluence_index.astype(float)).fillna(inp.cells.affluence_index.median())
    terc = pd.qcut(aff.rank(method="first"), 3, labels=False)
    peer = (shops.shop_type.fillna("?").astype(str) + "|" + shops.shop_style.fillna("?").astype(str)
            + "|" + terc.astype(str))
    rec["peer"] = rec.shop_id.map(peer) + "|" + rec.product_id.astype(str)
    rec["potential_units_week"] = eb_shrink(rec["mean"].values, rec["var"].values, rec.n.values, rec.peer.values)

    pot = inp.potential.set_index(["h3", "product_id"]).potential if len(inp.potential) else pd.Series(dtype=float)
    cell = rec.shop_id.map(shops.h3)
    hp = pot.reindex(pd.MultiIndex.from_arrays([cell.values, rec.product_id.values])).fillna(50).values
    rec["hotspot_uplift"] = 1 + cfg["hotspot_uplift_max"] * (hp - 50) / 50

    # Monthly forecast per upazila x product.
    mw = cfg["month_weeks"]
    fa = inp.forecast_agg
    fa = fa[(fa.kind == "forecast") & (fa.level == "upazila") & (fa.product_id != 0)]
    fmonth = fa.groupby(["unit_id", "product_id"]).p50.mean() * mw
    lo_b, hi_b = cfg["bounds"]
    rec["recent_month"] = rec["mean"] * mw
    rec["target_units"], groups = 0.0, []
    for (up, pid), idx in rec.groupby(["upazila_id", "product_id"]).groups.items():
        g = rec.loc[idx]
        T = float(fmonth.get((up, pid), g.recent_month.sum()))
        x, st = water_fill(T, (g.potential_units_week * g.hotspot_uplift).values, lo_b * g.recent_month.values,
                           hi_b * g.recent_month.values)
        rec.loc[idx, "target_units"] = x
        groups.append(dict(upazila_id=up, product_id=int(pid), forecast_month_units=round(T, 1),
                           target_units=round(float(x.sum()), 1), status=st, shops=len(g)))
    rec["target_value"] = rec.target_units * rec.product_id.map(pr.ptr.astype(float))
    rec["recent_value_week"] = rec["mean"] * rec.product_id.map(pr.ptr.astype(float))

    # Tiers by cumulative value share.
    sv = rec.groupby("shop_id").recent_value_week.sum().sort_values(ascending=False)
    cum = sv.cumsum() / max(sv.sum(), 1e-9)
    ts = cfg["tier_value_share"]
    tier = pd.Series(np.where(cum.shift(fill_value=0) < ts["A"], "A",
                              np.where(cum.shift(fill_value=0) < ts["A"] + ts["B"], "B", "C")), index=sv.index)
    tier[sv <= 0] = "C"

    sug = suggest_lines(rec, peer, pr, cfg)
    sh = rec.groupby("shop_id").agg(recent_value_week=("recent_value_week", "sum"), target_units=("target_units", "sum"),
                                    target_value=("target_value", "sum"), skus=("product_id", "nunique"))
    sh["tier"] = tier.reindex(sh.index).fillna("C")
    sh["union_or_ward_id"] = shops.union_or_ward_id.reindex(sh.index)
    sh = sh.join(hier[["upazila_id", "district_id", "zone"]], on="union_or_ward_id")
    sh["visits_per_month"] = sh.tier.map(cfg["visits_per_month"])
    sh["suggested_lines"] = sh.index.map(lambda s: sug.get(s, []))
    sh["lon"], sh["lat"] = shops.lon.reindex(sh.index).values, shops.lat.reindex(sh.index).values
    sh["h3"] = shops.h3.reindex(sh.index).values
    sh["shop_type"] = shops.shop_type.reindex(sh.index).values

    hc, zone_heads = headcount(sh, hier, cfg)
    terr, sh["territory_id"], tmeta = territories(sh, zone_heads, inp, cfg)
    kpis = kpi_targets(inp.sales, sh, cfg)
    if len(terr):
        terr = terr.merge(kpis, on="territory_id", how="left") if len(kpis) else terr
    month_rev = float(sh.target_value.sum())
    sc, _ = _cost(inp.costs, "field.salesman_monthly_cost")
    vc, _ = _cost(inp.costs, "field.supervisor_monthly_cost")
    n_s, n_v = int(sum(zone_heads.values())), int(hc[hc.level == "zone"].supervisors.sum())
    field_cost = n_s * sc + n_v * vc
    meta = dict(tier_counts=sh.tier.value_counts().to_dict(), salesmen=n_s, supervisors=n_v,
                field_cost_month_bdt=round(field_cost), revenue_month_bdt=round(month_rev),
                field_cost_pct_of_revenue=round(field_cost / month_rev * 100, 2) if month_rev else None,
                allocation_status=pd.DataFrame(groups).status.value_counts().to_dict() if groups else {},
                territory=tmeta, tag=inp.tag, kpi_source="sales history (no uploaded visits used)")
    series = rec[["shop_id", "product_id", "recent_month", "potential_units_week", "hotspot_uplift", "target_units",
                  "target_value"]].round(3)
    return TargetResult(sh.reset_index(), series, hc, terr, pd.DataFrame(groups), meta)


def _cost(costs, key):
    c = costs[key]
    return float(c["value"]), c["tag"]


def suggest_lines(rec: pd.DataFrame, peer: pd.Series, pr: pd.DataFrame, cfg: dict) -> dict:
    """Top SKUs carried by >= half of the shop's peers but not by the shop."""
    carried = rec[rec.sum_units > 0][["shop_id", "product_id"]]
    ids = rec.shop_id.drop_duplicates()
    shops = pd.DataFrame({"shop_id": ids.values, "peer": ids.map(peer).values})
    size = shops.groupby("peer").size()
    rate = carried.merge(shops, on="shop_id").groupby(["peer", "product_id"]).size().div(size, level="peer")
    rate = rate[rate >= cfg["suggest"]["min_peer_carry"]]
    have = carried.groupby("shop_id").product_id.apply(set)
    out = {}
    for sid, pg in zip(shops.shop_id, shops.peer):
        if pg not in rate.index.get_level_values(0):
            continue
        r = rate.loc[pg].sort_values(ascending=False)
        miss = [int(p) for p in r.index if p not in have.get(sid, set())][: cfg["suggest"]["top_n"]]
        if miss:
            out[sid] = [dict(product_id=p, sku=pr.loc[p, "sku"], peer_carry_pct=round(float(r[p]) * 100)) for p in miss]
    return out


def headcount(sh: pd.DataFrame, hier: pd.DataFrame, cfg: dict) -> tuple[pd.DataFrame, dict]:
    cpd, days = cfg["calls_per_day"], cfg["days_per_month"]
    u = sh.groupby("union_or_ward_id").tier.value_counts().unstack(fill_value=0).reindex(columns=["A", "B", "C"], fill_value=0)
    u = u.join(hier[["upazila_id", "district_id", "zone", "division_id"]])
    u["fte"] = (cfg["visits_per_month"]["A"] * u.A + cfg["visits_per_month"]["B"] * u.B) / (days * u.zone.map(cpd))
    rows = [u.reset_index().rename(columns={"union_or_ward_id": "unit_id"}).assign(level="union_or_ward")]
    for lv, col in (("upazila", "upazila_id"), ("district", "district_id"), ("zone", "zone")):
        g = u.groupby(col)[["A", "B", "C", "fte"]].sum().reset_index().rename(columns={col: "unit_id"})
        rows.append(g.assign(level=lv))
    hc = pd.concat(rows, ignore_index=True)[["level", "unit_id", "A", "B", "C", "fte"]]
    hc["salesmen"] = np.ceil(hc.fte - 1e-9).astype(int)
    zone_heads = hc[hc.level == "zone"].set_index("unit_id").salesmen.to_dict()
    hc["supervisors"] = np.where(hc.level == "zone", np.ceil(hc.salesmen / cfg["supervisor_span"]), np.nan)
    div = hc[hc.level == "zone"][["A", "B", "C", "fte", "salesmen", "supervisors"]].sum()
    hc = pd.concat([hc, pd.DataFrame([dict(level="division", unit_id=hier.division_id.iloc[0], **div.to_dict())])],
                   ignore_index=True)
    hc["fte"] = hc.fte.round(2)
    return hc, zone_heads


def _atoms(zs: pd.DataFrame, p: int, cfg: dict) -> pd.DataFrame:
    """Union/ward atoms with workload; an atom too big for half a salesman's share is split by H3 cells."""
    vm = cfg["visit_minutes"]
    zs = zs[zs.visits_per_month > 0].copy()
    xy = km_xy(zs.lon.values, zs.lat.values)
    if len(zs) > 1:
        d, _ = cKDTree(xy).query(xy, k=2)
        nn = d[:, 1]
    else:
        nn = np.zeros(len(zs))
    zs["work"] = zs.visits_per_month * (vm + nn * 1.3 / 20 * 60)  # visit + hop to the next shop at 20 km/h (estimate)
    total = zs.work.sum()
    cap = 0.5 * total / max(p, 1)
    atoms = []
    for uid, g in zs.groupby("union_or_ward_id"):
        parts = max(1, math.ceil(g.work.sum() / cap)) if p > 1 else 1
        if parts == 1:
            atoms.append((uid, uid, g))
            continue
        cells = g.groupby("h3").agg(work=("work", "sum"), lon=("lon", "mean"), lat=("lat", "mean"))
        cells = cells.sort_values(["lon", "lat"])
        cut = np.minimum((cells.work.cumsum() / cells.work.sum() * parts).astype(int), parts - 1)
        for k in range(parts):
            hs = cells.index[cut == k]
            if len(hs):
                atoms.append((f"{uid}#{k + 1}", uid, g[g.h3.isin(hs)]))
    rows = []
    for aid, uid, g in atoms:
        rows.append(dict(atom=aid, union_or_ward_id=uid, work=g.work.sum(), visits=g.visits_per_month.sum(),
                         lon=np.average(g.lon, weights=g.visits_per_month), lat=np.average(g.lat, weights=g.visits_per_month),
                         shops=list(g.index)))
    return pd.DataFrame(rows)


def _pmedian(at: pd.DataFrame, T: np.ndarray, p: int, cfg: dict, calls: float):
    """Capacitated p-median MILP with workload balance; returns (centre index per atom, status, tolerance)."""
    n = len(at)
    days = at.visits.values / calls                  # visit days per month per atom
    w = at.work.values
    # Candidate centres: farthest-point sample (by travel time) from the heaviest atom; any atom may join any
    # candidate it can reach by road.
    C = min(n, max(cfg["territory"]["candidate_centres_per_salesman"] * p, cfg["territory"]["min_candidates"]))
    Tf = np.where(np.isfinite(T), T, 1e9)
    cand = [int(np.argmax(w))]
    while len(cand) < C:
        d = Tf[:, cand].min(axis=1)
        d[cand] = -1
        cand.append(int(np.argmax(d)))
    pairs = [(i, j) for i in range(n) for j in sorted(cand) if np.isfinite(T[i, j])]
    if not all(any(i == a for a, _ in pairs) for i in range(n)):
        return None, "no road path for some atom", None
    P = len(pairs)
    cost = np.array([w[i] + 2 * T[i, j] * days[i] for i, j in pairs])
    travel = np.array([2 * T[i, j] * days[i] for i, j in pairs])
    nv = P + n
    M = cost.sum()
    for tol in cfg["territory"]["tolerances"]:
        A, lo, hi = [], [], []
        for i in range(n):
            r = np.zeros(nv); r[[k for k, (a, _) in enumerate(pairs) if a == i]] = 1
            A.append(r); lo.append(1); hi.append(1)
        for k, (i, j) in enumerate(pairs):
            r = np.zeros(nv); r[k] = 1; r[P + j] = -1
            A.append(r); lo.append(-np.inf); hi.append(0)
        r = np.zeros(nv); r[P:] = 1
        A.append(r); lo.append(p); hi.append(p)
        for j in sorted(cand):
            mine = np.zeros(nv)
            for k, (_, jj) in enumerate(pairs):
                if jj == j:
                    mine[k] = cost[k]
            allw = np.zeros(nv); allw[:P] = cost / p
            A.append(mine - (1 + tol) * allw); lo.append(-np.inf); hi.append(0)
            r = mine - (1 - tol) * allw; r[P + j] = -M
            A.append(r); lo.append(-M); hi.append(np.inf)
        c = np.r_[travel, np.zeros(n)]
        res = milp(c, constraints=LinearConstraint(np.array(A), lo, hi), integrality=np.ones(nv),
                   bounds=Bounds(0, 1), options={"time_limit": cfg["territory"]["time_limit_s"], "disp": False})
        if res.x is not None:
            x = np.round(res.x[:P])
            centre = np.empty(n, int)
            for k, (i, j) in enumerate(pairs):
                if x[k] > 0.5:
                    centre[i] = j
            status = "optimal" if res.status == 0 else "time limit (best found)"
            return centre, status, dict(tolerance=tol, mip_gap=float(getattr(res, "mip_gap", 0) or 0))
    return None, "infeasible at all tolerances", None


def _greedy(at: pd.DataFrame, T: np.ndarray, p: int):
    """Fallback: farthest-point seeds, then atoms by decreasing workload to the reachable seed with least load."""
    n = len(at)
    seeds = [int(np.argmax(at.work.values))]
    while len(seeds) < p:
        d = np.min(np.where(np.isfinite(T[:, seeds]), T[:, seeds], 1e9), axis=1)
        d[seeds] = -1
        seeds.append(int(np.argmax(d)))
    load = dict.fromkeys(seeds, 0.0)
    centre = np.empty(n, int)
    for i in np.argsort(-at.work.values):
        ok = [s for s in seeds if np.isfinite(T[i, s])] or seeds
        s = min(ok, key=lambda s: load[s] + T[i, s])
        centre[i] = s
        load[s] += at.work.values[i]
    return centre


def territories(sh: pd.DataFrame, zone_heads: dict, inp: TargetInput, cfg: dict):
    vm = cfg["visit_minutes"]
    names = inp.units.set_index("id").name.to_dict()
    loc = inp.localities
    kinds = ["town_centre", "university_area", "bazar", "suburb", "tea_estate", "ghat", "village"]
    rows, assign, meta = [], pd.Series(None, index=sh.index, dtype=object), {}
    for zn, p in sorted(zone_heads.items()):
        zs = sh[sh.zone == zn]
        if p <= 0 or zs.visits_per_month.sum() == 0:
            continue
        at = _atoms(zs, p, cfg)
        t0 = time.time()
        if inp.times is not None:
            T = inp.times(at.lon.values, at.lat.values, at.lon.values, at.lat.values).astype(float)
        else:  # straight line x 1.3 at 20 km/h (tests / no road graph)
            xy = km_xy(at.lon.values, at.lat.values)
            T = np.hypot(*(xy[:, None, :] - xy[None, :, :]).transpose(2, 0, 1)) * 1.3 / 20 * 60
        calls = cfg["calls_per_day"][zn]
        if p >= len(at):
            centre, status, info = np.arange(len(at)), "one atom per salesman", dict(tolerance=None)
        else:
            centre, status, info = _pmedian(at, T, p, cfg, calls)
            if centre is None:
                centre, status, info = _greedy(at, T, p), f"greedy fallback ({status})", dict(tolerance=None)
        at["centre"] = centre
        # A fallback can give an atom a base with no road path (inf). Cost those legs as straight line x 1.3 at 20 km/h.
        xy = km_xy(at.lon.values, at.lat.values)
        line = np.hypot(*(xy[:, None, :] - xy[None, :, :]).transpose(2, 0, 1)) * 1.3 / 20 * 60
        no_path = int(sum(not np.isfinite(T[i, c]) for i, c in enumerate(at.centre.values)))
        Tc = np.where(np.isfinite(T), T, line)
        for k, (c, g) in enumerate(at.groupby("centre")):
            tid = f"{zn}-{k + 1:02d}"
            travel = float(sum(2 * Tc[i, c] * at.visits.values[i] / calls for i in g.index))
            shop_ids = [s for lst in g.shops for s in lst]
            assign.loc[shop_ids] = tid
            uows = g.groupby("union_or_ward_id").work.sum().sort_values(ascending=False)
            lc = loc[loc.union_or_ward_id.isin(uows.index)].assign(pr=lambda d: d.kind.map({x: i for i, x in enumerate(kinds)}).fillna(9))
            lname = lc.sort_values(["pr", "id"]).name.iloc[0] if len(lc) else names.get(uows.index[0], uows.index[0])
            unit_names = [names.get(u, u) for u in uows.index[:3]]
            ts = sh.loc[shop_ids]
            rows.append(dict(territory_id=tid, zone=zn, name=f"{lname} ({', '.join(unit_names)})",
                             unions_or_wards=list(uows.index), shops=len(shop_ids), shops_A=int((ts.tier == "A").sum()),
                             shops_B=int((ts.tier == "B").sum()), visits_month=int(g.visits.sum()),
                             visit_minutes=round(float(g.visits.sum() * vm)), work_minutes=round(float(g.work.sum() + travel)),
                             travel_minutes=round(travel), target_value_month=round(float(ts.target_value.sum())),
                             base_lon=float(at.lon[c]), base_lat=float(at.lat[c])))
        tz = [r for r in rows if r["zone"] == zn]
        wl = np.array([r["work_minutes"] for r in tz])
        meta[zn] = dict(salesmen=p, atoms=len(at), status=status, seconds=round(time.time() - t0, 1), atoms_without_road_path=no_path,
                        workload_spread_pct=round(float((wl.max() - wl.min()) / wl.mean() * 100), 1) if len(wl) else None,
                        max_dev_from_mean_pct=round(float(np.abs(wl / wl.mean() - 1).max() * 100), 1) if len(wl) else None,
                        **(info or {}))
    terr = pd.DataFrame(rows)
    if len(terr):
        sh_month = cfg["days_per_month"] * cfg["shift_minutes"]
        terr["workload_pct_of_month"] = (terr.work_minutes / sh_month * 100).round(1)
    return terr, assign.values, meta


def kpi_targets(sales: pd.DataFrame, sh: pd.DataFrame, cfg: dict) -> pd.DataFrame:
    """Productive call % and lines per call from sales history, per territory; target = current x (1 + uplift)."""
    last = sales.week_start.max()
    r = sales[sales.week_start > last - pd.Timedelta(weeks=cfg["recent_weeks"])]
    buy = r[r.qty > 0].groupby(["shop_id", "week_start"]).product_id.nunique().rename("lines").reset_index()
    t = sh[sh.tier.isin(["A", "B"]) & sh.territory_id.notna()]
    if t.empty:
        return pd.DataFrame()
    wk = cfg["recent_weeks"]
    b = buy.merge(t[["tier", "territory_id"]], left_on="shop_id", right_index=True)
    b["fortnight"] = ((last - b.week_start).dt.days // 14)
    prod_a = b[b.tier == "A"].groupby("territory_id").apply(lambda d: d[["shop_id", "week_start"]].drop_duplicates().shape[0], include_groups=False)
    prod_b = b[b.tier == "B"].groupby("territory_id").apply(lambda d: d[["shop_id", "fortnight"]].drop_duplicates().shape[0], include_groups=False)
    calls = t.groupby("territory_id").apply(lambda d: (d.tier == "A").sum() * wk + (d.tier == "B").sum() * math.ceil(wk / 2), include_groups=False)
    cur_pc = (prod_a.reindex(calls.index).fillna(0) + prod_b.reindex(calls.index).fillna(0)) / calls
    lpc = b.groupby("territory_id").lines.mean()
    up = 1 + cfg["kpi_uplift"]
    return pd.DataFrame({"territory_id": calls.index, "productive_call_pct": (cur_pc * 100).round(1).values,
                         "productive_call_pct_target": (np.minimum(cur_pc * up, 0.95) * 100).round(1).values,
                         "lines_per_call": lpc.reindex(calls.index).round(2).values,
                         "lines_per_call_target": (lpc.reindex(calls.index) * up).round(2).values})


def new_shop(lat: float, lon: float, shop_type: str | None, sh: pd.DataFrame, series: pd.DataFrame,
             potential: pd.DataFrame, cell: str, cfg: dict) -> dict:
    """Median monthly target of the 10 nearest similar selling shops x hotspot factor, with the 3-month ramp."""
    k = cfg["new_shop"]["neighbours"]
    pool = sh[sh.recent_value_week > 0]
    same = pool[pool.shop_type == shop_type] if shop_type is not None and "shop_type" in pool else pool
    if len(same) >= k:
        pool = same
    xy = km_xy(pool.lon.values, pool.lat.values)
    d, i = cKDTree(xy).query(km_xy([lon], [lat])[0], k=min(k, len(pool)))
    near = pool.iloc[np.atleast_1d(i)]
    s = series[series.shop_id.isin(near.shop_id)]
    per = s.pivot_table(index="shop_id", columns="product_id", values="recent_month", fill_value=0).median()
    pot = potential[potential.h3 == cell].set_index("product_id").potential if len(potential) else pd.Series(dtype=float)
    factor = 1 + cfg["hotspot_uplift_max"] * (pot.reindex(per.index).fillna(50) - 50) / 50
    full = (per * factor).round(2)
    ramp = cfg["new_shop"]["ramp"]
    return dict(neighbours=[int(x) for x in near.shop_id], neighbour_km_max=round(float(np.max(d)), 2),
                full_month_units={int(p): float(v) for p, v in full.items() if v > 0},
                ramp=[{"month": m + 1, "share": r, "units": {int(p): round(float(v) * r, 2) for p, v in full.items() if v > 0}}
                      for m, r in enumerate(ramp)])
