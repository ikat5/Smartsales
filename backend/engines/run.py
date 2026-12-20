"""Engine runner: inputs -> pure engine -> cached results + an `engine_runs` record (rule 4). Same code for demo
(simulated) and uploaded (real) data; only the company id changes.

  python -m engines.run roads                      # build the road graph once (platform level)
  python -m engines.run all --company demo         # forecast, hotspots, distribution, targets, routes
  python -m engines.run forecast --company <slug or uuid>
Results: data/derived/engine_cache/<company_id>/results/<engine>/ (parquet tables + summary.json), also kept in the
database (app.blobs, key results/<company_id>/<engine>) so they survive a host whose disk is wiped on deploy.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import logging
import shutil
import time
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd
from sqlalchemy import text

from app import blobs
from app.config import CONFIG_DIR
from app.db import get_engine
from engines import data as D

L = logging.getLogger("engines")
ENGINES = ("forecast", "hotspots", "distribution", "targets", "routes", "inventory")
DEPENDS = {"forecast": [], "hotspots": [], "distribution": ["forecast", "hotspots"], "targets": ["forecast", "hotspots"],
           "routes": ["targets"], "inventory": ["forecast", "targets"]}
NO_SALES = ("forecast", "hotspots")   # engines that also work without sales (engines.starter)
HERE = Path(__file__).resolve().parent


def code_version() -> str:
    h = hashlib.sha256()
    for p in sorted(HERE.glob("*.py")) + [CONFIG_DIR / n for n in ("engines.yaml", "hotspot_profiles.yaml")]:
        h.update(p.read_bytes())
    return "sha256:" + h.hexdigest()[:16]


def result_dir(company_id, engine: str) -> Path:
    return D.CACHE / str(company_id) / "results" / engine


def _key(company_id, engine: str) -> str:
    return f"results/{company_id}/{engine}"


def _json_default(o):
    if isinstance(o, (np.integer, np.floating, np.bool_)):
        return o.item()
    if isinstance(o, (pd.Timestamp, datetime)):
        return o.isoformat()
    if isinstance(o, np.ndarray):
        return o.tolist()
    return str(o)


def save(company_id, engine: str, tables: dict[str, pd.DataFrame], summary: dict) -> Path:
    d = result_dir(company_id, engine)
    tmp = d.with_name(d.name + ".tmp")
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    for name, df in tables.items():
        df = df.copy()
        for c in df.columns:  # lists/dicts -> JSON text so parquet keeps them intact
            if df[c].dtype == object and df[c].map(lambda v: isinstance(v, (list, dict))).any():
                df[c] = df[c].map(lambda v: json.dumps(v, default=_json_default))
        df.to_parquet(tmp / f"{name}.parquet", index=False)
    (tmp / "summary.json").write_text(json.dumps(summary, default=_json_default, indent=1))
    blobs.put_dir(_key(company_id, engine), tmp)
    (tmp / blobs.VERSION).write_text(blobs.version(_key(company_id, engine)) or "")
    shutil.rmtree(d, ignore_errors=True)
    tmp.rename(d)
    return d


def load_result(company_id, engine: str, tables: tuple[str, ...] = ()) -> dict | None:
    d, key = result_dir(company_id, engine), _key(company_id, engine)
    stored = blobs.version(key)
    mine = d / blobs.VERSION
    if stored and (not mine.exists() or mine.read_text() != stored):   # none here, or run again on another machine
        shutil.rmtree(d, ignore_errors=True)
        blobs.get_dir(key, d)
    if not (d / "summary.json").exists():
        return None
    out = {"summary": json.loads((d / "summary.json").read_text())}
    for t in tables:
        out[t] = pd.read_parquet(d / f"{t}.parquet")
    return out


def _hierarchy(units: pd.DataFrame) -> pd.DataFrame:
    div = units[units.level == "division"].id.iloc[0]
    return (units[units.is_base_unit][["id", "upazila_id", "district_id", "zone"]]
            .rename(columns={"id": "union_or_ward_id"}).assign(division_id=div))


def _cfg():
    cfg = D.load_yaml("engines.yaml")
    return cfg, cfg["seed"]


def run_forecast(snap: D.Snapshot, params: dict) -> tuple[dict, dict]:
    from engines import demo_truth, forecast as F
    cfg, seed = _cfg()
    ref, units = snap.ref, snap.ref["units"]
    wmap = D.weather_upazila(units, ref["weather"])
    hier = _hierarchy(units)
    if snap.sales.empty:
        return _starter_forecast(snap, cfg, wmap, hier)
    inp = F.ForecastInput(snap.sales, snap.products, snap.shops, ref["cells"], ref["weather"], wmap, ref["events"],
                          hier, dict(cfg["forecast"], seed=seed), snap.data_tag)
    r = F.run(inp)
    if r.blocked:
        return {}, {"blocked": r.blocked, "tag": snap.data_tag}
    summary = {"tag": snap.data_tag, "metrics": r.metrics, **r.meta}
    if snap.slug == "demo" and demo_truth.available():
        summary["vs_simulator_truth"] = demo_truth.compare(
            r.backtest_series, snap.products.set_index("product_id").sku.to_dict(), wmap, D.load_yaml("simulator.yaml"),
            hier.set_index("union_or_ward_id"), snap.shops.union_or_ward_id)
    return {"series": r.series, "agg": r.agg, "drivers": r.drivers, "backtest": r.backtest}, summary


def _starter_forecast(snap: D.Snapshot, cfg: dict, wmap: dict, hier: pd.DataFrame) -> tuple[dict, dict]:
    from engines import starter as ST
    ref = snap.ref
    today = pd.Timestamp.now(tz="Asia/Dhaka").tz_localize(None).normalize()
    agg, drivers, weeks = ST.forecast(
        snap.products, ref["units"], ref["cells"], hier, ref["weather"], wmap, ref["events"],
        D.load_yaml("products.yaml")["products"], D.load_yaml("simulator.yaml"),
        today + pd.Timedelta(days=7 - today.weekday()), cfg["forecast"]["horizon_weeks"])
    none = pd.DataFrame({"shop_id": [], "product_id": [], "week_start": []})
    return ({"agg": agg, "drivers": drivers, "series": none, "backtest": none},
            {"tag": "estimated", "basis": ST.BASIS, "metrics": {}, "weeks": [str(w.date()) for w in weeks]})


def run_hotspots(snap: D.Snapshot, params: dict) -> tuple[dict, dict]:
    from engines import hotspots as HS
    cfg, seed = _cfg()
    ref = snap.ref
    fc = None
    if params.get("sales_basis") == "forecast":
        f = load_result(snap.company_id, "forecast", ("series",))
        if f:
            s = f["series"]
            ptr = snap.products.set_index("product_id").ptr.astype(float)
            fc = s.assign(qty=s.p50, value=s.p50 * s.product_id.map(ptr))
    inp = HS.HotspotInput(ref["cells"], ref["weather"], D.weather_upazila(ref["units"], ref["weather"]), ref["units"],
                          ref["localities"], snap.shops.reset_index(drop=True), snap.sales, snap.products,
                          D.load_yaml("hotspot_profiles.yaml"), dict(cfg["hotspots"], seed=seed),
                          weights=params.get("weights"), forecast=fc, tag=snap.data_tag)
    r = HS.run(inp)
    tables = {"cells": r.cells, "units": r.units, "top": r.top, "clusters": r.clusters, "features": r.features}
    summary = {"tag": snap.data_tag, **r.meta,
               "product_category": {str(k): v for k, v in snap.products.set_index("product_id").category.items()}}
    if snap.sales.empty:
        from engines import starter as ST
        tables["locations"] = ST.shop_locations(r.cells, inp, ref["public_shops"])
        summary.update(basis=ST.BASIS, sales_basis="no sales data yet",
                       products=snap.products[["product_id", "name"]].to_dict("records"))
    return tables, summary


def run_distribution(snap: D.Snapshot, params: dict) -> tuple[dict, dict]:
    from engines import distribution as DI
    cfg, _ = _cfg()
    dc = cfg["distribution"]
    fc = load_result(snap.company_id, "forecast", ("agg",))
    hs = load_result(snap.company_id, "hotspots", ("units", "top")) or {}
    city = snap.profile.get("factory_city") or dc["default_factory_city"]
    factory = tuple(dc["factory_cities"][city])
    places, unserved = DI.place_inputs(fc["agg"], snap.products, snap.sales, snap.shops, snap.ref["cells"],
                                       snap.ref["units"], dc, factory, hs.get("units"), hs.get("top"))
    km, src, lines = DI.road_km(np.array([p.lon for p in places]), np.array([p.lat for p in places]),
                                json.dumps(cfg["roads"]), dc["road_detour"], dc["max_lastmile_km"])
    links = pd.DataFrame([dict(site_id=places[i].id, place_id=places[j].id, path=v) for (i, j), v in lines.items()],
                         columns=["site_id", "place_id", "path"])
    chain = _chain_lines(snap.company_id, cfg)
    r = DI.run(places, km, snap.costs, dc, snap.profile, snap.data_tag, unserved)
    if len(unserved) and len(r.sites):   # how far each unserved hotspot place is from the nearest chosen warehouse
        from engines.roads import haversine_km
        d = haversine_km(unserved.lon.values[:, None], unserved.lat.values[:, None],
                         r.sites.lon.values[None, :], r.sites.lat.values[None, :]) * dc["road_detour"]
        r.meta["unserved"] = [dict(u, nearest_site=r.sites.name.iloc[int(np.argmin(d[i]))],
                                   nearest_site_km=round(float(d[i].min())))
                              for i, u in enumerate(unserved.to_dict("records"))]
    r.meta["unserved"] = [{k: (None if isinstance(v, float) and np.isnan(v) else v) for k, v in u.items()}
                          for u in r.meta["unserved"]]
    summary = dict(tag=snap.data_tag, plan=r.plan.__dict__, totals=r.totals, savings=r.savings, banner=r.banner,
                   factory=dict(city=city, lon=factory[0], lat=factory[1]), distance_source=src,
                   places_input=[p.__dict__ for p in places], km=np.round(km, 2).tolist(), profile=snap.profile,
                   **r.meta)
    return {"places": r.places, "sites": r.sites, "lines": r.lines, "sensitivity": r.sensitivity,
            "links": links, "chain": chain}, summary


def _chain_lines(company_id, cfg) -> pd.DataFrame:
    """Road lines of the company's real supply chain (factory, dealers, shops), so the maps need no routing at run time."""
    from app.clock import DHAKA, now
    from app.trade import supply
    from engines import roads
    cols = ["a", "b", "km", "path"]
    with get_engine().connect() as conn:
        net = supply.load(conn, company_id, now().astimezone(DHAKA).date())
        stops = conn.execute(text("select route_id, shop_id from route_shops where company_id = :c order by route_id, seq"), {"c": company_id}).all()
    if not net["dealers"] and not stops:
        return pd.DataFrame(columns=cols)
    routes: dict[int, list[int]] = {}
    for r, s in stops:
        routes.setdefault(r, []).append(s)
    try:
        road, (x0, y0, x1, y1) = roads.network("normal", json.dumps(cfg["roads"]), "[]", "km"), roads.load_graph()["bbox"]
    except FileNotFoundError:
        return pd.DataFrame(columns=cols)
    pairs = supply.road_pairs(net, list(routes.values()), lambda lon, lat: x0 <= lon <= x1 and y0 <= lat <= y1)
    if not pairs:
        return pd.DataFrame(columns=cols)
    pts = [p for *_, a, b in pairs for p in (a, b)]
    lines = road.paths([p[0] for p in pts], [p[1] for p in pts], [(2 * i, 2 * i + 1) for i in range(len(pairs))])
    out = []
    for i, (a, b, *_) in enumerate(pairs):
        if path := lines.get((2 * i, 2 * i + 1)):
            xy = np.array(path)
            out.append(dict(a=a, b=b, path=path, km=float(roads.haversine_km(xy[:-1, 0], xy[:-1, 1], xy[1:, 0], xy[1:, 1]).sum())))
    return pd.DataFrame(out, columns=cols)


