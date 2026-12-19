"""C2: SR check-in, attendance and the attendance report (endpoints, tenancy, roles). The clock is set by the test."""
import secrets
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import text

from app import clock
from app.field.attendance import minutes_late
from app.field.checkin import BD
from app.main import app
from app.security import create_user

START = (91.8700, 24.9000)
DAY0 = date(2026, 12, 20)
METRE_LON = 1 / (111_320 * 0.9066)


def bd(day: date, h: int, m: int = 0) -> datetime:
    return datetime(day.year, day.month, day.day, h, m, tzinfo=BD).astimezone(timezone.utc)


def near(metres: float) -> dict:
    return {"lon": START[0] + metres * METRE_LON, "lat": START[1]}


@pytest.fixture(scope="module")
def field(world, eng):
    """Company A: market with a start point and 09:00 start, SRs Hasan and Rafi, a production user, a dealer user.
    Company B: its own SR with a market. Every test uses its own day so rows never collide."""
    f, pw = {"n": 0}, world["pw"]
    tag = secrets.token_hex(3)
    with eng.begin() as c:
        def market(cid, name, start=True):
            return c.execute(text("""insert into markets (company_id, name, start_point, start_radius_m, work_start, source_tag)
                values (:c, :n, case when :s then st_setsrid(st_makepoint(:lon, :lat), 4326) end, 100, '09:00', 'simulated')
                returning id"""), dict(c=cid, n=name, s=start, lon=START[0], lat=START[1])).scalar()

        def sr(cid, name, k):
            sid = c.execute(text("""insert into salesmen (company_id, ext_id, name, phone, attrs, source_tag)
                values (:c, :e, :n, :p, '{}', 'simulated') returning id"""),
                            dict(c=cid, e=f"{name}-{tag}", n=name, p="017" + str(secrets.randbelow(10**8)).zfill(8))).scalar()
            create_user(c, f"{name.lower()}-{tag}@test.local", pw, "sr", cid, salesman_id=sid)
            return sid, f"{name.lower()}-{tag}@test.local"

        f["market"], f["market_b"] = market(world["a"], "Colony Bazar", True), market(world["b"], "Zindabazar")
        f["no_start"] = market(world["a"], "Nowhere", False)
        f["hasan"], f["hasan_email"] = sr(world["a"], "Hasan", 1)
        f["rafi"], f["rafi_email"] = sr(world["a"], "Rafi", 2)
        f["bela"], f["bela_email"] = sr(world["b"], "Bela", 3)
        create_user(c, f"prod-{tag}@test.local", pw, "production", world["a"])
        did = c.execute(text("insert into dealers (company_id, code, name, source_tag) values (:c, 'D1', 'Dealer', 'simulated') "
                             "returning id"), {"c": world["a"]}).scalar()
        create_user(c, f"dealer-{tag}@test.local", pw, "dealer", world["a"], phone="01711111111", dealer_id=did)
    for k, email in (("hasan", f["hasan_email"]), ("rafi", f["rafi_email"]), ("bela", f["bela_email"]),
                     ("production", f"prod-{tag}@test.local"), ("dealer", "01711111111")):
        r = world["client"].post("/auth/login", json={"identifier": email, "password": pw})
        assert r.status_code == 200, r.text
        f[f"h_{k}"] = {"Authorization": f"Bearer {r.json()['access_token']}"}
    yield f
    app.dependency_overrides.pop(clock.now, None)


@pytest.fixture
def day(world, eng, field):
    """A fresh day with Hasan and Rafi assigned to the market, Bela to company B's market; the clock is set by `at`."""
    field["n"] += 1
    d = DAY0 + timedelta(days=field["n"])
    with eng.begin() as c:
        for cid, sid, mid in ((world["a"], field["hasan"], field["market"]), (world["a"], field["rafi"], field["market"]),
                              (world["b"], field["bela"], field["market_b"])):
            c.execute(text("insert into sr_assignments (salesman_id, day, company_id, market_id, source_tag) "
                           "values (:s, :d, :c, :m, 'simulated')"), dict(s=sid, d=d, c=cid, m=mid))
    return d


def at(d, h, m=0):
    app.dependency_overrides[clock.now] = lambda: bd(d, h, m)


def go(world, who, **body):
    return world["client"].post("/field/sr/check-in", json=body, headers=who)


def rows(eng, sql, **p):
    with eng.connect() as c:
        return c.execute(text(sql), p).mappings().all()


