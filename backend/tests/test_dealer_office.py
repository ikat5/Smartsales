"""Work starts at the dealer's office; the dealer, not the company, watches the hours. Company of test_day_plan_api."""
from datetime import timedelta

import pytest
from sqlalchemy import text

from tests.test_day_plan_api import D, _clock, cl, clock, get, plan, send, w  # noqa: F401

FAR = 0.02  # degrees, about 2 km north of the market


@pytest.fixture
def office(w):  # noqa: F811
    """The office is 2 km from the market, and salesman 1 has two shops today."""
    clock(D, 7)
    send(w, "d1", "PUT", "/trade/dealer/office", {"lon": w.lon, "lat": w.lat + FAR})
    plan(w, (w.sr[0], "A", ["a1", "a2"]), day=D)
    clock(D, 8, 30)
    return w


def go(w, lat):  # noqa: F811
    return send(w, "s1", "POST", "/field/sr/check-in", {"lon": w.lon, "lat": lat})


def test_work_starts_at_the_office_and_the_dealer_sees_the_place_at_once(office):
    assert get(office, "s1", "/field/sr/today")["start"] == "D1"
    assert get(office, "s1", "/field/sr/route-map")["start"]["lat"] == pytest.approx(office.lat + FAR)
    no = go(office, office.lat + FAR / 2)
    assert (no["result"], no["radius_m"]) == ("too_far", 100)
    assert go(office, office.lat + FAR)["result"] == "on_time"
    assert send(office, "s1", "POST", "/field/sr/ping", {"lon": office.lon, "lat": office.lat + FAR, "accuracy": 9})["stored"] is True
    d = get(office, "d1", "/trade/dealer/live")
    man = next(m for m in d["salesmen"] if m["id"] == office.sr[0])
    assert man["state"] == "online" and man["lat"] == pytest.approx(office.lat + FAR) and d["office"]["name"] == "D1"


def test_the_start_point_of_the_market_still_counts(office):
    assert go(office, office.lat)["result"] == "on_time"


def test_an_office_is_enough_when_the_market_has_no_start_point(w):  # noqa: F811
    with w.eng.begin() as c:
        c.execute(text("update markets set start_point = null where id = :m"), {"m": w.mk["A"]})
    plan(w, (w.sr[0], "A", ["a1"]), day=D, code=422)
    send(w, "d1", "PUT", "/trade/dealer/office", {"lon": w.lon, "lat": w.lat})
    plan(w, (w.sr[0], "A", ["a1"]), day=D)
    assert go(w, w.lat)["result"] == "late"


def test_the_way_from_the_office_is_not_leaving_the_market_but_a_later_exit_is(office):
    with office.eng.begin() as c:
        c.execute(text("update markets set fence = st_buffer(start_point, 0.005) where id = :m"), {"m": office.mk["A"]})
    go(office, office.lat + FAR)

    def ping(h, m, lat):
        clock(D, h, m)
        assert send(office, "s1", "POST", "/field/sr/ping", {"lon": office.lon, "lat": lat})["stored"]
        return get(office, "d1", "/trade/dealer/attendance?days=1")["salesmen"][0]["outs"]
    assert ping(9, 5, office.lat + FAR) == 0 and ping(9, 40, office.lat) == 0
    assert ping(11, 0, office.lat + FAR) == 1
    ping(11, 30, office.lat)
    m = get(office, "d1", "/trade/dealer/attendance?days=1")["salesmen"][0]
    assert (m["present"], m["late"], m["absent"], m["days"][0]["status"]) == (1, 0, 0, "on_time") and m["days"][0]["outs"][0]["back"]
    assert get(office, "boss", "/alerts")["items"] == []  # the dealer watches this, not the company


def test_a_day_without_a_start_is_waiting_today_and_absent_later(office):
    assert get(office, "d1", "/trade/dealer/attendance")["salesmen"][0]["days"][0]["status"] == "waiting"
    clock(D + timedelta(days=1), 9)
    a = get(office, "d1", "/trade/dealer/attendance")
    assert a["salesmen"][0]["absent"] == 1 and len(a["salesmen"]) == 2  # only the own men
    assert get(office, "d2", "/trade/dealer/attendance")["salesmen"][0]["days"] == []


def test_who_may_do_what(w):  # noqa: F811
    assert cl.get("/trade/dealer/attendance").status_code == 401
    for who in ("boss", "s1"):
        get(w, who, "/trade/dealer/attendance", 403)
        send(w, who, "PUT", "/trade/dealer/office", {"lon": 91, "lat": 24}, 403)
    get(w, "d1", "/trade/dealer/attendance?days=0", 422)
    send(w, "d1", "PUT", "/trade/dealer/office", {"lon": 191, "lat": 24}, 422)


def test_the_company_map_has_borders_and_a_hint_for_a_dealer_without_a_place(w):  # noqa: F811
    d = get(w, "boss", "/trade/territories")
    one = next(x for x in d["dealers"] if x["id"] == w.d1)
    assert one["lon"] is None and one["near"]["lat"] == pytest.approx(w.lat, abs=0.01) and "fence" in d["markets"][0]
    send(w, "d1", "PUT", "/trade/dealer/office", {"lon": w.lon, "lat": w.lat})
    one = next(x for x in get(w, "boss", "/trade/territories")["dealers"] if x["id"] == w.d1)
    assert one["lon"] == pytest.approx(w.lon) and one["near"] is None and one["active"]
