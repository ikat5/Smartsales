"""C6: visit time alerts, the company's planned time and tolerance, and visit time against orders (endpoints, tenancy, roles)."""
# ruff: noqa: F811  (the C3 fixture `f` is reused by import)
from datetime import timedelta

import pytest
from sqlalchemy import text

from app.field.visit_alerts import alert_on_end
from tests.test_field_orders import DAY0, at, bd, end, f, line, open_visit, rows  # noqa: F401

SETTINGS = "/field/settings/visit-time"
REPORT = "/field/reports/visit-time"


def visit(world, f, d, minutes, shop=0, who="h_hasan", lines=()):
    """Open a visit at 10:00 and end it `minutes` later (the server's clock decides both times)."""
    at(d, 10, 0)
    v = open_visit(world, f[who], f["shops"][shop]).json()["id"]
    at(d, 10, minutes)
    r = end(world, f[who], v, lines)
    assert r.status_code == 200, r.text
    return v


def alerts(eng, sr, d):
    return rows(eng, "select kind, detail, market_id, source_tag from alerts where salesman_id = :s and day = :d "
                     "and kind in ('visit_short', 'visit_long') order by id", s=sr, d=d)


@pytest.fixture
def day(world, eng, f):
    """A fresh day, far from the C3 test days (they share the company), with Hasan and Rafi on the market."""
    f["n"] += 1
    d = DAY0 + timedelta(days=400 + f["n"])
    with eng.begin() as c:
        for sid in (f["hasan"], f["rafi"]):
            c.execute(text("insert into sr_assignments (salesman_id, day, company_id, market_id, source_tag) "
                           "values (:s, :d, :c, :m, 'simulated')"), dict(s=sid, d=d, c=world["a"], m=f["market"]))
            c.execute(text("insert into attendance (salesman_id, day, company_id, checked_in_at, status, point, distance_m, source_tag) "
                           "values (:s, :d, :c, :at, 'on_time', st_setsrid(st_point(91.8, 24.9), 4326), 0, 'simulated')"), dict(s=sid, d=d, c=world["a"], at=bd(d, 8)))  # work has started
    return d


@pytest.fixture(autouse=True)
def default_settings(world, eng):
    with eng.begin() as c:
        c.execute(text("update companies set profile = '{}' where id in (:a, :b)"), {"a": world["a"], "b": world["b"]})


# ---- alerts when a visit ends ------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("minutes, kind", [(9, "visit_short"), (31, "visit_long"), (25, None), (10, None), (30, None), (20, None)])
def test_alert_by_visit_minutes_with_planned_20_and_tolerance_10(world, eng, f, day, minutes, kind):
    visit(world, f, day, minutes)
    got = alerts(eng, f["hasan"], day)
    assert [a["kind"] for a in got] == ([kind] if kind else [])
    if kind:
        assert got[0]["detail"]["minutes"] == minutes and got[0]["detail"]["planned_min"] == 20
        assert got[0]["detail"]["shop"] == "Shop 1" and got[0]["market_id"] == f["market"]


def test_short_visit_with_an_order_and_a_cancelled_visit_both_alert(world, eng, f, day):
    visit(world, f, day, 5, shop=0, lines=[line(f["p1"], 2)])
    visit(world, f, day, 40, shop=1)
    assert [a["kind"] for a in alerts(eng, f["hasan"], day)] == ["visit_short", "visit_long"]


def test_company_setting_overrides_the_default(world, eng, f, day):
    with eng.begin() as c:
        c.execute(text("update companies set profile = jsonb_build_object('planned_visit_min', 10, 'visit_tolerance_min', 2) "
                       "where id = :a"), {"a": world["a"]})
    visit(world, f, day, 9)  # fine with planned 10 / tolerance 2
    visit(world, f, day, 13, shop=1)  # long: 10 + 2 < 13
    assert [a["kind"] for a in alerts(eng, f["hasan"], day)] == ["visit_long"]


def test_an_alerting_failure_never_loses_the_order(world, eng, f, day, monkeypatch, caplog):
    def boom(*a, **k):
        raise RuntimeError("alert broke")
    monkeypatch.setattr("app.field.orders.alert_on_end", boom)
    at(day, 10, 0)
    v = open_visit(world, f["h_hasan"], f["shops"][0]).json()["id"]
    at(day, 10, 5)  # a short visit that would have alerted
    r = end(world, f["h_hasan"], v, [line(f["p1"], 3)])
    assert r.status_code == 200, r.text
    assert rows(eng, "select left_at from visits where id = :v", v=v)[0]["left_at"] is not None
    [o] = rows(eng, "select id from orders where visit_id = :v", v=v)
    assert len(rows(eng, "select 1 from order_lines where order_id = :o", o=o["id"])) == 1
    assert alerts(eng, f["hasan"], day) == []
    assert "alert broke" in caplog.text


def test_one_alert_per_visit_even_if_the_hook_runs_twice(world, eng, f, day):
    v = visit(world, f, day, 5)
    with eng.begin() as c:
        alert_on_end(c, world["a"], f["hasan"], v, f["market"], "simulated")
    assert len(alerts(eng, f["hasan"], day)) == 1


