"""A4: Company stock run-out risk (days of cover) and monthly holding cost (FR-STK-05, RPT-03)."""
import csv
import io
import secrets
from datetime import date
from decimal import Decimal
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.factory.stock_ledger import compute_ledger, ledger_to_csv
from app.factory.stock_risk import (
    DEFAULT_LEAD_DAYS,
    HOLDING_COST_KEYS,
    days_of_cover,
    enrich_ledger_risk,
    lifted_in_window,
    monthly_holding_cost,
    sum_holding_pct,
)
from app.main import app as main_app
from app.security import Principal, current_user

# ---------- Pure unit tests (no DB) ----------


def test_days_of_cover_fixed_numbers_and_no_recent_lifting():
    # 280 cartons lifted over 28 days => 10.0 cartons/day; closing 70 => 7.0 days (ok at lead_days=4.0)
    ok = days_of_cover(closing_cartons=70.0, lifted_28d_cartons=280.0, lead_days=4.0)
    assert ok == {
        "avg_daily_lifted": 10.0,
        "days_of_cover": 7.0,
        "cover_status": "ok",
        "runout_risk": False,
    }

    # Closing 35 cartons at 10.0/day => 3.5 days < 4.0 lead days => at_risk
    risk = days_of_cover(closing_cartons=35.0, lifted_28d_cartons=280.0, lead_days=4.0)
    assert risk == {
        "avg_daily_lifted": 10.0,
        "days_of_cover": 3.5,
        "cover_status": "at_risk",
        "runout_risk": True,
    }

    # Zero or negative closing stock with recent lifting clamps to 0.0 days (at_risk)
    zero_close = days_of_cover(closing_cartons=0.0, lifted_28d_cartons=28.0, lead_days=4.0)
    assert zero_close["days_of_cover"] == 0.0
    assert zero_close["cover_status"] == "at_risk"
    assert zero_close["runout_risk"] is True

    neg_close = days_of_cover(closing_cartons=-5.0, lifted_28d_cartons=28.0, lead_days=4.0)
    assert neg_close["days_of_cover"] == 0.0
    assert neg_close["runout_risk"] is True

    # No lifting in 28 days -> 'no_recent_lifting', never infinity or ZeroDivisionError
    no_lift = days_of_cover(closing_cartons=50.0, lifted_28d_cartons=0.0, lead_days=4.0)
    assert no_lift == {
        "avg_daily_lifted": 0.0,
        "days_of_cover": None,
        "cover_status": "no_recent_lifting",
        "runout_risk": False,
    }

    neg_lift = days_of_cover(closing_cartons=50.0, lifted_28d_cartons=-10.0, lead_days=4.0)
    assert neg_lift == no_lift


def test_days_of_cover_lead_time_exact_boundary():
    # Exact boundary: doc == lead_days (4.0 == 4.0) is NOT at risk
    at_boundary = days_of_cover(closing_cartons=40.0, lifted_28d_cartons=280.0, lead_days=4.0)
    assert at_boundary["days_of_cover"] == 4.0
    assert at_boundary["cover_status"] == "ok"
    assert at_boundary["runout_risk"] is False

    # Just below boundary: doc == 3.9 < 4.0 IS at risk
    below = days_of_cover(closing_cartons=39.0, lifted_28d_cartons=280.0, lead_days=4.0)
    assert below["days_of_cover"] == 3.9
    assert below["cover_status"] == "at_risk"
    assert below["runout_risk"] is True


def test_monthly_holding_cost_fixed_numbers_and_missing_inputs():
    # Fixed numbers using existing holding_pct_year = 23.5% (13.5 + 6 + 4)
    # 100 cartons * (40 BDT/pc * 60 pcs/ctn = 2,400 BDT/ctn) = 240,000 BDT stock value
    # 240,000 * 0.235 / 12 = 4,700.00 BDT/month
    assert monthly_holding_cost(100.0, 40.0, 60, 23.5) == 4700.0

    # Zero or negative closing stock with valid cost & case_size -> 0.0
    assert monthly_holding_cost(0.0, 40.0, 60, 23.5) == 0.0
    assert monthly_holding_cost(-3.0, 40.0, 60, 23.5) == 0.0

    # Missing unit_cost or invalid case_size -> None (never silently 0!)
    assert monthly_holding_cost(100.0, None, 60, 23.5) is None
    assert monthly_holding_cost(100.0, 40.0, None, 23.5) is None
    assert monthly_holding_cost(100.0, 40.0, 0, 23.5) is None
    assert monthly_holding_cost(100.0, 40.0, -24, 23.5) is None
    assert monthly_holding_cost(100.0, -5.0, 60, 23.5) is None


