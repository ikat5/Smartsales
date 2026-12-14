"""Stage B4: seed the demo tenant. Safe to rerun; existing rows are kept.

Run: make seed (needs build_reference.py output and SEED_PASSWORD in .env)
"""

import asyncio
from pathlib import Path
from typing import Any

import geopandas as gpd
import polars as pl
import yaml
from shapely.geometry import MultiPolygon, Polygon
from shapely.geometry.base import BaseGeometry
from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from smartsales_api.db import models as m
from smartsales_api.db.engine import make_engine
from smartsales_api.security.tokens import hash_password
from smartsales_api.settings import get_settings

ROOT = Path(__file__).resolve().parents[1]
PROCESSED, REFERENCE = ROOT / "data" / "processed", ROOT / "data" / "reference"
TENANT = "Kohinoor Demo"
DEMO_DISTRICTS = ("Narayanganj", "Rangpur")


def point(lon: float | None, lat: float | None) -> str | None:
    return None if lon is None or lat is None else f"SRID=4326;POINT({lon} {lat})"


def area(shape: BaseGeometry) -> str:
    if isinstance(shape, Polygon):
        shape = MultiPolygon([shape])
    return f"SRID=4326;{shape.wkt}"


async def add(session: AsyncSession, model: type[m.Base], rows: list[dict[str, Any]]) -> None:
    for start in range(0, len(rows), 1000):
        await session.execute(insert(model).on_conflict_do_nothing(), rows[start : start + 1000])


async def ids(session: AsyncSession, model: Any, *keys: Any) -> dict[Any, Any]:
    rows = (await session.execute(select(model.id, *keys))).all()
    return {(row[1] if len(keys) == 1 else tuple(row[1:])): row[0] for row in rows}


async def seed_geography(session: AsyncSession) -> tuple[dict[Any, Any], dict[Any, Any]]:
    districts = gpd.read_parquet(PROCESSED / "districts.parquet")
    await add(
        session,
        m.District,
        [
            {
                "name": r.district,
                "division": r.division,
                "population": r.population,
                "source_label": r.source_label,
                "geom": area(r.geometry),
            }
            for r in districts.itertuples()
        ],
    )
    district_ids = await ids(session, m.District, m.District.name)
    upazilas = gpd.read_parquet(PROCESSED / "upazilas.parquet")
    await add(
        session,
        m.Upazila,
        [
            {
                "district_id": district_ids[r.district],
                "name": r.upazila,
                "population": r.population,
                "source_label": r.source_label,
                "geom": area(r.geometry),
            }
            for r in upazilas.itertuples()
        ],
    )
    return district_ids, await ids(session, m.Upazila, m.Upazila.district_id, m.Upazila.name)


async def seed_users(session: AsyncSession, tenant_id: Any, password: str) -> None:
    hashed = hash_password(password)
    for role in m.ROLES:
        row = insert(m.User).values(
            tenant_id=tenant_id,
            email=f"{role}@kohinoor.demo",
            name=f"Demo {role.title()}",
            password_hash=hashed,
            roles=[role],
        )
        await session.execute(
            row.on_conflict_do_update(index_elements=["email"], set_={"password_hash": hashed})
        )


