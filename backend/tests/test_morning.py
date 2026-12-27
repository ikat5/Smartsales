"""Morning goods counted by both, approval above a credit limit, balanced books, damaged goods, suggestions."""
from datetime import date, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import text
from tests.test_day_plan_api import D, _clock, clock, cl, get, plan, send, w  # noqa: F401  (fixtures)
from tests.test_distribution_flow import answer, book, bring, entry, goods, key, level, shop_order, x  # noqa: F401
from tests.test_shops_api import PNG

from app.trade.books import entries, trial_balance
from app.trade.handover import state, to_give
from app.trade.tips import late_payer

T0 = date(2027, 1, 31)
MORNING = "/trade/dealer/morning"


@pytest.mark.parametrize("need,have,store,want,short", [(5, 0, 9, 5, 0), (5, 2, 9, 3, 0), (5, 7, 9, 0, 0), (5, 0, 3, 3, 2), (5, 0, -4, 0, 5), (5, 0, 0, 0, 5)])
def test_to_give_never_more_than_the_store_has(need, have, store, want, short):
    [r] = to_give({1: need}, {1: have}, {1: store})
    assert (r["suggested"], r["short"]) == (want, short)


def test_to_give_nothing_without_orders():
    assert to_give({}, {1: 5}, {1: 5}) == []


@pytest.mark.parametrize("counted,confirmed,settled,want", [(None, None, None, "waits"), (5, 1, None, "confirmed"), (4, 1, None, "differs"), (6, 1, None, "differs"), (4, 1, 1, "settled")])
def test_state(counted, confirmed, settled, want):
    assert state({"lines": [{"qty": 5, "counted": counted}], "confirmed_at": confirmed, "settled_at": settled}) == want


@pytest.mark.parametrize("promises,oldest,want", [
    ([], None, None), ([], T0 - timedelta(days=30), None), ([], T0 - timedelta(days=31), (0, 0, 31)), ([(T0, None)], T0, None), ([(T0 - timedelta(days=1), None)], T0, (1, 1, 0)),
    ([(T0 - timedelta(days=9), T0 - timedelta(days=9))], T0, None), ([(T0 - timedelta(days=9), T0 - timedelta(days=8)), (T0, None)], T0, (1, 2, 0))])
def test_a_late_payer_needs_a_sign(promises, oldest, want):
    r = late_payer(promises, oldest, T0, 30)
    assert (r and (r["broken"], r["promises"], r["oldest_days"])) == want


def row(kind, debit, credit, method=None):
    return {"kind": kind, "debit": Decimal(debit), "credit": None if credit is None else Decimal(credit), "method": method}


def test_every_record_is_balanced():
    rows = [row("delivery", 100, 40), row("delivery", 50, None), row("payment", 0, 30, "bkash"), row("return", 0, 10, "return"), row("adjust", 0, 5, "adjust"),
            row("older_due", 20, 0), row("reversal", 0, -30, "bkash"), row("payment", 7, 3, "cash")]
    assert all(sum(a for _, a in entries(r)) == 0 for r in rows)
    b = trial_balance(rows)
    assert sum(v["debit"] - v["credit"] for v in b.values()) == 0
    assert b["receivable"]["debit"] - b["receivable"]["credit"] == 100 - 40 - 10 - 5 + 20 + 7 - 3
    assert "wallets" in b and trial_balance([]) == {}


def today_order(x, qty):  # noqa: F811
    """An accepted order of a1 that must be delivered today."""
    o = shop_order(x, {x.p: qty})["id"]
    answer(x, o, limit_ok=True)
    with x.eng.begin() as c:
        c.execute(text("update orders set delivery_day = :d where id = :o"), {"d": D, "o": o})
    return o


def man(r, x, i=0):  # noqa: F811
    return next(m for m in r["salesmen"] if m["id"] == x.sr[i])


