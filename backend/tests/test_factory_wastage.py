"""A2: raw material consumption report (RPT-01), wastage report & trend (RPT-02), and high_wastage alert."""
import csv
import io
import json
import secrets
from datetime import date, datetime, timezone
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app import clock
from app.factory import production_router as pr_mod
from app.factory.wastage import (
    build_consumption_report,
    build_wastage_report,
    consumption_to_csv,
    day_wastage,
    resolve_wastage_threshold,
    trend_direction,
    wastage_to_csv,
)
from app.main import app as main_app
from app.security import Principal, current_user

CO_A = uuid4()
CO_B = uuid4()
FIXED_NOW = datetime(2026, 12, 20, 6, 0, tzinfo=timezone.utc)  # 12:00 Asia/Dhaka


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


# ---------- Unit tests: pure wastage & trend logic (no DB) ----------

def test_day_wastage_srs_examples():
    assert day_wastage(100, 70, 15.0) == {
        "input_kg": 100.0,
        "output_kg": 70.0,
        "wastage_kg": 30.0,
        "wastage_pct": 30.0,
        "high_wastage": True,
        "data_error": False,
    }
    assert day_wastage(200, 180, 15.0) == {
        "input_kg": 200.0,
        "output_kg": 180.0,
        "wastage_kg": 20.0,
        "wastage_pct": 10.0,
        "high_wastage": False,
        "data_error": False,
    }


def test_day_wastage_zero_input_and_data_error():
    # Zero input and zero output -> no % (no division by zero), not a data error
    assert day_wastage(0, 0, 15.0) == {
        "input_kg": 0.0,
        "output_kg": 0.0,
        "wastage_kg": 0.0,
        "wastage_pct": None,
        "high_wastage": False,
        "data_error": False,
    }
    # Output > input (both with input > 0 and input == 0) -> data error, NEVER negative wastage
    assert day_wastage(100, 120, 15.0) == {
        "input_kg": 100.0,
        "output_kg": 120.0,
        "wastage_kg": None,
        "wastage_pct": None,
        "high_wastage": False,
        "data_error": True,
    }
    assert day_wastage(0, 15, 15.0) == {
        "input_kg": 0.0,
        "output_kg": 15.0,
        "wastage_kg": None,
        "wastage_pct": None,
        "high_wastage": False,
        "data_error": True,
    }


def test_day_wastage_threshold_boundary():
    # Exactly 15.0% does NOT alert; 15.1% DOES alert
    at_boundary = day_wastage(100, 85, 15.0)
    assert at_boundary["wastage_kg"] == 15.0
    assert at_boundary["wastage_pct"] == 15.0
    assert at_boundary["high_wastage"] is False
    assert at_boundary["data_error"] is False

    above_boundary = day_wastage(1000, 849, 15.0)
    assert above_boundary["wastage_kg"] == 151.0
    assert above_boundary["wastage_pct"] == 15.1
    assert above_boundary["high_wastage"] is True
    assert above_boundary["data_error"] is False

    # Custom threshold
    assert day_wastage(100, 80, 20.0)["high_wastage"] is False
    assert day_wastage(100, 79, 20.0)["high_wastage"] is True


def test_day_wastage_rejects_negative_values():
    with pytest.raises(ValueError, match="negative"):
        day_wastage(-10, 5, 15.0)
    with pytest.raises(ValueError, match="negative"):
        day_wastage(10, -5, 15.0)
    with pytest.raises(ValueError, match="negative"):
        day_wastage(10, 5, -1.0)


@pytest.mark.parametrize("series,expected", [
    ([10.0, 12.5, 16.0, 20.0], "rising"),
    ([25.0, 20.0, 15.0, 10.0], "falling"),
    ([12.0, 12.0, 12.0, 12.0], "flat"),
    ([12.0, 12.02, 11.98, 12.01], "flat"),
    ([], "flat"),
    ([15.0], "flat"),
    ([None, 15.0, None], "flat"),
    ([10.0, None, 15.0, None, 22.0], "rising"),
    ([22.0, None, 15.0, 8.0], "falling"),
])
def test_trend_direction_fixed_series(series, expected):
    assert trend_direction(series) == expected


