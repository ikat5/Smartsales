"""A3: Company stock ledger, delivery rate, adjustments API, and SRS 6.3 demo seeder."""
import csv
import io
import secrets
from datetime import date
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.factory.stock_ledger import (
    compute_ledger,
    delivery_rate_pct,
    ledger_to_csv,
)
from app.main import app as main_app
from app.security import Principal, create_user, current_user

# ---------- Pure unit tests (no DB) ----------


def test_ledger_roll_forward_over_3_days_all_movement_kinds():
    products = [
        {"id": 1, "sku": "SOAP-75", "name": "Herbal Soap 75g", "case_size": 60, "source_tag": "real"},
    ]
    movements = [
        # Day 1: opening 20, produced 100, sold 50, damaged 5, returned 30 pcs (0.5 ctn) -> closing 65.5
        {"day": date(2026, 12, 18), "product_id": 1, "kind": "opening", "qty": 20, "source_tag": "real"},
        {"day": date(2026, 12, 18), "product_id": 1, "kind": "produced", "qty": 100, "source_tag": "real"},
        {"day": date(2026, 12, 18), "product_id": 1, "kind": "sold", "qty": 50, "source_tag": "real"},
        {"day": date(2026, 12, 18), "product_id": 1, "kind": "damaged", "qty": 5, "source_tag": "real"},
        {"day": date(2026, 12, 18), "product_id": 1, "kind": "returned", "qty": 30, "source_tag": "real"},
        # Day 2: opening 65.5, produced 40, sold 30, damaged 2, returned 60 pcs (1.0 ctn) -> closing 74.5
        {"day": date(2026, 12, 19), "product_id": 1, "kind": "produced", "qty": 40, "source_tag": "real"},
        {"day": date(2026, 12, 19), "product_id": 1, "kind": "sold", "qty": 30, "source_tag": "real"},
        {"day": date(2026, 12, 19), "product_id": 1, "kind": "damaged", "qty": 2, "source_tag": "real"},
        {"day": date(2026, 12, 19), "product_id": 1, "kind": "returned", "qty": 60, "source_tag": "real"},
        # Day 3: opening 74.5, no production, sold 10, damaged 0, returned 0 -> closing 64.5
        {"day": date(2026, 12, 20), "product_id": 1, "kind": "sold", "qty": 10, "source_tag": "real"},
    ]

    res = compute_ledger(products, movements, date(2026, 12, 18), date(2026, 12, 20))
    daily = res["daily"]
    assert len(daily) == 3

    d1, d2, d3 = daily
    assert (d1["opening"], d1["produced"], d1["sold"], d1["damaged"], d1["returned"], d1["closing"]) == (
        20.0, 100.0, 50.0, 5.0, 0.5, 65.5,
    )
    assert (d2["opening"], d2["produced"], d2["sold"], d2["damaged"], d2["returned"], d2["closing"]) == (
        65.5, 40.0, 30.0, 2.0, 1.0, 74.5,
    )
    assert (d3["opening"], d3["produced"], d3["sold"], d3["damaged"], d3["returned"], d3["closing"]) == (
        74.5, 0.0, 10.0, 0.0, 0.0, 64.5,
    )
    # Invariant: closing(d) == opening(d + 1)
    assert d1["closing"] == d2["opening"]
    assert d2["closing"] == d3["opening"]
    assert all(row["count_reset"] is False for row in daily)

    assert len(res["summary"]) == 1
    s = res["summary"][0]
    assert s["opening"] == 20.0
    assert s["produced"] == 140.0
    assert s["delivered"] == 90.0
    assert s["damaged"] == 7.0
    assert s["returned"] == 1.5
    assert s["closing"] == 64.5
    assert s["delivery_rate_pct"] == round(90.0 / 140.0 * 100.0, 1)
    assert res["warnings"] == []