def test_goods_go_out_in_the_morning_and_both_agree(x):  # noqa: F811
    goods(x, "receive", {x.p: 20})
    today_order(x, 8)
    m = man(get(x, "d1", MORNING), x)
    assert [(r["need"], r["have"], r["suggested"], r["short"]) for r in m["lines"]] == [(8, 0, 8, 0)] and m["shops"] == 2
    k = key()
    body = {"salesman_id": x.sr[0], "lines": [{"product_id": x.p, "qty": 8}], "client_key": k}
    for _ in range(2):  # the phone sends it twice
        r = send(x, "d1", "POST", MORNING, body)
    assert (level(x)["store"], level(x)["with_salesmen"]) == (12, 8) and man(r, x)["lines"][0]["suggested"] == 0
    [h] = get(x, "s1", "/field/sr/morning")
    assert h["state"] == "waits" and h["lines"][0]["qty"] == 8
    path = f"/field/sr/morning/{h['id']}/confirm"
    count = {"lines": [{"product_id": x.p, "qty": 6}]}
    send(x, "s1", "POST", path, {"lines": []}, 422)
    send(x, "s1", "POST", path, count, 422)  # a difference needs a reason
    send(x, "s1", "POST", path, {"lines": [{"product_id": x.p2, "qty": 8}]}, 422)
    for _ in range(2):
        assert send(x, "s1", "POST", path, count | {"note": "Two are missing"}) == []
    send(x, "s1", "POST", path, {"lines": [{"product_id": x.p, "qty": 8}]}, 409)
    assert level(x)["with_salesmen"] == 8  # the books wait for the dealer
    [g] = man(get(x, "d1", MORNING), x)["given"]
    assert (g["state"], g["note"], g["lines"][0]["counted"]) == ("differs", "Two are missing", 6)
    send(x, "d1", "POST", f"{MORNING}/{h['id']}/accept", None)
    assert (level(x)["store"], level(x)["with_salesmen"]) == (14, 6)
    send(x, "d1", "POST", f"{MORNING}/{h['id']}/accept", None, 409)


def test_more_than_given_comes_from_the_store_too(x):  # noqa: F811
    goods(x, "receive", {x.p: 5})
    send(x, "d1", "POST", MORNING, {"salesman_id": x.sr[0], "lines": [{"product_id": x.p, "qty": 2}], "client_key": key()})
    [h] = get(x, "s1", "/field/sr/morning")
    send(x, "s1", "POST", f"/field/sr/morning/{h['id']}/confirm", {"lines": [{"product_id": x.p, "qty": 3}], "note": "One more"})
    send(x, "d1", "POST", f"{MORNING}/{h['id']}/accept", None)
    assert (level(x)["store"], level(x)["with_salesmen"]) == (2, 3)


def test_who_may_hand_over_and_what_is_wrong(x):  # noqa: F811
    goods(x, "receive", {x.p: 5})
    ok = {"salesman_id": x.sr[0], "lines": [{"product_id": x.p, "qty": 2}], "client_key": key()}
    assert cl.get(MORNING).status_code == 401
    get_code = lambda who, path: cl.get(path, headers=x.h[who]).status_code  # noqa: E731
    for path in (MORNING, "/trade/dealer/books", "/trade/dealer/tips"):
        assert get_code("s1", path) == 403
    assert get_code("d1", "/field/sr/morning") == 403
    send(x, "d2", "POST", MORNING, ok, 422)  # the salesman of another dealer
    send(x, "d1", "POST", MORNING, ok | {"lines": [{"product_id": x.p, "qty": 6}]}, 409)  # more than the store has
    send(x, "d1", "POST", MORNING, ok | {"lines": [{"product_id": x.p, "qty": 0}]}, 422)
    send(x, "d1", "POST", MORNING, ok | {"lines": [{"product_id": 999_999_999, "qty": 1}]}, 422)
    assert level(x)["store"] == 5  # a refused hand-over leaves nothing behind
    send(x, "d1", "POST", MORNING, ok)
    [h] = get(x, "s1", "/field/sr/morning")
    send(x, "s2", "POST", f"/field/sr/morning/{h['id']}/confirm", {"lines": ok["lines"]}, 404)
    send(x, "d2", "POST", f"{MORNING}/{h['id']}/accept", None, 404)


def test_an_order_above_the_limit_needs_a_yes(x):  # noqa: F811
    send(x, "d1", "PUT", f"/trade/dealer/shops/{x.shop['a1']}/settings", {"credit_limit": 500, "owner_name": "O", "phone": None})
    a, b, c3 = (shop_order(x, {x.p: n})["id"] for n in (5, 1, 1))
    assert answer(x, a)["status"] == "placed"  # exactly the limit
    assert "৳100.00 over" in answer(x, b, 428)["detail"]
    assert answer(x, b, limit_ok=True)["status"] == "placed"
    with x.eng.connect() as c:
        assert c.execute(text("select detail->>'over_limit' from order_events where order_id = :o and status = 'placed'"), {"o": b}).scalar() == "100.0"
    answer(x, c3, 200, how="reject", reason="Pay first")


