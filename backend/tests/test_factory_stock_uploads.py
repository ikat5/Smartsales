"""A6: Company stock & delivery uploads (opening_stock, damaged_stock, company_delivery) and daily update window."""
from datetime import date, datetime, timedelta, timezone
import secrets
from uuid import uuid4

import pandas as pd
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app import uploads
from app.factory.excel_import import apply_mapping, detect_header_row, extract_table, read_raw_grid, suggest_mapping, to_canonical_csv
from app.jobs import run_pending
from app.main import app as main_app
from app.routers import company as company_router
from app.security import Principal, create_user, current_user

CID = "00000000-0000-0000-0000-000000000001"
STOCK_KINDS = ("opening_stock", "damaged_stock", "company_delivery")


class _FakeResult:
    def __init__(self, items):
        self._items = list(items)

    def scalars(self):
        return iter(self._items)


class FakeStockConn:
    """In-memory fake DB connection for pure check/load tests (no Postgres required)."""

    def __init__(self, *, skus=("P1", "P2"), dealers=("0227", "D02")):
        self.skus = list(skus)
        self.dealers = list(dealers)
        self.calls: list[tuple[str, object]] = []

    def execute(self, sql, params=None):
        s = str(sql)
        self.calls.append((s, params))
        low = " ".join(s.lower().split())
        if low.startswith("select sku from products"):
            return _FakeResult(self.skus)
        if low.startswith("select code from dealers"):
            return _FakeResult(self.dealers)
        return _FakeResult([])


def _principal(role: str, slug: str = "acme") -> Principal:
    return Principal(
        user_id=uuid4(),
        email=f"{role}@test.local",
        role=role,
        company_id=None if role == "admin" else uuid4(),
        company_slug=None if role == "admin" else slug,
        salesman_id=1 if role == "sr" else None,
        dealer_id=1 if role == "dealer" else None,
    )


def _freeze_company_clock(monkeypatch, instant: datetime) -> None:
    class _FrozenDateTime(datetime):
        @classmethod
        def now(cls, tz=None):
            return instant if tz is not None else instant.replace(tzinfo=None)

    monkeypatch.setattr(company_router, "datetime", _FrozenDateTime)


def _csv_bytes(header: str, rows: list[list[object]]) -> bytes:
    body = "\n".join(",".join(str(v) for v in row) for row in rows)
    return f"{header.rstrip()}\n{body}\n".encode("utf-8")


# ---------- Unit tests: registration, templates, check + load round trips (no DB) ----------


def test_new_upload_kinds_are_registered_and_served_as_templates():
    for kind in STOCK_KINDS:
        assert kind in uploads.TEMPLATES
        assert kind in uploads.CHECKS
        assert kind in uploads.LOADERS
        assert kind in company_router.UPDATE_ORDER
        assert company_router.UPDATE_ORDER.index("products") < company_router.UPDATE_ORDER.index(kind)

    cl = TestClient(main_app)
    tpl_resp = cl.get("/uploads/templates")
    assert tpl_resp.status_code == 200
    tpls = tpl_resp.json()["templates"]
    assert tpls["opening_stock"] == {"required": ["day", "sku", "cartons"], "optional": ["note"], "key": ["day", "sku"]}
    assert tpls["damaged_stock"] == {"required": ["day", "sku", "cartons"], "optional": ["note"], "key": ["day", "sku"]}
    assert tpls["company_delivery"] == {
        "required": ["day", "sku", "cartons"],
        "optional": ["dealer_code", "amount"],
        "key": ["day", "sku", "dealer_code"],
    }

    assert cl.get("/uploads/templates/opening_stock.csv").text == "day,sku,cartons,note\n"
    assert cl.get("/uploads/templates/damaged_stock.csv").text == "day,sku,cartons,note\n"
    assert cl.get("/uploads/templates/company_delivery.csv").text == "day,sku,cartons,dealer_code,amount\n"


