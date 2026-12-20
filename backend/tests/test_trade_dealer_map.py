"""B7 (FR-RTE-03): Dealer map of stores and supply route — unit, HTTP auth/validation, and live DB tests."""
from __future__ import annotations

import secrets
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import text

from app.main import app as main_app
from app.security import Principal, current_user
from app.trade.dealer_map import (
    ROUTE_PALETTE,
    SHORTCUT_NOTE,
    build_dealer_map,
    load_local_road_network,
    road_line_from_network,
)

CO_A = uuid4()
CO_B = uuid4()


def _principal(role: str, *, cid=CO_A, sid=None, did=None) -> Principal:
    return Principal(
        user_id=uuid4(),
        email=f"{role}@test.local" if role in ("admin", "company_user", "production") else None,
        phone="+8801712345678" if role in ("dealer", "sr") else None,
        role=role,
        company_id=None if role == "admin" else cid,
        company_slug=None if role == "admin" else "co-a",
        salesman_id=sid,
        dealer_id=did,
    )


# ---------- Unit tests (no DB) ----------

def test_route_stops_and_line_follow_seq_order_even_when_rows_arrive_unsorted():
    dealer = {"id": 10, "code": "D1", "name": "Alpha Traders", "source_tag": "real"}
    markets = [{"id": 1, "name": "Zindabazar", "dealer_id": 10, "source_tag": "real"}]
    routes = [{"id": 100, "name": "Morning Loop", "market_id": 1, "source_tag": "real"}]
    # Deliberately out of seq order, plus a seq tie to test shop_id ASC tie-break
    route_shops = [
        {"route_id": 100, "market_id": 1, "seq": 3, "shop_id": 30, "name": "Third Store", "lat": 24.910, "lon": 91.890},
        {"route_id": 100, "market_id": 1, "seq": 1, "shop_id": 10, "name": "First Store", "lat": 24.890, "lon": 91.870},
        {"route_id": 100, "market_id": 1, "seq": 2, "shop_id": 25, "name": "Second B", "lat": 24.902, "lon": 91.882},
        {"route_id": 100, "market_id": 1, "seq": 2, "shop_id": 20, "name": "Second A", "lat": 24.900, "lon": 91.880},
    ]

    res = build_dealer_map(dealer, markets, routes, route_shops, assigned_market_ids=[1])

    assert len(res["routes"]) == 1
    r = res["routes"][0]
    assert [s["shop_id"] for s in r["stops"]] == [10, 20, 25, 30]
    assert [s["seq"] for s in r["stops"]] == [1, 2, 2, 3]
    assert r["line"] == [[24.89, 91.87], [24.9, 91.88], [24.902, 91.882], [24.91, 91.89]]
    assert r["is_shortcut"] is True
    assert r["line_kind"] == "straight_shortcut"
    assert r["note"] == SHORTCUT_NOTE
    assert r["distance_km"] > 0
    assert r["color"] == ROUTE_PALETTE[0]
    assert res["summary"] == {
        "markets": 1,
        "routes": 1,
        "shops": 4,
        "has_shortcut": True,
        "total_distance_km": r["distance_km"],
    }
    assert res["bounds"] == {"min_lat": 24.89, "min_lon": 91.87, "max_lat": 24.91, "max_lon": 91.89}
    assert res["center"] == [24.9, 91.88]


