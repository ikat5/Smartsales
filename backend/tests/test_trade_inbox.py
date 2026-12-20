"""B4: dealer order inbox. The first tests need no database; the clock is set by the test."""
import secrets
from datetime import date, datetime, timezone

import pytest
from sqlalchemy import text

from app import clock
from app.main import app
from app.security import create_user
from app.trade.inbox import default_day, group_orders

TODAY = date(2027, 3, 1)
TOMORROW = date(2027, 3, 2)


# ---------- no database ----------
def test_default_day_is_tomorrow_of_the_injected_today():
    assert default_day(date(2027, 3, 1)) == date(2027, 3, 2)
    assert default_day(date(2027, 12, 31)) == date(2028, 1, 1)  # across a year
    assert default_day(date(2028, 2, 28)) == date(2028, 2, 29)  # leap day


def _o(id, market, route, shop="s"):
    return {"id": id, "market_id": market and market[0], "market": market and market[1],
            "route_id": route and route[0], "route": route and route[1], "shop": shop}


def test_orders_are_grouped_by_market_then_route_in_name_order():
    colony, station = (2, "Colony"), (1, "Station")
    r1, r2 = (10, "R1"), (11, "R2")
    out = group_orders([_o(5, station, r1), _o(3, colony, r2), _o(4, colony, r1), _o(2, colony, r1), _o(9, colony, r2)])
    assert [m["name"] for m in out] == ["Colony", "Station"]
    assert [[r["name"] for r in m["routes"]] for m in out] == [["R1", "R2"], ["R1"]]
    assert [[o["id"] for o in r["orders"]] for r in out[0]["routes"]] == [[2, 4], [3, 9]]  # by order id inside a route


def test_an_order_without_a_route_goes_to_the_group_with_no_name_last():
    out = group_orders([_o(1, None, None), _o(2, (1, "A"), None), _o(3, (1, "A"), (7, "R"))])
    assert [m["name"] for m in out] == ["A", None]
    assert [(r["id"], [o["id"] for o in r["orders"]]) for r in out[0]["routes"]] == [(7, [3]), (None, [2])]
    assert out[1]["id"] is None and out[1]["routes"][0]["orders"][0]["id"] == 1


def test_no_orders_no_groups():
    assert group_orders([]) == []


# ---------- with the database ----------
def bd(day: date, h: int = 10) -> datetime:
    return datetime(day.year, day.month, day.day, h, tzinfo=timezone.utc)


