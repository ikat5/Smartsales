"""The shop's way: sign up, visit, approval, order, dealer's answer, delivery. Own companies, removed afterwards."""
import json
import secrets
import uuid
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app import security
from app.config import get_settings
from app.main import app
from app.routers import auth, shops
from app.routers.company import delete_company_data

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 50
CHECKS = {k: True for k in ("shop_exists", "signboard_matches", "owner_met", "phone_confirmed", "sells_our_category")}
PW = "a-long-password"
cl = TestClient(app)


def phone():
    return f"019{secrets.randbelow(10**8):08d}"


@pytest.fixture(scope="module")
def w(eng):
    """Company `one` (the site's) with dealer 1 (market, route, salesman) and dealer 2; company `two` with its own manager."""
    tag, x = secrets.token_hex(4), SimpleNamespace(h={})
    with eng.begin() as c:
        lon, lat = c.execute(text("""select st_x(p), st_y(p) from (select st_pointonsurface(geom) p from admin_units
                                     where is_base_unit order by id limit 1) q""")).one()
        x.lon, x.lat = lon, lat
        x.one, x.two = (c.execute(text("insert into companies (id, slug, name, profile) values (gen_random_uuid(), :s, 'Shop Test', '{}') "
                                       "returning id"), {"s": f"test-{k}-{tag}"}).scalar() for k in ("one", "two"))
        x.slug = f"test-one-{tag}"

        def one(sql, **p):
            return c.execute(text(sql), {"c": x.one, **p}).scalar()
        x.d1, x.d2 = (one("insert into dealers (company_id, code, name, source_tag) values (:c, :k, :k, 'real') returning id", k=k)
                      for k in ("D1", "D2"))
        x.m1, x.m2 = (one("""insert into markets (company_id, name, dealer_id, start_point, source_tag) values (:c, :n, :d,
                          st_setsrid(st_point(:x, :y), 4326), 'real') returning id""", n=n, d=d, x=lon + off, y=lat)
                      for n, d, off in (("M1", x.d1, 0), ("M2", x.d2, 0.05)))
        x.r1, x.r2 = (one("insert into routes (company_id, market_id, name, source_tag) values (:c, :m, 'R', 'real') returning id", m=m)
                      for m in (x.m1, x.m2))
        x.s1, x.s2 = (one("insert into salesmen (company_id, ext_id, name, attrs, source_tag) values (:c, :e, :e, '{}', 'real') returning id", e=e)
                      for e in ("S1", "S2"))
        one("insert into sr_assignments (company_id, day, salesman_id, market_id, source_tag) values (:c, current_date, :s, :m, 'real') "
            "returning salesman_id", s=x.s1, m=x.m1)
        x.p1, x.p2, x.p3 = (one("insert into products (company_id, sku, name, ptr, attrs, source_tag) values (:c, :s, :s, :p, '{}', 'real') "
                                "returning id", s=s, p=p) for s, p in (("SOAP", 10.5), ("CREAM", 20), ("NOPRICE", None)))
        for who, role, cid, kw in (("boss", "company_user", x.one, {}), ("boss2", "company_user", x.two, {}),
                                   ("dealer1", "dealer", x.one, {"dealer_id": x.d1}), ("dealer2", "dealer", x.one, {"dealer_id": x.d2}),
                                   ("sr1", "sr", x.one, {"salesman_id": x.s1}), ("sr2", "sr", x.one, {"salesman_id": x.s2})):
            uid = security.create_user(c, f"{who}-{tag}@test.local", PW, role, cid, **kw)
            x.h[who] = {"Authorization": f"Bearer {security.issue_token(uid, role)}"}
        x.boss_email = f"boss-{tag}@test.local"
    get_settings().site_company, before = x.slug, get_settings().site_company
    yield x
    get_settings().site_company = before
    for cid in (x.one, x.two):
        delete_company_data(cid)
        with eng.begin() as c:
            c.execute(text("delete from companies where id = :i"), {"i": cid})


