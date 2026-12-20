"""Fixed-seed scale seeder for Ticket #30 [A8] (SRS NFR-05).

Produces deterministic advisor-scale data (100 products, 100 dealers, 1,500 SRs,
5,000 visits/day x 30 days = 150,000 visits, 180,000 location pings, plus all
supporting ERP tables) using PostgreSQL COPY FROM STDIN for fast bulk loading.
Every generated row is tagged ``source_tag='simulated'``.
"""
from __future__ import annotations

import argparse
import json
import random
from collections.abc import Iterable, Iterator, Sequence
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import text
from sqlalchemy.engine import Engine

from app.clock import DHAKA
from app.db import get_engine
from app.erp_config import get_erp_config
from app.routers.company import COMPANY_TABLES

TAG = "simulated"
DEFAULT_SLUG = "scale-check-demo"
DEFAULT_SEED = 20261220
DEFAULT_AS_OF = date(2026, 12, 20)

_CATEGORIES = ("Soap", "Detergent", "Oil", "Beverage", "Biscuit", "Noodles", "Toothpaste", "Tea")
_PACK_TYPES = ("pouch", "bottle", "box", "jar")
_SHOP_TYPES = ("grocery", "general_store", "pharmacy", "super_shop")
_TIERS = ("A", "B", "C")
_RAW_MATERIAL_NAMES = (
    "Palm Oil", "Caustic Soda", "Fragrance Base", "Soda Ash", "Linear Alkyl Benzene",
    "Refined Sugar", "Wheat Flour", "Packaging Film", "Corrugated Carton",
    "Silicate", "Glycerine", "Sodium Sulphate",
)
_FALLBACK_REASONS = (
    "damaged", "expired_or_near_expiry", "no_demand", "price_too_high",
    "competitor_preferred", "wrong_item_or_quantity", "shop_closed", "other",
)


@dataclass(frozen=True)
class ScaleConfig:
    """Parameters for deterministic ERP scale seeding. Defaults match SRS NFR-05 / A8."""

    seed: int = DEFAULT_SEED
    as_of: date = DEFAULT_AS_OF
    num_products: int = 100
    num_dealers: int = 100
    num_srs: int = 1500
    days: int = 30
    visits_per_day: int = 5000
    pings_per_sr_day: int = 4
    num_markets: int = 100
    routes_per_market: int = 2
    shops_per_route: int = 15
    num_raw_materials: int = 12
    order_rate: float = 0.4
    failed_pushes_per_day: int = 500
    returns_per_day: int = 100
    liftings_per_day: int = 100
    targets_per_sr: int = 5


def validate_config(cfg: ScaleConfig) -> ScaleConfig:
    """Validate scale parameters so bad inputs fail early and loudly."""
    for field_name in (
        "num_products", "num_dealers", "num_srs", "days", "visits_per_day",
        "num_markets", "routes_per_market", "shops_per_route", "num_raw_materials",
    ):
        if getattr(cfg, field_name) <= 0:
            raise ValueError(f"{field_name} must be > 0")
    for field_name in ("pings_per_sr_day", "failed_pushes_per_day", "returns_per_day", "liftings_per_day", "targets_per_sr"):
        if getattr(cfg, field_name) < 0:
            raise ValueError(f"{field_name} must be >= 0")
    if not (0.0 <= cfg.order_rate <= 1.0):
        raise ValueError("order_rate must be between 0 and 1")
    return cfg


def date_window(as_of: date, days: int) -> list[date]:
    """Return `days` consecutive dates ending on `as_of` (inclusive)."""
    if days <= 0:
        raise ValueError("days must be > 0")
    start = as_of - timedelta(days=days - 1)
    return [start + timedelta(days=i) for i in range(days)]


def _spanned_months(days_list: Sequence[date]) -> list[date]:
    return sorted({date(d.year, d.month, 1) for d in days_list})


def _orders_per_day(cfg: ScaleConfig) -> int:
    return int(round(cfg.visits_per_day * cfg.order_rate))