def _times_fn(cfg):
    """Travel-time function for the targets engine, and the set of sources it used (filled by the calls)."""
    from engines import roads
    try:
        net = roads.network("normal", json.dumps(cfg["roads"]))
    except FileNotFoundError:
        return None, {"straight line x 1.3 at 20 km/h"}
    used = set()

    def times(a, b, c, d):
        T = net.times(a, b, c, d, limit=cfg["roads"]["limit_minutes"])
        used.add(roads.SOURCE[net.provider])
        return T
    return times, used


def run_targets(snap: D.Snapshot, params: dict) -> tuple[dict, dict]:
    from engines import targets as TG
    cfg, _ = _cfg()
    fc = load_result(snap.company_id, "forecast", ("agg",))
    hs = load_result(snap.company_id, "hotspots", ("cells",))
    times, src = _times_fn(cfg)
    ref = snap.ref
    inp = TG.TargetInput(snap.sales, snap.shops.reset_index(drop=True), snap.products, ref["cells"],
                         hs["cells"][["h3", "product_id", "potential"]], fc["agg"], _hierarchy(ref["units"]),
                         ref["units"], ref["localities"], snap.costs, cfg["targets"], times, snap.data_tag)
    r = TG.run(inp)
    return ({"shops": r.shops, "series": r.series, "headcount": r.headcount, "territories": r.territories,
             "groups": r.groups}, {"tag": snap.data_tag, "travel_times": " + ".join(sorted(src)),
                                  "travel_times_tag": "estimated", **r.meta})


