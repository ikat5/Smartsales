"""Demo data of lane C. Tag every row `simulated`, use a fixed random seed, and make a second run change nothing.

Makes up to 4 markets of 2 routes of 25 shops each, from shops that are within 15 km of each other (in H3 order, so neighbours stay together), gives those shops a simulated owner and mobile, adds 6 SRs and a week of daily assignments.
The three days before that have check-ins, location points and shop visits, so the maps have a day to show.
"""
import math
import random
from datetime import date, datetime, time, timedelta

import numpy as np
from sqlalchemy import text

from app.clock import DHAKA, now
from app.erp_config import get_erp_config
from app.field.checkin import distance_m
from app.field.store import refresh_auto_fence
from engines.roads import haversine_km

TAG, MARKETS, ROUTES, PER_ROUTE, SRS, DAYS = "simulated", 4, 2, 25, 6, 7
MARKET_KM = 15  # a demo market holds only shops this near to its centre
PAST_DAYS = 3  # finished days with simulated check-ins, points and visits
FIRST = ["Abdul", "Rahim", "Karim", "Jamal", "Salma", "Nasrin", "Habib", "Faruk", "Shahin", "Rina", "Mizan", "Taslima"]
LAST = ["Uddin", "Hossain", "Ahmed", "Begum", "Mia", "Khan", "Chowdhury", "Islam"]


def _n(r) -> int:
    return r.rowcount if r.rowcount and r.rowcount > 0 else 0


def _dealer_of(conn, company_id, shop_ids: list[int]) -> int | None:
    """The demo dealer of the upazila where most of these shops are: a market is supplied from close by, not by chance."""
    return conn.execute(text("""select d.id from shops s join dealers d on d.company_id = s.company_id and d.code = 'DEMO-' || left(s.upazila_id, 27)
        where s.company_id = :c and s.id = any(:ids) group by d.id order by count(*) desc, d.id limit 1"""), {"c": company_id, "ids": shop_ids}).scalar()


def pick_markets(shops: list) -> list[list]:
    """Up to MARKETS groups of shops a salesman could really work: the place with the most free shops within MARKET_KM each time."""
    lon, lat, free = np.array([s.lon for s in shops]), np.array([s.lat for s in shops]), np.ones(len(shops), bool)
    out = []
    while free.any() and len(out) < MARKETS:
        near = np.array([(haversine_km(lon[i], lat[i], lon, lat) <= MARKET_KM) & free if free[i] else np.zeros(len(shops), bool) for i in range(len(shops))])
        i = int(near.sum(axis=1).argmax())
        take = np.flatnonzero(near[i])
        take = np.sort(take[np.argsort(haversine_km(lon[i], lat[i], lon[take], lat[take]), kind="stable")][:ROUTES * PER_ROUTE])
        free[take] = False
        out.append([shops[k] for k in take])
    return out


def simulate_day(shops: list[tuple[int, float, float]], start: datetime, end: datetime, rng: random.Random, speed_kmh: float, detour: float) -> tuple[list, list]:
    """(points, visits) of one simulated day that begins at the first shop: about 1 shop in 10 is passed by and 1 in 12 is
    recorded from too far away. Stops when the day is over. Points are (time, lon, lat); visits are (shop, arrive, leave, lon, lat)."""
    at, (lon, lat), points, visits = start, shops[0][1:], [(start, *shops[0][1:])], []
    for sid, x, y in shops:
        if rng.random() < 0.1:
            continue
        km = distance_m((lon, lat), (x, y)) / 1000 * detour
        travel = timedelta(hours=km / speed_kmh)
        if at + travel + timedelta(minutes=30) > end:
            break
        steps = max(1, math.ceil(travel / timedelta(minutes=5)))
        points += [(at + travel * k / steps, lon + (x - lon) * k / steps, lat + (y - lat) * k / steps) for k in range(1, steps + 1)]
        at, (lon, lat) = at + travel, (x, y)
        off = 0.004 if rng.random() < 1 / 12 else 0.0002  # degrees: about 440 m or 20 m
        leave = at + timedelta(minutes=rng.randint(10, 28))
        visits.append((sid, at, leave, x, y + off))
        points.append((leave, x, y))
        at = leave
    return points, visits