@pytest.fixture(autouse=True)
def fresh_limits():
    shops.JOINS.clear("site")
    auth.LOGIN_FAILURES._seen.clear()


def form(w, **kw):
    return {"shop_name": f"Shop {secrets.token_hex(4)}", "owner_name": "Owner One", "address": "12 Main Road", "shop_type": "grocery",
            "location_source": "gps", "lon": w.lon, "lat": w.lat, "accuracy_m": 12, "phone": phone(), "password": PW, **kw}


def joined(w, **kw):
    r = cl.post("/shops/join", json=form(w, **kw))
    assert r.status_code == 201, r.text
    h = {"Authorization": f"Bearer {r.json()['access_token']}"}
    return h


def app_of(w, h):
    name = cl.get("/shops/me", headers=h).json()["shop_name"]
    return next(a["id"] for a in cl.get("/shops/applications", headers=w.h["boss"]).json() if a["shop_name"] == name)


def visit(w, who, aid, photos=1, checks=None, **kw):
    data = {"lon": w.lon, "lat": w.lat, "accuracy_m": 8, "checklist": CHECKS if checks is None else checks, "note": "ok", **kw}
    return cl.post(f"/shops/tasks/{aid}/visit", headers=w.h[who], data={"data": json.dumps(data)},
                   files=[("photos", (f"{i}.png", PNG, "image/png")) for i in range(photos)])


def approved(w, **kw):
    h = joined(w, **kw)
    aid = app_of(w, h)
    assert cl.post(f"/shops/applications/{aid}/assign", headers=w.h["dealer1"], json={"salesman_id": w.s1}).status_code == 200
    assert visit(w, "sr1", aid).status_code == 201
    r = cl.post(f"/shops/applications/{aid}/decide", headers=w.h["dealer1"], json={"decision": "approve", "route_id": w.r1, "reason": "new shop"})
    assert r.status_code == 200, r.text
    return h, aid, r.json()["shop_id"]


