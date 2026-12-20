"""C5: geo-fence breach alerts opened and closed by the ping, the breach report and the red mark on the live list."""
import secrets
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import text

from app import clock
from app.field.checkin import BD
from app.main import app
from app.security import create_user

START = (91.8700, 24.9000)
DAY0 = date(2024, 9, 1)  # past days, so an open breach closes at work end, and apart from the tracking tests' days
FENCE = "POLYGON((91.86 24.89, 91.88 24.89, 91.88 24.91, 91.86 24.91, 91.86 24.89))"
IN, OUT = 91.871, 91.95
REPORT = "/field/reports/breaches"
ALERTS = """select id, ts, detail, route_id, market_id, source_tag from alerts
            where company_id = :c and salesman_id = :s and kind = 'geofence_exit' and day = :d order by id"""


def bd(day: date, h: int, m: int = 0) -> datetime:
    return datetime(day.year, day.month, day.day, h, m, tzinfo=BD).astimezone(timezone.utc)


def at(d, h, m=0):
    app.dependency_overrides[clock.now] = lambda: bd(d, h, m)


def rows(eng, sql, **p):
    with eng.connect() as c:
        return c.execute(text(sql), p).mappings().all()


def ping(world, who, **body):
    return world["client"].post("/field/sr/ping", json=body, headers=who)


@pytest.fixture(scope="module")
def track(world, eng):
    """Company A: a fenced market 09:00-18:00 with route R1 of two shops, SRs Hasan and Rafi, other roles. Company B: Bela."""
    f, pw, tag = {"n": 0}, world["pw"], secrets.token_hex(3)
    with eng.begin() as c:
        c.execute(text("insert into admin_units (id, level, name, is_base_unit, stats, geom_tag) values (:w, 'ward', :w, false, '{}', 'simulated')"),
                  {"w": f"brc-{tag}"})

        def market(cid, name):
            return c.execute(text("""insert into markets (company_id, name, start_point, start_radius_m, work_start, work_end, source_tag)
                values (:c, :n, st_setsrid(st_makepoint(:lon, :lat), 4326), 100, '09:00', '18:00', 'simulated') returning id"""),
                             dict(c=cid, n=name, lon=START[0], lat=START[1])).scalar()

        def sr(cid, name, phone):
            sid = c.execute(text("""insert into salesmen (company_id, ext_id, name, phone, attrs, source_tag)
                values (:c, :e, :n, :p, '{}', 'simulated') returning id"""), dict(c=cid, e=f"{name}-{tag}", n=name, p=phone)).scalar()
            create_user(c, f"{name.lower()}-{tag}@brc.local", pw, "sr", cid, salesman_id=sid)
            return sid, f"{name.lower()}-{tag}@brc.local"

        f["market"], f["market_b"] = market(world["a"], "Colony Bazar"), market(world["b"], "Zindabazar")
        f["shops"] = [c.execute(text("""insert into shops (company_id, source, ext_id, name, union_or_ward_id, upazila_id, h3, gps_imputed,
            attrs, source_tag, geom) values (:c, 'upload', :e, :n, :w, 'u', 'h', false, '{}', 'simulated',
            st_setsrid(st_makepoint(:lon, :lat), 4326)) returning id"""),
                                dict(c=world["a"], e=f"{tag}-{k}", n=f"Shop {k}", w=f"brc-{tag}", lon=START[0] + k / 1000, lat=START[1])).scalar()
                      for k in (1, 2)]
        route = c.execute(text("insert into routes (company_id, market_id, name, source_tag) values (:c, :m, 'R1', 'simulated') returning id"),
                          dict(c=world["a"], m=f["market"])).scalar()
        for seq, sid in enumerate(f["shops"], 1):
            c.execute(text("insert into route_shops (route_id, shop_id, company_id, seq, source_tag) values (:r, :s, :c, :q, 'simulated')"),
                      dict(r=route, s=sid, c=world["a"], q=seq))
        f["route"] = route
        f["hasan"], f["hasan_email"] = sr(world["a"], "Hasan", "01712000001")
        f["rafi"], f["rafi_email"] = sr(world["a"], "Rafi", "01712000002")
        f["bela"], f["bela_email"] = sr(world["b"], "Bela", "01712000003")
        create_user(c, f"prod-{tag}@brc.local", pw, "production", world["a"])
        did = c.execute(text("insert into dealers (company_id, code, name, source_tag) values (:c, :k, 'Dealer', 'simulated') returning id"),
                        {"c": world["a"], "k": f"B{tag}"}).scalar()
        create_user(c, f"dealer-{tag}@brc.local", pw, "dealer", world["a"], phone="01722222233", dealer_id=did)
    for k, email in (("hasan", f["hasan_email"]), ("rafi", f["rafi_email"]), ("production", f"prod-{tag}@brc.local"), ("dealer", "01722222233")):
        r = world["client"].post("/auth/login", json={"identifier": email, "password": pw})
        assert r.status_code == 200, r.text
        f[f"h_{k}"] = {"Authorization": f"Bearer {r.json()['access_token']}"}
    yield f
    app.dependency_overrides.pop(clock.now, None)
    with eng.begin() as c:
        c.execute(text("delete from shops where upazila_id = 'u' and union_or_ward_id = :w"), {"w": f"brc-{tag}"})
        c.execute(text("delete from admin_units where id = :w"), {"w": f"brc-{tag}"})