def test_count_adjustment_resets_closing_to_counted_value():
    products = [{"id": 1, "sku": "OIL-170", "name": "Cooling Oil", "case_size": 24, "source_tag": "real"}]
    movements = [
        {"day": date(2026, 12, 18), "product_id": 1, "kind": "opening", "qty": 50, "source_tag": "real"},
        {"day": date(2026, 12, 18), "product_id": 1, "kind": "produced", "qty": 30, "source_tag": "real"},
        {"day": date(2026, 12, 18), "product_id": 1, "kind": "sold", "qty": 10, "source_tag": "real"},
        # Computed closing would be 70, but physical stock count finds 62
        {"day": date(2026, 12, 18), "product_id": 1, "kind": "count", "qty": 62, "source_tag": "real"},
        # Day 2 starts from the counted value 62
        {"day": date(2026, 12, 19), "product_id": 1, "kind": "sold", "qty": 12, "source_tag": "real"},
    ]

    res = compute_ledger(products, movements, date(2026, 12, 18), date(2026, 12, 19))
    d1, d2 = res["daily"]
    assert d1["closing"] == 62.0
    assert d1["count_reset"] is True
    assert d2["opening"] == 62.0
    assert d2["closing"] == 50.0
    assert d2["count_reset"] is False
    assert res["summary"][0]["closing"] == 50.0


def test_returns_pieces_to_cartons_and_missing_case_size_never_silent():
    products = [
        {"id": 1, "sku": "P-OK", "name": "Soap 60pk", "case_size": 60, "source_tag": "real"},
        {"id": 2, "sku": "P-NOCASE", "name": "Mystery Pack", "case_size": None, "source_tag": "real"},
        {"id": 3, "sku": "P-ZERO", "name": "Zero Case Pack", "case_size": 0, "source_tag": "real"},
        {"id": 4, "sku": "P-NORET", "name": "No Returns Yet", "case_size": None, "source_tag": "real"},
    ]
    movements = [
        {"day": date(2026, 12, 18), "product_id": 1, "kind": "returned", "qty": 30, "source_tag": "real"},
        {"day": date(2026, 12, 18), "product_id": 2, "kind": "returned", "qty": 15, "source_tag": "real"},
        {"day": date(2026, 12, 18), "product_id": 3, "kind": "returned", "qty": 12, "source_tag": "real"},
        {"day": date(2026, 12, 18), "product_id": 4, "kind": "produced", "qty": 10, "source_tag": "real"},
    ]

    res = compute_ledger(products, movements, date(2026, 12, 18), date(2026, 12, 18))
    by_id = {row["product_id"]: row for row in res["summary"]}
    daily_by_id = {row["product_id"]: row for row in res["daily"]}

    # 30 pcs / 60 case_size = 0.5 cartons
    assert by_id[1]["returned"] == 0.5
    assert by_id[1]["closing"] == 0.5

    # Missing or <=0 case_size with returns > 0 must NOT silently become 0
    assert by_id[2]["returned"] is None
    assert daily_by_id[2]["returned"] is None
    assert by_id[3]["returned"] is None
    assert daily_by_id[3]["returned"] is None

    # Product without case_size and without returns produces no warning
    assert by_id[4]["returned"] == 0.0

    warn_ids = {w["product_id"]: w for w in res["warnings"]}
    assert set(warn_ids) == {2, 3}
    assert warn_ids[2]["returned_pieces"] == 15
    assert "case_size" in warn_ids[2]["message"]
    assert warn_ids[3]["returned_pieces"] == 12


def test_delivery_rate_formula_and_zero_produced_edge_case():
    # SRS 6.3: 100 produced, 50 delivered = 50%
    assert delivery_rate_pct(50, 100) == 50.0
    assert delivery_rate_pct(0, 100) == 0.0
    assert delivery_rate_pct(125, 100) == 125.0
    # 0 produced -> None (not an error)
    assert delivery_rate_pct(0, 0) is None
    assert delivery_rate_pct(25, 0) is None
    assert delivery_rate_pct(10, -5) is None

    products = [
        {"id": 1, "sku": "A", "name": "Prod A", "case_size": 60, "source_tag": "simulated"},
        {"id": 2, "sku": "B", "name": "Prod B", "case_size": 60, "source_tag": "real"},
    ]
    movements = [
        {"day": date(2026, 12, 19), "product_id": 1, "kind": "produced", "qty": 100, "source_tag": "simulated"},
        {"day": date(2026, 12, 20), "product_id": 1, "kind": "sold", "qty": 50, "source_tag": "simulated"},
        {"day": date(2026, 12, 20), "product_id": 2, "kind": "sold", "qty": 10, "source_tag": "real"},
    ]
    res = compute_ledger(products, movements, date(2026, 12, 19), date(2026, 12, 20))
    by_sku = {r["sku"]: r for r in res["summary"]}
    assert by_sku["A"]["delivery_rate_pct"] == 50.0
    assert by_sku["B"]["delivery_rate_pct"] is None
    assert res["totals"]["produced"] == 100.0
    assert res["totals"]["delivered"] == 60.0
    assert res["totals"]["delivery_rate_pct"] == 60.0


