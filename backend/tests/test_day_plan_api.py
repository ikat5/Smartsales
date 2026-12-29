"""The dealer plans the salesmen's days; the night rule; payments and promised days. Own company, removed afterwards."""
import secrets
from datetime import date, datetime, time, timedelta
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app import security
from app.clock import DHAKA, now
from app.main import app
from app.routers.company import delete_company_data

D = date(2027, 3, 3)
cl = TestClient(app)


def clock(day, hour, minute=0):
    app.dependency_overrides[now] = lambda: datetime.combine(day, time(hour, minute), DHAKA)


@pytest.fixture(autouse=True)
def _clock():
    clock(D, 12)
    yield
    app.dependency_overrides.pop(now, None)


@pytest.fixture
def w(eng):
    """One company: dealer 1 (markets A and B, shops a1-a3 and b1, salesmen 1 and 2) and dealer 2 (market C, shop c1, salesman 3)."""
    tag, x = secrets.token_hex(4), SimpleNamespace(h={}, shop={})
    with eng.begin() as c:
        lon, lat, unit, upa = c.execute(text("""select st_x(p), st_y(p), id, coalesce(parent_id, id) from (select st_pointonsurface(geom) p, id, parent_id
                                                from admin_units where is_base_unit order by id limit 1) q""")).one()
        x.lon, x.lat = lon, lat
        x.cid = c.execute(text("insert into companies (id, slug, name, profile) values (gen_random_uuid(), :s, 'Plan', '{}') returning id"),
                          {"s": f"test-plan-{tag}"}).scalar()

        def one(sql, **p):
            return c.execute(text(sql), {"c": x.cid, **p}).scalar()
        x.d1, x.d2 = (one("insert into dealers (company_id, code, name, source_tag) values (:c, :k, :k, 'real') returning id", k=k) for k in ("D1", "D2"))
        x.mk, x.rt = {}, {}
        for n, d in (("A", x.d1), ("B", x.d1), ("C", x.d2)):
            x.mk[n] = one("""insert into markets (company_id, name, dealer_id, start_point, source_tag) values (:c, :n, :d,
                             st_setsrid(st_point(:x, :y), 4326), 'real') returning id""", n=n, d=d, x=lon, y=lat)
            x.rt[n] = one("insert into routes (company_id, market_id, name, source_tag) values (:c, :m, 'R', 'real') returning id", m=x.mk[n])
        for i, n in enumerate(("a1", "a2", "a3", "b1", "c1")):
            x.shop[n] = one("""insert into shops (company_id, source, ext_id, name, union_or_ward_id, upazila_id, h3, gps_imputed, attrs, source_tag, geom)
                values (:c, 'upload', :n, :n, :u, :up, 'x', false, '{}', 'real', st_setsrid(st_point(:x, :y), 4326)) returning id""",
                            n=n, u=unit, up=upa, x=lon + i / 10000, y=lat)
            one("insert into route_shops (route_id, shop_id, company_id, seq, source_tag) values (:r, :s, :c, :q, 'real') returning seq",
                r=x.rt[n[0].upper()], s=x.shop[n], q=i + 1)
        x.sr = [one("""insert into salesmen (company_id, ext_id, name, dealer_id, attrs, source_tag) values (:c, :e, :e, :d, '{}', 'real') returning id""",
                    e=f"S{i}", d=d) for i, d in enumerate((x.d1, x.d1, x.d2), 1)]
        x.p = one("insert into products (company_id, sku, name, ptr, attrs, source_tag) values (:c, 'P', 'P', 100, '{}', 'real') returning id")
        for who, role, kw in (("boss", "company_user", {}), ("d1", "dealer", {"dealer_id": x.d1}), ("d2", "dealer", {"dealer_id": x.d2}),
                              ("s1", "sr", {"salesman_id": x.sr[0]}), ("s2", "sr", {"salesman_id": x.sr[1]})):
            uid = security.create_user(c, f"{who}-{tag}@test.local", "a-long-password", role, x.cid, **kw)
            x.h[who] = {"Authorization": f"Bearer {security.issue_token(uid, role)}"}
    x.eng = eng
    yield x
    delete_company_data(x.cid)
    with eng.begin() as c:
        c.execute(text("delete from companies where id = :i"), {"i": x.cid})


