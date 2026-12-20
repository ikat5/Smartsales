"""C4: SR ping, live list, search by mobile, one SR's day (endpoints, tenancy, roles). The clock is set by the test."""
import secrets
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import text

from app import clock
from app.field.checkin import BD
from app.main import app
from app.security import create_user

START = (91.8700, 24.9000)
DAY0 = date(2028, 5, 1)  # far from other lanes' test days: their reports count every SR-day in a range
SHOP_PHONE = "01799999999"


def bd(day: date, h: int, m: int = 0) -> datetime:
    return datetime(day.year, day.month, day.day, h, m, tzinfo=BD).astimezone(timezone.utc)


def at(d, h, m=0):
    app.dependency_overrides[clock.now] = lambda: bd(d, h, m)


@pytest.fixture(scope="module")
def track(world, eng):
    """Company A: a market 09:00-18:00 with one route of shops s1..s4 (+ a shop on no route), SRs Hasan and Rafi, other roles.
    Company B: its own SR and market. Every test uses its own day."""
    f, pw, tag = {"n": 0}, world["pw"], secrets.token_hex(3)
    with eng.begin() as c:
        c.execute(text("""insert into admin_units (id, level, name, is_base_unit, stats, geom_tag)
                          values (:w, 'ward', :w, false, '{}', 'simulated')"""), {"w": f"trk-{tag}"})

        def market(cid, name, end="18:00"):
            return c.execute(text("""insert into markets (company_id, name, start_point, start_radius_m, work_start, work_end, source_tag)
                values (:c, :n, st_setsrid(st_makepoint(:lon, :lat), 4326), 100, '09:00', :e, 'simulated') returning id"""),
                             dict(c=cid, n=name, lon=START[0], lat=START[1], e=end)).scalar()

        def shop(cid, name, k, phone=None):
            return c.execute(text("""insert into shops (company_id, source, ext_id, name, union_or_ward_id, upazila_id, h3, gps_imputed,
                attrs, source_tag, geom, phone) values (:c, 'upload', :e, :n, :w, 'u', 'h', false, '{}', 'simulated',
                st_setsrid(st_makepoint(:lon, :lat), 4326), :p) returning id"""),
                             dict(c=cid, e=f"{tag}-{k}", n=name, w=f"trk-{tag}", lon=START[0] + k / 1000, lat=START[1], p=phone)).scalar()

        def sr(cid, name, phone):
            sid = c.execute(text("""insert into salesmen (company_id, ext_id, name, phone, attrs, source_tag)
                values (:c, :e, :n, :p, '{}', 'simulated') returning id"""), dict(c=cid, e=f"{name}-{tag}", n=name, p=phone)).scalar()
            create_user(c, f"{name.lower()}-{tag}@test.local", pw, "sr", cid, salesman_id=sid)
            return sid, f"{name.lower()}-{tag}@test.local"

        f["market"], f["market_b"] = market(world["a"], "Colony Bazar"), market(world["b"], "Zindabazar")
        f["shops"] = [shop(world["a"], f"Shop {k}", k) for k in range(1, 5)]
        f["stray"] = shop(world["a"], "Stray shop", 9, SHOP_PHONE)
        route = c.execute(text("insert into routes (company_id, market_id, name, source_tag) values (:c, :m, 'R1', 'simulated') "
                               "returning id"), dict(c=world["a"], m=f["market"])).scalar()
        for seq, sid in enumerate(f["shops"], 1):
            c.execute(text("insert into route_shops (route_id, shop_id, company_id, seq, source_tag) values (:r, :s, :c, :q, 'simulated')"),
                      dict(r=route, s=sid, c=world["a"], q=seq))
        f["hasan"], f["hasan_email"] = sr(world["a"], "Hasan", "01711000001")
        f["rafi"], f["rafi_email"] = sr(world["a"], "Rafi", "+8801711000002")
        f["bela"], f["bela_email"] = sr(world["b"], "Bela", "01711000003")
        create_user(c, f"prod-{tag}@test.local", pw, "production", world["a"])
        did = c.execute(text("insert into dealers (company_id, code, name, source_tag) values (:c, :k, 'Dealer', 'simulated') "
                             "returning id"), {"c": world["a"], "k": f"T{tag}"}).scalar()
        create_user(c, f"dealer-{tag}@test.local", pw, "dealer", world["a"], phone="01722222222", dealer_id=did)
    for k, email in (("hasan", f["hasan_email"]), ("rafi", f["rafi_email"]), ("bela", f["bela_email"]),
                     ("production", f"prod-{tag}@test.local"), ("dealer", "01722222222")):
        r = world["client"].post("/auth/login", json={"identifier": email, "password": pw})
        assert r.status_code == 200, r.text
        f[f"h_{k}"] = {"Authorization": f"Bearer {r.json()['access_token']}"}
    yield f
    app.dependency_overrides.pop(clock.now, None)
    with eng.begin() as c:  # shops reference the admin unit, so they go first
        c.execute(text("delete from shops where upazila_id = 'u' and union_or_ward_id = :w"), {"w": f"trk-{tag}"})
        c.execute(text("delete from admin_units where id = :w"), {"w": f"trk-{tag}"})


