"""A1: raw materials, daily production entry, wastage math, upload kind, endpoints, and demo seeder."""
import io
import secrets
from datetime import date
from uuid import uuid4

import openpyxl
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app import uploads
from app.factory import excel_import
from app.factory.production import (
    compute_wastage,
    prefill_output_kg,
    resolve_output_lines,
    validate_input_ids,
    validate_production_day,
    validate_raw_material,
)
from app.jobs import run_pending
from app.main import app as main_app
from app.security import Principal, current_user
from simulator.erp import factory as factory_seed

CO_A = uuid4()
CO_B = uuid4()


def _principal(role: str, *, cid=CO_A, slug="co-a", sid=None, did=None) -> Principal:
    return Principal(
        user_id=uuid4(),
        email=f"{role}@test.local" if role in ("admin", "company_user", "production") else None,
        phone="+8801712345678" if role in ("dealer", "sr") else None,
        role=role,
        company_id=None if role == "admin" else cid,
        company_slug=None if role == "admin" else slug,
        salesman_id=sid,
        dealer_id=did,
    )


class _FakeConn:
    def __init__(self):
        self.calls = []

    def execute(self, sql, params=None):
        self.calls.append((str(sql), params))


# ---------- Unit tests: pure production logic (no DB) ----------

@pytest.mark.parametrize("cartons,case_size,weight_g,expected", [
    (10, 60, 75, 45.0),
    (2.5, 24, 125, 7.5),
    (1, 12, 33.33, 0.4),
    (0, 60, 75, 0.0),
    (10, 24, None, None),   # ml or unknown weight
    (10, None, 75, None),   # unknown case_size
    (0, 24, None, None),    # ml product with 0 cartons -> still unknown weight
    (10, 0, 75, None),
    (10, 60, 0, None),
])
def test_prefill_output_kg(cartons, case_size, weight_g, expected):
    assert prefill_output_kg(cartons, case_size, weight_g) == expected


def test_prefill_output_kg_rejects_negative_cartons():
    with pytest.raises(ValueError, match="negative"):
        prefill_output_kg(-1, 60, 75)


def test_compute_wastage_examples_and_zero_input():
    assert compute_wastage([100.0], [70.0]) == {
        "input_kg": 100.0,
        "output_kg": 70.0,
        "wastage_kg": 30.0,
        "wastage_pct": 30.0,
    }
    assert compute_wastage([120.0, 80.0], [100.0, 80.0, None]) == {
        "input_kg": 200.0,
        "output_kg": 180.0,
        "wastage_kg": 20.0,
        "wastage_pct": 10.0,
    }
    assert compute_wastage([], []) == {
        "input_kg": 0.0,
        "output_kg": 0.0,
        "wastage_kg": 0.0,
        "wastage_pct": None,
    }
    assert compute_wastage([0.0], [0.0])["wastage_pct"] is None


def test_validate_raw_material_defaults_and_rejects_invalid():
    assert validate_raw_material("  Palm Oil ", " RM-01 ", "") == ("Palm Oil", "RM-01", "kg")
    assert validate_raw_material("Caustic Soda", None, None) == ("Caustic Soda", None, "kg")
    assert validate_raw_material("Fragrance", "  ", " L ") == ("Fragrance", None, "L")
    with pytest.raises(ValueError, match="name"):
        validate_raw_material("   ")
    with pytest.raises(ValueError, match="name"):
        validate_raw_material("x" * 121)
    with pytest.raises(ValueError, match="code"):
        validate_raw_material("Palm Oil", "c" * 33)
    with pytest.raises(ValueError, match="unit"):
        validate_raw_material("Palm Oil", "RM1", "u" * 17)