def check_in(eng, world, sid, d):
    with eng.begin() as c:
        c.execute(text("""insert into attendance (salesman_id, day, company_id, checked_in_at, status, point, distance_m, source_tag)
            values (:s, :d, :c, :t, 'on_time', st_setsrid(st_makepoint(:lon, :lat), 4326), 0, 'simulated')"""),
                  dict(s=sid, d=d, c=world["a"], t=bd(d, 8, 55), lon=START[0], lat=START[1]))


def add_visit(eng, world, sid, ts, shop):
    with eng.begin() as c:
        c.execute(text("insert into visits (company_id, salesman_id, shop_id, visit_ts, source_tag) values (:c, :s, :h, :t, 'simulated')"),
                  dict(c=world["a"], s=sid, h=shop, t=ts))


@pytest.fixture
def day(world, eng, track):
    """A fresh day: Hasan and Rafi assigned to the fenced market, Bela to company B's, all but Bela checked in."""
    track["n"] += 1
    d = DAY0 + timedelta(days=track["n"])
    with eng.begin() as c:
        c.execute(text("update markets set fence = st_geomfromtext(:f, 4326) where id = :m"), dict(f=FENCE, m=track["market"]))
        for cid, sid, mid in ((world["a"], track["hasan"], track["market"]), (world["a"], track["rafi"], track["market"]),
                              (world["b"], track["bela"], track["market_b"])):
            c.execute(text("insert into sr_assignments (salesman_id, day, company_id, market_id, source_tag) "
                           "values (:s, :d, :c, :m, 'simulated')"), dict(s=sid, d=d, c=cid, m=mid))
    check_in(eng, world, track["hasan"], d)
    check_in(eng, world, track["rafi"], d)
    return d


def go(world, track, d, h, m, lon, who="hasan"):
    at(d, h, m)
    r = ping(world, track[f"h_{who}"], lon=lon, lat=START[1])
    assert r.status_code == 200, r.text
    return r.json()


def breaches(world, track, d, **params):
    r = world["client"].get(REPORT, params=dict(date_from=d, date_to=d, group="person") | params, headers=world["h_a"])
    assert r.status_code == 200, r.text
    return r.json()


def test_leaving_at_12_and_returning_at_13_10_is_one_70_minute_breach(world, eng, track, day):
    go(world, track, day, 11, 59, IN)
    go(world, track, day, 12, 0, OUT)
    go(world, track, day, 12, 1, OUT)  # still out: no second alert
    go(world, track, day, 12, 30, OUT)
    [a] = rows(eng, ALERTS, c=world["a"], s=track["hasan"], d=day)
    assert a["ts"] == bd(day, 12) and a["market_id"] == track["market"] and "returned_at" not in a["detail"]
    go(world, track, day, 13, 10, IN)
    go(world, track, day, 13, 11, IN)
    [a] = rows(eng, ALERTS, c=world["a"], s=track["hasan"], d=day)
    assert a["detail"] == {"returned_at": bd(day, 13, 10).isoformat()}
    [r] = breaches(world, track, day)["rows"]
    assert (r["sr"], r["time_out"], r["time_back"], r["minutes"], r["breaches"]) == ("Hasan", "12:00", "13:10", 70, 1)


def test_leaving_again_opens_a_second_alert_and_other_srs_are_separate(world, eng, track, day):
    go(world, track, day, 10, 0, OUT)
    go(world, track, day, 10, 20, IN)
    go(world, track, day, 11, 0, OUT)
    go(world, track, day, 10, 5, OUT, who="rafi")
    assert len(rows(eng, ALERTS, c=world["a"], s=track["hasan"], d=day)) == 2
    assert len(rows(eng, ALERTS, c=world["a"], s=track["rafi"], d=day)) == 1
    j = breaches(world, track, day)["rows"]
    assert sorted((r["sr"], r["time_out"], r["time_back"]) for r in j) == [
        ("Hasan", "10:00", "10:20"), ("Hasan", "11:00", "Not back"), ("Rafi", "10:05", "Not back")]


