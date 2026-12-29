"""Database side of shop sign-ups. Every query takes the company from the token (or the site's own company at sign-up)."""
import json
import secrets
from datetime import date, datetime, timedelta

import h3
from fastapi import HTTPException, UploadFile
from sqlalchemy import text

from app import blobs
from app.alerts import write_alert
from app.erp_config import get_erp_config
from app.field.checkin import distance_m
from app.field.store import refresh_auto_fence
from app.security import CompanyCtx
from app.shops.rules import MAX_PHOTO_BYTES, duplicate_signs, image_type, next_status, phone_tail
from app.trade.change_log import log_change

APP_SQL = """select a.id, a.user_id, a.shop_id, a.shop_name, a.owner_name, a.phone, a.address, a.shop_type,
    st_x(a.point) lon, st_y(a.point) lat, a.accuracy_m, a.location_source, a.located_at, a.market_id, a.dealer_id, a.salesman_id,
    a.due_day, a.status, a.photos, a.created_at, a.source_tag, a.claim_shop_id, (select coalesce(z.name, z.ext_id) from shops z where z.id = a.claim_shop_id) claim_shop, k.name market, d.name dealer, (select u2.last_login_at from users u2 where u2.id = a.user_id) last_login_at,
    (select max(o.order_day) from orders o where o.company_id = a.company_id and o.shop_id = a.shop_id and o.status <> 'cancelled') last_order_day, m.name salesman, u.name area
    from shop_applications a left join markets k on k.id = a.market_id left join dealers d on d.id = a.dealer_id
    left join salesmen m on m.id = a.salesman_id left join admin_units u on u.id = a.union_or_ward_id
    where a.company_id = :c"""


def step(status: str, action: str) -> str:
    try:
        return next_status(status, action)
    except ValueError as e:
        raise HTTPException(409, str(e)) from e


def locate(conn, lon: float, lat: float) -> dict:
    """Area ids of a point; 422 outside the area the public data covers, as `shops` cannot store it."""
    r = conn.execute(text("""select id, upazila_id from admin_units where is_base_unit
                             and st_intersects(geom, st_setsrid(st_point(:x, :y), 4326)) limit 1"""), {"x": lon, "y": lat}).first()
    if r is None:
        raise HTTPException(422, "The shop's place is outside our sales area. Move the pin on the map to the shop.")
    return {"unit": r.id, "upazila": r.upazila_id, "h3": h3.latlng_to_cell(lat, lon, 8)}


def nearest_market(conn, cid, lon: float, lat: float) -> tuple[int | None, int | None]:
    """(market, dealer) that serves this place: the nearest market with a dealer, within the dealer's reach."""
    r = conn.execute(text("""
        select m.id, m.dealer_id, st_distance(coalesce(m.fence, m.start_point)::geography,
                                              st_setsrid(st_point(:x, :y), 4326)::geography) / 1000 km
        from markets m where m.company_id = :c and m.dealer_id is not null and coalesce(m.fence, m.start_point) is not null
        order by km, m.id limit 1"""), {"c": cid, "x": lon, "y": lat}).first()
    reach = float(get_erp_config()["dealer_reach_km"].value)
    if r is not None and r.km <= reach:
        return r.id, r.dealer_id
    return None, _nearest_dealer(conn, cid, lon, lat, reach)


def _nearest_dealer(conn, cid, lon: float, lat: float, reach: float) -> int | None:
    """No market is near or none has a place on the map yet: the dealer whose office is near, else the only dealer of the company.
    Without this a new shop waits where no dealer can see it."""
    rows = conn.execute(text("""select id, st_distance(point::geography, st_setsrid(st_point(:x, :y), 4326)::geography) / 1000 km from dealers
        where company_id = :c and removed_at is null order by km nulls last, id"""), {"c": cid, "x": lon, "y": lat}).all()
    if rows and rows[0].km is not None and rows[0].km <= reach:
        return rows[0].id
    return rows[0].id if len(rows) == 1 else None