def expected_counts(cfg: ScaleConfig) -> dict[str, int]:
    """Exact deterministic row counts produced for `cfg` (pure, no DB)."""
    validate_config(cfg)
    win = date_window(cfg.as_of, cfg.days)
    months = _spanned_months(win)
    routes = cfg.num_markets * cfg.routes_per_market
    shops = routes * cfg.shops_per_route
    orders_day = _orders_per_day(cfg)
    lines_per_order = 2 if cfg.num_products >= 2 else 1
    delivered_day = sum(1 for k in range(orders_day) if k % 10 < 8)
    inputs_per_day = min(6, cfg.num_raw_materials)
    outputs_per_day = min(20, cfg.num_products)
    attendance_count = sum(1 for d in range(cfg.days) for s in range(cfg.num_srs) if (s + d) % 17 != 0)
    breaches_per_day = max(1, min(cfg.num_srs, cfg.num_srs // 50))
    late_count = sum(1 for d in range(cfg.days) for s in range(cfg.num_srs) if (s + d) % 17 != 0 and (s + d) % 9 == 0)
    short_long_per_day = sum(1 for v in range(cfg.visits_per_day) if v % 50 in (0, 25))
    failed_alert_srs = min(cfg.num_srs, cfg.failed_pushes_per_day) if cfg.failed_pushes_per_day > 0 else 0
    high_wastage_days = sum(1 for d in range(cfg.days) if d % 7 == 0)
    alerts_total = (
        breaches_per_day * cfg.days
        + late_count
        + short_long_per_day * cfg.days
        + failed_alert_srs * cfg.days
        + high_wastage_days
    )
    return {
        "products": cfg.num_products,
        "dealers": cfg.num_dealers,
        "salesmen": cfg.num_srs,
        "markets": cfg.num_markets,
        "routes": routes,
        "shops": shops,
        "route_shops": shops,
        "raw_materials": cfg.num_raw_materials,
        "production_days": cfg.days,
        "production_inputs": cfg.days * inputs_per_day,
        "production_outputs": cfg.days * outputs_per_day,
        "stock_adjustments": cfg.num_products + cfg.days * min(2, cfg.num_products),
        "liftings": cfg.days * cfg.liftings_per_day,
        "dealer_cash": cfg.days * min(40, cfg.num_dealers),
        "sr_assignments": cfg.days * cfg.num_srs,
        "sr_targets": len(months) * cfg.num_srs * min(cfg.targets_per_sr, cfg.num_products),
        "attendance": attendance_count,
        "visits": cfg.days * cfg.visits_per_day,
        "orders": cfg.days * orders_day,
        "order_lines": cfg.days * orders_day * lines_per_order,
        "deliveries": cfg.days * delivered_day,
        "failed_pushes": cfg.days * cfg.failed_pushes_per_day,
        "returns": cfg.days * cfg.returns_per_day,
        "location_pings": cfg.days * cfg.num_srs * cfg.pings_per_sr_day,
        "alerts": alerts_total,
    }


def _market_coords(market_idx: int) -> tuple[float, float]:
    """Deterministic coordinates in NE Bangladesh bounding box (no external geo dependency)."""
    col = market_idx % 10
    row = market_idx // 10
    lon = round(91.65 + col * 0.045, 6)
    lat = round(24.65 + row * 0.035, 6)
    return lon, lat


def _fence_wkt(lon: float, lat: float, half_deg: float = 0.008) -> str:
    x0, x1 = round(lon - half_deg, 6), round(lon + half_deg, 6)
    y0, y1 = round(lat - half_deg, 6), round(lat + half_deg, 6)
    return f"SRID=4326;POLYGON(({x0} {y0},{x1} {y0},{x1} {y1},{x0} {y1},{x0} {y0}))"


def _point_wkt(lon: float, lat: float) -> str:
    return f"SRID=4326;POINT({lon:.6f} {lat:.6f})"


def generate_master_rows(cfg: ScaleConfig) -> dict[str, list[dict]]:
    """Generate deterministic master entities (pure, no DB)."""
    validate_config(cfg)
    rng = random.Random(cfg.seed)

    products = []
    for i in range(1, cfg.num_products + 1):
        case_size = rng.choice([12, 24, 36, 48])
        weight_g = float(rng.choice([50, 75, 100, 150, 250, 500]))
        ptr = round(rng.uniform(22.0, 160.0), 2)
        mrp = round(ptr * 1.15, 2)
        cogs = round(ptr * 0.72, 2)
        products.append({
            "sku": f"SC-SKU-{i:04d}",
            "name": f"Scale Product {i:03d} {int(weight_g)}g",
            "category": _CATEGORIES[(i - 1) % len(_CATEGORIES)],
            "pack_type": _PACK_TYPES[(i - 1) % len(_PACK_TYPES)],
            "mrp": mrp,
            "ptr": ptr,
            "cogs": cogs,
            "case_size": case_size,
            "weight_g": weight_g,
            "source_tag": TAG,
        })

    dealers = []
    for i in range(1, cfg.num_dealers + 1):
        dealers.append({
            "code": f"SC-DLR-{i:04d}",
            "name": f"Scale Dealer {i:03d}",
            "area": f"Scale Zone {(i - 1) % 10 + 1}",
            "phone": f"+88018{10000000 + i:08d}",
            "address": f"Plot {i}, Scale Commercial Area",
            "source_tag": TAG,
        })

    raw_materials = []
    for i in range(1, cfg.num_raw_materials + 1):
        base = _RAW_MATERIAL_NAMES[(i - 1) % len(_RAW_MATERIAL_NAMES)]
        suffix = "" if i <= len(_RAW_MATERIAL_NAMES) else f" #{i}"
        raw_materials.append({
            "code": f"SC-RM-{i:03d}",
            "name": f"{base}{suffix}",
            "unit": "kg",
            "source_tag": TAG,
        })

    salesmen = []
    for i in range(1, cfg.num_srs + 1):
        salesmen.append({
            "ext_id": f"SC-SR-{i:04d}",
            "name": f"Scale SR {i:04d}",
            "phone": f"+88017{10000000 + i:08d}",
            "source_tag": TAG,
        })

    markets = []
    routes = []
    shops = []
    shop_seq = 0
    for m in range(cfg.num_markets):
        lon, lat = _market_coords(m)
        markets.append({
            "idx": m,
            "name": f"Scale Market {m + 1:03d}",
            "dealer_idx": m % cfg.num_dealers,
            "lon": lon,
            "lat": lat,
            "start_point": _point_wkt(lon, lat),
            "start_radius_m": 100,
            "fence": _fence_wkt(lon, lat),
            "fence_source": "auto",
            "work_start": time(9, 0),
            "work_end": time(17, 0),
            "source_tag": TAG,
        })
        for r in range(cfg.routes_per_market):
            route_idx = m * cfg.routes_per_market + r
            routes.append({
                "idx": route_idx,
                "market_idx": m,
                "name": f"M{m + 1:03d} Route {r + 1}",
                "source_tag": TAG,
            })
            for seq in range(1, cfg.shops_per_route + 1):
                shop_seq += 1
                dx = rng.uniform(-0.004, 0.004)
                dy = rng.uniform(-0.004, 0.004)
                slon, slat = round(lon + dx, 6), round(lat + dy, 6)
                shops.append({
                    "ext_id": f"SC-SH-{shop_seq:06d}",
                    "name": f"Scale Shop {shop_seq:05d}",
                    "shop_type": _SHOP_TYPES[shop_seq % len(_SHOP_TYPES)],
                    "tier": _TIERS[shop_seq % len(_TIERS)],
                    "route_idx": route_idx,
                    "market_idx": m,
                    "seq": seq,
                    "lon": slon,
                    "lat": slat,
                    "geom": _point_wkt(slon, slat),
                    "owner_name": f"Owner {shop_seq:05d}",
                    "phone": f"+88016{10000000 + shop_seq:08d}",
                    "source_tag": TAG,
                })

    return {
        "products": products,
        "dealers": dealers,
        "raw_materials": raw_materials,
        "salesmen": salesmen,
        "markets": markets,
        "routes": routes,
        "shops": shops,
    }


def iter_daily_visit_specs(cfg: ScaleConfig, day_idx: int, day: date) -> Iterator[tuple]:
    """Yield deterministic visit specs for one day:
    (visit_idx, sr_idx, market_idx, route_idx, shop_in_route, visit_ts, left_at, dur_min, productive, distance_m).
    """
    validate_config(cfg)
    rng = random.Random(cfg.seed + 10_000 + day_idx * 97)
    orders_day = _orders_per_day(cfg)
    base_dt = datetime(day.year, day.month, day.day, 9, 10, tzinfo=DHAKA)
    for v in range(cfg.visits_per_day):
        sr_idx = (v + day_idx * 13) % cfg.num_srs
        market_idx = (sr_idx + day_idx) % cfg.num_markets
        route_in_market = (v // cfg.num_srs + rng.randrange(cfg.routes_per_market)) % cfg.routes_per_market
        route_idx = market_idx * cfg.routes_per_market + route_in_market
        shop_in_route = (v + rng.randrange(cfg.shops_per_route)) % cfg.shops_per_route
        start_offset_min = rng.randrange(0, 410)  # 09:10 .. 16:00 Dhaka time
        if v % 50 == 0:
            dur_min = 7  # short visit (< 10 min)
        elif v % 50 == 25:
            dur_min = 35  # long visit (> 30 min)
        else:
            dur_min = rng.randint(14, 26)
        visit_ts = (base_dt + timedelta(minutes=start_offset_min)).astimezone(timezone.utc)
        left_at = (visit_ts + timedelta(minutes=dur_min))
        productive = v < orders_day
        dist_m = round(rng.uniform(3.0, 45.0), 1)
        yield (v, sr_idx, market_idx, route_idx, shop_in_route, visit_ts, left_at, dur_min, productive, dist_m)


def iter_daily_order_specs(cfg: ScaleConfig, day_idx: int, day: date, visits: Sequence[tuple]) -> Iterator[tuple]:
    """Yield deterministic order specs from productive visits:
    (visit_idx, order_no, sr_idx, market_idx, route_idx, shop_in_route, status, prod1_idx, qty1, prod2_idx_or_none, qty2).
    """
    rng = random.Random(cfg.seed + 20_000 + day_idx * 131)
    seq = 0
    for rec in visits:
        v, sr_idx, market_idx, route_idx, shop_in_route, *_rest = rec
        productive = rec[8]
        if not productive:
            continue
        order_no = f"SC-{day.strftime('%Y%m%d')}-{seq + 1:05d}"
        mod = seq % 10
        status = "delivered" if mod < 7 else ("part_delivered" if mod == 7 else "placed")
        p1 = rng.randrange(cfg.num_products)
        q1 = rng.randint(4, 36)
        if cfg.num_products >= 2:
            p2 = (p1 + 1 + rng.randrange(cfg.num_products - 1)) % cfg.num_products
            q2 = rng.randint(2, 24)
        else:
            p2, q2 = None, 0
        seq += 1
        yield (v, order_no, sr_idx, market_idx, route_idx, shop_in_route, status, p1, q1, p2, q2)


def iter_daily_ping_specs(cfg: ScaleConfig, day_idx: int, day: date) -> Iterator[tuple]:
    """Yield deterministic location ping specs for one day:
    (sr_idx, market_idx, ts_utc, lon, lat, accuracy_m, outside_fence).
    """
    validate_config(cfg)
    if cfg.pings_per_sr_day == 0:
        return
    rng = random.Random(cfg.seed + 30_000 + day_idx * 173)
    base_dt = datetime(day.year, day.month, day.day, 9, 15, tzinfo=DHAKA)
    step_min = max(1, 420 // max(1, cfg.pings_per_sr_day))
    breach_count = max(1, min(cfg.num_srs, cfg.num_srs // 50))
    for sr_idx in range(cfg.num_srs):
        market_idx = (sr_idx + day_idx) % cfg.num_markets
        mlon, mlat = _market_coords(market_idx)
        is_breacher = sr_idx < breach_count
        for p in range(cfg.pings_per_sr_day):
            offset = p * step_min + rng.randrange(0, max(1, min(15, step_min)))
            ts = (base_dt + timedelta(minutes=offset)).astimezone(timezone.utc)
            outside = is_breacher and p == 1
            if outside:
                lon = round(mlon + 0.015, 6)
                lat = round(mlat + 0.015, 6)
            else:
                lon = round(mlon + rng.uniform(-0.004, 0.004), 6)
                lat = round(mlat + rng.uniform(-0.004, 0.004), 6)
            acc = round(rng.uniform(5.0, 35.0), 1)
            yield (sr_idx, market_idx, ts, lon, lat, acc, outside)


def _ensure_admin_units(conn) -> list[tuple[str, str]]:
    """Return existing base admin units `(id, upazila_id)`, seeding synthetic Sylhet-area ones only if DB has < 4."""
    rows = conn.execute(
        text("""select id, upazila_id from admin_units
                where is_base_unit and district_id is not null and upazila_id is not null
                order by id""")
    ).all()
    if len(rows) >= 4:
        return [(r[0], r[1]) for r in rows]

    for d in range(1, 5):
        did = f"SCALE-D{d}"
        uid = f"SCALE-U{d}"
        lon, lat = _market_coords(d * 10)
        poly = f"SRID=4326;MULTIPOLYGON((({lon - 0.1} {lat - 0.1},{lon + 0.1} {lat - 0.1},{lon + 0.1} {lat + 0.1},{lon - 0.1} {lat + 0.1},{lon - 0.1} {lat - 0.1})))"
        pt = _point_wkt(lon, lat)
        conn.execute(
            text("""insert into admin_units (id, level, name, district_id, is_base_unit, stats, geom_tag, geom, centroid)
                    values (:id, 'district', :name, :id, false, '{}'::jsonb, :tag, st_geomfromewkt(:g), st_geomfromewkt(:c))
                    on conflict (id) do nothing"""),
            {"id": did, "name": f"Scale District {d}", "tag": TAG, "g": poly, "c": pt},
        )
        conn.execute(
            text("""insert into admin_units (id, level, name, parent_id, district_id, upazila_id, is_base_unit, stats, geom_tag, geom, centroid)
                    values (:id, 'upazila', :name, :did, :did, :id, false, '{}'::jsonb, :tag, st_geomfromewkt(:g), st_geomfromewkt(:c))
                    on conflict (id) do nothing"""),
            {"id": uid, "name": f"Scale Upazila {d}", "did": did, "tag": TAG, "g": poly, "c": pt},
        )
        for b in (1, 2):
            bid = f"SCALE-B{d}-{b}"
            conn.execute(
                text("""insert into admin_units (id, level, name, parent_id, district_id, upazila_id, is_base_unit, stats, geom_tag, geom, centroid)
                        values (:id, 'union', :name, :uid, :did, :uid, true, '{}'::jsonb, :tag, st_geomfromewkt(:g), st_geomfromewkt(:c))
                        on conflict (id) do nothing"""),
                {"id": bid, "name": f"Scale Union {d}-{b}", "uid": uid, "did": did, "tag": TAG, "g": poly, "c": pt},
            )
    rows = conn.execute(
        text("""select id, upazila_id from admin_units
                where is_base_unit and district_id is not null and upazila_id is not null
                order by id""")
    ).all()
    return [(r[0], r[1]) for r in rows]


def _copy_rows(raw_cur, table: str, columns: Sequence[str], rows: Iterable[tuple]) -> int:
    """Fast PostgreSQL COPY FROM STDIN via psycopg3 cursor.copy()."""
    col_sql = ", ".join(columns)
    n = 0
    with raw_cur.copy(f"COPY {table} ({col_sql}) FROM STDIN") as copy:
        for row in rows:
            copy.write_row(row)
            n += 1
    return n


def _fetch_counts(conn, cid) -> dict[str, int]:
    tables = (
        "products", "dealers", "salesmen", "markets", "routes", "shops", "route_shops",
        "raw_materials", "production_days", "production_inputs", "production_outputs",
        "stock_adjustments", "liftings", "dealer_cash", "sr_assignments", "sr_targets",
        "attendance", "visits", "orders", "order_lines", "deliveries", "failed_pushes",
        "returns", "location_pings", "alerts",
    )
    return {
        t: int(conn.execute(text(f"select count(*) from {t} where company_id = :c"), {"c": cid}).scalar() or 0)
        for t in tables
    }


def _return_reasons() -> tuple[str, ...]:
    try:
        vals = get_erp_config()["return_reasons"].value
        return tuple(vals) if vals else _FALLBACK_REASONS
    except (KeyError, OSError):
        return _FALLBACK_REASONS


def seed_scale_company(
    engine: Engine,
    slug: str = DEFAULT_SLUG,
    cfg: ScaleConfig = ScaleConfig(),
    *,
    reset: bool = False,
) -> dict[str, int]:
    """Seed one isolated scale-check company with deterministic fixed-seed data.

    Idempotent when `reset=False` and expected product + visit counts already exist.
    """
    validate_config(cfg)
    exp = expected_counts(cfg)
    win = date_window(cfg.as_of, cfg.days)
    months = _spanned_months(win)
    master = generate_master_rows(cfg)
    reasons = _return_reasons()

    with engine.begin() as conn:
        base_units = _ensure_admin_units(conn)
        cid = conn.execute(text("select id from companies where slug = :s"), {"s": slug}).scalar()
        if cid is None:
            cid = conn.execute(
                text("""insert into companies (id, slug, name, profile)
                        values (gen_random_uuid(), :s, :n, cast(:p as jsonb)) returning id"""),
                {"s": slug, "n": f"Scale Check ({slug})", "p": json.dumps({"simulated": True})},
            ).scalar_one()
        else:
            existing = _fetch_counts(conn, cid)
            if not reset and existing["products"] == exp["products"] and existing["visits"] == exp["visits"]:
                return existing
            if reset or any(existing.values()):
                for tbl in COMPANY_TABLES:
                    conn.execute(text(f"delete from {tbl} where company_id = :c"), {"c": cid})

        cid_str = str(cid)
        raw_cur = conn.connection.driver_connection.cursor()

        # 1. Master data: products, dealers, raw_materials, salesmen, markets, routes, shops, route_shops
        _copy_rows(
            raw_cur,
            "products",
            ("company_id", "sku", "name", "category", "pack_type", "mrp", "ptr", "cogs", "case_size", "weight_g", "attrs", "source_tag"),
            (
                (cid_str, p["sku"], p["name"], p["category"], p["pack_type"], p["mrp"], p["ptr"], p["cogs"],
                 p["case_size"], p["weight_g"], "{}", TAG)
                for p in master["products"]
            ),
        )
        prod_rows = conn.execute(
            text("select id, sku, ptr, case_size, weight_g from products where company_id = :c order by sku"),
            {"c": cid},
        ).all()
        prod_ids = [r[0] for r in prod_rows]
        prod_ptr = [float(r[2]) for r in prod_rows]
        prod_case = [int(r[3]) for r in prod_rows]
        prod_wt_g = [float(r[4]) for r in prod_rows]

        _copy_rows(
            raw_cur,
            "dealers",
            ("company_id", "code", "name", "area", "phone", "address", "source_tag"),
            ((cid_str, d["code"], d["name"], d["area"], d["phone"], d["address"], TAG) for d in master["dealers"]),
        )
        dealer_ids = list(
            conn.execute(text("select id from dealers where company_id = :c order by code"), {"c": cid}).scalars()
        )

        _copy_rows(
            raw_cur,
            "raw_materials",
            ("company_id", "code", "name", "unit", "source_tag"),
            ((cid_str, rm["code"], rm["name"], rm["unit"], TAG) for rm in master["raw_materials"]),
        )
        rm_ids = list(
            conn.execute(text("select id from raw_materials where company_id = :c order by code"), {"c": cid}).scalars()
        )

        _copy_rows(
            raw_cur,
            "salesmen",
            ("company_id", "ext_id", "name", "base_union_or_ward_id", "attrs", "source_tag", "phone"),
            (
                (cid_str, s["ext_id"], s["name"], base_units[i % len(base_units)][0], "{}", TAG, s["phone"])
                for i, s in enumerate(master["salesmen"])
            ),
        )
        sr_ids = list(
            conn.execute(text("select id from salesmen where company_id = :c order by ext_id"), {"c": cid}).scalars()
        )

        _copy_rows(
            raw_cur,
            "markets",
            ("company_id", "name", "dealer_id", "start_point", "start_radius_m", "fence", "fence_source", "work_start", "work_end", "source_tag"),
            (
                (cid_str, m["name"], dealer_ids[m["dealer_idx"]], m["start_point"], m["start_radius_m"],
                 m["fence"], m["fence_source"], m["work_start"], m["work_end"], TAG)
                for m in master["markets"]
            ),
        )
        market_ids = list(
            conn.execute(text("select id from markets where company_id = :c order by name"), {"c": cid}).scalars()
        )

        _copy_rows(
            raw_cur,
            "routes",
            ("company_id", "market_id", "name", "source_tag"),
            ((cid_str, market_ids[r["market_idx"]], r["name"], TAG) for r in master["routes"]),
        )
        route_ids = list(
            conn.execute(text("select id from routes where company_id = :c order by name"), {"c": cid}).scalars()
        )

        _copy_rows(
            raw_cur,
            "shops",
            ("company_id", "source", "ext_id", "name", "shop_type", "tier", "union_or_ward_id", "upazila_id",
             "h3", "gps_imputed", "attrs", "source_tag", "geom", "owner_name", "phone"),
            (
                (
                    cid_str, "simulator", sh["ext_id"], sh["name"], sh["shop_type"], sh["tier"],
                    base_units[sh["market_idx"] % len(base_units)][0],
                    base_units[sh["market_idx"] % len(base_units)][1],
                    "883d82b001fffff", False, "{}", TAG, sh["geom"], sh["owner_name"], sh["phone"],
                )
                for sh in master["shops"]
            ),
        )
        shop_rows = conn.execute(
            text("select id from shops where company_id = :c order by ext_id"), {"c": cid}
        ).scalars().all()
        # Index shops by route_idx for O(1) lookup during daily visit/order generation
        shops_by_route: list[list[tuple[int, float, float]]] = [[] for _ in range(len(route_ids))]
        for sh, sid in zip(master["shops"], shop_rows):
            shops_by_route[sh["route_idx"]].append((sid, sh["lon"], sh["lat"]))

        _copy_rows(
            raw_cur,
            "route_shops",
            ("route_id", "shop_id", "company_id", "seq", "source_tag"),
            (
                (route_ids[sh["route_idx"]], sid, cid_str, sh["seq"], TAG)
                for sh, sid in zip(master["shops"], shop_rows)
            ),
        )

        # 2. Production, stock adjustments, liftings, dealer cash
        rng_ops = random.Random(cfg.seed + 500)
        _copy_rows(
            raw_cur,
            "production_days",
            ("company_id", "day", "manpower", "note", "source_tag"),
            ((cid_str, d, 45 + (i % 15), f"Scale production day {i + 1}", TAG) for i, d in enumerate(win)),
        )
        pd_ids = list(
            conn.execute(text("select id from production_days where company_id = :c order by day"), {"c": cid}).scalars()
        )

        inputs_per_day = min(6, cfg.num_raw_materials)
        outputs_per_day = min(20, cfg.num_products)
        prod_input_rows: list[tuple] = []
        prod_output_rows: list[tuple] = []
        high_wastage_alerts: list[tuple] = []
        for i, (d, pd_id) in enumerate(zip(win, pd_ids)):
            high_w = (i % 7 == 0)
            in_total = 0.0
            for j in range(inputs_per_day):
                rm_id = rm_ids[(i + j) % cfg.num_raw_materials]
                kg = round(rng_ops.uniform(180.0, 320.0), 3)
                in_total += kg
                prod_input_rows.append((pd_id, rm_id, cid_str, kg, TAG))
            target_out_kg = in_total * (0.78 if high_w else 0.91)
            per_prod_kg = round(target_out_kg / outputs_per_day, 3)
            out_total = 0.0
            for j in range(outputs_per_day):
                p_idx = (i * 3 + j) % cfg.num_products
                cartons = round(max(1.0, per_prod_kg * 1000.0 / (prod_case[p_idx] * prod_wt_g[p_idx])), 3)
                out_total += per_prod_kg
                prod_output_rows.append((pd_id, prod_ids[p_idx], cid_str, cartons, per_prod_kg, TAG))
            if high_w:
                pct = round((in_total - out_total) / in_total * 100.0, 1)
                ts_utc = datetime(d.year, d.month, d.day, 17, 30, tzinfo=DHAKA).astimezone(timezone.utc)
                detail = json.dumps({
                    "day": d.isoformat(), "input_kg": round(in_total, 2),
                    "output_kg": round(out_total, 2), "pct": pct, "threshold_pct": 15.0,
                })
                high_wastage_alerts.append((cid_str, d, ts_utc, "high_wastage", None, None, None, detail, None, TAG))

        _copy_rows(raw_cur, "production_inputs", ("production_day_id", "raw_material_id", "company_id", "kg", "source_tag"), prod_input_rows)
        _copy_rows(raw_cur, "production_outputs", ("production_day_id", "product_id", "company_id", "cartons", "kg", "source_tag"), prod_output_rows)

        adj_rows = [(cid_str, win[0], pid, "opening", 150.0, "Scale opening stock", TAG) for pid in prod_ids]
        for i, d in enumerate(win):
            for j in range(min(2, cfg.num_products)):
                adj_rows.append((cid_str, d, prod_ids[(i + j) % cfg.num_products], "damaged", 2.5, "Damaged in transit", TAG))
        _copy_rows(raw_cur, "stock_adjustments", ("company_id", "day", "product_id", "kind", "cartons", "note", "source_tag"), adj_rows)

        def _lifting_rows() -> Iterator[tuple]:
            r_lift = random.Random(cfg.seed + 600)
            for d_idx, d in enumerate(win):
                for k in range(cfg.liftings_per_day):
                    did = dealer_ids[(d_idx + k) % cfg.num_dealers]
                    p_idx = (d_idx * 7 + k) % cfg.num_products
                    cartons = round(r_lift.uniform(4.0, 25.0), 3)
                    amount = round(cartons * prod_case[p_idx] * prod_ptr[p_idx], 2)
                    yield (cid_str, d, did, prod_ids[p_idx], cartons, amount, TAG)

        _copy_rows(raw_cur, "liftings", ("company_id", "day", "dealer_id", "product_id", "cartons", "amount", "source_tag"), _lifting_rows())

        cash_dealers = min(40, cfg.num_dealers)
        _copy_rows(
            raw_cur,
            "dealer_cash",
            ("company_id", "day", "dealer_id", "cash_in", "cash_out", "note", "source_tag"),
            (
                (cid_str, d, dealer_ids[(d_idx + k) % cfg.num_dealers], round(15000.0 + k * 500.0, 2),
                 round(500.0 if k % 5 == 0 else 0.0, 2), "Scale cash entry", TAG)
                for d_idx, d in enumerate(win) for k in range(cash_dealers)
            ),
        )

        # 3. SR assignments, targets, attendance
        _copy_rows(
            raw_cur,
            "sr_assignments",
            ("salesman_id", "day", "company_id", "market_id", "source_tag"),
            (
                (sr_ids[s], d, cid_str, market_ids[(s + d_idx) % cfg.num_markets], TAG)
                for d_idx, d in enumerate(win) for s in range(cfg.num_srs)
            ),
        )

        t_per_sr = min(cfg.targets_per_sr, cfg.num_products)
        _copy_rows(
            raw_cur,
            "sr_targets",
            ("salesman_id", "product_id", "month", "company_id", "target_qty", "source_tag"),
            (
                (sr_ids[s], prod_ids[(s + k) % cfg.num_products], m, cid_str, float(100 + ((s + k) % 5) * 25), TAG)
                for m in months for s in range(cfg.num_srs) for k in range(t_per_sr)
            ),
        )

        late_alerts: list[tuple] = []

        def _attendance_rows() -> Iterator[tuple]:
            for d_idx, d in enumerate(win):
                for s in range(cfg.num_srs):
                    if (s + d_idx) % 17 == 0:
                        continue
                    m_idx = (s + d_idx) % cfg.num_markets
                    mlon, mlat = _market_coords(m_idx)
                    late = (s + d_idx) % 9 == 0
                    minute_offset = 12 + (s % 25) if late else -(2 + (s % 15))
                    ts_utc = (datetime(d.year, d.month, d.day, 9, 0, tzinfo=DHAKA) + timedelta(minutes=minute_offset)).astimezone(timezone.utc)
                    status = "late" if late else "on_time"
                    if late:
                        late_alerts.append((
                            cid_str, d, ts_utc, "late_arrival", sr_ids[s], market_ids[m_idx], None,
                            json.dumps({"minutes_late": minute_offset}), None if d_idx == cfg.days - 1 else ts_utc, TAG,
                        ))
                    yield (sr_ids[s], d, cid_str, ts_utc, "phone_checkin", status, _point_wkt(mlon, mlat), 25.0, TAG)

        _copy_rows(
            raw_cur,
            "attendance",
            ("salesman_id", "day", "company_id", "checked_in_at", "method", "status", "point", "distance_m", "source_tag"),
            _attendance_rows(),
        )

        # 4. Orders -> order_lines + deliveries -> visits (linked via order_id)
        all_daily_visits: list[tuple[int, date, list[tuple]]] = []
        all_daily_orders: list[tuple[int, date, list[tuple]]] = []
        for d_idx, d in enumerate(win):
            v_list = list(iter_daily_visit_specs(cfg, d_idx, d))
            o_list = list(iter_daily_order_specs(cfg, d_idx, d, v_list))
            all_daily_visits.append((d_idx, d, v_list))
            all_daily_orders.append((d_idx, d, o_list))

        def _order_rows() -> Iterator[tuple]:
            for _, d, o_list in all_daily_orders:
                deliv_day = d + timedelta(days=1)
                for _, order_no, sr_idx, m_idx, r_idx, sh_in_r, status, *_ in o_list:
                    shop_id = shops_by_route[r_idx][sh_in_r][0]
                    dealer_id = dealer_ids[m_idx % cfg.num_dealers]
                    yield (cid_str, order_no, sr_ids[sr_idx], shop_id, route_ids[r_idx], dealer_id, d, deliv_day, status, None, TAG)

        _copy_rows(
            raw_cur,
            "orders",
            ("company_id", "order_no", "salesman_id", "shop_id", "route_id", "dealer_id",
             "order_day", "delivery_day", "status", "visit_id", "source_tag"),
            _order_rows(),
        )
        order_id_by_no = dict(
            conn.execute(text("select order_no, id from orders where company_id = :c"), {"c": cid}).all()
        )

        def _order_line_rows() -> Iterator[tuple]:
            for _, _, o_list in all_daily_orders:
                for _, order_no, _, _, _, _, status, p1, q1, p2, q2 in o_list:
                    oid = order_id_by_no[order_no]
                    d1 = q1 if status == "delivered" else (max(1, q1 - 1) if status == "part_delivered" else None)
                    yield (oid, prod_ids[p1], cid_str, q1, prod_ptr[p1], d1, TAG)
                    if p2 is not None:
                        d2 = q2 if status == "delivered" else (max(1, q2 - 1) if status == "part_delivered" else None)
                        yield (oid, prod_ids[p2], cid_str, q2, prod_ptr[p2], d2, TAG)

        _copy_rows(
            raw_cur,
            "order_lines",
            ("order_id", "product_id", "company_id", "qty", "unit_price", "delivered_qty", "source_tag"),
            _order_line_rows(),
        )

        def _delivery_rows() -> Iterator[tuple]:
            for _, d, o_list in all_daily_orders:
                deliv_dt = datetime(d.year, d.month, d.day, 14, 0, tzinfo=DHAKA) + timedelta(days=1)
                deliv_utc = deliv_dt.astimezone(timezone.utc)
                for _, order_no, _, _, _, _, status, p1, q1, p2, q2 in o_list:
                    if status == "placed":
                        continue
                    oid = order_id_by_no[order_no]
                    d1 = q1 if status == "delivered" else max(1, q1 - 1)
                    amt = d1 * prod_ptr[p1]
                    if p2 is not None:
                        d2 = q2 if status == "delivered" else max(1, q2 - 1)
                        amt += d2 * prod_ptr[p2]
                    yield (oid, cid_str, deliv_utc, round(amt, 2), None, TAG)

        _copy_rows(
            raw_cur,
            "deliveries",
            ("order_id", "company_id", "delivered_at", "amount_collected", "entered_by", "source_tag"),
            _delivery_rows(),
        )

        visit_alerts: list[tuple] = []

        def _visit_rows() -> Iterator[tuple]:
            lines_cnt = 2 if cfg.num_products >= 2 else 1
            for (d_idx, d, v_list), (_, _, o_list) in zip(all_daily_visits, all_daily_orders):
                oid_by_v = {rec[0]: order_id_by_no[rec[1]] for rec in o_list}
                for v, sr_idx, m_idx, r_idx, sh_in_r, visit_ts, left_at, dur_min, productive, dist_m in v_list:
                    shop_id, slon, slat = shops_by_route[r_idx][sh_in_r]
                    oid = oid_by_v.get(v)
                    if dur_min < 10 or dur_min > 30:
                        kind = "visit_short" if dur_min < 10 else "visit_long"
                        detail = json.dumps({"minutes": dur_min, "planned_min": 20, "shop": f"Shop {shop_id}"})
                        visit_alerts.append((
                            cid_str, d, left_at, kind, sr_ids[sr_idx], market_ids[m_idx], route_ids[r_idx],
                            detail, None if d_idx == cfg.days - 1 else left_at, TAG,
                        ))
                    yield (
                        cid_str, sr_ids[sr_idx], shop_id, visit_ts, productive,
                        lines_cnt if productive else 0, TAG, left_at, 20, oid, _point_wkt(slon, slat), dist_m,
                    )

        _copy_rows(
            raw_cur,
            "visits",
            ("company_id", "salesman_id", "shop_id", "visit_ts", "productive", "lines", "source_tag",
             "left_at", "planned_min", "order_id", "arrive_point", "distance_m"),
            _visit_rows(),
        )

        # 5. Failed pushes & returns
        failed_alerts: list[tuple] = []

        def _failed_push_rows() -> Iterator[tuple]:
            r_fp = random.Random(cfg.seed + 700)
            for d_idx, d in enumerate(win):
                counts_by_sr: dict[int, int] = {}
                for k in range(cfg.failed_pushes_per_day):
                    sr_idx = (k + d_idx * 7) % cfg.num_srs
                    m_idx = (sr_idx + d_idx) % cfg.num_markets
                    r_idx = m_idx * cfg.routes_per_market + (k % cfg.routes_per_market)
                    shop_id = shops_by_route[r_idx][k % cfg.shops_per_route][0]
                    pid = prod_ids[(k + d_idx) % cfg.num_products]
                    counts_by_sr[sr_idx] = counts_by_sr.get(sr_idx, 0) + 1
                    yield (cid_str, d, sr_ids[sr_idx], shop_id, pid, r_fp.randint(2, 12), None, None, TAG)
                ts_utc = datetime(d.year, d.month, d.day, 16, 45, tzinfo=DHAKA).astimezone(timezone.utc)
                for sr_idx, cnt in counts_by_sr.items():
                    m_idx = (sr_idx + d_idx) % cfg.num_markets
                    failed_alerts.append((
                        cid_str, d, ts_utc, "failed_push", sr_ids[sr_idx], market_ids[m_idx], None,
                        json.dumps({"count": cnt}), None if d_idx == cfg.days - 1 else ts_utc, TAG,
                    ))

        _copy_rows(
            raw_cur,
            "failed_pushes",
            ("company_id", "day", "salesman_id", "shop_id", "product_id", "qty", "order_id", "visit_id", "source_tag"),
            _failed_push_rows(),
        )

        def _return_rows() -> Iterator[tuple]:
            r_ret = random.Random(cfg.seed + 800)
            for d_idx, d in enumerate(win):
                for k in range(cfg.returns_per_day):
                    shop_id = shop_rows[(d_idx * 31 + k) % len(shop_rows)]
                    pid = prod_ids[(d_idx + k) % cfg.num_products]
                    reason = reasons[(d_idx + k) % len(reasons)]
                    role = "dealer" if k % 2 == 0 else "sr"
                    yield (cid_str, d, shop_id, pid, r_ret.randint(1, 10), reason, "Scale return", None, None, role, TAG)

        _copy_rows(
            raw_cur,
            "returns",
            ("company_id", "day", "shop_id", "product_id", "qty", "reason", "note", "order_id", "entered_by", "entered_role", "source_tag"),
            _return_rows(),
        )

        # 6. Location pings & geofence breach alerts
        breach_alerts: list[tuple] = []

        def _ping_rows() -> Iterator[tuple]:
            for d_idx, d in enumerate(win):
                for sr_idx, m_idx, ts, lon, lat, acc, outside in iter_daily_ping_specs(cfg, d_idx, d):
                    if outside:
                        # Keep a few breaches open on the final day so /field/live shows outside_fence=true
                        keep_open = d_idx == cfg.days - 1 and sr_idx % 3 == 0
                        detail = {} if keep_open else {"returned_at": (ts + timedelta(minutes=35)).isoformat()}
                        r_idx = m_idx * cfg.routes_per_market
                        breach_alerts.append((
                            cid_str, d, ts, "geofence_exit", sr_ids[sr_idx], market_ids[m_idx], route_ids[r_idx],
                            json.dumps(detail), None if d_idx == cfg.days - 1 else ts, TAG,
                        ))
                    yield (cid_str, sr_ids[sr_idx], ts, _point_wkt(lon, lat), acc, TAG)

        _copy_rows(
            raw_cur,
            "location_pings",
            ("company_id", "salesman_id", "ts", "point", "accuracy_m", "source_tag"),
            _ping_rows(),
        )

        # 7. Alerts
        all_alerts = [*high_wastage_alerts, *late_alerts, *visit_alerts, *failed_alerts, *breach_alerts]
        _copy_rows(
            raw_cur,
            "alerts",
            ("company_id", "day", "ts", "kind", "salesman_id", "market_id", "route_id", "detail", "seen_at", "source_tag"),
            all_alerts,
        )

        counts = _fetch_counts(conn, cid)

    # Refresh planner stats so EXPLAIN ANALYZE and p95 timings reflect realistic production query plans
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as aconn:
        for tbl in (
            "products", "dealers", "salesmen", "markets", "routes", "shops", "route_shops",
            "production_days", "production_inputs", "production_outputs", "stock_adjustments",
            "liftings", "dealer_cash", "sr_assignments", "sr_targets", "attendance",
            "visits", "orders", "order_lines", "deliveries", "failed_pushes", "returns",
            "location_pings", "alerts",
        ):
            aconn.execute(text(f"ANALYZE {tbl}"))

    return counts


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="python -m simulator.erp.scale_seed", description="Seed advisor-scale ERP data.")
    ap.add_argument("--company", default=DEFAULT_SLUG, help="Target company slug (default: scale-check-demo)")
    ap.add_argument("--seed", type=int, default=DEFAULT_SEED)
    ap.add_argument("--as-of", default=DEFAULT_AS_OF.isoformat(), help="Last day of seeded window (YYYY-MM-DD)")
    ap.add_argument("--days", type=int, default=30)
    ap.add_argument("--visits-per-day", type=int, default=5000)
    ap.add_argument("--pings-per-sr-day", type=int, default=4)
    ap.add_argument("--reset", action="store_true", help="Clear existing data for this company before seeding")
    args = ap.parse_args(argv)

    cfg = ScaleConfig(
        seed=args.seed,
        as_of=date.fromisoformat(args.as_of),
        days=args.days,
        visits_per_day=args.visits_per_day,
        pings_per_sr_day=args.pings_per_sr_day,
    )
    counts = seed_scale_company(get_engine(), args.company, cfg, reset=args.reset)
    for k, v in counts.items():
        print(f"{k}: {v:,}")


if __name__ == "__main__":
    main()