def test_prior_movements_roll_into_window_opening_and_edge_inputs():
    products = [{"id": 1, "sku": "S1", "name": "Soap", "case_size": 60, "source_tag": "real"}]
    movements = [
        {"day": date(2026, 12, 1), "product_id": 1, "kind": "opening", "qty": 100, "source_tag": "real"},
        {"day": date(2026, 12, 5), "product_id": 1, "kind": "sold", "qty": 35, "source_tag": "simulated"},
        {"day": date(2026, 12, 19), "product_id": 1, "kind": "produced", "qty": 20, "source_tag": "real"},
    ]
    res = compute_ledger(products, movements, date(2026, 12, 19), date(2026, 12, 20))
    assert res["summary"][0]["opening"] == 65.0
    assert res["summary"][0]["produced"] == 20.0
    assert res["summary"][0]["closing"] == 85.0
    # Weakest tag wins (simulated beats real)
    assert res["summary"][0]["source_tag"] == "simulated"

    # Reversed date range returns empty safely
    empty = compute_ledger(products, movements, date(2026, 12, 20), date(2026, 12, 18))
    assert empty["daily"] == [] and empty["summary"] == [] and empty["totals"]["delivery_rate_pct"] is None

    # Empty products
    none_res = compute_ledger([], [], date(2026, 12, 18), date(2026, 12, 20))
    assert none_res["summary"] == [] and none_res["totals"]["closing"] == 0.0

    # Prior returns (valid case_size and missing case_size) + movements after date_to ignored + unknown kind rejected
    p2 = [
        {"id": 1, "sku": "S1", "name": "Soap", "case_size": 60, "source_tag": "real"},
        {"id": 2, "sku": "S2", "name": "NoCase", "case_size": None, "source_tag": "real"},
    ]
    m2 = [
        {"day": date(2026, 12, 10), "product_id": 1, "kind": "returned", "qty": 60, "source_tag": "real"},
        {"day": date(2026, 12, 10), "product_id": 2, "kind": "returned", "qty": 12, "source_tag": "real"},
        {"day": date(2026, 12, 25), "product_id": 1, "kind": "sold", "qty": 999, "source_tag": "real"},
    ]
    res2 = compute_ledger(p2, m2, date(2026, 12, 19), date(2026, 12, 20))
    by2 = {r["product_id"]: r for r in res2["summary"]}
    assert by2[1]["opening"] == 1.0 and by2[1]["closing"] == 1.0
    assert by2[2]["returned"] is None and any(w["product_id"] == 2 for w in res2["warnings"])

    with pytest.raises(ValueError, match="Unknown stock movement kind"):
        compute_ledger(p2, [{"day": date(2026, 12, 19), "product_id": 1, "kind": "mystery", "qty": 1}],
                       date(2026, 12, 19), date(2026, 12, 20))