@pytest.fixture
def night_rule(monkeypatch):
    """The rule that a suggestion becomes the plan at night is off for everybody (config `plan_by_itself`); its code stays tested."""
    monkeypatch.setattr("app.trade.day_plan_store.by_itself", lambda: True)


def get(w, who, path, code=200):
    r = cl.get(path, headers=w.h[who])
    assert r.status_code == code, r.text
    return r.json()


def send(w, who, method, path, body, code=200):
    r = cl.request(method, path, headers=w.h[who], json=body)
    assert r.status_code == code, r.text
    return r.json()


def begin(w, who="s1"):
    """Start work, as the salesman does in the morning: without it no shop can be visited."""
    assert send(w, who, "POST", "/field/sr/check-in", {"lon": w.lon, "lat": w.lat})["result"] in ("on_time", "late", "already")


def pay(w, name, who="d1", code=200, **kw):
    root = "/trade/dealer" if who.startswith("d") else "/field/sr"
    return send(w, who, "POST", f"{root}/shops/{w.shop[name]}/payment", kw, code)


def plan(w, *lists, day=D + timedelta(days=1), code=200, who="d1", early="planned at noon in this test"):
    return send(w, who, "PUT", "/trade/dealer/day-plan",
                {"day": day.isoformat(), "salesmen": [{"salesman_id": s, "market_id": w.mk[m], "shop_ids": [w.shop[n] for n in ns]} for s, m, ns in lists], "early_reason": early}, code)


def names(p, sid):
    return [s["name"] for m in p["salesmen"] if m["id"] == sid for s in m["shops"]]


def order(w, name, day, status="placed"):
    with w.eng.begin() as c:
        oid = c.execute(text("""insert into orders (company_id, order_no, shop_id, route_id, dealer_id, order_day, delivery_day, status, source_tag)
            values (:c, :n, :s, :r, :d, :od, :dd, :st, 'real') returning id"""),
                        dict(c=w.cid, n=secrets.token_hex(4), s=w.shop[name], r=w.rt[name[0].upper()], d=w.d1, od=day - timedelta(days=1), dd=day, st=status)).scalar()
        c.execute(text("insert into order_lines (order_id, product_id, company_id, qty, unit_price, source_tag) values (:o, :p, :c, 5, 100, 'real')"),
                  dict(o=oid, p=w.p, c=w.cid))
    return oid


def test_the_suggestion_is_for_tomorrow_and_nothing_is_saved_before_the_evening(w, night_rule):
    p = get(w, "d1", "/trade/dealer/day-plan")
    assert p["day"] == str(D + timedelta(days=1)) and p["status"] == "suggested"
    assert sorted(names(p, w.sr[0]) + names(p, w.sr[1])) == ["a1", "a2", "a3", "b1"]
    assert "c1" not in str(p) and w.sr[2] not in [m["id"] for m in p["salesmen"]]
    clock(D, 20, 59)
    assert get(w, "d1", "/trade/dealer/day-plan")["status"] == "suggested"
    clock(D, 21)
    assert get(w, "d1", "/trade/dealer/day-plan")["status"] == "auto"


def test_a_salesman_sees_no_shops_until_the_dealer_assigns_them(w):
    clock(D + timedelta(days=1), 8)
    p = get(w, "d1", f"/trade/dealer/day-plan?day={D + timedelta(days=1)}")
    assert (p["status"], p["auto_at"]) == ("suggested", None) and len(names(p, w.sr[0]) + names(p, w.sr[1])) == 4
    t = get(w, "d1", "/trade/dealer/today")
    assert (t["assigned_today"], t["office"], t["plan_auto_at"]) == (False, False, None)
    assert get(w, "s1", "/field/sr/today")["market"] is None and get(w, "s1", "/field/sr/routes")["routes"] == []
    plan(w, (w.sr[0], "A", ["a1", "a2"]), day=D + timedelta(days=1))  # one tap on Assign sends the suggestion
    assert get(w, "d1", "/trade/dealer/today")["assigned_today"] is True
    assert [s["name"] for r in get(w, "s1", "/field/sr/routes")["routes"] for s in r["shops"]] == ["a1", "a2"]


