"""Compare OSRM with the road graph on the normal network. Needs the OSRM server (`python -m etl.osrm serve`).

  python -m etl.osrm_compare matrix              # upazila-centre matrix on both, with the reasons for the gaps
  python -m etl.osrm_compare plan --company demo # targets + routes on both, same inputs; nothing is saved to the app
Reports: data/derived/osrm/validation/.
"""
import argparse
import json

import numpy as np
import pandas as pd

from engines import data as D
from engines import roads
from engines import run as R
from etl.common import DERIVED_DIR, load_yaml, log

L = log("etl.osrm_compare")
OUT = DERIVED_DIR / "osrm" / "validation"
BIG_GAP = 0.25  # a pair differs "significantly" when the two engines are more than 25% apart
# osrm car.lua v5.27.1 speeds; it has no track, path or road, so those get a speed nothing would choose
CAR = {"motorway": 90, "motorway_link": 45, "trunk": 85, "trunk_link": 40, "primary": 65, "primary_link": 30,
       "secondary": 55, "secondary_link": 25, "tertiary": 40, "tertiary_link": 20, "unclassified": 25,
       "residential": 25, "living_street": 10, "service": 15}
NEVER = 0.001


def _cfg(osrm: bool, **kw) -> dict:
    c = load_yaml("engines.yaml")["roads"]
    return dict(c, osrm=dict(c["osrm"], enabled=osrm, fallback_to_graph=False), **kw)


def _times(cfg: dict, lon, lat, metric="minutes") -> np.ndarray:
    return roads.network("normal", json.dumps(cfg), "[]", metric).times(lon, lat).astype(float)