def test_validate_production_day_rejects_negative_and_duplicates():
    validate_production_day(
        12,
        [{"raw_material_id": 1, "kg": 100.0}, {"raw_material_id": 2, "kg": 0.0}],
        [{"product_id": 10, "cartons": 5.0, "kg": 70.0}, {"product_id": 11, "cartons": 0.0, "kg": None}],
    )
    with pytest.raises(ValueError, match="manpower"):
        validate_production_day(-1, [], [])
    with pytest.raises(ValueError, match="kg"):
        validate_production_day(5, [{"raw_material_id": 1, "kg": -0.5}], [])
    with pytest.raises(ValueError, match="Duplicate raw material"):
        validate_production_day(5, [{"raw_material_id": 1, "kg": 10}, {"raw_material_id": 1, "kg": 20}], [])
    with pytest.raises(ValueError, match="cartons"):
        validate_production_day(5, [], [{"product_id": 10, "cartons": -2, "kg": 10}])
    with pytest.raises(ValueError, match="kg"):
        validate_production_day(5, [], [{"product_id": 10, "cartons": 2, "kg": -5}])
    with pytest.raises(ValueError, match="Duplicate product"):
        validate_production_day(5, [], [{"product_id": 10, "cartons": 2, "kg": 5}, {"product_id": 10, "cartons": 3, "kg": 8}])


def test_resolve_lines_prefills_and_rejects_unknown_ids():
    products = {
        1: {"id": 1, "case_size": 60, "weight_g": 75.0},
        2: {"id": 2, "case_size": 24, "weight_g": None},
    }
    resolved = resolve_output_lines(
        [
            {"product_id": 1, "cartons": 10, "kg": None},
            {"product_id": 2, "cartons": 5, "kg": None},
        ],
        products,
    )
    assert resolved == [
        {"product_id": 1, "cartons": 10.0, "kg": 45.0},
        {"product_id": 2, "cartons": 5.0, "kg": None},
    ]
    # Manual kg override is preserved
    manual = resolve_output_lines([{"product_id": 2, "cartons": 5, "kg": 25.0}], products)
    assert manual == [{"product_id": 2, "cartons": 5.0, "kg": 25.0}]

    with pytest.raises(ValueError, match="Unknown product"):
        resolve_output_lines([{"product_id": 999, "cartons": 1, "kg": 1.0}], products)
    assert validate_input_ids([{"raw_material_id": 1, "kg": 12.3456}], {1, 2}) == [
        {"raw_material_id": 1, "kg": 12.346}
    ]
    with pytest.raises(ValueError, match="Unknown raw material"):
        validate_input_ids([{"raw_material_id": 888, "kg": 10.0}], {1, 2})


# ---------- Unit tests: raw_materials upload kind (no DB) ----------

def test_raw_materials_upload_kind_csv_and_excel():
    assert "raw_materials" in uploads.TEMPLATES
    assert uploads.template_csv("raw_materials") == "name,code,unit\n"

    raw_csv = "name,code,unit\nPalm Oil,RM-001,\nCaustic Soda,RM-002,kg\nPalm Oil,RM-003,kg\n,RM-004,kg\n".encode("utf-8")
    df, rep = uploads.read_csv(raw_csv, "raw_materials")
    valid = uploads.validate("raw_materials", df, rep, None, str(CO_A))
    assert len(valid) == 2
    assert valid["unit"].tolist() == ["kg", "kg"]
    assert {i["check"] for i in rep.issues} >= {"duplicate", "blank"}

    conn = _FakeConn()
    res = uploads.load("raw_materials", valid, conn, str(CO_A))
    assert res == {"rows_written": 2}
    assert uploads.load("raw_materials", valid.iloc[0:0], conn, str(CO_A)) == {"rows_written": 0}
    sql, rows = conn.calls[-1]
    assert "insert into raw_materials" in sql.lower()
    assert "on conflict (company_id, name)" in sql.lower()
    assert rows[0]["cid"] == str(CO_A) and rows[0]["tag"] == "real"

    # Excel (.xlsx) import path works automatically via excel_import
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["Material Code", "Raw Material", "Unit"])
    ws.append(["0101", "Glycerine", ""])
    ws.append([102.0, "Coconut Oil", "kg"])
    buf = io.BytesIO()
    wb.save(buf)
    _, _, grid = excel_import.read_raw_grid(buf.getvalue(), "rm.xlsx")
    h, sub = excel_import.detect_header_row(grid, "raw_materials")
    headers, data_rows = excel_import.extract_table(grid, h, sub)
    mapping = excel_import.suggest_mapping(headers, "raw_materials")
    mapped_df, _ = excel_import.apply_mapping(headers, data_rows, "raw_materials", mapping)
    assert mapped_df["code"].tolist() == ["0101", "102"]
    assert mapped_df["name"].tolist() == ["Glycerine", "Coconut Oil"]


