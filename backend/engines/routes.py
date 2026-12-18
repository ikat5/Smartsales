"""Daily routes (spec 6.5): beat plan per territory, OR-Tools VRPTW per salesman-day on two road networks.

Pure functions plus a process pool (one task per territory x network: build its matrices once, solve its days).
- Beat: A shops weekly, B shops fortnightly (half in week 1, half in week 2); each week's visits are swept by angle
  around the territory base and cut into 6 equal day beats.
- VRPTW: start and end at the base, 12-minute visits, an 8-hour shift, shop hours window. If a day overflows,
  visits are dropped with a penalty equal to the shop's weekly value in salesman-minutes, so the lowest
  value-per-minute visits go first.
- Baseline: nearest-neighbour order over the shops the optimised route visits, labelled `estimated baseline`. (A company's real
  visit order from visits.csv is not used yet: visits are not linked to territories.)
- Normal: OSRM when it is running, else the road graph; each route and leg names its `provider`. Times are `estimated`.
- Monsoon: the monsoon network (flooded roads removed, boat edges between ghats). A leg is a boat leg when it is
  faster with boats than without.
"""
from __future__ import annotations

import json
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import pandas as pd

BIG = 10**6


def beat_plan(shops: pd.DataFrame, territories: pd.DataFrame, cfg: dict) -> pd.DataFrame:
    """territory_id, week, day, shop_id for every planned visit in the cycle."""
    rows = []
    D = cfg["days_per_week"]
    for _, t in territories.iterrows():
        s = shops[(shops.territory_id == t.territory_id) & shops.tier.isin(["A", "B"])].copy()
        s["ang"] = np.arctan2(s.lat - t.base_lat, s.lon - t.base_lon)
        s = s.sort_values(["ang", "shop_id"])
        b = s[s.tier == "B"]
        bweek = pd.Series(np.arange(len(b)) % cfg["weeks"] + 1, index=b.index)
        for wk in range(1, cfg["weeks"] + 1):
            v = s[(s.tier == "A") | (bweek.reindex(s.index) == wk)]
            day = np.minimum((np.arange(len(v)) * D) // max(len(v), 1), D - 1) + 1
            rows += [dict(territory_id=t.territory_id, week=wk, day=int(d), shop_id=int(sid)) for sid, d in zip(v.shop_id, day)]
    return pd.DataFrame(rows)


def solve_day(T: np.ndarray, value_min: np.ndarray, cfg: dict, service: int) -> tuple[list[int], str]:
    """OR-Tools VRPTW for one salesman-day. Node 0 is the base. Returns the visit order (node ids) and status."""
    from ortools.constraint_solver import pywrapcp, routing_enums_pb2

    n = len(T)
    Ti = np.where(np.isfinite(T), np.round(T), BIG).astype(int)
    mgr = pywrapcp.RoutingIndexManager(n, 1, 0)
    rt = pywrapcp.RoutingModel(mgr)

    def transit(i, j):
        a, b = mgr.IndexToNode(i), mgr.IndexToNode(j)
        return int(Ti[a, b] + (service if a != 0 else 0))

    cb = rt.RegisterTransitCallback(transit)
    rt.SetArcCostEvaluatorOfAllVehicles(cb)
    start, shift = cfg["shift_start_min"], cfg["shift_minutes"]
    open_, close = cfg["shop_hours"]
    rt.AddDimension(cb, 60, start + shift, False, "time")  # waiting allowed; day starts at shift_start
    dim = rt.GetDimensionOrDie("time")
    dim.CumulVar(rt.Start(0)).SetRange(start, start)
    dim.CumulVar(rt.End(0)).SetRange(start, start + shift)
    for node in range(1, n):
        idx = mgr.NodeToIndex(node)
        dim.CumulVar(idx).SetRange(max(open_, start), min(close, start + shift) - service)
        rt.AddDisjunction([idx], int(max(1, value_min[node])))
    p = pywrapcp.DefaultRoutingSearchParameters()
    p.first_solution_strategy = routing_enums_pb2.FirstSolutionStrategy.PATH_CHEAPEST_ARC
    p.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
    p.time_limit.FromMilliseconds(int(cfg["time_limit_s"] * 1000))
    sol = rt.SolveWithParameters(p)
    if sol is None:
        return [], "no solution"
    order, i = [], rt.Start(0)
    while not rt.IsEnd(i):
        node = mgr.IndexToNode(i)
        if node:
            order.append(node)
        i = sol.Value(rt.NextVar(i))
    return order, "solved (time limit)"


def nearest_neighbour(T: np.ndarray) -> list[int]:
    left, order, cur = set(range(1, len(T))), [], 0
    while left:
        nxt = min(left, key=lambda j: (T[cur, j], j))
        order.append(nxt)
        left.remove(nxt)
        cur = nxt
    return order


def _legs(order, T, K):
    path = [0, *order, 0] if len(order) else [0]  # no visits: the salesman stays at the base, no legs and no cost
    mins = [float(T[a, b]) for a, b in zip(path[:-1], path[1:])]
    kms = [float(K[a, b]) for a, b in zip(path[:-1], path[1:])]
    return path, mins, kms


_NET = {}


def _init(cfg_roads: str, ghats: str):
    from engines import roads
    for name in ("normal", "monsoon", "monsoon_no_boat"):
        _NET[name] = roads.network(name, cfg_roads, ghats)
        _NET[name + ":km"] = roads.network(name, cfg_roads, ghats, "km")


def _task(args):
    tid, network, base, stops, days, cfg, cost = args
    lon = np.r_[base[0], stops.lon.values]
    lat = np.r_[base[1], stops.lat.values]
    lim = cfg["limit_minutes"]
    nt, nk = _NET[network], _NET[network + ":km"]
    T, K = nt.times(lon, lat, limit=lim), nk.times(lon, lat, limit=np.inf)
    if nt.provider != nk.provider:  # OSRM stopped between the two calls: take minutes and km from the same source
        T, K = (n.fail("minutes and km came from different sources").times(lon, lat, limit=x)
                for n, x in ((nt, lim), (nk, np.inf)))
    provider = nt.provider
    NB = _NET["monsoon_no_boat"].times(lon, lat, limit=lim) if network == "monsoon" else None
    pos = {int(s): i + 1 for i, s in enumerate(stops.shop_id)}
    out_routes, out_legs, ends = [], [], []  # ends: (from, to) point indices of each leg, for the map lines
    service = cfg["visit_minutes"]
    per_min = cost["salesman_bdt_per_min"]
    for (wk, day), g in days.groupby(["week", "day"]):
        idx = [0] + [pos[int(s)] for s in g.shop_id]
        Td, Kd = T[np.ix_(idx, idx)], K[np.ix_(idx, idx)]
        val = np.r_[0, stops.set_index("shop_id").loc[g.shop_id, "recent_value_week"].values] / per_min
        order, status = solve_day(Td, val, cfg, service)
        # Fair comparison: the baseline visits the same shops as the optimised route, in nearest-neighbour order.
        sub = [0] + list(order)
        base_order = [sub[i] for i in nearest_neighbour(np.where(np.isfinite(Td), Td, BIG)[np.ix_(sub, sub)])]
        res = {}
        for kind, od in (("optimised", order), ("baseline", base_order)):
            path, mins, kms = _legs(od, Td, Kd)
            fin = [m for m in mins if np.isfinite(m) and m < BIG]
            km = sum(k for k in kms if np.isfinite(k))
            drive = sum(fin)
            res[kind] = dict(stops=len(od), drive_min=round(drive, 1), km=round(km, 1),
                             day_min=round(drive + service * len(od), 1),
                             bdt=round(km * cost["bike_bdt_per_km"] + (drive + service * len(od)) * per_min),
                             unreachable_legs=len(mins) - len(fin))
            t = cfg["shift_start_min"]  # legs of both orders: the UI draws before (baseline) and after (optimised)
            for k, (a, b) in enumerate(zip(path[:-1], path[1:])):
                t += mins[k] if np.isfinite(mins[k]) else 0
                boat = bool(NB is not None and np.isfinite(T[idx[a], idx[b]]) and
                            T[idx[a], idx[b]] + 0.5 < NB[idx[a], idx[b]])
                sid = int(g.shop_id.iloc[b - 1]) if b else None
                out_legs.append(dict(territory_id=tid, network=network, week=wk, day=day, kind=kind, seq=k + 1,
                                     shop_id=sid,
                                     lon=float(lon[idx[b]]), lat=float(lat[idx[b]]), arrive_min=round(t, 1),
                                     leg_min=round(mins[k], 1) if np.isfinite(mins[k]) else None,
                                     leg_km=round(kms[k], 2) if np.isfinite(kms[k]) else None, boat_leg=boat,
                                     provider=provider, time_tag="estimated"))
                ends.append((idx[a], idx[b]))
                if b:
                    t += service
        dropped = sorted(set(range(1, len(idx))) - set(order))
        boats = sum(1 for leg in out_legs if leg["territory_id"] == tid and leg["network"] == network and
                    leg["week"] == wk and leg["day"] == day and leg["kind"] == "optimised" and leg["boat_leg"])
        o, b_ = res["optimised"], res["baseline"]
        out_routes.append(dict(territory_id=tid, network=network, week=wk, day=day, planned=len(g), status=status,
                               visited=o["stops"], dropped=[int(g.shop_id.iloc[i - 1]) for i in dropped],
                               km=o["km"], drive_min=o["drive_min"], day_min=o["day_min"], bdt=o["bdt"],
                               baseline_km=b_["km"], baseline_day_min=b_["day_min"], baseline_bdt=b_["bdt"],
                               baseline_label="estimated baseline (nearest neighbour)",
                               km_saved=round(b_["km"] - o["km"], 1), bdt_saved=b_["bdt"] - o["bdt"],
                               boat_legs=boats, unreachable_legs=o["unreachable_legs"],
                               provider=provider, time_tag="estimated"))
    line = nt.paths(lon, lat, sorted({e for e in ends if e[0] != e[1]}), limit=lim)
    paths = [{**{k: leg[k] for k in ("territory_id", "network", "week", "day", "kind", "seq")},
              "provider": nt.provider, "path": line[e]} for leg, e in zip(out_legs, ends) if line.get(e)]
    return out_routes, out_legs, paths


def run(shops: pd.DataFrame, territories: pd.DataFrame, ghats: pd.DataFrame, cfg: dict, roads_cfg: dict,
        cost: dict, workers: int | None = None) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Returns (beats, routes summary, route legs, map line of each leg)."""
    beats = beat_plan(shops, territories, cfg)
    tasks = []
    sh = shops.set_index("shop_id", drop=False)
    for _, t in territories.iterrows():
        b = beats[beats.territory_id == t.territory_id]
        stops = sh.loc[sorted(b.shop_id.unique())]
        for net in ("normal", "monsoon"):
            days = b if net == "normal" else b[b.week.isin(cfg["monsoon_weeks"])]
            tasks.append((t.territory_id, net, (t.base_lon, t.base_lat), stops, days,
                          dict(cfg, limit_minutes=roads_cfg["limit_minutes"]), cost))
    args = (json.dumps(roads_cfg), json.dumps(ghats[["lon", "lat"]].values.tolist()))
    w = workers or cfg["workers"]
    if w > 1:
        with ProcessPoolExecutor(w, initializer=_init, initargs=args) as ex:
            out = list(ex.map(_task, tasks))
    else:
        _init(*args)
        out = [_task(a) for a in tasks]
    routes = pd.DataFrame([r for o in out for r in o[0]])
    legs = pd.DataFrame([leg for o in out for leg in o[1]],
                        columns=["territory_id", "network", "week", "day", "kind", "seq", "shop_id", "lon", "lat",
                                 "arrive_min", "leg_min", "leg_km", "boat_leg", "provider", "time_tag"])
    paths = pd.DataFrame([p for o in out for p in o[2]],
                         columns=["territory_id", "network", "week", "day", "kind", "seq", "provider", "path"])
    return beats, routes, legs, paths