def test_resolve_wastage_threshold():
    assert resolve_wastage_threshold(None, 15.0, "estimated") == (15.0, "estimated")
    assert resolve_wastage_threshold({}, 15.0, "estimated") == (15.0, "estimated")
    assert resolve_wastage_threshold({"wastage_threshold_pct": 12.5}, 15.0, "estimated") == (12.5, "real")
    assert resolve_wastage_threshold({"wastage_threshold_pct": 0}, 15.0, "estimated") == (15.0, "estimated")
    assert resolve_wastage_threshold({"wastage_threshold_pct": "bad"}, 15.0, "estimated") == (15.0, "estimated")


def test_build_consumption_report_search_totals_and_csv():
    empty = build_consumption_report([])
    assert empty["rows"] == []
    assert empty["by_material"] == []
    assert empty["daily_totals"] == []
    assert empty["total_kg"] == 0.0
    assert empty["source_tag"] == "real"

    raw = [
        {"day": "2026-12-19", "raw_material_id": 2, "code": "RM-02", "name": "Caustic Soda", "unit": "kg", "kg": 40.0, "source_tag": "real"},
        {"day": date(2026, 12, 18), "raw_material_id": 1, "code": "RM-01", "name": "Palm Oil", "unit": "kg", "kg": 60.0, "source_tag": "simulated"},
        {"day": date(2026, 12, 19), "raw_material_id": 1, "code": "RM-01", "name": "Palm Oil", "unit": "kg", "kg": 80.0, "source_tag": "real"},
        {"day": date(2026, 12, 19), "raw_material_id": 3, "code": "=RM-03", "name": "+Additive", "unit": "kg", "kg": 10.0, "source_tag": "real"},
    ]
    rep = build_consumption_report(raw)
    assert rep["total_kg"] == 190.0
    assert rep["materials_count"] == 3
    assert rep["days_count"] == 2
    assert rep["source_tag"] == "simulated"
    assert [m["name"] for m in rep["by_material"]] == ["Palm Oil", "Caustic Soda", "+Additive"]
    assert rep["by_material"][0]["total_kg"] == 140.0
    assert rep["by_material"][0]["days"] == 2
    assert rep["by_material"][0]["source_tag"] == "simulated"
    assert rep["daily_totals"] == [
        {"day": "2026-12-18", "total_kg": 60.0, "materials_count": 1, "source_tag": "simulated"},
        {"day": "2026-12-19", "total_kg": 130.0, "materials_count": 3, "source_tag": "real"},
    ]

    # Search by material name or code (case-insensitive)
    by_name = build_consumption_report(raw, q="palm")
    assert len(by_name["rows"]) == 2 and by_name["total_kg"] == 140.0
    by_code = build_consumption_report(raw, q="rm-02")
    assert len(by_code["rows"]) == 1 and by_code["rows"][0]["name"] == "Caustic Soda"

    # CSV export includes BOM, headers, and formula protection
    csv_text = consumption_to_csv(rep)
    assert csv_text.startswith("\ufeff")
    parsed = list(csv.reader(io.StringIO(csv_text.lstrip("\ufeff"))))
    assert parsed[0] == ["Day", "Code", "Raw material", "Unit", "Consumed (kg)", "Source"]
    assert len(parsed) == 5
    # Formula-like cells prefixed with single quote
    formula_row = next(r for r in parsed[1:] if "Additive" in r[2])
    assert formula_row[1] == "'=RM-03" and formula_row[2] == "'+Additive"


