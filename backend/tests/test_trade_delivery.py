"""B5: dealer delivery and returns at delivery. Unit + HTTP tests need no DB; integration tests run on Postgres."""
import secrets
from datetime import date, datetime, timezone
from decimal import Decimal
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app import clock
from app.field.checkin import BD
from app.main import app
from app.security import Principal, create_user, current_user
from app.trade.delivery import (
    DeliveryLineInput,
    OrderLineSpec,
    allowed_return_reasons,
    delivery_status,
    secondary_summary,
    validate_collected_amount,
    validate_delivery,
)

DAY_ORDER = date(2027, 10, 10)
DAY_DELIV = date(2027, 10, 11)
DAY_NEXT = date(2027, 10, 12)


# ---------- 1. Pure unit tests (zero DB, zero HTTP) ----------


def test_allowed_return_reasons_loads_from_erp_yaml():
    reasons = allowed_return_reasons()
    assert "no_demand" in reasons
    assert "damaged" in reasons
    assert "shop_closed" in reasons
    assert len(reasons) >= 5


def test_default_delivered_qty_equals_ordered_and_gives_delivered_status():
    lines = [
        OrderLineSpec(product_id=1, ordered_qty=10, unit_price=Decimal("10.50"), product_name="Biscuit"),
        OrderLineSpec(product_id=2, ordered_qty=4, unit_price=Decimal("25.00"), product_name="Chips"),
    ]
    # Omitting all inputs defaults every line to full delivery
    plan = validate_delivery(lines, [])
    assert plan.status == "delivered"
    assert plan.delivered_qty == 14
    assert plan.returned_qty == 0
    assert plan.delivered_value == Decimal("205.00")
    assert [(x.product_id, x.delivered_qty, x.returned_qty) for x in plan.lines] == [(1, 10, 0), (2, 4, 0)]

    # Omitting delivered_qty on an explicit line input also defaults to ordered_qty
    plan2 = validate_delivery(lines, [DeliveryLineInput(product_id=1, delivered_qty=None, returned_qty=0)])
    assert plan2.status == "delivered"
    assert plan2.delivered_value == Decimal("205.00")


def test_partial_delivery_with_return_counts_secondary_sales_on_delivered_only():
    lines = [OrderLineSpec(product_id=1, ordered_qty=10, unit_price=Decimal("10.50"), product_name="Biscuit")]
    plan = validate_delivery(
        lines,
        [DeliveryLineInput(product_id=1, delivered_qty=8, returned_qty=2, return_reason="no_demand", return_note="  slow  ")],
    )
    assert plan.status == "part_delivered"
    assert plan.delivered_qty == 8
    assert plan.returned_qty == 2
    assert plan.delivered_value == Decimal("84.00")
    assert plan.lines[0].return_reason == "no_demand"
    assert plan.lines[0].return_note == "slow"
    assert secondary_summary(plan.lines) == {"delivered_qty": 8, "returned_qty": 2, "delivered_value": 84.0}
    assert delivery_status(plan.lines) == "part_delivered"


def test_partial_delivery_without_return_and_zero_delivered_all_returned():
    lines = [OrderLineSpec(product_id=1, ordered_qty=10, unit_price=12)]
    short_only = validate_delivery(lines, [DeliveryLineInput(product_id=1, delivered_qty=6, returned_qty=0, return_reason="damaged")])
    assert short_only.status == "part_delivered"
    assert short_only.delivered_qty == 6
    assert short_only.lines[0].return_reason is None
    assert short_only.lines[0].return_note is None

    all_returned = validate_delivery(
        lines, [DeliveryLineInput(product_id=1, delivered_qty=0, returned_qty=10, return_reason="shop_closed")]
    )
    assert all_returned.status == "part_delivered"
    assert all_returned.delivered_qty == 0
    assert all_returned.delivered_value == Decimal("0")
    assert all_returned.returned_qty == 10

    zero_both = validate_delivery(lines, [DeliveryLineInput(product_id=1, delivered_qty=0, returned_qty=0)])
    assert zero_both.status == "part_delivered"
    assert zero_both.delivered_value == Decimal("0")