def test_search_filter_and_csv_export():
    products = [
        {"id": 1, "sku": "SOAP-01", "name": "=Evil Soap", "case_size": 60, "source_tag": "real"},
        {"id": 2, "sku": "OIL-02", "name": "Cooling Oil", "case_size": 24, "source_tag": "simulated"},
    ]
    movements = [
        {"day": date(2026, 12, 20), "product_id": 1, "kind": "produced", "qty": 100, "source_tag": "real"},
        {"day": date(2026, 12, 20), "product_id": 1, "kind": "sold", "qty": 50, "source_tag": "real"},
        {"day": date(2026, 12, 20), "product_id": 2, "kind": "produced", "qty": 40, "source_tag": "simulated"},
    ]
    filtered = compute_ledger(products, movements, date(2026, 12, 20), date(2026, 12, 20), q="soap")
    assert [r["sku"] for r in filtered["summary"]] == ["SOAP-01"]
    assert filtered["totals"]["produced"] == 100.0

    csv_text = ledger_to_csv(filtered["summary"])
    assert csv_text.startswith("\ufeff")
    rows = list(csv.reader(io.StringIO(csv_text.lstrip("\ufeff"))))
    assert rows[0][-1] == "Source"
    # Formula injection neutralized by report_frame._csv_cell
    assert rows[1][1] == "'=Evil Soap"
    assert rows[1][-1] == "real"


# ---------- Endpoint auth / role / validation tests (no DB) ----------


def _principal(role: str, slug: str = "co-a") -> Principal:
    return Principal(
        user_id=uuid4(),
        email=f"{role}@test.local",
        role=role,
        company_id=None if role == "admin" else uuid4(),
        company_slug=None if role == "admin" else slug,
        salesman_id=1 if role == "sr" else None,
        dealer_id=1 if role == "dealer" else None,
    )


def test_stock_endpoints_require_auth_401():
    cl = TestClient(main_app)
    assert cl.get("/factory/stock/ledger").status_code == 401
    assert cl.get("/factory/stock/adjustments").status_code == 401
    assert cl.post(
        "/factory/stock/adjustments",
        json={"day": "2026-12-20", "product_id": 1, "kind": "damaged", "cartons": 5},
    ).status_code == 401
    assert cl.delete("/factory/stock/adjustments/1").status_code == 401


@pytest.mark.parametrize("role", ["admin", "sr", "dealer"])
def test_stock_endpoints_block_unauthorized_roles_403(role):
    cl = TestClient(main_app)
    main_app.dependency_overrides[current_user] = lambda: _principal(role)
    try:
        assert cl.get("/factory/stock/ledger").status_code == 403
        assert cl.get("/factory/stock/adjustments").status_code == 403
        assert cl.post(
            "/factory/stock/adjustments",
            json={"day": "2026-12-20", "product_id": 1, "kind": "damaged", "cartons": 5},
        ).status_code == 403
        assert cl.delete("/factory/stock/adjustments/1").status_code == 403
    finally:
        main_app.dependency_overrides.clear()


def test_production_role_blocked_from_ledger_and_delete_and_demo_readonly():
    cl = TestClient(main_app)
    # Production role cannot view management ledger or delete adjustments
    main_app.dependency_overrides[current_user] = lambda: _principal("production")
    try:
        assert cl.get("/factory/stock/ledger").status_code == 403
        assert cl.delete("/factory/stock/adjustments/1").status_code == 403
    finally:
        main_app.dependency_overrides.clear()

    # Demo company is read-only for writes (both company_user and production)
    for role in ("company_user", "production"):
        main_app.dependency_overrides[current_user] = lambda r=role: _principal(r, slug="demo")
        try:
            assert cl.post(
                "/factory/stock/adjustments",
                json={"day": "2026-12-20", "product_id": 1, "kind": "damaged", "cartons": 5},
            ).status_code == 403
        finally:
            main_app.dependency_overrides.clear()

    main_app.dependency_overrides[current_user] = lambda: _principal("company_user", slug="demo")
    try:
        assert cl.delete("/factory/stock/adjustments/1").status_code == 403
    finally:
        main_app.dependency_overrides.clear()


@pytest.mark.parametrize("payload", [
    {"day": "2026-12-20", "product_id": 1, "kind": "damaged", "cartons": -1},
    {"day": "2026-12-20", "product_id": 1, "kind": "stolen", "cartons": 5},
    {"day": "not-a-date", "product_id": 1, "kind": "opening", "cartons": 10},
    {"day": "2026-12-20", "product_id": 0, "kind": "count", "cartons": 10},
])
def test_stock_adjustment_validation_422(payload):
    cl = TestClient(main_app)
    main_app.dependency_overrides[current_user] = lambda: _principal("company_user")
    try:
        assert cl.post("/factory/stock/adjustments", json=payload).status_code == 422
    finally:
        main_app.dependency_overrides.clear()