@pytest.mark.parametrize("upload_kind,db_kind", [("opening_stock", "opening"), ("damaged_stock", "damaged")])
def test_stock_adjustment_template_download_fill_validate_load_round_trip(upload_kind, db_kind):
    cl = TestClient(main_app)
    header = cl.get(f"/uploads/templates/{upload_kind}.csv").text
    raw = _csv_bytes(header, [
        ["2026-03-01", "P1", "50", "Opening count"],
        ["2026-03-01", "P2", "0", ""],
        ["2026-03-02", "P1", "12.5", "ক্ষতিগ্রস্ত কার্টন"],
    ])
    conn = FakeStockConn(skus=["P1", "P2"])
    df, rep = uploads.read_csv(raw, upload_kind)
    clean = uploads.validate(upload_kind, df, rep, conn, CID)
    assert rep.as_dict()["can_load"] is True
    assert rep.as_dict()["rows_valid"] == 3
    assert rep.as_dict()["issues"] == []

    res = uploads.load(upload_kind, clean, conn, CID)
    assert res == {"rows_written": 3}

    # Idempotent delete before insert, both scoped to company_id and kind
    delete_sql, delete_rows = conn.calls[-2]
    insert_sql, insert_rows = conn.calls[-1]
    assert "delete from stock_adjustments" in delete_sql.lower()
    assert "insert into stock_adjustments" in insert_sql.lower()
    assert len(delete_rows) == 3 and len(insert_rows) == 3
    assert all(r["cid"] == CID and r["kind"] == db_kind and r["tag"] == "real" for r in insert_rows)
    assert insert_rows[0]["day"] == date(2026, 3, 1) and insert_rows[0]["cartons"] == 50.0
    assert insert_rows[1]["cartons"] == 0.0 and insert_rows[1]["note"] is None
    assert insert_rows[2]["cartons"] == 12.5 and insert_rows[2]["note"] == "ক্ষতিগ্রস্ত কার্টন"


def test_company_delivery_template_download_fill_validate_load_round_trip():
    cl = TestClient(main_app)
    header = cl.get("/uploads/templates/company_delivery.csv").text
    raw = _csv_bytes(header, [
        ["2026-03-01", "P1", "20", "", ""],              # blank dealer -> NULL dealer_id, blank amount -> NULL
        ["2026-03-01", "P1", "30", "0227", "15000.50"],  # same day+sku with dealer -> distinct key, leading zero kept
        ["2026-03-02", "P2", "40", "", "22000"],         # blank dealer with amount
    ])
    conn = FakeStockConn(skus=["P1", "P2"], dealers=["0227"])
    df, rep = uploads.read_csv(raw, "company_delivery")
    clean = uploads.validate("company_delivery", df, rep, conn, CID)
    assert rep.as_dict()["can_load"] is True
    assert rep.as_dict()["rows_valid"] == 3
    assert rep.as_dict()["issues"] == []

    res = uploads.load("company_delivery", clean, conn, CID)
    assert res == {"rows_written": 3}

    # Separate delete+insert pairs for NULL-dealer rows and matched-dealer rows
    sql_calls = [(sql.lower(), params) for sql, params in conn.calls[2:]]
    assert any("delete from liftings" in s and "dealer_id is null" in s for s, _ in sql_calls)
    assert any("insert into liftings" in s and "null" in s for s, _ in sql_calls)
    assert any("delete from liftings" in s and "d.code = :dealer_code" in s for s, _ in sql_calls)
    assert any("insert into liftings" in s and "d.id" in s for s, _ in sql_calls)

    null_insert = next(p for s, p in sql_calls if "insert into liftings" in s and "d.id" not in s)
    dealer_insert = next(p for s, p in sql_calls if "insert into liftings" in s and "d.id" in s)
    assert len(null_insert) == 2
    assert null_insert[0]["amount"] is None and null_insert[1]["amount"] == 22000.0
    assert len(dealer_insert) == 1
    assert dealer_insert[0]["dealer_code"] == "0227" and dealer_insert[0]["amount"] == 15000.5
    assert all(r["cid"] == CID and r["tag"] == "real" for r in null_insert + dealer_insert)


@pytest.mark.parametrize("kind", STOCK_KINDS)
def test_empty_dataframe_loads_zero_rows_without_sql(kind):
    conn = FakeStockConn()
    assert uploads.load(kind, pd.DataFrame(), conn, CID) == {"rows_written": 0}
    assert conn.calls == []


