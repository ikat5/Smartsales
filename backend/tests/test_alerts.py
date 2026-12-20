"""F4: alerts API, alert report and the ERP seed command. The first tests need no database."""
import csv
import io
import secrets
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import text

from app import clock
from app.alerts import KINDS, REPORT_SQL, mark_seen, unread_count, write_alert
from app.report_frame import SHOP_REGION, ReportQuery, fetch

NOON = datetime(2026, 12, 20, 6, 0, tzinfo=timezone.utc)  # 12:00 in Bangladesh


def test_today_is_the_bangladesh_date():
    assert clock.today(datetime(2026, 12, 19, 17, 59, tzinfo=timezone.utc)) == date(2026, 12, 19)
    assert clock.today(datetime(2026, 12, 19, 18, 0, tzinfo=timezone.utc)) == date(2026, 12, 20)


@pytest.mark.parametrize("change, message", [
    ({"kind": "party"}, "Unknown alert kind 'party'"), ({"source_tag": "guess"}, "source_tag must be one of"),
    ({"ts": datetime(2026, 12, 20, 12, 0)}, "time zone")])
def test_write_alert_rejects_bad_input(change, message):
    with pytest.raises(ValueError, match=message):
        write_alert(None, "c", **{**dict(kind="late_arrival", ts=NOON, source_tag="real"), **change})


def test_seed_command_calls_every_lane(monkeypatch, capsys):
    from simulator.erp import __main__ as erp

    class Conn:
        def __init__(self, company): self.company = company
        def execute(self, *_): return self
        def scalar(self): return self.company
        def __enter__(self): return self
        def __exit__(self, *_): pass

    calls = []
    monkeypatch.setattr(erp, "SEEDERS", {k: lambda conn, cid, k=k: calls.append((k, cid)) or {} for k in erp.SEEDERS})
    monkeypatch.setitem(erp.SEEDERS, "trade", lambda conn, cid: {"dealers": 2})
    for company in ("c1", None):
        monkeypatch.setattr(erp, "get_engine", lambda company=company: type("E", (), {"begin": lambda _: Conn(company)})())
        if company:
            erp.main(["--company", "demo"])
            assert calls == [("factory", "c1"), ("field", "c1"), ("dealer_orders", "c1")]
            assert capsys.readouterr().out == "factory: nothing to seed yet\ntrade: dealers 2\nfield: nothing to seed yet\ndealer_orders: nothing to seed yet\n"
        else:
            with pytest.raises(SystemExit, match="No company has the slug 'nope'"):
                erp.main(["--company", "nope"])


# ---------- with the database ----------
@pytest.fixture(scope="module")
def seeded(world, eng):
    """Company A: one SR, one market and three alerts (two on 20 December, one the day before). Company B: one alert."""
    with eng.begin() as c:
        sr = c.execute(text("""insert into salesmen (company_id, ext_id, name, phone, attrs, source_tag)
                               values (:c, 'M1', 'Hasan', :p, '{}', 'simulated') returning id"""),
                       {"c": world["a"], "p": "017" + str(secrets.randbelow(10**8)).zfill(8)}).scalar()
        market = c.execute(text("""insert into markets (company_id, name, source_tag)
                                   values (:c, 'Colony Bazar', 'simulated') returning id"""), {"c": world["a"]}).scalar()
        ids = [write_alert(c, world["a"], kind, ts=ts, source_tag="simulated", salesman_id=s, market_id=m, detail=d)
               for kind, ts, s, m, d in [("high_wastage", NOON - timedelta(days=1), None, None, {"pct": 30}),
                                         ("late_arrival", NOON, sr, market, {"minutes_late": 10}),
                                         ("on_time_arrival", NOON + timedelta(minutes=1), sr, market, None)]]
        other = write_alert(c, world["b"], "failed_push", ts=NOON, source_tag="real", detail={"count": 10})
    return {"sr": sr, "market": market, "ids": ids, "b": other}


def _get(world, path="", h="h_a"):
    r = world["client"].get("/alerts" + path, headers=world[h])
    assert r.status_code == 200, r.text
    return r.json()


def test_list_newest_first_with_names(world, seeded):
    r = _get(world)
    assert r["unread"] == 3 and [i["id"] for i in r["items"]] == seeded["ids"][::-1]
    top = r["items"][0]
    assert (top["kind"], top["sr"], top["market"], top["day"], top["seen_at"], top["source_tag"]) == \
        ("on_time_arrival", "Hasan", "Colony Bazar", "2026-12-20", None, "simulated")


def test_filters(world, seeded):
    def kinds(query):
        return [i["kind"] for i in _get(world, "?" + query)["items"]]
    assert kinds("day=2026-12-19") == ["high_wastage"]
    assert kinds("kind=late_arrival") == ["late_arrival"]
    assert kinds(f"salesman_id={seeded['sr']}") == kinds(f"market_id={seeded['market']}") == ["on_time_arrival", "late_arrival"]
    assert kinds("day=2026-12-19&kind=late_arrival") == [] and len(kinds("limit=1")) == 1


def test_company_b_never_sees_or_marks_the_alerts_of_a(world, seeded):
    r = _get(world, h="h_b")
    assert r["unread"] == 1 and [i["id"] for i in r["items"]] == [seeded["b"]]
    assert _get(world, f"?salesman_id={seeded['sr']}", "h_b")["items"] == []
    for body in ({"ids": seeded["ids"]}, {"up_to_id": max(seeded["ids"])}):
        assert world["client"].post("/alerts/seen", headers=world["h_b"], json=body).json() == {"marked": 0, "unread": 1}
    assert _get(world)["unread"] == 3


