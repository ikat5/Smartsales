"""B3: dealer cash book and the daily trade report. The first tests need no database; the clock is set by the test."""
import secrets
from datetime import date, datetime, timezone
from decimal import Decimal

import pytest
from sqlalchemy import text

from app import clock
from app.main import app
from app.security import create_user
from app.trade.cash import check_entry

TODAY = date(2027, 3, 10)
YESTERDAY = "2027-03-09"
T = "2027-03-10"


# ---------- rules, no database ----------
@pytest.mark.parametrize("cash_in, cash_out, day", [(100, 0, TODAY), (0, 50, TODAY), (1, 1, date(2020, 1, 1)), ("0.01", 0, TODAY)])
def test_a_cash_entry_needs_money_in_or_out_and_a_day_that_has_come(cash_in, cash_out, day):
    check_entry(Decimal(cash_in), Decimal(cash_out), day, TODAY)


@pytest.mark.parametrize("cash_in, cash_out, day, why", [(0, 0, TODAY, "cash in or cash out"), (-1, 0, TODAY, "cash in or cash out"),
                                                         (5, 0, date(2027, 3, 11), "future")])
def test_an_empty_or_future_cash_entry_is_rejected(cash_in, cash_out, day, why):
    with pytest.raises(ValueError, match=why):
        check_entry(Decimal(cash_in), Decimal(cash_out), day, TODAY)


# ---------- with the database ----------
@pytest.fixture
def cw(world, eng):
    """Company A: dealers D1-D3 (D1 and D2 have a login), lifting and cash rows today and yesterday. Company B: dealer D1."""
    pw, ids = world["pw"], {}
    with eng.begin() as c:
        def one(sql, **p):
            return c.execute(text(sql), p).scalar()

        for who, codes in (("a", ["D1", "D2", "D3"]), ("b", ["D1"])):
            for d in codes:
                ids[who, d] = one("insert into dealers (company_id, code, name, source_tag) values (:c, :d, :n, 'real') returning id",
                                  c=world[who], d=d, n=f"Dealer {d}")
            ids[who, "P"] = one("""insert into products (company_id, sku, name, case_size, ptr, attrs, source_tag)
                                   values (:c, 'P1', 'Biscuit', 10, 5, '{}', 'real') returning id""", c=world[who])
        for who, d, day, cartons, amount in (("a", "D1", T, 3, 300), ("a", "D2", T, 2, 200), ("a", "D3", T, 0, 0),
                                             ("a", "D3", YESTERDAY, 5, 500), ("b", "D1", T, 9, 900)):
            c.execute(text("""insert into liftings (company_id, day, dealer_id, product_id, cartons, amount, source_tag)
                              values (:c, :day, :d, :p, :n, :a, 'real')"""),
                      {"c": world[who], "day": day, "d": ids[who, d], "p": ids[who, "P"], "n": cartons, "a": amount})
        for who, d, day, i, o in (("a", "D1", T, 150, 0), ("a", "D2", T, 50, 20), ("a", "D3", YESTERDAY, 500, 0), ("b", "D1", T, 7, 0)):
            c.execute(text("""insert into dealer_cash (company_id, day, dealer_id, cash_in, cash_out, source_tag)
                              values (:c, :day, :d, :i, :o, 'real')"""), {"c": world[who], "day": day, "d": ids[who, d], "i": i, "o": o})
        for who, d in (("a", "D1"), ("a", "D2"), ("b", "D1")):
            phone = "017" + str(secrets.randbelow(10**8)).zfill(8)
            create_user(c, None, pw, "dealer", world[who], phone=phone, dealer_id=ids[who, d])
            ids[who, d, "phone"] = phone
    out = {**world, "ids": ids}
    for k in (("a", "D1"), ("a", "D2"), ("b", "D1")):
        t = world["client"].post("/auth/login", json={"identifier": ids[k + ("phone",)], "password": pw}).json()["access_token"]
        out["h_" + "".join(k)] = {"Authorization": f"Bearer {t}"}
    app.dependency_overrides[clock.now] = lambda: datetime(2027, 3, 10, 6, tzinfo=timezone.utc)
    yield out
    app.dependency_overrides.pop(clock.now, None)
    with eng.begin() as c:
        for sql in ("delete from dealer_cash where company_id in (:a, :b)", "delete from liftings where company_id in (:a, :b)",
                    "delete from users where dealer_id is not null and company_id in (:a, :b)",
                    "delete from products where company_id in (:a, :b)", "delete from dealers where company_id in (:a, :b)"):
            c.execute(text(sql), {"a": world["a"], "b": world["b"]})


def _get(w, path, h="h_a", **params):
    return w["client"].get(path, headers=w[h], params=params)


def _post(w, h="h_a", dealer=("a", "D1"), **body):
    return w["client"].post("/trade/cash", headers=w[h], json={"dealer_id": w["ids"][dealer], "day": T, "cash_in": 10, **body})