def test_build_wastage_report_trend_flags_search_and_csv():
    empty = build_wastage_report([], 15.0)
    assert empty["rows"] == []
    assert empty["trend"] == "flat"
    assert empty["high_wastage_days"] == 0
    assert empty["data_error_days"] == 0
    assert empty["avg_wastage_pct"] is None

    # Intentionally unsorted input; chronological order is 16 -> 17 -> 18 -> 19
    raw = [
        {"day": date(2026, 12, 18), "input_kg": 100.0, "output_kg": 70.0, "source_tag": "real", "manpower": 18, "note": "Batch spill"},
        {"day": date(2026, 12, 16), "input_kg": 200.0, "output_kg": 180.0, "source_tag": "real", "manpower": 20, "note": "Normal shift"},
        {"day": date(2026, 12, 17), "input_kg": 100.0, "output_kg": 85.0, "source_tag": "simulated", "manpower": 19, "note": "Boundary"},
        {"day": date(2026, 12, 19), "input_kg": 100.0, "output_kg": 120.0, "source_tag": "real", "manpower": 17, "note": "Typo"},
    ]
    rep = build_wastage_report(raw, threshold_pct=15.0)
    assert [r["day"] for r in rep["rows"]] == ["2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19"]
    assert rep["trend"] == "rising"  # 10.0 -> 15.0 -> 30.0 (data error None skipped)
    assert rep["threshold_pct"] == 15.0
    assert rep["threshold_tag"] == "estimated"
    assert rep["high_wastage_days"] == 1
    assert rep["data_error_days"] == 1
    assert rep["source_tag"] == "simulated"
    assert rep["total_input_kg"] == 500.0
    assert rep["total_output_kg"] == 455.0
    assert rep["total_wastage_kg"] == 65.0  # 20 + 15 + 30; excludes data-error day
    assert rep["avg_wastage_pct"] == 18.33  # mean of (10.0, 15.0, 30.0)
    # Data error row never shows negative wastage
    err_row = rep["rows"][3]
    assert err_row["data_error"] is True and err_row["wastage_kg"] is None and err_row["wastage_pct"] is None

    # Search by status or note
    assert len(build_wastage_report(raw, 15.0, q="high")["rows"]) == 1
    assert len(build_wastage_report(raw, 15.0, q="error")["rows"]) == 1
    assert len(build_wastage_report(raw, 15.0, q="spill")["rows"]) == 1

    # CSV export
    csv_text = wastage_to_csv(rep)
    assert csv_text.startswith("\ufeff")
    parsed = list(csv.reader(io.StringIO(csv_text.lstrip("\ufeff"))))
    assert parsed[0] == ["Day", "Input (kg)", "Output (kg)", "Wastage (kg)", "Wastage (%)", "Status", "Source"]
    assert [r[5] for r in parsed[1:]] == ["OK", "OK", "High wastage", "Data error"]


# ---------- Unit tests: HTTP auth, roles, tenancy, 422, and alert hook (no DB) ----------

def test_wastage_and_consumption_endpoints_enforce_401_403_and_422():
    cl = TestClient(main_app)

    # 401 unauthenticated
    assert cl.get("/factory/production/consumption").status_code == 401
    assert cl.get("/factory/production/wastage").status_code == 401

    # 403 for non-management roles (including production, admin, dealer, sr)
    for role in ("admin", "production", "dealer", "sr"):
        p = _principal(role, sid=1 if role == "sr" else None, did=1 if role == "dealer" else None)
        main_app.dependency_overrides[current_user] = lambda p=p: p
        try:
            assert cl.get("/factory/production/consumption").status_code == 403
            assert cl.get("/factory/production/wastage").status_code == 403
        finally:
            main_app.dependency_overrides.clear()

    # 403 cross-tenant ?company_id=
    main_app.dependency_overrides[current_user] = lambda: _principal("company_user", cid=CO_A)
    try:
        assert cl.get("/factory/production/consumption", params={"company_id": str(CO_B)}).status_code == 403
        assert cl.get("/factory/production/wastage", params={"company_id": str(CO_B)}).status_code == 403

        # 422 bad query parameters
        assert cl.get("/factory/production/consumption", params={"date_from": "not-a-date"}).status_code == 422
        assert cl.get("/factory/production/consumption", params={"format": "xml"}).status_code == 422
        assert cl.get("/factory/production/consumption", params={"q": "x" * 101}).status_code == 422
        assert cl.get("/factory/production/wastage", params={"date_to": "tomorrow"}).status_code == 422
        assert cl.get("/factory/production/wastage", params={"format": "pdf"}).status_code == 422
    finally:
        main_app.dependency_overrides.clear()