@pytest.mark.parametrize("method, path", [("get", "/alerts"), ("post", "/alerts/seen"), ("get", "/reports/alerts")])
def test_needs_sign_in_and_the_management_role(world, method, path):
    kw = {"json": {"up_to_id": 1}} if method == "post" else {}
    call = getattr(world["client"], method)
    assert call(path, **kw).status_code == 401
    assert call(f"{path}?company_id={world['a']}", headers=world["h_admin"], **kw).status_code == 403


def test_bad_input_is_422(world):
    for q in ("day=today", "kind=party", "limit=0"):
        assert world["client"].get(f"/alerts?{q}", headers=world["h_a"]).status_code == 422
    for body in ({}, {"ids": []}, {"ids": [1], "up_to_id": 1}, {"up_to_id": 0}):
        assert world["client"].post("/alerts/seen", headers=world["h_a"], json=body).status_code == 422


def test_alert_report_groups_searches_and_exports(world, seeded):
    def report(query):
        r = world["client"].get(f"/reports/alerts?date_from=2026-12-19&date_to=2026-12-20&{query}", headers=world["h_a"])
        assert r.status_code == 200, r.text
        return r
    rows = report("group=person").json()["rows"]
    assert [(r["sr"], r["day"], r["kind"], r["alerts"]) for r in rows] == [
        ("Hasan", "2026-12-20", KINDS["late_arrival"], 1), ("Hasan", "2026-12-20", KINDS["on_time_arrival"], 1),
        ("Not assigned", "2026-12-19", KINDS["high_wastage"], 1)]
    assert [r["market"] for r in report("group=area&q=colony").json()["rows"]] == ["Colony Bazar"] * 2
    assert report("group=region").json()["rows"][0]["region"] == "Not assigned"  # this market has no shops yet
    assert len(report("group=overall&q=HASAN").json()["rows"]) == 2
    assert report("date_to=2026-12-01").json()["rows"] == []
    body = list(csv.reader(io.StringIO(report("group=person&format=csv").text)))[1:]
    assert [b[:1] + b[2:] for b in body] == [[str(r[k]) for k in ("sr", "day", "kind", "alerts", "unread", "source_tag")]
                                             for r in rows]


def test_region_is_the_district_of_most_shops_of_the_market(world, eng):
    tag = secrets.token_hex(4)
    with eng.connect() as c:  # never committed: admin units are shared reference data
        for k in ("x", "y"):
            c.execute(text("""insert into admin_units (id, level, name, district_id, is_base_unit, stats, geom_tag)
                              values (:d, 'district', :d, null, false, '{}', 'simulated'),
                                     (:w, 'ward', :w, :d, false, '{}', 'simulated')"""), {"d": f"{k}-{tag}", "w": f"w{k}-{tag}"})
        market = c.execute(text("insert into markets (company_id, name, source_tag) values (:c, 'M', 'simulated') "
                                "returning id"), {"c": world["b"]}).scalar()
        route = c.execute(text("insert into routes (company_id, market_id, name, source_tag) "
                               "values (:c, :m, 'R', 'simulated') returning id"), {"c": world["b"], "m": market}).scalar()
        for seq, k in enumerate(("y", "x", "x")):
            shop = c.execute(text("""insert into shops (company_id, source, ext_id, union_or_ward_id, upazila_id, h3,
                                     gps_imputed, attrs, source_tag) values (:c, 'upload', :e, :w, 'u', 'h', false, '{}',
                                     'simulated') returning id"""), {"c": world["b"], "e": f"{tag}{seq}", "w": f"w{k}-{tag}"}).scalar()
            c.execute(text("insert into route_shops (route_id, shop_id, company_id, seq, source_tag) "
                           "values (:r, :s, :c, :q, 'simulated')"), {"r": route, "s": shop, "c": world["b"], "q": seq})
        write_alert(c, world["b"], "geofence_exit", ts=NOON, source_tag="simulated", market_id=market)
        day = date(2026, 12, 20)
        df = fetch(c, REPORT_SQL, world["b"], ReportQuery(day, day, "", "region", "json"))
        assert df[df.kind == "geofence_exit"].region.tolist() == [f"x-{tag}"]
        regions = c.execute(text(f"select {SHOP_REGION} from shops s where s.company_id = :c order by s.ext_id"),
                            {"c": world["b"]}).scalars().all()
        assert regions == [f"y-{tag}", f"x-{tag}", f"x-{tag}"]
        c.rollback()


def test_mark_seen_is_idempotent_and_leaves_later_alerts_unread(world, seeded, eng):  # last: it changes the rows
    def seen(body):
        return world["client"].post("/alerts/seen", headers=world["h_a"], json=body).json()
    first, second, third = seeded["ids"]
    assert seen({"ids": [first]}) == {"marked": 1, "unread": 2}
    at = next(i["seen_at"] for i in _get(world)["items"] if i["id"] == first)
    assert at and seen({"ids": [first]}) == {"marked": 0, "unread": 2}
    assert next(i["seen_at"] for i in _get(world)["items"] if i["id"] == first) == at
    assert seen({"up_to_id": second}) == {"marked": 1, "unread": 1}
    with eng.begin() as c:
        assert mark_seen(c, world["a"], NOON, up_to_id=third) == 1 and unread_count(c, world["a"]) == 0
