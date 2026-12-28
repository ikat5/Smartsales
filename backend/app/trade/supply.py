"""Who supplies whom, for every map: factory, dealers, shops and the salesman of each shop, from the stored records.

The supplying dealer of a shop is the dealer of its market (shop -> route -> market -> dealer), never the nearest one.
Distances are measured straight, except a leg whose road line an analysis run stored (table `chain` of the distribution
results); every distance says which it is. Only a road is ever drawn on a map (`app/road_lines.py`). Nothing here calls a routing server."""
from __future__ import annotations

import json
import re
from datetime import date, timedelta

import numpy as np
from sqlalchemy import text

from engines.roads import haversine_km

STRAIGHT, ROAD = "straight line", "road"
_LOCAL = ("town_centre", "bazar", "suburb", "university_area", "ghat", "tea_estate")


def _norm(s) -> str:
    return re.sub(r"[\W_]+", " ", str(s or "").lower()).strip()


def place_index(units: list[dict], localities: list[dict]) -> dict[str, list[dict]]:
    """Name -> places with that name, the most exact kind first (a town before its union, the union before its upazila)."""
    rows = [dict(p, rank=0 if p["kind"] in _LOCAL else 3) for p in localities] + \
           [dict(p, rank=2 if p["kind"] == "upazila" else 1) for p in units if p["lon"] is not None]
    out: dict[str, list[dict]] = {}
    for p in sorted(rows, key=lambda p: p["rank"]):
        out.setdefault(_norm(p["name"]), []).append(p)
    return out


def locate_dealer(dealer: dict, index: dict[str, list[dict]], served: list[tuple[float, float]]) -> dict:
    """Where a dealer is, as well as the records tell. The registered place when there is one; else it is not exact:
    the place their address or area names, else the middle of the shops they serve, else nowhere."""
    if dealer.get("lon") is not None:
        return dict(lon=dealer["lon"], lat=dealer["lat"], upazila=None, district=None, location="exact", location_note="The place the company registered.")
    parts = [_norm(x) for field in ("address", "area") for x in re.split(r"[,;\n]", dealer.get(field) or "")]
    for part in filter(None, parts):
        found = index.get(part, [])
        best = [p for p in found if p["rank"] == found[0]["rank"]]
        if len(best) > 1:  # the same name twice: only the one whose upazila is also written
            best = [p for p in best if _norm(p.get("upazila")) in parts and _norm(p.get("upazila")) != part]
        if len(best) == 1:
            p = best[0]
            return dict(lon=p["lon"], lat=p["lat"], upazila=p.get("upazila"), district=p.get("district"), location="approximate",
                        location_note=f"Centre of {p['name']}, from the dealer's address or area. The exact place is not stored.")
    if served:
        lon, lat = np.mean(served, axis=0)
        return dict(lon=float(lon), lat=float(lat), upazila=None, district=None, location="approximate",
                    location_note="Middle of the shops this dealer serves. The address names no place we know.")
    return dict(lon=None, lat=None, upazila=None, district=None, location=None,
                location_note="Not on the map: add a known area (for example the upazila) to this dealer.")


def leg(a: str, b: str, pa, pb, stored: dict) -> dict:
    """One step of a chain: the stored road line when it still joins these two points, else the straight distance and no line."""
    got = stored.get((a, b))
    if got and all(abs(u - v) < 2e-3 for end, p in ((got["path"][0], pa), (got["path"][-1], pb)) for u, v in zip(end, p)):
        return dict(km=round(got["km"], 1), kind=ROAD, path=got["path"])
    return dict(km=round(float(haversine_km(pa[0], pa[1], pb[0], pb[1])), 1), kind=STRAIGHT, path=None)


def pick_salesmen(rows: list[dict], day: date) -> dict[int, list[str]]:
    """market id -> the salesmen assigned there on the assigned day nearest to `day` (a past day wins a tie)."""
    days: dict[int, dict] = {}
    for r in rows:
        days.setdefault(r["market_id"], {}).setdefault(r["day"], []).append(r["name"])
    return {m: sorted(d[min(d, key=lambda x: (abs((x - day).days), x > day))]) for m, d in days.items()}


