"""The dealer's live view, the state of a salesman's phone, place lookup, how long positions stay, who looked at them."""
from datetime import datetime, time, timedelta, timezone

import pytest
from sqlalchemy import text
from tests.test_day_plan_api import D, _clock, clock, cl, get, plan, send, w  # noqa: F401  (fixtures)

from app.clock import DHAKA
from app.field.tracking import contact
from app.geo_place import address_of
from app.main import app
from app.routers import geo

LIVE = "/trade/dealer/live"
NOON = datetime(2027, 1, 1, 12, tzinfo=timezone.utc)


@pytest.mark.parametrize("market,came,ended,ago,want", [
    (False, False, False, None, "off"), (True, False, False, 1, "not_started"), (True, True, True, 1, "finished"),
    (True, True, False, 0, "online"), (True, True, False, 15, "online"), (True, True, False, 16, "no_contact"), (True, True, False, None, "no_contact")])
def test_contact_never_says_more_than_the_last_contact(market, came, ended, ago, want):
    assert contact(market, came, ended, None if ago is None else NOON - timedelta(minutes=ago), NOON, 15) == want


def test_the_address_goes_from_small_to_large_and_names_a_place_once():
    p = dict(near={"name": "Bazar"}, area="Ward 1", upazila=None, city="City", district="City")
    assert address_of(p) == "Bazar, Ward 1, City"
    assert address_of(dict(near=None, area="U", upazila="Z", city=None, district="D")) == "U, Z, D"


@pytest.fixture
def day(w):  # noqa: F811
    """Salesman 1 works today from 9 with shops a1 and a2; salesman 2 has no plan."""
    clock(D - timedelta(days=1), 12)
    plan(w, (w.sr[0], "A", ["a1", "a2"]), day=D)
    clock(D, 9)
    send(w, "s1", "POST", "/field/sr/check-in", {"lon": w.lon, "lat": w.lat})
    return w


def man(x, i=0):
    return next(m for m in get(x, "d1", LIVE)["salesmen"] if m["id"] == x.sr[i])


def test_live_list_shows_place_progress_and_what_waits_on_the_phone(day):
    clock(D, 10)
    send(day, "s1", "POST", "/field/sr/ping", {"lon": day.lon, "lat": day.lat, "accuracy": 8, "speed": 1.5, "heading": 90})
    send(day, "s1", "POST", "/field/sr/phone", {"waiting": 3, "refused": 1})
    m = man(day)
    assert (m["state"], m["shops"], m["done"], m["next_shop"], m["waiting"], m["refused"]) == ("online", 2, 0, "a1", 3, 1)
    assert (m["heading"], m["speed"], m["accuracy"]) == (90, 1.5, 8) and m["lon"] == pytest.approx(day.lon)
    v = send(day, "s1", "POST", "/field/sr/visits", {"shop_id": day.shop["a1"], "lon": day.lon, "lat": day.lat})
    assert man(day)["done"] == 0  # a visit that is still open is not done
    send(day, "s1", "POST", f"/field/sr/visits/{v['id']}/end", {"outcome": "no_need"})
    assert (man(day)["done"], man(day)["next_shop"]) == (1, "a2")
    other = man(day, 1)
    assert (other["state"], other["shops"], other["lon"], other["seen_at"]) == ("off", 0, None, None)
    clock(D, 10, 30)
    m = man(day)
    assert m["state"] == "no_contact" and m["waiting"] == 3 and datetime.fromisoformat(m["last_at"]).astimezone(DHAKA).time() == time(10)


def test_the_days_map_has_the_result_of_each_shop_and_is_written_down_once_an_hour(day):
    clock(D, 10)
    v = send(day, "s1", "POST", "/field/sr/visits", {"shop_id": day.shop["a1"], "lon": day.lon, "lat": day.lat})
    send(day, "s1", "POST", f"/field/sr/visits/{v['id']}/end", {"outcome": "no_need"})
    for _ in range(2):
        r = get(day, "d1", f"{LIVE}/{day.sr[0]}")
    assert [(s["name"], s["result"]) for s in r["map"]["shops"]] == [("a1", "no_order"), ("a2", None)]
    clock(D, 11, 30)
    get(day, "d1", f"{LIVE}/{day.sr[0]}")
    with day.eng.connect() as c:
        assert c.execute(text("select count(*) from location_views where salesman_id = :s"), {"s": day.sr[0]}).scalar() == 2


