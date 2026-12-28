"""C4: SR ping, live list, search by mobile, one SR's day (endpoints, tenancy, roles). The clock is set by the test."""
import secrets
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import text

from app import clock
from app.field import directions
from app.field.checkin import BD
from app.field.store import refresh_auto_fence
from app.field.tracking import area_cover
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


@pytest.mark.parametrize("when,reason", [((10, 0), "not_checked_in"), ((18, 1), "after_work_end")])
def test_ping_outside_hours_or_before_check_in_is_accepted_and_dropped(world, eng, track, day, when, reason):
    if reason != "not_checked_in":
        check_in(eng, world, track["hasan"], day, 8, 30)
    at(day, *when)
    r = ping(world, track["h_hasan"], lon=91.871, lat=24.901)
    assert (r.status_code, r.json()["stored"], r.json()["reason"]) == (200, False, reason)
    assert rows(eng, "select 1 from location_pings where salesman_id = :s and ts between :a and :b",
                s=track["hasan"], a=bd(day, 0), b=bd(day, 23)) == []


def test_work_that_starts_before_the_office_hours_counts_from_start_work(world, eng, track, day):
    """Owner, 2026-12-28: the salesman starts at the dealer's office in the morning, and the dealer sees them from then on."""
    check_in(eng, world, track["hasan"], day, 8, 30)
    at(day, 8, 59)
    assert ping(world, track["h_hasan"], lon=91.871, lat=24.901).json()["stored"] is True
    r = send(world, track["h_hasan"], [pt(bd(day, 8, 28)), pt(bd(day, 8, 40))])
    assert r.json()["stored"] == 1  # nothing from before Start work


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


# ---- demo mode: a click on the SR's route map stands in for the GPS ----
@pytest.fixture
def demo(world, eng, track):
    with eng.begin() as c:
        refresh_auto_fence(c, world["a"], track["market"])
    put = lambda on: world["client"].put("/field/settings/demo-mode", headers=world["h_a"], json={"on": on})  # noqa: E731
    assert put(True).status_code == 200
    yield
    put(False)


def step(world, who, **body):
    return world["client"].post("/field/sr/demo/step", headers=who, json=body)


def test_area_cover_counts_each_shop_once_and_names_a_missing_area():
    got = area_cover([(1, "North"), (2, "North"), (3, None), (1, "North")], {1, 9})
    assert got == [dict(name="North", planned=2, visited=1), dict(name="Unknown area", planned=1, visited=0)]
    assert area_cover([], {1}) == []


def test_clicks_do_nothing_until_the_company_turns_demo_mode_on(world, eng, track, day):
    at(day, 10)
    assert step(world, track["h_hasan"], shop_id=track["shops"][0]).status_code == 403
    assert world["client"].post("/field/sr/demo/reset", headers=track["h_hasan"]).status_code == 403
    assert rows(eng, "select 1 from location_pings where salesman_id = :s and ts::date = :d", s=track["hasan"], d=day) == []
    assert world["client"].put("/field/settings/demo-mode", headers=track["h_hasan"], json={"on": True}).status_code == 403  # only management
    m = world["client"].get("/field/sr/route-map", headers=track["h_hasan"]).json()
    assert m["demo"] is False and [s["id"] for s in m["shops"]] == track["shops"]  # the route itself is always shown


def test_clicks_start_the_day_move_the_live_map_raise_the_fence_alert_and_reset(world, eng, track, day, demo):
    cl, sr, h, shops = world["client"], track["h_hasan"], world["h_a"], track["shops"]
    at(day, 21)  # after work end: the demo still works
    assert step(world, sr, shop_id=shops[0]).status_code == 200
    at(day, 21, 2)
    assert step(world, sr, shop_id=shops[1]).status_code == 200
    live = cl.get("/field/live", headers=h, params={"q": "01711000001"}).json()
    me = live["srs"][0]
    assert live["demo"] and me["checked_in"] and round(me["lon"], 3) == 91.872 and me["source_tag"] == "simulated" and not me["outside_fence"]
    at(day, 21, 3)
    assert step(world, sr, lon=92.5, lat=24.9).status_code == 200
    assert cl.get("/field/live", headers=h, params={"q": "01711000001"}).json()["srs"][0]["outside_fence"]
    at(day, 21, 5)
    assert step(world, sr, shop_id=shops[2]).status_code == 200
    d = cl.get(f"/field/live/{track['hasan']}", headers=h).json()
    assert len(d["path"]) == 4 and d["adherence"]["visited"] == 3 and len(d["visit_path"]) == 3 and d["fence"]["type"] == "Polygon"
    assert [(a["planned"], a["visited"]) for a in d["areas"]] == [(4, 3)]
    a = rows(eng, "select detail from alerts where salesman_id = :s and day = :d and kind = 'geofence_exit'", s=track["hasan"], d=day)
    assert len(a) == 1 and a[0]["detail"]["returned_at"]
    m = cl.get("/field/sr/route-map", headers=sr).json()
    assert [s["visited"] for s in m["shops"]] == [True, True, True, False] and len(m["path"]) == 4
    assert len(m["plan_paths"]) == 1 and len(m["plan_paths"][0]) == 4 and len(m["visit_path"]) == 3  # no stored roads: from the road server
    assert {r["source_tag"] for r in rows(eng, "select source_tag from visits where salesman_id = :s and visit_ts > :d", s=track["hasan"], d=day)} == {"simulated"}

    assert cl.post("/field/sr/demo/reset", headers=sr).status_code == 200
    m = cl.get("/field/sr/route-map", headers=sr).json()
    assert m["path"] == [] and not any(s["visited"] for s in m["shops"])


