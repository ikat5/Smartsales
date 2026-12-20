"""A5: Excel (.xls/.xlsx) & raw-file import with header detection, value cleaning, and saved column mapping."""
import json
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app import uploads
from app.factory.excel_import import (
    apply_mapping,
    clean_code,
    clean_money,
    clean_weight,
    detect_header_row,
    extract_table,
    generate_sku,
    read_raw_grid,
    suggest_mapping,
    to_canonical_csv,
    validate_mapping,
)
from app.jobs import run_pending
from app.main import app as main_app
from app.security import Principal, current_user

FIX = Path(__file__).resolve().parent / "fixtures"


# ---------- Unit tests (no DB) ----------

@pytest.mark.parametrize("raw,expected", [
    ("Tk. 55.00", "55.00"),
    ("TK. 10.00", "10.00"),
    ("1,234", "1234"),
    ("Tk. 1,234.50", "1234.50"),
    ("৳ 85", "85"),
    ("  ", ""),
    ("", ""),
])
def test_clean_money_strips_currency_and_commas(raw, expected):
    assert clean_money(raw) == expected


@pytest.mark.parametrize("raw,exp_weight,exp_volume", [
    ("75 GM", "75", ""),
    ("18 gm", "18", ""),
    ("100g", "100", ""),
    ("1.5 KG", "1500", ""),
    ("170 ML", "", "170 ML"),
    ("250 ml", "", "250 ml"),
    ("50", "50", ""),
    ("", "", ""),
    ("   ", "", ""),
])
def test_clean_weight_extracts_grams_and_keeps_ml_as_text(raw, exp_weight, exp_volume):
    assert clean_weight(raw) == (exp_weight, exp_volume)


@pytest.mark.parametrize("raw,expected", [
    ("1501.0", "1501"),
    ("60.00", "60"),
    ("0227", "0227"),
    (" 0227 ", "0227"),
    ("SKU-01", "SKU-01"),
    ("", ""),
    ("  ", ""),
])
def test_clean_code_preserves_leading_zeros_and_strips_float_suffix(raw, expected):
    assert clean_code(raw) == expected


def test_generate_sku_is_stable_and_unique_within_file():
    s1 = generate_sku("Alpha Herbal Soap", "75 GM", set())
    s2 = generate_sku("  alpha  herbal soap ", "75 gm", set())
    assert s1 == s2 and s1.startswith("SKU-")
    seen: set[str] = set()
    first = generate_sku("Alpha Herbal Soap", "75 GM", seen)
    second = generate_sku("Alpha Herbal Soap", "75 GM", seen)
    third = generate_sku("Alpha Herbal Soap", "75 GM", seen)
    assert len({first, second, third}) == 3 and second.startswith(first)


@pytest.mark.parametrize("ext", ["xls", "xlsx"])
def test_header_row_detection_picks_right_row_in_both_layouts(ext):
    _, _, pl_grid = read_raw_grid((FIX / f"price_list_sample.{ext}").read_bytes(), f"price_list_sample.{ext}")
    assert detect_header_row(pl_grid, "products") == (2, True)

    _, _, of_grid = read_raw_grid((FIX / f"order_format_sample.{ext}").read_bytes(), f"order_format_sample.{ext}")
    assert detect_header_row(of_grid, "products") == (15, False)


def test_xls_and_xlsx_produce_identical_rows():
    for base in ("price_list_sample", "order_format_sample"):
        sh1, act1, g1 = read_raw_grid((FIX / f"{base}.xls").read_bytes(), f"{base}.xls")
        sh2, act2, g2 = read_raw_grid((FIX / f"{base}.xlsx").read_bytes(), f"{base}.xlsx")
        assert (sh1, act1) == (sh2, act2)
        h1, sub1 = detect_header_row(g1, "products")
        h2, sub2 = detect_header_row(g2, "products")
        assert (h1, sub1) == (h2, sub2)
        assert extract_table(g1, h1, sub1) == extract_table(g2, h2, sub2)


