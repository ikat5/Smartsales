"""Tests for Ticket #30 [A8]: fixed-seed scale seeder, p95 report benchmark, and 0007 scale indexes."""
from __future__ import annotations

import os
import secrets
import subprocess
import sys
from datetime import date, datetime, timedelta
from pathlib import Path

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import DBAPIError

from app import clock
from app.main import app
from app.security import create_user, issue_token
from simulator.erp.scale_check import (
    EndpointResult,
    _extract_row_count,
    benchmark_reports,
    discover_report_endpoints,
    ensure_scale_user,
    percentile,
    render_markdown_report,
    summarize_timings,
    target_p95_ms,
)
from simulator.erp.scale_seed import (
    ScaleConfig,
    date_window,
    expected_counts,
    generate_master_rows,
    iter_daily_order_specs,
    iter_daily_ping_specs,
    iter_daily_visit_specs,
    seed_scale_company,
    validate_config,
)

BACKEND = Path(__file__).resolve().parents[1]


# ---------- Pure unit tests: scale_seed (no DB) ----------


def test_default_scale_config_matches_advisor_numbers():
    cfg = ScaleConfig()
    counts = expected_counts(cfg)
    assert counts["products"] == 100
    assert counts["dealers"] == 100
    assert counts["salesmen"] == 1500
    assert counts["visits"] == 150_000  # 5,000/day x 30 days
    assert counts["location_pings"] == 180_000  # 1,500 SRs x 4 pings/day x 30 days
    assert counts["markets"] == 100
    assert counts["routes"] == 200
    assert counts["shops"] == 3000
    assert counts["raw_materials"] == 12
    assert counts["production_days"] == 30
    assert counts["sr_assignments"] == 45_000
    assert counts["orders"] == 60_000
    assert counts["order_lines"] == 120_000
    assert counts["deliveries"] > 0
    assert counts["liftings"] == 3000
    assert counts["failed_pushes"] == 15_000
    assert counts["returns"] == 3000
    assert counts["alerts"] > 0


@pytest.mark.parametrize(
    "kwargs",
    [
        {"days": 0},
        {"days": -5},
        {"num_products": 0},
        {"num_dealers": 0},
        {"num_srs": 0},
        {"visits_per_day": 0},
        {"pings_per_sr_day": -1},
        {"order_rate": -0.1},
        {"order_rate": 1.5},
        {"num_markets": 0},
        {"routes_per_market": 0},
        {"shops_per_route": 0},
    ],
)
def test_validate_config_rejects_invalid_values(kwargs):
    with pytest.raises(ValueError):
        validate_config(ScaleConfig(**kwargs))


def test_date_window_bounds():
    win = date_window(date(2026, 12, 20), 30)
    assert len(win) == 30
    assert win[0] == date(2026, 11, 21)
    assert win[-1] == date(2026, 12, 20)
    assert date_window(date(2026, 12, 20), 1) == [date(2026, 12, 20)]


def test_fixed_seed_determinism_master_and_daily_specs():
    cfg = ScaleConfig(
        seed=20261220,
        as_of=date(2026, 12, 20),
        days=3,
        num_products=8,
        num_dealers=4,
        num_srs=12,
        num_markets=4,
        routes_per_market=2,
        shops_per_route=3,
        visits_per_day=25,
        pings_per_sr_day=3,
        failed_pushes_per_day=5,
        returns_per_day=3,
        liftings_per_day=4,
        targets_per_sr=2,
    )
    m1 = generate_master_rows(cfg)
    m2 = generate_master_rows(cfg)
    assert m1 == m2
    assert len(m1["products"]) == 8
    assert len(m1["dealers"]) == 4
    assert len(m1["salesmen"]) == 12
    assert len(m1["markets"]) == 4
    assert len(m1["routes"]) == 8
    assert len(m1["shops"]) == 24
    # Every generated row is tagged 'simulated' and SR phones are unique BD mobile numbers
    for bucket in ("products", "dealers", "salesmen", "markets", "routes", "shops", "raw_materials"):
        assert all(r["source_tag"] == "simulated" for r in m1[bucket])
    phones = [s["phone"] for s in m1["salesmen"]]
    assert len(phones) == len(set(phones))
    assert all(p.startswith("+8801") and len(p) == 14 for p in phones)

    # Daily visits, orders, and pings are deterministic across calls
    day = date(2026, 12, 20)
    v1 = list(iter_daily_visit_specs(cfg, 0, day))
    v2 = list(iter_daily_visit_specs(cfg, 0, day))
    assert v1 == v2
    assert len(v1) == 25

    o1 = list(iter_daily_order_specs(cfg, 0, day, v1))
    o2 = list(iter_daily_order_specs(cfg, 0, day, v2))
    assert o1 == o2
    assert len(o1) == int(round(25 * cfg.order_rate))

    p1 = list(iter_daily_ping_specs(cfg, 0, day))
    p2 = list(iter_daily_ping_specs(cfg, 0, day))
    assert p1 == p2
    assert len(p1) == 12 * 3

    # Different seed changes the generated visit sequence
    cfg_other = ScaleConfig(**{**cfg.__dict__, "seed": 999999})
    assert list(iter_daily_visit_specs(cfg_other, 0, day)) != v1