def build(factory: dict, depots: list[dict], dealers: list[dict], shops: list[dict], salesmen: dict[int, list[str]],
          index: dict, stored: dict) -> dict:
    """The network. `shops` rows carry dealer_id and market_id, or None when no route holds the shop."""
    out_d = []
    for d in dealers:
        mine = [s for s in shops if s["dealer_id"] == d["id"]]
        loc = locate_dealer(d, index, [(s["lon"], s["lat"]) for s in mine])
        f = None if loc["lon"] is None else leg("f", f"d{d['id']}", (factory["lon"], factory["lat"]), (loc["lon"], loc["lat"]), stored)
        out_d.append(dict(d, **loc, shops=len(mine), factory_leg=f))
    at = [d for d in out_d if d["lon"] is not None]
    by_id = {d["id"]: d for d in at}
    near = None
    if at and shops:
        near = haversine_km(np.array([s["lon"] for s in shops])[:, None], np.array([s["lat"] for s in shops])[:, None],
                            np.array([d["lon"] for d in at])[None], np.array([d["lat"] for d in at])[None])
    out_s = []
    for i, s in enumerate(shops):
        d = by_id.get(s["dealer_id"])
        n = None if near is None else int(np.argmin(near[i]))
        out_s.append(dict(s, salesmen=salesmen.get(s["market_id"], []),
                          dealer_leg=d and leg(f"d{d['id']}", f"s{s['id']}", (d["lon"], d["lat"]), (s["lon"], s["lat"]), stored),
                          nearest_dealer_id=None if n is None else at[n]["id"],
                          nearest_dealer_km=None if n is None else round(float(near[i, n]), 1)))
    return dict(factory=factory, depots=depots, dealers=out_d, shops=out_s)


def opportunity(lon: float, lat: float, net: dict, reach_km: float, direct_km: float, around_km: float) -> dict:
    """How a new place could be supplied. `type`:
    dealer_nearby        a dealer within reach already serves at least half of the shops around the place
    dealer_insufficient  a dealer is within reach, but most shops around the place (or all: none is known) have no dealer
    direct_supply        no dealer within reach; the factory or a planned warehouse is close enough
    no_dealer            neither"""
    def nearest(rows):
        rows = [r for r in rows if r["lon"] is not None]
        km = [float(haversine_km(lon, lat, r["lon"], r["lat"])) for r in rows]
        return (None, None) if not rows else (rows[int(np.argmin(km))], round(min(km), 1))

    d, d_km = nearest(net["dealers"])
    src, src_km = nearest([net["factory"], *net["depots"]])
    around = [s for s in net["shops"] if float(haversine_km(lon, lat, s["lon"], s["lat"])) <= around_km]
    served = sum(s["dealer_id"] is not None for s in around)
    close = d is not None and d_km <= reach_km
    covered = close and bool(around) and served * 2 >= len(around)
    kind = "dealer_nearby" if covered else "dealer_insufficient" if close else "direct_supply" if src_km <= direct_km else "no_dealer"
    say = {
        "dealer_nearby": lambda: f"{d['name']} is {d_km} km away and already serves {served} of the {len(around)} shops around here. No new dealer is needed.",
        "dealer_insufficient": lambda: f"{d['name']} is {d_km} km away, but " + (f"only {served} of the {len(around)} shops around here have a dealer. " if around else "none of your shops is here yet. ")
                                       + "Ask this dealer to extend their market before you look for a new one.",
        "direct_supply": lambda: f"No dealer within {reach_km:g} km. {src['name']} is {src_km} km away, close enough to supply this area directly.",
        "no_dealer": lambda: (f"The nearest dealer, {d['name']}, is {d_km} km away (more than {reach_km:g} km)" if d else "No dealer with a known place is recorded")
                             + f", and the nearest factory or warehouse is {src_km} km away. A new dealer could make sense here.",
    }[kind]()
    return dict(type=kind, advice=say, distance_kind=STRAIGHT, shops_around=len(around), shops_served=served, around_km=around_km,
                dealer=d and {k: d.get(k) for k in ("id", "code", "name", "address", "area", "location", "location_note")} | {"km": d_km},
                source=dict(name=src["name"], kind=src["kind"], address=src["address"], km=src_km),
                factory=dict(name=net["factory"]["name"], address=net["factory"]["address"],
                             km=round(float(haversine_km(lon, lat, net["factory"]["lon"], net["factory"]["lat"])), 1)))


# ---------- database ----------
DEALERS_SQL = "select id, code, name, area, address, phone, source_tag, st_x(point) lon, st_y(point) lat from dealers where company_id = :c and removed_at is null order by code"
# A shop on several routes: the route of a market that has a dealer first, then the oldest.
SHOPS_SQL = """select s.id, coalesce(s.name, s.ext_id) as name, s.shop_type, s.source_tag, s.attrs->>'address' as address,
        s.gps_imputed, st_x(s.geom) lon, st_y(s.geom) lat, un.name area, up.name upazila, di.name district, r.route, r.market_id, r.market, r.dealer_id
    from shops s
    left join admin_units un on un.id = s.union_or_ward_id
    left join admin_units up on up.id = s.upazila_id
    left join admin_units di on di.id = coalesce(up.district_id, un.district_id)
    left join lateral (select r.name as route, m.id market_id, m.name as market, m.dealer_id from route_shops rs
                       join routes r on r.id = rs.route_id join markets m on m.id = r.market_id and m.company_id = s.company_id
                       where rs.shop_id = s.id and rs.company_id = s.company_id
                       order by (m.dealer_id is null), r.id limit 1) r on true
    where s.company_id = :c and s.removed_at is null and s.geom is not null order by s.id"""