def test_the_whole_way_from_sign_up_to_delivery(w, eng):
    assert cl.get("/shops/join").json()["company"] == "Shop Test"
    h = joined(w)
    me = cl.get("/shops/me", headers=h).json()
    assert (me["status"], me["can_order"], me["dealer"], me["accuracy_m"]) == ("pending", False, "D1", 12)
    aid = app_of(w, h)
    with eng.connect() as c:
        assert c.execute(text("select count(*) from shops where company_id = :c and name = :n"), {"c": w.one, "n": me["shop_name"]}).scalar() == 0
        assert c.execute(text("select count(*) from alerts where company_id = :c and kind = 'shop_request' and detail->>'shop' = :n"),
                         {"c": w.one, "n": me["shop_name"]}).scalar() == 1
    for path in ("/shops/me/products", "/shops/me/orders"):
        assert cl.get(path, headers=h).status_code == 403
    assert cl.post("/shops/me/orders", headers=h, json={"client_key": str(uuid.uuid4()), "lines": [{"product_id": w.p1, "qty": 1}]}).status_code == 403

    one = cl.post(f"/shops/applications/{aid}/assign", headers=w.h["dealer1"], json={"salesman_id": w.s1}).json()
    assert one["status"] == "assigned" and one["due_day"]
    task = next(t for t in cl.get("/shops/tasks", headers=w.h["sr1"]).json()["tasks"] if t["id"] == aid)
    assert task["phone"].startswith("+8801") and not task["late"]
    assert cl.post(f"/shops/applications/{aid}/decide", headers=w.h["dealer1"], json={"decision": "approve", "route_id": w.r1}).status_code == 409
    v = visit(w, "sr1", aid, 2, lon=w.lon + 0.1)
    assert v.status_code == 201 and v.json()["distance_m"] > 5000  # far away is a warning for the reviewer, not a refusal
    assert visit(w, "sr1", aid).status_code == 409
    seen = cl.get(f"/shops/applications/{aid}", headers=w.h["dealer1"]).json()
    assert seen["visits"][0]["checklist"] == CHECKS and len(seen["visits"][0]["photos"]) == 2
    r = cl.post(f"/shops/applications/{aid}/decide", headers=w.h["dealer1"], json={"decision": "approve", "route_id": w.r1})
    assert r.status_code == 200, r.text
    me = cl.get("/shops/me", headers=h).json()
    assert me["can_order"] and [e["kind"] for e in me["timeline"]] == ["submitted", "assigned", "visited", "approved"]

    items = cl.get("/shops/me/products", headers=h).json()
    assert {p["name"]: p["price"] for p in items} == {"SOAP": 10.5, "CREAM": 20.0}  # no price: not for sale
    body = {"client_key": str(uuid.uuid4()), "lines": [{"product_id": w.p1, "qty": 4}, {"product_id": w.p2, "qty": 2}]}
    first, again = (cl.post("/shops/me/orders", headers=h, json=body) for _ in range(2))
    assert first.status_code == 201 and first.json()["id"] == again.json()["id"] and first.json()["total"] == 82.0
    oid = first.json()["id"]
    day = first.json()["delivery_day"]

    def inbox():
        return str(oid) in {o["order_no"].split("-")[1] for m in cl.get("/trade/inbox", headers=w.h["dealer1"], params={"day": day}).json()["markets"]
                            for r in m["routes"] for o in r["orders"]}
    assert not inbox()
    listed = cl.get("/trade/dealer/orders", headers=w.h["dealer1"], params={"status": "requested"}).json()["orders"]
    assert next(o for o in listed if o["id"] == oid)["salesman_name"] is None
    assert cl.post(f"/trade/dealer/orders/{oid}/deliver", headers=w.h["dealer1"], json={}).status_code == 409
    url = f"/trade/dealer/orders/{oid}/accept"
    less = {"lines": [{"product_id": w.p1, "qty": 3}, {"product_id": w.p2, "qty": 0}]}
    assert cl.post(url, headers=w.h["dealer1"], json=less).status_code == 422  # less needs a reason
    r = cl.post(url, headers=w.h["dealer1"], json={**less, "reason": "cream is out"})
    assert r.status_code == 200 and r.json()["status"] == "placed" and [x["qty"] for x in r.json()["lines"]] == [3]
    assert cl.post(url, headers=w.h["dealer1"], json={}).status_code == 409
    assert inbox()
    r = cl.post(f"/trade/dealer/orders/{oid}/deliver", headers=w.h["dealer1"], json={"lines": [{"product_id": w.p1, "delivered_qty": 3}]})
    assert r.status_code == 200, r.text
    o = cl.get("/shops/me/orders", headers=h).json()[0]
    assert (o["status"], o["total"], o["lines"][0]["delivered_qty"], o["own"]) == ("delivered", 31.5, 3, True)
    assert [(e["status"], e["reason"]) for e in o["events"]] == [("requested", None), ("placed", "cream is out"), ("delivered", None)]
    rep = cl.get("/trade/reports/sr-orders", headers=w.h["boss"])
    assert rep.status_code == 200 and "Shop order" in rep.text