def send_waiting(conn, cid, at: datetime) -> None:
    """Requests no dealer sees: look again, as a dealer or a market may have a place on the map by now. Runs when somebody opens the list."""
    for a in conn.execute(text("""select id, st_x(point) lon, st_y(point) lat, source_tag from shop_applications where company_id = :c and dealer_id is null and status = 'pending'
            order by id limit 100 for update skip locked"""), {"c": cid}).mappings().all():
        market, dealer = nearest_market(conn, cid, a["lon"], a["lat"])
        if dealer is not None:
            conn.execute(text("update shop_applications set market_id = :m, dealer_id = :d where id = :a"), {"m": market, "d": dealer, "a": a["id"]})
            add_event(conn, cid, a["id"], "routed", at, None, "system", a["source_tag"], detail={"market_id": market, "dealer_id": dealer})


def add_event(conn, cid, app_id: int, kind: str, at: datetime, actor, role: str, tag: str, reason: str | None = None, detail=None) -> None:
    conn.execute(text("""insert into shop_application_events (company_id, application_id, ts, kind, actor_id, actor_role, reason, detail,
                         source_tag) values (:c, :a, :ts, :k, :u, :r, :why, cast(:d as jsonb), :tag)"""),
                 dict(c=cid, a=app_id, ts=at, k=kind, u=actor, r=role, why=reason, d=json.dumps(detail or {}), tag=tag))


def get_app(conn, cid, where: str, lock: bool = False, **p) -> dict:
    """One request; `where` is a condition written in this code, never input."""
    r = conn.execute(text(f"{APP_SQL} and {where}" + (" for update of a" if lock else "")), {"c": cid, **p}).mappings().first()
    if r is None:
        raise HTTPException(404, "Shop request not found.")
    return dict(r)


def reviewed_app(conn, c: CompanyCtx, app_id: int, lock: bool = False) -> dict:
    """A request this reviewer may see: management all of them, a dealer only those sent to it."""
    a = get_app(conn, c.id, "a.id = :a", lock, a=app_id)
    if c.principal.role == "dealer" and a["dealer_id"] != c.principal.dealer_id:
        raise HTTPException(404, "Shop request not found.")
    return a


def events(conn, cid, app_id: int) -> list[dict]:
    return [dict(r) for r in conn.execute(text("""select ts, kind, actor_role, reason, detail from shop_application_events
        where company_id = :c and application_id = :a order by id"""), {"c": cid, "a": app_id}).mappings()]


def visits(conn, cid, app_id: int) -> list[dict]:
    return [dict(r) for r in conn.execute(text("""select v.id, v.visited_at, st_x(v.point) lon, st_y(v.point) lat, v.accuracy_m,
        v.distance_m, v.checklist, v.note, v.photos, v.source_tag, m.name salesman from shop_verifications v
        left join salesmen m on m.id = v.salesman_id where v.company_id = :c and v.application_id = :a order by v.id"""),
                                                 {"c": cid, "a": app_id}).mappings()]


def duplicates(conn, cid, a: dict) -> list[dict]:
    """Shops and open requests that may be this shop. Only shown to the reviewer, never merged."""
    radius = float(get_erp_config()["duplicate_radius_m"].value)
    rows = conn.execute(text("""
        with o as (
            select 'shop' kind, id, name, owner_name, phone, geom from shops where company_id = :c and removed_at is null and id is distinct from :shop
            union all select 'request', id, shop_name, owner_name, phone, point from shop_applications
            where company_id = :c and id <> :a and status not in ('approved', 'rejected')),
        far as (select o.*, st_distance(geom::geography, st_setsrid(st_point(:x, :y), 4326)::geography) m from o)
        select kind, id, name, owner_name, phone, m from far
        where m <= :r or right(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), 10) = :phone"""),
                        dict(x=a["lon"], y=a["lat"], c=cid, shop=a["shop_id"], a=a["id"], phone=phone_tail(a["phone"]), r=radius)).mappings()
    out = []
    for r in rows:
        signs = duplicate_signs(a["shop_name"], a["phone"], r["name"], r["phone"], r["m"], radius)
        if signs:
            out.append({"kind": r["kind"], "id": r["id"], "name": r["name"], "owner_name": r["owner_name"],
                        "distance_m": None if r["m"] is None else round(r["m"]), "signs": signs})
    return out


