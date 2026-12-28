"""What a dealer owes the company: invoices, payments, allocation, credit, reversal, the double entries, and who may do it."""
import secrets
from datetime import date, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import text

from app.trade import books
from app.trade.dealer_accounts import CreditPolicy, ages, exposure, settle
from tests.test_company_orders import answer, ask, goods, post  # noqa: F401
from tests.test_day_plan_api import D, _clock, cl, get, send, w  # noqa: F401

D0 = date(2027, 1, 1)
POL = "/trade/credit-policy"


def r(kind, day, debit=0, credit=0, id=None, allocations=None, reversed=False, method="cash"):  # noqa: A002
    return dict(kind=kind, id=id, day=day, debit=Decimal(debit), credit=Decimal(credit), allocations=allocations, reversed=reversed, method=method)


def test_money_pays_the_named_invoice_first_and_then_the_oldest():
    a, b = r("delivery", D0, 100), r("delivery", D0 + timedelta(1), 100)
    assert settle([]) == ({}, 0)
    assert settle([a, b, r("payment", D0, credit=150, id=1)]) == ({("delivery", D0): 0, ("delivery", b["day"]): 50}, 0)
    named = r("payment", D0, credit=120, id=1, allocations=[{"day": str(b["day"]), "amount": "100"}])
    assert settle([a, b, named]) == ({("delivery", D0): 80, ("delivery", b["day"]): 0}, 0)
    assert settle([a, r("payment", D0, credit=130, id=1)])[1] == 30  # an advance
    back = r("reversal", D0, credit=-120, id=2)
    assert settle([a, b, {**named, "reversed": True}, back]) == ({("delivery", D0): 100, ("delivery", b["day"]): 100}, 0)
    assert settle([a, r("payment", D0, credit=130, id=1), r("refund", D0, credit=-30, id=2)]) == ({("delivery", D0): 0, ("refund", 2): 0}, 0)


def test_the_age_of_what_is_open():
    rows = [r("delivery", D0, 10), r("delivery", D0 + timedelta(30), 20), r("opening", D0 - timedelta(100), 5, id=7)]
    got = ages(rows, settle(rows)[0], D0 + timedelta(60))
    assert got == {"d0_30": 20, "d31_60": 10, "d61_90": 0, "older": 5}


@pytest.mark.parametrize(("req", "app", "want"), [(True, True, 160), (True, False, 110), (False, True, 150), (False, False, 100)])
def test_the_policy_decides_what_counts(req, app, want):
    assert exposure(Decimal(100), Decimal(10), Decimal(50), CreditPolicy(count_requests=req, count_approved=app, block=False)) == want


@pytest.mark.parametrize("x", [r("delivery", D0, 100), r("payment", D0, credit=70), r("reversal", D0, credit=-70), r("credit", D0, credit=9, method="adjust"), r("opening", D0, 40), r("reversal", D0, -40)])
def test_every_entry_is_balanced(x):
    assert sum(a for _, a in books.entries(x)) == 0


def sent(w, day=D, amount=1000):  # noqa: F811
    with w.eng.begin() as c:
        c.execute(text("insert into liftings (company_id, day, dealer_id, product_id, cartons, amount, source_tag) values (:c, :d, :dl, :p, 10, :a, 'real')"), dict(c=w.cid, d=day, dl=w.d1, p=w.p, a=amount))


def paid(w, amount, code=201, who="boss", method="cash", dealer=None, **kw):  # noqa: F811
    return send(w, who, "POST", f"/trade/dealers/{dealer or w.d1}/payments", {"day": str(D), "amount": amount, "method": method, "client_key": secrets.token_hex(8)} | kw, code)


def acc(w, who="boss"):  # noqa: F811
    return get(w, who, f"/trade/dealers/{w.d1}/account")


