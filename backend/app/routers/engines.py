"""Engine endpoints (Phase 4). Results are precomputed and cached per company; runs are jobs (202 + job id).

Tenancy: every route gets its company only from the `company` / `writable_company` dependencies, and reads only
that company's result folder. Every response carries source tags (`tag`, per-line `tag`).
"""
from __future__ import annotations

import io
import json
from datetime import date
from typing import Literal

import h3
import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field
from sqlalchemy import text

from app import jobs
from app.clock import today
from app.db import get_engine
from app.erp_config import get_erp_config
from app.road_lines import roads_through
from app.routers.costs import _costs
from app.security import CompanyCtx, Principal, company, current_user, writable_company
from app.trade import supply
from engines.run import ENGINES, load_result

router = APIRouter(prefix="/engines", tags=["engines"])
bench = APIRouter(tags=["engines"])
Engine = Literal[ENGINES]


def _maybe_json(v):
    if isinstance(v, str) and v[:1] in "[{":
        try:
            return json.loads(v)
        except ValueError:  # text that only starts with a bracket
            return v
    return v


def _records(df: pd.DataFrame) -> list[dict]:
    """JSON-safe rows: NaN -> null, JSON-text columns back to lists/dicts, timestamps -> ISO dates."""
    df = df.copy()
    for c in df.columns:
        if pd.api.types.is_datetime64_any_dtype(df[c]):
            df[c] = df[c].dt.strftime("%Y-%m-%d")
        elif (df[c].dtype == object or pd.api.types.is_string_dtype(df[c])) and \
                df[c].map(lambda v: isinstance(v, str) and v[:1] in "[{").any():
            df[c] = df[c].map(_maybe_json)
    df = df.astype(object).where(df.notna(), None)
    return df.to_dict("records")


def _need(c: CompanyCtx, engine: str, tables: tuple[str, ...] = ()) -> dict:
    try:
        r = load_result(c.id, engine, tables)
    except FileNotFoundError:  # results saved by an older engine version lack a table: same as no results
        raise HTTPException(404, f"The {engine} results are from an older version. Run the analysis again.")
    if r is None:
        raise HTTPException(404, f"No {engine} results yet for this company. Run POST /engines/{engine}/run.")
    if r["summary"].get("blocked"):
        raise HTTPException(409, r["summary"]["blocked"])
    return r


class RunIn(BaseModel):
    params: dict = Field(default_factory=dict, description="hotspots: {weights: {category: {feature: w}}, "
                                                           "sales_basis: recent|forecast}")


@router.post("/{engine}/run", status_code=202)
def run(engine: Engine | Literal["all"], body: RunIn | None = None, c: CompanyCtx = Depends(writable_company)):
    with get_engine().begin() as conn:
        job_id = jobs.enqueue(conn, c.id, "engine_run", {"engine": engine, "params": (body.params if body else {})})
    return {"job_id": job_id, "engine": engine, "status": "queued"}


@router.get("")
def status(c: CompanyCtx = Depends(company)):
    """Which engines have cached results for this company."""
    out = {}
    for e in ENGINES:
        r = load_result(c.id, e)
        s = r["summary"] if r else None
        out[e] = None if s is None else {k: s.get(k) for k in ("run_id", "finished_at", "seconds", "tag", "blocked",
                                                               "code_version", "fingerprint")}
    return out


@router.get("/runs")
def runs(c: CompanyCtx = Depends(company), limit: int = Query(50, le=200)):
    with get_engine().connect() as conn:
        rows = conn.execute(text("""select id, engine, code_version, seed, params, inputs, status, started_at,
            finished_at from engine_runs where company_id = :cid and engine like 'engine.%'
            order by started_at desc limit :n"""), {"cid": c.id, "n": limit}).mappings().all()
    return [{**r, "id": str(r["id"])} for r in rows]


@router.get("/products")
def analysed_products(c: CompanyCtx = Depends(company)):
    """Products to choose from on the result pages: the company's own, else the examples of a run without any."""
    with get_engine().connect() as conn:
        own = conn.execute(text("select id, name from products where company_id = :cid order by sku"),
                           {"cid": c.id}).mappings().all()
    if own:
        return [dict(r) for r in own]
    r = load_result(c.id, "hotspots")
    return [{"id": p["product_id"], "name": p["name"]} for p in (r["summary"].get("products") or [])] if r else []