def test_delivered_plus_returned_exceeding_ordered_raises():
    lines = [OrderLineSpec(product_id=7, ordered_qty=10, unit_price=10, product_name="Soap")]
    with pytest.raises(ValueError, match=r"Soap.*10"):
        validate_delivery(lines, [DeliveryLineInput(product_id=7, delivered_qty=8, returned_qty=3, return_reason="damaged")])
    # Default delivered_qty (10) + returned_qty (1) > 10 must also fail
    with pytest.raises(ValueError, match=r"10"):
        validate_delivery(lines, [DeliveryLineInput(product_id=7, delivered_qty=None, returned_qty=1, return_reason="damaged")])


def test_negative_quantities_and_return_reason_validation():
    lines = [OrderLineSpec(product_id=1, ordered_qty=10, unit_price=10)]
    with pytest.raises(ValueError, match="negative"):
        validate_delivery(lines, [DeliveryLineInput(product_id=1, delivered_qty=-1, returned_qty=0)])
    with pytest.raises(ValueError, match="negative"):
        validate_delivery(lines, [DeliveryLineInput(product_id=1, delivered_qty=5, returned_qty=-1)])
    with pytest.raises(ValueError, match="reason is required"):
        validate_delivery(lines, [DeliveryLineInput(product_id=1, delivered_qty=8, returned_qty=2, return_reason=None)])
    with pytest.raises(ValueError, match="reason is required"):
        validate_delivery(lines, [DeliveryLineInput(product_id=1, delivered_qty=8, returned_qty=2, return_reason="   ")])
    with pytest.raises(ValueError, match="not_a_real_reason"):
        validate_delivery(lines, [DeliveryLineInput(product_id=1, delivered_qty=8, returned_qty=2, return_reason="not_a_real_reason")])


def test_unknown_duplicate_and_empty_order_lines_rejected():
    lines = [OrderLineSpec(product_id=1, ordered_qty=10, unit_price=10)]
    with pytest.raises(ValueError, match="no lines"):
        validate_delivery([], [])
    with pytest.raises(ValueError, match="999"):
        validate_delivery(lines, [DeliveryLineInput(product_id=999, delivered_qty=1)])
    with pytest.raises(ValueError, match="more than once"):
        validate_delivery(lines, [DeliveryLineInput(product_id=1, delivered_qty=5), DeliveryLineInput(product_id=1, delivered_qty=5)])


def test_validate_collected_amount():
    assert validate_collected_amount(None) is None
    assert validate_collected_amount(0) == Decimal("0")
    assert validate_collected_amount("125.50") == Decimal("125.50")
    with pytest.raises(ValueError, match="negative"):
        validate_collected_amount(-0.01)
    with pytest.raises(ValueError, match="valid"):
        validate_collected_amount(float("nan"))
    with pytest.raises(ValueError, match="valid"):
        validate_collected_amount("not-a-number")


# ---------- 2. HTTP role / auth / validation tests (no DB) ----------


def _as_role(role: str, *, slug: str = "acme", dealer_id: int | None = None, salesman_id: int | None = None):
    cid = None if role == "admin" else uuid4()
    return Principal(uuid4(), f"{role}@test.local", role, cid, None if role == "admin" else slug,
                     salesman_id=salesman_id, dealer_id=dealer_id)


def test_http_auth_roles_and_validation_without_db():
    cl = TestClient(app)
    # 401 when unauthenticated
    assert cl.get("/trade/dealer/orders").status_code == 401
    assert cl.get("/trade/dealer/orders/1").status_code == 401
    assert cl.post("/trade/dealer/orders/1/deliver", json={}).status_code == 401

    # 403 for admin, sr, production on all endpoints
    for role in ("admin", "sr", "production"):
        app.dependency_overrides[current_user] = lambda r=role: _as_role(r, salesman_id=1 if r == "sr" else None)
        try:
            assert cl.get("/trade/dealer/orders").status_code == 403, role
            assert cl.get("/trade/dealer/orders/1").status_code == 403, role
            assert cl.post("/trade/dealer/orders/1/deliver", json={}).status_code == 403, role
        finally:
            app.dependency_overrides.pop(current_user, None)

    # 403 when a dealer tries to query another dealer_id
    app.dependency_overrides[current_user] = lambda: _as_role("dealer", dealer_id=10)
    try:
        assert cl.get("/trade/dealer/orders?dealer_id=99").status_code == 403
        # 422 on invalid status filter and negative input
        assert cl.get("/trade/dealer/orders?status=bogus").status_code == 422
        assert cl.post("/trade/dealer/orders/1/deliver", json={"collected_amount": -10}).status_code == 422
        assert cl.post("/trade/dealer/orders/1/deliver", json={"lines": [{"product_id": 1, "delivered_qty": -1}]}).status_code == 422
        assert cl.post("/trade/dealer/orders/1/deliver", json={"lines": [{"product_id": 1, "returned_qty": -2}]}).status_code == 422
    finally:
        app.dependency_overrides.pop(current_user, None)

    # 403 when demo company tries to record delivery (both dealer and company_user)
    for role, did in (("dealer", 10), ("company_user", None)):
        app.dependency_overrides[current_user] = lambda r=role, d=did: _as_role(r, slug="demo", dealer_id=d)
        try:
            assert cl.post("/trade/dealer/orders/1/deliver", json={}).status_code == 403
        finally:
            app.dependency_overrides.pop(current_user, None)