@pytest.fixture
def day(world, eng, track):
    """A fresh day with Hasan and Rafi assigned to the market and Bela to company B's."""
    track["n"] += 1
    d = DAY0 + timedelta(days=track["n"])
    with eng.begin() as c:
        for cid, sid, mid in ((world["a"], track["hasan"], track["market"]), (world["a"], track["rafi"], track["market"]),
                              (world["b"], track["bela"], track["market_b"])):
            c.execute(text("insert into sr_assignments (salesman_id, day, company_id, market_id, source_tag) "
                           "values (:s, :d, :c, :m, 'simulated')"), dict(s=sid, d=d, c=cid, m=mid))
    return d


def check_in(eng, world, sid, d, h=8, m=55, cid=None):
    with eng.begin() as c:
        c.execute(text("""insert into attendance (salesman_id, day, company_id, checked_in_at, status, point, distance_m, source_tag)
            values (:s, :d, :c, :t, 'on_time', st_setsrid(st_makepoint(:lon, :lat), 4326), 0, 'simulated')"""),
                  dict(s=sid, d=d, c=cid or world["a"], t=bd(d, h, m), lon=START[0], lat=START[1]))


def add_ping(eng, world, sid, ts, lon, cid=None):
    with eng.begin() as c:
        c.execute(text("""insert into location_pings (company_id, salesman_id, ts, point, source_tag)
            values (:c, :s, :t, st_setsrid(st_makepoint(:lon, :lat), 4326), 'simulated')"""),
                  dict(c=cid or world["a"], s=sid, t=ts, lon=lon, lat=START[1]))


def add_visit(eng, world, sid, ts, shop):
    with eng.begin() as c:
        c.execute(text("insert into visits (company_id, salesman_id, shop_id, visit_ts, source_tag) values (:c, :s, :h, :t, 'simulated')"),
                  dict(c=world["a"], s=sid, h=shop, t=ts))


def rows(eng, sql, **p):
    with eng.connect() as c:
        return c.execute(text(sql), p).mappings().all()


def ping(world, who, **body):
    return world["client"].post("/field/sr/ping", json=body, headers=who)


# ---- the SR's ping ----
def test_ping_after_check_in_is_stored_with_the_server_time_and_the_interval(world, eng, track, day):
    check_in(eng, world, track["hasan"], day)
    at(day, 10, 30)
    r = ping(world, track["h_hasan"], lon=91.871, lat=24.901, accuracy=12.5, ts="2020-01-01T00:00:00Z", salesman_id=track["rafi"])
    assert r.status_code == 200, r.text
    assert r.json() == {"interval_s": 60, "stored": True, "reason": None}
    [p] = rows(eng, "select ts, st_x(point) lon, st_y(point) lat, accuracy_m, salesman_id, source_tag from location_pings "
                    "where company_id = :c and ts between :a and :b", c=world["a"], a=bd(day, 0), b=bd(day, 23))
    assert (p["ts"], p["salesman_id"], p["accuracy_m"], p["source_tag"]) == (bd(day, 10, 30), track["hasan"], 12.5, "real")
    assert (p["lon"], p["lat"]) == pytest.approx((91.871, 24.901))


@pytest.mark.parametrize("when,reason", [((10, 0), "not_checked_in"), ((8, 59), "before_work_start"), ((18, 1), "after_work_end")])
def test_ping_outside_hours_or_before_check_in_is_accepted_and_dropped(world, eng, track, day, when, reason):
    if reason != "not_checked_in":
        check_in(eng, world, track["hasan"], day, 8, 30)
    at(day, *when)
    r = ping(world, track["h_hasan"], lon=91.871, lat=24.901)
    assert (r.status_code, r.json()["stored"], r.json()["reason"]) == (200, False, reason)
    assert rows(eng, "select 1 from location_pings where salesman_id = :s and ts between :a and :b",
                s=track["hasan"], a=bd(day, 0), b=bd(day, 23)) == []