def test_order_refusals(w):
    h, _, _ = approved(w)

    def send(lines, key=None):
        return cl.post("/shops/me/orders", headers=h, json={"client_key": key or str(uuid.uuid4()), "lines": lines})
    for lines in ([], [{"product_id": w.p1, "qty": 0}], [{"product_id": w.p3, "qty": 1}], [{"product_id": 10**9, "qty": 1}],
                  [{"product_id": w.p1, "qty": 1}] * 2):
        assert send(lines).status_code == 422
    assert send([{"product_id": w.p1, "qty": 1}], "not-a-key").status_code == 422
    oid = send([{"product_id": w.p1, "qty": 1}]).json()["id"]
    url = f"/trade/dealer/orders/{oid}/reject"
    assert cl.post(url, headers=w.h["dealer1"], json={"reason": " "}).status_code == 422
    assert cl.post(url, headers=w.h["dealer2"], json={"reason": "not mine"}).status_code == 404
    assert cl.post(url, headers=w.h["boss2"], json={"reason": "not mine"}).status_code == 404
    assert cl.post(url, headers=h, json={"reason": "a shop cannot"}).status_code == 403
    assert cl.post(url, headers=w.h["dealer1"], json={"reason": "too far"}).json()["status"] == "cancelled"
    assert cl.get("/shops/me/orders", headers=h).json()[0]["events"][-1]["reason"] == "too far"


def test_a_shop_sees_only_its_own_orders(w):
    a, _, _ = approved(w)
    b, _, _ = approved(w)
    key = str(uuid.uuid4())
    ids = [cl.post("/shops/me/orders", headers=h, json={"client_key": key, "lines": [{"product_id": w.p1, "qty": 1}]}).json()["id"] for h in (a, b)]
    assert ids[0] != ids[1]  # the same key from two shops is two orders
    assert [o["id"] for o in cl.get("/shops/me/orders", headers=b).json()] == [ids[1]]


def test_rejection_correction_and_new_visit(w):
    h = joined(w)
    aid = app_of(w, h)
    url = f"/shops/applications/{aid}/decide"
    assert cl.post(url, headers=w.h["dealer1"], json={"decision": "reject"}).status_code == 422
    assert cl.post(url, headers=w.h["dealer1"], json={"decision": "reject", "reason": "wrong address"}).status_code == 200
    me = cl.get("/shops/me", headers=h).json()
    assert me["status"] == "rejected" and me["editable"] and me["timeline"][-1]["reason"] == "wrong address"
    fix = {k: v for k, v in form(w, address="14 New Road", message="fixed").items() if k not in ("phone", "password")}
    assert cl.put("/shops/me", headers=h, json=fix).json()["status"] == "pending"
    cl.post(f"/shops/applications/{aid}/assign", headers=w.h["boss"], json={"salesman_id": w.s2})
    assert cl.put("/shops/me", headers=h, json=fix).status_code == 409
    assert visit(w, "sr1", aid).status_code == 404  # another salesman's task
    assert visit(w, "sr2", aid).status_code == 201
    assert cl.post(url, headers=w.h["dealer1"], json={"decision": "revisit", "reason": "photo is dark"}).json()["status"] == "pending"
    ev = cl.get(f"/shops/applications/{aid}", headers=w.h["boss"]).json()
    assert [e["kind"] for e in ev["events"]] == ["submitted", "rejected", "resubmitted", "assigned", "visited", "revisit"]
    assert ev["events"][2]["detail"]["before"]["address"] == "12 Main Road" and len(ev["visits"]) == 1


def test_who_may_review(w):
    h = joined(w)
    aid = app_of(w, h)
    assert cl.get("/shops/applications").status_code == 401 and cl.get("/shops/me").status_code == 401
    for who, code in (("dealer2", 404), ("boss2", 404), ("sr1", 403)):
        assert cl.get(f"/shops/applications/{aid}", headers=w.h[who]).status_code == code
        assert cl.post(f"/shops/applications/{aid}/decide", headers=w.h[who], json={"decision": "reject", "reason": "no"}).status_code == code
    assert cl.get("/shops/applications", headers=h).status_code == 403
    assert cl.get("/shops/me", headers=w.h["boss"]).status_code == 403
    assert aid not in {a["id"] for a in cl.get("/shops/applications", headers=w.h["dealer2"]).json()}
    assert cl.get("/shops/applications", headers=w.h["boss2"]).json() == []
    for path in ("/company", "/trade/dealer/orders", "/field/sr/today", "/shops/tasks", "/admin/overview"):
        assert cl.get(path, headers=h).status_code == 403  # a shop reaches nothing else