def test_incident_reaches_management_and_needs_words_for_other(day):
    url = f"{LIVE}/{day.sr[0]}/incident"
    send(day, "d1", "POST", url, {"what": "phone", "note": " broken "}, 201)
    send(day, "d1", "POST", url, {"what": "other"}, 422)
    send(day, "d1", "POST", url, {"what": "ghost"}, 422)
    with day.eng.connect() as c:
        assert c.execute(text("select detail from alerts where kind = 'phone_incident' and salesman_id = :s"), {"s": day.sr[0]}).scalars().all() \
            == [{"what": "phone", "note": "broken"}]


def test_only_the_own_dealer_sees_a_salesman(day):
    for m, path, body in (("GET", f"{LIVE}/{day.sr[0]}", None), ("POST", f"{LIVE}/{day.sr[0]}/incident", {"what": "phone"})):
        send(day, "d2", m, path, body, 404)
        send(day, "s1", m, path, body, 403)
        assert cl.request(m, path, json=body).status_code == 401
    assert [m["id"] for m in get(day, "d2", LIVE)["salesmen"]] == [day.sr[2]]
    get(day, "s1", LIVE, 403)
    assert cl.get(LIVE).status_code == 401


def test_the_phone_report_checks_its_numbers_and_its_role(day):
    send(day, "s1", "POST", "/field/sr/phone", {"waiting": -1}, 422)
    send(day, "d1", "POST", "/field/sr/phone", {"waiting": 0}, 403)
    assert cl.post("/field/sr/phone", json={"waiting": 0}).status_code == 401
    send(day, "s1", "POST", "/field/sr/ping", {"lon": day.lon, "lat": day.lat, "heading": 400}, 422)


def test_a_problem_sent_twice_counts_once(day):
    for _ in range(2):
        send(day, "s1", "POST", "/field/sr/problem", {"what": "road", "client_key": "k" * 12}, 201)
    with day.eng.connect() as c:
        assert c.execute(text("select count(*) from alerts where kind = 'problem_report' and salesman_id = :s"), {"s": day.sr[0]}).scalar() == 1


def test_old_positions_go_at_the_next_check_in_but_simulated_ones_stay(w):  # noqa: F811
    with w.eng.begin() as c:
        for ago, tag in ((91, "real"), (89, "real"), (200, "simulated")):
            c.execute(text("""insert into location_pings (company_id, salesman_id, ts, point, source_tag)
                              values (:c, :s, :t, st_setsrid(st_point(:x, :y), 4326), :g)"""),
                      dict(c=w.cid, s=w.sr[0], t=datetime.combine(D - timedelta(days=ago), time(12), DHAKA), x=w.lon, y=w.lat, g=tag))
    clock(D - timedelta(days=1), 12)
    plan(w, (w.sr[0], "A", ["a1"]), day=D)
    clock(D, 12)
    send(w, "s1", "POST", "/field/sr/check-in", {"lon": w.lon, "lat": w.lat})
    with w.eng.connect() as c:
        left = c.execute(text("select source_tag, ts from location_pings where salesman_id = :s order by ts"), {"s": w.sr[0]}).all()
    assert [r.source_tag for r in left] == ["simulated", "real"]


def test_place_needs_no_sign_in_and_says_when_it_does_not_know(w, monkeypatch):  # noqa: F811
    r = cl.get("/geo/place", params={"lon": w.lon, "lat": w.lat})
    assert r.status_code == 200 and r.json()["known"] and r.json()["area"] and r.json()["address"]
    sea = cl.get("/geo/place", params={"lon": 0, "lat": 0}).json()
    assert (sea["known"], sea["area"], sea["near"], sea["address"]) == (False, None, None, "")
    assert cl.get("/geo/place", params={"lon": 500, "lat": 0}).status_code == 422
    assert cl.get("/geo/place").status_code == 422
    monkeypatch.setattr(geo.PLACES, "full", lambda _k: True)
    assert cl.get("/geo/place", params={"lon": w.lon, "lat": w.lat}).status_code == 429


def test_a_fault_of_the_server_answers_with_json(monkeypatch):
    from fastapi.testclient import TestClient

    def broken(*_a):
        raise RuntimeError("secret detail")
    monkeypatch.setattr(geo, "describe", broken)
    r = TestClient(app, raise_server_exceptions=False).get("/geo/place", params={"lon": 1, "lat": 1})
    assert r.status_code == 500 and r.json()["detail"] and "secret" not in r.text