# ---------- 3. Live Postgres DB integration tests ----------


def _bd_ts(day: date, h: int = 11, m: int = 0) -> datetime:
    return datetime(day.year, day.month, day.day, h, m, 0, tzinfo=BD).astimezone(timezone.utc)


@pytest.fixture(scope="module")
def b5(world, eng):
    """Seed two dealers in Company A, one in Company B, and orders on 2027-10-10..2027-10-12. Cleans up in finally."""
    tag, a, b, pw = secrets.token_hex(3), world["a"], world["b"], world["pw"]
    made_unit = None
    out: dict = {"tag": tag}
    app.dependency_overrides[clock.now] = lambda: _bd_ts(DAY_DELIV, 11, 30)
    try:
        with eng.begin() as c:
            unit = c.execute(text("select id from admin_units order by id limit 1")).scalar()
            if unit is None:
                made_unit = unit = f"b5-unit-{tag}"
                c.execute(text("""insert into admin_units (id, level, name, district_id, is_base_unit, stats, geom_tag)
                                  values (:u, 'ward', 'B5 Test Ward', null, false, '{}', 'simulated')"""), {"u": unit})

            def add(table, cid, **v):
                v = {"company_id": cid, "source_tag": "simulated", **v}
                cols = ", ".join(v)
                vals = ", ".join(":" + k for k in v)
                return c.execute(text(f"insert into {table} ({cols}) values ({vals}) returning *"), v).mappings().one().get("id")

            # Company A dealers & logins
            out["dealer_a1"] = add("dealers", a, code=f"B5-A1-{tag}", name="Alpha Traders")
            out["dealer_a2"] = add("dealers", a, code=f"B5-A2-{tag}", name="Beta Traders")
            out["dealer_b1"] = add("dealers", b, code=f"B5-B1-{tag}", name="Other Co Traders")

            phone_a1 = f"017{secrets.randbelow(10**8):08d}"
            phone_a2 = f"017{secrets.randbelow(10**8):08d}"
            phone_b1 = f"017{secrets.randbelow(10**8):08d}"
            create_user(c, None, pw, "dealer", a, phone=phone_a1, dealer_id=out["dealer_a1"])
            create_user(c, None, pw, "dealer", a, phone=phone_a2, dealer_id=out["dealer_a2"])
            create_user(c, None, pw, "dealer", b, phone=phone_b1, dealer_id=out["dealer_b1"])

            # Markets, routes, shops, salesmen, products
            m_a1 = add("markets", a, name=f"Market A1 {tag}", dealer_id=out["dealer_a1"])
            m_a2 = add("markets", a, name=f"Market A2 {tag}", dealer_id=out["dealer_a2"])
            m_b1 = add("markets", b, name=f"Market B1 {tag}", dealer_id=out["dealer_b1"])
            r_a1 = add("routes", a, market_id=m_a1, name="Route A1")
            r_a2 = add("routes", a, market_id=m_a2, name="Route A2")
            r_b1 = add("routes", b, market_id=m_b1, name="Route B1")

            s_a1 = add("shops", a, source="upload", ext_id=f"b5-s1-{tag}", name="Rahim Store", owner_name="Rahim",
                       phone="+8801711111111", union_or_ward_id=unit, upazila_id="u", h3="h", gps_imputed=False, attrs="{}")
            s_a2 = add("shops", a, source="upload", ext_id=f"b5-s2-{tag}", name="Karim Mart", owner_name="Karim",
                       union_or_ward_id=unit, upazila_id="u", h3="h", gps_imputed=False, attrs="{}")
            s_a3 = add("shops", a, source="upload", ext_id=f"b5-s3-{tag}", name="Beta Shop",
                       union_or_ward_id=unit, upazila_id="u", h3="h", gps_imputed=False, attrs="{}")
            s_b1 = add("shops", b, source="upload", ext_id=f"b5-sb-{tag}", name="Company B Shop",
                       union_or_ward_id=unit, upazila_id="u", h3="h", gps_imputed=False, attrs="{}")

            sr_a = add("salesmen", a, ext_id=f"b5-sr-{tag}", name="Hasan", attrs="{}", phone=f"018{secrets.randbelow(10**8):08d}")
            sr_b = add("salesmen", b, ext_id=f"b5-srb-{tag}", name="Bela", attrs="{}", phone=f"018{secrets.randbelow(10**8):08d}")

            p1 = add("products", a, sku=f"B5-P1-{tag}", name="Biscuit", ptr=10.50, attrs="{}")
            p2 = add("products", a, sku=f"B5-P2-{tag}", name="Chips", ptr=25.00, attrs="{}")
            pb = add("products", b, sku=f"B5-PB-{tag}", name="Soap", ptr=15.00, attrs="{}")
            out.update(p1=p1, p2=p2, pb=pb, s_a1=s_a1, s_a2=s_a2)

            def make_order(cid, no, sr, shop, lines, **kw):
                oid = add("orders", cid, order_no=f"B5-{tag}-{no}", salesman_id=sr, shop_id=shop, **kw)
                for pid, qty, price in lines:
                    add("order_lines", cid, order_id=oid, product_id=pid, qty=qty, unit_price=price)
                return oid

            # Order 1: directly assigned to dealer_a1, 10 units of P1 @ 10.50 -> deliver 8, return 2 no_demand
            out["o_partial"] = make_order(
                a, "1", sr_a, s_a1, [(p1, 10, 10.50)],
                route_id=r_a1, dealer_id=out["dealer_a1"], order_day=DAY_ORDER, delivery_day=DAY_DELIV, status="placed",
            )
            # Order 2: dealer_id=NULL, linked via route_id -> market -> dealer_a1 -> full delivery
            out["o_full"] = make_order(
                a, "2", sr_a, s_a2, [(p1, 4, 10.50), (p2, 2, 25.00)],
                route_id=r_a1, dealer_id=None, order_day=DAY_ORDER, delivery_day=DAY_DELIV, status="placed",
            )
            # Order 3: cancelled order on DAY_NEXT for dealer_a1
            out["o_cancelled"] = make_order(
                a, "3", sr_a, s_a1, [(p1, 5, 10.50)],
                route_id=r_a1, dealer_id=out["dealer_a1"], order_day=DAY_DELIV, delivery_day=DAY_NEXT, status="cancelled",
            )
            # Order 4: belongs to dealer_a2 (same company, different dealer)
            out["o_other_dealer"] = make_order(
                a, "4", sr_a, s_a3, [(p1, 6, 10.50)],
                route_id=r_a2, dealer_id=out["dealer_a2"], order_day=DAY_ORDER, delivery_day=DAY_DELIV, status="placed",
            )
            # Order B1: belongs to Company B
            out["o_company_b"] = make_order(
                b, "B1", sr_b, s_b1, [(pb, 3, 15.00)],
                route_id=r_b1, dealer_id=out["dealer_b1"], order_day=DAY_ORDER, delivery_day=DAY_DELIV, status="placed",
            )

        for key, phone in (("h_a1", phone_a1), ("h_a2", phone_a2), ("h_b1", phone_b1)):
            r = world["client"].post("/auth/login", json={"identifier": phone, "password": pw})
            assert r.status_code == 200, r.text
            out[key] = {"Authorization": f"Bearer {r.json()['access_token']}"}
        yield out
    finally:
        app.dependency_overrides.pop(clock.now, None)
        with eng.begin() as c:
            for tbl in ("returns", "deliveries", "order_lines", "orders", "routes", "markets", "shops", "salesmen", "products"):
                c.execute(text(f"delete from {tbl} where company_id in (:a, :b)"), {"a": a, "b": b})
            c.execute(text("delete from users where dealer_id is not null and company_id in (:a, :b)"), {"a": a, "b": b})
            c.execute(text("delete from dealers where company_id in (:a, :b)"), {"a": a, "b": b})
            if made_unit:
                c.execute(text("delete from admin_units where id = :u"), {"u": made_unit})