# ---------- Pure unit tests: scale_check (no DB) ----------


def test_percentile_and_summarize_timings():
    with pytest.raises(ValueError):
        percentile([], 95)
    with pytest.raises(ValueError):
        percentile([10.0], 101)
    assert percentile([42.0], 50) == 42.0
    assert percentile([42.0], 95) == 42.0
    assert target_p95_ms() == pytest.approx(2000.0)
    assert _extract_row_count([1, 2, 3]) == 3
    assert _extract_row_count({"path": [1, 2], "visits": [3]}) == 3
    assert _extract_row_count({}) == 0

    samples = [100.0, 200.0, 300.0, 400.0, 500.0, 600.0, 700.0, 800.0, 900.0, 1000.0]
    assert percentile(list(reversed(samples)), 50) == pytest.approx(550.0)
    assert percentile(samples, 95) == pytest.approx(955.0)
    assert percentile(samples, 100) == pytest.approx(1000.0)

    s_pass = summarize_timings([1999.0, 1999.0], target_ms=2000.0)
    assert s_pass.passed is True
    assert s_pass.max_ms == 1999.0

    s_fail = summarize_timings([2000.0, 2000.0], target_ms=2000.0)
    assert s_fail.passed is False  # target is strictly < 2000 ms


def test_discover_report_endpoints_handles_mounted_and_optional():
    mounted = set(app.openapi()["paths"].keys())
    specs = discover_report_endpoints(mounted, sample_salesman_id=7, as_of=date(2026, 12, 20), days=30)
    paths = [s.path for s in specs]
    for required in (
        "/factory/production/consumption",
        "/factory/production/wastage",
        "/factory/stock/ledger",
        "/factory/sr-targets/report",
        "/trade/reports/sr-orders",
        "/trade/reports/products-ordered",
        "/trade/reports/top-sellers",
        "/trade/reports/failed-pushes",
        "/field/reports/attendance",
        "/field/reports/breaches",
        "/field/reports/visit-time",
        "/field/live",
        "/field/live/7",
        "/reports/alerts",
        "/alerts",
    ):
        assert required in paths, f"missing mounted report endpoint {required}"

    # Auto-detect optional B3/B6 endpoints when mounted
    with_b6 = mounted | {"/trade/reports/primary-vs-secondary", "/trade/reports/returns"}
    specs_b6 = discover_report_endpoints(with_b6, sample_salesman_id=7, as_of=date(2026, 12, 20), days=30)
    paths_b6 = [s.path for s in specs_b6]
    assert "/trade/reports/primary-vs-secondary" in paths_b6
    assert "/trade/reports/returns" in paths_b6


def test_render_markdown_report_formats_before_after():
    before = [
        EndpointResult(
            name="Visit time (7d)",
            path="/field/reports/visit-time",
            params={"date_from": "2026-12-14", "date_to": "2026-12-20"},
            status_code=200,
            row_count=35000,
            p50_ms=2100.0,
            p95_ms=2500.0,
            max_ms=2700.0,
            passed=False,
        )
    ]
    after = [
        EndpointResult(
            name="Visit time (7d)",
            path="/field/reports/visit-time",
            params={"date_from": "2026-12-14", "date_to": "2026-12-20"},
            status_code=200,
            row_count=35000,
            p50_ms=320.0,
            p95_ms=410.0,
            max_ms=480.0,
            passed=True,
        )
    ]
    md = render_markdown_report(
        before,
        after,
        counts={"products": 100, "dealers": 100, "salesmen": 1500, "visits": 150_000, "location_pings": 180_000},
        target_ms=2000.0,
        indexes=[("ix_visits_company_left_at", "visits(company_id, left_at)", "Speeds visit-time report")],
        environment_note="Measured on local Postgres 17 + PostGIS.",
        rerun_cmd="DATABASE_URL=... python -m simulator.erp.scale_check",
        notes=["Every default report passed."],
    )
    assert "150,000" in md
    assert "2500.0" in md
    assert "410.0" in md
    assert "PASS" in md
    assert "ix_visits_company_left_at" in md
    assert "Every default report passed." in md
    assert "Neon" in md or "DATABASE_URL" in md


