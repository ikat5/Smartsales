"""No visit before Start work; orders of a shop and of a salesman reach the other one; the company removes people. Company of test_day_plan_api."""
from datetime import timedelta

import pytest
from sqlalchemy import text

from tests.test_day_plan_api import D, _clock, begin, cl, clock, get, plan, send, w  # noqa: F401
from tests.test_distribution_flow import answer, bring, entry, key, shop_order, x  # noqa: F401

START = "Start work"


def try_all(x, code, ago=0, lines=()):  # noqa: F811
    """Everything a salesman does at a shop. Returns what the server said."""
    a1, h = x.shop["a1"], x.h["s1"] | ({"X-Ago-Seconds": str(ago)} if ago else {})
    calls = [(f"/field/sr/shops/{a1}/payment", {"paid": 1, "advance": True}), ("/field/sr/returns", {"shop_id": a1, "product_id": x.p, "qty": 1, "reason": "damaged"}), *lines]
    said = [cl.post(p, headers=h, json=j) for p, j in calls]
    assert [r.status_code for r in said] == [code] * len(calls), [r.text for r in said]
    return [r.text for r in said]


def open_visit(x, code=200):  # noqa: F811
    return send(x, "s1", "POST", "/field/sr/visits", {"shop_id": x.shop["a1"], "lon": x.lon, "lat": x.lat}, code)


def test_nothing_at_a_shop_before_start_work(x):  # noqa: F811
    o = shop_order(x, {x.p: 2})["id"]
    answer(x, o)
    at_shop = [(f"/field/sr/orders/{o}/deliver", {"lines": []}), (f"/field/sr/orders/{o}/failed", {"reason": "Owner away"})]
    assert START in open_visit(x, 409)["detail"]
    assert all(START in t for t in try_all(x, 409, lines=at_shop))
    begin(x)
    v = open_visit(x)
    send(x, "s1", "POST", f"/field/sr/visits/{v['id']}/end", {"outcome": "no_need"})
    try_all(x, 200)
    bring(x, o, who="s1")


def test_after_end_work_a_visit_needs_a_new_start_but_money_can_still_be_written(x):  # noqa: F811
    begin(x)
    send(x, "s1", "POST", "/field/sr/end-day", {})
    assert "again" in open_visit(x, 409)["detail"]
    try_all(x, 200)
    begin(x)
    open_visit(x)


def test_a_shop_that_is_not_on_the_list_says_so_first(x):  # noqa: F811
    send(x, "s1", "POST", "/field/sr/visits", {"shop_id": x.shop["c1"], "lon": x.lon, "lat": x.lat}, 403)


def offline(x, name):  # noqa: F811
    from app.clock import now
    from app.main import app
    at = app.dependency_overrides[now]()
    spot = {"lon": x.lon + (int(name[1]) - 1) / 10000, "lat": x.lat, "accuracy": 5}
    r = cl.post("/field/sr/offline-visit", headers=x.h["s1"] | {"X-Ago-Seconds": "60"}, json=spot | {
        "client_key": key(), "shop_id": x.shop[name], "lasted_s": 300, "outcome": "no_need", "phone_at": (at - timedelta(seconds=360)).isoformat(),
        "here": spot | {"phone_at": (at - timedelta(seconds=60)).isoformat()}})
    assert r.status_code == 200, r.text
    with x.eng.connect() as c:
        return tuple(c.execute(text("select verdict, verdict_why from visits where shop_id = :s order by id desc limit 1"), {"s": x.shop[name]}).one())


def test_without_internet_the_visit_is_taken_and_the_dealer_checks_it(x):  # noqa: F811
    assert offline(x, "a1") == ("check", "not_started")
    assert [r["verdict_why"] for r in get(x, "d1", "/trade/dealer/visits/doubtful")] == ["not_started"]
    try_all(x, 200, ago=60)
    begin(x)
    assert offline(x, "a2") == ("verified", None)


