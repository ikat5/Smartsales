"""F1: the ERP schema (migration 0006). The walkers cover every table not in LEGACY, so a table a lane adds later is checked too."""
import itertools
import os
import secrets
import subprocess
import sys
import uuid
from datetime import date, datetime, time, timezone
from pathlib import Path

import pytest
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from geoalchemy2 import Geometry
from sqlalchemy import (
    BigInteger,
    Boolean,
    Date,
    DateTime,
    Float,
    Integer,
    LargeBinary,
    Numeric,
    String,
    Text,
    Time,
    inspect,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.exc import DBAPIError

from app.models import Base

BACKEND = Path(__file__).resolve().parents[1]
LEGACY = {  # tables that existed before migration 0006
    "admin_units", "h3_cells", "localities", "pois", "flood_polygons", "ghats", "weather_daily", "calendar_events",
    "companies", "users", "products", "shops", "salesmen", "sales_weekly", "stock_weekly", "visits", "cost_items",
    "vendor_quotes", "engine_runs", "jobs", "uploads", "data_quality_reports", "benchmarks", "blobs",
    "weather_forecasts", "calendar_days",  # migration 0022: public reference rows like weather_daily and calendar_events, no company owns them
}
EXPECTED = {  # plan section 3: if the walker finds fewer, it is checking nothing
    "raw_materials", "production_days", "production_inputs", "production_outputs", "stock_adjustments", "dealers",
    "liftings", "dealer_cash", "markets", "routes", "route_shops", "sr_assignments", "sr_targets", "orders",
    "order_lines", "deliveries", "failed_pushes", "returns", "attendance", "location_pings", "alerts",
}
ERP = [t for t in Base.metadata.sorted_tables if t.name not in LEGACY]
POINT, POLYGON = "SRID=4326;POINT(91.87 24.9)", "SRID=4326;POLYGON((91.8 24.8,91.9 24.8,91.9 24.9,91.8 24.9,91.8 24.8))"


def test_the_walker_sees_every_planned_table():
    assert EXPECTED <= {t.name for t in ERP}


def test_one_alembic_head():
    heads = ScriptDirectory.from_config(Config(str(BACKEND / "alembic.ini"))).get_heads()
    assert len(heads) == 1, f"two Alembic heads: {heads}; rebase and set down_revision to the current head"


@pytest.mark.parametrize("table", ERP, ids=lambda t: t.name)
def test_table_follows_the_tenancy_rules(eng, table):
    insp = inspect(eng)
    cols = {c["name"]: c for c in insp.get_columns(table.name)}
    assert "company_id" in cols and not cols["company_id"]["nullable"], "company_id NOT NULL"
    assert "source_tag" in cols and not cols["source_tag"]["nullable"], "source_tag NOT NULL"
    fk = [f for f in insp.get_foreign_keys(table.name) if f["constrained_columns"] == ["company_id"]]
    assert fk and fk[0]["referred_table"] == "companies" and fk[0]["options"].get("ondelete") == "CASCADE"
    starts = [i["column_names"][0] for i in insp.get_indexes(table.name)]
    starts += [u["column_names"][0] for u in insp.get_unique_constraints(table.name)]
    starts.append(insp.get_pk_constraint(table.name)["constrained_columns"][0])
    assert "company_id" in starts, "an index must start with company_id"


_n = itertools.count(1)
_RUN = secrets.token_hex(2)  # values must not collide with rows a killed earlier run left behind


def _value(col):
    t = col.type
    if col.name == "source_tag":
        return "simulated"
    if isinstance(t, Geometry):
        return POLYGON if "POLYGON" in t.geometry_type else POINT
    if isinstance(t, (String, Text)):
        return f"v{_RUN}{next(_n)}"[: getattr(t, "length", None) or 99]
    if isinstance(t, (Integer, BigInteger, Numeric, Float)):
        return next(_n)
    if isinstance(t, Date):
        return date(2026, 12, 20)
    if isinstance(t, DateTime):
        return datetime(2026, 12, 20, 9, 0, tzinfo=timezone.utc)
    if isinstance(t, Time):
        return time(9, 0)
    if isinstance(t, Boolean):
        return False
    if isinstance(t, JSONB):
        return {}
    if isinstance(t, UUID):
        return uuid.uuid4()
    if isinstance(t, LargeBinary):
        return b"x"
    pytest.fail(f"teach the walker to fill {col.table.name}.{col.name} ({t})")


def _insert(c, table, company, made):
    """Insert one row into `table` for `company`, parents first; return its column values."""
    if (table.name, company) in made:
        return made[table.name, company]
    row = {}
    for col in table.columns:
        if col.name == "company_id":  # also when nullable (shops): a row without a company would escape the walk
            row[col.name] = company
            continue
        serial = col.primary_key and isinstance(col.type, Integer) and len(table.primary_key.columns) == 1 and not col.foreign_keys
        needed = (table.name, col.name) == ("users", "email")  # nullable, but a user without email and phone is refused
        if (col.nullable and not needed) or serial or col.default is not None or col.server_default is not None:
            continue
        if col.foreign_keys:
            ref = next(iter(col.foreign_keys)).column
            row[col.name] = company if ref.table.name == "companies" else _insert(c, ref.table, company, made)[ref.name]
        else:
            row[col.name] = _value(col)
    res = c.execute(table.insert().values(row).returning(*table.primary_key.columns))
    row.update(res.mappings().one())
    made[table.name, company] = row
    return row


def _count(c, table, company):
    return c.execute(text(f'select count(*) from "{table.name}" where company_id = :c'), {"c": company}).scalar()


def test_every_erp_table_is_invisible_across_companies_and_goes_with_its_company(eng):
    with eng.connect() as c, c.begin() as tx:
        a, b = (c.execute(text("insert into companies (id, slug, name, profile) values (gen_random_uuid(), :s, 'T', '{}') "
                               "returning id"), {"s": f"walker-{k}-{secrets.token_hex(3)}"}).scalar() for k in "ab")
        made = {}
        for t in ERP:
            _insert(c, t, a, made)
        for t in ERP:
            assert (_count(c, t, a), _count(c, t, b)) == (1, 0), f"{t.name}: company B must see none of A's rows"
        for t in ERP:
            _insert(c, t, b, made)
        c.execute(text("delete from companies where id = :a"), {"a": a})
        for t in ERP:
            assert (_count(c, t, a), _count(c, t, b)) == (0, 1), f"{t.name}: deleting A must remove A's rows only"
        tx.rollback()


def test_models_match_the_migrated_database(eng):
    with eng.connect() as c:
        diffs = compare_metadata(MigrationContext.configure(c, opts={"compare_type": False}), Base.metadata)
    flat = [d for grp in diffs for d in (grp if isinstance(grp, list) else [grp])]
    drift = [d for d in flat if "spatial_ref_sys" not in repr(d)]  # PostGIS's own table; alembic/env.py ignores it too
    assert not drift, drift


def test_migration_round_trip_on_an_empty_database(eng):
    name = f"mig_{secrets.token_hex(4)}"
    with eng.connect().execution_options(isolation_level="AUTOCOMMIT") as c:
        try:
            c.execute(text(f'create database "{name}"'))
        except DBAPIError:
            pytest.skip("this database role cannot create a throwaway database")
    url = eng.url.set(database=name).render_as_string(hide_password=False)
    env = {**os.environ, "DATABASE_URL": url}

    def alembic(*args):
        r = subprocess.run([sys.executable, "-m", "alembic", *args], cwd=BACKEND, env=env, capture_output=True, text=True)
        assert r.returncode == 0, r.stderr[-2000:]

    def tables():
        from sqlalchemy import create_engine
        e = create_engine(url)
        try:
            return set(inspect(e).get_table_names()), {c["name"] for c in inspect(e).get_columns("users")}
        finally:
            e.dispose()

    try:
        alembic("upgrade", "head")
        t_up, users_up = tables()
        assert EXPECTED <= t_up and {"phone", "salesman_id", "dealer_id"} <= users_up
        alembic("downgrade", "0005")
        t_down, users_down = tables()
        assert not (EXPECTED & t_down) and "phone" not in users_down
        alembic("upgrade", "head")
        assert tables() == (t_up, users_up)
    finally:
        with eng.connect().execution_options(isolation_level="AUTOCOMMIT") as c:
            c.execute(text(f'drop database if exists "{name}" with (force)'))


def test_delete_company_data_removes_every_erp_row(eng):
    """'Delete all my data' deletes by an explicit table list; an ERP table missing from it would keep a company's rows."""
    from app.routers.company import delete_company_data

    made = {}
    with eng.begin() as c:
        cid = c.execute(text("insert into companies (id, slug, name, profile) values (gen_random_uuid(), :s, 'T', '{}') "
                             "returning id"), {"s": f"wipe-{secrets.token_hex(3)}"}).scalar()
        for t in ERP:
            _insert(c, t, cid, made)
    try:
        delete_company_data(cid)  # raises on a foreign-key violation when ERP rows are deleted too late
        with eng.connect() as c:
            left = {t.name: n for t in ERP if (n := _count(c, t, cid))}
        assert not left, f"rows left after delete_company_data: {left}"
    finally:
        with eng.begin() as c:
            c.execute(text("delete from companies where id = :c"), {"c": cid})
            for (name, _), row in made.items():
                if name == "admin_units":  # shared reference table: the walker's own rows must not outlive the test
                    c.execute(text("delete from admin_units where id = :i"), {"i": row["id"]})