@pytest.mark.parametrize("kind", ["opening_stock", "damaged_stock"])
def test_stock_adjustment_validation_rejects_bad_rows(kind):
    raw = _csv_bytes("day,sku,cartons,note", [
        ["2026-03-01", "P1", "10", "good"],
        ["2026-03-01", "P1", "20", "dup"],          # duplicate (day, sku)
        ["2026-03-01", "NOPE", "5", "bad sku"],     # unknown SKU
        ["15/03/2026", "P1", "5", "bad date"],      # non-ISO date
        ["2026-02-30", "P1", "5", "invalid cal"],   # invalid calendar date
        ["2026-03-02", "P1", "-3", "neg"],          # negative cartons
        ["2026-03-03", "P1", "abc", "nan"],         # non-numeric cartons
        ["", "P1", "5", "blank day"],               # blank required field
    ])
    conn = FakeStockConn(skus=["P1"])
    df, rep = uploads.read_csv(raw, kind)
    clean = uploads.validate(kind, df, rep, conn, CID)
    checks = {i["check"] for i in rep.issues if i["severity"] == "error"}
    assert {"duplicate", "unknown_product", "date", "negative", "number", "blank"} <= checks
    assert len(clean) == 1
    assert clean.iloc[0]["note"] == "good"


def test_company_delivery_validation_checks_dealer_amount_date_and_duplicates():
    raw = _csv_bytes("day,sku,cartons,dealer_code,amount", [
        ["2026-03-01", "P1", "20", "", ""],              # valid (no dealer, no amount)
        ["2026-03-01", "P1", "25", "", ""],              # duplicate (day, sku, blank dealer)
        ["2026-03-01", "P1", "15", "0227", "8000"],      # valid (known dealer)
        ["2026-03-01", "P1", "10", "UNKNOWN", "5000"],   # unknown dealer
        ["2026-03-02", "NOPE", "10", "", ""],            # unknown SKU
        ["2026-03-02", "P1", "-5", "", ""],              # negative cartons
        ["2026-03-02", "P1", "5", "", "-100"],           # negative amount
        ["2026-03-02", "P1", "5", "", "notnum"],         # non-numeric amount
        ["03-02-2026", "P1", "5", "", ""],               # bad date format
    ])
    conn = FakeStockConn(skus=["P1"], dealers=["0227"])
    df, rep = uploads.read_csv(raw, "company_delivery")
    clean = uploads.validate("company_delivery", df, rep, conn, CID)
    checks = {i["check"] for i in rep.issues if i["severity"] == "error"}
    assert {"duplicate", "unknown_dealer", "unknown_product", "negative", "number", "date"} <= checks
    assert len(clean) == 2
    assert clean["dealer_code"].tolist() == ["", "0227"]


def test_excel_import_synonyms_and_cleaning_work_for_stock_and_delivery():
    import io
    import openpyxl

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["Delivery Date", "Product Code", "Delivered", "Dealer Code", "Total Amount"])
    ws.append([date(2026, 3, 1), "P1", "30", "0227", "Tk. 15,000.50"])
    ws.append([datetime(2026, 3, 2, 0, 0), "P2", "40", "", ""])
    buf = io.BytesIO()
    wb.save(buf)

    _, _, grid = read_raw_grid(buf.getvalue(), "deliveries.xlsx")
    h, sub = detect_header_row(grid, "company_delivery")
    headers, rows = extract_table(grid, h, sub)
    mapping = suggest_mapping(headers, "company_delivery")
    assert mapping == {
        "day": "Delivery Date",
        "sku": "Product Code",
        "cartons": "Delivered",
        "dealer_code": "Dealer Code",
        "amount": "Total Amount",
    }
    df, _ = apply_mapping(headers, rows, "company_delivery", mapping)
    assert df["day"].tolist() == ["2026-03-01", "2026-03-02"]
    assert df["dealer_code"].tolist() == ["0227", ""]
    assert df["amount"].tolist() == ["15000.50", ""]

    parsed, rep = uploads.read_csv(to_canonical_csv(df), "company_delivery")
    clean = uploads.validate("company_delivery", parsed, rep, FakeStockConn(skus=["P1", "P2"], dealers=["0227"]), CID)
    assert rep.as_dict()["can_load"] is True and len(clean) == 2


# ---------- Unit tests: 1-day vs 7-day update window (FR-DAT-03, no DB) ----------