def _daily(w, **params):
    r = _get(w, "/trade/reports/daily-trade", **params)
    assert r.status_code == 200, r.text
    return [{k: row[k] for k in ("day", "lifted", "cartons", "sales", "cash_in", "cash_out")} for row in r.json()["rows"]]


def test_daily_totals_of_today_ignore_zero_carton_rows_and_other_days(cw):
    # 3 dealers, 2 lifted today: D3's row today has no cartons and its real lifting was yesterday
    assert _daily(cw, date_from=T, date_to=T) == [
        {"day": T, "lifted": 2, "cartons": 5, "sales": 500, "cash_in": 200, "cash_out": 20}]


def test_daily_report_has_a_row_per_day_and_defaults_to_the_last_week(cw):
    both = [{"day": YESTERDAY, "lifted": 1, "cartons": 5, "sales": 500, "cash_in": 500, "cash_out": 0},
            {"day": T, "lifted": 2, "cartons": 5, "sales": 500, "cash_in": 200, "cash_out": 20}]
    assert _daily(cw) == both and _daily(cw, date_from=YESTERDAY, date_to=T) == both
    assert _daily(cw, date_from="2027-01-01", date_to="2027-01-02") == []
    assert _get(cw, "/trade/reports/daily-trade", group="person").status_code == 200  # one fixed grouping


def test_a_lifting_without_a_dealer_is_sales_but_not_a_dealer_who_lifted(cw, eng):
    with eng.begin() as c:
        c.execute(text("""insert into liftings (company_id, day, dealer_id, product_id, cartons, amount, source_tag)
                          values (:c, :day, null, :p, 4, 40, 'real')"""), {"c": cw["a"], "day": T, "p": cw["ids"]["a", "P"]})
    assert _daily(cw, date_from=T, date_to=T)[0] == {"day": T, "lifted": 2, "cartons": 9, "sales": 540, "cash_in": 200, "cash_out": 20}
    rows = _get(cw, "/trade/reports/dealer-lifting", date_from=T, date_to=T).json()["rows"]
    assert "Unknown dealer" in {r["dealer"] for r in rows}


def test_lifting_report_is_per_dealer_product_and_day_and_searchable(cw):
    r = _get(cw, "/trade/reports/dealer-lifting", date_from=YESTERDAY, date_to=T)
    assert r.status_code == 200
    assert [(x["day"], x["dealer"], x["sku"], x["cartons"], x["value"]) for x in r.json()["rows"]] == [
        (YESTERDAY, "Dealer D3", "P1", 5, 500), (T, "Dealer D1", "P1", 3, 300), (T, "Dealer D2", "P1", 2, 200)]  # no zero row
    assert [x["dealer"] for x in _get(cw, "/trade/reports/dealer-lifting", date_from=T, date_to=T, q="d2").json()["rows"]] == ["Dealer D2"]
    assert [x["dealer"] for x in _get(cw, "/trade/reports/dealer-lifting").json()["rows"]] == ["Dealer D1", "Dealer D2"]  # today by default
    csv = _get(cw, "/trade/reports/dealer-lifting", date_from=T, date_to=T, format="csv")
    assert csv.headers["content-type"].startswith("text/csv") and "Dealer D1" in csv.text


def test_adding_a_cash_entry_stores_it_as_real_and_it_shows_in_the_book_and_the_report(cw, eng):
    r = _post(cw, cash_in=1000.5, cash_out=25, note="  cheque 77 ")
    assert r.status_code == 201, r.text
    e = r.json()
    assert (e["day"], e["dealer_code"], e["cash_in"], e["cash_out"], e["note"], e["source_tag"]) == (T, "D1", 1000.5, 25, "cheque 77", "real")
    book = _get(cw, "/trade/cash", dealer_id=cw["ids"]["a", "D1"]).json()
    assert [x["id"] for x in book["entries"]] == [e["id"], book["entries"][1]["id"]] and book["cash_in"] == 1150.5 and book["cash_out"] == 25
    assert _daily(cw, date_from=T, date_to=T)[0]["cash_in"] == 1200.5


def test_invalid_cash_entries_are_422_and_nothing_is_saved(cw, eng):
    for body in ({"cash_in": 0}, {"cash_in": -5}, {"cash_in": 0, "cash_out": -1}, {"cash_in": 1.234}, {"cash_in": "abc"},
                 {"day": "2027-03-11"}, {"day": "not a day"}, {"note": "x" * 501}, {"cash_in": 1e15}):
        assert _post(cw, **body).status_code == 422, body
    assert cw["client"].post("/trade/cash", headers=cw["h_a"], json={"day": T, "cash_in": 5}).status_code == 422  # no dealer
    assert len(_get(cw, "/trade/cash", date_from=T, date_to=T).json()["entries"]) == 2