def test_price_list_fixture_cleans_and_validates_all_rows():
    raw = (FIX / "price_list_sample.xls").read_bytes()
    _, _, grid = read_raw_grid(raw, "price_list_sample.xls")
    h, sub = detect_header_row(grid, "products")
    headers, rows = extract_table(grid, h, sub)
    mapping = suggest_mapping(headers, "products")
    assert mapping["name"] == "NAME OF PRODUCTS"
    assert mapping["case_size"] == "PACK (PCS)"
    assert mapping["ptr"] == "TRADE PRICE (PCS)"
    assert mapping["mrp"] == "M.R.P (PER PCS)"
    assert mapping["weight_g"] == "WEIGHT (PCS)"
    # Omit sku to verify FR-DAT-04 auto-generation
    mapping.pop("sku", None)

    df, stats = apply_mapping(headers, rows, "products", mapping)
    assert len(df) == 5 and stats["generated_skus"] == 5
    assert df["sku"].nunique() == 4  # the fixture lists one product twice
    assert df["mrp"].tolist() == ["55.00", "10.00", "190.00", "1234", "55.00"]
    assert df["case_size"].tolist() == ["60", "144", "24", "12", "60"]
    assert df["ptr"].tolist() == ["48", "8.5", "160", "1100", "48"]
    assert df["weight_g"].tolist() == ["75", "18", "", "50", "75"]
    assert df["volume"].tolist() == ["", "", "170 ML", "", ""]

    csv_bytes = to_canonical_csv(df)
    parsed, rep = uploads.read_csv(csv_bytes, "products")
    clean = uploads.validate("products", parsed, rep, None, "00000000-0000-0000-0000-000000000001")
    assert rep.as_dict()["can_load"] and len(clean) == 4 and rep.as_dict()["rows_duplicate"] == 1


def test_order_format_unstacks_side_by_side_and_preserves_codes():
    raw = (FIX / "order_format_sample.xls").read_bytes()
    _, _, grid = read_raw_grid(raw, "order_format_sample.xls")
    h, sub = detect_header_row(grid, "products")
    headers, rows = extract_table(grid, h, sub)
    assert headers == ["SL", "Product Name", "WT", "Pack", "Ctn"]
    mapping = {"sku": "SL", "name": "Product Name", "weight_g": "WT", "case_size": "Pack"}
    df, _ = apply_mapping(headers, rows, "products", mapping)
    assert df["sku"].tolist() == ["0227", "0228", "1501"]
    assert df["weight_g"].tolist() == ["75", "18", ""]
    assert df["volume"].tolist() == ["", "", "170 ML"]


def test_mapping_validation_rejects_missing_required_and_unknown_source():
    headers = ["Product", "Price"]
    with pytest.raises(ValueError, match="name"):
        validate_mapping({"mrp": "Price"}, headers, "products")
    with pytest.raises(ValueError, match="Missing"):
        validate_mapping({"name": "Missing"}, headers, "products")
    # products allows sku to be omitted, but shops requires shop_id, name, lat, lon
    validate_mapping({"name": "Product"}, headers, "products")
    with pytest.raises(ValueError, match="shop_id"):
        validate_mapping({"name": "Product"}, headers, "shops")


def test_bad_file_or_empty_sheet_is_rejected():
    with pytest.raises(ValueError):
        read_raw_grid(b"not an xls file", "broken.xls")
    with pytest.raises(ValueError):
        read_raw_grid(b"", "empty.csv")


def test_factory_import_endpoints_enforce_auth_and_role():
    cl = TestClient(main_app)
    raw = (FIX / "price_list_sample.xls").read_bytes()
    assert cl.post("/factory/import/preview", data={"kind": "products"},
                   files={"file": ("p.xls", raw)}).status_code == 401
    assert cl.get("/factory/import/mappings").status_code == 401
    main_app.dependency_overrides[current_user] = lambda: Principal(
        user_id=uuid4(), email="sr@test.local", role="sr", company_id=uuid4(), company_slug="a"
    )
    try:
        assert cl.post("/factory/import/preview", data={"kind": "products"},
                       files={"file": ("p.xls", raw)}).status_code == 403
        assert cl.get("/factory/import/mappings").status_code == 403
    finally:
        main_app.dependency_overrides.clear()