def test_routing_and_assignment_rules(w):
    far = joined(w, lon=w.lon, lat=w.lat)
    aid = app_of(w, far)
    boss, d1 = w.h["boss"], w.h["dealer1"]
    assert [s["name"] for s in cl.get(f"/shops/applications/{aid}", headers=d1).json()["salesmen"]] == ["S1"]
    for body, code in (({"salesman_id": w.s2}, 422), ({"salesman_id": w.s1, "due_day": "2020-01-01"}, 422)):
        assert cl.post(f"/shops/applications/{aid}/assign", headers=d1, json=body).status_code == code
    assert cl.put(f"/shops/applications/{aid}/market", headers=d1, json={"market_id": w.m2}).status_code == 403
    assert cl.put(f"/shops/applications/{aid}/market", headers=boss, json={"market_id": 10**8}).status_code == 422
    assert cl.put(f"/shops/applications/{aid}/market", headers=boss, json={"market_id": w.m2}).json()["dealer"] == "D2"
    assert cl.get(f"/shops/applications/{aid}", headers=d1).status_code == 404


def test_a_place_without_a_dealer_waits_for_the_company(w, eng):
    with eng.connect() as c:
        lon, lat = c.execute(text("""select st_x(p), st_y(p) from (select st_pointonsurface(geom) p from admin_units where is_base_unit and geom is not null) q
            order by st_distance(p, st_setsrid(st_point(:x, :y), 4326)) desc limit 1"""), {"x": w.lon, "y": w.lat}).one()
    aid = app_of(w, joined(w, lon=lon, lat=lat))
    a = cl.get(f"/shops/applications/{aid}", headers=w.h["boss"]).json()
    assert a["dealer"] is None and {"M1", "M2"} == {m["name"] for m in a["markets"]}
    assert cl.post(f"/shops/applications/{aid}/assign", headers=w.h["boss"], json={"salesman_id": w.s1}).status_code == 409


def test_a_likely_duplicate_needs_a_reason(w):
    approved(w, shop_name="Twin Star Store")
    h = joined(w, shop_name="Twin Star Store")
    aid = max(a["id"] for a in cl.get("/shops/applications", headers=w.h["boss"]).json() if a["shop_name"] == "Twin Star Store")
    assert cl.get("/shops/me", headers=h).json()["status"] == "pending"
    cl.post(f"/shops/applications/{aid}/assign", headers=w.h["dealer1"], json={"salesman_id": w.s1})
    visit(w, "sr1", aid)
    dup = cl.get(f"/shops/applications/{aid}", headers=w.h["dealer1"]).json()["duplicates"]
    assert dup[0]["signs"] == ["near_similar_name"] and dup[0]["kind"] == "shop"
    url, body = f"/shops/applications/{aid}/decide", {"decision": "approve", "route_id": w.r1}
    assert cl.post(url, headers=w.h["dealer1"], json=body).status_code == 422
    assert cl.post(url, headers=w.h["dealer1"], json={**body, "route_id": w.r2, "reason": "x"}).status_code == 422  # another dealer's route
    assert cl.post(url, headers=w.h["dealer1"], json={**body, "reason": "two brothers"}).status_code == 200
    assert cl.get("/shops/me", headers=h).json()["timeline"][-1] == {**cl.get("/shops/me", headers=h).json()["timeline"][-1], "reason": None}