def matrix() -> None:
    u = D.reference()["units"]
    u = u[u.level == "upazila"].sort_values("id")
    lon, lat, name = u.lon.values.astype(float), u.lat.values.astype(float), u.name.values
    base = _cfg(False)
    no_tracks = {c: (NEVER if c in ("track", "path", "road") else v) for c, v in base["speeds_kmh"].items()}
    T = {"graph": _times(base, lon, lat), "osrm": _times(_cfg(True), lon, lat),
         "graph_no_tracks": _times(dict(base, speeds_kmh=no_tracks), lon, lat),
         "graph_car_speeds": _times(dict(base, speeds_kmh={c: CAR.get(c, NEVER) for c in base["speeds_kmh"]}), lon, lat)}
    K = {"graph": _times(base, lon, lat, "km"), "osrm": _times(_cfg(True), lon, lat, "km")}
    i, j = np.where(~np.eye(len(u), dtype=bool))
    p = pd.DataFrame({"from": name[i], "to": name[j], "graph_min": T["graph"][i, j], "osrm_min": T["osrm"][i, j],
                      "graph_no_tracks_min": T["graph_no_tracks"][i, j], "graph_car_speeds_min": T["graph_car_speeds"][i, j],
                      "graph_km": K["graph"][i, j], "osrm_km": K["osrm"][i, j], "osrm_back_min": T["osrm"][j, i]})
    both = np.isfinite(p[["graph_min", "osrm_min", "graph_km", "osrm_km"]]).all(axis=1)
    lost = {e: int((~np.isfinite(p[f"{e}_min"])).sum()) for e in ("graph", "osrm")}
    q = p[both].copy()
    for m in ("min", "km"):
        q[f"d_{m}"] = q[f"osrm_{m}"] - q[f"graph_{m}"]
        q[f"pct_{m}"] = q[f"d_{m}"] / q[f"graph_{m}"] * 100
    q["kmh_graph"], q["kmh_osrm"] = q.graph_km / q.graph_min * 60, q.osrm_km / q.osrm_min * 60
    stat = {"upazilas": len(u), "pairs": len(p), "unreachable": lost,
            "median_minutes": {e: round(q[f"{e}_min"].median(), 1) for e in ("graph", "osrm")},
            "median_km": {e: round(q[f"{e}_km"].median(), 1) for e in ("graph", "osrm")},
            "median_diff_min": round(q.d_min.median(), 1), "median_diff_min_pct": round(q.pct_min.median(), 1),
            "median_diff_km": round(q.d_km.median(), 2), "median_diff_km_pct": round(q.pct_km.median(), 1),
            "worst_diff_min": round(q.d_min.loc[q.d_min.abs().idxmax()], 1),
            "worst_diff_km": round(q.d_km.loc[q.d_km.abs().idxmax()], 1),
            "share_over_25pct_minutes": round((q.pct_min.abs() > BIG_GAP * 100).mean() * 100, 1),
            "share_over_25pct_km": round((q.pct_km.abs() > BIG_GAP * 100).mean() * 100, 1),
            "median_kmh": {"graph": round(q.kmh_graph.median(), 1), "osrm": round(q.kmh_osrm.median(), 1)},
            "median_diff_min_pct_graph_at_car_speeds": round(((q.osrm_min / q.graph_car_speeds_min - 1) * 100).median(), 1),
            "pairs_using_tracks": int((q.graph_no_tracks_min > q.graph_min + 1).sum()),
            "max_direction_gap_min": round((q.osrm_min - q.osrm_back_min).abs().max(), 1)}
    access = pd.DataFrame({"upazila": name, "osrm_snap_km": np.diag(K["osrm"]) / 2, "graph_snap_km": np.diag(K["graph"]) / 2})
    OUT.mkdir(parents=True, exist_ok=True)
    p.round(2).to_csv(OUT / "matrix_pairs.csv", index=False)
    access.round(3).to_csv(OUT / "matrix_access.csv", index=False)
    (OUT / "matrix_summary.json").write_text(json.dumps(stat, indent=1, default=float))
    cols = ["from", "to", "graph_min", "osrm_min", "graph_car_speeds_min", "graph_no_tracks_min", "graph_km", "osrm_km"]
    by_min, by_km = (q.loc[q[c].abs().sort_values(ascending=False).index[:10], cols].round(1) for c in ("d_min", "d_km"))
    md = ["# OSRM against the road graph: upazila centres, normal network", "", "```json",
          json.dumps(stat, indent=1, default=float), "```", "", "## Why they differ", "",
          f"- **Speeds explain the time gap.** OSRM's car profile averages {stat['median_kmh']['osrm']} km/h and the graph "
          f"{stat['median_kmh']['graph']} km/h. With OSRM's speeds in the graph the median gap goes from "
          f"{stat['median_diff_min_pct']}% to {stat['median_diff_min_pct_graph_at_car_speeds']}%. Neither is measured.",
          "- **Distances answer different questions.** OSRM gives the km of the fastest road, the graph the km of the shortest.",
          f"- **Small roads.** OSRM's car profile skips `track` and `path`; {stat['pairs_using_tracks']} of {len(p)} graph "
          "routes use one. (Minutes in the thousands below mean the graph cannot leave a centre without a track.)",
          f"- **One-way streets and turn costs** are only in OSRM: there and back differ by at most "
          f"{stat['max_direction_gap_min']} min.",
          "- **Snapping.** OSRM joins a centre to the nearest point on a car road, the graph to the nearest junction.",
          "- **Missing or closed roads.** See the note on the Raniganj bridge in etl/osrm.py `clip`; no pair is unreachable "
          "in either engine when `unreachable` is 0.", "", "## Largest time gaps", "", _table(by_min), "",
          "## Largest distance gaps", "", _table(by_km), "", "## Centres far from a road (km to the snap point)", "",
          _table(access.sort_values("osrm_snap_km", ascending=False).head(8).round(2)), ""]
    (OUT / "matrix_report.md").write_text("\n".join(md))
    print("\n".join(md))


def _table(df: pd.DataFrame) -> str:
    rows = [list(df.columns), ["---"] * len(df.columns), *df.astype(str).values.tolist()]
    return "\n".join("| " + " | ".join(map(str, r)) + " |" for r in rows)