def test_without_the_dealer_the_salesman_still_gets_a_list_in_the_morning(w, night_rule):
    pay(w, "a2", due_added=300, promised_day=str(D + timedelta(days=1)))
    clock(D + timedelta(days=1), 8)
    assert get(w, "s1", "/field/sr/today")["market"]
    shops = [s for who in ("s1", "s2") for r in get(w, who, "/field/sr/routes")["routes"] for s in r["shops"]]
    a2 = next(s for s in shops if s["name"] == "a2")
    assert len(shops) == 4 and a2["reasons"][0]["code"] == "promise_today" and a2["owed"] == 300
    assert len(get(w, "s1", "/field/sr/route-map")["shops"]) + len(get(w, "s2", "/field/sr/route-map")["shops"]) == 4


def test_the_dealers_plan_wins_and_a_left_out_salesman_is_off(w):
    p = plan(w, (w.sr[0], "A", ["a3", "b1"]))
    assert p["status"] == "confirmed" and names(p, w.sr[0]) == ["a3", "b1"] and names(p, w.sr[1]) == []
    assert {s["name"] for s in p["rest"]} == {"a1", "a2"}
    clock(D + timedelta(days=1), 8)
    assert get(w, "s2", "/field/sr/today")["market"] is None
    listed = [s["name"] for r in get(w, "s1", "/field/sr/routes")["routes"] for s in r["shops"]]
    assert listed == ["a3", "b1"]  # also the shop of the other market
    here = {"lon": w.lon, "lat": w.lat}
    assert send(w, "s1", "POST", "/field/sr/check-in", here)["result"] in ("on_time", "late")
    v = send(w, "s1", "POST", "/field/sr/visits", {"shop_id": w.shop["b1"], **here})
    assert send(w, "s1", "POST", f"/field/sr/visits/{v['id']}/end", {"lines": [{"product_id": w.p, "qty": 1}]})["order"]["status"] == "requested"
    send(w, "s1", "POST", "/field/sr/visits", {"shop_id": w.shop["c1"], **here}, 403)
    day = D + timedelta(days=1)
    assert "already visited b1" in plan(w, (w.sr[0], "A", ["a3"]), day=day, code=409)["detail"]
    assert "already started" in plan(w, (w.sr[0], "B", ["b1"]), day=day, code=409)["detail"]
    assert names(plan(w, (w.sr[0], "A", ["a1", "b1"]), day=day), w.sr[0]) == ["a1", "b1"]
    boss = get(w, "boss", f"/field/day-routes/{w.sr[0]}?day={day}")
    assert boss["assigned"] == 2


def test_a_plan_with_a_mistake_is_refused(w):
    s1, s2, s3 = w.sr
    for lists, word in (([(s3, "A", ["a1"])], "own salesmen"), ([(s1, "C", ["a1"])], "your markets"), ([(s1, "A", ["c1"])], "own routes"),
                        ([(s1, "A", ["a1"]), (s2, "A", ["a1"])], "one list only"), ([(s1, "A", [])], "at least one shop"),
                        ([(s1, "A", ["a1"]), (s1, "B", ["b1"])], "one list")):
        assert word in plan(w, *lists, code=422)["detail"]
    for day in (D - timedelta(days=1), D + timedelta(days=8)):
        plan(w, (s1, "A", ["a1"]), day=day, code=422)
    with w.eng.begin() as c:
        c.execute(text("update markets set start_point = null where id = :m"), {"m": w.mk["A"]})
    assert "no starting point" in plan(w, (s1, "A", ["a1"]), code=422)["detail"]


def test_who_may_do_what(w):
    for path in ("/trade/dealer/day-plan", "/trade/dealer/dues"):
        assert cl.get(path).status_code == 401
        for who in ("boss", "s1"):
            get(w, who, path, 403)
    plan(w, (w.sr[0], "A", ["a1"]), who="boss", code=403)
    pay(w, "c1", paid=1, code=404)
    send(w, "d1", "PUT", f"/trade/dealer/markets/{w.mk['C']}/days", {"closed_days": [4], "haat_days": []}, 404)
    send(w, "d1", "PUT", f"/trade/dealer/markets/{w.mk['A']}/days", {"closed_days": [7], "haat_days": []}, 422)
    body = {"salesman_id": w.sr[0], "day": str(D), "market_id": w.mk["A"]}
    assert "dealer" in send(w, "boss", "PUT", "/field/assignments", body, 409)["detail"]
    send(w, "boss", "PUT", f"/field/salesmen/{w.sr[0]}", {"dealer_id": 999999999}, 422)
    send(w, "boss", "PUT", f"/field/salesmen/{w.sr[0]}", {"dealer_id": None})
    assert next(m for m in get(w, "boss", "/field/salesmen") if m["id"] == w.sr[0])["dealer_id"] is None
    send(w, "boss", "PUT", "/field/assignments", body)
    assert len(get(w, "s1", "/field/sr/routes")["routes"][0]["shops"]) == 3  # the company's way still gives the whole market