# ---------- Alembic head & 0007 migration round-trip ----------


def test_single_alembic_head():
    heads = ScriptDirectory.from_config(Config(str(BACKEND / "alembic.ini"))).get_heads()
    assert len(heads) == 1, f"expected 1 Alembic head, got {heads}"


def test_scale_indexes_migration_round_trip(eng):
    """Verify 0007_scale_indexes upgrades cleanly from 0006, downgrades cleanly back to 0006, and upgrades again."""
    heads = ScriptDirectory.from_config(Config(str(BACKEND / "alembic.ini"))).get_heads()
    if heads != ["0007"]:
        pytest.skip(f"0007 migration not yet created (head={heads})")

    name = f"mig_a8_{secrets.token_hex(4)}"
    with eng.connect().execution_options(isolation_level="AUTOCOMMIT") as c:
        try:
            c.execute(text(f'create database "{name}"'))
        except DBAPIError:
            pytest.skip("database role cannot create throwaway database")
    url = eng.url.set(database=name).render_as_string(hide_password=False)
    env = {**os.environ, "DATABASE_URL": url}

    def run_alembic(*args: str):
        r = subprocess.run([sys.executable, "-m", "alembic", *args], cwd=BACKEND, env=env, capture_output=True, text=True)
        assert r.returncode == 0, r.stderr[-2000:]

    def index_names() -> set[str]:
        e = create_engine(url)
        try:
            insp = inspect(e)
            out: set[str] = set()
            for t in insp.get_table_names():
                for idx in insp.get_indexes(t):
                    out.add(idx["name"])
            return out
        finally:
            e.dispose()

    try:
        run_alembic("upgrade", "0006")
        idx_0006 = index_names()
        run_alembic("upgrade", "head")
        idx_0007 = index_names()
        added = idx_0007 - idx_0006
        assert added, "0007_scale_indexes must add at least one index"
        run_alembic("downgrade", "0006")
        assert index_names() == idx_0006
        run_alembic("upgrade", "head")
        assert index_names() == idx_0007
    finally:
        with eng.connect().execution_options(isolation_level="AUTOCOMMIT") as c:
            c.execute(text(f'drop database if exists "{name}" with (force)'))


# ---------- Live Postgres integration, RBAC, 422, and tenancy ----------