def test_fifty_metres_at_five_to_nine_is_on_time_with_an_alert(world, eng, field, day):
    at(day, 8, 55)
    r = go(world, field["h_hasan"], **near(50))
    assert r.status_code == 200, r.text
    j = r.json()
    assert (j["result"], j["status"], j["market"]) == ("on_time", "on_time", "Colony Bazar")
    assert j["distance_m"] == pytest.approx(50, rel=0.02)
    [row] = rows(eng, "select status, checked_in_at, source_tag from attendance where salesman_id = :s and day = :d",
                 s=field["hasan"], d=day)
    assert (row["status"], row["checked_in_at"]) == ("on_time", bd(day, 8, 55))
    [a] = rows(eng, "select kind, market_id, day, ts from alerts where salesman_id = :s and day = :d", s=field["hasan"], d=day)
    assert (a["kind"], a["market_id"], a["ts"]) == ("on_time_arrival", field["market"], bd(day, 8, 55))


def test_ten_past_nine_is_late_and_says_how_late(world, eng, field, day):
    at(day, 9, 10)
    assert go(world, field["h_hasan"], **near(50)).json()["result"] == "late"
    [a] = rows(eng, "select kind, detail from alerts where salesman_id = :s and day = :d", s=field["hasan"], d=day)
    assert (a["kind"], a["detail"]) == ("late_arrival", {"minutes_late": 10})


def test_five_hundred_metres_away_is_refused_and_writes_nothing(world, eng, field, day):
    at(day, 8, 55)
    r = go(world, field["h_hasan"], **near(500))
    assert r.status_code == 200 and r.json()["result"] == "too_far"
    assert r.json()["distance_m"] == pytest.approx(500, rel=0.02) and r.json()["radius_m"] == 100
    assert rows(eng, "select 1 from attendance where salesman_id = :s and day = :d", s=field["hasan"], d=day) == []
    assert rows(eng, "select 1 from alerts where salesman_id = :s and day = :d", s=field["hasan"], d=day) == []
    at(day, 8, 58)  # retry from the right place works
    assert go(world, field["h_hasan"], **near(20)).json()["result"] == "on_time"


def test_second_check_in_is_idempotent(world, eng, field, day):
    at(day, 8, 55)
    first = go(world, field["h_hasan"], **near(10)).json()
    at(day, 9, 30)
    again = go(world, field["h_hasan"], **near(900)).json()  # even from far away and late: nothing changes
    assert again["result"] == "already" and again["status"] == "on_time"
    assert again["checked_in_at"] == first["checked_in_at"]
    assert len(rows(eng, "select 1 from attendance where salesman_id = :s and day = :d", s=field["hasan"], d=day)) == 1
    assert len(rows(eng, "select 1 from alerts where salesman_id = :s and day = :d", s=field["hasan"], d=day)) == 1


def test_phone_clock_and_identity_in_the_body_are_ignored(world, eng, field, day):
    at(day, 8, 0)
    r = go(world, field["h_hasan"], **near(5), checked_in_at="2020-01-01T00:00:00Z", salesman_id=field["rafi"],
           company_id=str(world["b"]), status="late")
    assert r.json()["status"] == "on_time"
    assert rows(eng, "select checked_in_at from attendance where salesman_id = :s and day = :d", s=field["hasan"], d=day)[0]["checked_in_at"] == bd(day, 8)
    assert rows(eng, "select 1 from attendance where salesman_id = :s and day = :d", s=field["rafi"], d=day) == []


@pytest.mark.parametrize("body", [{}, {"lon": 91.8}, {"lat": 24.9}, {"lon": "abc", "lat": 24.9}, {"lon": None, "lat": 24.9},
                                  {"lon": 181, "lat": 24.9}, {"lon": 91.8, "lat": -91}, {"lon": "nan", "lat": 24.9}])
def test_check_in_without_a_valid_coordinate_is_422(world, eng, field, day, body):
    at(day, 8, 55)
    assert go(world, field["h_hasan"], **body).status_code == 422
    assert rows(eng, "select 1 from attendance where salesman_id = :s and day = :d", s=field["hasan"], d=day) == []


def test_no_assignment_and_no_start_point_are_409_with_a_message(world, eng, field, day):
    at(day + timedelta(days=400), 8, 55)  # a day nobody is assigned
    r = go(world, field["h_hasan"], **near(1))
    assert r.status_code == 409 and "assigned" in r.json()["detail"]
    at(day, 8, 55)
    with eng.begin() as c:
        c.execute(text("update sr_assignments set market_id = :m where salesman_id = :s and day = :d"),
                  dict(m=field["no_start"], s=field["hasan"], d=day))
    r = go(world, field["h_hasan"], **near(1))
    assert r.status_code == 409 and "starting point" in r.json()["detail"]