# ---------- photos ----------
def read_photo(f: UploadFile) -> tuple[bytes, str]:
    data = f.file.read(MAX_PHOTO_BYTES + 1)
    if len(data) > MAX_PHOTO_BYTES:
        raise HTTPException(422, "The photo is larger than 2 MB. Take a smaller one.")
    kind = image_type(data)
    if kind is None:
        raise HTTPException(422, "Send a JPEG, PNG or WebP photo.")
    return data, kind


def photo_key(cid, app_id: int, pid: str) -> str:
    return f"shopfiles/{cid}/{app_id}/{pid}"


def save_photo(conn, cid, app_id: int, data: bytes, kind: str) -> dict:
    pid = secrets.token_hex(8)
    blobs.put(conn, photo_key(cid, app_id, pid), data)
    return {"id": pid, "type": kind}


def load_photo(conn, cid, app_id: int, photos: list[dict], pid: str) -> tuple[bytes, str]:
    meta = next((p for p in photos if p["id"] == pid), None)
    data = blobs.get(conn, photo_key(cid, app_id, pid)) if meta else None
    if data is None:
        raise HTTPException(404, "Photo not found.")
    return bytes(data), meta["type"]


# ---------- steps ----------
def _place_params(conn, cid, body, at: datetime) -> dict:
    market, dealer = nearest_market(conn, cid, body.lon, body.lat)
    return dict(shop=body.shop_name, owner=body.owner_name, address=body.address, type=body.shop_type, x=body.lon, y=body.lat,
                acc=body.accuracy_m, src=body.location_source, at=at, m=market, d=dealer, **locate(conn, body.lon, body.lat))


def create_application(conn, cid, user_id, body, at: datetime, tag: str, actor=None, role: str = "shop") -> int:
    p = _place_params(conn, cid, body, at)
    app_id = conn.execute(text("""insert into shop_applications (company_id, user_id, shop_name, owner_name, phone, address, shop_type,
        point, accuracy_m, location_source, located_at, union_or_ward_id, upazila_id, h3, market_id, dealer_id, source_tag)
        values (:c, :u, :shop, :owner, :phone, :address, :type, st_setsrid(st_point(:x, :y), 4326), :acc, :src, :at, :unit, :upazila, :h3,
        :m, :d, :tag) returning id"""), dict(c=cid, u=user_id, phone=body.phone, tag=tag, **p)).scalar()
    add_event(conn, cid, app_id, "submitted", at, actor or user_id, role, tag, detail={"market_id": p["m"], "dealer_id": p["d"]})
    write_alert(conn, cid, "shop_request", ts=at, source_tag=tag, market_id=p["m"], detail={"shop": body.shop_name})
    return app_id


def resubmit(conn, c: CompanyCtx, body, at: datetime) -> None:
    a = get_app(conn, c.id, "a.user_id = :u", True, u=c.principal.user_id)
    to = step(a["status"], "resubmitted")
    conn.execute(text("""update shop_applications set shop_name = :shop, owner_name = :owner, address = :address, shop_type = :type,
        point = st_setsrid(st_point(:x, :y), 4326), accuracy_m = :acc, location_source = :src, located_at = :at, union_or_ward_id = :unit,
        upazila_id = :upazila, h3 = :h3, market_id = :m, dealer_id = :d, salesman_id = null, due_day = null, claim_shop_id = null, status = :st
        where id = :a"""), dict(st=to, a=a["id"], **_place_params(conn, c.id, body, at)))
    before = {k: a[k] for k in ("shop_name", "owner_name", "address", "shop_type", "lon", "lat")}
    add_event(conn, c.id, a["id"], "resubmitted", at, c.principal.user_id, "shop", a["source_tag"], body.message, {"before": before})