def test_a_closed_market_is_left_out(w):
    tomorrow = (D + timedelta(days=1)).weekday()
    send(w, "d1", "PUT", f"/trade/dealer/markets/{w.mk['A']}/days", {"closed_days": [tomorrow], "haat_days": [0, 0]})
    p = get(w, "d1", "/trade/dealer/day-plan")
    assert names(p, w.sr[0]) + names(p, w.sr[1]) == ["b1"]
    assert next(m for m in p["markets"] if m["name"] == "A")["haat_days"] == [0]


def test_unpaid_delivery_with_a_payment_day(w):
    day = D + timedelta(days=2)
    oid = order(w, "a1", D)
    path = f"/trade/dealer/orders/{oid}/deliver"
    send(w, "d1", "POST", path, {"promised_day": str(day)}, 422)  # the money is not entered
    send(w, "d1", "POST", path, {"collected_amount": 500, "promised_day": str(day)}, 422)  # nothing is left to pay
    send(w, "d1", "POST", path, {"collected_amount": 200, "promised_day": str(day)})
    due = get(w, "d1", "/trade/dealer/dues")
    assert due["total"] == 300 and due["shops"][0]["promised_day"] == str(day)
    assert get(w, "d2", "/trade/dealer/dues")["shops"] == []
    send(w, "d1", "POST", f"/trade/dealer/orders/{order(w, 'a2', D)}/deliver", {})  # no amount: unknown, not unpaid
    due = get(w, "d1", "/trade/dealer/dues")
    assert due["total"] == 300 and due["unknown"] == 1
    all_ = {s["name"]: s for m in get(w, "d1", f"/trade/dealer/day-plan?day={day}")["salesmen"] for s in m["shops"]}
    assert all_["a1"]["reasons"][0]["code"] == "promise_today"
    early = {s["name"]: s for m in get(w, "d1", "/trade/dealer/day-plan")["salesmen"] for s in m["shops"]}
    assert not any(x["code"].startswith(("promise", "owes")) for x in early["a1"]["reasons"])


def test_goods_that_arrive_are_a_reason(w):
    order(w, "a3", D + timedelta(days=1))
    order(w, "a2", D + timedelta(days=1), "cancelled")
    all_ = {s["name"]: [x["code"] for x in s["reasons"]] for m in get(w, "d1", "/trade/dealer/day-plan")["salesmen"] for s in m["shops"]}
    assert "goods_arrive" in all_["a3"] and "goods_arrive" not in all_["a2"]


def test_payments_and_promises(w):
    assert pay(w, "a1", due_added=1000, promised_day=str(D)) == {"owed": 1000, "promised_day": str(D)}
    for bad in ({}, {"paid": 1000.01}, {"paid": -1}, {"promised_day": str(D - timedelta(days=1))}, {"paid": 1000, "promised_day": str(D)}):
        pay(w, "a1", code=422, **bad)
    key, later = secrets.token_hex(8), str(D + timedelta(days=5))
    for _ in range(2):  # the second send of the same entry changes nothing
        got = pay(w, "a1", paid=400, promised_day=later, client_key=key)
        assert got.pop("receipt")["paid"] == 400 and got == {"owed": 600, "promised_day": later}
    plan(w, (w.sr[0], "A", ["a1"]), day=D)
    pay(w, "a1", "s1", due_added=5, code=422)
    pay(w, "c1", "s1", paid=5, code=403)
    begin(w)
    assert pay(w, "a1", "s1", paid=600) == {"owed": 0, "promised_day": None}
    assert pay(w, "a1", due_added=50) == {"owed": 50, "promised_day": None}  # the old promise does not come back


def test_a_shop_nobody_visited_is_missed(w):
    plan(w, (w.sr[0], "A", ["a1"]), day=D)
    p = get(w, "d1", "/trade/dealer/day-plan")
    why = {s["name"]: [x["code"] for x in s["reasons"]] for m in p["salesmen"] for s in m["shops"]}
    assert "missed" in why["a1"] and "missed" not in why["a2"]
