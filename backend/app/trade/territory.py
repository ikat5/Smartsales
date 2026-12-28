"""Which dealer serves which part of the country. The company decides and publishes; the server only suggests.

Three different things: a territory (here) says which dealer owns a market; the dealer's day plan (day_plan_store.py) says which salesman visits
which shops on a day; the order of the stops is a suggestion of the route code. Publishing changes only `markets.dealer_id`: orders, dues and
plans that exist stay with the dealer who has them."""
import json
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from fastapi import HTTPException
from sqlalchemy import text

from app.erp_config import get_erp_config
from app.field.checkin import distance_m
from app.trade.change_log import log_change
from app.trade.holidays import PLACE

KINDS = ("market", "area", "upazila", "district")


# ---------- pure ----------
@dataclass(frozen=True)
class Rules:
    keep_km: float
    load_weight: float
    reach_km: float
    detour: float


def suggest(markets: list[dict], dealers: list[dict], r: Rules) -> list[dict]:
    """One dealer for each market, with the reason. `markets`: id, lon, lat, shops, dealer_id, inside (the dealer whose published area holds it).
    The nearest dealer is only the start: a published area and the dealer who has the market now go first, and a dealer with many shops counts as farther."""
    homes = {d["id"]: (d["lon"], d["lat"]) for d in dealers if d["active"] and d["lon"] is not None}
    active = {d["id"] for d in dealers if d["active"]}
    usual = max(sum(m["shops"] for m in markets) / max(len(homes), 1), 1)
    load, out = dict.fromkeys(homes, 0), {}

    def km(m, d):
        return distance_m((m["lon"], m["lat"]), homes[d]) / 1000 * r.detour

    def put(m, dealer, why, way=None):
        out[m["id"]] = {"market_id": m["id"], "dealer_id": dealer, "why": why, "km": None if way is None else round(way, 1), "changes": dealer != m["dealer_id"]}
        if dealer in load:
            load[dealer] += m["shops"]
    rest = []
    for m in sorted(markets, key=lambda m: m["id"]):
        far = {d: km(m, d) for d in homes} if m["lon"] is not None else {}
        if m["inside"] in active:
            put(m, m["inside"], "area", far.get(m["inside"]))
        elif not far:
            put(m, m["dealer_id"] if m["dealer_id"] in active else None, "no_place")
        elif min(far.values()) > r.reach_km and m["dealer_id"] not in active:
            put(m, None, "far", min(far.values()))
        else:
            rest.append((m, far))
    for m, far in sorted(rest, key=lambda x: (min(x[1].values()), x[0]["id"])):  # the clear ones first
        near = min(far, key=lambda d: (far[d], d))
        cost = {d: f * (1 + r.load_weight * max(load[d] / usual - 1, 0)) for d, f in far.items()}
        best, has = min(cost, key=lambda d: (cost[d], d)), m["dealer_id"]
        if has in active and (has not in cost or cost[has] - cost[best] <= r.keep_km or far[best] > r.reach_km):
            put(m, has, "keep", far.get(has))
        elif far[best] > r.reach_km:
            put(m, None, "far", far[near])
        else:
            put(m, best, "near" if best == near else "balance", far[best])
    return [out[k] for k in sorted(out)]


# ---------- database ----------
def _lock(conn, cid) -> None:
    conn.execute(text("select pg_advisory_xact_lock(hashtext(:k))"), {"k": f"territory:{cid}"})


INSERT = text("""insert into dealer_territories (company_id, dealer_id, kind, market_id, unit_id, boundary, name, from_day, origin, reason, published_at, published_by, applied_at, source_tag)
    values (:c, :d, :k, :m, :u, st_geomfromtext(cast(:b as text), 4326), :n, :f, :o, :why, :at, :by, :done, :t) returning id""")


def _inside(conn, cid, row) -> list[int]:
    """The markets in an area that was given as a whole."""
    return list(conn.execute(text(f"""select k.id from markets k where k.company_id = :c and st_covers((select coalesce(t.boundary, u.geom) from dealer_territories t
        left join admin_units u on u.id = t.unit_id where t.id = :i), {PLACE}) order by k.id"""), {"c": cid, "i": row["id"]}).scalars())