def test_sum_holding_pct_uses_company_override_and_fallback():
    fallback = {
        "finance.sme_loan_rate_pct": {"value": 13.5},
        "inventory.storage_pct_year": {"value": 6.0},
        "inventory.shrinkage_pct_year": {"value": 4.0},
    }
    assert sum_holding_pct({}, fallback) == 23.5

    # Company override on storage replaces fallback
    override = {"inventory.storage_pct_year": {"value": 8.5}}
    assert sum_holding_pct(override, fallback) == 26.0

    # Range midpoint used when value is None
    range_item = {"inventory.shrinkage_pct_year": {"value": None, "value_min": 3.0, "value_max": 5.0}}
    assert sum_holding_pct(range_item, fallback) == 23.5

    # Missing key raises KeyError rather than silently dropping a component
    with pytest.raises(KeyError):
        sum_holding_pct({}, {"finance.sme_loan_rate_pct": {"value": 13.5}})

    # Missing value and range raises ValueError
    with pytest.raises(ValueError):
        sum_holding_pct({"inventory.storage_pct_year": {"value": None}}, fallback)


def test_lifted_in_window_exact_28_day_span():
    as_of = date(2026, 12, 28)
    # 28-day window inclusive: 2026-12-01 (as_of - 27 days) .. 2026-12-28 (as_of)
    movements = [
        {"day": date(2026, 11, 30), "product_id": 1, "kind": "sold", "qty": 999.0},  # 29th day back -> excluded
        {"day": date(2026, 12, 1), "product_id": 1, "kind": "sold", "qty": 10.0},    # exact start -> included
        {"day": date(2026, 12, 28), "product_id": 1, "kind": "sold", "qty": 18.0},   # exact end -> included
        {"day": date(2026, 12, 29), "product_id": 1, "kind": "sold", "qty": 500.0},  # after end -> excluded
        {"day": date(2026, 12, 15), "product_id": 1, "kind": "produced", "qty": 200.0},
        {"day": date(2026, 12, 15), "product_id": 1, "kind": "damaged", "qty": 5.0},
        {"day": "2026-12-20", "product_id": 2, "kind": "sold", "qty": 14.0},
    ]
    lifted = lifted_in_window(movements, as_of)
    assert lifted == {1: 28.0, 2: 14.0}