# ---------- the shop is in the company's list already ----------
def _serves(conn, cid, shop_id: int):
    """(market, dealer) of a shop on the routes."""
    r = conn.execute(text("""select r.market_id, k.dealer_id from route_shops rs join routes r on r.id = rs.route_id join markets k on k.id = r.market_id
        where rs.company_id = :c and rs.shop_id = :s order by k.dealer_id is null, r.id limit 1"""), {"c": cid, "s": shop_id}).first()
    return (r.market_id, r.dealer_id) if r else (None, None)


def claimable(conn, c: CompanyCtx) -> list[dict]:
    """Shops near the owner's own pin. Only names and distances: who the owner is, is for the dealer to find out."""
    a = get_app(conn, c.id, "a.user_id = :u", u=c.principal.user_id)
    rows = conn.execute(text("""select id, coalesce(name, ext_id) as name, st_distance(geom::geography, st_setsrid(st_point(:x, :y), 4326)::geography) m from shops
        where company_id = :c and closed is null and st_dwithin(geom::geography, st_setsrid(st_point(:x, :y), 4326)::geography, :r) order by m, id limit 20"""),
                        {"c": c.id, "x": a["lon"], "y": a["lat"], "r": float(get_erp_config()["claim_radius_m"].value)}).mappings()
    return [{"id": r["id"], "name": r["name"], "distance_m": round(r["m"])} for r in rows]


def claim(conn, c: CompanyCtx, shop_id: int | None, note: str | None, at: datetime) -> None:
    """The owner says: this shop is mine. The dealer who serves the shop must find out; nothing is given before."""
    a = get_app(conn, c.id, "a.user_id = :u", True, u=c.principal.user_id)
    to = step(a["status"], "claimed")
    if shop_id is None:
        market, dealer = nearest_market(conn, c.id, a["lon"], a["lat"])
    else:
        if shop_id not in {s["id"] for s in claimable(conn, c)}:
            raise HTTPException(422, "Pick a shop from the list. If yours is not there, correct the place on the map first.")
        market, dealer = _serves(conn, c.id, shop_id)
        market, dealer = (market, dealer) if dealer else (a["market_id"], a["dealer_id"])
    conn.execute(text("""update shop_applications set claim_shop_id = :s, market_id = :m, dealer_id = :d, salesman_id = null, due_day = null, status = :st where id = :a"""),
                 {"s": shop_id, "m": market, "d": dealer, "st": to, "a": a["id"]})
    add_event(conn, c.id, a["id"], "claimed" if shop_id else "claim_dropped", at, c.principal.user_id, "shop", a["source_tag"], note, {"shop_id": shop_id, "dealer_id": dealer})


def claim_facts(conn, cid, a: dict) -> dict | None:
    """What the dealer needs to check a claim. A matching number is a hint, not a proof."""
    if a["claim_shop_id"] is None:
        return None
    s = conn.execute(text("""select id, coalesce(name, ext_id) as name, owner_name, phone, attrs->>'address' address, st_distance(geom::geography, st_setsrid(st_point(:x, :y), 4326)::geography) m
        from shops where id = :s and company_id = :c"""), {"s": a["claim_shop_id"], "c": cid, "x": a["lon"], "y": a["lat"]}).mappings().one()
    return {**{k: s[k] for k in ("id", "name", "owner_name", "phone", "address")}, "distance_m": None if s["m"] is None else round(s["m"]),
            "same_phone": bool(phone_tail(a["phone"])) and phone_tail(a["phone"]) == phone_tail(s["phone"]),
            "has_account": bool(conn.execute(text("select 1 from users where company_id = :c and shop_id = :s limit 1"), {"c": cid, "s": s["id"]}).scalar()),
            "rivals": [dict(r) for r in conn.execute(text("""select id, owner_name, phone, created_at from shop_applications where company_id = :c and claim_shop_id = :s and id <> :a
                and status in ('pending', 'assigned', 'visited') order by id"""), {"c": cid, "s": s["id"], "a": a["id"]}).mappings()]}