# ---------- Unit tests: HTTP auth, role, cross-tenant, demo read-only, 422 (no DB) ----------

def test_production_endpoints_enforce_401_403_demo_and_422():
    cl = TestClient(main_app)

    # 401 unauthenticated
    assert cl.get("/factory/raw-materials").status_code == 401
    assert cl.post("/factory/raw-materials", json={"name": "Palm Oil"}).status_code == 401
    assert cl.put("/factory/raw-materials/1", json={"name": "Palm Oil"}).status_code == 401
    assert cl.get("/factory/production/options").status_code == 401
    assert cl.get("/factory/production").status_code == 401
    assert cl.put("/factory/production/2026-12-20", json={"manpower": 10}).status_code == 401

    # 403 for admin, dealer, sr
    for role in ("admin", "dealer", "sr"):
        p = _principal(role, sid=1 if role == "sr" else None, did=1 if role == "dealer" else None)
        main_app.dependency_overrides[current_user] = lambda p=p: p
        try:
            assert cl.get("/factory/raw-materials").status_code == 403
            assert cl.post("/factory/raw-materials", json={"name": "Palm Oil"}).status_code == 403
            assert cl.get("/factory/production/options").status_code == 403
            assert cl.get("/factory/production").status_code == 403
            assert cl.put("/factory/production/2026-12-20", json={"manpower": 10}).status_code == 403
        finally:
            main_app.dependency_overrides.clear()

    # 403 cross-tenant ?company_id= for company_user and production
    for role in ("company_user", "production"):
        p = _principal(role, cid=CO_A)
        main_app.dependency_overrides[current_user] = lambda p=p: p
        try:
            assert cl.get("/factory/raw-materials", params={"company_id": str(CO_B)}).status_code == 403
            assert cl.get("/factory/production/options", params={"company_id": str(CO_B)}).status_code == 403
            assert cl.get("/factory/production", params={"company_id": str(CO_B)}).status_code == 403
            assert cl.put("/factory/production/2026-12-20", params={"company_id": str(CO_B)}, json={"manpower": 5}).status_code == 403
        finally:
            main_app.dependency_overrides.clear()

    # 403 demo company read-only on writes
    main_app.dependency_overrides[current_user] = lambda: _principal("production", cid=CO_A, slug="demo")
    try:
        assert cl.post("/factory/raw-materials", json={"name": "Palm Oil"}).status_code == 403
        assert cl.put("/factory/raw-materials/1", json={"name": "Palm Oil"}).status_code == 403
        assert cl.put("/factory/production/2026-12-20", json={"manpower": 5}).status_code == 403
    finally:
        main_app.dependency_overrides.clear()

    # 422 validation errors before DB
    main_app.dependency_overrides[current_user] = lambda: _principal("production", cid=CO_A, slug="co-a")
    try:
        assert cl.post("/factory/raw-materials", json={"name": "   "}).status_code == 422
        assert cl.put("/factory/production/2026-12-20", json={"manpower": -3}).status_code == 422
        assert cl.put(
            "/factory/production/2026-12-20",
            json={"manpower": 5, "inputs": [{"raw_material_id": 1, "kg": -10}], "outputs": []},
        ).status_code == 422
        assert cl.put(
            "/factory/production/2026-12-20",
            json={"manpower": 5, "inputs": [], "outputs": [{"product_id": 1, "cartons": -1}]},
        ).status_code == 422
        assert cl.put(
            "/factory/production/2026-12-20",
            json={
                "manpower": 5,
                "inputs": [{"raw_material_id": 1, "kg": 10}, {"raw_material_id": 1, "kg": 5}],
                "outputs": [],
            },
        ).status_code == 422
    finally:
        main_app.dependency_overrides.clear()