# ---------- Integration tests (require DATABASE_URL) ----------

def test_excel_preview_import_saved_mapping_reuse_and_tenancy(world, eng):
    cl, ha, hb = world["client"], world["h_a"], world["h_b"]
    raw_xls = (FIX / "price_list_sample.xls").read_bytes()
    raw_xlsx = (FIX / "price_list_sample.xlsx").read_bytes()

    # 1. Preview auto-detects header row 2 + subheader and suggests mapping
    pv = cl.post("/factory/import/preview", headers=ha, data={"kind": "products"},
                 files={"file": ("price_list.xls", raw_xls)})
    assert pv.status_code == 200, pv.text
    pvd = pv.json()
    assert pvd["header_row"] == 2 and pvd["subheader_row"] is True
    assert pvd["suggested_mapping"]["name"] == "NAME OF PRODUCTS"
    assert pvd["saved_mapping"] is None

    # 2. Reject mapping missing required column (422)
    bad = cl.post("/factory/import", headers=ha,
                  data={"kind": "products", "mapping": json.dumps({"mrp": "M.R.P (PER PCS)"})},
                  files={"file": ("price_list.xls", raw_xls)})
    assert bad.status_code == 422

    # 3. Import with explicit mapping (omitting sku -> auto-generated) and save it
    mapping = {
        "name": "NAME OF PRODUCTS",
        "weight_g": "WEIGHT (PCS)",
        "case_size": "PACK (PCS)",
        "ptr": "TRADE PRICE (PCS)",
        "mrp": "M.R.P (PER PCS)",
    }
    imp = cl.post("/factory/import", headers=ha,
                  data={"kind": "products", "header_row": "2", "subheader_row": "true",
                        "mapping": json.dumps(mapping), "save_mapping": "true"},
                  files={"file": ("price_list.xls", raw_xls)})
    assert imp.status_code == 201, imp.text
    imp_data = imp.json()
    assert imp_data["status"] == "validated" and imp_data["report"]["rows_valid"] == 4

    # Confirm and load into DB; verify MRP, case_size, weight_g, and attrs.volume ("170 ML")
    conf = cl.post(f"/uploads/{imp_data['upload_id']}/confirm", headers=ha)
    assert conf.status_code == 202
    assert run_pending() >= 1
    with eng.connect() as c:
        rows = c.execute(text("""select sku, name, mrp, ptr, case_size, weight_g, attrs from products
                                 where company_id = :cid and name in ('Alpha Herbal Soap', 'Gamma Cooling Oil')
                                 order by name, sku"""), {"cid": world["a"]}).mappings().all()
    oil = next(r for r in rows if r["name"] == "Gamma Cooling Oil")
    assert float(oil["mrp"]) == 190.0 and float(oil["ptr"]) == 160.0 and oil["case_size"] == 24
    assert oil["weight_g"] is None and oil["attrs"].get("volume") == "170 ML"

    # 4. Company B does NOT see Company A's saved mapping (tenancy NFR-01)
    assert cl.get("/factory/import/mappings", headers=hb).json().get("products") is None
    assert cl.get("/factory/import/mappings", headers=ha).json()["products"]["mapping"] == mapping

    # 5. Second upload (.xlsx) reuses saved mapping automatically without passing `mapping`
    imp2 = cl.post("/uploads", headers=ha, data={"kind": "products"},
                   files={"file": ("price_list.xlsx", raw_xlsx)})
    assert imp2.status_code == 201, imp2.text
    assert imp2.json()["status"] == "validated" and imp2.json()["report"]["rows_valid"] == 4