def record(conn, cid, market_ids: list[int], dealer_id: int | None, day: date, at: datetime, user_id, origin: str, reason: str | None, tag: str) -> list[str]:
    """These markets belong to this dealer from today: closes the old rows and writes new ones. Returns the markets that changed."""
    p = {"c": cid, "ids": market_ids, "d": dealer_id, "day": day}
    changed = conn.execute(text("""select k.id, k.name, k.dealer_id from markets k where k.company_id = :c and k.id = any(:ids) and (k.dealer_id is distinct from cast(:d as int)
        or not exists (select 1 from dealer_territories t where t.market_id = k.id and t.applied_at is not null and t.to_day is null)) order by k.id for update"""), p).all()
    ids = [r.id for r in changed]
    conn.execute(text("""update dealer_territories set to_day = greatest(from_day, cast(:day as date) - 1) where company_id = :c and kind = 'market' and market_id = any(:ids)
        and applied_at is not null and to_day is null"""), p | {"ids": ids})
    for r in changed:
        conn.execute(INSERT, dict(c=cid, d=dealer_id, k="market", m=r.id, u=None, b=None, n=r.name, f=day, o=origin, why=reason, at=at, by=user_id, done=at, t=tag))
    conn.execute(text("update markets set dealer_id = cast(:d as int) where company_id = :c and id = any(:ids)"), p | {"ids": ids})
    return [r.name for r in changed if r.dealer_id != dealer_id]


def apply_due(conn, cid, day: date, at: datetime) -> None:
    """Take over the areas whose day has come. No night job: whoever opens a page first does it, and a second time changes nothing."""
    due = "from dealer_territories where company_id = :c and applied_at is null and to_day is null and from_day <= :day"
    if not conn.execute(text(f"select 1 {due} limit 1"), {"c": cid, "day": day}).scalar():
        return
    _lock(conn, cid)
    # a market named by itself goes last, so it wins over the area around it that starts on the same day
    for r in conn.execute(text(f"select * {due} order by from_day, kind = 'market', id for update"), {"c": cid, "day": day}).mappings().all():
        if r["dealer_id"] and not conn.execute(text("select active from dealers where id = :d"), {"d": r["dealer_id"]}).scalar():
            conn.execute(text("update dealer_territories set to_day = from_day - 1 where id = :i"), {"i": r["id"]})
            log_change(conn, cid, at, None, "territory_skipped", r["name"], None, {"dealer": r["dealer_id"]}, "The dealer is not active.", r["source_tag"])
            continue
        if r["kind"] == "market":
            conn.execute(text("""update dealer_territories set to_day = greatest(from_day, cast(:f as date) - 1) where company_id = :c and kind = 'market' and market_id = :m and applied_at is not null and to_day is null"""),
                         {"c": cid, "m": r["market_id"], "f": r["from_day"]})
            conn.execute(text("update markets set dealer_id = cast(:d as int) where id = :m and company_id = :c"), {"d": r["dealer_id"], "m": r["market_id"], "c": cid})
        else:
            if r["unit_id"]:
                conn.execute(text("""update dealer_territories set to_day = greatest(from_day, cast(:f as date) - 1) where company_id = :c and unit_id = :u and applied_at is not null and to_day is null"""),
                             {"c": cid, "u": r["unit_id"], "f": r["from_day"]})
            record(conn, cid, _inside(conn, cid, r), r["dealer_id"], r["from_day"], at, r["published_by"], r["origin"], r["reason"], r["source_tag"])
        conn.execute(text("update dealer_territories set applied_at = :at where id = :i"), {"at": at, "i": r["id"]})


def _wkt(points: list[tuple[float, float]]) -> str:
    ring = [*points, points[0]] if points[0] != points[-1] else points
    return "POLYGON((" + ",".join(f"{x:.6f} {y:.6f}" for x, y in ring) + "))"