# ---------- forecast ----------
@router.get("/forecast")
def forecast(c: CompanyCtx = Depends(company),
             level: Literal["union_or_ward", "upazila", "district", "zone", "division"] = "division",
             unit_id: str | None = None, product_id: int = Query(0, description="0 = all products (units and BDT)")):
    r = _need(c, "forecast", ("agg", "drivers"))
    a = r["agg"]
    a = a[(a.level == level) & (a.product_id == product_id)]
    if unit_id is None:
        if a.unit_id.nunique() > 1:
            raise HTTPException(400, f"Pass unit_id for level {level}.")
        unit_id = a.unit_id.iloc[0] if len(a) else None
    a = a[a.unit_id == unit_id].sort_values(["kind", "week_start"])
    if a.empty:
        raise HTTPException(404, "No forecast for this unit and product.")
    d = r["drivers"]
    lvl, did = (level, unit_id) if level in ("district", "division") else ("district", None)
    if did is None:  # below district: show the district's drivers
        from app.routers.geo import district_of
        did = district_of(unit_id)
    d = d[(d.level == lvl) & (d.unit_id == did) & (d.product_id == product_id)] if len(d) else d
    s = r["summary"]
    starter = s.get("basis") == "starter"
    return {"tag": s["tag"], "basis": s.get("basis", "sales"), "level": level, "unit_id": unit_id, "product_id": product_id,
            "weeks": s.get("weeks"), "rows": _records(a), "drivers": _records(d.sort_values("rank")) if len(d) else [],
            "drivers_level": {"level": lvl, "unit_id": did},
            "accuracy": {k: s["metrics"].get(k) for k in ("series", "upazila_product_week", "division_product_week",
                                                          "sparse_model", "backtest_weeks")},
            "vs_simulator_truth": s.get("vs_simulator_truth"), "notes": {
                "intervals": s["metrics"].get("interval_method"), "future_promotions": s["metrics"].get("future_promotions"),
                "units": "index per week, 100 = the average week of the year; no units or BDT without sales" if starter
                else "units per week; value_p50 in BDT at price to retailer"}}


@router.get("/forecast/metrics")
def forecast_metrics(c: CompanyCtx = Depends(company)):
    r = _need(c, "forecast", ("backtest",))
    s = r["summary"]
    return {"tag": s["tag"], "metrics": s["metrics"], "vs_simulator_truth": s.get("vs_simulator_truth"),
            "backtest_by_product_week": _records(r["backtest"])}


@router.get("/forecast/shops/{shop_id}")
def forecast_shop(shop_id: int, c: CompanyCtx = Depends(company)):
    r = _need(c, "forecast", ("series",))
    s = r["series"]
    s = s[s.shop_id == shop_id]
    if s.empty:
        raise HTTPException(404, "No forecast for this shop.")
    return {"tag": r["summary"]["tag"], "rows": _records(s)}


# ---------- hotspots ----------
def _features(c: CompanyCtx) -> pd.DataFrame:
    """Standardised features per cell of the last run; empty for results saved before they were stored."""
    try:
        return load_result(c.id, "hotspots", ("features",))["features"].set_index("h3")
    except FileNotFoundError:
        return pd.DataFrame()


def contributions(z, weights: dict[str, float], labels: dict[str, str]) -> list[dict]:
    """What each feature adds to a place's score: weight x standardised value / sum of weights, the engine's own formula."""
    tot = sum(abs(w) for w in weights.values()) or 1.0
    out = [dict(key=k, label=labels.get(k, k), value=round(float(w * z[k] / tot), 3)) for k, w in weights.items() if w and k in z]
    return sorted(out, key=lambda x: -x["value"])


def intelligence(prof: dict, weights: dict[str, float], hotspots: list[dict], starter: bool) -> dict:
    """The features that really make the score of this product's category, the biggest weight first."""
    tot = sum(abs(w) for w in weights.values()) or 1.0
    info, per = prof.get("feature_info", {}), {}
    for t in hotspots:
        for x in t.get("contributions", []):
            per.setdefault(x["key"], []).append(x["value"])
    feats = [dict(key=k, label=prof["features"].get(k, k), weight=w, share_pct=round(100 * abs(w) / tot, 1), direction="more" if w > 0 else "less",
                  in_top_places=round(sum(per[k]) / len(per[k]), 3) if per.get(k) else None, **info.get(k, {"why": None, "source": None, "tag": "estimated"}))
             for k, w in sorted(weights.items(), key=lambda i: -abs(i[1])) if w]
    return dict(features=feats, sales_used=not starter,
                method="Potential = the sum of weight x how far the area is above or below the average area, ranked from 0 to 100. "
                       "The weights are our team's assumptions for this product category; they are not learned by a model.")