@pytest.mark.parametrize("body", [{}, {"lon": 91.8}, {"lat": 24.9}, {"lon": "abc", "lat": 24.9}, {"lon": 91.8, "lat": None},
                                  {"lon": 181, "lat": 24.9}, {"lon": 91.8, "lat": -91}, {"lon": 91.8, "lat": 24.9, "accuracy": -1}])
def test_ping_without_a_valid_coordinate_is_422_and_stores_nothing(world, eng, track, day, body):
    check_in(eng, world, track["hasan"], day)
    at(day, 10)
    assert ping(world, track["h_hasan"], **body).status_code == 422
    assert rows(eng, "select 1 from location_pings where salesman_id = :s and ts between :a and :b",
                s=track["hasan"], a=bd(day, 0), b=bd(day, 23)) == []


def test_ping_needs_a_token_and_the_sr_role(world, track, day):
    at(day, 10)
    body = {"lon": 91.8, "lat": 24.9}
    assert world["client"].post("/field/sr/ping", json=body).status_code == 401
    for who in (world["h_a"], world["h_admin"], track["h_dealer"], track["h_production"]):
        assert world["client"].post("/field/sr/ping", json=body, headers=who).status_code == 403


# ---- management: live list and search ----
def seed_live(eng, world, track, day):
    check_in(eng, world, track["hasan"], day)
    add_ping(eng, world, track["hasan"], bd(day, 10, 0), 91.870)
    add_ping(eng, world, track["hasan"], bd(day, 10, 5), 91.875)
    add_ping(eng, world, track["bela"], bd(day, 10, 0), 91.9, cid=world["b"])
    at(day, 10, 10)


def test_live_lists_todays_srs_with_the_last_ping_and_leaves_other_companies_out(world, eng, track, day):
    seed_live(eng, world, track, day)
    r = world["client"].get("/field/live", headers=world["h_a"])
    assert r.status_code == 200, r.text
    by = {s["salesman_id"]: s for s in r.json()["srs"]}
    assert set(by) == {track["hasan"], track["rafi"]}  # Bela is company B's
    h, rafi = by[track["hasan"]], by[track["rafi"]]
    assert (h["name"], h["market"], h["checked_in"], h["lon"]) == ("Hasan", "Colony Bazar", True, pytest.approx(91.875))
    assert datetime.fromisoformat(h["last_ping_at"]) == bd(day, 10, 5)
    assert (rafi["checked_in"], rafi["last_ping_at"], rafi["lon"]) == (False, None, None)
    assert world["client"].get("/field/live", headers=world["h_b"]).json()["srs"][0]["salesman_id"] == track["bela"]


@pytest.mark.parametrize("q", ["01711000001", "+8801711000001", "8801711000001", "008801711000001", "0171-1000 001"])
def test_search_by_mobile_finds_the_sr_in_any_written_format(world, eng, track, day, q):
    seed_live(eng, world, track, day)
    r = world["client"].get("/field/live", params={"q": q}, headers=world["h_a"])
    assert [s["salesman_id"] for s in r.json()["srs"]] == [track["hasan"]]


def test_search_matches_a_phone_stored_with_the_country_code_and_ignores_other_companies(world, eng, track, day):
    seed_live(eng, world, track, day)
    assert [s["salesman_id"] for s in world["client"].get("/field/live", params={"q": "01711000002"}, headers=world["h_a"]).json()["srs"]] == [track["rafi"]]
    assert world["client"].get("/field/live", params={"q": "01711000003"}, headers=world["h_a"]).json()["srs"] == []  # Bela: company B


def test_search_finds_nobody_by_a_shops_phone_and_rejects_a_bad_number(world, eng, track, day):
    seed_live(eng, world, track, day)
    assert world["client"].get("/field/live", params={"q": SHOP_PHONE}, headers=world["h_a"]).json()["srs"] == []  # NFR-04
    r = world["client"].get("/field/live", params={"q": "12"}, headers=world["h_a"])
    assert r.status_code == 422 and "mobile number" in r.text


def test_live_and_day_need_a_token_and_the_company_user_role(world, track, day):
    at(day, 10)
    for url in ("/field/live", f"/field/live/{track['hasan']}"):
        assert world["client"].get(url).status_code == 401
        for who in (world["h_admin"], track["h_dealer"], track["h_production"], track["h_hasan"], track["h_rafi"]):
            assert world["client"].get(url, headers=who).status_code == 403  # an SR cannot read another SR (or herself)


