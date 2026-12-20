"""B2: lifting (primary sales): the amount rule, the lifting upload and the entry endpoints."""
from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import text

from app import uploads
from app.trade.liftings import line_amount

DAY = "2026-03-02"


# ---------- rules, no database ----------
def test_amount_is_cartons_times_case_size_times_price():
    assert line_amount(3, 24, 10.5) == Decimal("756.00")
    assert line_amount(0.5, 24, 10.5) == Decimal("126.00")  # half a carton
    assert line_amount(1, 7, 3.333) == Decimal("23.33")  # to the paisa


def test_an_entered_amount_is_kept_even_when_there_is_a_price():
    assert line_amount(3, 24, 10.5, entered=700) == Decimal("700.00")
    assert line_amount(3, 24, 10.5, entered=0) == Decimal("0.00")


@pytest.mark.parametrize("case_size, ptr", [(None, 10), (24, None), (0, 10), (24, 0), (float("nan"), 10)])
def test_a_product_without_a_price_needs_an_entered_amount(case_size, ptr):
    with pytest.raises(ValueError, match="enter the amount"):
        line_amount(2, case_size, ptr)
    assert line_amount(2, case_size, ptr, entered=90) == Decimal("90.00")


@pytest.mark.parametrize("cartons", [0, -1, -0.5])
def test_zero_or_negative_cartons_are_rejected(cartons):
    with pytest.raises(ValueError, match="more than zero"):
        line_amount(cartons, 24, 10, entered=5)


def test_a_negative_entered_amount_is_rejected():
    with pytest.raises(ValueError, match="negative"):
        line_amount(1, 24, 10, entered=-1)


# ---------- with the database ----------
@pytest.fixture
def lift(world, eng):
    """Company A: dealers D1, D2 and three products (one without a price). Company B: dealer D1, product P1."""
    with eng.begin() as c:
        ids = {}
        for who, dealers, prods in (("a", ["D1", "D2"], [("P1", 24, 10.5), ("P2", 12, 20), ("NP", None, None)]),
                                    ("b", ["D1"], [("P1", 10, 100)])):
            for d in dealers:
                ids[who, d] = c.execute(text("insert into dealers (company_id, code, name, source_tag) values (:c, :d, :d, 'real') "
                                             "returning id"), {"c": world[who], "d": d}).scalar()
            for sku, cs, ptr in prods:
                ids[who, sku] = c.execute(text("insert into products (company_id, sku, name, case_size, ptr, attrs, source_tag) "
                                               "values (:c, :s, :s, :cs, :p, '{}', 'real') returning id"),
                                          {"c": world[who], "s": sku, "cs": cs, "p": ptr}).scalar()
    yield {**world, "ids": ids}
    with eng.begin() as c:
        for t in ("dealer_cash", "liftings", "products", "dealers"):
            c.execute(text(f"delete from {t} where company_id in (:a, :b)"), {"a": world["a"], "b": world["b"]})


def _put(w, lines, h="h_a", dealer=("a", "D1"), day=DAY):
    return w["client"].put("/trade/liftings", headers=w[h], json={"dealer_id": w["ids"][dealer], "day": day, "lines": lines})


def _line(w, sku, cartons, **kw):
    return {"product_id": w["ids"]["a", sku], "cartons": cartons, **kw}


def _rows(eng, cid):
    with eng.connect() as c:
        return c.execute(text("select p.sku, l.cartons, l.amount, l.source_tag from liftings l join products p on p.id = l.product_id "
                              "where l.company_id = :c order by p.sku"), {"c": cid}).all()


def test_a_three_product_lifting_stores_cartons_and_amounts(lift, eng):
    r = _put(lift, [_line(lift, "P1", 3), _line(lift, "P2", 2, amount=450), _line(lift, "NP", 1, amount=99)])
    assert r.status_code == 200, r.text
    assert [(a, float(b), float(c), t) for a, b, c, t in _rows(eng, lift["a"])] == [
        ("NP", 1.0, 99.0, "real"), ("P1", 3.0, 756.0, "real"), ("P2", 2.0, 450.0, "real")]  # P2: edited amount kept
    got = {x["sku"]: x for x in r.json()["lines"]}
    assert got["P1"]["cartons"] == 3 and got["P1"]["amount"] == 756 and r.json()["total"] == 1305  # primary sales = sum of amounts
    again = lift["client"].get("/trade/liftings", headers=lift["h_a"], params={"dealer_id": lift["ids"]["a", "D1"], "day": DAY})
    assert again.json() == r.json()


def test_saving_again_replaces_the_day_and_leaves_other_days_and_dealers(lift, eng):
    _put(lift, [_line(lift, "P1", 3)], day="2026-03-01")
    _put(lift, [_line(lift, "P1", 5)], dealer=("a", "D2"))
    _put(lift, [_line(lift, "P1", 3), _line(lift, "P2", 1)])
    r = _put(lift, [_line(lift, "P2", 4)])
    assert r.status_code == 200
    with eng.connect() as c:
        got = c.execute(text("select d.code, l.day::text, p.sku, l.cartons from liftings l join dealers d on d.id = l.dealer_id "
                             "join products p on p.id = l.product_id where l.company_id = :c order by 1, 2, 3"), {"c": lift["a"]}).all()
    assert [(a, b, c, float(d)) for a, b, c, d in got] == [("D1", "2026-03-01", "P1", 3.0), ("D1", DAY, "P2", 4.0),
                                                           ("D2", DAY, "P1", 5.0)]
    assert _put(lift, []).status_code == 200 and len(_rows(eng, lift["a"])) == 2  # an empty form clears the day