def run_routes(snap: D.Snapshot, params: dict) -> tuple[dict, dict]:
    from engines import routes as R
    cfg, _ = _cfg()
    tg = load_result(snap.company_id, "targets", ("shops", "territories"))
    sc = D.cost(snap.costs, "field.salesman_monthly_cost")[0] / (cfg["targets"]["days_per_month"] * cfg["targets"]["shift_minutes"])
    bike = D.cost(snap.costs, "field.motorbike_running_per_km")[0]
    rc = dict(cfg["routes"], visit_minutes=cfg["targets"]["visit_minutes"], shift_minutes=cfg["targets"]["shift_minutes"])
    beats, routes, legs, paths = R.run(tg["shops"], tg["territories"], snap.ref["ghats"], rc, cfg["roads"],
                                       {"salesman_bdt_per_min": sc, "bike_bdt_per_km": bike}, params.get("workers"))
    tot = routes.groupby("network")[["planned", "visited", "km", "baseline_km", "bdt", "baseline_bdt", "boat_legs"]].sum()
    return ({"beats": beats, "routes": routes, "legs": legs, "paths": paths},
            {"tag": snap.data_tag, "travel_times": {n: sorted(g.provider.unique()) for n, g in routes.groupby("network")},
             "travel_times_tag": "estimated", "baseline": "estimated baseline (nearest neighbour)",
             "totals": tot.reset_index().to_dict("records"),
             "cost_tags": {"salesman": snap.costs["field.salesman_monthly_cost"]["tag"],
                           "motorbike": snap.costs["field.motorbike_running_per_km"]["tag"]}})