def test_enrich_ledger_risk_and_csv_columns():
    products = [
        {"id": 1, "sku": "P-RISK", "name": "Risk Soap", "case_size": 60, "cogs": Decimal("40.00"), "ptr": Decimal("55.00"), "source_tag": "real"},
        {"id": 2, "sku": "P-PTR", "name": "PTR Oil", "case_size": 24, "cogs": None, "ptr": Decimal("100.00"), "source_tag": "real"},
        {"id": 3, "sku": "P-NOCOST", "name": "No Cost Balm", "case_size": None, "cogs": None, "ptr": None, "source_tag": "real"},
    ]
    movements = [
        {"day": date(2026, 12, 1), "product_id": 1, "kind": "opening", "qty": 300.0, "source_tag": "real"},
        {"day": date(2026, 12, 10), "product_id": 1, "kind": "sold", "qty": 280.0, "source_tag": "real"},
        {"day": date(2026, 12, 1), "product_id": 2, "kind": "opening", "qty": 10.0, "source_tag": "real"},
        {"day": date(2026, 12, 1), "product_id": 3, "kind": "opening", "qty": 5.0, "source_tag": "real"},
    ]
    as_of = date(2026, 12, 20)
    ledger = compute_ledger(products, movements, date(2026, 12, 14), as_of)
    lifted_28d = lifted_in_window(movements, as_of)
    products_by_id = {p["id"]: p for p in products}

    enriched, risk_totals = enrich_ledger_risk(ledger["summary"], products_by_id, lifted_28d, 23.5, DEFAULT_LEAD_DAYS)
    by_id = {r["product_id"]: r for r in enriched}

    # P-RISK: closing 20, lifted_28d 280 -> 10/day -> 2.0 days < 4.0 -> at_risk; cost = 20*60*40*0.235/12 = 940.0
    assert by_id[1]["avg_daily_lifted"] == 10.0
    assert by_id[1]["days_of_cover"] == 2.0
    assert by_id[1]["cover_status"] == "at_risk"
    assert by_id[1]["runout_risk"] is True
    assert by_id[1]["monthly_holding_cost"] == 940.0
    assert by_id[1]["risk_tag"] == "estimated"

    # P-PTR: closing 10, no lifting -> no_recent_lifting; ptr fallback: 10*24*100*0.235/12 = 470.0
    assert by_id[2]["days_of_cover"] is None
    assert by_id[2]["cover_status"] == "no_recent_lifting"
    assert by_id[2]["runout_risk"] is False
    assert by_id[2]["monthly_holding_cost"] == 470.0
    assert by_id[2]["risk_tag"] == "estimated"

    # P-NOCOST: missing cost and case_size -> None
    assert by_id[3]["monthly_holding_cost"] is None
    assert by_id[3]["cover_status"] == "no_recent_lifting"
    assert by_id[3]["risk_tag"] == "estimated"

    assert risk_totals == {
        "at_risk_count": 1,
        "total_monthly_holding_cost": 1410.0,
        "holding_pct_year": 23.5,
        "lead_days": 4.0,
        "risk_tag": "estimated",
    }

    # Empty ledger and all-missing-cost ledger edge cases
    empty_rows, empty_tot = enrich_ledger_risk([], {}, {}, 23.5, 4.0)
    assert empty_rows == []
    assert empty_tot["at_risk_count"] == 0
    assert empty_tot["total_monthly_holding_cost"] == 0.0
    assert empty_tot["risk_tag"] == "estimated"

    _, missing_tot = enrich_ledger_risk([ledger["summary"][0]], {ledger["summary"][0]["product_id"]: products[2]}, {}, 23.5, 4.0)
    assert missing_tot["total_monthly_holding_cost"] is None

    # CSV export includes run-out risk & holding cost columns
    csv_text = ledger_to_csv(enriched)
    rows = list(csv.reader(io.StringIO(csv_text.lstrip("\ufeff"))))
    headers = rows[0]
    assert "Days of cover" in headers
    assert "Run-out risk" in headers
    assert "Holding cost / mo (BDT)" in headers
    assert headers[-1] == "Source"
    data_by_sku = {r[0]: dict(zip(headers, r)) for r in rows[1:]}
    assert data_by_sku["P-RISK"]["Days of cover"] == "2.0"
    assert data_by_sku["P-RISK"]["Run-out risk"] == "Yes"
    assert data_by_sku["P-RISK"]["Holding cost / mo (BDT)"] == "940.0"
    assert data_by_sku["P-PTR"]["Days of cover"] == "No recent lifting"
    assert data_by_sku["P-PTR"]["Run-out risk"] == "No"
    assert data_by_sku["P-NOCOST"]["Holding cost / mo (BDT)"] == ""


def test_holding_cost_keys_match_engine_and_yaml_defaults():
    from app.factory.stock_router import _default_lead_days, _yaml_holding_costs
    from engines.run import HOLDING_COSTS

    assert HOLDING_COST_KEYS == HOLDING_COSTS
    assert sum_holding_pct({}, _yaml_holding_costs()) == 23.5
    assert _default_lead_days() == 4.0


def test_ledger_endpoint_wiring_json_and_csv(monkeypatch):
    from contextlib import nullcontext
    from app.factory import stock_router

    products = [
        {"id": 1, "sku": "SOAP-1", "name": "Herbal Soap", "case_size": 60, "cogs": Decimal("40.00"), "ptr": Decimal("55.00"), "source_tag": "real"},
        {"id": 2, "sku": "OIL-2", "name": "Cooling Oil", "case_size": 24, "cogs": None, "ptr": Decimal("100.00"), "source_tag": "real"},
    ]
    movements = [
        {"day": date(2026, 12, 1), "product_id": 1, "kind": "opening", "qty": 300.0, "source_tag": "real"},
        {"day": date(2026, 12, 10), "product_id": 1, "kind": "sold", "qty": 280.0, "source_tag": "real"},
        {"day": date(2026, 12, 1), "product_id": 2, "kind": "opening", "qty": 10.0, "source_tag": "real"},
    ]

    class _FakeEngine:
        def connect(self):
            return nullcontext(object())

    monkeypatch.setattr(stock_router, "get_engine", lambda: _FakeEngine())
    monkeypatch.setattr(stock_router, "_fetch_products", lambda conn, cid: products)
    monkeypatch.setattr(stock_router, "_fetch_movements", lambda conn, cid, end: movements)
    monkeypatch.setattr(stock_router, "_load_holding_pct_year", lambda conn, cid: 23.5)

    cl = TestClient(main_app)
    main_app.dependency_overrides[current_user] = lambda: Principal(
        user_id=uuid4(),
        email="mgmt@test.local",
        role="company_user",
        company_id=uuid4(),
        company_slug="co-a",
        salesman_id=None,
        dealer_id=None,
    )
    try:
        r = cl.get("/factory/stock/ledger?date_from=2026-12-14&date_to=2026-12-20")
        assert r.status_code == 200, r.text
        data = r.json()
        by_sku = {row["sku"]: row for row in data["summary"]}
        assert by_sku["SOAP-1"]["days_of_cover"] == 2.0
        assert by_sku["SOAP-1"]["runout_risk"] is True
        assert by_sku["SOAP-1"]["monthly_holding_cost"] == 940.0
        assert by_sku["SOAP-1"]["risk_tag"] == "estimated"
        assert by_sku["OIL-2"]["cover_status"] == "no_recent_lifting"
        assert by_sku["OIL-2"]["monthly_holding_cost"] == 470.0
        assert data["totals"]["at_risk_count"] == 1
        assert data["totals"]["total_monthly_holding_cost"] == 1410.0
        assert data["totals"]["holding_pct_year"] == 23.5
        assert data["totals"]["lead_days"] == 4.0
        assert data["totals"]["risk_tag"] == "estimated"

        r_csv = cl.get("/factory/stock/ledger?date_from=2026-12-14&date_to=2026-12-20&format=csv")
        assert r_csv.status_code == 200
        assert "Days of cover" in r_csv.text
        assert "Run-out risk" in r_csv.text
        assert "Holding cost / mo (BDT)" in r_csv.text
        assert "No recent lifting" in r_csv.text
    finally:
        main_app.dependency_overrides.clear()


