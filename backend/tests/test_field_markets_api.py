"""C1: markets, routes, shops on routes, SR mobile numbers, daily assignment, fences and uploads (integration)."""
import secrets

import pandas as pd
import pytest
from shapely.geometry import Point, shape
from sqlalchemy import text

from app import uploads
from app.security import create_user

SQUARE = {"type": "Polygon", "coordinates": [[[91.8, 24.8], [91.9, 24.8], [91.9, 24.9], [91.8, 24.9], [91.8, 24.8]]]}


@pytest.fixture(scope="module")
def fx(world, eng):
    """100 shops for company A (a 10 x 10 grid), 1 for company B, and a production user for the 403 checks."""
    tag = secrets.token_hex(3)
    unit = f"c1-unit-{tag}"
    with eng.begin() as c:
        c.execute(text("""insert into admin_units (id, level, name, is_base_unit, geom_tag, stats)
                          values (:u, 'union', 'C1 test unit', false, 'simulated', '{}')"""), {"u": unit})
        rows = [dict(cid=world["a"], ext=f"S{i:03d}", name=f"Shop {i}", lon=91.80 + (i % 10) * 0.002,
                     lat=24.80 + (i // 10) * 0.002, u=unit) for i in range(100)]
        rows.append(dict(cid=world["b"], ext="B001", name="B shop", lon=91.85, lat=24.85, u=unit))
        c.execute(text("""insert into shops (company_id, source, ext_id, name, union_or_ward_id, upazila_id, h3, gps_imputed,
                          source_tag, attrs, geom) values (:cid, 'upload', :ext, :name, :u, 'x', 'x', false, 'simulated', '{}',
                          st_setsrid(st_point(:lon, :lat), 4326))"""), rows)
        ids = {r.ext_id: r.id for r in c.execute(text("select id, ext_id from shops where company_id in (:a, :b)"),
                                                 {"a": world["a"], "b": world["b"]})}
        prod = create_user(c, f"prod-{tag}@test.local", world["pw"], "production", world["a"])
    r = world["client"].post("/auth/login", json={"email": f"prod-{tag}@test.local", "password": world["pw"]})
    yield dict(ids=ids, h_prod={"Authorization": f"Bearer {r.json()['access_token']}"}, cid=world["a"])
    with eng.begin() as c:
        c.execute(text("delete from users where id = :u"), {"u": prod})
        c.execute(text("delete from shops where company_id in (:a, :b)"), {"a": world["a"], "b": world["b"]})
        c.execute(text("delete from admin_units where id = :u"), {"u": unit})


def _market(w, **kw):
    body = dict(name=f"Market {secrets.token_hex(3)}", lat=24.81, lon=91.81, start_radius_m=150,
                work_start="09:00", work_end="17:00") | kw
    r = w["client"].post("/field/markets", headers=w["h_a"], json=body)
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _route(w, mid, name="R1", shop_ids=()):
    r = w["client"].post(f"/field/markets/{mid}/routes", headers=w["h_a"], json={"name": name})
    assert r.status_code == 201, r.text
    rid = r.json()["id"]
    if shop_ids:
        r = w["client"].put(f"/field/routes/{rid}/shops", headers=w["h_a"], json={"shop_ids": list(shop_ids)})
        assert r.status_code == 200, r.text
    return rid


def _fence_of(w, mid):
    d = w["client"].get(f"/field/markets/{mid}", headers=w["h_a"]).json()
    return d, (shape(d["fence"]) if d["fence"] else None)


def test_market_crud_and_validation(world, fx):
    cl, h = world["client"], world["h_a"]
    mid = _market(world, name="Zinda Bazar")
    m = cl.get(f"/field/markets/{mid}", headers=h).json()
    assert (m["name"], m["lat"], m["lon"], m["start_radius_m"], m["work_start"], m["work_end"]) == \
        ("Zinda Bazar", 24.81, 91.81, 150, "09:00:00", "17:00:00")
    assert m["fence"] is None and m["fence_source"] is None
    body = dict(name="Zinda Bazar", lat=24.9, lon=91.9, work_start="08:00", work_end="16:00")
    assert cl.put(f"/field/markets/{mid}", headers=h, json=body).status_code == 200
    assert cl.get(f"/field/markets/{mid}", headers=h).json()["lat"] == 24.9
    assert cl.post("/field/markets", headers=h, json=body).status_code == 409  # one market name per company
    assert any(x["id"] == mid for x in cl.get("/field/markets", headers=h).json())


@pytest.mark.parametrize("patch", [
    dict(name=""), dict(lat=91), dict(lon=-181), dict(start_radius_m=0), dict(start_radius_m=99999),
    dict(work_start="17:00", work_end="09:00"), dict(work_start="09:00", work_end="09:00"), dict(dealer_id=-1),
])
def test_market_rejects_bad_input_422(world, fx, patch):
    body = dict(name=f"Bad {secrets.token_hex(3)}", lat=24.8, lon=91.8, work_start="09:00", work_end="17:00") | patch
    r = world["client"].post("/field/markets", headers=world["h_a"], json=body)
    assert r.status_code == 422, r.text


def test_market_dealer_must_belong_to_company(world, fx):
    r = world["client"].post("/field/markets", headers=world["h_a"],
                             json=dict(name=f"D {secrets.token_hex(3)}", lat=24.8, lon=91.8, dealer_id=987654321))
    assert r.status_code == 422 and "dealer" in r.text.lower()


def test_two_routes_of_fifty_shops_get_an_auto_fence_containing_all_of_them(world, fx):
    mid = _market(world)
    ids = fx["ids"]
    _route(world, mid, "Route 1", [ids[f"S{i:03d}"] for i in range(0, 50)])
    _route(world, mid, "Route 2", [ids[f"S{i:03d}"] for i in range(50, 100)])
    d, fence = _fence_of(world, mid)
    assert d["fence_source"] == "auto" and fence.is_valid
    assert [len(r["shops"]) for r in d["routes"]] == [50, 50]
    assert all(fence.contains(Point(s["lon"], s["lat"])) for r in d["routes"] for s in r["shops"])
    assert [s["seq"] for s in d["routes"][0]["shops"]] == list(range(1, 51))


def test_one_shop_market_still_gets_a_polygon_and_emptying_the_route_keeps_the_last_fence_out(world, fx):
    mid = _market(world)
    rid = _route(world, mid, "R", [fx["ids"]["S000"]])
    d, fence = _fence_of(world, mid)
    assert fence.geom_type == "Polygon" and fence.area > 0
    r = world["client"].put(f"/field/routes/{rid}/shops", headers=world["h_a"], json={"shop_ids": []})
    assert r.status_code == 200
    assert _fence_of(world, mid)[0]["fence"] is None  # no shops, so no auto fence


def test_route_shops_keep_the_order_sent_and_reject_duplicates_and_foreign_shops(world, fx):
    mid = _market(world)
    ids = fx["ids"]
    rid = _route(world, mid, "R", [ids["S005"], ids["S001"], ids["S003"]])
    shops = _fence_of(world, mid)[0]["routes"][0]["shops"]
    assert [s["ext_id"] for s in shops] == ["S005", "S001", "S003"]
    put = lambda b: world["client"].put(f"/field/routes/{rid}/shops", headers=world["h_a"], json=b)  # noqa: E731
    assert put({"shop_ids": [ids["S001"], ids["S001"]]}).status_code == 422
    assert put({"shop_ids": [ids["B001"]]}).status_code == 422  # company B's shop
    assert put({"shop_ids": [-5]}).status_code == 422
    assert [s["ext_id"] for s in _fence_of(world, mid)[0]["routes"][0]["shops"]] == ["S005", "S001", "S003"]  # unchanged


def test_geojson_fence_upload_replaces_auto_and_survives_shop_changes(world, fx):
    cl, h = world["client"], world["h_a"]
    mid = _market(world)
    rid = _route(world, mid, "R", [fx["ids"]["S000"], fx["ids"]["S001"]])
    assert cl.put(f"/field/markets/{mid}/fence", headers=h, json=SQUARE).status_code == 200
    d, fence = _fence_of(world, mid)
    assert d["fence_source"] == "upload" and fence.bounds == (91.8, 24.8, 91.9, 24.9)
    cl.put(f"/field/routes/{rid}/shops", headers=h, json={"shop_ids": [fx["ids"]["S050"]]})
    assert _fence_of(world, mid)[1].bounds == (91.8, 24.8, 91.9, 24.9)  # an uploaded fence is not overwritten
    assert cl.delete(f"/field/markets/{mid}/fence", headers=h).status_code == 200  # back to auto
    d, fence = _fence_of(world, mid)
    assert d["fence_source"] == "auto" and fence.bounds != (91.8, 24.8, 91.9, 24.9)


@pytest.mark.parametrize("bad", [
    {"type": "Point", "coordinates": [91.8, 24.8]},
    {"type": "Polygon", "coordinates": [[[91.8, 24.8], [91.9, 24.9], [91.8, 24.9], [91.9, 24.8], [91.8, 24.8]]]},  # bow tie
    {"type": "Polygon", "coordinates": [[[200, 24.8], [91.9, 24.8], [91.9, 24.9], [200, 24.8]]]},
    {"type": "nonsense"}, {},
])
def test_geojson_fence_upload_rejects_bad_geometry_422(world, fx, bad):
    mid = _market(world)
    r = world["client"].put(f"/field/markets/{mid}/fence", headers=world["h_a"], json=bad)
    assert r.status_code == 422, r.text
    assert _fence_of(world, mid)[0]["fence"] is None


def test_deleting_the_fence_of_a_market_without_shops_is_422(world, fx):
    mid = _market(world)
    assert world["client"].delete(f"/field/markets/{mid}/fence", headers=world["h_a"]).status_code == 422


def test_shop_search_and_contact_normalises_phone(world, fx):
    cl, h = world["client"], world["h_a"]
    sid = fx["ids"]["S007"]
    r = cl.put(f"/field/shops/{sid}/contact", headers=h, json={"owner_name": "Abdul Karim", "phone": "01712345678"})
    assert r.status_code == 200 and r.json()["phone"] == "+8801712345678"
    hit = cl.get("/field/shops", headers=h, params={"q": "S007"}).json()
    assert [(s["ext_id"], s["owner_name"], s["phone"]) for s in hit] == [("S007", "Abdul Karim", "+8801712345678")]
    assert cl.put(f"/field/shops/{sid}/contact", headers=h, json={"owner_name": "x", "phone": "123"}).status_code == 422
    assert cl.get("/field/shops", headers=h, params={"q": "B001"}).json() == []  # tenancy
    assert cl.put(f"/field/shops/{fx['ids']['B001']}/contact", headers=h,
                  json={"owner_name": "x", "phone": "01712345678"}).status_code == 404


def test_salesman_phone_unique_per_company_and_login_creation(world, fx, eng):
    cl, h = world["client"], world["h_a"]
    ext, phone = f"SR{secrets.token_hex(3)}", "017" + str(secrets.randbelow(10**8)).zfill(8)
    r = cl.post("/field/salesmen", headers=h, json={"ext_id": ext, "name": "Rahim", "phone": phone})
    assert r.status_code == 201, r.text
    sid = r.json()["id"]
    assert r.json()["phone"] == "+88" + phone
    dup = cl.post("/field/salesmen", headers=h, json={"ext_id": ext + "x", "name": "Other", "phone": "+88" + phone})
    assert dup.status_code == 409  # same number written differently
    assert cl.post("/field/salesmen", headers=h, json={"ext_id": ext, "name": "Same id", "phone": "01911111111"}).status_code == 409
    assert cl.post("/field/salesmen", headers=h, json={"ext_id": ext + "y", "name": "Bad", "phone": "12"}).status_code == 422
    assert cl.put(f"/field/salesmen/{sid}", headers=h, json={"name": "Rahim M", "phone": "01822222222"}).status_code == 200
    assert any(s["id"] == sid and s["phone"] == "+8801822222222" and not s["has_login"]
               for s in cl.get("/field/salesmen", headers=h).json())
    assert cl.post(f"/field/salesmen/{sid}/login", headers=h, json={"password": "short"}).status_code == 422
    r = cl.post(f"/field/salesmen/{sid}/login", headers=h, json={"password": secrets.token_urlsafe(16)})
    assert r.status_code == 201, r.text
    assert cl.post(f"/field/salesmen/{sid}/login", headers=h, json={"password": secrets.token_urlsafe(16)}).status_code == 409
    with eng.begin() as c:
        row = c.execute(text("select role, company_id, salesman_id, phone from users where id = :u"), {"u": r.json()["user_id"]}).one()
        assert (row.role, row.company_id, row.salesman_id, row.phone) == ("sr", world["a"], sid, "+8801822222222")
        c.execute(text("delete from users where id = :u"), {"u": r.json()["user_id"]})
    assert any(s["id"] == sid and not s["has_login"] for s in cl.get("/field/salesmen", headers=h).json())


def test_login_needs_a_phone_and_other_companys_salesman_is_404(world, fx):
    cl, h = world["client"], world["h_a"]
    sid = cl.post("/field/salesmen", headers=h, json={"ext_id": f"NP{secrets.token_hex(3)}", "name": "No phone"}).json()["id"]
    assert cl.post(f"/field/salesmen/{sid}/login", headers=h, json={"password": secrets.token_urlsafe(16)}).status_code == 422
    assert cl.post(f"/field/salesmen/{sid}/login", headers=world["h_b"], json={"password": secrets.token_urlsafe(16)}).status_code == 404
    assert cl.put(f"/field/salesmen/{sid}", headers=world["h_b"], json={"name": "x"}).status_code == 404
    assert all(s["id"] != sid for s in cl.get("/field/salesmen", headers=world["h_b"]).json())


def test_daily_assignment_one_market_per_sr_per_day_and_replace(world, fx):
    cl, h = world["client"], world["h_a"]
    m1, m2 = _market(world), _market(world)
    sid = cl.post("/field/salesmen", headers=h, json={"ext_id": f"AS{secrets.token_hex(3)}", "name": "A"}).json()["id"]
    put = lambda m, day="2031-06-15": cl.put("/field/assignments", headers=h, json={"salesman_id": sid, "day": day, "market_id": m})  # noqa: E731
    assert put(m1).status_code == 200 and put(m2).status_code == 200  # same day again replaces
    rows = [a for a in cl.get("/field/assignments", headers=h, params={"day": "2031-06-15"}).json() if a["salesman_id"] == sid]
    assert [(a["market_id"]) for a in rows] == [m2]
    assert put(m1, "not-a-date").status_code == 422 and put(10**9).status_code == 422
    assert cl.put("/field/assignments", headers=h, json={"salesman_id": 10**9, "day": "2031-06-15", "market_id": m1}).status_code == 422
    assert cl.put("/field/assignments", headers=world["h_b"], json={"salesman_id": sid, "day": "2031-06-15", "market_id": m1}).status_code == 422
    assert cl.get("/field/assignments", headers=h, params={"day": "x"}).status_code == 422
    assert cl.get("/field/assignments", headers=world["h_b"], params={"day": "2031-06-15"}).json() == []


def test_tenancy_company_b_cannot_see_or_change_company_a_markets(world, fx):
    cl, hb = world["client"], world["h_b"]
    mid = _market(world)
    assert all(m["id"] != mid for m in cl.get("/field/markets", headers=hb).json())
    assert cl.get(f"/field/markets/{mid}", headers=hb).status_code == 404
    body = dict(name="Hijack", lat=24.8, lon=91.8)
    assert cl.put(f"/field/markets/{mid}", headers=hb, json=body).status_code == 404
    assert cl.put(f"/field/markets/{mid}/fence", headers=hb, json=SQUARE).status_code == 404
    assert cl.delete(f"/field/markets/{mid}/fence", headers=hb).status_code == 404
    assert cl.post(f"/field/markets/{mid}/routes", headers=hb, json={"name": "x"}).status_code == 404
    rid = _route(world, mid)
    assert cl.put(f"/field/routes/{rid}/shops", headers=hb, json={"shop_ids": []}).status_code == 404


_ENDPOINTS = [
    ("get", "/field/markets", None), ("post", "/field/markets", dict(name="n", lat=24.8, lon=91.8)),
    ("get", "/field/markets/1", None), ("put", "/field/markets/1", dict(name="n", lat=24.8, lon=91.8)),
    ("put", "/field/markets/1/fence", SQUARE), ("delete", "/field/markets/1/fence", None),
    ("post", "/field/markets/1/routes", {"name": "r"}), ("put", "/field/routes/1/shops", {"shop_ids": []}),
    ("get", "/field/shops", None), ("put", "/field/shops/1/contact", {"owner_name": "a", "phone": "01712345678"}),
    ("get", "/field/salesmen", None), ("post", "/field/salesmen", {"ext_id": "a", "name": "a"}),
    ("put", "/field/salesmen/1", {"name": "a"}), ("post", "/field/salesmen/1/login", {"password": "x" * 12}),
    ("get", "/field/assignments?day=2031-06-15", None),
    ("put", "/field/assignments", {"salesman_id": 1, "day": "2031-06-15", "market_id": 1}),
]


@pytest.mark.parametrize("method,path,body", _ENDPOINTS)
def test_every_endpoint_needs_sign_in_and_the_management_role(world, fx, method, path, body):
    call = getattr(world["client"], method)
    kw = {} if body is None else {"json": body}
    assert call(path, **kw).status_code == 401
    assert call(path, headers=fx["h_prod"], **kw).status_code == 403  # a company role without access
    assert call(path, headers={"Authorization": f"Bearer {world['h_admin']['Authorization'][7:]}"}, **kw).status_code == 403


def test_empty_bodies_are_422(world, fx):
    h = world["h_a"]
    for method, path in [("post", "/field/markets"), ("put", "/field/markets/1"), ("post", "/field/salesmen"),
                         ("put", "/field/assignments"), ("post", "/field/markets/1/routes"), ("put", "/field/routes/1/shops")]:
        assert getattr(world["client"], method)(path, headers=h, json={}).status_code == 422, path


# ---------- upload kinds ----------
def _run(eng, kind, csv_rows, cid, header):
    df = pd.DataFrame(csv_rows, columns=header).astype(str).apply(lambda s: s.str.strip())
    rep = uploads.Report(kind, len(df))
    import numpy as np
    rep.bad = np.zeros(len(df), dtype=bool)
    with eng.begin() as c:
        ok = uploads.validate(kind, df, rep, c, cid)
        n = uploads.load(kind, ok, c, cid)["rows_written"] if len(ok) else 0
    return rep.as_dict(), n


def test_markets_upload_links_dealers_updates_by_name_and_then_takes_routes(world, fx, eng):
    tag, cid = secrets.token_hex(3), fx["cid"]
    with eng.begin() as c:
        c.execute(text("insert into dealers (company_id, code, name, source_tag) values (:c, :k, 'Upload dealer', 'real')"),
                  {"c": cid, "k": f"D{tag}"})
    head = ["market", "start_lat", "start_lon", "dealer_code", "start_radius_m", "work_start", "work_end"]
    good = [f"Up {tag}", "24.9", "91.87", f"D{tag}", "100", "09:00", "17:00"]
    bad = [[f"X1 {tag}", "24.9", "91.87", "NOPE", "", "", ""], [f"X2 {tag}", "95", "91.87", "", "", "", ""],
           [f"X3 {tag}", "24.9", "91.87", "", "0", "", ""], [f"X4 {tag}", "24.9", "91.87", "", "", "17:00", "09:00"],
           [f"X5 {tag}", "24.9", "91.87", "", "", "morning", ""], [f"UP {tag}", "24.9", "91.87", "", "", "", ""]]
    rep, n = _run(eng, "markets", [good, *bad], cid, head)
    assert n == 1 and {"unknown_dealer", "position", "radius", "hours", "time", "duplicate_name"} <= {i["check"] for i in rep["issues"]}, rep

    mine = lambda: [m for m in world["client"].get("/field/markets", headers=world["h_a"]).json() if tag in m["name"]]  # noqa: E731
    m = mine()[0]
    assert (m["lat"], m["lon"], m["start_radius_m"], m["work_start"][:5]) == (24.9, 91.87, 100, "09:00") and m["dealer_id"]
    _run(eng, "markets", [[f"up {tag}", "24.8", "91.8", "", "", "", ""]], cid, head)  # blanks keep what is stored
    again = mine()
    assert len(again) == 1 and again[0]["lat"] == 24.8 and again[0]["dealer_id"] == m["dealer_id"] and again[0]["start_radius_m"] == 100
    _, n = _run(eng, "route_shops", [[f"Up {tag}", "R", "1", "S001", "", ""]], cid, ["market", "route", "seq", "shop_id", "owner_name", "phone"])
    assert n == 1 and mine()[0]["shops"] == 1


def test_the_two_kinds_are_registered_with_templates():
    assert uploads.TEMPLATES["route_shops"]["required"] == ["market", "route", "seq", "shop_id"]
    assert uploads.TEMPLATES["sr_assignments"]["required"] == ["salesman_id", "day", "market"]
    assert uploads.template_csv("sr_assignments").startswith("salesman_id,day,market")


def test_route_shops_upload_builds_ordered_routes_contacts_and_auto_fence_and_is_idempotent(world, fx, eng):
    mid = _market(world, name="Upload Bazar")
    head = ["market", "route", "seq", "shop_id", "owner_name", "phone"]
    rows = [["Upload Bazar", "North", str(i + 1), f"S{i:03d}", f"Owner {i}", "017%08d" % i] for i in range(5)]
    rows += [["Upload Bazar", "South", "1", "S010", "", ""]]
    rep, n = _run(eng, "route_shops", rows, fx["cid"], head)
    assert rep["can_load"] and n == 6, rep
    d, fence = _fence_of(world, mid)
    assert [r["name"] for r in d["routes"]] == ["North", "South"] and fence is not None and d["fence_source"] == "auto"
    assert [s["ext_id"] for s in d["routes"][0]["shops"]] == [f"S{i:03d}" for i in range(5)]
    assert d["routes"][0]["shops"][2]["owner_name"] == "Owner 2" and d["routes"][0]["shops"][2]["phone"] == "+8801700000002"
    _run(eng, "route_shops", rows, fx["cid"], head)
    d2, _ = _fence_of(world, mid)
    assert [len(r["shops"]) for r in d2["routes"]] == [5, 1]  # same file twice changes nothing
    shorter = [r for r in rows if r[2] != "5"]  # a second upload replaces the route's list
    _run(eng, "route_shops", shorter, fx["cid"], head)
    assert [len(r["shops"]) for r in _fence_of(world, mid)[0]["routes"]] == [4, 1]


def test_route_shops_upload_rejects_bad_rows_with_a_message(world, fx, eng):
    _market(world, name="Check Bazar")
    head = ["market", "route", "seq", "shop_id", "owner_name", "phone"]
    rows = [["Check Bazar", "R", "1", "S001", "", "bad-phone"], ["Missing Market XQZ", "R", "2", "S002", "", ""],
            ["Check Bazar", "R", "3", "NOPE", "", ""], ["Check Bazar", "R", "x", "S003", "", ""],
            ["Check Bazar", "R", "1", "S004", "", ""], ["Check Bazar", "R", "5", "B001", "", ""],
            ["Check Bazar", "R", "6", "S006", "", ""]]
    rep, n = _run(eng, "route_shops", rows, fx["cid"], head)
    checks = {i["check"] for i in rep["issues"]}
    assert {"phone", "unknown_market", "unknown_shop", "number", "duplicate_seq"} <= checks, rep
    assert rep["rows_valid"] == 1 and n == 1  # only S006 is clean
    msgs = " ".join(i["message"] for i in rep["issues"])
    assert "market" in msgs and "shop_id" in msgs


def test_route_shops_upload_keeps_an_uploaded_fence(world, fx, eng):
    mid = _market(world, name="Fenced Bazar")
    world["client"].put(f"/field/markets/{mid}/fence", headers=world["h_a"], json=SQUARE)
    _run(eng, "route_shops", [["Fenced Bazar", "R", "1", "S001", "", ""]], fx["cid"], ["market", "route", "seq", "shop_id", "owner_name", "phone"])
    assert _fence_of(world, mid)[0]["fence_source"] == "upload"


def test_500_assignments_upload_in_one_file_and_same_day_replaces(world, fx, eng):
    cl, h = world["client"], world["h_a"]
    m1, m2 = _market(world, name="Asg One"), _market(world, name="Asg Two")
    tag = secrets.token_hex(3)
    exts = []
    for i in range(25):
        ext = f"U{tag}{i:02d}"
        exts.append(ext)
        assert cl.post("/field/salesmen", headers=h, json={"ext_id": ext, "name": f"SR {i}"}).status_code == 201
    days = [f"2027-01-{d:02d}" for d in range(1, 21)]
    rows = [[e, d, "Asg One"] for e in exts for d in days]
    assert len(rows) == 500
    rep, n = _run(eng, "sr_assignments", rows, fx["cid"], ["salesman_id", "day", "market"])
    assert rep["can_load"] and n == 500, rep
    got = cl.get("/field/assignments", headers=h, params={"day": "2027-01-05"}).json()
    assert sum(1 for a in got if a["market_id"] == m1) == 25
    _, n = _run(eng, "sr_assignments", [[exts[0], "2027-01-05", "Asg Two"]], fx["cid"], ["salesman_id", "day", "market"])
    got = {a["salesman_id"]: a["market_id"] for a in cl.get("/field/assignments", headers=h, params={"day": "2027-01-05"}).json()}
    assert sorted(got.values()).count(m2) == 1 and sorted(got.values()).count(m1) == 24  # replaced, not added


def test_assignments_upload_rejects_two_markets_one_day_unknown_names_and_bad_dates(world, fx, eng):
    _market(world, name="Rej One"), _market(world, name="Rej Two")
    ext = f"RJ{secrets.token_hex(3)}"
    world["client"].post("/field/salesmen", headers=world["h_a"], json={"ext_id": ext, "name": "RJ"})
    rows = [[ext, "2027-02-01", "Rej One"], [ext, "2027-02-01", "Rej Two"], [ext, "2027-02-02", "Missing Market XQZ"],
            ["ghost", "2027-02-03", "Rej One"], [ext, "01/02/2027", "Rej One"], [ext, "", "Rej One"], [ext, "2027-02-04", "Rej Two"]]
    rep, n = _run(eng, "sr_assignments", rows, fx["cid"], ["salesman_id", "day", "market"])
    assert rep["rows_valid"] == 2 and n == 2, rep  # first of the clash, and the clean last row
    msgs = " ".join(i["message"] for i in rep["issues"]).lower()
    for part in ("one market per sr per day", "unknown `market`", "unknown `salesman_id`", "yyyy-mm-dd"):
        assert part in msgs, (part, msgs)


def test_new_kinds_work_through_the_upload_api(world, fx):
    cl, h = world["client"], world["h_a"]
    for kind, head in (("route_shops", "market,route,seq,shop_id"), ("sr_assignments", "salesman_id,day,market")):
        assert cl.get(f"/uploads/templates/{kind}.csv", headers=h).text.startswith(head)
    _market(world, name="Api Bazar")
    csv = "market,route,seq,shop_id\nApi Bazar,R1,1,S001\nApi Bazar,R1,2,S002\n"
    r = cl.post("/uploads", headers=h, data={"kind": "route_shops"}, files={"file": ("r.csv", csv, "text/csv")})
    assert r.status_code == 201, r.text
    assert r.json()["report"]["can_load"] and r.json()["report"]["rows_valid"] == 2
    bad = cl.post("/uploads", headers=h, data={"kind": "sr_assignments"}, files={"file": ("a.csv", "salesman_id,day,market\nx,2027-01-01,Missing Market XQZ\n", "text/csv")})
    assert bad.status_code == 201 and not bad.json()["report"]["can_load"]