def test_sign_up_refusals(w, monkeypatch):
    for bad in ({"phone": "12345"}, {"password": "short"}, {"shop_type": "casino"}, {"lon": 0, "lat": 0}, {"shop_name": " "}, {"lat": 95},
                {"location_source": "guess"}):
        assert cl.post("/shops/join", json=form(w, **bad)).status_code == 422, bad
    p = phone()
    joined(w, phone=p)
    assert cl.post("/shops/join", json=form(w, phone="+88" + p)).status_code == 409
    monkeypatch.setattr(shops.JOINS, "most", 0)
    assert cl.post("/shops/join", json=form(w)).status_code == 429
    monkeypatch.setattr(get_settings(), "site_company", "")
    assert cl.get("/shops/join").status_code == 503


def test_photos_are_checked_and_private(w):
    h, other = joined(w), joined(w)
    aid = app_of(w, h)

    def add(data=PNG, who=h):
        return cl.post("/shops/me/photos", headers=who, files={"photo": ("a.png", data, "image/png")})
    assert add(b"<script>").status_code == 422 and add(PNG + b"0" * 2_000_000).status_code == 422
    ids = [add().json()["id"] for _ in range(4)]
    assert add().status_code == 409
    r = cl.get(f"/shops/me/photos/{ids[0]}", headers=h)
    assert r.content == PNG and r.headers["content-type"] == "image/png" and r.headers["x-content-type-options"] == "nosniff"
    assert cl.get(f"/shops/me/photos/{ids[0]}", headers=other).status_code == 404
    url = f"/shops/applications/{aid}/photos/{ids[0]}"
    for who, code in (("boss", 200), ("dealer1", 200), ("dealer2", 404), ("boss2", 404), ("sr1", 404)):
        assert cl.get(url, headers=w.h[who]).status_code == code
    assert cl.get(url).status_code == 401
    assert cl.delete(f"/shops/me/photos/{ids[0]}", headers=other).status_code == 404
    assert cl.delete(f"/shops/me/photos/{ids[0]}", headers=h).status_code == 204
    assert len(cl.get("/shops/me", headers=h).json()["photos"]) == 3 and cl.get(url, headers=w.h["boss"]).status_code == 404
    cl.post(f"/shops/applications/{aid}/assign", headers=w.h["dealer1"], json={"salesman_id": w.s1})
    assert add().status_code == 409 and cl.delete(f"/shops/me/photos/{ids[1]}", headers=h).status_code == 409
    assert cl.get(f"/shops/applications/{aid}/photos/{ids[1]}", headers=w.h["sr1"]).status_code == 200


def test_visit_refusals(w):
    aid = app_of(w, joined(w))
    cl.post(f"/shops/applications/{aid}/assign", headers=w.h["dealer1"], json={"salesman_id": w.s1})
    assert visit(w, "sr1", aid, photos=0).status_code == 422 and visit(w, "sr1", aid, photos=5).status_code == 422
    assert visit(w, "sr1", aid, checks={"shop_exists": True}).status_code == 422 and visit(w, "sr1", aid, lat=200).status_code == 422
    assert visit(w, "dealer1", aid).status_code == 403


def test_one_company_per_site_and_sign_in(w, world):
    r = cl.post("/admin/companies", headers=world["h_admin"], json={"slug": "another", "name": "Another", "user_email": "x@test.local", "user_password": PW})
    assert r.status_code == 409
    assert cl.get("/admin/overview", headers=world["h_admin"]).json()["site_company"] == w.slug
    r = cl.post(f"/admin/companies/{w.one}/users", headers=world["h_admin"], json={"phone": phone(), "password": PW, "role": "shop"})
    assert r.status_code == 422  # a shop owner signs up on /join
    p = phone()
    joined(w, phone=p)
    ok = cl.post("/auth/login", json={"identifier": p, "password": PW, "device": True})
    assert ok.json()["role"] == "shop"
    for _ in range(10):
        assert cl.post("/auth/login", json={"identifier": p, "password": "wrong"}).status_code == 401
    assert cl.post("/auth/login", json={"identifier": p, "password": PW}).status_code == 429
    assert cl.post("/auth/login", json={"identifier": w.boss_email, "password": PW}).status_code == 200  # others are not locked