def test_seed_production_handles_single_product_company_idempotently():
    from app.factory.production_seed import seed_production

    class _Res:
        def __init__(self, scalar_val=None, scalars_val=None, mappings_val=None):
            self._s, self._ss, self._m = scalar_val, scalars_val or [], mappings_val or []

        def scalar(self):
            return self._s

        def scalars(self):
            return self._ss

        def mappings(self):
            rows = self._m
            return type("_M", (), {"all": lambda _self: rows})()

    class _OneProdConn:
        def __init__(self):
            self.rms: dict[str, int] = {}
            self.days: set[date] = set()
            self.n = 1

        def execute(self, sql, params=None):
            s = str(sql).lower()
            if "insert into raw_materials" in s:
                if params["name"] in self.rms:
                    return _Res(None)
                self.rms[params["name"]] = self.n
                self.n += 1
                return _Res(self.rms[params["name"]])
            if "select id from raw_materials" in s:
                return _Res(scalars_val=[1])
            if "select id, case_size, weight_g from products" in s:
                return _Res(mappings_val=[{"id": 1, "case_size": 60, "weight_g": 75.0}])
            if "insert into production_days" in s:
                if params["day"] in self.days:
                    return _Res(None)
                self.days.add(params["day"])
                self.n += 1
                return _Res(self.n)
            return _Res()

    conn = _OneProdConn()
    first = seed_production(conn, uuid4(), today=date(2027, 6, 20))
    second = seed_production(conn, uuid4(), today=date(2027, 6, 20))
    assert first["production_days"] == 14 and first["production_outputs"] == 14
    assert all(v == 0 for v in second.values())


# ---------- DB Integration tests (require DATABASE_URL) ----------