@router.get("/hotspots")
def hotspots(product_id: int, c: CompanyCtx = Depends(company),
             layer: Literal["cell", "union_or_ward", "upazila"] = "cell", day: date = Depends(today)):
    """Map layer (cells as columns: h3, potential, sales_pct, combined, gi, opportunity, wholesale_outlier),
    top 20 hotspots, top 10 opportunities, clusters and the weights used."""
    from engines.data import load_yaml
    r = _need(c, "hotspots", ("cells", "units", "top", "clusters"))
    if layer == "cell":
        m = r["cells"][r["cells"].product_id == product_id]
        m = m[(m.potential > 0) | (m.sales_value > 0)]
        cols = ["h3", "potential", "sales_value", "sales_pct", "combined", "gi", "opportunity", "wholesale_outlier"]
        layer_out = {k: m[k].tolist() for k in cols}
    else:
        m = r["units"][(r["units"].product_id == product_id) & (r["units"].level == layer)]
        layer_out = _records(m)
    top = r["top"][r["top"].product_id == product_id]
    s = r["summary"]
    starter = s.get("basis") == "starter"
    cl = r["clusters"]
    prof = load_yaml("hotspot_profiles.yaml")
    cat = s.get("product_category", {}).get(str(product_id))
    cat = cat if cat in prof["profiles"] else "default"
    weights = s["weights"].get(cat, prof["profiles"][cat])
    z = _features(c)
    rows = {k: _records(top[top.kind == k]) for k in ("hotspot", "opportunity")}
    locations = _records(_need(c, "hotspots", ("locations",))["locations"]) if starter else []
    cfg = get_erp_config()
    with get_engine().connect() as conn:
        net = supply.load(conn, c.id, day)
    for t in [*rows["hotspot"], *rows["opportunity"], *locations]:
        t["supply"] = supply.opportunity(t["lon"], t["lat"], net, *(float(cfg[k].value) for k in ("dealer_reach_km", "direct_supply_km", "opportunity_around_km")))
        if t.get("h3") in z.index:
            t["contributions"] = contributions(z.loc[t["h3"]], weights, prof["features"])
    return {"intelligence": intelligence(prof, weights, rows["hotspot"], starter), "tag_potential": s["tag_potential"], "tag_sales": s["tag_sales"], "sales_basis": s["sales_basis"],
            "finished_at": s.get("finished_at"), "layer": layer, "data": layer_out, "basis": s.get("basis", "sales"),
            "locations": locations,
            "hotspots": rows["hotspot"], "opportunities": rows["opportunity"],
            "clusters": _records(cl[cl.product_id == product_id]) if len(cl) else [],
            "category": cat, "weights": weights,
            "default_weights": prof["profiles"][cat], "feature_labels": prof["features"],
            "pack_mix_source": s["pack_mix_source"]}


class WeightsIn(BaseModel):
    product_id: int
    weights: dict[str, float] = Field(description="feature -> weight, as in hotspot_profiles.yaml (negative = less "
                                                  "is better)")


@router.post("/hotspots/preview")
def hotspots_preview(body: WeightsIn, c: CompanyCtx = Depends(company)):
    """Potential with edited weights, computed now and not saved. Gi*, clusters and the top lists need a run."""
    from engines.hotspots import potential_score
    r = _need(c, "hotspots", ("features",))
    z = r["features"]
    unknown = sorted(set(body.weights) - set(z.columns) - {"h3", "populated"})
    if unknown:
        raise HTTPException(422, f"Unknown features: {unknown}")
    pot = potential_score(z, z.populated.values, body.weights)
    keep = z.populated.values
    return {"tag": "estimated", "product_id": body.product_id, "weights": body.weights,
            "h3": z.h3[keep].tolist(), "potential": [round(float(x), 1) for x in pot[keep]],
            "note": "Preview of potential only. Run hotspots to recompute hot spots, clusters and the top lists."}


# ---------- distribution ----------
def _product_share(c: CompanyCtx, product_id: int) -> pd.DataFrame:
    """Per upazila: the product's forecast units a day and its share of all units there (P50, forecast weeks)."""
    fa = _need(c, "forecast", ("agg",))["agg"]
    fa = fa[(fa.kind == "forecast") & (fa.level == "upazila") & (fa.product_id != 0)]
    wk = fa.week_start.nunique() or 1
    allp = fa.groupby("unit_id").p50.sum()
    one = fa[fa.product_id == product_id].groupby("unit_id").p50.sum()
    return pd.DataFrame({"units_day": one / (7 * wk), "share": one / allp.reindex(one.index)}).fillna(0)


def _with_paths(c: CompanyCtx, places: pd.DataFrame) -> list[dict]:
    """Place rows with the road line from their warehouse; None when there is none (results before 2026-12-18)."""
    rows = _records(places)
    try:
        r = load_result(c.id, "distribution", ("links",))
    except FileNotFoundError:
        r = None
    want = {(p["site_id"], p["place_id"]) for p in rows}
    line = {} if r is None else {(s, p): v for s, p, v in r["links"].itertuples(index=False) if (s, p) in want}
    return [dict(p, path=_maybe_json(line.get((p["site_id"], p["place_id"])))) for p in rows]