async def seed(session: AsyncSession, password: str) -> None:
    await session.execute(insert(m.Tenant).values(name=TENANT).on_conflict_do_nothing())
    tenant_id = await session.scalar(select(m.Tenant.id).where(m.Tenant.name == TENANT))
    await seed_users(session, tenant_id, password)
    district_ids, upazila_ids = await seed_geography(session)
    own = {"tenant_id": tenant_id}

    parameters = yaml.safe_load((REFERENCE / "cost_parameters.yaml").read_text())
    facts = yaml.safe_load((REFERENCE / "kohinoor_public.yaml").read_text())
    for key in ("net_sales_fy25", "selling_marketing_distribution_expense_fy25"):
        fact = facts[key]
        parameters[key] = [fact["value"], fact["unit"], fact["tag"], fact["source"]]
    await add(
        session,
        m.Parameter,
        [
            own | {"key": k, "value": {"v": v}, "unit": unit, "tag": tag, "source": source}
            for k, (v, unit, tag, source) in parameters.items()
        ],
    )
    await add(
        session,
        m.Depot,
        [
            own
            | {
                "name": "Tejgaon factory",
                "kind": "factory",
                "source_label": "ASSUMPTION",  # approximate coordinates of the industrial area
                "geom": point(90.4006, 23.7639),
            }
        ],
    )

    margin = parameters["end_distributor_margin"][0]
    await add(
        session,
        m.Distributor,
        [
            own
            | {
                "code": r["organizer"],
                "tier": "end",
                "district_id": district_ids.get(r["main_district"]),
                "shop_count": r["shop_count"],
                "margin_pct": margin,
                "source_label": r["source_label"],
                "geom": point(r["longitude"], r["latitude"]),
            }
            for r in pl.read_parquet(PROCESSED / "distributors.parquet").iter_rows(named=True)
        ],
    )
    distributor_ids = await ids(session, m.Distributor, m.Distributor.code)

    products = pl.read_csv(REFERENCE / "demo_products.csv")
    columns = [
        "name", "category", "season_group", "pack_size", "units_per_carton",
        "carton_weight_kg", "carton_volume_m3", "price_bdt", "shelf_life_months",
    ]  # fmt: skip
    await add(
        session,
        m.Product,
        [
            own | {c: r[c] for c in columns} | {"sku_no": r["sku_id"], "source_label": "ASSUMPTION"}
            for r in products.iter_rows(named=True)
        ],
    )

    national = pl.read_parquet(PROCESSED / "shops.parquet")
    counts = (
        national.filter(pl.col("district").is_not_null())
        .group_by("district", pl.col("shop_type").fill_null("unknown"))
        .len()
    )
    await add(
        session,
        m.ShopAggregate,
        [
            own
            | {
                "district_id": district_ids[d],
                "shop_type": kind,
                "shop_count": n,
                "source_label": "PUBLIC_DATASET",
            }
            for d, kind, n in counts.iter_rows()
        ],
    )
    demo = national.filter(pl.col("district").is_in(DEMO_DISTRICTS))
    await add(
        session,
        m.Shop,
        [
            own
            | {
                "code": r["shop_code"],
                "district_id": district_ids[r["district"]],
                "upazila_id": upazila_ids.get((district_ids[r["district"]], r["upazila"])),
                "distributor_id": distributor_ids.get(r["organizer"]),
                "shop_type": r["shop_type"],
                "importance": r["shop_importance"],
                "visits_per_month": r["visits_per_month"],
                "visits_source": r["visits_source"],
                "gps_quality": r["gps_quality"],
                "population_1km": r["population_1km"],
                "source_label": r["source_label"],
                "geom": point(r["longitude"], r["latitude"]),
            }
            for r in demo.iter_rows(named=True)
        ],
    )

    top = (
        demo.filter((pl.col("district") == DEMO_DISTRICTS[0]) & pl.col("organizer").is_not_null())
        .group_by("organizer")
        .len()
        .sort("len", "organizer", descending=True)["organizer"][0]
    )
    salesman_user = await session.scalar(
        select(m.User.id).where(m.User.email == "salesman@kohinoor.demo")
    )
    await add(
        session,
        m.Salesman,
        [
            own
            | {
                "name": "Demo Salesman",
                "user_id": salesman_user,
                "distributor_id": distributor_ids.get(top),
                "source_label": "SYNTHETIC",
            }
        ],
    )
    session.add(
        m.AuditLog(
            tenant_id=tenant_id,
            actor_name="seed script",
            actor_role="system",
            action="seed",
            entity_type="tenant",
            entity_id=str(tenant_id),
        )
    )


async def main() -> None:
    settings = get_settings()
    engine = make_engine(settings.database_url_direct.get_secret_value())
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with sessions.begin() as session:
        await seed(session, settings.seed_password.get_secret_value())
    async with sessions() as session:
        for model in (m.User, m.District, m.Upazila, m.Distributor, m.Product, m.Shop,
                      m.ShopAggregate, m.Parameter):  # fmt: skip
            count = await session.scalar(select(func.count()).select_from(model))
            print(f"  ok    {model.__tablename__}: {count:,}")
        size = await session.scalar(
            text("select pg_size_pretty(pg_database_size(current_database()))")
        )
        print(f"  database size: {size}")
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