def test_one_day_window_allows_consecutive_days_and_blocks_same_day(monkeypatch):
    d0 = datetime(2026, 3, 1, 9, 0, tzinfo=timezone.utc)
    profile = {"update_interval_days": 1, "last_update_at": d0.isoformat()}

    # d0 is 15:00 in Bangladesh. Same day (6 hours later): blocked until midnight
    midnight = datetime(2026, 3, 1, 18, 0, tzinfo=timezone.utc)
    _freeze_company_clock(monkeypatch, d0 + timedelta(hours=6))
    w_same = company_router.update_window(profile)
    assert w_same["interval_days"] == 1
    assert w_same["open"] is False
    assert w_same["seconds_left"] == 3 * 3600

    # Exact boundary: 1 second before midnight -> still closed
    _freeze_company_clock(monkeypatch, midnight - timedelta(seconds=1))
    w_edge = company_router.update_window(profile)
    assert w_edge["open"] is False and w_edge["seconds_left"] == 1

    # The next calendar day is open, although 24 hours have not passed
    _freeze_company_clock(monkeypatch, midnight)
    w_next = company_router.update_window(profile)
    assert w_next["open"] is True and w_next["seconds_left"] == 0

    # Also applies when last activity came from last_load timestamp
    _freeze_company_clock(monkeypatch, d0 + timedelta(hours=8))
    assert company_router.update_window({"update_interval_days": 1}, last_load=d0)["open"] is False
    _freeze_company_clock(monkeypatch, d0 + timedelta(days=1))
    assert company_router.update_window({"update_interval_days": 1}, last_load=d0)["open"] is True


def test_seven_day_window_blocks_second_day_and_opens_on_day_seven(monkeypatch):
    d0 = datetime(2026, 3, 1, 9, 0, tzinfo=timezone.utc)
    profile = {"update_interval_days": 7, "last_update_at": d0.isoformat()}

    # Day d + 1: blocked until midnight of day 7
    _freeze_company_clock(monkeypatch, d0 + timedelta(days=1))
    w_d1 = company_router.update_window(profile)
    assert w_d1["interval_days"] == 7
    assert w_d1["open"] is False
    assert w_d1["seconds_left"] == 6 * 86400 - 15 * 3600

    # Day d + 7: open
    _freeze_company_clock(monkeypatch, d0 + timedelta(days=7))
    w_d7 = company_router.update_window(profile)
    assert w_d7["open"] is True and w_d7["seconds_left"] == 0

    # Admin reopen overrides a closed 7-day window immediately
    _freeze_company_clock(monkeypatch, d0 + timedelta(hours=2))
    w_reopen = company_router.update_window({**profile, "reopened_at": (d0 + timedelta(hours=1)).isoformat()})
    assert w_reopen["open"] is True and w_reopen["seconds_left"] == 0


# ---------- Auth / role / validation boundary tests (TestClient, no DB) ----------


def test_stock_upload_endpoints_enforce_401_403_422():
    cl = TestClient(main_app)
    raw = b"day,sku,cartons,note\n2026-03-01,P1,10,\n"

    # 401 unauthenticated
    assert cl.post("/uploads", data={"kind": "opening_stock"}, files={"file": ("o.csv", raw)}).status_code == 401
    # 422 unknown kind
    assert cl.get("/uploads/templates/not_a_kind.csv").status_code == 422

    # 403 for non-management roles and read-only demo company
    for role, slug in [("admin", "acme"), ("production", "acme"), ("dealer", "acme"), ("sr", "acme"), ("company_user", "demo")]:
        main_app.dependency_overrides[current_user] = lambda r=role, s=slug: _principal(r, s)
        try:
            r = cl.post("/uploads", data={"kind": "opening_stock"}, files={"file": ("o.csv", raw)})
            assert r.status_code == 403, f"Expected 403 for {role}/{slug}, got {r.status_code}"
        finally:
            main_app.dependency_overrides.clear()

    # 422 unknown kind on POST /uploads for authorized company_user
    main_app.dependency_overrides[current_user] = lambda: _principal("company_user")
    try:
        r = cl.post("/uploads", data={"kind": "not_a_kind"}, files={"file": ("o.csv", raw)})
        assert r.status_code == 422
    finally:
        main_app.dependency_overrides.clear()


# ---------- DB Integration tests (require DATABASE_URL) ----------