HOLDING_COSTS = ("finance.sme_loan_rate_pct", "inventory.storage_pct_year", "inventory.shrinkage_pct_year")


def run_inventory(snap: D.Snapshot, params: dict) -> tuple[dict, dict]:
    from engines import inventory as IV
    cfg, _ = _cfg()
    fc = load_result(snap.company_id, "forecast", ("series",))
    tg = load_result(snap.company_id, "targets", ("shops",))
    try:  # the delivery plan sets lead times; without it every shop gets the default lead time
        di = load_result(snap.company_id, "distribution", ("places",))
    except FileNotFoundError:
        di = None
    lead_mode = dict(zip(di["places"].place_id, di["places"]["mode"])) if di else {}
    shops = tg["shops"].copy()
    shops["suggested_lines"] = shops.suggested_lines.map(lambda v: json.loads(v) if isinstance(v, str) else v)
    stock, stock_tag, names = D.stock(snap.company_id, shops.shop_id)
    shops["name"] = shops.shop_id.map(names)
    hold = [D.cost(snap.costs, k) for k in HOLDING_COSTS]
    tag = D.derived_tag([snap.data_tag] + ([stock_tag] if stock_tag else []))
    r = IV.run(IV.InventoryInput(fc["series"], stock, snap.sales, snap.products, shops, lead_mode,
                                 sum(h[0] for h in hold), cfg["inventory"], tag))
    return ({"items": r.items, "shops": r.shops, "assortment": r.assortment, "transfers": r.transfers},
            {"tag": tag, "stock_tag": stock_tag, "lead_times": "delivery plan" if di else "default (no delivery plan)",
             "holding_cost_items": {k: {"value": h[0], "tag": h[1], "unit": h[2]} for k, h in zip(HOLDING_COSTS, hold)},
             **r.meta})


RUNNERS = {"forecast": run_forecast, "hotspots": run_hotspots, "distribution": run_distribution,
           "targets": run_targets, "routes": run_routes, "inventory": run_inventory}


def _record(company_id, engine, params, inputs, outputs, status, started) -> str:
    cfg, seed = _cfg()
    with get_engine().begin() as c:
        return str(c.execute(text("""insert into engine_runs (id, company_id, engine, code_version, seed, params, inputs,
            outputs, status, started_at, finished_at) values (gen_random_uuid(), :cid, :e, :cv, :seed,
            cast(:p as jsonb), cast(:i as jsonb), cast(:o as jsonb), :s, :t0, now()) returning id"""),
            dict(cid=str(company_id) if company_id else None, e=f"engine.{engine}", cv=code_version(), seed=seed,
                 p=json.dumps(params, default=_json_default), i=json.dumps(inputs, default=_json_default),
                 o=json.dumps(outputs, default=_json_default), s=status, t0=started)).scalar())