def test_put_production_day_high_wastage_alert_hook_unit(monkeypatch):
    """Unit test of alert hook on PUT /factory/production/{day} without a live DB."""
    class _Res:
        def __init__(self, *, scalar_val=None, scalars_val=None, mappings_val=None, first_map=None):
            self._s = scalar_val
            self._ss = scalars_val or []
            self._m = mappings_val or []
            self._fm = first_map

        def scalar(self):
            return self._s

        def scalar_one(self):
            return self._s

        def scalars(self):
            return self._ss

        def mappings(self):
            class _M:
                def __init__(self, rows, first):
                    self._rows = rows
                    self._first = first

                def all(self):
                    return self._rows

                def first(self):
                    return self._first

            return _M(self._m, self._fm)

    class _FakeConn:
        def __init__(self):
            self.alerts: list[dict] = []
            self.next_alert_id = 1
            self.saved_inputs: list[dict] = []
            self.saved_outputs: list[dict] = []
            self.day_row: dict | None = None

        def execute(self, sql, params=None):
            s = " ".join(str(sql).lower().split())
            if "select id from raw_materials" in s:
                return _Res(scalars_val=[1])
            if "select id, case_size, weight_g from products" in s:
                return _Res(mappings_val=[{"id": 10, "case_size": 50, "weight_g": 100.0}])
            if "insert into production_days" in s:
                self.day_row = {"id": 99, "day": params["day"], "manpower": params["manpower"], "note": params["note"], "source_tag": "real"}
                return _Res(scalar_val=99)
            if "delete from production_inputs" in s:
                self.saved_inputs = []
                return _Res()
            if "delete from production_outputs" in s:
                self.saved_outputs = []
                return _Res()
            if "insert into production_inputs" in s:
                self.saved_inputs = list(params)
                return _Res()
            if "insert into production_outputs" in s:
                self.saved_outputs = list(params)
                return _Res()
            if "select profile from companies" in s:
                return _Res(scalar_val={})
            if "delete from alerts" in s:
                target_day = params["day_str"]
                self.alerts = [a for a in self.alerts if a["detail"].get("day") != target_day]
                return _Res()
            if "insert into alerts" in s:
                aid = self.next_alert_id
                self.next_alert_id += 1
                self.alerts.append({
                    "id": aid,
                    "company_id": params["cid"],
                    "day": params["day"],
                    "ts": params["ts"],
                    "kind": params["kind"],
                    "detail": json.loads(params["detail"]),
                    "source_tag": params["tag"],
                })
                return _Res(scalar_val=aid)
            if "from production_days where company_id" in s:
                return _Res(first_map=self.day_row)
            if "from production_inputs pi" in s:
                return _Res(mappings_val=[
                    {"raw_material_id": 1, "code": "RM-1", "name": "Palm Oil", "unit": "kg", "kg": r["kg"]}
                    for r in self.saved_inputs
                ])
            if "from production_outputs po" in s:
                return _Res(mappings_val=[
                    {"product_id": 10, "sku": "S1", "name": "Soap", "case_size": 50, "weight_g": 100.0, "attrs": {}, "cartons": r["cartons"], "kg": r["kg"]}
                    for r in self.saved_outputs
                ])
            if "from production_days d" in s:
                return _Res(mappings_val=[])
            return _Res()

        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

    fake = _FakeConn()
    monkeypatch.setattr(pr_mod, "get_engine", lambda: type("E", (), {"begin": lambda _: fake, "connect": lambda _: fake})())

    cl = TestClient(main_app)
    main_app.dependency_overrides[current_user] = lambda: _principal("production", cid=CO_A, slug="co-a")
    main_app.dependency_overrides[clock.now] = lambda: FIXED_NOW
    try:
        # 1. 100 -> 70 (30% > 15%): writes 1 high_wastage alert
        r1 = cl.put("/factory/production/2026-12-18", json={
            "manpower": 18,
            "inputs": [{"raw_material_id": 1, "kg": 100.0}],
            "outputs": [{"product_id": 10, "cartons": 14.0, "kg": 70.0}],
        })
        assert r1.status_code == 200, r1.text
        assert r1.json()["high_wastage"] is True
        assert len(fake.alerts) == 1
        assert fake.alerts[0]["kind"] == "high_wastage"
        assert fake.alerts[0]["day"] == date(2026, 12, 18)
        assert fake.alerts[0]["detail"]["pct"] == 30.0
        assert fake.alerts[0]["detail"]["day"] == "2026-12-18"

        # 2. Re-save same day at 15.1% (1000 -> 849): replaces prior alert (no duplicates!)
        r2 = cl.put("/factory/production/2026-12-18", json={
            "manpower": 18,
            "inputs": [{"raw_material_id": 1, "kg": 1000.0}],
            "outputs": [{"product_id": 10, "cartons": 100.0, "kg": 849.0}],
        })
        assert r2.status_code == 200
        assert len(fake.alerts) == 1 and fake.alerts[0]["detail"]["pct"] == 15.1

        # 3. Re-save at exact boundary 15.0% (100 -> 85): clears alert, writes none
        r3 = cl.put("/factory/production/2026-12-18", json={
            "manpower": 18,
            "inputs": [{"raw_material_id": 1, "kg": 100.0}],
            "outputs": [{"product_id": 10, "cartons": 17.0, "kg": 85.0}],
        })
        assert r3.status_code == 200
        assert r3.json()["high_wastage"] is False
        assert fake.alerts == []

        # 4. Save 200 -> 180 (10%): no alert
        r4 = cl.put("/factory/production/2026-12-19", json={
            "manpower": 20,
            "inputs": [{"raw_material_id": 1, "kg": 200.0}],
            "outputs": [{"product_id": 10, "cartons": 36.0, "kg": 180.0}],
        })
        assert r4.status_code == 200 and fake.alerts == []

        # 5. Save data error (100 -> 120): flagged data_error, NO high_wastage alert
        r5 = cl.put("/factory/production/2026-12-20", json={
            "manpower": 20,
            "inputs": [{"raw_material_id": 1, "kg": 100.0}],
            "outputs": [{"product_id": 10, "cartons": 24.0, "kg": 120.0}],
        })
        assert r5.status_code == 200
        assert r5.json()["data_error"] is True and r5.json()["wastage_kg"] is None
        assert fake.alerts == []
    finally:
        main_app.dependency_overrides.clear()


