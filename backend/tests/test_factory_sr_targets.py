"""A7: SR x product monthly targets, upload registration, and achievement report (FR-TGT-01)."""
import secrets
from datetime import date
from uuid import uuid4

import pandas as pd
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app import uploads
from app.factory.sr_targets import achievement_pct, build_achievement_report, parse_month
from app.jobs import run_pending
from app.main import app as main_app
from app.security import Principal, current_user


# ---------- Unit tests (no DB) ----------

def test_achievement_pct_handles_normal_zero_and_overachievement():
    assert achievement_pct(60, 100) == 60.0
    assert achievement_pct(125, 100) == 125.0
    assert achievement_pct(0, 100) == 0.0
    assert achievement_pct(60, 0) is None
    assert achievement_pct(0, 0) is None
    assert achievement_pct(10, -5) is None


@pytest.mark.parametrize("raw,expected", [
    ("2026-12", date(2026, 12, 1)),
    ("2026-12-15", date(2026, 12, 1)),
    (date(2027, 1, 20), date(2027, 1, 1)),
])
def test_parse_month_normalises_to_first_of_month(raw, expected):
    assert parse_month(raw) == expected


@pytest.mark.parametrize("bad", ["", "2026-13", "not-a-month", "12/2026"])
def test_parse_month_rejects_invalid(bad):
    with pytest.raises(ValueError):
        parse_month(bad)


def _sample_rows() -> pd.DataFrame:
    return pd.DataFrame([
        dict(sr_id=1, sr="Hasan", sr_phone="+8801711000001", market_id=10, market="Colony Bazar", region="Sylhet",
             sku="SKU-1", product="Fast Wash", target_qty=100.0, ordered_qty=60.0, delivered_qty=40.0, source_tag="real"),
        dict(sr_id=2, sr="Karim", sr_phone="+8801711000002", market_id=20, market="Zindabazar", region="Sylhet",
             sku="SKU-1", product="Fast Wash", target_qty=100.0, ordered_qty=80.0, delivered_qty=80.0, source_tag="simulated"),
        dict(sr_id=2, sr="Karim", sr_phone="+8801711000002", market_id=20, market="Zindabazar", region="Sylhet",
             sku="SKU-2", product="Soap", target_qty=0.0, ordered_qty=15.0, delivered_qty=10.0, source_tag="real"),
    ])


def test_achievement_report_groups_by_person_area_region_and_overall():
    df = _sample_rows()
    # Person grouping: ordered (60%) and delivered (40%) differ when deliveries lag; target 0 -> None
    cols, rows = build_achievement_report(df, "", "person")
    assert [c.key for c in cols] == ["sr", "sr_phone", "product", "target_qty", "ordered_qty", "ordered_pct", "delivered_qty", "delivered_pct"]
    hasan = next(r for r in rows if r["sr"] == "Hasan")
    assert hasan["target_qty"] == 100.0 and hasan["ordered_qty"] == 60.0 and hasan["ordered_pct"] == 60.0
    assert hasan["delivered_qty"] == 40.0 and hasan["delivered_pct"] == 40.0
    zero_t = next(r for r in rows if r["product"] == "Soap")
    assert zero_t["target_qty"] == 0.0 and zero_t["ordered_pct"] is None and zero_t["delivered_pct"] is None

    # Overall grouping: sums first, then computes pct (140/200 = 70%, 120/200 = 60%), weakest source_tag wins
    _, overall = build_achievement_report(df, "", "overall")
    fw = next(r for r in overall if r["product"] == "Fast Wash")
    assert fw["target_qty"] == 200.0 and fw["ordered_qty"] == 140.0 and fw["ordered_pct"] == 70.0
    assert fw["delivered_qty"] == 120.0 and fw["delivered_pct"] == 60.0 and fw["source_tag"] == "simulated"

    # Area and region groupings + search
    _, area = build_achievement_report(df, "Colony", "area")
    assert len(area) == 1 and area[0]["market"] == "Colony Bazar" and area[0]["ordered_pct"] == 60.0
    _, region = build_achievement_report(df, "Sylhet", "region")
    assert any(r["region"] == "Sylhet" and r["product"] == "Fast Wash" for r in region)

    # Empty input returns empty rows cleanly
    _, empty_rows = build_achievement_report(df.iloc[0:0], "", "overall")
    assert empty_rows == []