def run_engine(company_id, engine: str, params: dict | None = None, snap: D.Snapshot | None = None) -> dict:
    """Run one engine (or `all`) for a company; dependencies without a cached result run first."""
    params = params or {}
    if engine == "all":
        snap = snap or D.load(company_id)
        return {e: run_engine(company_id, e, params.get(e, {}), snap) if e in NO_SALES or not snap.sales.empty
                else {"engine": e, "status": "needs_sales"} for e in ENGINES}
    if engine not in RUNNERS:
        raise ValueError(f"unknown engine {engine}; one of {ENGINES} or all")
    t0 = time.time()
    snap = snap or D.load(company_id)
    t_load = time.time() - t0
    if snap.sales.empty:
        if engine not in NO_SALES:
            raise ValueError(f"{engine} needs sales: upload products, shops and sales first")
        if snap.products.empty:
            from engines import starter as ST
            snap.products = ST.example_products(D.load_yaml("products.yaml")["products"], _cfg()[0]["starter"]["products"])
    for dep in DEPENDS[engine]:
        have = load_result(company_id, dep)
        if have is None or have["summary"].get("basis") == "starter":   # a starter index is not units to plan with
            run_engine(company_id, dep, {}, snap)
        blocked = load_result(company_id, dep)["summary"].get("blocked")
        if blocked:
            raise ValueError(f"{engine} needs {dep}, which is blocked: {blocked}")
    started = datetime.now(timezone.utc)
    inputs = {"fingerprint": snap.fingerprint, "sales_rows": len(snap.sales), "sales_tag": snap.sales_tag,
              "depends_on": {d: (load_result(company_id, d) or {}).get("summary", {}).get("run_id") for d in DEPENDS[engine]}}
    try:
        t1 = time.time()
        tables, summary = RUNNERS[engine](snap, params)
        secs = round(time.time() - t1, 1)
    except Exception as e:
        _record(company_id, engine, params, inputs, {"error": f"{type(e).__name__}: {e}"[:2000]}, "failed", started)
        raise
    summary.update(engine=engine, seconds=secs, load_seconds=round(t_load, 1), fingerprint=snap.fingerprint,
                   finished_at=datetime.now(timezone.utc).isoformat(), code_version=code_version(), params=params)
    out = {k: v for k, v in summary.items() if k not in ("zones",)}
    out["tables"] = {k: len(v) for k, v in tables.items()}
    run_id = _record(company_id, engine, params, inputs, out, "succeeded" if tables else "blocked", started)
    summary["run_id"] = run_id
    save(company_id, engine, tables, summary)
    L.info("%s for %s: %.1f s (load %.1f s)", engine, company_id, secs, t_load)
    return {"engine": engine, "run_id": run_id, "seconds": secs, "load_seconds": round(t_load, 1),
            "tables": out["tables"], "status": "succeeded" if tables else "blocked"}


def job_handler(job) -> dict:
    """jobs.HANDLERS['engine_run']: params {engine, params}."""
    return run_engine(job.company_id, job.params["engine"], job.params.get("params") or {})


def build_roads() -> dict:
    from engines import roads
    cfg = D.load_yaml("engines.yaml")["roads"]
    etl = D.load_yaml("etl.yaml")
    x0, y0, x1, y1 = etl["bbox"]
    p = cfg["bbox_pad_deg"]
    ref = D.reference()
    t0 = datetime.now(timezone.utc)
    out = roads.build([x0 - p, y0 - p, x1 + p, y1 + p], list(cfg["speeds_kmh"]), ref["cells"]["flood_share_2022"].to_dict())
    _record(None, "roads", {"bbox_pad_deg": p}, {"pbf": str(roads.PBF)}, out, "succeeded", t0)
    return out


def company_id(slug_or_id: str) -> str:
    with get_engine().connect() as c:
        cid = c.execute(text("select id from companies where slug = :s or id::text = :s"), {"s": slug_or_id}).scalar()
    if cid is None:
        raise SystemExit(f"company {slug_or_id} not found")
    return str(cid)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("engine", choices=("roads", "all") + ENGINES)
    ap.add_argument("--company", default="demo")
    a = ap.parse_args()
    if a.engine == "roads":
        print(json.dumps(build_roads(), indent=1))
        return
    print(json.dumps(run_engine(company_id(a.company), a.engine), indent=1, default=_json_default))


if __name__ == "__main__":
    main()