def test_orders_reach_the_other_side_at_once(x):  # noqa: F811
    path = "/field/sr/open-orders"
    mine = shop_order(x, {x.p: 2})
    send(x, "s1", "POST", f"/field/sr/shops/{x.shop['b1']}/orders", {"client_key": key(), "confirmed_how": "phone", "lines": [{"product_id": x.p, "qty": 1}]}, 201)
    byman = send(x, "s1", "POST", f"/field/sr/shops/{x.shop['a1']}/orders", {"client_key": key(), "confirmed_how": "phone", "lines": [{"product_id": x.p, "qty": 3}]}, 201)
    # the salesman: also the shop that is not on today's list, and a salesman of the same dealer without a list
    rows = get(x, "s1", path)
    assert [(r["shop"], r["channel"], r["total"]) for r in rows] == [("a1", "salesman", 300), ("b1", "salesman", 100), ("a1", "shop_app", 200)]
    assert len(get(x, "s2", path)) == 3
    news = [(n["kind"], n["subject"]) for n in get(x, "s1", "/news")["items"]]
    assert ("shop_order", f"{mine['order_no']} · a1") in news
    # the shop
    assert [(o["id"], o["own"]) for o in get(x, "o", "/shops/me/orders")] == [(byman["id"], False), (mine["id"], True)]
    assert [(n["kind"], n["note"]) for n in get(x, "o", "/news")["items"]] == [("order_by_salesman", "S1")]
    send(x, "o", "POST", f"/shops/me/orders/{mine['id']}/cancel", {})
    assert len(get(x, "s1", path)) == 2 and "shop_cancelled" in [n["kind"] for n in get(x, "s1", "/news")["items"]]
    assert cl.get(path).status_code == 401
    get(x, "d1", path, 403)


def test_the_orders_of_the_day_show_what_is_done_and_what_is_left(x):  # noqa: F811
    path = "/field/sr/day-orders"
    done, cut, gone, new = (shop_order(x, {x.p: q}) for q in (2, 5, 1, 3))
    answer(x, done["id"]), answer(x, cut["id"])
    bring(x, done["id"], {x.p: 2}, collected_amount=0), bring(x, cut["id"], {x.p: 4}, collected_amount=0)
    send(x, "o", "POST", f"/shops/me/orders/{gone['id']}/cancel", {})
    rows = {r["id"]: r for r in get(x, "s1", path)}
    assert [(rows[o["id"]]["status"], rows[o["id"]]["pending_qty"], rows[o["id"]]["pending_total_value"], rows[o["id"]]["delivered_total"]) for o in (done, cut, gone, new)] == [
        ("delivered", 0, 0, 200), ("part_delivered", 1, 100, 400), ("cancelled", 0, 0, 0), ("requested", 3, 300, 0)]
    assert (rows[cut["id"]]["shop"], rows[cut["id"]]["mine"], rows[cut["id"]]["channel"], rows[cut["id"]]["lines"][0]["pending_qty"]) == ("a1", False, "shop_app", 1)
    assert cl.get(path).status_code == 401
    get(x, "d1", path, 403)


# ---------- the company removes people ----------
def rm(x, kind, i, code=204, who="boss"):  # noqa: F811
    r = cl.delete(f"/trade/people/{kind}/{i}", headers=x.h[who])
    assert r.status_code == code, r.text


def test_a_shop_goes_with_its_login_and_open_orders_and_its_past_stays(x):  # noqa: F811
    a1 = x.shop["a1"]
    old = shop_order(x, {x.p: 1})["id"]
    answer(x, old), bring(x, old, {x.p: 1}, collected_amount=0)
    open_ = shop_order(x, {x.p: 2})["id"]
    entry(x, due_added=50)
    say = get(x, "boss", f"/trade/people/shop/{a1}")
    assert say["name"] == "a1" and "The login stops working at once." in say["effects"]
    assert any(e.startswith("1 open order is") for e in say["effects"]) and any("৳150.00" in e for e in say["effects"])
    row = next(r for r in get(x, "boss", "/trade/people/shops") if r["id"] == a1)
    assert (row["kind"], row["market"], row["dealer"], bool(row["login"])) == ("shop", "A", "D1", True)
    rm(x, "shop", a1)
    assert cl.get("/shops/me/orders", headers=x.h["o"]).status_code == 401
    assert a1 not in [s["id"] for s in get(x, "boss", "/trade/people/shops") + get(x, "d1", "/trade/dealer/shops") + get(x, "boss", "/field/shops?q=a1")]
    assert [s["name"] for r in get(x, "s1", "/field/sr/routes")["routes"] for s in r["shops"]] == ["a2"]
    with x.eng.connect() as c:
        assert dict(c.execute(text("select id, status from orders where shop_id = :s"), {"s": a1}).all()) == {old: "delivered", open_: "cancelled"}
        assert c.execute(text("select reason from order_events where order_id = :o order by id desc limit 1"), {"o": open_}).scalar() == "The company removed this shop."
        assert c.execute(text("select count(*) from shop_ledger where shop_id = :s"), {"s": a1}).scalar() == 1
        assert c.execute(text("select subject from change_log where what = 'shop_removed' and company_id = :c"), {"c": x.cid}).scalar() == "a1"
    rm(x, "shop", a1, 404)