def test_other_dealers_markets_routes_and_shops_are_strictly_excluded():
    dealer = {"id": 10, "code": "D1", "name": "Dealer One"}
    markets = [
        {"id": 1, "name": "Owned Market", "dealer_id": 10},
        {"id": 2, "name": "Other Dealer Market", "dealer_id": 20},
        {"id": 3, "name": "Unassigned Market", "dealer_id": None},
    ]
    routes = [
        {"id": 101, "name": "Route A", "market_id": 1},
        {"id": 102, "name": "Route B", "market_id": 1},
        {"id": 201, "name": "Foreign Route", "market_id": 2},
        {"id": 301, "name": "Unassigned Route", "market_id": 3},
    ]
    route_shops = [
        {"route_id": 101, "market_id": 1, "seq": 1, "shop_id": 1, "name": "A1", "lat": 24.89, "lon": 91.87},
        {"route_id": 101, "market_id": 1, "seq": 2, "shop_id": 2, "name": "A2", "lat": 24.90, "lon": 91.88},
        {"route_id": 102, "market_id": 1, "seq": 1, "shop_id": 3, "name": "B1", "lat": 24.91, "lon": 91.86},
        {"route_id": 102, "market_id": 1, "seq": 2, "shop_id": 4, "name": "B2", "lat": 24.92, "lon": 91.85},
        {"route_id": 201, "market_id": 2, "seq": 1, "shop_id": 99, "name": "Leak Shop", "lat": 24.50, "lon": 91.50},
        {"route_id": 301, "market_id": 3, "seq": 1, "shop_id": 98, "name": "Other Leak", "lat": 24.60, "lon": 91.60},
        # Even if a foreign shop claims route 101 with wrong market_id, exclude it
        {"route_id": 101, "market_id": 2, "seq": 3, "shop_id": 97, "name": "Cross Market Leak", "lat": 24.70, "lon": 91.70},
    ]

    res = build_dealer_map(dealer, markets, routes, route_shops, assigned_market_ids=[1])

    assert [m["id"] for m in res["markets"]] == [1]
    assert [r["id"] for r in res["routes"]] == [101, 102]
    assert res["routes"][0]["color"] != res["routes"][1]["color"]
    returned_shop_ids = {s["shop_id"] for r in res["routes"] for s in r["stops"]}
    assert returned_shop_ids == {1, 2, 3, 4}
    assert res["summary"]["shops"] == 4


def test_single_shop_empty_route_and_invalid_coords_edge_cases():
    dealer = {"id": 5, "code": "D5", "name": "Edge Dealer"}
    markets = [{"id": 1, "name": "M1", "dealer_id": 5}]
    routes = [
        {"id": 10, "name": "Empty Route", "market_id": 1},
        {"id": 11, "name": "Single Shop Route", "market_id": 1},
    ]
    route_shops = [
        {"route_id": 11, "market_id": 1, "seq": 1, "shop_id": 50, "name": None, "ext_id": "SH-50", "lat": 24.895, "lon": 91.875},
        # Duplicate shop_id on same route and invalid coordinate row should be handled cleanly
        {"route_id": 11, "market_id": 1, "seq": 5, "shop_id": 50, "name": "Dup", "lat": 24.895, "lon": 91.875},
        {"route_id": 11, "market_id": 1, "seq": 2, "shop_id": 51, "name": "Missing GPS", "lat": None, "lon": 91.88},
        {"route_id": 11, "market_id": 1, "seq": 3, "shop_id": 52, "name": "NaN GPS", "lat": float("nan"), "lon": 91.88},
    ]

    res = build_dealer_map(dealer, markets, routes, route_shops)
    by_id = {r["id"]: r for r in res["routes"]}

    assert by_id[10]["stops"] == []
    assert by_id[10]["line"] == []
    assert by_id[10]["distance_km"] == 0.0
    assert by_id[10]["is_shortcut"] is False
    assert by_id[10]["line_kind"] == "none"

    assert len(by_id[11]["stops"]) == 1
    assert by_id[11]["stops"][0]["name"] == "SH-50"
    assert by_id[11]["line"] == []
    assert by_id[11]["distance_km"] == 0.0
    assert by_id[11]["is_shortcut"] is False
    assert by_id[11]["line_kind"] == "none"
    assert res["summary"]["has_shortcut"] is False
    assert res["center"] == [24.895, 91.875]

    # Completely empty dealer map (no markets)
    empty = build_dealer_map(dealer, [], [], [])
    assert empty["markets"] == []
    assert empty["routes"] == []
    assert empty["bounds"] is None
    assert empty["center"] is None
    assert empty["summary"] == {"markets": 0, "routes": 0, "shops": 0, "has_shortcut": False, "total_distance_km": 0.0}