def test_sr_targets_upload_check_rejects_unknown_sr_and_product():
    assert "sr_targets" in uploads.TEMPLATES

    class _Res:
        def __init__(self, vals):
            self._vals = vals

        def scalars(self):
            return self._vals

    class _FakeConn:
        def execute(self, sql, params=None):
            s = str(sql)
            if "from salesmen" in s:
                return _Res(["SR-1"])
            if "from products" in s:
                return _Res(["P-1"])
            return _Res([])

    csv_bytes = (
        b"salesman_id,sku,month,target_qty\n"
        b"SR-1,P-1,2026-12,100\n"
        b"NOPE,P-1,2026-12,50\n"
        b"SR-1,NOPE,2026-12,50\n"
        b"SR-1,P-1,bad-date,50\n"
        b"SR-1,P-1,2026-12,-5\n"
    )
    df, rep = uploads.read_csv(csv_bytes, "sr_targets")
    clean = uploads.validate("sr_targets", df, rep, _FakeConn(), "00000000-0000-0000-0000-000000000001")
    checks = {i["check"] for i in rep.issues if i["severity"] == "error"}
    assert {"unknown_salesman", "unknown_product", "month", "negative"} <= checks
    assert len(clean) == 1 and clean.iloc[0]["month"] == date(2026, 12, 1)


def test_sr_targets_endpoints_enforce_auth_and_role():
    cl = TestClient(main_app)
    assert cl.get("/factory/sr-targets").status_code == 401
    assert cl.get("/factory/sr-targets/report").status_code == 401
    assert cl.put("/factory/sr-targets", json={"salesman_id": 1, "product_id": 1, "month": "2026-12", "target_qty": 10}).status_code == 401

    main_app.dependency_overrides[current_user] = lambda: Principal(
        user_id=uuid4(), email="sr@test.local", role="sr", company_id=uuid4(), company_slug="a"
    )
    try:
        assert cl.get("/factory/sr-targets").status_code == 403
        assert cl.get("/factory/sr-targets/report").status_code == 403
        assert cl.put("/factory/sr-targets", json={"salesman_id": 1, "product_id": 1, "month": "2026-12", "target_qty": 10}).status_code == 403
    finally:
        main_app.dependency_overrides.clear()


# ---------- Integration tests (require DATABASE_URL) ----------

