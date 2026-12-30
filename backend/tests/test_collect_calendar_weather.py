"""The calendar rows are worked out by a pure function; the weather is collected per area and day, and a service that is down holds nothing up."""
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import text

from app.collect import calendar, weather, worker
from app.erp_config import get_erp_config
from tests.test_collect import hour, lines, rows, run
from tests.test_day_plan_api import D, _clock, cl, w  # noqa: F401
from tests.test_distribution_flow import shop_order, x  # noqa: F401

PERIODS = get_erp_config()["festival_periods"].value
EVENTS = {"eid_ul_fitr": [(date(2027, 3, 10), "expected")], "eid_ul_adha": [(date(2027, 5, 17), "observed")], "durga_puja_bijoya_dashami": [(date(2027, 10, 10), "observed")],
          "pohela_boishakh": [(date(2027, 4, 14), "fixed")]}


@pytest.mark.parametrize("day, bn", [(date(2027, 4, 14), (1434, 1, 1)), (date(2027, 4, 13), (1433, 12, 30)), (date(2026, 10, 16), (1433, 6, 31)), (date(2026, 10, 17), (1433, 7, 1)),
                                     (date(2028, 3, 14), (1434, 11, 30)), (date(2028, 3, 15), (1434, 12, 1)), (date(2027, 3, 14), (1433, 11, 29)), (date(2027, 2, 21), (1433, 11, 8)),
                                     (date(2026, 12, 16), (1433, 9, 1))])
def test_the_bengali_date_of_bangladesh(day, bn):
    assert calendar.bengali(day) == bn


def row(day):
    return calendar.day_row(day, EVENTS, PERIODS, calendar.national())


def test_ramadan_and_festivals():
    assert [row(date(2027, 2, 7))["ramadan"], row(date(2027, 2, 8))["ramadan"], row(date(2027, 3, 9))["ramadan"], row(date(2027, 3, 10))["ramadan"]] == [False, True, True, False]
    eid = row(date(2027, 3, 10))
    assert (eid["eid"], eid["holiday"], eid["days_to"]["eid_ul_fitr"], eid["days_since"]["eid_ul_fitr"], eid["confirmed"]) == (True, "Eid-ul-Fitr", 0, 0, False)
    assert (row(date(2027, 3, 13))["eid"], row(date(2027, 3, 14))["eid"]) == (True, False)
    assert row(date(2027, 12, 16))["holiday"] == "Victory Day" and row(date(2027, 12, 16))["confirmed"]
    assert row(date(2027, 3, 5))["weekend"] and not row(date(2027, 3, 7))["weekend"]  # Friday, Sunday
    assert (row(date(2024, 8, 5))["holiday"], row(date(2025, 8, 5))["holiday"]) == (None, "July Mass Uprising Day")


def test_a_year_without_events_is_unknown_and_not_no():
    r = row(date(2030, 6, 1))
    assert (r["ramadan"], r["eid"], r["durga_puja"], r["pohela_boishakh"]) == (None, None, None, None) and r["season"] == "summer"


@pytest.fixture
def kept(eng):
    """Weather, calendar and jobs are shared by all companies: put them back."""
    with eng.begin() as c:
        old = [dict(r) for r in c.execute(text("select * from calendar_events")).mappings()]
        c.execute(text("delete from jobs where kind = 'weather'"))
    yield
    with eng.begin() as c:
        c.execute(text("delete from weather_daily where source = 'open-meteo'"))
        c.execute(text("delete from weather_forecasts"))
        c.execute(text("delete from jobs where kind = 'weather'"))
        for r in old:
            c.execute(text("update calendar_events set start_date = :start_date, end_date = :end_date, status = :status, source_tag = :source_tag, source = :source where id = :id"), r)
        calendar.refresh(c)


def test_a_moon_date_is_confirmed_and_the_days_follow(eng, kept):
    with eng.begin() as c:
        eid = c.execute(text("select start_date from calendar_events where event_key = 'eid_ul_fitr' and extract(year from start_date) = 2027")).scalar()
        assert calendar.refresh(c) > 2000
        assert not c.execute(text("select confirmed from calendar_days where day = :d"), {"d": eid}).scalar()
        calendar.confirm(c, "eid_ul_fitr", eid + timedelta(days=1), "a test")
        get = lambda d: c.execute(text("select holiday, ramadan, confirmed from calendar_days where day = :d"), {"d": d}).one()  # noqa: E731
        assert tuple(get(eid + timedelta(days=1))) == ("Eid-ul-Fitr", False, True) and get(eid).ramadan
        run_up = c.execute(text("select start_date, end_date from calendar_events where event_key = 'ramadan_run_up' and extract(year from end_date) = 2027")).one()
        assert run_up.end_date == eid and (run_up.end_date - run_up.start_date).days == 29
        with pytest.raises(ValueError, match="3 days at most"):
            calendar.confirm(c, "eid_ul_fitr", eid + timedelta(days=9), "a test")
        with pytest.raises(ValueError, match="no such festival"):
            calendar.confirm(c, "pohela_boishakh", date(2027, 4, 14), "a test")