def test_a_salesman_goes_from_the_plan_and_the_team(x):  # noqa: F811
    s = x.sr[0]
    plan(x, (s, "A", ["a3"]))  # tomorrow
    rm(x, "salesman", s)
    assert cl.get("/field/sr/today", headers=x.h["s1"]).status_code == 401
    assert s not in [m["id"] for m in get(x, "boss", "/field/salesmen") + get(x, "d1", "/trade/dealer/live")["salesmen"] + [r for v in get(x, "boss", "/field/live").values() if isinstance(v, list) for r in v if "id" in r]]
    with x.eng.connect() as c:
        for t in ("sr_assignments", "sr_day_shops"):
            assert c.execute(text(f"select count(*) from {t} where salesman_id = :s"), {"s": s}).scalar() == 0
    send(x, "boss", "POST", "/field/salesmen", {"ext_id": "S1", "name": "New"}, 201)  # the ID is free again


def test_a_day_that_has_started_stays_in_the_records(x):  # noqa: F811
    begin(x)
    open_visit(x)
    rm(x, "salesman", x.sr[0])
    with x.eng.connect() as c:
        assert c.execute(text("select count(*) from sr_assignments where salesman_id = :s"), {"s": x.sr[0]}).scalar() == 1
        assert c.execute(text("select count(*) from visits where salesman_id = :s"), {"s": x.sr[0]}).scalar() == 1


def test_a_dealer_goes_and_leaves_the_salesmen_and_markets_free(x):  # noqa: F811
    o = shop_order(x, {x.p: 2})["id"]
    say = get(x, "boss", f"/trade/people/dealer/{x.d1}")["effects"]
    assert "2 salesmen and 2 markets have no dealer until you choose another one." in say
    rm(x, "dealer", x.d1)
    assert cl.get("/trade/dealer/orders", headers=x.h["d1"]).status_code == 401
    assert [d["id"] for d in get(x, "boss", "/trade/dealers")] == [x.d2]
    get(x, "boss", f"/trade/dealers/{x.d1}", 404)
    assert [d["id"] for d in get(x, "boss", "/trade/territories")["dealers"]] == [x.d2]
    assert [d["id"] for d in get(x, "boss", "/trade/receivables")["dealers"]] == [x.d2]
    assert {m["dealer_id"] for m in get(x, "boss", "/field/salesmen")} == {None, x.d2}
    assert next(r["status"] for r in get(x, "o", "/shops/me/orders") if r["id"] == o) == "cancelled"
    send(x, "boss", "POST", "/trade/dealers", {"code": "D1", "name": "Again"}, 201)


def test_a_request_without_a_shop_goes_too(x):  # noqa: F811
    with x.eng.begin() as c:
        unit = c.execute(text("select union_or_ward_id, upazila_id from shops where id = :s"), {"s": x.shop["a1"]}).one()
        uid = c.execute(text("insert into users (id, company_id, email, password_hash, role) values (gen_random_uuid(), :c, :e, '!', 'shop') returning id"),
                        {"c": x.cid, "e": f"{key()}@test.local"}).scalar()
        a = c.execute(text("""insert into shop_applications (company_id, user_id, shop_name, owner_name, phone, address, shop_type, point, location_source, located_at,
            union_or_ward_id, upazila_id, h3, source_tag) values (:c, :u, 'Wait', 'W', '1', 'x', 'grocery', st_setsrid(st_point(91.8, 24.9), 4326), 'pin', now(), :w, :z, 'x', 'real') returning id"""),
                      {"c": x.cid, "u": uid, "w": unit[0], "z": unit[1]}).scalar()
    assert ("request", a) in [(r["kind"], r["id"]) for r in get(x, "boss", "/trade/people/shops")]
    rm(x, "request", a)
    assert ("request", a) not in [(r["kind"], r["id"]) for r in get(x, "boss", "/trade/people/shops")]
    with x.eng.connect() as c:
        assert c.execute(text("select count(*) from users where id = :u"), {"u": uid}).scalar() == 0
        assert c.execute(text("select status from shop_applications where id = :a"), {"a": a}).scalar() == "rejected"


@pytest.mark.parametrize("kind", ["dealer", "salesman", "shop", "request"])
def test_only_the_own_company_may_remove(x, world, kind):  # noqa: F811
    i = {"dealer": x.d1, "salesman": x.sr[0], "shop": x.shop["a1"], "request": 1}[kind]
    path = f"/trade/people/{kind}/{i}"
    for method in ("get", "delete"):
        assert getattr(cl, method)(path).status_code == 401
        for who in ("d1", "s1", "o"):
            assert getattr(cl, method)(path, headers=x.h[who]).status_code == 403
        assert getattr(cl, method)(path, headers=world["h_b"]).status_code == 404  # another company
    assert cl.get("/trade/people/shops", headers=x.h["d1"]).status_code == 403
    assert cl.delete("/trade/people/market/1", headers=x.h["boss"]).status_code == 422