def test_road_path_helper_marks_road_geometry_and_degrades_gracefully():
    dealer = {"id": 1, "code": "D1", "name": "Road Dealer"}
    markets = [{"id": 1, "name": "M1", "dealer_id": 1}]
    routes = [{"id": 1, "name": "R1", "market_id": 1}]
    route_shops = [
        {"route_id": 1, "seq": 1, "shop_id": 1, "name": "S1", "lat": 24.89, "lon": 91.87},
        {"route_id": 1, "seq": 2, "shop_id": 2, "name": "S2", "lat": 24.90, "lon": 91.88},
        {"route_id": 1, "seq": 3, "shop_id": 3, "name": "S3", "lat": 24.91, "lon": 91.89},
    ]

    class FakeRoadNet:
        def paths(self, lon, lat, pairs):
            # Returns [lon, lat] like engines.roads.Network.paths
            return {
                (0, 1): [[91.87, 24.89], [91.876, 24.894], [91.88, 24.90]],
                (1, 2): [[91.88, 24.90], [91.886, 24.905], [91.89, 24.91]],
            }

    res = build_dealer_map(
        dealer,
        markets,
        routes,
        route_shops,
        road_path_fn=lambda stops: road_line_from_network(FakeRoadNet(), stops),
    )
    r = res["routes"][0]
    assert r["is_shortcut"] is False
    assert r["line_kind"] == "road"
    assert r["note"] is None
    # Junction point [24.90, 91.88] is not duplicated, and coordinates are [lat, lon]
    assert r["line"] == [[24.89, 91.87], [24.894, 91.876], [24.9, 91.88], [24.905, 91.886], [24.91, 91.89]]
    assert r["distance_km"] > 0
    assert res["summary"]["has_shortcut"] is False

    # Partial unreachable leg falls back cleanly to straight_shortcut
    class BrokenRoadNet:
        def paths(self, lon, lat, pairs):
            return {(0, 1): [[91.87, 24.89], [91.88, 24.90]], (1, 2): None}

    fallback = build_dealer_map(
        dealer,
        markets,
        routes,
        route_shops,
        road_path_fn=lambda stops: road_line_from_network(BrokenRoadNet(), stops),
    )
    rf = fallback["routes"][0]
    assert rf["is_shortcut"] is True
    assert rf["line_kind"] == "straight_shortcut"
    assert rf["line"] == [[24.89, 91.87], [24.9, 91.88], [24.91, 91.89]]


def test_load_local_road_network_returns_none_when_graph_missing(monkeypatch, tmp_path):
    from engines import roads
    from app.trade.dealer_map import _polyline_km

    assert _polyline_km([]) == 0.0
    assert road_line_from_network(object(), [{"lat": 24.89, "lon": 91.87}]) is None

    missing = tmp_path / "missing_graph.npz"
    monkeypatch.setattr(roads, "GRAPH", missing)
    assert load_local_road_network() is None

    # When GRAPH exists on disk: delegates to graph_network and degrades cleanly on load errors
    present = tmp_path / "graph.npz"
    present.write_bytes(b"stub")
    monkeypatch.setattr(roads, "GRAPH", present)
    sentinel = object()
    monkeypatch.setattr(roads, "graph_network", lambda *a, **kw: sentinel)
    assert load_local_road_network() is sentinel

    def boom(*a, **kw):
        raise ValueError("corrupt cache")

    monkeypatch.setattr(roads, "graph_network", boom)
    assert load_local_road_network() is None


# ---------- HTTP 401 / 403 / 422 tests (no DB) ----------

def test_dealer_map_http_auth_roles_and_validation():
    cl = TestClient(main_app)
    # 401 unauthenticated
    assert cl.get("/trade/dealer/map").status_code == 401

    try:
        # 403 for sr, production, admin
        for role, kwargs in (
            ("sr", {"sid": 7}),
            ("production", {}),
            ("admin", {}),
        ):
            main_app.dependency_overrides[current_user] = lambda r=role, kw=kwargs: _principal(r, **kw)
            assert cl.get("/trade/dealer/map").status_code == 403, role

        # 403 when dealer requests another dealer's id
        main_app.dependency_overrides[current_user] = lambda: _principal("dealer", did=10)
        assert cl.get("/trade/dealer/map", params={"dealer_id": 11}).status_code == 403

        # 422 when dealer passes invalid dealer_id <= 0 or non-int
        assert cl.get("/trade/dealer/map", params={"dealer_id": 0}).status_code == 422
        assert cl.get("/trade/dealer/map", params={"dealer_id": -3}).status_code == 422
        assert cl.get("/trade/dealer/map", params={"dealer_id": "abc"}).status_code == 422

        # 422 when company_user omits dealer_id or passes <= 0
        main_app.dependency_overrides[current_user] = lambda: _principal("company_user")
        assert cl.get("/trade/dealer/map").status_code == 422
        assert cl.get("/trade/dealer/map", params={"dealer_id": 0}).status_code == 422
    finally:
        main_app.dependency_overrides.clear()


# ---------- Live Postgres DB integration test ----------