def service(calls, tavg=25.0):
    def get(kind, params):
        calls.append((kind, params))
        first = date.fromisoformat(params["start_date"]) if kind == "archive" else D + timedelta(days=5)
        last = date.fromisoformat(params["end_date"]) if kind == "archive" else first + timedelta(days=params["forecast_days"] - 1)
        n = (last - first).days + 1
        one = {"daily": {"time": [str(first + timedelta(days=i)) for i in range(n)], "temperature_2m_mean": [tavg] * n, "temperature_2m_min": [20.0] * n, "shortwave_radiation_sum": [18.0] * n, "precipitation_sum": [None] * n}}
        return [one] * len(params["latitude"].split(","))
    return get


def place(x):  # noqa: F811
    """The test shops lie in a made-up area; give the order a real upazila."""
    with x.eng.begin() as c:
        u = c.execute(text("select id from admin_units where level = 'upazila' order by id limit 1")).scalar()
        c.execute(text("update order_snapshots set upazila_id = :u where company_id = :c"), {"u": u, "c": x.cid})
        c.execute(text("delete from order_snapshots where company_id <> :c"), {"c": x.cid})
    return u


def test_weather_is_collected_once_per_area_and_an_older_import_stays(x, kept):  # noqa: F811
    for _ in range(3):
        shop_order(x, {x.p: 1})
    u, calls = place(x), []
    with x.eng.begin() as c:
        c.execute(text("insert into weather_daily (upazila_id, date, tmin_c, source_tag) values (:u, :d, 11, 'real') on conflict (upazila_id, date) do update set tmin_c = 11"), {"u": u, "d": D})
    at = hour(12) + timedelta(days=5)
    assert weather.run_if_due(at, service(calls))
    assert [(k, p.get("start_date"), p.get("end_date")) for k, p in calls] == [("archive", str(D), str(D + timedelta(days=3))), ("forecast", None, None)]  # one request for three orders
    got = rows(x, "select * from weather_daily where upazila_id = :u and date = :d", u=u, d=D)[0]
    assert (got["tmin_c"], got["tavg_c"], round(got["solar_kwh_m2"], 2), got["rain_mm"], got["source"]) == (11, 25, 5, None, "open-meteo")
    f = rows(x, "select day, issued_at from weather_forecasts where upazila_id = :u order by day", u=u)
    assert len(f) == 8 and {r["issued_at"] for r in f} == {at} and f[0]["day"] == D + timedelta(days=5)
    assert not weather.run_if_due(at + timedelta(hours=1), service(calls))  # not yet due
    assert weather.run_if_due(at + timedelta(hours=13), service(calls)) and [p.get("start_date") for _, p in calls[2:]] == [str(D + timedelta(days=4)), None]  # only the new day, nothing old again
    with x.eng.begin() as c:
        c.execute(text("delete from weather_daily where upazila_id = :u and date = :d"), {"u": u, "d": D})


def test_10_the_weather_service_is_down(x, kept):  # noqa: F811
    o = shop_order(x, {x.p: 2})["id"]
    assert run(x) == 1 and lines(x, o)[x.p]["ordered"] == 2  # the order and its event do not wait for weather
    place(x)
    at = hour(12) + timedelta(days=5)

    def down(*_):
        raise RuntimeError("The weather service answered 503: busy")
    assert weather.run_if_due(at, down)
    with x.eng.connect() as c:
        r = weather.last_run(c)
    assert (r["status"], r["error"]) == ("failed", "RuntimeError: The weather service answered 503: busy")
    assert not weather.run_if_due(at + timedelta(minutes=10), service([]))
    assert weather.run_if_due(at + timedelta(minutes=31), service([]))
    with x.eng.connect() as c:
        assert weather.last_run(c)["status"] == "succeeded"


def test_a_fault_in_a_round_does_not_stop_the_job_worker(monkeypatch):
    def broken(*_):
        raise RuntimeError("no")
    monkeypatch.setattr(worker, "run_batch", broken)
    assert worker.tick(datetime(2027, 3, 3, tzinfo=timezone.utc)) is False


def test_the_key_goes_to_the_paid_address_and_never_into_an_error(monkeypatch):
    seen = {}

    class R:
        status_code, text = 500, "busy"

    def get(url, params, timeout):
        seen.update(url=url, params=params)
        return R()
    monkeypatch.setattr(weather.httpx, "get", get)
    monkeypatch.setattr(weather, "get_settings", lambda: type("S", (), {"open_meteo_key": "k-1"}))
    with pytest.raises(RuntimeError) as e:
        weather.ask("archive", {"latitude": "1"})
    assert seen["url"] == "https://customer-archive-api.open-meteo.com/v1/archive" and seen["params"]["apikey"] == "k-1" and "k-1" not in str(e.value)