def test_dealer_order_list_and_filtering(world, b5):
    cl = world["client"]
    # Dealer A1 sees o_partial, o_full (via route's market!), o_cancelled; NOT o_other_dealer or o_company_b
    r = cl.get("/trade/dealer/orders", headers=b5["h_a1"])
    assert r.status_code == 200, r.text
    body = r.json()
    assert "no_demand" in body["return_reasons"]
    ids = {o["id"] for o in body["orders"]}
    assert ids == {b5["o_partial"], b5["o_full"], b5["o_cancelled"]}

    # Filter by day and status
    r_day = cl.get(f"/trade/dealer/orders?day={DAY_DELIV.isoformat()}&status=placed", headers=b5["h_a1"])
    assert r_day.status_code == 200
    assert {o["id"] for o in r_day.json()["orders"]} == {b5["o_partial"], b5["o_full"]}

    # Filter by date_from / date_to
    r_range = cl.get(f"/trade/dealer/orders?date_from={DAY_NEXT.isoformat()}&date_to={DAY_NEXT.isoformat()}", headers=b5["h_a1"])
    assert r_range.status_code == 200
    assert [o["id"] for o in r_range.json()["orders"]] == [b5["o_cancelled"]]

    # company_user can view all company A orders or filter by dealer_id
    r_all = cl.get("/trade/dealer/orders", headers=world["h_a"])
    assert r_all.status_code == 200
    assert {o["id"] for o in r_all.json()["orders"]} == {b5["o_partial"], b5["o_full"], b5["o_cancelled"], b5["o_other_dealer"]}

    r_d2 = cl.get(f"/trade/dealer/orders?dealer_id={b5['dealer_a2']}", headers=world["h_a"])
    assert r_d2.status_code == 200
    assert [o["id"] for o in r_d2.json()["orders"]] == [b5["o_other_dealer"]]