def test_an_uploaded_visit_without_left_at_never_alerts(world, eng, f, day):
    with eng.begin() as c:
        v = c.execute(text("insert into visits (company_id, salesman_id, shop_id, visit_ts, source_tag) values (:c, :s, :sh, :t, 'real') "
                           "returning id"), dict(c=world["a"], s=f["hasan"], sh=f["shops"][0], t=bd(day, 10))).scalar()
        alert_on_end(c, world["a"], f["hasan"], v, f["market"], "real")
    assert alerts(eng, f["hasan"], day) == []


# ---- settings -----------------------------------------------------------------------------------------------------------------

def test_settings_default_then_set_then_invalid(world, f):
    c, h = world["client"], world["h_a"]
    assert c.get(SETTINGS, headers=h).json() == {"planned_visit_min": 20, "visit_tolerance_min": 10, "default": True}
    r = c.put(SETTINGS, json={"planned_visit_min": 15, "visit_tolerance_min": 5}, headers=h)
    assert r.status_code == 200, r.text
    assert c.get(SETTINGS, headers=h).json() == {"planned_visit_min": 15, "visit_tolerance_min": 5, "default": False}
    assert c.get(SETTINGS, headers=world["h_b"]).json()["planned_visit_min"] == 20  # company B keeps its own
    for bad in ({"planned_visit_min": 0, "visit_tolerance_min": 5}, {"planned_visit_min": 15, "visit_tolerance_min": -1},
                {"planned_visit_min": "x", "visit_tolerance_min": 5}, {"planned_visit_min": 15}, {"planned_visit_min": 5000, "visit_tolerance_min": 1}):
        assert c.put(SETTINGS, json=bad, headers=h).status_code == 422, bad
    assert c.get(SETTINGS, headers=h).json()["planned_visit_min"] == 15  # a bad request changed nothing


def test_settings_roles_and_tenancy(world, f):
    c = world["client"]
    body = {"planned_visit_min": 15, "visit_tolerance_min": 5}
    assert c.get(SETTINGS).status_code == 401 and c.put(SETTINGS, json=body).status_code == 401
    for who in ("h_hasan", "h_production", "h_dealer"):
        assert c.get(SETTINGS, headers=f[who]).status_code == 403 and c.put(SETTINGS, json=body, headers=f[who]).status_code == 403
    assert c.get(SETTINGS, headers=world["h_admin"]).status_code == 403 and c.put(SETTINGS, json=body, headers=world["h_admin"]).status_code == 403
    assert c.get(SETTINGS, params={"company_id": str(world["b"])}, headers=world["h_a"]).status_code == 403


# ---- the report ---------------------------------------------------------------------------------------------------------------

def get(world, **p):
    return world["client"].get(REPORT, params=p, headers=world["h_a"])


def test_report_shows_minutes_next_to_order_value_by_sr_area_and_region(world, f, day):
    visit(world, f, day, 12, shop=0, lines=[line(f["p1"], 10)])  # 105.00
    visit(world, f, day, 30, shop=1)  # no order
    visit(world, f, day, 20, shop=0, who="h_rafi", lines=[line(f["p2"], 4)])  # 100.00
    rng = dict(date_from=str(day), date_to=str(day))
    by = {r["sr"]: r for r in get(world, group="person", **rng).json()["rows"]}
    assert (by["Hasan"]["visits"], by["Hasan"]["minutes"], by["Hasan"]["order_value"], by["Hasan"]["value_per_visit"]) == (2, 21, 105, 52.5)
    assert (by["Rafi"]["visits"], by["Rafi"]["order_value"]) == (1, 100)
    assert "Bela" not in by  # company B's SR is invisible
    [area] = get(world, group="area", **rng).json()["rows"]
    assert (area["market"], area["visits"], area["order_value"]) == ("Colony Bazar", 3, 205)
    assert get(world, group="region", **rng).status_code == 200
    assert get(world, group="overall", **rng).json()["rows"][0]["visits"] == 3
    assert get(world, format="csv", group="person", **rng).text.startswith("\ufeff")
    assert get(world, group="nope", **rng).status_code == 422
    assert get(world, group="person", q="rafi", **rng).json()["rows"][0]["sr"] == "Rafi"


def test_report_ignores_visits_that_never_ended(world, eng, f, day):
    at(day, 10, 0)
    open_visit(world, f["h_hasan"], f["shops"][0])
    assert get(world, group="overall", date_from=str(day), date_to=str(day)).json()["rows"] == []


def test_report_roles_and_tenancy(world, f):
    c = world["client"]
    assert c.get(REPORT).status_code == 401
    for who in ("h_hasan", "h_production", "h_dealer"):
        assert c.get(REPORT, headers=f[who]).status_code == 403
    assert c.get(REPORT, headers=world["h_admin"]).status_code == 403
    assert c.get(REPORT, params={"company_id": str(world["b"])}, headers=world["h_a"]).status_code == 403