def test_bad_places_and_other_roles_are_refused(world, track, day, demo):
    at(day, 10)
    sr = track["h_hasan"]
    for bad in ({}, {"lon": 91.8}, {"shop_id": track["shops"][0], "lon": 91.8, "lat": 24.9}, {"lon": 200, "lat": 24.9}):
        assert step(world, sr, **bad).status_code == 422, bad
    assert step(world, sr, shop_id=track["stray"]).status_code == 403  # not on today's market
    assert step(world, world["h_a"], shop_id=track["shops"][0]).status_code == 403
    assert step(world, {}, shop_id=track["shops"][0]).status_code == 401
    assert step(world, track["h_bela"], shop_id=track["shops"][0]).status_code == 403  # company B has no demo mode


def test_coverage_shows_each_market_its_salesmen_and_the_shops_on_no_route(world, eng, track, day):
    at(day, 10)
    cl = world["client"]
    add_visit(eng, world, track["hasan"], bd(day, 10), track["shops"][0])
    r = cl.get("/field/coverage", headers=world["h_a"])
    assert r.status_code == 200, r.text
    m = next(x for x in r.json()["markets"] if x["id"] == track["market"])
    assert (m["shops"], m["visited"], m["salesmen"]) == (4, 1, "Hasan, Rafi")
    shops = {s["id"]: s for s in r.json()["shops"]}
    assert shops[track["stray"]]["market_id"] is None and shops[track["shops"][1]]["market_id"] == track["market"]
    assert shops[track["shops"][0]]["visited"] and not shops[track["shops"][1]]["visited"]
    assert track["market_b"] not in {x["id"] for x in r.json()["markets"]}  # another company's markets stay hidden
    assert cl.get("/field/coverage").status_code == 401
    assert cl.get("/field/coverage", headers=track["h_hasan"]).status_code == 403


# ---- the phone app: points kept offline, stop and start again ----
def pt(ts, lon=91.871, lat=24.9):
    return dict(ts=ts.isoformat(), lon=lon, lat=lat, accuracy=8)


def send(world, who, points):
    return world["client"].post("/field/sr/pings", json={"points": points}, headers=who)


def test_offline_points_keep_their_own_times_and_a_repeat_adds_nothing(world, eng, track, day):
    check_in(eng, world, track["hasan"], day, 8, 50)
    at(day, 11)
    batch = [pt(bd(day, 10, 5)), pt(bd(day, 10)), pt(bd(day, 10)), pt(bd(day, 8, 55)), pt(bd(day, 12)), pt(bd(day, 10) - timedelta(days=9000))]
    r = send(world, track["h_hasan"], batch)
    assert r.json() == {"interval_s": 60, "stored": 3, "reason": None, "stop": False}, r.text  # not: repeat, future, too old
    assert send(world, track["h_hasan"], batch).json()["stored"] == 0
    p = world["client"].get(f"/field/live/{track['hasan']}", headers=world["h_a"]).json()["path"]
    assert [datetime.fromisoformat(x["ts"]) for x in p] == [bd(day, 8, 55), bd(day, 10), bd(day, 10, 5)]


def test_an_empty_batch_tells_the_phone_when_to_stop(world, eng, track, day):
    at(day, 10)
    assert send(world, track["h_hasan"], []).json()["reason"] == "not_checked_in"
    check_in(eng, world, track["hasan"], day)
    for hm, stop in (((8, 58), False), ((10, 0), False), ((18, 0), False), ((18, 1), True)):
        at(day, *hm)
        assert send(world, track["h_hasan"], []).json()["stop"] is stop, hm
    assert send(world, track["h_hasan"], [pt(bd(day, 17, 59))]).json()["stored"] == 1  # late, but recorded in office time


def test_leaving_the_market_while_offline_is_still_reported(world, eng, track, day):
    with eng.begin() as c:
        refresh_auto_fence(c, world["a"], track["market"])
    check_in(eng, world, track["hasan"], day)
    at(day, 13)
    far = START[0] + 0.1
    send(world, track["h_hasan"], [pt(bd(day, 10)), pt(bd(day, 11), far), pt(bd(day, 11, 30), far), pt(bd(day, 12))])
    a = rows(eng, "select ts, detail from alerts where salesman_id = :s and day = :d and kind = 'geofence_exit'", s=track["hasan"], d=day)
    assert len(a) == 1 and a[0]["ts"] == bd(day, 11)
    assert datetime.fromisoformat(a[0]["detail"]["returned_at"]) == bd(day, 12)