def test_partial_delivery_with_return_and_duplicate_conflict(world, eng, b5):
    cl, oid = world["client"], b5["o_partial"]

    # Invalid payloads rejected with 422 and leave DB untouched
    bad_payloads = [
        {"lines": [{"product_id": b5["p1"], "delivered_qty": 9, "returned_qty": 2, "return_reason": "no_demand"}]},
        {"lines": [{"product_id": b5["p1"], "delivered_qty": 8, "returned_qty": 2}]},
        {"lines": [{"product_id": b5["p1"], "delivered_qty": 8, "returned_qty": 2, "return_reason": "bogus_reason"}]},
        {"lines": [{"product_id": 999999, "delivered_qty": 1, "returned_qty": 0}]},
    ]
    for payload in bad_payloads:
        bad = cl.post(f"/trade/dealer/orders/{oid}/deliver", headers=b5["h_a1"], json=payload)
        assert bad.status_code == 422, (payload, bad.text)

    # Record partial delivery: 8 delivered, 2 returned 'no_demand', collected 84.0
    r = cl.post(
        f"/trade/dealer/orders/{oid}/deliver",
        headers=b5["h_a1"],
        json={
            "collected_amount": 84.0,
            "lines": [
                {
                    "product_id": b5["p1"],
                    "delivered_qty": 8,
                    "returned_qty": 2,
                    "return_reason": "no_demand",
                    "return_note": "shop has leftover stock",
                }
            ],
        },
    )
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["status"] == "part_delivered"
    assert d["delivered_qty"] == 8
    assert d["delivered_total_value"] == 84.0
    assert d["collected_amount"] == 84.0
    assert d["delivery"]["collected_amount"] == 84.0
    assert d["lines"][0]["delivered_qty"] == 8
    assert len(d["returns"]) == 1
    assert d["returns"][0]["qty"] == 2
    assert d["returns"][0]["reason"] == "no_demand"
    assert d["returns"][0]["entered_role"] == "dealer"
    assert d["returns"][0]["note"] == "shop has leftover stock"

    # Verify DB state directly
    with eng.connect() as c:
        st = c.execute(text("select status from orders where id = :o"), {"o": oid}).scalar()
        dq = c.execute(text("select delivered_qty from order_lines where order_id = :o"), {"o": oid}).scalar()
        delivs = c.execute(text("select amount_collected, source_tag from deliveries where order_id = :o"), {"o": oid}).all()
        rtns = c.execute(text("select qty, reason, entered_role, note, day, source_tag from returns where order_id = :o"), {"o": oid}).all()
    assert st == "part_delivered"
    assert dq == 8
    assert len(delivs) == 1 and float(delivs[0][0]) == 84.0 and delivs[0][1] == "real"
    assert len(rtns) == 1 and rtns[0] == (2, "no_demand", "dealer", "shop has leftover stock", DAY_DELIV, "real")

    # Duplicate delivery is rejected with 409 Conflict and never double-counts
    dup = cl.post(
        f"/trade/dealer/orders/{oid}/deliver",
        headers=b5["h_a1"],
        json={"collected_amount": 84.0, "lines": [{"product_id": b5["p1"], "delivered_qty": 8, "returned_qty": 2, "return_reason": "no_demand"}]},
    )
    assert dup.status_code == 409, dup.text
    with eng.connect() as c:
        assert c.execute(text("select count(*) from deliveries where order_id = :o"), {"o": oid}).scalar() == 1
        assert c.execute(text("select count(*) from returns where order_id = :o"), {"o": oid}).scalar() == 1

    # Single order detail returns the recorded delivery and returns
    detail = cl.get(f"/trade/dealer/orders/{oid}", headers=b5["h_a1"])
    assert detail.status_code == 200
    assert detail.json()["status"] == "part_delivered"
    assert len(detail.json()["returns"]) == 1
    assert "no_demand" in detail.json()["return_reasons"]