def test_pings_after_work_end_and_inside_pings_give_no_breach(world, eng, track, day):
    go(world, track, day, 10, 0, IN)
    assert go(world, track, day, 18, 1, OUT)["reason"] == "after_work_end"
    assert rows(eng, ALERTS, c=world["a"], s=track["hasan"], d=day) == []
    assert breaches(world, track, day)["rows"] == []


def test_a_breach_still_open_at_work_end_closes_at_work_end_in_the_report(world, eng, track, day):
    go(world, track, day, 17, 0, OUT)
    go(world, track, day, 18, 30, OUT)  # dropped: after work end
    [r] = breaches(world, track, day)["rows"]
    assert (r["time_out"], r["time_back"], r["minutes"]) == ("17:00", "Not back", 60)


def test_the_alert_records_the_current_route_from_the_last_visit(world, eng, track, day):
    add_visit(eng, world, track["hasan"], bd(day, 9, 30), track["shops"][0])
    go(world, track, day, 10, 0, OUT)
    [a] = rows(eng, ALERTS, c=world["a"], s=track["hasan"], d=day)
    assert a["route_id"] == track["route"]
    assert breaches(world, track, day)["rows"][0]["route"] == "R1"


def test_a_market_without_a_fence_gives_no_breach_and_a_warning(world, eng, track, day):
    with eng.begin() as c:
        c.execute(text("update markets set fence = null where id = :m"), dict(m=track["market"]))
    go(world, track, day, 10, 0, OUT)
    assert rows(eng, ALERTS, c=world["a"], s=track["hasan"], d=day) == []
    j = breaches(world, track, day)
    assert j["rows"] == [] and "Colony Bazar" in j["warnings"][0] and "no fence" in j["warnings"][0]


def test_live_list_marks_an_sr_outside_the_fence_until_back(world, track, day):
    def flags():
        srs = world["client"].get("/field/live", headers=world["h_a"]).json()["srs"]
        return {s["name"]: s["outside_fence"] for s in srs}
    go(world, track, day, 10, 0, OUT)
    go(world, track, day, 10, 5, IN, who="rafi")
    assert flags() == {"Hasan": True, "Rafi": False}
    go(world, track, day, 10, 30, IN)
    at(day, 10, 31)
    assert flags() == {"Hasan": False, "Rafi": False}


def test_report_groups_search_csv_and_tenancy(world, eng, track, day):
    go(world, track, day, 10, 0, OUT)
    go(world, track, day, 11, 0, IN)
    a = breaches(world, track, day, group="area")["rows"]
    assert [(r["market"], r["minutes"]) for r in a] == [("Colony Bazar", 60)]
    assert len(breaches(world, track, day, group="region")["rows"]) == 1
    assert breaches(world, track, day, q="rafi")["rows"] == []
    r = world["client"].get(REPORT, params=dict(date_from=day, date_to=day, format="csv"), headers=world["h_a"])
    assert r.status_code == 200 and r.text.startswith("\ufeff") and "Hasan" in r.text
    j = world["client"].get(REPORT, params=dict(date_from=day, date_to=day), headers=world["h_b"]).json()
    assert j["rows"] == [] and all("Colony" not in w for w in j["warnings"])  # company B sees none of company A's rows or markets


def test_report_401_403_422(world, track, day):
    c = world["client"]
    assert c.get(REPORT).status_code == 401
    for who in (world["h_admin"], track["h_dealer"], track["h_production"], track["h_hasan"]):
        assert c.get(REPORT, headers=who).status_code == 403
    assert c.get(REPORT, params={"group": "nope"}, headers=world["h_a"]).status_code == 422
    assert c.get(REPORT, params={"date_from": "x"}, headers=world["h_a"]).status_code == 422



def test_pings_arriving_together_open_only_one_alert(world, eng, track, day):
    from concurrent.futures import ThreadPoolExecutor
    at(day, 10, 0)
    with ThreadPoolExecutor(6) as pool:
        codes = list(pool.map(lambda _: ping(world, track["h_hasan"], lon=OUT, lat=START[1]).status_code, range(6)))
    assert codes == [200] * 6
    assert len(rows(eng, ALERTS, c=world["a"], s=track["hasan"], d=day)) == 1


def test_a_failing_breach_check_still_keeps_the_ping(world, eng, track, day, monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("alerting bug")
    monkeypatch.setattr("app.field.tracking_api.sync_breach", boom)
    assert go(world, track, day, 10, 0, OUT)["stored"] is True
    assert len(rows(eng, "select id from location_pings where company_id = :c and salesman_id = :s and ts = :t",
                    c=world["a"], s=track["hasan"], t=bd(day, 10))) == 1
    assert rows(eng, ALERTS, c=world["a"], s=track["hasan"], d=day) == []