def test_consumption_and_wastage_endpoints_json_and_csv_unit(monkeypatch):
    """Unit test of GET /factory/production/consumption and /wastage JSON & CSV without a live DB."""
    class _Res:
        def __init__(self, *, scalar_val=None, mappings_val=None):
            self._s = scalar_val
            self._m = mappings_val or []

        def scalar(self):
            return self._s

        def mappings(self):
            return type("_M", (), {"all": lambda _: self._m})()

    class _FakeConn:
        def execute(self, sql, params=None):
            s = " ".join(str(sql).lower().split())
            if "select profile from companies" in s:
                return _Res(scalar_val={})
            if "from production_days d join production_inputs pi" in s:
                return _Res(mappings_val=[
                    {"day": date(2026, 12, 18), "raw_material_id": 1, "code": "RM-01", "name": "Palm Oil", "unit": "kg", "kg": 100.0, "tags": ["real"]},
                    {"day": date(2026, 12, 19), "raw_material_id": 2, "code": "RM-02", "name": "Caustic Soda", "unit": "kg", "kg": 200.0, "tags": ["simulated"]},
                ])
            if "from production_days d where d.company_id" in s:
                return _Res(mappings_val=[
                    {"day": date(2026, 12, 18), "manpower": 18, "note": None, "source_tag": "real", "input_kg": 100.0, "output_kg": 70.0},
                    {"day": date(2026, 12, 19), "manpower": 20, "note": None, "source_tag": "real", "input_kg": 200.0, "output_kg": 180.0},
                ])
            return _Res()

        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

    fake = _FakeConn()
    monkeypatch.setattr(pr_mod, "get_engine", lambda: type("E", (), {"connect": lambda _: fake})())

    cl = TestClient(main_app)
    main_app.dependency_overrides[current_user] = lambda: _principal("company_user", cid=CO_A, slug="co-a")
    main_app.dependency_overrides[clock.today] = lambda: date(2026, 12, 20)
    try:
        rc = cl.get("/factory/production/consumption")
        assert rc.status_code == 200, rc.text
        c_body = rc.json()
        assert c_body["date_from"] == "2026-12-07" and c_body["date_to"] == "2026-12-20"
        assert c_body["total_kg"] == 300.0 and c_body["source_tag"] == "simulated"

        rc_csv = cl.get("/factory/production/consumption", params={"format": "csv", "q": "palm"})
        assert rc_csv.status_code == 200
        assert "text/csv" in rc_csv.headers["content-type"]
        assert "Palm Oil" in rc_csv.text and "Caustic Soda" not in rc_csv.text

        rw = cl.get("/factory/production/wastage")
        assert rw.status_code == 200, rw.text
        w_body = rw.json()
        assert w_body["trend"] == "falling"  # 30% -> 10%
        assert w_body["high_wastage_days"] == 1
        assert w_body["threshold_pct"] == 15.0 and w_body["threshold_tag"] == "estimated"

        rw_csv = cl.get("/factory/production/wastage", params={"format": "csv"})
        assert rw_csv.status_code == 200
        assert "High wastage" in rw_csv.text and "OK" in rw_csv.text
    finally:
        main_app.dependency_overrides.clear()