def _site_roads(factory: dict, sites: pd.DataFrame) -> list[dict]:
    """The warehouses, each with the road from the factory (empty without a road)."""
    rows = _records(sites)
    lines = roads_through([[(factory["lon"], factory["lat"]), (s["lon"], s["lat"])] for s in rows])
    return [s | {"path": line} for s, line in zip(rows, lines)]


@router.get("/distribution")
def distribution(c: CompanyCtx = Depends(company), product_id: int = Query(0, description="0 = all products")):
    r = _need(c, "distribution", ("places", "sites", "lines", "sensitivity"))
    s = r["summary"]
    if "places_input" not in s:  # results from the zone model (before 2026-12-15): ask for a rerun
        raise HTTPException(404, "Distribution results are from an older version. Run the analysis again.")
    product = None
    if product_id:
        # The network is shared by all products; one product's part is its volume share of each place's cost.
        pl = r["places"].set_index("place_id")
        p = _product_share(c, product_id).reindex(pl.index).fillna(0)
        cost = pl.monthly_bdt * p.share
        units_month = p.units_day * 30.4
        rows = pd.DataFrame({"place_id": pl.index, "units_day": p.units_day.round(2), "share": p.share.round(4),
                             "monthly_bdt": cost.round(0),
                             "bdt_per_unit": (cost / units_month.where(units_month > 0)).round(2)})
        tot_units, tot_cost = float(p.units_day.sum()), float(cost.sum())
        product = {"product_id": product_id, "units_day": round(tot_units, 1), "monthly_bdt": round(tot_cost),
                   "share_of_units": round(tot_units / max(float(s["totals"]["units_day"]), 1e-9), 4),
                   "bdt_per_unit": round(tot_cost / (tot_units * 30.4), 2) if tot_units else None,
                   "places_selling": int((p.units_day > 0).sum()), "places": _records(rows),
                   "method": "Warehouses and vans are shared by all products. This product's cost in each place is "
                             "the place's monthly cost × the product's share of the units forecast there."}
    return {"tag": s["tag"], "plan": s["plan"], "totals": s["totals"], "savings": s["savings"], "banner": s["banner"],
            "factory": s["factory"], "distance_source": s["distance_source"], "places": _with_paths(c, r["places"]),
            "sites": _site_roads(s["factory"], r["sites"]), "lines": _records(r["lines"]), "sensitivity": _records(r["sensitivity"]),
            "unserved": s.get("unserved", []), "simplifications": s["simplifications"], "product": product}


class WhatIf(BaseModel):
    units_per_day: float | None = Field(None, ge=300, le=35000)
    fuel_price_factor: float = Field(1.0, gt=0, le=5, description="1.0 = today's fuel price")
    interest_rate_pct: float | None = Field(None, ge=0, le=40)


@router.post("/distribution/what-if")
def what_if(body: WhatIf, c: CompanyCtx = Depends(company)):
    """Sensitivity: volume, fuel price and interest rate, re-solved now on the cached places and distances."""
    import numpy as np
    from engines import distribution as DI
    from engines.data import load_yaml
    r = _need(c, "distribution")
    s = r["summary"]
    if "places_input" not in s:
        raise HTTPException(404, "Distribution results are from an older version. Run the analysis again.")
    places = [DI.Place(**p) for p in s["places_input"]]
    if body.units_per_day:
        places = DI.scale(places, body.units_per_day / sum(p.units_day_p50 for p in places))
    with get_engine().connect() as conn:
        costs = {x["key"]: x for x in _costs(conn, c.id)}
        profile = conn.execute(text("select profile from companies where id = :id"), {"id": c.id}).scalar() or {}
    cfg = load_yaml("engines.yaml")["distribution"]
    plan, pr, sr, _, tot, _ = DI.evaluate(places, np.array(s["km"]), costs, cfg, dict(profile, _data_tag=s["tag"]),
                                          body.fuel_price_factor, body.interest_rate_pct)
    return {"tag": s["tag"], "inputs": body.model_dump(), "plan": plan.__dict__, "totals": tot,
            "places": _with_paths(c, pr), "sites": _site_roads(s["factory"], sr)}


# ---------- targets ----------
def _tiers() -> list[dict]:
    """Plain-language meaning of the shop tiers, from the same settings the targets engine uses."""
    from engines.data import load_yaml
    t = load_yaml("engines.yaml")["targets"]
    a, b = t["tier_value_share"]["A"], t["tier_value_share"]["B"]
    v = t["visits_per_month"]
    return [{"tier": "A", "name": "Key shop", "visits_per_month": v["A"],
             "rule": f"The biggest shops: together they make the first {a:.0%} of your sales value.",
             "action": f"A salesman visits every week ({v['A']} times a month)."},
            {"tier": "B", "name": "Regular shop", "visits_per_month": v["B"],
             "rule": f"Middle shops: the next {b:.0%} of your sales value.",
             "action": f"A salesman visits every two weeks ({v['B']} times a month)."},
            {"tier": "C", "name": "Small shop", "visits_per_month": v["C"],
             "rule": f"The many small shops that make the last {1 - a - b:.0%} of sales value, or have no sales yet.",
             "action": "No salesman visit: they buy from a wholesaler."}]