def test_stop_and_start_again(world, eng, track, day):
    cl, sr = world["client"], track["h_hasan"]

    def live():
        return next(s for s in cl.get("/field/live", headers=world["h_a"]).json()["srs"] if s["salesman_id"] == track["hasan"])["ended_at"]

    at(day, 15)
    assert cl.post("/field/sr/end-day", json={}, headers=sr).status_code == 409  # never started
    check_in(eng, world, track["hasan"], day)
    assert live() is None
    r = cl.post("/field/sr/end-day", json={"ts": bd(day, 14, 30).isoformat()}, headers=sr)  # tapped while offline
    assert datetime.fromisoformat(r.json()["ended_at"]) == bd(day, 14, 30) == datetime.fromisoformat(live())
    assert cl.post("/field/sr/end-day", json={}, headers=sr).json() == r.json()  # a second stop changes nothing
    assert cl.get("/field/sr/today", headers=sr).json()["ended_at"]
    j = send(world, sr, [pt(bd(day, 14)), pt(bd(day, 14, 45))]).json()
    assert (j["stored"], j["reason"], j["stop"]) == (1, "work_ended", True)
    assert ping(world, sr, lon=91.871, lat=24.901).json()["reason"] == "work_ended"
    assert cl.post("/field/sr/check-in", json={"lon": START[0], "lat": START[1]}, headers=sr).json()["result"] == "already"
    assert live() is None and send(world, sr, []).json()["stop"] is False
    at(day, 18, 30)
    assert datetime.fromisoformat(live()) == bd(day, 18)  # nobody tapped Stop: the office time ended the work


@pytest.mark.parametrize("path, body", [("pings", {"points": []}), ("end-day", {})])
def test_phone_app_endpoints_are_for_salesmen_only(world, track, path, body):
    cl = world["client"]
    assert cl.post(f"/field/sr/{path}", json=body).status_code == 401
    assert cl.post(f"/field/sr/{path}", json=body, headers=world["h_a"]).status_code == 403


def test_bad_points_are_422(world, track):
    for bad in ({}, {"points": [{"lon": 91, "lat": 24}]}, {"points": [pt(bd(DAY0, 10), 200)]}, {"points": [pt(bd(DAY0, 10))] * 201},
                {"points": [pt(bd(DAY0, 10)) | {"ts": "2028-05-01T10:00:00"}]}):
        assert world["client"].post("/field/sr/pings", json=bad, headers=track["h_hasan"]).status_code == 422, bad


def test_the_phone_app_gets_a_long_sign_in_and_office_roles_never(world, track):
    import jwt

    def hours(who):
        t = world["client"].post("/auth/login", json={"identifier": who, "password": world["pw"], "device": True}).json()["access_token"]
        c = jwt.decode(t, options={"verify_signature": False})
        return (c["exp"] - c["iat"]) / 3600

    assert (hours(track["hasan_email"]), hours("01722222222"), hours(world["a_email"])) == (720, 720, 8)


def test_the_way_to_the_market_or_a_shop_is_answered_and_not_stored(world, eng, track, day, monkeypatch):
    monkeypatch.setattr(directions, "road_way", lambda a, b: dict(km=1, minutes=1, kind="road", path=[list(a), list(b)]))
    cl, sr, me = world["client"], track["h_hasan"], dict(lon=88.856, lat=25.931)
    url = "/field/sr/directions"
    at(day, 7)  # before work and far away: the way is shown, and nothing is stored
    r = cl.post(url, headers=sr, json=me)
    assert r.status_code == 200 and r.json()["path"][1] == [91.87, 24.9] and r.json()["source_tag"] == "estimated"
    assert cl.post(url, headers=sr, json=me | dict(shop_id=track["shops"][1])).json()["path"][1] == [91.872, 24.9]
    assert rows(eng, "select 1 from location_pings where salesman_id = :s and ts::date = :d", s=track["hasan"], d=day) == []
    assert cl.post(url, headers=sr, json=me | dict(shop_id=track["stray"])).status_code == 403  # not on today's market
    assert cl.post(url, headers=track["h_bela"], json=me | dict(shop_id=track["shops"][1])).status_code in (403, 409)  # another company
    assert cl.post(url, headers=sr, json=dict(lon=200, lat=25)).status_code == 422
    assert cl.post(url, json=me).status_code == 401
    assert cl.post(url, headers=world["h_a"], json=me).status_code == 403
    at(day - timedelta(days=60), 10)
    assert cl.post(url, headers=sr, json=me).status_code == 409  # no market on that day