def test_stock_ledger_end_to_end_tenancy_and_roles(world, eng):
    cl, ha, hb = world["client"], world["h_a"], world["h_b"]
    tag = secrets.token_hex(4)

    # Create a production user in company A
    prod_email = f"prod-{tag}@test.local"
    created_unit = None
    with eng.begin() as c:
        create_user(c, prod_email, world["pw"], "production", world["a"])
        p1 = c.execute(
            text("""insert into products (company_id, sku, name, case_size, attrs, source_tag)
                    values (:cid, :sku, :name, 60, '{}', 'real') returning id"""),
            {"cid": world["a"], "sku": f"A3-S1-{tag}", "name": f"A3 Soap {tag}"},
        ).scalar()
        p_nocase = c.execute(
            text("""insert into products (company_id, sku, name, case_size, attrs, source_tag)
                    values (:cid, :sku, :name, NULL, '{}', 'real') returning id"""),
            {"cid": world["a"], "sku": f"A3-NC-{tag}", "name": f"A3 NoCase {tag}"},
        ).scalar()
        p_b = c.execute(
            text("""insert into products (company_id, sku, name, case_size, attrs, source_tag)
                    values (:cid, :sku, :name, 24, '{}', 'real') returning id"""),
            {"cid": world["b"], "sku": f"A3-B-{tag}", "name": f"B Soap {tag}"},
        ).scalar()
        unit_row = c.execute(
            text("select id, coalesce(upazila_id, id) from admin_units where is_base_unit limit 1")
        ).first()
        if unit_row is None:
            unit_row = c.execute(text("select id, coalesce(upazila_id, id) from admin_units limit 1")).first()
        if unit_row is None:
            created_unit = f"u-a3-{tag}"
            c.execute(
                text("""insert into admin_units (id, level, name, upazila_id, is_base_unit, stats, geom_tag, geom, centroid)
                        values (:id, 'union', 'Test Union', :id, true, '{}', 'simulated',
                                st_geomfromtext('MULTIPOLYGON(((91.8 24.8,91.9 24.8,91.9 24.9,91.8 24.9,91.8 24.8)))', 4326),
                                st_geomfromtext('POINT(91.87 24.9)', 4326))"""),
                {"id": created_unit},
            )
            unit_id, upazila_id = created_unit, created_unit
        else:
            unit_id, upazila_id = unit_row
        shop_a = c.execute(
            text("""insert into shops (company_id, source, ext_id, name, union_or_ward_id, upazila_id, h3,
                                       gps_imputed, attrs, source_tag, geom)
                    values (:cid, 'upload', :ext, 'Corner Shop', :u, :upz, '883c2b0001fffff',
                            false, '{}', 'real', st_setsrid(st_point(91.87, 24.9), 4326))
                    returning id"""),
            {"cid": world["a"], "ext": f"SH-{tag}", "u": unit_id, "upz": upazila_id},
        ).scalar()

        # Production day: 100 cartons of p1 on 2027-06-18 (dedicated date window far from other tests)
        pday = c.execute(
            text("""insert into production_days (company_id, day, manpower, note, source_tag)
                    values (:cid, '2027-06-18', 10, 'Test batch', 'real')
                    on conflict (company_id, day) do update set note = excluded.note
                    returning id"""),
            {"cid": world["a"]},
        ).scalar()
        c.execute(
            text("""insert into production_outputs (production_day_id, product_id, company_id, cartons, kg, source_tag)
                    values (:pd, :pid, :cid, 100, 450, 'real')"""),
            {"pd": pday, "pid": p1, "cid": world["a"]},
        )
        # Lifting: 50 cartons of p1 on 2027-06-19
        c.execute(
            text("""insert into liftings (company_id, day, product_id, cartons, amount, source_tag)
                    values (:cid, '2027-06-19', :pid, 50, 25000, 'real')"""),
            {"cid": world["a"], "pid": p1},
        )
        # Returns: 30 pcs of p1 (= 0.5 ctn) and 10 pcs of p_nocase (warning!)
        c.execute(
            text("""insert into returns (company_id, day, shop_id, product_id, qty, reason, entered_role, source_tag)
                    values (:cid, '2027-06-19', :sid, :p1, 30, 'damaged', 'dealer', 'real'),
                           (:cid, '2027-06-19', :sid, :p2, 10, 'no_demand', 'sr', 'real')"""),
            {"cid": world["a"], "sid": shop_a, "p1": p1, "p2": p_nocase},
        )

    try:
        login_p = cl.post("/auth/login", json={"email": prod_email, "password": world["pw"]})
        assert login_p.status_code == 200, login_p.text
        hp = {"Authorization": f"Bearer {login_p.json()['access_token']}"}

        # Management adds opening stock (20 ctn); production user adds damaged stock (5 ctn)
        r_open = cl.post(
            "/factory/stock/adjustments",
            headers=ha,
            json={"day": "2027-06-18", "product_id": p1, "kind": "opening", "cartons": 20, "note": "Opening"},
        )
        assert r_open.status_code == 201, r_open.text
        adj_open_id = r_open.json()["id"]

        r_dmg = cl.post(
            "/factory/stock/adjustments",
            headers=hp,
            json={"day": "2027-06-19", "product_id": p1, "kind": "damaged", "cartons": 5, "note": "Torn box"},
        )
        assert r_dmg.status_code == 201, r_dmg.text
        adj_dmg_id = r_dmg.json()["id"]

        # Production user can list adjustments but cannot open ledger or delete
        assert cl.get("/factory/stock/adjustments", headers=hp).status_code == 200
        assert cl.get("/factory/stock/ledger", headers=hp).status_code == 403
        assert cl.delete(f"/factory/stock/adjustments/{adj_dmg_id}", headers=hp).status_code == 403

        # Ledger arithmetic check: opening 20 + produced 100 + returned 0.5 - delivered 50 - damaged 5 = 65.5; rate 50%
        led = cl.get(
            f"/factory/stock/ledger?date_from=2027-06-18&date_to=2027-06-19&q={tag}",
            headers=ha,
        )
        assert led.status_code == 200, led.text
        data = led.json()
        by_id = {row["product_id"]: row for row in data["summary"]}
        assert by_id[p1]["opening"] == 20.0
        assert by_id[p1]["produced"] == 100.0
        assert by_id[p1]["delivered"] == 50.0
        assert by_id[p1]["damaged"] == 5.0
        assert by_id[p1]["returned"] == 0.5
        assert by_id[p1]["closing"] == 65.5
        assert by_id[p1]["delivery_rate_pct"] == 50.0
        assert by_id[p_nocase]["returned"] is None
        assert any(w["product_id"] == p_nocase for w in data["warnings"])

        # CSV export works
        csv_resp = cl.get(
            f"/factory/stock/ledger?date_from=2027-06-18&date_to=2027-06-19&q={tag}&format=csv",
            headers=ha,
        )
        assert csv_resp.status_code == 200
        assert "text/csv" in csv_resp.headers["content-type"]
        assert f"A3-S1-{tag}" in csv_resp.text

        # Tenancy: Company B cannot see Company A's rows, cannot post adjustment for Company A's product, cannot delete
        led_b = cl.get(f"/factory/stock/ledger?date_from=2027-06-18&date_to=2027-06-19&q={tag}", headers=hb)
        assert led_b.status_code == 200
        assert [r["product_id"] for r in led_b.json()["summary"]] == [p_b]
        assert cl.post(
            "/factory/stock/adjustments",
            headers=hb,
            json={"day": "2027-06-19", "product_id": p1, "kind": "damaged", "cartons": 1},
        ).status_code == 404
        assert cl.delete(f"/factory/stock/adjustments/{adj_open_id}", headers=hb).status_code == 404

        # Management deletes adjustment cleanly
        assert cl.delete(f"/factory/stock/adjustments/{adj_dmg_id}", headers=ha).status_code == 200
        assert cl.delete(f"/factory/stock/adjustments/{adj_dmg_id}", headers=ha).status_code == 404
    finally:
        if created_unit is not None:
            with eng.begin() as c:
                c.execute(text("delete from returns where shop_id = :sid"), {"sid": shop_a})
                c.execute(text("delete from shops where id = :sid"), {"sid": shop_a})
                c.execute(text("delete from admin_units where id = :uid"), {"uid": created_unit})