def _make_company(eng, cl, pw: str, suffix: str) -> tuple[object, dict]:
    email = f"a6-{suffix}@test.local"
    with eng.begin() as c:
        cid = c.execute(
            text("insert into companies (id, slug, name, profile) values (gen_random_uuid(), :s, :n, '{}') returning id"),
            {"s": f"a6-{suffix}", "n": f"A6 {suffix}"},
        ).scalar()
        create_user(c, email, pw, "company_user", cid)
    r = cl.post("/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    return cid, {"Authorization": f"Bearer {r.json()['access_token']}"}


def _upload_and_load(cl, headers: dict, kind: str, raw: bytes) -> dict:
    up = cl.post("/uploads", headers=headers, data={"kind": kind}, files={"file": (f"{kind}.csv", raw, "text/csv")})
    assert up.status_code == 201, up.text
    body = up.json()
    assert body["status"] == "validated", body
    conf = cl.post(f"/uploads/{body['upload_id']}/confirm", headers=headers)
    assert conf.status_code == 202, conf.text
    assert run_pending() >= 1
    job = cl.get(f"/jobs/{conf.json()['job_id']}", headers=headers).json()
    assert job["status"] == "succeeded", job
    return body


def test_stock_uploads_end_to_end_idempotency_ledger_and_tenancy(world, eng):
    cl, pw = world["client"], world["pw"]
    tag = secrets.token_hex(4)
    cid_a, h_a = _make_company(eng, cl, pw, f"a-{tag}")
    cid_b, h_b = _make_company(eng, cl, pw, f"b-{tag}")
    try:
        with eng.begin() as c:
            p1 = c.execute(
                text("""insert into products (company_id, sku, name, case_size, attrs, source_tag)
                        values (:cid, 'SKU-1', 'Soap 75g', 60, '{}', 'real') returning id"""),
                {"cid": cid_a},
            ).scalar()
            p2 = c.execute(
                text("""insert into products (company_id, sku, name, case_size, attrs, source_tag)
                        values (:cid, 'SKU-2', 'Oil 170ml', 24, '{}', 'real') returning id"""),
                {"cid": cid_a},
            ).scalar()
            d1 = c.execute(
                text("""insert into dealers (company_id, code, name, area, source_tag)
                        values (:cid, '0227', 'Sylhet Traders', 'Sylhet', 'real') returning id"""),
                {"cid": cid_a},
            ).scalar()
            c.execute(
                text("""insert into products (company_id, sku, name, case_size, attrs, source_tag)
                        values (:cid, 'SKU-B', 'Other Soap', 60, '{}', 'real')"""),
                {"cid": cid_b},
            )

        # 1. Download each template, fill, upload, confirm, and load
        h_open = cl.get("/uploads/templates/opening_stock.csv").text
        h_dmg = cl.get("/uploads/templates/damaged_stock.csv").text
        h_del = cl.get("/uploads/templates/company_delivery.csv").text

        up_open = _upload_and_load(cl, h_a, "opening_stock", _csv_bytes(h_open, [
            ["2026-03-01", "SKU-1", "100", "Start of month"],
            ["2026-03-01", "SKU-2", "50", ""],
        ]))
        _upload_and_load(cl, h_a, "damaged_stock", _csv_bytes(h_dmg, [
            ["2026-03-02", "SKU-1", "5", "Rain damage"],
        ]))
        _upload_and_load(cl, h_a, "company_delivery", _csv_bytes(h_del, [
            ["2026-03-02", "SKU-1", "20", "", ""],             # NULL dealer_id (SRS 6.1)
            ["2026-03-02", "SKU-1", "15", "0227", "9000.00"],  # matched dealer_id
            ["2026-03-02", "SKU-2", "10", "", "4500"],         # NULL dealer_id with amount
        ]))

        # 2. Idempotent re-upload updates values without duplicating rows
        _upload_and_load(cl, h_a, "opening_stock", _csv_bytes(h_open, [
            ["2026-03-01", "SKU-1", "120", "Corrected opening"],
        ]))
        _upload_and_load(cl, h_a, "company_delivery", _csv_bytes(h_del, [
            ["2026-03-02", "SKU-1", "25", "", ""],
            ["2026-03-02", "SKU-1", "15", "0227", "9500.00"],
        ]))

        with eng.connect() as c:
            adj_rows = c.execute(
                text("""select product_id, kind, cartons, note, source_tag from stock_adjustments
                        where company_id = :cid order by product_id, kind"""),
                {"cid": cid_a},
            ).mappings().all()
            lift_rows = c.execute(
                text("""select product_id, dealer_id, cartons, amount, source_tag from liftings
                        where company_id = :cid order by product_id, dealer_id nulls first"""),
                {"cid": cid_a},
            ).mappings().all()

        assert [(r["product_id"], r["kind"], float(r["cartons"]), r["note"], r["source_tag"]) for r in adj_rows] == [
            (p1, "damaged", 5.0, "Rain damage", "real"),
            (p1, "opening", 120.0, "Corrected opening", "real"),
            (p2, "opening", 50.0, None, "real"),
        ]
        assert [(r["product_id"], r["dealer_id"], float(r["cartons"]),
                 None if r["amount"] is None else float(r["amount"]), r["source_tag"]) for r in lift_rows] == [
            (p1, None, 25.0, None, "real"),
            (p1, d1, 15.0, 9500.0, "real"),
            (p2, None, 10.0, 4500.0, "real"),
        ]

        # 3. Stock ledger reflects uploaded opening (120), delivered (25+15=40), damaged (5) -> closing 75
        led = cl.get("/factory/stock/ledger?date_from=2026-03-01&date_to=2026-03-02", headers=h_a)
        assert led.status_code == 200, led.text
        by_sku = {r["sku"]: r for r in led.json()["summary"]}
        assert by_sku["SKU-1"]["opening"] == 120.0
        assert by_sku["SKU-1"]["delivered"] == 40.0
        assert by_sku["SKU-1"]["damaged"] == 5.0
        assert by_sku["SKU-1"]["closing"] == 75.0
        assert by_sku["SKU-2"]["opening"] == 50.0 and by_sku["SKU-2"]["delivered"] == 10.0 and by_sku["SKU-2"]["closing"] == 40.0

        # 4. Tenancy (NFR-01): Company B cannot reference A's SKU/dealer, cannot view A's upload or ledger rows
        bad_b_sku = cl.post(
            "/uploads", headers=h_b, data={"kind": "opening_stock"},
            files={"file": ("o.csv", _csv_bytes(h_open, [["2026-03-01", "SKU-1", "10", ""]]))},
        )
        assert bad_b_sku.status_code == 201 and bad_b_sku.json()["status"] == "rejected"
        assert "unknown_product" in {i["check"] for i in bad_b_sku.json()["report"]["issues"]}

        bad_b_dealer = cl.post(
            "/uploads", headers=h_b, data={"kind": "company_delivery"},
            files={"file": ("d.csv", _csv_bytes(h_del, [["2026-03-02", "SKU-B", "10", "0227", ""]]))},
        )
        assert bad_b_dealer.status_code == 201 and bad_b_dealer.json()["status"] == "rejected"
        assert "unknown_dealer" in {i["check"] for i in bad_b_dealer.json()["report"]["issues"]}

        assert cl.get(f"/uploads/{up_open['upload_id']}", headers=h_b).status_code == 404
        assert cl.get("/factory/stock/adjustments", headers=h_b).json()["items"] == []
    finally:
        for cid_tmp in (cid_a, cid_b):
            company_router.delete_company_data(cid_tmp)
        with eng.begin() as c:
            c.execute(text("delete from users where company_id in (:a, :b)"), {"a": cid_a, "b": cid_b})
            c.execute(text("delete from companies where id in (:a, :b)"), {"a": cid_a, "b": cid_b})


def test_daily_update_consecutive_days_and_operational_entry_unrestricted(world, eng, monkeypatch):
    cl, ha_admin, pw = world["client"], world["h_admin"], world["pw"]
    tag = secrets.token_hex(4)
    cid, h = _make_company(eng, cl, pw, f"daily-{tag}")
    created_unit = None
    try:
        with eng.begin() as c:
            pid = c.execute(
                text("""insert into products (company_id, sku, name, ptr, case_size, attrs, source_tag)
                        values (:cid, 'D-SKU', 'Daily Soap', 50, 60, '{}', 'real') returning id"""),
                {"cid": cid},
            ).scalar()
            unit_row = c.execute(
                text("select id, coalesce(upazila_id, id) from admin_units where is_base_unit limit 1")
            ).first()
            if unit_row is None:
                unit_row = c.execute(text("select id, coalesce(upazila_id, id) from admin_units limit 1")).first()
            if unit_row is None:
                created_unit = f"u-a6-{tag}"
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
            c.execute(
                text("""insert into shops (company_id, source, ext_id, name, union_or_ward_id, upazila_id, h3,
                                           gps_imputed, attrs, source_tag, geom)
                        values (:cid, 'upload', 'D-SHOP', 'Daily Corner', :u, :upz, '883c2b0001fffff',
                                false, '{}', 'real', st_setsrid(st_point(91.87, 24.9), 4326))"""),
                {"cid": cid, "u": unit_id, "upz": upazila_id},
            )

        # Admin configures 1-day update interval
        w_cfg = cl.put(f"/admin/companies/{cid}/update-window", headers=ha_admin, json={"interval_days": 1, "reopen": True})
        assert w_cfg.status_code == 200 and w_cfg.json()["interval_days"] == 1 and w_cfg.json()["open"] is True

        # Day 1 daily sales upload via /company/weekly-update (Sunday 2026-03-01)
        up1 = cl.post(
            "/uploads", headers=h, data={"kind": "sales"},
            files={"file": ("day1.csv", _csv_bytes("date,shop_id,sku,qty", [["2026-03-01", "D-SHOP", "D-SKU", "10"]]))},
        )
        assert up1.status_code == 201 and up1.json()["status"] == "validated", up1.text
        r1 = cl.post("/company/weekly-update", headers=h, json={"upload_ids": [up1.json()["upload_id"]]})
        assert r1.status_code == 202, r1.text
        assert r1.json()["window"]["open"] is False
        assert run_pending() >= 1

        # Same day: second weekly-update is blocked (409)
        up_dup = cl.post(
            "/uploads", headers=h, data={"kind": "sales"},
            files={"file": ("day1b.csv", _csv_bytes("date,shop_id,sku,qty", [["2026-03-01", "D-SHOP", "D-SKU", "5"]]))},
        )
        assert up_dup.status_code == 201
        assert cl.post("/company/weekly-update", headers=h, json={"upload_ids": [up_dup.json()["upload_id"]]}).status_code == 409

        # Advance 25 hours (next day): with interval_days = 1, day 2 daily sales upload succeeds (Monday 2026-03-02)
        next_day = datetime.now(timezone.utc) + timedelta(hours=25)
        _freeze_company_clock(monkeypatch, next_day)
        assert cl.get("/company/sales-history", headers=h).json()["window"]["open"] is True

        up2 = cl.post(
            "/uploads", headers=h, data={"kind": "sales"},
            files={"file": ("day2.csv", _csv_bytes("date,shop_id,sku,qty", [["2026-03-02", "D-SHOP", "D-SKU", "15"]]))},
        )
        assert up2.status_code == 201 and up2.json()["status"] == "validated", up2.text
        r2 = cl.post("/company/weekly-update", headers=h, json={"upload_ids": [up2.json()["upload_id"]]})
        assert r2.status_code == 202, r2.text
        assert run_pending() >= 1

        with eng.connect() as c:
            sales_rows = c.execute(
                text("select week_start, qty from sales_weekly where company_id = :cid order by week_start"),
                {"cid": cid},
            ).all()
        assert [(r.week_start, float(r.qty)) for r in sales_rows] == [
            (date(2026, 2, 23), 10.0),
            (date(2026, 3, 2), 15.0),
        ]

        # Switch to 7-day window and advance another 25 hours: still blocked (409)
        w7 = cl.put(f"/admin/companies/{cid}/update-window", headers=ha_admin, json={"interval_days": 7, "reopen": False})
        assert w7.status_code == 200 and w7.json()["interval_days"] == 7 and w7.json()["open"] is False
        _freeze_company_clock(monkeypatch, next_day + timedelta(hours=25))
        up3 = cl.post(
            "/uploads", headers=h, data={"kind": "sales"},
            files={"file": ("day3.csv", _csv_bytes("date,shop_id,sku,qty", [["2026-03-03", "D-SHOP", "D-SKU", "8"]]))},
        )
        assert cl.post("/company/weekly-update", headers=h, json={"upload_ids": [up3.json()["upload_id"]]}).status_code == 409

        # Operational entry (direct stock adjustment — same unrestricted pattern as production/lifting/orders)
        # MUST NOT be blocked even while the data-update window is closed
        adj = cl.post(
            "/factory/stock/adjustments", headers=h,
            json={"day": "2026-03-03", "product_id": pid, "kind": "damaged", "cartons": 3, "note": "Unrestricted entry"},
        )
        assert adj.status_code == 201, adj.text
        assert adj.json()["cartons"] == 3.0
    finally:
        company_router.delete_company_data(cid)
        with eng.begin() as c:
            c.execute(text("delete from users where company_id = :cid"), {"cid": cid})
            c.execute(text("delete from companies where id = :cid"), {"cid": cid})
            if created_unit is not None:
                c.execute(text("delete from admin_units where id = :uid"), {"uid": created_unit})