def link(conn, c: CompanyCtx, app_id: int, verified_how: str | None, reason: str | None, replace: bool, at: datetime) -> dict:
    """The claim is true: the account gets the shop that exists, with its orders and dues. No second shop is made."""
    a = reviewed_app(conn, c, app_id, True)
    to = step(a["status"], "link")
    shop = a["claim_shop_id"]
    if shop is None or a["user_id"] is None:
        raise HTTPException(409, "This request does not claim a shop you already have.")
    if verified_how is None or not reason:
        raise HTTPException(422, "Write how you checked that this person owns the shop. A phone number alone proves nothing.")
    conn.execute(text("select id from shops where id = :s for update"), {"s": shop})  # two claims of one shop: one after the other
    facts = claim_facts(conn, c.id, a)
    if facts["rivals"]:
        raise HTTPException(409, f"{len(facts['rivals'])} more account(s) claim this shop. Check them and reject the wrong ones first.")
    who = (at, c.principal.user_id, c.principal.role)
    old = conn.execute(text("select id from users where company_id = :c and shop_id = :s"), {"c": c.id, "s": shop}).scalars().all()
    if old and c.principal.role != "company_user":
        raise HTTPException(409, "This shop has an account already. Only the company can give it to another person.")
    if old and not replace:
        raise HTTPException(428, "This shop has an account already. Confirm that the shop goes to the new person; the old account then sees nothing of it.")
    for u in old:
        conn.execute(text("update users set shop_id = null where id = :u"), {"u": u})
        for i, tag in conn.execute(text("select id, source_tag from shop_applications where user_id = :u and status = 'approved'"), {"u": u}).all():
            conn.execute(text("update shop_applications set status = 'rejected' where id = :i"), {"i": i})
            add_event(conn, c.id, i, "rejected", *who, tag, f"The shop went to another person: {reason}"[:500])
    market, _ = _serves(conn, c.id, shop)
    conn.execute(text("update shop_applications set status = :st, shop_id = :s, market_id = coalesce(:m, market_id) where id = :a"), {"st": to, "s": shop, "m": market, "a": app_id})
    conn.execute(text("update users set shop_id = :s where id = :u and company_id = :c"), {"s": shop, "u": a["user_id"], "c": c.id})
    add_event(conn, c.id, app_id, "approved", *who, a["source_tag"], reason, {"shop_id": shop, "claim": True, "verified_how": verified_how, "replaced": [str(u) for u in old]})
    log_change(conn, c.id, at, c.principal.user_id, "shop_claim_approved", facts["name"], {"accounts": len(old)}, {"owner": a["owner_name"], "verified_how": verified_how}, reason, a["source_tag"])
    return {"status": to, "shop_id": shop}


def route_to_market(conn, c: CompanyCtx, app_id: int, market_id: int, at: datetime) -> None:
    a = reviewed_app(conn, c, app_id, True)
    to = step(a["status"], "routed")
    dealer = conn.execute(text("select dealer_id from markets where id = :m and company_id = :c"), {"m": market_id, "c": c.id}).scalar()
    if dealer is None:
        raise HTTPException(422, "Pick a market that has a dealer.")
    conn.execute(text("""update shop_applications set market_id = :m, dealer_id = :d, salesman_id = null, due_day = null, status = :st
                         where id = :a"""), dict(m=market_id, d=dealer, st=to, a=app_id))
    add_event(conn, c.id, app_id, "routed", at, c.principal.user_id, c.principal.role, a["source_tag"],
              detail={"market_id": market_id, "dealer_id": dealer})