@router.get("/targets")
def targets(c: CompanyCtx = Depends(company), zone: str | None = None, territory_id: str | None = None,
            page: int = Query(1, ge=1), page_size: int = Query(100, ge=1, le=5000),
            product_id: int = Query(0, description="0 = all products; else each shop's target for this product")):
    r = _need(c, "targets", ("shops", "headcount", "territories", "series"))
    sh = r["shops"]
    product = None
    if product_id:
        se = r["series"][r["series"].product_id == product_id].set_index("shop_id")
        sh = sh[sh.shop_id.isin(se.index[se.target_units > 0])]
        sh = sh.assign(target_units=sh.shop_id.map(se.target_units), target_value=sh.shop_id.map(se.target_value),
                       recent_units_month=sh.shop_id.map(se.recent_month))
        product = {"product_id": product_id, "shops": len(sh), "target_units_month": round(float(sh.target_units.sum())),
                   "target_value_month": round(float(sh.target_value.sum())),
                   "by_territory": {str(k): round(float(v)) for k, v in
                                    sh.groupby(sh.territory_id.fillna("wholesaler")).target_value.sum().items()}}
    if zone:
        sh = sh[sh.zone == zone]
    if territory_id:
        sh = sh[sh.territory_id == territory_id]
    sh = sh.sort_values("target_value", ascending=False)
    s = r["summary"]
    keys = ("tier_counts", "salesmen", "supervisors", "field_cost_month_bdt", "revenue_month_bdt",
            "field_cost_pct_of_revenue", "allocation_status", "territory", "kpi_source", "travel_times")
    return {"tag": s["tag"], "summary": {k: s.get(k) for k in keys},
            "headcount": _records(r["headcount"]), "territories": _records(r["territories"]),
            "shops": {"items": _records(sh.iloc[(page - 1) * page_size: page * page_size]), "total": len(sh),
                      "page": page, "page_size": page_size},
            "product": product, "tiers": _tiers(),
            "units":{"target_units": "units per month", "target_value": "BDT per month at price to retailer"}}