def publish(conn, cid, items: list[dict], from_day: date, origin: str, reason: str | None, today: date, at: datetime, user_id, tag: str) -> int:
    """The company's decision. `items`: kind, dealer_id (none: nobody), market_id | unit_id | boundary, name."""
    if from_day < today:
        raise HTTPException(422, "The areas can change today or later. The past stays as it was.")
    _lock(conn, cid)
    names = dict(conn.execute(text("select id, name from dealers where company_id = :c and active"), {"c": cid}).all())
    markets = dict(conn.execute(text("select id, name from markets where company_id = :c"), {"c": cid}).all())
    units = {r.id: r for r in conn.execute(text("select id, name, level from admin_units where id = any(:i)"), {"i": [x["unit_id"] for x in items if x["unit_id"]]})}
    seen = set()
    for x in items:
        kind, dealer = x["kind"], x["dealer_id"]
        if dealer is not None and dealer not in names:
            raise HTTPException(422, "Pick an active dealer from your list.")
        wkt, name = None, x["name"]
        if kind == "market":
            name = markets.get(x["market_id"])
        elif kind == "area":
            wkt = _wkt(x["boundary"]) if len(set(x["boundary"] or [])) >= 3 else None
            if not name or wkt is None or not conn.execute(text("select st_isvalid(st_geomfromtext(:w, 4326))"), {"w": wkt}).scalar():
                raise HTTPException(422, "Draw an area with at least three corners that does not cross itself, and give it a name.")
        else:
            u = units.get(x["unit_id"])
            name = u.name if u and u.level == kind else None
        key = (kind, x["market_id"], x["unit_id"], wkt)
        if name is None or key in seen:
            raise HTTPException(422, "Pick markets, upazilas or districts from the list, each one once.")
        seen.add(key)
        if kind != "area":  # a newer decision for the same day replaces the one that waits
            conn.execute(text("""update dealer_territories set to_day = from_day - 1 where company_id = :c and applied_at is null and to_day is null and from_day = :f
                and market_id is not distinct from cast(:m as int) and unit_id is not distinct from cast(:u as text) and kind = :k"""), {"c": cid, "f": from_day, "m": x["market_id"], "u": x["unit_id"], "k": kind})
        conn.execute(INSERT, dict(c=cid, d=dealer, k=kind, m=x["market_id"] if kind == "market" else None, u=x["unit_id"] if kind in ("upazila", "district") else None, b=wkt, n=name[:200],
                                  f=from_day, o=origin, why=reason, at=at, by=user_id, done=None, t=tag))
        log_change(conn, cid, at, user_id, "territory_published", name, None, {"dealer": names.get(dealer), "from": from_day, "kind": kind}, reason, tag)
    apply_due(conn, cid, today, at)
    return len(items)


def end(conn, cid, row_id: int, reason: str, today: date, at: datetime, user_id) -> None:
    """Withdraw a decision whose day has not come, or end an area. The markets of an ended area keep their dealer until the company moves them."""
    _lock(conn, cid)
    r = conn.execute(text("select * from dealer_territories where id = :i and company_id = :c and to_day is null for update"), {"i": row_id, "c": cid}).mappings().first()
    if r is None:
        raise HTTPException(404, "This area is not open.")
    if r["applied_at"] is not None and r["kind"] == "market":
        raise HTTPException(409, "Give the market to another dealer, or to nobody, instead.")
    conn.execute(text("update dealer_territories set to_day = :d where id = :i"),
                 {"i": row_id, "d": max(r["from_day"], today - timedelta(days=1)) if r["applied_at"] else r["from_day"] - timedelta(days=1)})
    log_change(conn, cid, at, user_id, "territory_ended", r["name"], {"dealer": r["dealer_id"], "from": r["from_day"]}, None, reason, r["source_tag"])


def _dealers(conn, cid) -> list[dict]:
    return [dict(r) for r in conn.execute(text("select id, code, name, area, active, st_x(point) lon, st_y(point) lat from dealers where company_id = :c and removed_at is null order by name, id"), {"c": cid}).mappings()]


def _markets(conn, cid, dealer_id: int | None = None) -> list[dict]:
    return [dict(r) for r in conn.execute(text(f"""select k.id, k.name, k.dealer_id, st_x(p.at) lon, st_y(p.at) lat,
            (select count(distinct rs.shop_id) from routes r join route_shops rs on rs.route_id = r.id where r.market_id = k.id) shops, u.name upazila, u.id upazila_id, i.name district, i.id district_id,
            (select t.dealer_id from dealer_territories t left join admin_units a on a.id = t.unit_id where t.company_id = k.company_id and t.kind <> 'market' and t.applied_at is not null and t.to_day is null
               and st_covers(coalesce(t.boundary, a.geom), p.at) order by t.from_day desc, t.id desc limit 1) inside
        from markets k cross join lateral (select {PLACE} at) p
        left join lateral (select id, name from admin_units where level = 'upazila' and st_covers(geom, p.at) limit 1) u on true
        left join lateral (select id, name from admin_units where level = 'district' and st_covers(geom, p.at) limit 1) i on true
        where k.company_id = :c and (cast(:d as int) is null or k.dealer_id = :d) order by k.name, k.id"""), {"c": cid, "d": dealer_id}).mappings()]


ROWS = """select t.id, t.dealer_id, d.name dealer, t.kind, t.market_id, t.unit_id, t.name, t.from_day, t.to_day, t.origin, t.reason, t.published_at, coalesce(u.email, u.phone) published_by, t.applied_at is not null applied,
    st_asgeojson(t.boundary)::json boundary from dealer_territories t left join dealers d on d.id = t.dealer_id left join users u on u.id = t.published_by where t.company_id = :c"""


# the drawn border, or the border of the upazila or district; 0.001 degrees is about 100 m, enough for the whole map
AREA_SHAPE = "(select st_asgeojson(coalesce(t.boundary, st_simplifypreservetopology(a.geom, 0.001)), 5) from (select 1) one left join admin_units a on a.id = t.unit_id)"