# ---------- Integration tests (require DATABASE_URL) ----------

def test_consumption_wastage_reports_alerts_roles_and_tenancy(world, eng):
    cl, ha, hb, h_adm = world["client"], world["h_a"], world["h_b"], world["h_admin"]
    cid_a = world["a"]
    tag = secrets.token_hex(3)
    pw = secrets.token_urlsafe(12)

    prod_email = f"prod-a2-{tag}@test.local"
    r_u = cl.post(f"/admin/companies/{cid_a}/users", headers=h_adm,
                  json={"email": prod_email, "password": pw, "role": "production"})
    assert r_u.status_code == 201, r_u.text
    tok_p = cl.post("/auth/login", json={"identifier": prod_email, "password": pw}).json()["access_token"]
    hp = {"Authorization": f"Bearer {tok_p}"}

    with eng.begin() as c:
        rm1 = c.execute(
            text("insert into raw_materials (company_id, code, name, unit, source_tag) values (:cid, :code, :n, 'kg', 'real') returning id"),
            {"cid": cid_a, "code": f"PO-{tag}", "n": f"Palm Oil {tag}"},
        ).scalar()
        rm2 = c.execute(
            text("insert into raw_materials (company_id, code, name, unit, source_tag) values (:cid, :code, :n, 'kg', 'real') returning id"),
            {"cid": cid_a, "code": f"CS-{tag}", "n": f"Caustic Soda {tag}"},
        ).scalar()
        prod = c.execute(
            text("""insert into products (company_id, sku, name, case_size, weight_g, attrs, source_tag)
                    values (:cid, :sku, :n, 50, 100.0, '{}', 'real') returning id"""),
            {"cid": cid_a, "sku": f"SOAP-{tag}", "n": f"Bar Soap {tag}"},
        ).scalar()

    # Dedicated date window (2027-08-10..12) far from A1 (2026-12), A3 (2027-06), and Lane C (2028-05)
    # Day 1: 200 -> 180 (10%, OK — no alert)
    assert cl.put("/factory/production/2027-08-10", headers=hp, json={
        "manpower": 20,
        "inputs": [{"raw_material_id": rm1, "kg": 120.0}, {"raw_material_id": rm2, "kg": 80.0}],
        "outputs": [{"product_id": prod, "cartons": 36.0, "kg": 180.0}],
    }).status_code == 200

    # Day 2: 100 -> 85 (15.0%, exact threshold — no alert)
    assert cl.put("/factory/production/2027-08-11", headers=hp, json={
        "manpower": 18,
        "inputs": [{"raw_material_id": rm1, "kg": 100.0}],
        "outputs": [{"product_id": prod, "cartons": 17.0, "kg": 85.0}],
    }).status_code == 200

    # Day 3: 100 -> 70 (30%, > 15% — MUST create high_wastage alert)
    assert cl.put("/factory/production/2027-08-12", headers=hp, json={
        "manpower": 16,
        "inputs": [{"raw_material_id": rm1, "kg": 60.0}, {"raw_material_id": rm2, "kg": 40.0}],
        "outputs": [{"product_id": prod, "cartons": 14.0, "kg": 70.0}],
    }).status_code == 200

    # Re-saving Day 3 does NOT duplicate the alert
    assert cl.put("/factory/production/2027-08-12", headers=hp, json={
        "manpower": 16,
        "inputs": [{"raw_material_id": rm1, "kg": 60.0}, {"raw_material_id": rm2, "kg": 40.0}],
        "outputs": [{"product_id": prod, "cartons": 14.0, "kg": 70.0}],
    }).status_code == 200

    # Verify alerts: only Day 3 alerted for Company A, and 0 for Company B in this date window
    alerts_a = cl.get("/alerts", headers=ha, params={"kind": "high_wastage"}).json()["items"]
    day3_alerts = [a for a in alerts_a if a["detail"].get("day") == "2027-08-12"]
    assert len(day3_alerts) == 1
    assert day3_alerts[0]["detail"]["pct"] == 30.0
    assert all(a["detail"].get("day") not in ("2027-08-10", "2027-08-11") for a in alerts_a)
    alerts_b = cl.get("/alerts", headers=hb, params={"kind": "high_wastage"}).json()["items"]
    assert [a for a in alerts_b if a["detail"].get("day") in ("2027-08-10", "2027-08-11", "2027-08-12")] == []

    # Production role cannot access management reports (403)
    assert cl.get("/factory/production/consumption", headers=hp).status_code == 403
    assert cl.get("/factory/production/wastage", headers=hp).status_code == 403

    # RPT-01: consumption report + search + CSV + tenancy
    cons = cl.get("/factory/production/consumption", headers=ha,
                  params={"date_from": "2027-08-10", "date_to": "2027-08-12"}).json()
    assert cons["total_kg"] == 400.0
    assert cons["materials_count"] == 2 and cons["days_count"] == 3
    cons_q = cl.get("/factory/production/consumption", headers=ha,
                    params={"date_from": "2027-08-10", "date_to": "2027-08-12", "q": f"Caustic Soda {tag}"}).json()
    assert cons_q["total_kg"] == 120.0 and len(cons_q["rows"]) == 2
    cons_csv = cl.get("/factory/production/consumption", headers=ha,
                      params={"date_from": "2027-08-10", "date_to": "2027-08-12", "format": "csv"})
    assert cons_csv.status_code == 200 and "text/csv" in cons_csv.headers["content-type"]
    assert f"Palm Oil {tag}" in cons_csv.text
    assert cl.get("/factory/production/consumption", headers=hb,
                  params={"date_from": "2027-08-10", "date_to": "2027-08-12"}).json()["rows"] == []

    # RPT-02: wastage report + trend + CSV + tenancy
    wast = cl.get("/factory/production/wastage", headers=ha,
                  params={"date_from": "2027-08-10", "date_to": "2027-08-12"}).json()
    assert [r["day"] for r in wast["rows"]] == ["2027-08-10", "2027-08-11", "2027-08-12"]
    assert [r["wastage_pct"] for r in wast["rows"]] == [10.0, 15.0, 30.0]
    assert [r["high_wastage"] for r in wast["rows"]] == [False, False, True]
    assert wast["trend"] == "rising"
    assert wast["threshold_pct"] == 15.0 and wast["threshold_tag"] == "estimated"
    assert wast["high_wastage_days"] == 1 and wast["data_error_days"] == 0
    wast_csv = cl.get("/factory/production/wastage", headers=ha,
                      params={"date_from": "2027-08-10", "date_to": "2027-08-12", "format": "csv"})
    assert wast_csv.status_code == 200 and "High wastage" in wast_csv.text
    assert cl.get("/factory/production/wastage", headers=hb,
                  params={"date_from": "2027-08-10", "date_to": "2027-08-12"}).json()["rows"] == []