def eligible_salesmen(conn, c: CompanyCtx, today: date) -> list[dict]:
    """Management may send anyone; a dealer only its own salesmen and those who worked in its markets in the last 60 days."""
    own = "" if c.principal.role == "company_user" else """ and (m.dealer_id = :d or exists (select 1 from sr_assignments a join markets k on k.id = a.market_id
        where a.company_id = m.company_id and a.salesman_id = m.id and k.dealer_id = :d and a.day >= :since))"""
    return [dict(r) for r in conn.execute(text(f"select m.id, m.name from salesmen m where m.company_id = :c and m.removed_at is null{own} order by m.name"),
                                          {"c": c.id, "d": c.principal.dealer_id, "since": today - timedelta(days=60)}).mappings()]


def assign(conn, c: CompanyCtx, app_id: int, salesman_id: int, due: date | None, at: datetime, today: date) -> None:
    a = reviewed_app(conn, c, app_id, True)
    to = step(a["status"], "assigned")
    if a["dealer_id"] is None:
        raise HTTPException(409, "Choose the market of this shop first.")
    if salesman_id not in {s["id"] for s in eligible_salesmen(conn, c, today)}:
        raise HTTPException(422, "Pick a salesman from the list.")
    due = due or today + timedelta(days=int(get_erp_config()["verify_due_days"].value))
    if due < today:
        raise HTTPException(422, "The last day for the visit is already over.")
    conn.execute(text("update shop_applications set salesman_id = :s, due_day = :due, status = :st where id = :a"),
                 dict(s=salesman_id, due=due, st=to, a=app_id))
    add_event(conn, c.id, app_id, "assigned", at, c.principal.user_id, c.principal.role, a["source_tag"],
              detail={"salesman_id": salesman_id, "due_day": due.isoformat()})


def record_visit(conn, c: CompanyCtx, app_id: int, body, photos: list[tuple[bytes, str]], at: datetime) -> dict:
    a = get_app(conn, c.id, "a.id = :a and a.salesman_id = :s", True, a=app_id, s=c.principal.salesman_id)
    to = step(a["status"], "visited")
    saved = [save_photo(conn, c.id, app_id, d, k) for d, k in photos]
    dist = distance_m((body.lon, body.lat), (a["lon"], a["lat"]))
    vid = conn.execute(text("""insert into shop_verifications (company_id, application_id, salesman_id, visited_at, point, accuracy_m,
        distance_m, checklist, note, photos, source_tag) values (:c, :a, :s, :at, st_setsrid(st_point(:x, :y), 4326), :acc, :m,
        cast(:k as jsonb), :n, cast(:p as jsonb), :tag) returning id"""),
                       dict(c=c.id, a=app_id, s=c.principal.salesman_id, at=at, x=body.lon, y=body.lat, acc=body.accuracy_m, m=dist,
                            k=json.dumps(body.checklist), n=body.note, p=json.dumps(saved), tag=a["source_tag"])).scalar()
    conn.execute(text("update shop_applications set status = :st where id = :a"), {"st": to, "a": app_id})
    add_event(conn, c.id, app_id, "visited", at, c.principal.user_id, "sr", a["source_tag"],
              detail={"verification_id": vid, "distance_m": round(dist)})
    return {"id": vid, "distance_m": round(dist)}


def register(conn, c: CompanyCtx, body, photos: list[tuple[bytes, str]], at: datetime, today: date) -> dict:
    """A salesman signs up a shop whose owner does not use the app. The salesman stands there, so the visit is done too; the dealer decides."""
    sid = c.principal.salesman_id
    conn.execute(text("select pg_advisory_xact_lock(hashtext(:k))"), {"k": f"register:{c.id}:{body.phone or ''}"})
    if body.phone and conn.execute(text("select 1 from shop_applications where company_id = :c and phone = :p and status not in ('approved', 'rejected') limit 1"),
                    {"c": c.id, "p": body.phone}).scalar():
        raise HTTPException(409, "A request with this mobile number already waits for the dealer.")
    app_id = create_application(conn, c.id, None, body, at, "real", c.principal.user_id, "sr")
    if not body.phone and not body.is_new:  # no number to compare, so the salesman must look at shops with a like name nearby
        same = [d["name"] for d in duplicates(conn, c.id, {"id": app_id, "shop_id": None, "lon": body.lon, "lat": body.lat, "phone": None, "shop_name": body.shop_name})]
        if same:
            raise HTTPException(428, f"A shop with a similar name is near: {', '.join(same[:3])}. Confirm that this is another shop.")
    # no market near: the market the salesman works in today
    conn.execute(text("""update shop_applications a set status = 'assigned', salesman_id = :s, due_day = :day, market_id = coalesce(a.market_id, k.id),
                         dealer_id = coalesce(a.dealer_id, k.dealer_id) from (select 1) one left join sr_assignments g on g.salesman_id = :s and g.day = :day
                         left join markets k on k.id = g.market_id and k.dealer_id is not null where a.id = :a"""), {"s": sid, "day": today, "a": app_id})
    return {"application_id": app_id, **record_visit(conn, c, app_id, body, photos, at)}