def _middle(markets: list[dict]) -> dict | None:
    """The middle of a dealer's markets: where to look for a dealer whose place nobody registered. Never used as the place itself."""
    known = [m for m in markets if m["lon"] is not None]
    return {k: sum(m[k] for m in known) / len(known) for k in ("lon", "lat")} if known else None


def overview(conn, cid) -> dict:
    """The map of the company: dealers, markets, areas that count now, decisions that wait, and the last 200 changes."""
    p = {"c": cid}
    markets = _markets(conn, cid)
    fences = dict(conn.execute(text("select id, st_asgeojson(fence, 6)::json from markets where company_id = :c and fence is not null"), p).all())
    dealers = [d | {"near": None if d["lon"] is not None else _middle([m for m in markets if m["dealer_id"] == d["id"]])} for d in _dealers(conn, cid)]
    return {"dealers": dealers, "markets": [m | {"fence": fences.get(m["id"])} for m in markets],
            "areas": [dict(r) for r in conn.execute(text(ROWS.replace("st_asgeojson(t.boundary)", AREA_SHAPE) + " and t.kind <> 'market' and t.applied_at is not null and t.to_day is null order by t.name, t.id"), p).mappings()],
            "waiting": [dict(r) for r in conn.execute(text(ROWS + " and t.applied_at is null and t.to_day is null order by t.from_day, t.id"), p).mappings()],
            "history": [dict(r) for r in conn.execute(text(ROWS + " order by t.published_at desc, t.id desc limit 200"), p).mappings()]}


def suggestion(conn, cid) -> dict:
    cfg = get_erp_config()
    dealers, markets = _dealers(conn, cid), _markets(conn, cid)
    return {"rows": suggest(markets, dealers, Rules(**cfg["territory_rules"].value, detour=float(cfg["road_detour"].value))),
            "without_place": [d["name"] for d in dealers if d["active"] and d["lon"] is None]}


def of_dealer(conn, cid, dealer_id: int) -> dict:
    p = {"c": cid, "d": dealer_id}
    me = conn.execute(text("select name, active, st_x(point) lon, st_y(point) lat from dealers where id = :d and company_id = :c"), p).mappings().one()
    shops: dict[int, list] = {}
    for r in conn.execute(text("""select distinct on (s.id) k.id market, s.id, coalesce(s.name, s.ext_id) as name, s.phone, st_x(s.geom) lon, st_y(s.geom) lat from markets k join routes r on r.market_id = k.id
            join route_shops rs on rs.route_id = r.id join shops s on s.id = rs.shop_id where k.company_id = :c and k.dealer_id = :d and s.closed is null order by s.id, r.id"""), p).mappings():
        shops.setdefault(r["market"], []).append({k: r[k] for k in ("id", "name", "phone", "lon", "lat")})
    since = dict(conn.execute(text("select market_id, from_day from dealer_territories where company_id = :c and dealer_id = :d and kind = 'market' and applied_at is not null and to_day is null"), p).all())
    show = ("id", "kind", "name", "from_day", "to_day", "applied", "boundary")
    return {"dealer": dict(me), "markets": [{k: m[k] for k in ("id", "name", "lon", "lat", "upazila", "district")} | {"since": since.get(m["id"]), "shops": shops.get(m["id"], [])} for m in _markets(conn, cid, dealer_id)],
            "areas": [{k: r[k] for k in show} for r in conn.execute(text(ROWS + " and t.dealer_id = :d and t.to_day is null and (t.kind <> 'market' or t.applied_at is null) order by t.from_day, t.id"), p).mappings()]}


def register(conn, cid, dealer_id: int, lon: float | None, lat: float | None, active: bool, at: datetime, user_id) -> None:
    """Where the dealer's business is, and if it works with the company."""
    old = conn.execute(text("select name, active, st_x(point) lon, st_y(point) lat from dealers where id = :d and company_id = :c for update"), {"d": dealer_id, "c": cid}).mappings().first()
    if old is None:
        raise HTTPException(404, "Dealer not found.")
    if old["active"] and not active and (n := conn.execute(text("select count(*) from markets where dealer_id = :d"), {"d": dealer_id}).scalar()):
        raise HTTPException(409, f"{old['name']} still has {n} markets. Give them to another dealer first.")
    conn.execute(text("update dealers set active = :a, point = case when cast(:x as float) is null then null else st_setsrid(st_point(:x, :y), 4326) end where id = :d"), {"a": active, "x": lon, "y": lat, "d": dealer_id})
    log_change(conn, cid, at, user_id, "dealer_registered", old["name"], json.loads(json.dumps(dict(old))), {"active": active, "lon": lon, "lat": lat})