def _plan_metrics(tables: dict, summary: dict, shift: float) -> dict:
    out = {}
    for net, r in tables["routes"].groupby("network"):
        out[net] = {"routes": len(r), "planned_visits": int(r.planned.sum()), "visits_fitted": int(r.visited.sum()),
                    "km": round(r.km.sum(), 1), "drive_minutes": round(r.drive_min.sum()),
                    "unreachable_legs": int(r.unreachable_legs.sum()), "transport_and_time_bdt": int(r.bdt.sum()),
                    "baseline_km": round(r.baseline_km.sum(), 1), "bdt_saved_vs_nearest_next": int(r.bdt_saved.sum()),
                    "shift_used_pct": round((r.day_min / shift).mean() * 100, 1), "boat_legs": int(r.boat_legs.sum()),
                    "provider": sorted(r.provider.unique())}
        legs = tables["legs"][(tables["legs"].network == net) & (tables["legs"].kind == "optimised")]
        out[net]["shops_visited"] = int(legs.shop_id.nunique())
    return out


def _unreachable_shops(shops: pd.DataFrame, terr: pd.DataFrame, cfg: dict) -> int:
    """Salesman-visited shops (tiers A, B) without a route from their base within the search limit."""
    net, n = roads.network("normal", json.dumps(cfg)), 0
    for t in terr.itertuples():
        s = shops[(shops.territory_id == t.territory_id) & shops.tier.isin(["A", "B"])]
        n += int((~np.isfinite(net.times([t.base_lon], [t.base_lat], s.lon.values, s.lat.values,
                                         limit=cfg["limit_minutes"]))).sum())
    return n


def _remeasure(legs: pd.DataFrame, terr: pd.DataFrame, cfg: dict) -> dict:
    """km and minutes of finished normal-season routes on the roads of `cfg`: one ruler for both plans."""
    base = terr.set_index("territory_id")
    nt, nk = (roads.network("normal", json.dumps(cfg), "[]", m) for m in ("minutes", "km"))
    mins = km = 0.0
    g = legs[(legs.network == "normal") & (legs.kind == "optimised")].sort_values("seq")
    for (tid, _, _), d in g.groupby(["territory_id", "week", "day"]):
        lon, lat = np.r_[base.base_lon[tid], d.lon], np.r_[base.base_lat[tid], d.lat]
        step = np.arange(len(d)), np.arange(1, len(d) + 1)
        mins += float(nt.times(lon, lat)[step].sum())
        km += float(nk.times(lon, lat)[step].sum())
    return {"km": round(km, 1), "drive_minutes": round(mins)}


def plan(slug: str) -> None:
    cid = R.company_id(slug)
    snap = D.load(cid)
    full, load = load_yaml("engines.yaml"), R.load_result
    shift, res, kept = full["targets"]["shift_minutes"], {}, {}
    for name, use in (("graph", False), ("osrm", True)):
        cfg, mem = dict(full, roads=_cfg(use)), {}
        R._cfg = lambda cfg=cfg: (cfg, full["seed"])
        R.load_result = lambda c, e, t=(), mem=mem: mem[e] if e in mem else load(c, e, t)  # routes read these targets
        tg, ts = R.run_targets(snap, {})
        mem["targets"] = {**tg, "summary": ts}
        rt, rs = R.run_routes(snap, {})
        di, ds = R.run_distribution(snap, {})
        kept[name] = (rt["legs"], tg["territories"])
        terr = tg["territories"]
        res[name] = {"fingerprint": snap.fingerprint, "travel_times": ts["travel_times"], "salesmen": len(terr),
                     "unreachable_shops": _unreachable_shops(tg["shops"], terr, cfg["roads"]),
                     "territory_travel_minutes_month": int(terr.travel_minutes.sum()),
                     "workload_pct_of_month": [float(terr.workload_pct_of_month.min()), float(terr.workload_pct_of_month.max())],
                     "routes": _plan_metrics(rt, rs, shift),
                     "distribution": {**ds["totals"], "distance_source": ds["distance_source"],
                                      "warehouses": sorted(di["sites"].name)}}
        L.info("%s done", name)
    res["normal_routes_on_one_ruler"] = {
        f"{p}_plan_on_{ruler}_roads": _remeasure(*kept[p], _cfg(ruler == "osrm")) for p in kept for ruler in kept}
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"plan_{slug}.json").write_text(json.dumps(res, indent=1, default=float))
    print(json.dumps(res, indent=1, default=float))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("what", choices=("matrix", "plan"))
    ap.add_argument("--company", default="demo")
    a = ap.parse_args()
    matrix() if a.what == "matrix" else plan(a.company)