def test_deleting_a_cash_entry(cw):
    e = _post(cw).json()
    assert cw["client"].delete(f"/trade/cash/{e['id']}", headers=cw["h_a"]).status_code == 204
    assert cw["client"].delete(f"/trade/cash/{e['id']}", headers=cw["h_a"]).status_code == 404
    assert e["id"] not in [x["id"] for x in _get(cw, "/trade/cash").json()["entries"]]


def test_the_book_defaults_to_the_last_30_days_and_can_be_cut_by_dealer_and_date(cw, eng):
    with eng.begin() as c:
        c.execute(text("insert into dealer_cash (company_id, day, dealer_id, cash_in, source_tag) values (:c, '2027-02-01', :d, 9, 'real')"),
                  {"c": cw["a"], "d": cw["ids"]["a", "D1"]})
    assert len(_get(cw, "/trade/cash").json()["entries"]) == 3  # the 1 Feb entry is more than 30 days back
    assert len(_get(cw, "/trade/cash", date_from="2027-01-01").json()["entries"]) == 4
    assert [x["dealer_code"] for x in _get(cw, "/trade/cash", dealer_id=cw["ids"]["a", "D2"]).json()["entries"]] == ["D2"]


def test_not_signed_in_is_401_and_a_platform_admin_is_403(cw):
    cl, d = cw["client"], cw["ids"]["a", "D1"]
    body = {"dealer_id": d, "day": T, "cash_in": 5}
    calls = [("get", "/trade/cash", None), ("post", "/trade/cash", body), ("delete", "/trade/cash/1", None),
             ("get", "/trade/reports/daily-trade", None), ("get", "/trade/reports/dealer-lifting", None)]
    for method, url, js in calls:
        assert cl.request(method, url, json=js).status_code == 401, url
        assert cl.request(method, url, json=js, headers=cw["h_admin"]).status_code == 403, url


def test_another_company_cannot_see_or_change_the_cash_book(cw):
    d = cw["ids"]["a", "D1"]
    e = _post(cw).json()
    assert _post(cw, h="h_b").status_code == 404  # A's dealer id, signed in as B
    assert cw["client"].delete(f"/trade/cash/{e['id']}", headers=cw["h_b"]).status_code == 404
    assert _get(cw, "/trade/cash", h="h_b", dealer_id=d).status_code == 404
    assert [x["cash_in"] for x in _get(cw, "/trade/cash", h="h_b").json()["entries"]] == [7]  # only B's own row
    b = _get(cw, "/trade/reports/daily-trade", h="h_b", date_from=T, date_to=T).json()["rows"][0]
    assert (b["lifted"], b["sales"], b["cash_in"]) == (1, 900, 7)
    assert e["id"] in [x["id"] for x in _get(cw, "/trade/cash").json()["entries"]]  # still there


def test_a_dealer_sees_only_its_own_cash_book_and_cannot_write_or_report(cw):
    cl = cw["client"]
    mine = _get(cw, "/trade/cash", h="h_aD1")
    assert mine.status_code == 200 and [x["dealer_code"] for x in mine.json()["entries"]] == ["D1"] and mine.json()["cash_in"] == 150
    assert [x["dealer_code"] for x in _get(cw, "/trade/cash", h="h_aD2").json()["entries"]] == ["D2"]
    assert _get(cw, "/trade/cash", h="h_aD1", dealer_id=cw["ids"]["a", "D1"]).status_code == 200
    assert _get(cw, "/trade/cash", h="h_aD1", dealer_id=cw["ids"]["a", "D2"]).status_code == 403  # the id in the URL is not trusted
    assert _get(cw, "/trade/cash", h="h_aD1", dealer_id=cw["ids"]["b", "D1"]).status_code == 403
    assert _get(cw, "/trade/cash", h="h_bD1").json()["cash_in"] == 7
    assert _post(cw, h="h_aD1").status_code == 403
    assert cl.delete("/trade/cash/1", headers=cw["h_aD1"]).status_code == 403
    for path in ("/trade/reports/daily-trade", "/trade/reports/dealer-lifting"):
        assert _get(cw, path, h="h_aD1").status_code == 403


def test_demo_seeder_pays_for_its_liftings_once(cw, eng):
    from simulator.erp import trade

    with eng.begin() as c:
        c.execute(text("update dealers set source_tag = 'simulated' where company_id = :c"), {"c": cw["a"]})
        out = trade.seed(c, cw["a"], today=TODAY)
        assert out["liftings"] == 3 * 3 and out["cash"] == 3 * 3  # 3 dealers x 3 days, one payment per dealer and day
        assert trade.seed(c, cw["a"])["cash"] == 0
        assert c.execute(text("select count(*) from dealer_cash where company_id = :c and source_tag = 'simulated' and cash_in > 0"),
                         {"c": cw["a"]}).scalar() == 9