@pytest.fixture(scope="module")
def f(world, eng):
    """Company A: dealers X and Y with a market each (X also has a second market), shops, routes, products, an SR and
    orders for TOMORROW and one for another day; a dealer login for X and Y. Company B: its own dealer, market and order."""
    pw, tag = world["pw"], secrets.token_hex(3)
    out = {}
    with eng.begin() as c:
        unit = c.execute(text("select id from admin_units order by id limit 1")).scalar()
        if unit is None:
            unit = "test-b4-unit"
            c.execute(text("""insert into admin_units (id, level, name, district_id, is_base_unit, stats, geom_tag)
                              values (:u, 'ward', 'test b4', null, false, '{}', 'simulated') on conflict do nothing"""), {"u": unit})

        def one(sql, **p):
            return c.execute(text(sql), p).scalar()

        def shop(cid, name, k, owner="Owner", phone="+8801711111111"):
            return one("""insert into shops (company_id, source, ext_id, name, owner_name, phone, union_or_ward_id, upazila_id, h3,
                          gps_imputed, attrs, source_tag) values (:c, 'upload', :e, :n, :o, :p, :u, 'u', 'h', false, '{}', 'simulated')
                          returning id""", c=cid, e=f"{tag}-{k}", n=name, o=owner, p=phone, u=unit)

        def dealer(cid, code):
            return one("insert into dealers (company_id, code, name, source_tag) values (:c, :k, :n, 'simulated') returning id",
                       c=cid, k=f"{code}-{tag}", n=f"Dealer {code}")

        def market(cid, name, d):
            return one("insert into markets (company_id, name, dealer_id, source_tag) values (:c, :n, :d, 'simulated') returning id",
                       c=cid, n=name, d=d)

        def route(cid, mid, name):
            return one("insert into routes (company_id, market_id, name, source_tag) values (:c, :m, :n, 'simulated') returning id",
                       c=cid, m=mid, n=name)

        def product(cid, name, ptr):
            return one("""insert into products (company_id, sku, name, ptr, attrs, source_tag) values (:c, :s, :n, :p, '{}', 'simulated')
                          returning id""", c=cid, s=f"{name}-{tag}", n=name, p=ptr)

        def order(cid, sr, shop_id, route_id, dealer_id, day, delivery, lines, status="placed"):
            oid = one("""insert into orders (company_id, order_no, salesman_id, shop_id, route_id, dealer_id, order_day, delivery_day, status, source_tag)
                         values (:c, :no, :sr, :sh, :r, :d, :od, :dd, :st, 'simulated') returning id""",
                      c=cid, no=f"{tag}-{secrets.token_hex(3)}", sr=sr, sh=shop_id, r=route_id, d=dealer_id, od=day, dd=delivery, st=status)
            for pid, qty, price in lines:
                c.execute(text("""insert into order_lines (order_id, product_id, company_id, qty, unit_price, source_tag)
                                  values (:o, :p, :c, :q, :pr, 'simulated')"""), dict(o=oid, p=pid, c=cid, q=qty, pr=price))
            return oid

        a, b = world["a"], world["b"]
        out["x"], out["y"], out["dealer_b"] = dealer(a, "X"), dealer(a, "Y"), dealer(b, "B")
        out["mx"], out["mx2"], out["my"], out["mb"] = market(a, "Colony", out["x"]), market(a, "Amber", out["x"]), market(a, "Zinda", out["y"]), market(b, "Bela", out["dealer_b"])
        out["rx"], out["rx2"], out["ry"], out["rb"] = route(a, out["mx"], "R1"), route(a, out["mx2"], "R9"), route(a, out["my"], "R1"), route(b, out["mb"], "R1")
        out["s1"], out["s2"], out["s3"], out["sy"], out["sb"] = (shop(a, "Rahim Store", "1", "Rahim", "+8801712345678"), shop(a, "Karim Store", "2"),
                                                                  shop(a, "Ghost", "3"), shop(a, "Y shop", "4"), shop(b, "B shop", "5"))
        pa1, pa2, pb = product(a, "Biscuit", 10.50), product(a, "Chips", 25), product(b, "Soap", 5)
        sr_a = one("insert into salesmen (company_id, ext_id, name, attrs, source_tag) values (:c, :e, 'SR', '{}', 'simulated') returning id", c=a, e=f"sr-{tag}")
        sr_b = one("insert into salesmen (company_id, ext_id, name, attrs, source_tag) values (:c, :e, 'SR', '{}', 'simulated') returning id", c=b, e=f"srb-{tag}")
        out["o1"] = order(a, sr_a, out["s1"], out["rx"], out["x"], TODAY, TOMORROW, [(pa1, 10, 10.50), (pa2, 4, 25)])
        out["o2"] = order(a, sr_a, out["s2"], out["rx2"], out["x"], TODAY, TOMORROW, [(pa1, 1, 10.50)])
        out["o_other_day"] = order(a, sr_a, out["s2"], out["rx"], out["x"], TODAY, date(2027, 3, 5), [(pa1, 1, 10.50)])
        out["o_cancelled"] = order(a, sr_a, out["s2"], out["rx"], out["x"], TODAY, TOMORROW, [], status="cancelled")
        out["o_no_route"] = order(a, sr_a, out["s3"], None, out["x"], TODAY, TOMORROW, [(pa2, 2, 25)])
        out["oy"] = order(a, sr_a, out["sy"], out["ry"], out["y"], TODAY, TOMORROW, [(pa1, 3, 10.50)])
        out["ob"] = order(b, sr_b, out["sb"], out["rb"], out["dealer_b"], TODAY, TOMORROW, [(pb, 1, 5)])
        for k, d, cid in (("x", out["x"], a), ("y", out["y"], a), ("b", out["dealer_b"], b)):
            phone = "017" + str(secrets.randbelow(10**8)).zfill(8)
            create_user(c, None, pw, "dealer", cid, phone=phone, dealer_id=d)
            out[f"phone_{k}"] = phone
    for k in ("x", "y", "b"):
        t = world["client"].post("/auth/login", json={"identifier": out[f"phone_{k}"], "password": pw}).json()["access_token"]
        out[f"h_{k}"] = {"Authorization": f"Bearer {t}"}
    app.dependency_overrides[clock.now] = lambda: bd(TODAY)
    yield out
    app.dependency_overrides.pop(clock.now, None)
    with eng.begin() as c:
        for sql in ("delete from orders where company_id in (:a, :b)", "delete from users where dealer_id is not null and company_id in (:a, :b)",
                    "delete from routes where company_id in (:a, :b)", "delete from markets where company_id in (:a, :b)",
                    "delete from dealers where company_id in (:a, :b)", "delete from shops where company_id in (:a, :b)"):
            c.execute(text(sql), {"a": world["a"], "b": world["b"]})