# ---- management: one SR's day ----
def test_path_is_ordered_by_server_receive_time_not_insert_order(world, eng, track, day):
    add_ping(eng, world, track["hasan"], bd(day, 10, 20), 91.873)
    add_ping(eng, world, track["hasan"], bd(day, 10, 0), 91.870)
    add_ping(eng, world, track["hasan"], bd(day, 10, 10), 91.872)
    add_ping(eng, world, track["hasan"], bd(day + timedelta(days=1), 10, 0), 91.99)  # another day
    at(day, 12)
    r = world["client"].get(f"/field/live/{track['hasan']}", headers=world["h_a"])
    assert r.status_code == 200, r.text
    assert [p["lon"] for p in r.json()["path"]] == pytest.approx([91.870, 91.872, 91.873])
    assert r.json()["sr"]["name"] == "Hasan" and r.json()["market"] == "Colony Bazar"


def test_adherence_lists_visited_in_order_missed_and_visits_outside_the_market(world, eng, track, day):
    s1, s2, s3, s4 = track["shops"]
    for ts, shop in ((bd(day, 10), s1), (bd(day, 10, 30), s2), (bd(day, 11), track["stray"]), (bd(day, 11, 30), s4)):
        add_visit(eng, world, track["hasan"], ts, shop)
    at(day, 12)
    j = world["client"].get(f"/field/live/{track['hasan']}", headers=world["h_a"]).json()
    assert [(v["name"], v["outside"]) for v in j["visits"]] == [("Shop 1", False), ("Shop 2", False), ("Stray shop", True), ("Shop 4", False)]
    a = j["adherence"]
    assert [m["shop_id"] for m in a["missed"]] == [s3] and a["missed"][0]["name"] == "Shop 3"
    assert (a["planned"], a["visited"], a["outside"], a["in_order"], a["share"]) == (4, 3, 1, True, pytest.approx(0.75))


def test_an_sr_with_no_assignment_today_has_a_path_but_no_adherence(world, eng, track, day):
    with eng.begin() as c:
        c.execute(text("delete from sr_assignments where salesman_id = :s and day = :d"), dict(s=track["rafi"], d=day))
    at(day, 12)
    j = world["client"].get(f"/field/live/{track['rafi']}", headers=world["h_a"]).json()
    assert (j["market"], j["adherence"], j["path"], j["visits"]) == (None, None, [], [])


def test_another_companys_sr_is_not_found(world, track, day):
    at(day, 12)
    assert world["client"].get(f"/field/live/{track['bela']}", headers=world["h_a"]).status_code == 404
    assert world["client"].get("/field/live/999999999", headers=world["h_a"]).status_code == 404
    assert world["client"].get("/field/live/abc", headers=world["h_a"]).status_code == 422


# ---------- day routes: any day of one salesman (logic in test_field_day_route.py) ----------
def test_day_route_endpoint(world, eng, track, day):
    h, cl = world["h_a"], world["client"]
    s1, s2 = track["shops"][:2]
    with eng.begin() as c:
        c.execute(text("""insert into visits (company_id, salesman_id, shop_id, visit_ts, left_at, arrive_point, distance_m, source_tag)
            values (:c, :s, :h, :a, :l, st_setsrid(st_point(91.872, 24.9), 4326), 12, 'simulated')"""), dict(c=world["a"], s=track["hasan"], h=s2, a=bd(day, 10, 30), l=bd(day, 10, 45)))
    add_ping(eng, world, track["hasan"], bd(day, 10, 31), START[0] + 2 / 1000)
    at(day, 11)
    r = cl.get(f"/field/day-routes/{track['hasan']}?day={day}", headers=h)
    assert r.status_code == 200, r.text
    got = r.json()
    by = {s["shop_id"]: s for s in got["shops"]}
    assert by[s2]["status"] == "verified" and by[s2]["minutes"] == 15 and by[s1]["status"] == "skipped" and len(by) == 4
    assert got["market"]["name"] == "Colony Bazar" and got["dealer"] is None and got["live"]["lon"] == pytest.approx(START[0] + 0.002) and got["radius_m"] == 100
    ls = cl.get("/field/day-routes", headers=h).json()
    me = next(s for s in ls["salesmen"] if s["id"] == track["hasan"])
    assert me["default_day"] == str(day) and str(day) in me["days"] and track["bela"] not in [s["id"] for s in ls["salesmen"]]


def test_day_route_errors_and_roles(world, track, day):
    cl, url = world["client"], f"/field/day-routes/{track['hasan']}"
    assert cl.get(f"{url}?day={day}").status_code == 401
    assert cl.get(f"{url}?day=soon", headers=world["h_a"]).status_code == 422
    assert cl.get(f"{url}?day={day}", headers=world["h_b"]).status_code == 404
    assert cl.get(f"{url}?day={day}", headers=track["h_hasan"]).status_code == 403
    assert cl.get("/field/day-routes", headers=track["h_dealer"]).status_code == 403