def test_part_payment_advance_and_named_invoice(w):  # noqa: F811
    sent(w, D - timedelta(40), 1000), sent(w, D, 500)
    a = paid(w, 300)
    assert a["balance"] == 1200 and a["ages"] == {"d0_30": 500, "d31_60": 700, "d61_90": 0, "older": 0}
    a = paid(w, 500, method="bkash", reference="TX1", allocations=[{"day": str(D), "amount": 500}])
    open_ = {e["day"]: e["open"] for e in a["entries"] if e["kind"] == "delivery"}
    assert open_ == {str(D): 0, str(D - timedelta(40)): 700}
    assert "has ৳0.00 open" in paid(w, 10, allocations=[{"day": str(D), "amount": 10}], code=422)["detail"]
    assert "advance" in paid(w, 900, code=422)["detail"]
    a = paid(w, 900, advance=True)
    assert (a["balance"], a["advance"]) == (-200, 200)
    assert acc(w, "d1")["balance"] == -200
    r_ = get(w, "boss", "/trade/receivables")
    assert r_["books"]["balanced"] and r_["total"] == -200 and next(d for d in r_["dealers"] if d["id"] == w.d1)["paid"] == 1700


def test_one_transfer_is_booked_once(w):  # noqa: F811
    sent(w)
    key = secrets.token_hex(8)
    paid(w, 100, client_key=key)
    assert paid(w, 100, client_key=key)["balance"] == 900  # the same request again
    paid(w, 100, code=428)
    assert paid(w, 100, again=True)["balance"] == 800
    assert "number" in paid(w, 50, method="bank", code=422)["detail"]
    paid(w, 50, method="nagad", reference="AB12")
    assert "already booked: D1" in paid(w, 50, method="nagad", reference="ab12", dealer=w.d2, advance=True, code=409)["detail"]


def test_taking_back_needs_a_reason_and_keeps_both(w):  # noqa: F811
    sent(w)
    i = paid(w, 400, method="bank", reference="B-1")["entries"][0]["id"]
    send(w, "boss", "POST", f"/trade/cash/{i}/reverse", {"reason": ""}, 422)
    send(w, "d1", "POST", f"/trade/cash/{i}/reverse", {"reason": "wrong dealer"}, 403)
    a = send(w, "boss", "POST", f"/trade/cash/{i}/reverse", {"reason": "wrong dealer"})
    assert a["balance"] == 1000 and [e["kind"] for e in a["entries"]].count("reversal") == 1 and any(e["reversed"] for e in a["entries"])
    send(w, "boss", "POST", f"/trade/cash/{i}/reverse", {"reason": "wrong dealer"}, 409)
    assert paid(w, 400, method="bank", reference="B-1")["balance"] == 600  # the number is free again
    send(w, "boss", "DELETE", f"/trade/cash/{i}", None, 409)
    assert {"dealer_payment", "dealer_taken_back"} <= {x["what"] for x in log(w)} and get(w, "boss", "/trade/receivables")["books"]["balanced"]


def log(w):  # noqa: F811
    with w.eng.connect() as c:
        return [dict(x) for x in c.execute(text("select what, subject, note, before, after from change_log where company_id = :c"), {"c": w.cid}).mappings()]


def test_older_due_and_credit_without_cash(w):  # noqa: F811
    def fix(kind, amount, code=201, note="from the old book"):
        return send(w, "boss", "POST", f"/trade/dealers/{w.d1}/corrections", {"day": str(D), "kind": kind, "amount": amount, "note": note, "client_key": secrets.token_hex(8)}, code)
    fix("opening", 500, note="", code=422)
    fix("opening", 500)
    a = fix("credit", 120, note="broken goods")
    assert a["balance"] == 380
    a = send(w, "boss", "POST", f"/trade/cash/{next(e['id'] for e in a['entries'] if e['kind'] == 'credit')}/reverse", {"reason": "goods were fine"})
    b = get(w, "boss", "/trade/receivables")["books"]
    assert a["balance"] == 500 and b["balanced"] and {x["account"]: x["debit"] - x["credit"] for x in b["accounts"]}["discounts"] == 0


def test_the_money_of_a_salesmans_hand_over_is_not_a_payment_to_the_company(w):  # noqa: F811
    sent(w)
    with w.eng.begin() as c:
        i = c.execute(text("insert into dealer_cash (company_id, day, dealer_id, cash_in, kind, source_tag) values (:c, :d, :dl, 700, 'closing', 'real') returning id"), dict(c=w.cid, d=D, dl=w.d1)).scalar()
        c.execute(text("insert into dealer_cash (company_id, day, dealer_id, cash_in, source_tag) values (:c, :d, :dl, 200, 'real')"), dict(c=w.cid, d=D, dl=w.d1))
    assert acc(w)["balance"] == 800  # an entry of the cash page counts
    send(w, "boss", "POST", f"/trade/cash/{i}/reverse", {"reason": "not here"}, 409)