class NewShop(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    shop_type: str | None = None


@router.post("/targets/new-shop")
def new_shop(body: NewShop, c: CompanyCtx = Depends(company)):
    """Target for a shop not yet served: 10 nearest similar shops x hotspot factor, ramped over 3 months."""
    from engines import targets as TG
    from engines.data import load_yaml
    r = _need(c, "targets", ("shops", "series"))
    hs = _need(c, "hotspots", ("cells",))
    cell = h3.latlng_to_cell(body.lat, body.lon, 8)
    if not (hs["cells"].h3 == cell).any():  # the hotspot grid covers every H3 cell of the division
        raise HTTPException(422, "This point is outside Sylhet Division (check lat/lon order).")
    out = TG.new_shop(body.lat, body.lon, body.shop_type, r["shops"], r["series"],
                      hs["cells"][["h3", "product_id", "potential"]], cell, load_yaml("engines.yaml")["targets"])
    return {"tag": "estimated", "h3": cell, "units": "units per month by product_id", **out}


@router.get("/targets/export.csv", response_class=PlainTextResponse)
def export_csv(c: CompanyCtx = Depends(company)):
    """Territories, beats and shop targets for the company's SFA (one row per shop)."""
    r = _need(c, "targets", ("shops", "territories"))
    sh = r["shops"]
    rt = load_result(c.id, "routes", ("beats",))
    beats = (rt["beats"].assign(b=lambda d: "W" + d.week.astype(str) + "D" + d.day.astype(str))
             .groupby("shop_id").b.agg(";".join)) if rt else pd.Series(dtype=str)
    names = r["territories"].set_index("territory_id").name if len(r["territories"]) else pd.Series(dtype=str)
    sug = sh.suggested_lines.map(lambda v: ";".join(x["sku"] for x in (json.loads(v) if isinstance(v, str) else v or [])))
    out = pd.DataFrame({"shop_id": sh.shop_id, "tier": sh.tier, "zone": sh.zone, "territory_id": sh.territory_id,
                        "territory_name": sh.territory_id.map(names), "visits_per_month": sh.visits_per_month,
                        "beat_days": sh.shop_id.map(beats), "target_units_month": sh.target_units.round(1),
                        "target_value_bdt_month": sh.target_value.round(0), "suggested_skus": sug,
                        "source_tag": r["summary"]["tag"]})
    buf = io.StringIO()
    out.to_csv(buf, index=False)
    return PlainTextResponse(buf.getvalue(), media_type="text/csv",
                             headers={"Content-Disposition": 'attachment; filename="sfa_export.csv"'})


# ---------- routes ----------
def _shop_places(cid, shops: pd.DataFrame, ids) -> pd.DataFrame:
    """Name and area (union or ward, upazila) of the given shops, indexed by shop_id."""
    from engines.data import reference
    ids = sorted({int(i) for i in ids if pd.notna(i)} & set(shops.index))
    with get_engine().connect() as conn:
        names = dict(conn.execute(text("""select id, coalesce(name, ext_id) from shops
                                          where id = any(:ids) and (company_id = :cid or company_id is null)"""),
                                  {"ids": ids, "cid": cid}).all())
    unit = reference()["units"].set_index("id").name
    s = shops.loc[ids]
    area = [", ".join(dict.fromkeys(unit.get(u, u) for u in pair if pd.notna(u)))
            for pair in zip(s.union_or_ward_id, s.upazila_id)]
    return pd.DataFrame({"shop_name": [names.get(i, f"Shop {i}") for i in ids], "area": area}, index=ids, dtype=object)


def _with_areas(cid, ro: pd.DataFrame, lg: pd.DataFrame) -> pd.DataFrame:
    """Each day's visited areas in visit order: unions/wards and upazilas (names from the admin units)."""
    from engines.data import reference
    shops = load_result(cid, "targets", ("shops",))
    if shops is None or not len(ro):
        return ro
    sh = shops["shops"].set_index("shop_id")
    name = reference()["units"].set_index("id").name
    opt = lg[lg.kind == "optimised"] if "kind" in lg else lg
    out = {}
    for key, g in opt.sort_values("seq").groupby(["territory_id", "week", "day"]):
        ids = g.shop_id.map(sh.union_or_ward_id).dropna()
        ups = g.shop_id.map(sh.upazila_id).dropna()
        out[key] = (list(dict.fromkeys(name.get(i, i) for i in ids)), list(dict.fromkeys(name.get(i, i) for i in ups)))
    keys = list(zip(ro.territory_id, ro.week, ro.day))
    return ro.assign(areas=[out.get(k, ([], []))[0] for k in keys], upazilas=[out.get(k, ([], []))[1] for k in keys])



@router.get("/routes")
def routes(c: CompanyCtx = Depends(company), territory_id: str | None = None, week: int | None = None,
           day: int | None = None, network: Literal["normal", "monsoon"] = "normal",
           product_id: int = Query(0, description="0 = all products; else mark each stop's target for this product")):
    """Day summaries; with territory_id, week and day also the stops in both orders (before = baseline)."""
    r = _need(c, "routes", ("routes", "legs"))
    tg = load_result(c.id, "targets", ("territories",))
    ro = r["routes"][r["routes"].network == network]
    lg = r["legs"][r["legs"].network == network]
    for col, v in (("territory_id", territory_id), ("week", week), ("day", day)):
        if v is not None:
            ro, lg = ro[ro[col] == v], lg[lg[col] == v]
    s = r["summary"]
    ro = _with_areas(c.id, ro, lg)
    one = None not in (territory_id, week, day)
    day_out = None
    if one:
        if not len(ro):
            raise HTTPException(404, "No route for this salesman, week and day.")
        if "kind" not in lg:  # results from before baseline legs were stored
            lg = lg.assign(kind="optimised")
        d0 = ro.dropped.iloc[0]
        dropped = [int(x) for x in (json.loads(d0) if isinstance(d0, str) else d0)]
        shops = load_result(c.id, "targets", ("shops",))["shops"].set_index("shop_id")
        t = tg["territories"].set_index("territory_id").loc[territory_id] if tg else None
        try:
            pa = load_result(c.id, "routes", ("paths",))["paths"]
            key = ["territory_id", "network", "week", "day", "kind", "seq"]
            lg = lg.merge(pa[(pa.territory_id == territory_id) & (pa.network == network) & (pa.week == week) &
                             (pa.day == day)][key + ["path"]], on=key, how="left")
        except FileNotFoundError:  # results from before road lines were stored (2026-12-18): the map joins the stops
            pass
        after = lg[lg.kind == "optimised"].sort_values("seq")
        if product_id:  # a route visits shops, not products: show what each stop should take of this product
            se = load_result(c.id, "targets", ("series",))["series"]
            se = se[se.product_id == product_id].set_index("shop_id").target_units
            after = after.assign(product_units_month=after.shop_id.map(se).fillna(0).round(1))
        pl = _shop_places(c.id, shops, [*after.shop_id, *dropped])
        after = after.assign(shop_name=after.shop_id.map(pl.shop_name), area=after.shop_id.map(pl.area))
        day_out = {"base": None if t is None else {"lon": float(t.base_lon), "lat": float(t.base_lat)},
                   "after": _records(after),
                   "before": _records(lg[lg.kind == "baseline"].sort_values("seq")),
                   "dropped": [{"shop_id": d, **pl.loc[d].to_dict(), "lon": float(shops.lon[d]), "lat": float(shops.lat[d]),
                                "tier": shops.tier[d], "value_week": float(shops.recent_value_week[d])}
                               for d in dropped if d in shops.index]}
    terr = [] if not tg else _records(tg["territories"][["territory_id", "zone", "name", "shops"]])
    return {"tag": s["tag"], "baseline": s["baseline"], "cost_tags": s["cost_tags"], "network": network,
            "finished_at": s.get("finished_at"), "travel_times": s.get("travel_times", {}).get(network, ["graph"]),
            "totals": s.get("totals"), "territories": terr,
            "routes": _records(ro), "day": day_out,
            "note": None if one else "Pass territory_id, week and day for the stop-by-stop route."}


# ---------- benchmark (6.7) ----------
@bench.get("/benchmarks")
def benchmarks(_: Principal = Depends(current_user)):
    """Public retail benchmarks: method checks on public data, never Sylhet sales."""
    with get_engine().connect() as conn:
        rows = conn.execute(text("""select id, name, dataset, metric, value, baseline_value, details, source_tag,
            created_at from benchmarks order by created_at desc""")).mappings().all()
    return {"label": "public retail benchmark, not Sylhet data", "items": [dict(r) for r in rows]}


# ---------- inventory (shop stock, stock-out risk, overstock, product range) ----------
INV_TABLES = ("items", "shops", "assortment", "transfers")
NEED = ("out_of_stock", "at_risk", "reorder")
TOO_MUCH = ("overstock", "slow")
InvStatus = Literal["out_of_stock", "at_risk", "reorder", "ok", "overstock", "slow", "no_stock_count", "not_needed"]
INV_UNITS = {"on_hand": "units", "forecast_week": "units per week", "min": "units", "max": "units",
             "reorder_point": "units", "replenish": "units", "replenish_value": "BDT at price to retailer",
             "excess_value": "BDT at cost", "holding_cost_month": "BDT per month", "stockout_risk": "probability 0-1",
             "cover_weeks": "weeks of forecast sales", "lead_days": "days", "review_days": "days"}


def _inv(c: CompanyCtx) -> dict:
    from engines.data import reference
    r = _need(c, "inventory", INV_TABLES)
    up = reference()["units"].set_index("id").name
    for t in ("items", "shops"):
        r[t]["upazila"] = r[t].upazila_id.map(up)
    return r


def _page(df: pd.DataFrame, page: int, page_size: int) -> dict:
    return {"items": _records(df.iloc[(page - 1) * page_size: page * page_size]), "total": len(df), "page": page,
            "page_size": page_size}


def _inv_filter(df, shop_id=None, product_id=None, q=None):
    if shop_id is not None:
        df = df[df.shop_id == shop_id]
    if product_id is not None:
        df = df[df.product_id == product_id]
    if q:
        hay = (df.get("shop_name", pd.Series("", index=df.index)).fillna("") + " " + df.sku.fillna("") + " " +
               df["product"].fillna("")).str.lower()
        df = df[hay.str.contains(q.lower(), regex=False)]
    return df


def _transfer_rows(r) -> pd.DataFrame:
    t = r["transfers"]
    if not len(t):
        return t
    names = r["shops"].set_index("shop_id").name
    sku = r["items"].drop_duplicates("product_id").set_index("product_id").sku
    return t.assign(from_name=t.from_shop.map(names), to_name=t.to_shop.map(names), sku=t.product_id.map(sku))


@router.get("/inventory")
def inventory(c: CompanyCtx = Depends(company), assortment: Literal["expand", "reduce", "swap", "keep"] | None = None,
              q: str | None = None, sort: Literal["urgent", "excess", "replenish"] = "urgent",
              page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=1000)):
    """Summary and one row per shop: lines out of stock or at risk, excess stock, range advice."""
    r = _inv(c)
    sh = r["shops"]
    if assortment:
        sh = sh[sh.assortment == assortment]
    if q:
        sh = sh[sh.name.fillna("").str.lower().str.contains(q.lower(), regex=False)]
    key = {"urgent": ["out_of_stock", "at_risk"], "excess": ["excess_value"], "replenish": ["replenish_value"]}[sort]
    sh = sh.sort_values(key, ascending=False)
    s = r["summary"]
    keys = ("as_of", "last_sales_week", "stock_count_week", "shops", "shops_with_stock", "items", "stock_status",
            "totals", "holding_pct_year", "holding_cost_items", "lead_times", "stock_tag", "finished_at")
    return {"tag": s["tag"], "summary": {k: s.get(k) for k in keys}, "shops": _page(sh, page, page_size),
            "units": INV_UNITS}