def test_sr_targets_crud_upload_upsert_report_and_tenancy(world, eng):
    cl, ha, hb = world["client"], world["h_a"], world["h_b"]
    cid_a = world["a"]
    tag = secrets.token_hex(3)
    created_unit = None
    with eng.begin() as c:
        unit = c.execute(text("select id, coalesce(upazila_id, id) upazila_id from admin_units where is_base_unit limit 1")).first()
        if unit is None:
            created_unit = f"u-{tag}"
            c.execute(text("""insert into admin_units (id, level, name, upazila_id, is_base_unit, stats, geom_tag, geom, centroid)
                              values (:id, 'union', 'Test Union', :id, true, '{}', 'simulated',
                                      st_geomfromtext('MULTIPOLYGON(((91.8 24.8,91.9 24.8,91.9 24.9,91.8 24.9,91.8 24.8)))', 4326),
                                      st_geomfromtext('POINT(91.87 24.9)', 4326))"""), {"id": created_unit})
            uow_id, upz_id = created_unit, created_unit
        else:
            uow_id, upz_id = unit.id, unit.upazila_id
        sm_a = c.execute(text("""insert into salesmen (company_id, ext_id, name, phone, attrs, source_tag)
                                 values (:c, :e, 'Hasan', '+8801711999111', '{}', 'real') returning id"""),
                         {"c": cid_a, "e": f"SR-{tag}"}).scalar()
        pr_a = c.execute(text("""insert into products (company_id, sku, name, ptr, attrs, source_tag)
                                 values (:c, :s, 'Fast Wash', 50, '{}', 'real') returning id"""),
                         {"c": cid_a, "s": f"SKU-{tag}"}).scalar()
        sh_a = c.execute(text("""insert into shops (company_id, source, ext_id, name, union_or_ward_id, upazila_id, h3, gps_imputed, attrs, source_tag, geom)
                                 values (:c, 'upload', :e, 'Shop 1', :uow, :upz, '883c2b0001fffff', false, '{}', 'real', st_setsrid(st_point(91.87, 24.9), 4326)) returning id"""),
                         {"c": cid_a, "e": f"SH-{tag}", "uow": uow_id, "upz": upz_id}).scalar()
        mk_a = c.execute(text("insert into markets (company_id, name, source_tag) values (:c, 'Colony Bazar', 'real') returning id"),
                         {"c": cid_a}).scalar()
        c.execute(text("insert into sr_assignments (company_id, day, salesman_id, market_id, source_tag) values (:c, '2026-12-10', :s, :m, 'real')"),
                  {"c": cid_a, "s": sm_a, "m": mk_a})
        oid = c.execute(text("""insert into orders (company_id, order_no, salesman_id, shop_id, order_day, delivery_day, status, source_tag)
                                values (:c, :no, :s, :sh, '2026-12-10', '2026-12-11', 'part_delivered', 'real') returning id"""),
                        {"c": cid_a, "no": f"ORD-{tag}", "s": sm_a, "sh": sh_a}).scalar()
        c.execute(text("""insert into order_lines (company_id, order_id, product_id, qty, unit_price, delivered_qty, source_tag)
                          values (:c, :o, :p, 60, 50, 45, 'real')"""),
                  {"c": cid_a, "o": oid, "p": pr_a})

    try:
        # Validation error (422) on negative qty
        assert cl.put("/factory/sr-targets", headers=ha,
                      json={"salesman_id": sm_a, "product_id": pr_a, "month": "2026-12", "target_qty": -1}).status_code == 422

        # Set target 100 pcs for 2026-12 via form endpoint
        r = cl.put("/factory/sr-targets", headers=ha,
                   json={"salesman_id": sm_a, "product_id": pr_a, "month": "2026-12", "target_qty": 100})
        assert r.status_code == 200, r.text

        # Achievement report: 60 ordered / 100 target = 60%, 45 delivered = 45%
        rep = cl.get("/factory/sr-targets/report", headers=ha,
                     params={"date_from": "2026-12-01", "date_to": "2026-12-31", "group": "person"}).json()
        row = next(x for x in rep["rows"] if x["sr"] == "Hasan" and x["product"] == "Fast Wash")
        assert row["target_qty"] == 100.0 and row["ordered_qty"] == 60.0 and row["ordered_pct"] == 60.0
        assert row["delivered_qty"] == 45.0 and row["delivered_pct"] == 45.0

        # CSV export works
        csv_r = cl.get("/factory/sr-targets/report", headers=ha,
                       params={"date_from": "2026-12-01", "date_to": "2026-12-31", "group": "overall", "format": "csv"})
        assert csv_r.status_code == 200 and "Fast Wash" in csv_r.text

        # Company B cannot see A's targets (tenancy NFR-01)
        assert cl.get("/factory/sr-targets", headers=hb, params={"month": "2026-12"}).json()["items"] == []
        assert cl.put("/factory/sr-targets", headers=hb,
                      json={"salesman_id": sm_a, "product_id": pr_a, "month": "2026-12", "target_qty": 10}).status_code == 404

        # Upload same SR + product + month twice replaces target (100 -> 120)
        raw = f"salesman_id,sku,month,target_qty\nSR-{tag},SKU-{tag},2026-12,120\n".encode()
        up = cl.post("/uploads", headers=ha, data={"kind": "sr_targets"}, files={"file": ("sr_targets.csv", raw)}).json()
        assert up["status"] == "validated"
        assert cl.post(f"/uploads/{up['upload_id']}/confirm", headers=ha).status_code == 202
        assert run_pending() >= 1
        items = cl.get("/factory/sr-targets", headers=ha, params={"month": "2026-12"}).json()["items"]
        assert next(i for i in items if i["salesman_id"] == sm_a and i["product_id"] == pr_a)["target_qty"] == 120.0
    finally:
        if created_unit is not None:
            with eng.begin() as c:
                c.execute(text("delete from orders where id = :id"), {"id": oid})
                c.execute(text("delete from shops where id = :id"), {"id": sh_a})
                c.execute(text("delete from admin_units where id = :id"), {"id": created_unit})