def test_full_delivery_sets_delivered_and_assigns_null_dealer_id(world, eng, b5):
    cl, oid = world["client"], b5["o_full"]
    # Omitting lines defaults every line to ordered_qty (4*10.50 + 2*25.00 = 92.00)
    r = cl.post(f"/trade/dealer/orders/{oid}/deliver", headers=b5["h_a1"], json={"collected_amount": 92.0})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["status"] == "delivered"
    assert d["dealer_id"] == b5["dealer_a1"]
    assert d["delivered_qty"] == 6
    assert d["delivered_total_value"] == 92.0
    assert d["collected_amount"] == 92.0
    assert d["returns"] == []
    with eng.connect() as c:
        row = c.execute(text("select status, dealer_id from orders where id = :o"), {"o": oid}).one()
        assert row == ("delivered", b5["dealer_a1"])
        assert c.execute(text("select count(*) from returns where order_id = :o"), {"o": oid}).scalar() == 0


def test_cancelled_order_cannot_be_delivered(world, b5):
    r = world["client"].post(f"/trade/dealer/orders/{b5['o_cancelled']}/deliver", headers=b5["h_a1"], json={})
    assert r.status_code == 409


def test_cross_dealer_and_cross_company_tenancy(world, b5):
    cl = world["client"]
    # Dealer A2 cannot view or deliver Dealer A1's order
    assert cl.get(f"/trade/dealer/orders?dealer_id={b5['dealer_a1']}", headers=b5["h_a2"]).status_code == 403
    assert cl.get(f"/trade/dealer/orders/{b5['o_partial']}", headers=b5["h_a2"]).status_code == 404
    assert cl.post(f"/trade/dealer/orders/{b5['o_partial']}/deliver", headers=b5["h_a2"], json={}).status_code == 404

    # Company B cannot view or deliver Company A's orders
    assert cl.get(f"/trade/dealer/orders/{b5['o_partial']}", headers=world["h_b"]).status_code == 404
    assert cl.post(f"/trade/dealer/orders/{b5['o_partial']}/deliver", headers=world["h_b"], json={}).status_code == 404
    assert cl.get(f"/trade/dealer/orders/{b5['o_partial']}", headers=b5["h_b1"]).status_code == 404
    assert cl.post(f"/trade/dealer/orders/{b5['o_partial']}/deliver", headers=b5["h_b1"], json={}).status_code == 404

    # Company B only sees its own order
    r_b = cl.get("/trade/dealer/orders", headers=world["h_b"])
    assert r_b.status_code == 200
    assert [o["id"] for o in r_b.json()["orders"]] == [b5["o_company_b"]]