def test_today_shows_market_then_attendance(world, field, day):
    at(day, 8, 40)
    j = world["client"].get("/field/sr/today", headers=field["h_hasan"]).json()
    assert (j["name"], j["market"], j["attendance"], j["day"]) == ("Hasan", "Colony Bazar", None, str(day))
    go(world, field["h_hasan"], **near(1))
    assert world["client"].get("/field/sr/today", headers=field["h_hasan"]).json()["attendance"]["status"] == "on_time"
    at(day + timedelta(days=400), 8, 40)
    assert world["client"].get("/field/sr/today", headers=field["h_hasan"]).json()["market"] is None


def test_the_day_is_the_bangladesh_day(world, eng, field, day):
    at(day, 0, 30)  # 18:30 UTC the day before is already `day` in Bangladesh
    assert go(world, field["h_hasan"], **near(1)).json()["status"] == "on_time"
    assert rows(eng, "select day from attendance where salesman_id = :s order by day desc limit 1", s=field["hasan"])[0]["day"] == day


# ---------- roles and tenancy ----------
PATHS = [("post", "/field/sr/check-in", near(1)), ("get", "/field/sr/today", None)]


@pytest.mark.parametrize("method, path, body", PATHS)
def test_sr_endpoints_need_a_token(world, method, path, body):
    assert getattr(world["client"], method)(path, **({"json": body} if body else {})).status_code == 401


@pytest.mark.parametrize("who", ["h_a", "h_admin", "h_production", "h_dealer"])
@pytest.mark.parametrize("method, path, body", PATHS)
def test_only_an_sr_can_use_sr_endpoints(world, field, who, method, path, body):
    h = world.get(who) or field[who]
    assert getattr(world["client"], method)(path, headers=h, **({"json": body} if body else {})).status_code == 403


def test_an_sr_cannot_ask_for_another_company(world, field, day):
    at(day, 8, 55)
    r = world["client"].post(f"/field/sr/check-in?company_id={world['a']}", json=near(1), headers=field["h_bela"])
    assert r.status_code == 403


def test_another_companys_sr_is_checked_against_their_own_market(world, eng, field, day):
    at(day, 8, 55)
    assert go(world, field["h_bela"], **near(1)).json()["market"] == "Zindabazar"  # B's market, not A's
    assert rows(eng, "select 1 from attendance where company_id = :c and day = :d", c=world["b"], d=day)
    assert rows(eng, "select 1 from attendance where company_id = :c and day = :d", c=world["a"], d=day) == []


REPORT = "/field/reports/attendance"


def test_attendance_report_by_person_counts_assigned_present_on_time_late(world, field, day):
    at(day, 8, 55)
    go(world, field["h_hasan"], **near(5))
    at(day, 9, 20)
    go(world, field["h_rafi"], **near(5))
    g = lambda **p: world["client"].get(REPORT, params={"date_from": str(day), "date_to": str(day), **p}, headers=world["h_a"])  # noqa: E731
    r = g(group="person")
    assert r.status_code == 200, r.text
    by = {row["sr"]: row for row in r.json()["rows"]}
    assert {k: by["Hasan"][k] for k in ("assigned", "present", "on_time", "late")} == dict(assigned=1, present=1, on_time=1, late=0)
    assert {k: by["Rafi"][k] for k in ("assigned", "present", "on_time", "late")} == dict(assigned=1, present=1, on_time=0, late=1)
    assert "Bela" not in by  # company B's SR is invisible (tenancy)
    [area] = g(group="area").json()["rows"]
    assert (area["market"], area["assigned"], area["present"]) == ("Colony Bazar", 2, 2)
    assert g(group="region").status_code == 200
    assert g(format="csv").text.startswith("\ufeff")
    assert g(group="nope").status_code == 422
    assert g(q="hasan", group="person").json()["rows"][0]["sr"] == "Hasan"


def test_absent_is_assigned_minus_present(world, field, day):
    at(day, 8, 55)
    go(world, field["h_hasan"], **near(5))
    r = world["client"].get(REPORT, params={"date_from": str(day), "date_to": str(day), "group": "overall"}, headers=world["h_a"]).json()
    [row] = r["rows"]
    assert (row["assigned"], row["present"]) == (2, 1)


def test_report_roles_and_tenancy(world, field, day):
    c = world["client"]
    assert c.get(REPORT).status_code == 401
    for who in ("h_hasan", "h_admin", "h_production", "h_dealer"):
        assert c.get(REPORT, headers=world.get(who) or field[who]).status_code == 403
    assert c.get(REPORT, params={"company_id": str(world["b"])}, headers=world["h_a"]).status_code == 403


def test_minutes_late():
    assert minutes_late(bd(DAY0, 9, 10), datetime(2026, 1, 1, 9, 0).time()) == 10
    assert minutes_late(bd(DAY0, 9, 0), datetime(2026, 1, 1, 9, 0).time()) == 0