def test_scale_seed_and_benchmark_integration_and_tenancy(eng):
    tag = secrets.token_hex(4)
    slug_a = f"scale-a-{tag}"
    slug_b = f"scale-b-{tag}"
    pw = secrets.token_urlsafe(16)
    cfg = ScaleConfig(
        seed=20261220,
        as_of=date(2026, 12, 20),
        days=2,
        num_products=5,
        num_dealers=5,
        num_srs=10,
        num_markets=5,
        routes_per_market=2,
        shops_per_route=3,
        visits_per_day=20,
        pings_per_sr_day=2,
        failed_pushes_per_day=10,
        returns_per_day=5,
        liftings_per_day=10,
        targets_per_sr=2,
    )

    with eng.connect() as c:
        had_admin_units = c.execute(text("select count(*) from admin_units where is_base_unit")).scalar() > 0

    cid_a = cid_b = admin_id = None
    try:
        counts = seed_scale_company(eng, slug_a, cfg, reset=True)
        exp = expected_counts(cfg)
        for key in ("products", "dealers", "salesmen", "visits", "location_pings", "markets", "routes", "shops"):
            assert counts[key] == exp[key], f"{key}: {counts[key]} != {exp[key]}"

        # Idempotent re-run without reset does not duplicate rows
        counts_again = seed_scale_company(eng, slug_a, cfg, reset=False)
        assert counts_again["visits"] == exp["visits"]
        assert counts_again["products"] == exp["products"]

        with eng.begin() as c:
            cid_a = c.execute(text("select id from companies where slug = :s"), {"s": slug_a}).scalar_one()
            # Every seeded row is tagged 'simulated'
            non_sim = c.execute(
                text("select count(*) from visits where company_id = :cid and source_tag <> 'simulated'"),
                {"cid": cid_a},
            ).scalar()
            assert non_sim == 0

            # Users for company A (company_user + sr), company B (empty tenant), and platform admin
            ua_id = create_user(c, f"mgmt-a-{tag}@test.local", pw, "company_user", cid_a)
            sr_id = c.execute(
                text("select id from salesmen where company_id = :cid order by id limit 1"), {"cid": cid_a}
            ).scalar_one()
            sr_uid = create_user(c, None, pw, "sr", cid_a, phone=f"+88019{secrets.randbelow(10**8):08d}", salesman_id=sr_id)

            cid_b = c.execute(
                text("insert into companies (id, slug, name, profile) values (gen_random_uuid(), :s, 'Empty B', '{}') returning id"),
                {"s": slug_b},
            ).scalar_one()
            ub_id = create_user(c, f"mgmt-b-{tag}@test.local", pw, "company_user", cid_b)
            admin_id = create_user(c, f"admin-{tag}@test.local", pw, "admin", None)

        h_a = {"Authorization": f"Bearer {issue_token(ua_id, 'company_user')}"}
        h_sr = {"Authorization": f"Bearer {issue_token(sr_uid, 'sr')}"}
        h_b = {"Authorization": f"Bearer {issue_token(ub_id, 'company_user')}"}
        h_admin = {"Authorization": f"Bearer {issue_token(admin_id, 'admin')}"}

        # Reset company A must not touch company B; ensure_scale_user creates/reuses auth cleanly
        counts_reset = seed_scale_company(eng, slug_a, cfg, reset=True)
        assert counts_reset["visits"] == exp["visits"]
        ensured_cid, ensured_hdrs, sample_sr_id = ensure_scale_user(eng, slug_a)
        assert ensured_cid == str(cid_a) and "Authorization" in ensured_hdrs
        with pytest.raises(RuntimeError):
            ensure_scale_user(eng, f"missing-{tag}")
        with eng.connect() as c:
            assert c.execute(text("select count(*) from companies where id = :cid"), {"cid": cid_b}).scalar() == 1

        # Benchmark all mounted ERP report endpoints against company A
        fixed_now = datetime(2026, 12, 20, 15, 0, tzinfo=clock.DHAKA)
        app.dependency_overrides[clock.now] = lambda: fixed_now
        app.dependency_overrides[clock.today] = lambda: cfg.as_of
        try:
            results = benchmark_reports(
                app,
                headers=h_a,
                sample_salesman_id=sample_sr_id,
                as_of=cfg.as_of,
                days=cfg.days,
                warmup=0,
                iterations=1,
                target_ms=2000.0,
            )
            assert len(results) >= 15
            for res in results:
                assert res.status_code == 200, f"{res.path} returned {res.status_code}"
                assert res.row_count > 0, f"{res.path} returned empty rows"

            # Auth (401), RBAC (403), validation (422), and tenancy (NFR-01) checks
            client = TestClient(app)
            sample_reports = [
                "/factory/production/consumption",
                "/factory/stock/ledger",
                "/trade/reports/sr-orders",
                "/field/reports/attendance",
                "/field/reports/visit-time",
                "/reports/alerts",
            ]
            for ep in sample_reports:
                assert client.get(ep).status_code == 401
                assert client.get(ep, headers=h_admin).status_code == 403
                assert client.get(ep, headers=h_sr).status_code == 403

            # Validation error (422)
            assert client.get("/trade/reports/sr-orders", params={"group": "not-a-group"}, headers=h_a).status_code == 422
            assert client.get("/factory/stock/ledger", params={"date_from": "not-a-date"}, headers=h_a).status_code == 422

            # Tenancy (NFR-01): company B sees zero rows from company A
            r_b_orders = client.get(
                "/trade/reports/sr-orders",
                params={"date_from": (cfg.as_of - timedelta(days=1)).isoformat(), "date_to": cfg.as_of.isoformat()},
                headers=h_b,
            )
            assert r_b_orders.status_code == 200
            assert r_b_orders.json()["rows"] == []

            r_b_visits = client.get(
                "/field/reports/visit-time",
                params={"date_from": (cfg.as_of - timedelta(days=1)).isoformat(), "date_to": cfg.as_of.isoformat()},
                headers=h_b,
            )
            assert r_b_visits.status_code == 200
            assert r_b_visits.json()["rows"] == []

            r_b_ledger = client.get("/factory/stock/ledger", headers=h_b)
            assert r_b_ledger.status_code == 200
            assert r_b_ledger.json()["summary"] == []
        finally:
            app.dependency_overrides.pop(clock.now, None)
            app.dependency_overrides.pop(clock.today, None)
    finally:
        with eng.begin() as c:
            if admin_id is not None:
                c.execute(text("delete from users where id = :u"), {"u": admin_id})
            for cid in (cid_a, cid_b):
                if cid is not None:
                    c.execute(text("delete from companies where id = :c"), {"c": cid})
            if not had_admin_units:
                c.execute(text("delete from admin_units where id like 'SCALE-%'"))