def decide(conn, c: CompanyCtx, app_id: int, decision: str, reason: str | None, route_id: int | None, at: datetime) -> dict:
    a = reviewed_app(conn, c, app_id, True)
    if decision == "approve" and a["claim_shop_id"] is not None:
        raise HTTPException(409, "This owner claims a shop you already have. Confirm or reject that claim; do not make a second shop.")
    to = step(a["status"], decision)
    who = (at, c.principal.user_id, c.principal.role, a["source_tag"])
    if decision != "approve":
        if not reason:
            raise HTTPException(422, "Write the reason. The shop owner sees it.")
        conn.execute(text("update shop_applications set status = :st, salesman_id = null, due_day = null where id = :a"),
                     {"st": to, "a": app_id})
        add_event(conn, c.id, app_id, "rejected" if decision == "reject" else "revisit", *who, reason)
        if decision == "reject" and a["claim_shop_id"] is not None:
            log_change(conn, c.id, at, c.principal.user_id, "shop_claim_rejected", a["claim_shop"], {"owner": a["owner_name"]}, None, reason, a["source_tag"])
        return {"status": to}
    market = conn.execute(text("""select r.market_id from routes r join markets k on k.id = r.market_id where r.id = :r
                                  and r.company_id = :c and k.dealer_id = :d"""), dict(r=route_id, c=c.id, d=a["dealer_id"])).scalar()
    if market is None:
        raise HTTPException(422, "Pick one of the dealer's routes for this shop.")
    dup = duplicates(conn, c.id, a)
    if dup and not reason:
        raise HTTPException(422, "This may be a shop you already have. Write why it is a different one.")
    shop = conn.execute(text("""insert into shops (company_id, source, ext_id, name, shop_type, union_or_ward_id, upazila_id, h3, gps_imputed,
        attrs, source_tag, geom, owner_name, phone) select company_id, 'self', 'self-' || id, shop_name, shop_type, union_or_ward_id,
        upazila_id, h3, false, jsonb_build_object('address', address), source_tag, point, owner_name, phone from shop_applications
        where id = :a returning id"""), {"a": app_id}).scalar()
    conn.execute(text("""insert into route_shops (route_id, shop_id, company_id, seq, source_tag)
        select :r, :s, :c, coalesce(max(seq), 0) + 1, :tag from route_shops where route_id = :r"""),
                 dict(r=route_id, s=shop, c=c.id, tag=a["source_tag"]))
    refresh_auto_fence(conn, c.id, market)
    conn.execute(text("update shop_applications set status = :st, shop_id = :s, market_id = :m where id = :a"),
                 dict(st=to, s=shop, m=market, a=app_id))
    conn.execute(text("update users set shop_id = :s where id = :u and company_id = :c"), dict(s=shop, u=a["user_id"], c=c.id))
    add_event(conn, c.id, app_id, "approved", *who, reason,
              {"shop_id": shop, "route_id": route_id, "duplicates": [{k: d[k] for k in ("kind", "id", "signs")} for d in dup]})
    return {"status": to, "shop_id": shop}
