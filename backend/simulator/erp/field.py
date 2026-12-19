"""Demo data of lane C. Tag every row `simulated`, use a fixed random seed, and make a second run change nothing.

Takes the company's first 200 located shops (in H3 order, so neighbours stay together), makes 4 markets of 2 routes
of 25 shops each, gives those shops a simulated owner and mobile, adds 6 SRs and a week of daily assignments.
"""
import random
from datetime import date, timedelta

from sqlalchemy import text

from app.clock import DHAKA, now
from app.field.store import refresh_auto_fence

TAG, MARKETS, ROUTES, PER_ROUTE, SRS, DAYS = "simulated", 4, 2, 25, 6, 7
FIRST = ["Abdul", "Rahim", "Karim", "Jamal", "Salma", "Nasrin", "Habib", "Faruk", "Shahin", "Rina", "Mizan", "Taslima"]
LAST = ["Uddin", "Hossain", "Ahmed", "Begum", "Mia", "Khan", "Chowdhury", "Islam"]


def _n(r) -> int:
    return r.rowcount if r.rowcount and r.rowcount > 0 else 0


def seed(conn, company_id, today: date | None = None) -> dict[str, int]:
    shops = conn.execute(text("""select id, st_x(geom) lon, st_y(geom) lat from shops where company_id = :c and geom is not null
                                 order by h3, id limit :n"""), {"c": company_id, "n": MARKETS * ROUTES * PER_ROUTE}).all()
    if not shops:
        return {}
    rng = random.Random(20261220)
    out = dict.fromkeys(("markets", "routes", "route_shops", "salesmen", "sr_assignments"), 0)
    dealers = conn.execute(text("select id from dealers where company_id = :c order by id"), {"c": company_id}).scalars().all()
    market_ids = []
    for m in range(MARKETS):
        chunk = shops[m * ROUTES * PER_ROUTE:(m + 1) * ROUTES * PER_ROUTE]
        if not chunk:
            break
        name = f"Demo Market {m + 1}"
        mid = conn.execute(text("select min(id) from markets where company_id = :c and name = :n"), {"c": company_id, "n": name}).scalar()
        if mid is None:
            mid = conn.execute(text("""insert into markets (company_id, source_tag, name, dealer_id, start_point, start_radius_m,
                    work_start, work_end) values (:c, :t, :n, :d, st_setsrid(st_point(:lon, :lat), 4326), 100, '09:00', '17:00')
                    returning id"""), dict(c=company_id, t=TAG, n=name, d=dealers[m % len(dealers)] if dealers else None,
                                           lon=chunk[0].lon, lat=chunk[0].lat)).scalar()
            out["markets"] += 1
        market_ids.append(mid)
        for r in range(ROUTES):
            rname = f"Route {r + 1}"
            rid = conn.execute(text("select min(id) from routes where market_id = :m and name = :n"), {"m": mid, "n": rname}).scalar()
            if rid is None:
                rid = conn.execute(text("insert into routes (company_id, market_id, name, source_tag) values (:c, :m, :n, :t) returning id"),
                                   dict(c=company_id, m=mid, n=rname, t=TAG)).scalar()
                out["routes"] += 1
            rows = [dict(c=company_id, r=rid, s=s.id, q=q, t=TAG, o=f"Md. {rng.choice(FIRST)} {rng.choice(LAST)}",
                         p=f"+88017{rng.randrange(10**8):08d}") for q, s in enumerate(chunk[r * PER_ROUTE:(r + 1) * PER_ROUTE], 1)]
            out["route_shops"] += _n(conn.execute(text("""insert into route_shops (company_id, route_id, shop_id, seq, source_tag)
                    values (:c, :r, :s, :q, :t) on conflict (route_id, shop_id) do nothing"""), rows))
            conn.execute(text("update shops set owner_name = coalesce(owner_name, :o), phone = coalesce(phone, :p) where id = :s"), rows)
        refresh_auto_fence(conn, company_id, mid)
    sr_ids = []
    for i in range(1, SRS + 1):
        sid = conn.execute(text("""insert into salesmen (company_id, ext_id, name, phone, attrs, source_tag)
                values (:c, :e, :n, :p, '{}', :t) on conflict (company_id, ext_id) do nothing returning id"""),
                           dict(c=company_id, e=f"DEMO-SR-{i}", n=f"Demo SR {i}", p=f"+8801700000{i:03d}", t=TAG)).scalar()
        out["salesmen"] += sid is not None
        sr_ids.append(sid or conn.execute(text("select id from salesmen where company_id = :c and ext_id = :e"),
                                          {"c": company_id, "e": f"DEMO-SR-{i}"}).scalar())
    start = today or now().astimezone(DHAKA).date()
    rows = [dict(c=company_id, s=sid, d=start + timedelta(days=d), m=market_ids[(i + d) % len(market_ids)], t=TAG)
            for i, sid in enumerate(sr_ids) for d in range(DAYS)]
    out["sr_assignments"] = _n(conn.execute(text("""insert into sr_assignments (company_id, salesman_id, day, market_id, source_tag)
            values (:c, :s, :d, :m, :t) on conflict (salesman_id, day) do nothing"""), rows))
    return out