@router.get("/inventory/items")
def inventory_items(c: CompanyCtx = Depends(company), shop_id: int | None = None, product_id: int | None = None,
                    status: list[InvStatus] | None = Query(None), q: str | None = None,
                    page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=5000)):
    """Shop x product rows: recommended min, reorder point and max, stock, action and the reasons (`why`)."""
    r = _inv(c)
    it = _inv_filter(r["items"], shop_id, product_id, q)
    if status:
        it = it[it.status.isin(status)]
    order = {"out_of_stock": 0, "at_risk": 1, "reorder": 2, "overstock": 3, "slow": 4, "no_stock_count": 5, "ok": 6,
             "not_needed": 7}
    it = it.assign(_o=it.status.map(order)).sort_values(["_o", "stockout_risk", "excess_value"],
                                                        ascending=[True, False, False]).drop(columns="_o")
    return {"tag": r["summary"]["tag"], **_page(it, page, page_size), "units": INV_UNITS}


@router.get("/inventory/stockout-risk")
def inventory_stockout(c: CompanyCtx = Depends(company), shop_id: int | None = None, product_id: int | None = None,
                       min_risk: float = Query(0.0, ge=0, le=1), q: str | None = None,
                       page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=5000)):
    """Lines that need stock: out of stock, at risk or at the reorder point; highest risk and soonest date first."""
    r = _inv(c)
    it = _inv_filter(r["items"], shop_id, product_id, q)
    it = it[it.status.isin(NEED) & (it.stockout_risk.fillna(0) >= min_risk)]
    it = it.sort_values(["stockout_risk", "days_left"], ascending=[False, True])
    return {"tag": r["summary"]["tag"], **_page(it, page, page_size), "units": INV_UNITS}


