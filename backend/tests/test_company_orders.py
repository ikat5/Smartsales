"""A dealer buys from the company: ask, approve all, part or none, send with a challan, count what arrives."""
import pytest
from sqlalchemy import text

from app.trade.company_orders import suggest
from tests.test_day_plan_api import D, _clock, cl, get, w  # noqa: F401  (the company of the plan tests)


@pytest.mark.parametrize(("free", "sold", "size", "want"), [
    (0, 0, 12, 0),       # nothing sold: no suggestion
    (100, 140, 12, 4),   # 10 a day, 14 days = 140, 40 missing
    (140, 140, 12, 0),   # exactly enough
    (139, 140, 12, 1),   # one piece short is one carton
    (-10, 14, 12, 2),    # more promised than there is
    (0, 14, 0, 0),       # no carton size
])
def test_the_suggestion_fills_the_store(free, sold, size, want):
    assert suggest(free, sold, 14, size, 14) == want


def post(w, who, path, body=None, code=200):  # noqa: F811
    r = cl.post(path, headers=w.h[who], json=body or {})
    assert r.status_code == code, r.text
    return r.json()


@pytest.fixture
def goods(w, eng):  # noqa: F811
    """The company's product in cartons of 10, and a second one."""
    with eng.begin() as c:
        c.execute(text("update products set case_size = 10, ptr = 5 where id = :p"), {"p": w.p})
        w.p2 = c.execute(text("insert into products (company_id, sku, name, case_size, ptr, attrs, source_tag) values (:c, 'P2', 'Second', 20, 2, '{}', 'real') returning id"), {"c": w.cid}).scalar()
        w.p3 = c.execute(text("insert into products (company_id, sku, name, ptr, attrs, source_tag) values (:c, 'P3', 'No carton', 2, '{}', 'real') returning id"), {"c": w.cid}).scalar()
    return w


def ask(w, *lines, key="order-key-1", code=201, who="d1"):  # noqa: F811
    return post(w, who, "/trade/dealer/company-orders", {"lines": [{"product_id": p, "cartons": n} for p, n in lines], "client_key": key}, code)


def answer(w, o, *lines, note=None, code=200):  # noqa: F811
    return post(w, "boss", f"/trade/company-orders/{o['id']}/decide", {"lines": [{"product_id": p, "cartons": n} for p, n in lines], "answer": note}, code)


def test_ask_part_send_and_count(goods):
    w = goods  # noqa: F811
    listed = get(w, "d1", "/trade/dealer/buy")["products"]
    assert {p["id"]: p["price"] for p in listed} == {w.p: 50, w.p2: 40}  # sold in cartons only
    o = ask(w, (w.p, 4), (w.p2, 2))
    assert o["status"] == "asked" and o["total"] == 280 and o["approved_total"] is None
    assert ask(w, (w.p, 4), (w.p2, 2))["id"] == o["id"]  # sent twice, one order
    assert "less" in answer(w, o, (w.p, 3), (w.p2, 2), code=422)["detail"]
    answer(w, o, (w.p, 5), (w.p2, 2), code=422)  # more than asked
    answer(w, o, (w.p, 4), code=422)  # a product without an answer
    post(w, "boss", f"/trade/company-orders/{o['id']}/send", {"day": str(D)}, 409)  # not approved yet
    done = answer(w, o, (w.p, 3), (w.p2, 0), note="Only three left")
    assert done[0]["status"] == "approved" and done[0]["approved_total"] == 150
    answer(w, o, (w.p, 3), (w.p2, 0), note="again", code=409)
    post(w, "boss", f"/trade/company-orders/{o['id']}/send", {"day": "2027-03-04"}, 422)  # tomorrow
    no = post(w, "boss", f"/trade/company-orders/{o['id']}/send", {"day": str(D)})["challan_no"]
    assert no == f"CH-270303-{o['id']}"
    post(w, "boss", f"/trade/company-orders/{o['id']}/send", {"day": str(D)}, 409)  # only once
    mine = get(w, "d1", "/trade/dealer/company-orders")[0]
    assert (mine["status"], mine["challan_no"], mine["answer"]) == ("sent", no, "Only three left")
    waiting = get(w, "d1", "/trade/dealer/receipts")
    line = next(x for r in (waiting["waiting"] if isinstance(waiting, dict) else waiting) for x in r["lines"])
    assert (line["product_id"], line["sent"]) == (w.p, 30)
    post(w, "d1", f"/trade/dealer/receipts/{D}", {"lines": [{"product_id": w.p, "qty": 29}], "note": "one broken"})
    second = ask(w, (w.p, 1), key="order-key-2")
    answer(w, second, (w.p, 1))
    assert "counted" in post(w, "boss", f"/trade/company-orders/{second['id']}/send", {"day": str(D)}, 409)["detail"]


def test_none_cancel_and_the_kept_price(goods, eng):
    w = goods  # noqa: F811
    o = ask(w, (w.p, 2))
    with eng.begin() as c:
        c.execute(text("update products set ptr = 9 where id = :p"), {"p": w.p})
    assert get(w, "d1", "/trade/dealer/company-orders")[0]["total"] == 100  # the price of the day of the order
    post(w, "d1", f"/trade/dealer/company-orders/{o['id']}/cancel")
    post(w, "d1", f"/trade/dealer/company-orders/{o['id']}/cancel", code=409)
    o = ask(w, (w.p, 2), key="order-key-3")
    assert answer(w, o, (w.p, 0), note="No goods")[0]["status"] in ("rejected", "cancelled")
    post(w, "boss", f"/trade/company-orders/{o['id']}/send", {"day": str(D)}, 409)


def test_who_may_and_what_is_wrong(goods):
    w = goods  # noqa: F811
    ask(w, code=422)
    ask(w, (w.p, 0), code=422)
    ask(w, (w.p3, 1), code=422)
    ask(w, (999_999_999, 1), code=422)
    ask(w, (w.p, 1), who="s1", code=403)
    o = ask(w, (w.p, 1))
    assert get(w, "d2", "/trade/dealer/company-orders") == []
    post(w, "d2", f"/trade/dealer/company-orders/{o['id']}/cancel", code=404)
    post(w, "d1", f"/trade/company-orders/{o['id']}/send", {"day": str(D)}, 403)
    for path in ("/trade/dealer/buy", "/trade/dealer/company-orders", "/trade/company-orders"):
        assert cl.get(path).status_code == 401
    assert cl.get("/trade/company-orders", headers=w.h["d1"]).status_code == 403


def test_the_suggestion_comes_from_the_dealers_own_stock(goods, eng):
    w = goods  # noqa: F811
    assert all(p["suggested"] == 0 for p in get(w, "d1", "/trade/dealer/buy")["products"])  # no stock kept here: nothing to base it on
    post(w, "d1", "/trade/dealer/stock", {"kind": "count", "lines": [{"product_id": w.p, "qty": 30}], "client_key": "count-key-1"})
    with eng.begin() as c:
        c.execute(text("""insert into stock_moves (company_id, dealer_id, product_id, qty, src, dst, kind, at, entered_role, source_tag)
            values (:c, :d, :p, 28, 'dealer', 'shop', 'deliver', '2027-03-02 10:00+06', 'dealer', 'real')"""), {"c": w.cid, "d": w.d1, "p": w.p})
    first = get(w, "d1", "/trade/dealer/buy")["products"][0]
    assert (first["id"], first["free"], first["days_left"], first["low"], first["suggested"]) == (w.p, 2, 1.0, True, 3)