def test_seed_production_unit_is_idempotent_and_uses_default_clock():
    class _Res:
        def __init__(self, scalar_val=None, scalars_val=None, mappings_val=None):
            self._s = scalar_val
            self._ss = scalars_val or []
            self._m = mappings_val or []

        def scalar(self):
            return self._s

        def scalars(self):
            return self._ss

        def mappings(self):
            class _M:
                def __init__(self, rows):
                    self._rows = rows

                def all(self):
                    return self._rows

            return _M(self._m)

    class _SeedConn:
        def __init__(self):
            self.rm_by_name = {}
            self.days = set()
            self.next_id = 1
            self.inputs = []
            self.outputs = []

        def execute(self, sql, params=None):
            s = str(sql).lower()
            if "insert into raw_materials" in s:
                if params["name"] in self.rm_by_name:
                    return _Res(None)
                self.rm_by_name[params["name"]] = self.next_id
                self.next_id += 1
                return _Res(self.rm_by_name[params["name"]])
            if "select id from raw_materials" in s:
                return _Res(scalars_val=list(self.rm_by_name.values()))
            if "select id, case_size, weight_g from products" in s:
                return _Res(mappings_val=[
                    {"id": 1, "case_size": 60, "weight_g": 75.0},
                    {"id": 2, "case_size": 24, "weight_g": None},
                ])
            if "insert into production_days" in s:
                if params["day"] in self.days:
                    return _Res(None)
                self.days.add(params["day"])
                self.next_id += 1
                return _Res(self.next_id)
            if "insert into production_inputs" in s:
                self.inputs.extend(params)
                return _Res()
            if "insert into production_outputs" in s:
                self.outputs.extend(params)
                return _Res()
            return _Res()

    conn = _SeedConn()
    first = factory_seed.seed(conn, CO_A)
    second = factory_seed.seed(conn, CO_A)
    assert first["raw_materials"] == 12 and first["production_days"] == 14
    assert first["production_inputs"] > 0 and first["production_outputs"] > 0
    assert all(v == 0 for v in second.values())


# ---------- Integration tests (require DATABASE_URL) ----------

def test_raw_materials_crud_upload_100_plus_and_tenancy(world, eng):
    cl, ha, hb = world["client"], world["h_a"], world["h_b"]
    tag = secrets.token_hex(3)

    # Create & edit raw material
    r1 = cl.post("/factory/raw-materials", headers=ha, json={"name": f"Palm Oil {tag}", "code": "RM-01", "unit": "kg"})
    assert r1.status_code == 201, r1.text
    rm = r1.json()
    assert rm["name"] == f"Palm Oil {tag}" and rm["unit"] == "kg" and rm["source_tag"] == "real"

    # Duplicate name -> 409
    assert cl.post("/factory/raw-materials", headers=ha, json={"name": f"Palm Oil {tag}"}).status_code == 409

    # Edit raw material
    r_ed = cl.put(f"/factory/raw-materials/{rm['id']}", headers=ha, json={"name": f"Refined Palm {tag}", "code": "RM-01A", "unit": "kg"})
    assert r_ed.status_code == 200 and r_ed.json()["name"] == f"Refined Palm {tag}"

    # Company B cannot see or edit Company A's raw material (NFR-01)
    assert all(x["id"] != rm["id"] for x in cl.get("/factory/raw-materials", headers=hb).json())
    assert cl.put(f"/factory/raw-materials/{rm['id']}", headers=hb, json={"name": "Hijack"}).status_code == 404

    # Bulk CSV upload of 110 raw materials via /uploads + worker
    lines = ["name,code,unit"] + [f"Bulk Material {tag} {i:03d},BM-{i:03d},kg" for i in range(110)]
    up = cl.post("/uploads", headers=ha, data={"kind": "raw_materials"},
                 files={"file": ("raw_materials.csv", "\n".join(lines).encode("utf-8"))})
    assert up.status_code == 201, up.text
    assert up.json()["report"]["rows_valid"] == 110
    assert cl.post(f"/uploads/{up.json()['upload_id']}/confirm", headers=ha).status_code == 202
    assert run_pending() >= 1

    # Search works across 100+ items
    all_rm = cl.get("/factory/raw-materials", headers=ha).json()
    assert len(all_rm) >= 111
    found = cl.get("/factory/raw-materials", headers=ha, params={"q": f"Bulk Material {tag} 105"}).json()
    assert len(found) == 1 and found[0]["code"] == "BM-105"