def test_the_books_balance_and_match_what_shops_owe(x):  # noqa: F811
    assert get(x, "d1", "/trade/dealer/books") == {"accounts": [], "debit": 0, "credit": 0, "balanced": True, "shops_owe": 0, "unknown": 0}
    o = shop_order(x, {x.p: 3})["id"]
    answer(x, o)
    bring(x, o, collected_amount=100)
    entry(x, due_added=500)
    entry(x, paid=250, method="bkash")
    pay = next(e for e in book(x)["entries"] if e["kind"] == "payment")
    send(x, "d1", "POST", f"/trade/dealer/ledger/{pay['id']}/reverse", {"note": "Wrong shop"})
    entry(x, "a2", due_added=70)
    b = get(x, "d1", "/trade/dealer/books")
    acc = {a["account"]: a["debit"] - a["credit"] for a in b["accounts"]}
    assert b["balanced"] and b["debit"] == b["credit"] and acc == {"receivable": 770, "sales": -300, "cash": 100, "wallets": 0, "opening": -570}
    assert b["shops_owe"] == 770 and get(x, "d2", "/trade/dealer/books")["accounts"] == []


def test_suggestions_have_evidence_and_leave_out_what_is_ordered(x):  # noqa: F811
    assert get(x, "d1", "/trade/dealer/tips") == {"late": [], "out": []}
    entry(x, due_added=100, promised_day=str(D + timedelta(days=1)))
    for n in (0, 7, 14):
        clock(D + timedelta(days=n), 12)
        o = shop_order(x, {x.p: 4})["id"]
        answer(x, o)
        bring(x, o, collected_amount=400)
    r = get(x, "d1", "/trade/dealer/tips")
    assert [(s["name"], s["owed"], s["broken"], s["promises"]) for s in r["late"]] == [("a1", 100, 1, 1)] and r["out"] == []
    clock(D + timedelta(days=21), 12)
    [s] = get(x, "d1", "/trade/dealer/tips")["out"]
    assert (s["name"], s["products"][0]["qty"], s["products"][0]["gap_days"], s["products"][0]["since_days"]) == ("a1", 4, 7, 7)
    shop_order(x, {x.p: 4})
    assert get(x, "d1", "/trade/dealer/tips")["out"] == []


def test_damaged_goods_of_the_company_with_a_photo(x):  # noqa: F811
    with x.eng.begin() as c:
        c.execute(text("update products set case_size = 12 where id = :p"), {"p": x.p})
    send(x, "boss", "PUT", "/trade/liftings", {"dealer_id": x.d1, "day": str(D), "lines": [{"product_id": x.p, "cartons": 2}]})
    goods(x, "count", {x.p: 1})
    path, line = f"/trade/dealer/receipts/{D}", {"product_id": x.p, "qty": 24, "damaged": 3}
    photo = lambda who="d1", p=path: cl.post(f"{p}/photos", headers=x.h[who], files={"photo": ("a.png", PNG, "image/png")})  # noqa: E731
    assert photo().status_code == 404  # count first
    send(x, "d1", "POST", path, {"lines": [line]}, 422)  # damaged goods need a word
    send(x, "d1", "POST", path, {"lines": [line | {"damaged": 25}], "note": "x"}, 422)
    send(x, "d1", "POST", path, {"lines": [line], "note": "Wet boxes"})
    assert (level(x)["store"], level(x)["damaged"]) == (22, 3)
    assert photo().status_code == 201 and photo("d2").status_code == 404 and photo("s1").status_code == 403
    [r] = get(x, "boss", "/trade/receipts")
    assert r["differs"] and r["lines"][0]["damaged"] == 3 and len(r["photos"]) == 1
    seen = cl.get(f"/trade/receipts/photos/{r['photos'][0]['id']}", headers=x.h["boss"])
    assert seen.status_code == 200 and seen.headers["content-type"].startswith("image/")