def test_default_day_is_tomorrow_and_the_inbox_is_grouped_by_market_and_route(world, f):
    r = world["client"].get("/trade/inbox", headers=f["h_x"])
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["day"] == "2027-03-02" and body["count"] == 3
    assert [m["name"] for m in body["markets"]] == ["Amber", "Colony", None]
    amber, colony, none = body["markets"]
    assert [(r["name"], [o["id"] for o in r["orders"]]) for r in amber["routes"]] == [("R9", [f["o2"]])]
    assert [(r["name"], [o["id"] for o in r["orders"]]) for r in colony["routes"]] == [("R1", [f["o1"]])]
    assert none["routes"][0]["orders"][0]["id"] == f["o_no_route"]
    assert body["total"] == 105 + 100 + 10.5 + 50


def test_an_order_carries_shop_owner_phone_lines_and_total(world, f):
    o = world["client"].get("/trade/inbox", headers=f["h_x"]).json()["markets"][1]["routes"][0]["orders"][0]
    assert (o["shop"], o["owner_name"], o["phone"], o["total"], o["delivery_day"]) == ("Rahim Store", "Rahim", "+8801712345678", 205.0, "2027-03-02")
    assert [(ln["product"], ln["qty"], ln["unit_price"], ln["total"]) for ln in o["lines"]] == [("Biscuit", 10, 10.5, 105.0), ("Chips", 4, 25.0, 100.0)]


def test_another_day_by_query_and_a_day_without_orders(world, f):
    cl = world["client"]
    r = cl.get("/trade/inbox?day=2027-03-05", headers=f["h_x"]).json()
    assert r["day"] == "2027-03-05" and [o["id"] for m in r["markets"] for rt in m["routes"] for o in rt["orders"]] == [f["o_other_day"]]
    empty = cl.get("/trade/inbox?day=2030-01-01", headers=f["h_x"]).json()
    assert empty["markets"] == [] and empty["count"] == 0 and empty["total"] == 0


def test_dealer_x_never_sees_dealer_y_or_another_company(world, f):
    cl = world["client"]
    ids = lambda h: {o["id"] for m in cl.get("/trade/inbox", headers=h).json()["markets"] for r in m["routes"] for o in r["orders"]}  # noqa: E731
    assert f["oy"] not in ids(f["h_x"]) and ids(f["h_y"]) == {f["oy"]} and ids(f["h_b"]) == {f["ob"]}
    assert cl.get(f"/trade/inbox/orders/{f['o1']}", headers=f["h_x"]).status_code == 200
    for other in ("h_y", "h_b"):  # asking for an id directly gives the same answer as an id that does not exist
        assert cl.get(f"/trade/inbox/orders/{f['o1']}", headers=f[other]).status_code == 404
    assert cl.get(f"/trade/inbox/orders/{f['ob']}", headers=f["h_x"]).status_code == 404
    assert cl.get("/trade/inbox/orders/999999999", headers=f["h_x"]).status_code == 404


def test_a_market_given_to_another_dealer_moves_its_orders_with_it(world, f, eng):
    cl = world["client"]
    with eng.begin() as c:
        c.execute(text("update markets set dealer_id = :d where id = :m"), {"d": f["y"], "m": f["mx"]})
    try:
        assert cl.get(f"/trade/inbox/orders/{f['o1']}", headers=f["h_x"]).status_code == 404
        assert cl.get(f"/trade/inbox/orders/{f['o1']}", headers=f["h_y"]).status_code == 200
    finally:
        with eng.begin() as c:
            c.execute(text("update markets set dealer_id = :d where id = :m"), {"d": f["x"], "m": f["mx"]})


def test_a_cancelled_order_is_not_listed_nor_printed(world, f):
    assert world["client"].get(f"/trade/inbox/orders/{f['o_cancelled']}", headers=f["h_x"]).status_code == 404


def test_bad_day_is_422(world, f):
    for bad in ("tomorrow", "2027-13-01", ""):
        assert world["client"].get(f"/trade/inbox?day={bad}", headers=f["h_x"]).status_code == 422


def test_order_id_is_validated(world, f):
    assert world["client"].get("/trade/inbox/orders/abc", headers=f["h_x"]).status_code == 422


def test_not_signed_in_and_other_roles_are_kept_out(world, f):
    cl = world["client"]
    for url in ("/trade/inbox", f"/trade/inbox/orders/{f['o1']}"):
        assert cl.get(url).status_code == 401
        for h in ("h_a", "h_admin"):  # a manager reads dealers' orders through the reports, an admin never
            assert cl.get(url, headers=world[h]).status_code == 403