def test_credit_limit_on_company_orders(goods):  # noqa: F811
    w = goods  # noqa: F811
    sent(w, amount=100)
    send(w, "boss", "PUT", f"/trade/dealers/{w.d1}/credit-limit", {"limit": 400})
    a, b = ask(w, (w.p, 4)), ask(w, (w.p, 4), key="order-key-2")  # 200 each
    c = acc(w)["credit"]
    assert (c["requested"], c["approved"], c["exposure"], c["room"]) == (400, 0, 500, -100)
    assert "৳100.00 over" in answer(w, a, (w.p, 4), code=428)["detail"]
    body = {"lines": [{"product_id": w.p, "cartons": 4}], "limit_ok": True}
    post(w, "boss", f"/trade/company-orders/{a['id']}/decide", body)
    assert acc(w)["credit"]["approved"] == 200 and any("over the credit limit" in (x["note"] or "") for x in log(w))
    send(w, "boss", "PUT", POL, {"count_requests": False, "count_approved": True, "block": True})
    post(w, "boss", f"/trade/company-orders/{b['id']}/decide", body, 409)  # the policy forbids it, also with a yes
    paid(w, 100)
    post(w, "boss", f"/trade/company-orders/{b['id']}/decide", body)
    assert acc(w)["credit"]["exposure"] == 400
    post(w, "boss", f"/trade/company-orders/{a['id']}/send", {"day": str(D)})
    c = acc(w)
    assert (c["balance"], c["credit"]["approved"], c["credit"]["exposure"]) == (200, 200, 400) and c["entries"]


def test_who_may(w):  # noqa: F811
    for path in ("/trade/receivables", f"/trade/dealers/{w.d1}/account"):
        assert cl.get(path).status_code == 401
        get(w, "s1", path, 403)
    get(w, "d1", "/trade/receivables", 403)
    get(w, "d2", f"/trade/dealers/{w.d1}/account", 403)
    paid(w, 5, who="d1", code=403)
    for bad in ({"amount": 0}, {"amount": -5}, {"method": "gold"}, {"day": "2027-03-04", "advance": True}):
        paid(w, bad.pop("amount", 5), **bad, code=422)
    send(w, "d1", "PUT", f"/trade/dealers/{w.d1}/credit-limit", {"limit": 5}, 403)
    send(w, "d1", "PUT", POL, {"count_requests": False, "count_approved": True, "block": True}, 403)


def test_another_companys_dealer_does_not_exist(w, eng):  # noqa: F811
    with eng.begin() as c:
        other = c.execute(text("insert into companies (id, slug, name, profile) values (gen_random_uuid(), :s, 'O', '{}') returning id"), {"s": f"test-o-{secrets.token_hex(4)}"}).scalar()
        d = c.execute(text("insert into dealers (company_id, code, name, source_tag) values (:c, 'X', 'X', 'real') returning id"), {"c": other}).scalar()
        i = c.execute(text("insert into dealer_cash (company_id, day, dealer_id, cash_in, source_tag) values (:c, :d, :dl, 7, 'real') returning id"), dict(c=other, d=D, dl=d)).scalar()
    try:
        get(w, "boss", f"/trade/dealers/{d}/account", 404)
        paid(w, 5, dealer=d, code=404)
        send(w, "boss", "POST", f"/trade/cash/{i}/reverse", {"reason": "not mine"}, 404)
        send(w, "boss", "PUT", f"/trade/dealers/{d}/credit-limit", {"limit": 5}, 404)
        assert d not in {x["id"] for x in get(w, "boss", "/trade/receivables")["dealers"]}
    finally:
        with eng.begin() as c:
            c.execute(text("delete from dealer_cash where company_id = :c"), {"c": other})
            c.execute(text("delete from dealers where company_id = :c"), {"c": other})
            c.execute(text("delete from companies where id = :c"), {"c": other})