def test_invalid_entry_is_422_and_nothing_is_half_saved(lift, eng):
    _put(lift, [_line(lift, "P1", 1)])
    for lines in ([_line(lift, "P1", 0)], [_line(lift, "P1", -2)], [_line(lift, "P1", 1, amount=-5)],
                  [_line(lift, "P1", 1), _line(lift, "P1", 2)],  # twice the same product
                  [_line(lift, "P1", 1), _line(lift, "NP", 1)],  # no price and no amount
                  [{"product_id": lift["ids"]["b", "P1"], "cartons": 1}]):  # another company's product
        assert _put(lift, lines).status_code == 422, lines
    assert _put(lift, [_line(lift, "P1", 1)], day="not a day").status_code == 422
    assert [(r[0], float(r[1])) for r in _rows(eng, lift["a"])] == [("P1", 1.0)]
    r = _put(lift, [_line(lift, "P1", 1), _line(lift, "NP", 1)])
    assert "Line 2" in r.json()["detail"] and "enter the amount" in r.json()["detail"]


def test_auth_roles_and_tenancy(lift, eng):
    cl, d = lift["client"], lift["ids"]["a", "D1"]
    body = {"dealer_id": d, "day": DAY, "lines": []}
    assert cl.put("/trade/liftings", json=body).status_code == 401
    assert cl.get("/trade/liftings", params={"dealer_id": d, "day": DAY}).status_code == 401
    assert cl.put("/trade/liftings", headers=lift["h_admin"], json=body).status_code == 403
    assert cl.get("/trade/liftings", headers=lift["h_admin"], params={"dealer_id": d, "day": DAY}).status_code == 403
    # company B cannot see or write company A's dealer
    assert cl.get("/trade/liftings", headers=lift["h_b"], params={"dealer_id": d, "day": DAY}).status_code == 404
    assert cl.put("/trade/liftings", headers=lift["h_b"], json=body).status_code == 404
    _put(lift, [_line(lift, "P1", 1)])
    mine = cl.get("/trade/liftings", headers=lift["h_b"], params={"dealer_id": lift["ids"]["b", "D1"], "day": DAY}).json()
    assert [x["cartons"] for x in mine["lines"]] == [None] and mine["total"] == 0
    assert cl.get("/trade/liftings", headers=lift["h_a"], params={"day": DAY}).status_code == 422  # no dealer


# ---------- upload ----------
def _upload(w, eng, body: str, cid=None):
    df, rep = uploads.read_csv(("day,dealer_code,sku,cartons,amount\n" + body).encode(), "lifting")
    with eng.begin() as c:
        rows = uploads.validate("lifting", df, rep, c, cid or w["a"])
        written = uploads.load("lifting", rows, c, cid or w["a"])["rows_written"] if rep.as_dict()["can_load"] else 0
    return rows, {i["check"]: i for i in rep.issues}, written


def test_upload_prices_a_blank_amount_and_keeps_a_given_one(lift, eng):
    rows, issues, written = _upload(lift, eng, f"{DAY},D1,P1,3,\n{DAY},D1,P2,2,450\n{DAY},D2,NP,1,99\n")
    assert issues == {} and written == 3
    assert [(a, float(c), float(m)) for a, c, m, _ in _rows(eng, lift["a"])] == [("NP", 1.0, 99.0), ("P1", 3.0, 756.0), ("P2", 2.0, 450.0)]
    _upload(lift, eng, f"{DAY},D1,P1,3,\n")  # same file again changes nothing
    assert len(_rows(eng, lift["a"])) == 3


def test_upload_reports_bad_rows_with_their_line_numbers(lift, eng):
    rows, issues, written = _upload(lift, eng, f"{DAY},D1,P1,3,\n{DAY},D9,P1,1,\n{DAY},D1,P1,0,\n{DAY},D1,P2,-1,\n"
                                               f"{DAY},D1,NP,1,\n{DAY},D1,XX,1,\n{DAY},,P1,1,\n2026-13-45,D1,P1,1,\n")
    assert issues["unknown_dealer"]["examples"] == [3]
    assert issues["cartons"]["examples"] == [4, 5] and issues["negative"]["examples"] == [5]
    assert issues["no_price"]["examples"] == [6] and issues["unknown_product"]["examples"] == [7]
    assert issues["blank"]["examples"] == [8] and issues["date"]["examples"] == [9]
    assert rows.sku.tolist() == ["P1"] and written == 1  # only the good row is loaded


def test_upload_does_not_see_another_companys_dealers(lift, eng):
    _, issues, written = _upload(lift, eng, f"{DAY},D1,P1,1,\n", cid=lift["b"])  # D1 and P1 exist in B too
    assert issues == {} and written == 1
    assert _rows(eng, lift["a"]) == [] and [float(r[2]) for r in _rows(eng, lift["b"])] == [1000.0]


def test_demo_seeder_fills_liftings_once(lift, eng):
    from simulator.erp import trade

    with eng.begin() as c:
        c.execute(text("update dealers set source_tag = 'simulated' where company_id = :c"), {"c": lift["a"]})
        out = trade.seed(c, lift["a"], today=date(2026, 3, 10))
        assert out["liftings"] == 2 * 2 * 3  # 2 dealers x 2 priced products (NP has no price) x 3 days
        assert trade.seed(c, lift["a"])["liftings"] == 0  # a second run changes nothing
        assert c.execute(text("select count(*) from liftings where company_id = :c and source_tag <> 'simulated'"),
                         {"c": lift["a"]}).scalar() == 0