SALESMEN_SQL = """select a.market_id, a.day, coalesce(s.name, s.ext_id) as name from sr_assignments a join salesmen s on s.id = a.salesman_id
    where a.company_id = :c and a.day between :lo and :hi"""
UNITS_SQL = """select u.name, u.level kind, st_x(u.centroid) lon, st_y(u.centroid) lat, di.name district,
        case when u.level = 'upazila' then u.name else up.name end upazila
    from admin_units u left join admin_units up on up.id = u.upazila_id left join admin_units di on di.id = u.district_id
    where u.level not in ('division', 'district') and u.centroid is not null"""
LOCAL_SQL = """select l.name, l.kind, st_x(l.geom) lon, st_y(l.geom) lat, up.name upazila, di.name district from localities l
    left join admin_units up on up.id = l.upazila_id left join admin_units di on di.id = up.district_id where l.geom is not null"""


_PLACES: dict = {}


def factory_of(profile: dict) -> dict:
    """The company's factory city (the company profile; else the default of config/engines.yaml)."""
    from engines.data import load_yaml
    dc = load_yaml("engines.yaml")["distribution"]
    own = profile.get("factory_city")
    city = own or dc["default_factory_city"]
    lon, lat = dc["factory_cities"][city]
    return dict(name=f"Factory, {city}", kind="factory", address=city, lon=lon, lat=lat, location="approximate",
                location_note=f"Centre of {city}. " + ("The exact address is not stored." if own else
                              "Your company profile has no factory city, so the default is used: set it in the company profile."))


def stored_chain(company_id) -> tuple[dict, list[dict]]:
    """(road lines by (from, to), planned warehouses) of the last distribution run; empty before the first run."""
    from engines.run import load_result

    try:
        r = load_result(company_id, "distribution", ("sites", "chain")) or {}
    except FileNotFoundError:  # results from before the chain was stored
        r = load_result(company_id, "distribution", ("sites",)) or {}
    chain, sites = r.get("chain"), r.get("sites")
    paths = {} if chain is None else {(r.a, r.b): dict(km=float(r.km), path=json.loads(r.path) if isinstance(r.path, str) else [list(p) for p in r.path])
                                      for r in chain.itertuples()}
    depots = [] if sites is None else [dict(name=f"Planned warehouse, {s.name_}", kind="planned_warehouse", address=f"{s.name_}, {s.district}", lon=float(s.lon),
                                            lat=float(s.lat), location="approximate", location_note="Suggested by the distribution analysis. It does not exist yet.")
                                       for s in sites.rename(columns={"name": "name_"}).itertuples()]
    return paths, depots


def load(conn, company_id, day: date) -> dict:
    """The company's network. Every query is limited to this company."""
    p = {"c": company_id}

    def rows(sql, **more):
        return [dict(r) for r in conn.execute(text(sql), p | more).mappings()]
    profile = conn.execute(text("select profile from companies where id = :c"), p).scalar() or {}
    dealers = rows(DEALERS_SQL)
    stored, depots = stored_chain(company_id)
    if dealers and not _PLACES:  # reference data: the same for every company until the next ETL run
        _PLACES.update(place_index(rows(UNITS_SQL), rows(LOCAL_SQL)))
    index = _PLACES if dealers else {}
    salesmen = pick_salesmen(rows(SALESMEN_SQL, lo=day - timedelta(days=30), hi=day + timedelta(days=30)), day)
    return build(factory_of(profile), depots, dealers, rows(SHOPS_SQL), salesmen, index, stored)


def road_pairs(net: dict, routes: list[list[int]], inside) -> list[tuple[str, str, tuple, tuple]]:
    """Every leg the maps draw: factory -> dealer, dealer -> shop, dealer -> first shop and shop -> next shop of each route.
    `inside(lon, lat)` keeps points beyond the road graph out: they would snap to its edge."""
    at = {"f": (net["factory"]["lon"], net["factory"]["lat"])} | {f"d{d['id']}": (d["lon"], d["lat"]) for d in net["dealers"] if d["lon"] is not None} \
        | {f"s{s['id']}": (s["lon"], s["lat"]) for s in net["shops"]}
    dealer = {s["id"]: f"d{s['dealer_id']}" for s in net["shops"] if s["dealer_id"] is not None}
    pairs = [("f", k) for k in at if k[0] == "d"] + [(d, f"s{s}") for s, d in dealer.items()]
    for r in routes:
        pairs += [(f"s{a}", f"s{b}") for a, b in zip(r, r[1:])]
    return [(a, b, at[a], at[b]) for a, b in dict.fromkeys(pairs) if a in at and b in at and inside(*at[a]) and inside(*at[b])]