def test_factory_seeder_reproduces_srs_6_3_and_is_idempotent(world, eng):
    from app.routers import company as company_router
    from simulator.erp import factory as factory_seeder

    cl = world["client"]
    tag = secrets.token_hex(4)
    email = f"a3-seed-{tag}@test.local"
    as_of = date(2027, 6, 20)
    with eng.begin() as c:
        cid = c.execute(
            text("insert into companies (id, slug, name, profile) values (gen_random_uuid(), :s, :n, '{}') returning id"),
            {"s": f"a3-seed-{tag}", "n": f"A3 Seed {tag}"},
        ).scalar()
        create_user(c, email, world["pw"], "company_user", cid)
    try:
        r_login = cl.post("/auth/login", json={"email": email, "password": world["pw"]})
        assert r_login.status_code == 200, r_login.text
        h = {"Authorization": f"Bearer {r_login.json()['access_token']}"}

        with eng.begin() as c:
            first = factory_seeder.seed(c, cid, today=as_of)
            assert first.get("production_outputs", 0) >= 1
            assert first.get("liftings", 0) >= 1
            # Second run is completely idempotent (inserts nothing)
            second = factory_seeder.seed(c, cid, today=as_of)
            assert all(v == 0 for v in second.values())

        led = cl.get(
            "/factory/stock/ledger?date_from=2027-06-14&date_to=2027-06-20",
            headers=h,
        )
        assert led.status_code == 200, led.text
        rows = led.json()["summary"]
        srs_row = next((r for r in rows if r["sku"] == "SIM-SOAP-75"), None)
        assert srs_row is not None
        assert srs_row["produced"] == 100.0
        assert srs_row["delivered"] == 50.0
        assert srs_row["delivery_rate_pct"] == 50.0
        assert srs_row["source_tag"] == "simulated"
    finally:
        company_router.delete_company_data(cid)
        with eng.begin() as c:
            c.execute(text("delete from users where company_id = :cid"), {"cid": cid})
            c.execute(text("delete from companies where id = :cid"), {"cid": cid})