def test_production_day_save_resave_prefill_roles_and_tenancy(world, eng):
    cl, ha, hb, h_adm = world["client"], world["h_a"], world["h_b"], world["h_admin"]
    cid_a, cid_b = world["a"], world["b"]
    tag = secrets.token_hex(3)
    pw = secrets.token_urlsafe(12)

    # Create a production-role user for Company A
    prod_email = f"prod-a1-{tag}@test.local"
    r_u = cl.post(f"/admin/companies/{cid_a}/users", headers=h_adm,
                  json={"email": prod_email, "password": pw, "role": "production"})
    assert r_u.status_code == 201, r_u.text
    tok_p = cl.post("/auth/login", json={"identifier": prod_email, "password": pw}).json()["access_token"]
    hp = {"Authorization": f"Bearer {tok_p}"}

    # Seed raw materials & products (including 105 products for 100+ picker test) with all NOT NULL columns
    with eng.begin() as c:
        rm_a1 = c.execute(
            text("insert into raw_materials (company_id, code, name, unit, source_tag) values (:cid, 'A1', :n, 'kg', 'real') returning id"),
            {"cid": cid_a, "n": f"Base Oil {tag}"},
        ).scalar()
        rm_a2 = c.execute(
            text("insert into raw_materials (company_id, code, name, unit, source_tag) values (:cid, 'A2', :n, 'kg', 'real') returning id"),
            {"cid": cid_a, "n": f"Additive {tag}"},
        ).scalar()
        rm_b = c.execute(
            text("insert into raw_materials (company_id, code, name, unit, source_tag) values (:cid, 'B1', :n, 'kg', 'real') returning id"),
            {"cid": cid_b, "n": f"Other RM {tag}"},
        ).scalar()
        prod_gram = c.execute(
            text("""insert into products (company_id, sku, name, case_size, weight_g, attrs, source_tag)
                    values (:cid, :sku, :n, 50, 100.0, '{}', 'real') returning id"""),
            {"cid": cid_a, "sku": f"PG-{tag}", "n": f"Herbal Soap {tag}"},
        ).scalar()
        prod_ml = c.execute(
            text("""insert into products (company_id, sku, name, case_size, weight_g, attrs, source_tag)
                    values (:cid, :sku, :n, 24, null, jsonb_build_object('volume', '170 ML'), 'real') returning id"""),
            {"cid": cid_a, "sku": f"PM-{tag}", "n": f"Cooling Oil {tag}"},
        ).scalar()
        prod_b = c.execute(
            text("""insert into products (company_id, sku, name, case_size, weight_g, attrs, source_tag)
                    values (:cid, :sku, :n, 24, 50.0, '{}', 'real') returning id"""),
            {"cid": cid_b, "sku": f"PB-{tag}", "n": f"Other Co Product {tag}"},
        ).scalar()
        extra_products = [
            {"cid": cid_a, "sku": f"BULK-{tag}-{i:03d}", "n": f"Catalog Item {tag} {i:03d}"}
            for i in range(105)
        ]
        c.execute(
            text("""insert into products (company_id, sku, name, case_size, weight_g, attrs, source_tag)
                    values (:cid, :sku, :n, 24, 50.0, '{}', 'real')"""),
            extra_products,
        )

    # Options endpoint works for production role and searches 100+ products
    opts = cl.get("/factory/production/options", headers=hp)
    assert opts.status_code == 200, opts.text
    assert len(opts.json()["products"]) >= 107
    filtered = cl.get("/factory/production/options", headers=hp, params={"q": f"Catalog Item {tag} 099"}).json()
    assert len(filtered["products"]) == 1 and filtered["products"][0]["sku"] == f"BULK-{tag}-099"

    # Cross-company or unknown raw_material_id / product_id rejected with 422
    day_str = "2026-12-18"
    assert cl.put(f"/factory/production/{day_str}", headers=hp, json={
        "manpower": 15,
        "inputs": [{"raw_material_id": rm_b, "kg": 50}],
        "outputs": [],
    }).status_code == 422
    assert cl.put(f"/factory/production/{day_str}", headers=hp, json={
        "manpower": 15,
        "inputs": [{"raw_material_id": rm_a1, "kg": 50}],
        "outputs": [{"product_id": prod_b, "cartons": 5, "kg": 10}],
    }).status_code == 422

    # Save day: 100 kg in (60 + 40), 70 kg out (10 cartons * 50 * 100g = 50 kg prefilled + 20 kg manual ml)
    save1 = cl.put(f"/factory/production/{day_str}", headers=hp, json={
        "manpower": 18,
        "note": "Shift A",
        "inputs": [
            {"raw_material_id": rm_a1, "kg": 60.0},
            {"raw_material_id": rm_a2, "kg": 40.0},
        ],
        "outputs": [
            {"product_id": prod_gram, "cartons": 10.0},          # server pre-fills 50.0 kg
            {"product_id": prod_ml, "cartons": 8.0, "kg": 20.0},  # manual kg for ml product
        ],
    })
    assert save1.status_code == 200, save1.text
    d1 = save1.json()
    assert d1["exists"] is True and d1["manpower"] == 18 and d1["source_tag"] == "real"
    assert d1["input_kg"] == 100.0 and d1["output_kg"] == 70.0
    assert d1["wastage_kg"] == 30.0 and d1["wastage_pct"] == 30.0

    # Re-save the same day replaces its lines (no duplicates)
    save2 = cl.put(f"/factory/production/{day_str}", headers=hp, json={
        "manpower": 20,
        "note": "Corrected",
        "inputs": [{"raw_material_id": rm_a1, "kg": 200.0}],
        "outputs": [{"product_id": prod_gram, "cartons": 36.0}],  # 36 * 50 * 100 / 1000 = 180 kg
    })
    assert save2.status_code == 200, save2.text
    d2 = save2.json()
    assert d2["input_kg"] == 200.0 and d2["output_kg"] == 180.0
    assert d2["wastage_kg"] == 20.0 and d2["wastage_pct"] == 10.0
    assert len(d2["inputs"]) == 1 and len(d2["outputs"]) == 1

    # Verify DB has exactly 1 production_days row, 1 input, 1 output (no duplicates)
    with eng.connect() as c:
        pd_id = c.execute(
            text("select id from production_days where company_id = :cid and day = :d"),
            {"cid": cid_a, "d": date(2026, 12, 18)},
        ).scalar()
        n_in = c.execute(text("select count(*) from production_inputs where production_day_id = :id"), {"id": pd_id}).scalar()
        n_out = c.execute(text("select count(*) from production_outputs where production_day_id = :id"), {"id": pd_id}).scalar()
    assert (n_in, n_out) == (1, 1)

    # Management role can read the saved day; Company B sees none of it (tenancy NFR-01)
    get_a = cl.get("/factory/production", headers=ha, params={"day": day_str}).json()
    assert get_a["exists"] is True and get_a["wastage_kg"] == 20.0
    get_b = cl.get("/factory/production", headers=hb, params={"day": day_str}).json()
    assert get_b["exists"] is False and get_b["inputs"] == [] and get_b["outputs"] == []


def test_production_demo_seeder_is_deterministic_and_idempotent(world, eng):
    cid = world["b"]
    tag = secrets.token_hex(3)
    with eng.begin() as c:
        c.execute(
            text("""insert into products (company_id, sku, name, case_size, weight_g, attrs, source_tag)
                    values (:cid, :s1, 'Seed Soap', 60, 75.0, '{}'::jsonb, 'simulated'),
                           (:cid, :s2, 'Seed Oil', 24, null, jsonb_build_object('volume', '170 ML'), 'simulated')"""),
            {"cid": cid, "s1": f"SS-{tag}", "s2": f"SO-{tag}"},
        )
        first = factory_seed.seed(c, cid, today=date(2026, 12, 20))
        second = factory_seed.seed(c, cid, today=date(2026, 12, 20))
        tags = set(c.execute(text("select distinct source_tag from production_days where company_id = :cid"), {"cid": cid}).scalars())
    assert first["raw_materials"] > 0 and first["production_days"] > 0
    assert first["production_inputs"] > 0 and first["production_outputs"] > 0
    assert all(v == 0 for v in second.values())
    assert tags == {"simulated"}