def test_ledger_risk_endpoint_auth_and_role_guards():
    cl = TestClient(main_app)
    assert cl.get("/factory/stock/ledger").status_code == 401
    for role in ("admin", "production", "sr", "dealer"):
        main_app.dependency_overrides[current_user] = lambda r=role: Principal(
            user_id=uuid4(),
            email=f"{r}@test.local",
            role=r,
            company_id=None if r == "admin" else uuid4(),
            company_slug=None if r == "admin" else "co-a",
            salesman_id=1 if r == "sr" else None,
            dealer_id=1 if r == "dealer" else None,
        )
        try:
            assert cl.get("/factory/stock/ledger").status_code == 403
        finally:
            main_app.dependency_overrides.clear()


# ---------- DB Integration test (requires DATABASE_URL) ----------


def test_stock_ledger_risk_and_holding_cost_db_integration(world, eng):
    cl, ha, hb = world["client"], world["h_a"], world["h_b"]
    tag = secrets.token_hex(4)

    with eng.begin() as c:
        p_risk = c.execute(
            text("""insert into products (company_id, sku, name, case_size, cogs, ptr, attrs, source_tag)
                    values (:cid, :sku, :name, 60, 40.00, 55.00, '{}', 'real') returning id"""),
            {"cid": world["a"], "sku": f"A4-RISK-{tag}", "name": f"A4 Risk Soap {tag}"},
        ).scalar()
        p_nolift = c.execute(
            text("""insert into products (company_id, sku, name, case_size, cogs, ptr, attrs, source_tag)
                    values (:cid, :sku, :name, 24, NULL, 100.00, '{}', 'real') returning id"""),
            {"cid": world["a"], "sku": f"A4-NL-{tag}", "name": f"A4 NoLift Oil {tag}"},
        ).scalar()
        p_nocost = c.execute(
            text("""insert into products (company_id, sku, name, case_size, cogs, ptr, attrs, source_tag)
                    values (:cid, :sku, :name, NULL, NULL, NULL, '{}', 'real') returning id"""),
            {"cid": world["a"], "sku": f"A4-NC-{tag}", "name": f"A4 NoCost Balm {tag}"},
        ).scalar()
        p_b = c.execute(
            text("""insert into products (company_id, sku, name, case_size, cogs, ptr, attrs, source_tag)
                    values (:cid, :sku, :name, 60, 40.00, 55.00, '{}', 'real') returning id"""),
            {"cid": world["b"], "sku": f"A4-B-{tag}", "name": f"A4 B Soap {tag}"},
        ).scalar()

        # Dedicated date window (2027-09-01..20) far from A1 (2026-12), A3 (2027-06), A2 (2027-08), Lane C (2028-05)
        # Company A: opening 300 on Sep 1 + lifting 280 on Sep 10 => closing 20, avg 10/d => 2.0d (<4d at_risk)
        c.execute(
            text("""insert into stock_adjustments (company_id, day, product_id, kind, cartons, note, source_tag)
                    values (:cid, '2027-09-01', :p1, 'opening', 300, 'Open', 'real'),
                           (:cid, '2027-09-01', :p2, 'opening', 10, 'Open', 'real'),
                           (:cid, '2027-09-01', :p3, 'opening', 5, 'Open', 'real')"""),
            {"cid": world["a"], "p1": p_risk, "p2": p_nolift, "p3": p_nocost},
        )
        c.execute(
            text("""insert into liftings (company_id, day, product_id, cartons, amount, source_tag)
                    values (:cid, '2027-09-10', :p1, 280, 140000, 'real')"""),
            {"cid": world["a"], "p1": p_risk},
        )
        # Company B: opening 100 on Sep 1, no liftings
        c.execute(
            text("""insert into stock_adjustments (company_id, day, product_id, kind, cartons, note, source_tag)
                    values (:cid, '2027-09-01', :pb, 'opening', 100, 'Open B', 'real')"""),
            {"cid": world["b"], "pb": p_b},
        )

    resp_a = cl.get(
        f"/factory/stock/ledger?date_from=2027-09-14&date_to=2027-09-20&q={tag}",
        headers=ha,
    )
    assert resp_a.status_code == 200, resp_a.text
    data_a = resp_a.json()
    by_id = {r["product_id"]: r for r in data_a["summary"]}

    assert by_id[p_risk]["days_of_cover"] == 2.0
    assert by_id[p_risk]["cover_status"] == "at_risk"
    assert by_id[p_risk]["runout_risk"] is True
    assert by_id[p_risk]["monthly_holding_cost"] == 940.0
    assert by_id[p_risk]["risk_tag"] == "estimated"

    assert by_id[p_nolift]["days_of_cover"] is None
    assert by_id[p_nolift]["cover_status"] == "no_recent_lifting"
    assert by_id[p_nolift]["runout_risk"] is False
    assert by_id[p_nolift]["monthly_holding_cost"] == 470.0

    assert by_id[p_nocost]["monthly_holding_cost"] is None

    assert data_a["totals"]["at_risk_count"] == 1
    assert data_a["totals"]["total_monthly_holding_cost"] == 1410.0
    assert data_a["totals"]["holding_pct_year"] == 23.5
    assert data_a["totals"]["lead_days"] == 4.0
    assert data_a["totals"]["risk_tag"] == "estimated"

    # CSV export contains new columns
    csv_resp = cl.get(
        f"/factory/stock/ledger?date_from=2027-09-14&date_to=2027-09-20&q={tag}&format=csv",
        headers=ha,
    )
    assert csv_resp.status_code == 200
    assert "Days of cover" in csv_resp.text
    assert "Run-out risk" in csv_resp.text
    assert "Holding cost / mo (BDT)" in csv_resp.text
    assert "No recent lifting" in csv_resp.text

    # Company-specific cost override affects only Company A, not Company B (cleaned up in finally)
    try:
        with eng.begin() as c:
            c.execute(
                text("""insert into cost_items (company_id, key, value, unit, source, as_of, tag)
                        values (:cid, 'inventory.storage_pct_year', 10.5, 'pct/year', 'Test override', '2027-09-20', 'real')
                        on conflict (company_id, key) do update set value = excluded.value"""),
                {"cid": world["a"]},
            )

        resp_a2 = cl.get(
            f"/factory/stock/ledger?date_from=2027-09-14&date_to=2027-09-20&q={tag}",
            headers=ha,
        )
        assert resp_a2.status_code == 200
        # 13.5 + 10.5 + 4.0 = 28.0%
        assert resp_a2.json()["totals"]["holding_pct_year"] == 28.0
        by_id2 = {r["product_id"]: r for r in resp_a2.json()["summary"]}
        # 20 * 2400 * 0.28 / 12 = 1120.0
        assert by_id2[p_risk]["monthly_holding_cost"] == 1120.0

        # Tenancy: Company B sees only its own product and still gets 23.5% holding rate
        resp_b = cl.get(
            f"/factory/stock/ledger?date_from=2027-09-14&date_to=2027-09-20&q={tag}",
            headers=hb,
        )
        assert resp_b.status_code == 200
        data_b = resp_b.json()
        assert [r["product_id"] for r in data_b["summary"]] == [p_b]
        assert data_b["totals"]["holding_pct_year"] == 23.5
        assert data_b["totals"]["at_risk_count"] == 0
        assert data_b["summary"][0]["monthly_holding_cost"] == 4700.0
    finally:
        with eng.begin() as c:
            c.execute(
                text("delete from cost_items where company_id = :cid and key = 'inventory.storage_pct_year'"),
                {"cid": world["a"]},
            )