def _seed_past(conn, company_id, sr_ids: list[int], market_ids: list[int], start: date) -> dict[str, int]:
    """Assignments, check-ins, points and visits of the finished days before `start`. A salesman with any visit is left alone."""
    cfg, out = get_erp_config(), dict.fromkeys(("attendance", "location_pings", "visits"), 0)
    for i, sid in enumerate(sr_ids):
        if conn.execute(text("select 1 from visits where company_id = :c and salesman_id = :s limit 1"), {"c": company_id, "s": sid}).first():
            continue
        for back in range(1, PAST_DAYS + 1):
            day, m = start - timedelta(days=back), market_ids[(i - back) % len(market_ids)]
            rng = random.Random(f"{i}-{back}")
            shops = conn.execute(text("""select s.id, st_x(s.geom), st_y(s.geom) from routes r join route_shops rs on rs.route_id = r.id join shops s on s.id = rs.shop_id
                where r.company_id = :c and r.market_id = :m and s.geom is not null order by r.id, rs.seq"""), {"c": company_id, "m": m}).all()
            if not shops or not conn.execute(text("""insert into sr_assignments (company_id, salesman_id, day, market_id, source_tag) values (:c, :s, :d, :m, :t)
                    on conflict (salesman_id, day) do nothing"""), dict(c=company_id, s=sid, d=day, m=m, t=TAG)).rowcount:
                continue
            shops = shops[(i % ROUTES) * PER_ROUTE:] or shops  # two salesmen of one market start on different routes
            t0 = datetime.combine(day, time(8, rng.randint(50, 59)), DHAKA)
            points, visits = simulate_day([tuple(x) for x in shops], datetime.combine(day, time(9), DHAKA), datetime.combine(day, time(17), DHAKA), rng,
                                          float(cfg["field_speed_kmh"].value), float(cfg["road_detour"].value))
            base = dict(c=company_id, s=sid, t=TAG)
            out["attendance"] += _n(conn.execute(text("""insert into attendance (company_id, salesman_id, day, checked_in_at, status, point, distance_m, source_tag)
                values (:c, :s, :d, :at, 'on_time', st_setsrid(st_point(:x, :y), 4326), 0, :t) on conflict do nothing"""), base | dict(d=day, at=t0, x=shops[0][1], y=shops[0][2])))
            conn.execute(text("""insert into location_pings (company_id, salesman_id, ts, point, accuracy_m, source_tag)
                values (:c, :s, :at, st_setsrid(st_point(:x, :y), 4326), 15, :t)"""), [base | dict(at=a, x=x, y=y) for a, x, y in points])
            xy = {x[0]: (x[1], x[2]) for x in shops}
            if visits:
                conn.execute(text("""insert into visits (company_id, salesman_id, shop_id, visit_ts, left_at, arrive_point, distance_m, planned_min, source_tag)
                    values (:c, :s, :h, :a, :l, st_setsrid(st_point(:x, :y), 4326), :m, :pm, :t)"""),
                             [base | dict(h=h, a=a, l=le, x=x, y=y, m=distance_m((x, y), xy[h]), pm=cfg["planned_visit_min"].value) for h, a, le, x, y in visits])
            out["location_pings"] += len(points)
            out["visits"] += len(visits)
    return out


def seed(conn, company_id, today: date | None = None) -> dict[str, int]:
    shops = conn.execute(text("""select id, st_x(geom) lon, st_y(geom) lat from shops where company_id = :c and geom is not null
                                 order by h3, id"""), {"c": company_id}).all()
    if not shops:
        return {}
    rng = random.Random(20261220)
    out = dict.fromkeys(("markets", "routes", "route_shops", "salesmen", "sr_assignments"), 0)
    market_ids = []
    for m, chunk in enumerate(pick_markets(shops)):
        name = f"Demo Market {m + 1}"
        mid = conn.execute(text("select min(id) from markets where company_id = :c and name = :n"), {"c": company_id, "n": name}).scalar()
        if mid is None:
            mid = conn.execute(text("""insert into markets (company_id, source_tag, name, dealer_id, start_point, start_radius_m,
                    work_start, work_end) values (:c, :t, :n, :d, st_setsrid(st_point(:lon, :lat), 4326), 100, '09:00', '17:00')
                    returning id"""), dict(c=company_id, t=TAG, n=name, d=_dealer_of(conn, company_id, [s.id for s in chunk]),
                                           lon=chunk[0].lon, lat=chunk[0].lat)).scalar()
            out["markets"] += 1
        market_ids.append(mid)
        for r in range(math.ceil(min(len(chunk), ROUTES * PER_ROUTE) / PER_ROUTE)):  # no route without shops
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
    return out | _seed_past(conn, company_id, sr_ids, market_ids, start)