def test_dealer_map_live_db_isolation_and_route_order(world, eng):
    cl = world["client"]
    cid_a, cid_b = world["a"], world["b"]
    tag = secrets.token_hex(4)
    created_admin_unit: str | None = None

    with eng.begin() as c:
        unit_id = c.execute(text("select id from admin_units limit 1")).scalar()
        if unit_id is None:
            created_admin_unit = f"b7-unit-{tag}"
            c.execute(
                text(
                    "insert into admin_units (id, level, name, is_base_unit, stats, geom_tag) "
                    "values (:u, 'union', :n, true, '{}', 'simulated')"
                ),
                {"u": created_admin_unit, "n": f"Unit {tag}"},
            )
            unit_id = created_admin_unit

    def _add_dealer(h, code, name):
        r = cl.post("/trade/dealers", headers=h, json={"code": code, "name": name})
        assert r.status_code == 201, r.text
        return r.json()

    def _login_dealer(h, dealer_id):
        phone = f"017{secrets.randbelow(90000000) + 10000000}"
        r = cl.post(f"/trade/dealers/{dealer_id}/login", headers=h, json={"phone": phone, "password": world["pw"]})
        assert r.status_code == 201, r.text
        tok = cl.post("/auth/login", json={"identifier": phone, "password": world["pw"]}).json()["access_token"]
        return {"Authorization": f"Bearer {tok}"}

    try:
        d1 = _add_dealer(world["h_a"], f"D1-{tag}", "Sylhet Central Dealer")
        d2 = _add_dealer(world["h_a"], f"D2-{tag}", "Other Company A Dealer")
        db1 = _add_dealer(world["h_b"], f"DB-{tag}", "Company B Dealer")

        h_d1 = _login_dealer(world["h_a"], d1["id"])
        h_d2 = _login_dealer(world["h_a"], d2["id"])

        with eng.begin() as c:
            def mk_market(cid, name, did):
                return c.execute(
                    text("insert into markets (company_id, name, dealer_id, source_tag) values (:c, :n, :d, 'real') returning id"),
                    {"c": cid, "n": name, "d": did},
                ).scalar()

            def mk_route(cid, mid, name):
                return c.execute(
                    text("insert into routes (company_id, market_id, name, source_tag) values (:c, :m, :n, 'real') returning id"),
                    {"c": cid, "m": mid, "n": name},
                ).scalar()

            def mk_shop(cid, ext, name, lat, lon):
                return c.execute(
                    text(
                        "insert into shops (company_id, source, ext_id, name, union_or_ward_id, upazila_id, h3, "
                        "gps_imputed, attrs, source_tag, geom, owner_name, phone) "
                        "values (:c, 'upload', :e, :n, :u, :u, '883d800001fffff', false, '{}', 'real', "
                        "ST_SetSRID(ST_MakePoint(:lon, :lat), 4326), :owner, :phone) returning id"
                    ),
                    {"c": cid, "e": ext, "n": name, "u": unit_id, "lat": lat, "lon": lon, "owner": f"Owner {ext}", "phone": "+8801700000001"},
                ).scalar()

            def link_shop(cid, rid, sid, seq):
                c.execute(
                    text("insert into route_shops (company_id, route_id, shop_id, seq, source_tag) values (:c, :r, :s, :q, 'real')"),
                    {"c": cid, "r": rid, "s": sid, "q": seq},
                )

            # Dealer 1: 1 market, 2 routes (3 shops + 2 shops with explicit seq)
            m1 = mk_market(cid_a, f"Zindabazar {tag}", d1["id"])
            r1 = mk_route(cid_a, m1, "Route Alpha")
            r2 = mk_route(cid_a, m1, "Route Beta")

            s1a = mk_shop(cid_a, f"A1-{tag}", "Alpha One", 24.891, 91.871)
            s1b = mk_shop(cid_a, f"A2-{tag}", "Alpha Two", 24.896, 91.876)
            s1c = mk_shop(cid_a, f"A3-{tag}", "Alpha Three", 24.901, 91.881)
            # Insert out of sequence order in DB to verify explicit seq ASC ordering
            link_shop(cid_a, r1, s1c, 3)
            link_shop(cid_a, r1, s1a, 1)
            link_shop(cid_a, r1, s1b, 2)

            s2a = mk_shop(cid_a, f"B1-{tag}", "Beta One", 24.885, 91.865)
            s2b = mk_shop(cid_a, f"B2-{tag}", "Beta Two", 24.888, 91.869)
            link_shop(cid_a, r2, s2b, 2)
            link_shop(cid_a, r2, s2a, 1)

            # Dealer 2 (same company A): separate market, 1 route, 1 shop
            m2 = mk_market(cid_a, f"Amberkhana {tag}", d2["id"])
            r_d2 = mk_route(cid_a, m2, "Dealer2 Route")
            s_d2 = mk_shop(cid_a, f"D2S-{tag}", "Dealer2 Shop", 24.920, 91.860)
            link_shop(cid_a, r_d2, s_d2, 1)

            # Company B: dealer, market, route, shop
            mb = mk_market(cid_b, f"CompanyB Market {tag}", db1["id"])
            rb = mk_route(cid_b, mb, "CompanyB Route")
            sb = mk_shop(cid_b, f"CBS-{tag}", "CompanyB Shop", 24.850, 91.820)
            link_shop(cid_b, rb, sb, 1)

        # 1. Dealer 1 sees BOTH routes in exact seq order, zero leaks from Dealer 2 or Company B
        resp = cl.get("/trade/dealer/map", headers=h_d1)
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["dealer"]["id"] == d1["id"]
        assert [m["id"] for m in body["markets"]] == [m1]
        assert [r["id"] for r in body["routes"]] == [r1, r2]
        assert body["routes"][0]["color"] != body["routes"][1]["color"]

        ra, rb_out = body["routes"]
        assert [s["shop_id"] for s in ra["stops"]] == [s1a, s1b, s1c]
        assert [s["seq"] for s in ra["stops"]] == [1, 2, 3]
        assert ra["line"] == [[24.891, 91.871], [24.896, 91.876], [24.901, 91.881]]
        assert ra["is_shortcut"] is True and ra["line_kind"] == "straight_shortcut"
        assert ra["distance_km"] > 0

        assert [s["shop_id"] for s in rb_out["stops"]] == [s2a, s2b]
        assert [s["seq"] for s in rb_out["stops"]] == [1, 2]
        assert rb_out["line"] == [[24.885, 91.865], [24.888, 91.869]]

        all_shop_ids = {s["shop_id"] for r in body["routes"] for s in r["stops"]}
        assert all_shop_ids == {s1a, s1b, s1c, s2a, s2b}
        assert s_d2 not in all_shop_ids and sb not in all_shop_ids
        assert body["summary"]["markets"] == 1
        assert body["summary"]["routes"] == 2
        assert body["summary"]["shops"] == 5
        assert body["summary"]["has_shortcut"] is True

        # Explicit own dealer_id succeeds for Dealer 1
        assert cl.get("/trade/dealer/map", headers=h_d1, params={"dealer_id": d1["id"]}).status_code == 200

        # 2. Dealer 1 requesting Dealer 2 or Company B dealer -> 403
        assert cl.get("/trade/dealer/map", headers=h_d1, params={"dealer_id": d2["id"]}).status_code == 403
        assert cl.get("/trade/dealer/map", headers=h_d1, params={"dealer_id": db1["id"]}).status_code == 403

        # 3. Dealer 2 sees only its own market & single-shop route
        d2_body = cl.get("/trade/dealer/map", headers=h_d2).json()
        assert [m["id"] for m in d2_body["markets"]] == [m2]
        assert [r["id"] for r in d2_body["routes"]] == [r_d2]
        assert [s["shop_id"] for s in d2_body["routes"][0]["stops"]] == [s_d2]
        assert d2_body["routes"][0]["line"] == []
        assert d2_body["routes"][0]["is_shortcut"] is False

        # 4. Company A management can inspect Dealer 1, gets 422 without dealer_id, gets 404 on Company B dealer
        mgr_resp = cl.get("/trade/dealer/map", headers=world["h_a"], params={"dealer_id": d1["id"]})
        assert mgr_resp.status_code == 200 and mgr_resp.json()["summary"]["routes"] == 2
        assert cl.get("/trade/dealer/map", headers=world["h_a"]).status_code == 422
        assert cl.get("/trade/dealer/map", headers=world["h_a"], params={"dealer_id": db1["id"]}).status_code == 404

        # 5. Company B management requesting Company A's Dealer 1 -> 404 (tenancy)
        assert cl.get("/trade/dealer/map", headers=world["h_b"], params={"dealer_id": d1["id"]}).status_code == 404
    finally:
        with eng.begin() as c:
            for sql in (
                "delete from users where dealer_id is not null and company_id in (:a, :b)",
                "delete from route_shops where company_id in (:a, :b)",
                "delete from routes where company_id in (:a, :b)",
                "delete from markets where company_id in (:a, :b)",
                "delete from shops where company_id in (:a, :b)",
                "delete from dealers where company_id in (:a, :b)",
            ):
                c.execute(text(sql), {"a": cid_a, "b": cid_b})
            if created_admin_unit is not None:
                c.execute(text("delete from admin_units where id = :u"), {"u": created_admin_unit})