@router.get("/inventory/overstock")
def inventory_overstock(c: CompanyCtx = Depends(company), shop_id: int | None = None, product_id: int | None = None,
                        q: str | None = None, page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=5000)):
    """Lines holding too much (or lines that stopped selling), largest excess value first, and suggested moves."""
    r = _inv(c)
    it = _inv_filter(r["items"], shop_id, product_id, q)
    it = it[it.status.isin(TOO_MUCH)].sort_values("excess_value", ascending=False)
    t = _transfer_rows(r)
    if shop_id is not None and len(t):
        t = t[(t.from_shop == shop_id) | (t.to_shop == shop_id)]
    return {"tag": r["summary"]["tag"], **_page(it, page, page_size), "transfers": _records(t), "units": INV_UNITS}


@router.get("/inventory/assortment")
def inventory_assortment(c: CompanyCtx = Depends(company), shop_id: int | None = None,
                         change: Literal["add", "remove"] | None = None, q: str | None = None,
                         page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=5000)):
    """Products to add (carried by similar shops, with expected demand) or to drop (stopped selling), with reasons."""
    r = _inv(c)
    a = _inv_filter(r["assortment"], shop_id, None, q)
    if change:
        a = a[a.change == change]
    a = a.sort_values(["change", "expected_value_month"], ascending=[True, False])
    return {"tag": r["summary"]["tag"], **_page(a, page, page_size),
            "units": {"expected_week": "units per week", "expected_value_month": "BDT per month at price to retailer",
                      "start_qty": "units"}}


@router.get("/inventory/shops/{shop_id}")
def inventory_shop(shop_id: int, c: CompanyCtx = Depends(company)):
    """One shop: its summary, every product line, range changes and stock moves in or out."""
    r = _inv(c)
    sh = r["shops"][r["shops"].shop_id == shop_id]
    if sh.empty:
        raise HTTPException(404, "No inventory results for this shop.")
    t = _transfer_rows(r)
    if len(t):
        t = t[(t.from_shop == shop_id) | (t.to_shop == shop_id)]
    return {"tag": r["summary"]["tag"], "shop": _records(sh)[0],
            "items": _records(r["items"][r["items"].shop_id == shop_id]),
            "assortment": _records(r["assortment"][r["assortment"].shop_id == shop_id]),
            "transfers": _records(t), "units": INV_UNITS}


@router.get("/inventory/export.csv", response_class=PlainTextResponse)
def inventory_export(c: CompanyCtx = Depends(company)):
    """Order list per shop and product: stock levels, order quantity and action (one row per line)."""
    r = _inv(c)
    cols = ["shop_id", "shop_name", "upazila", "tier", "sku", "product", "status", "on_hand", "on_order", "min",
            "reorder_point", "max", "replenish", "stockout_risk", "stockout_date", "excess", "excess_value",
            "holding_cost_month", "action", "tag"]
    buf = io.StringIO()
    r["items"][cols].to_csv(buf, index=False)
    return PlainTextResponse(buf.getvalue(), media_type="text/csv",
                             headers={"Content-Disposition": 'attachment; filename="shop_stock_plan.csv"'})
