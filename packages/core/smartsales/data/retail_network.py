"""Audit and clean the retail-network dataset. No row is dropped without a reason in manual_review.

The dataset's product values are company target projections (PUBLIC_DATASET), not sales.
"""

from dataclasses import dataclass
from typing import Any

import numpy as np
import polars as pl
import shapely
from shapely.geometry.base import BaseGeometry

# Simplified boundaries move edges by tens of metres; ~1 km avoids flagging border shops.
EDGE_DEGREES = 0.01


@dataclass(frozen=True)
class Areas:
    districts: dict[str, BaseGeometry]
    upazila_points: dict[tuple[str, str], tuple[float, float]]  # (district, upazila) -> (lat, lon)


def product_columns(targets: pl.DataFrame) -> list[str]:
    return sorted(
        (c for c in targets.columns if c.startswith("prod_")), key=lambda c: int(c.split("_")[1])
    )


def split_shops(shops: pl.DataFrame) -> tuple[pl.DataFrame, pl.DataFrame]:
    """(kept, manual_review). A missing location is a flag, not a reason to exclude."""
    numbered = shops.with_row_index("row_number", offset=1)
    reason = (
        pl.when(pl.col("shop_code").is_null())
        .then(pl.lit("shop has no shop code"))
        .when(pl.col("shop_code").is_first_distinct().not_())
        .then(pl.lit("duplicate shop code (first row kept)"))
    )
    flagged = numbered.with_columns(reason.alias("reason"))
    kept = flagged.filter(pl.col("reason").is_null()).drop("reason", "row_number")
    return kept, flagged.filter(pl.col("reason").is_not_null())


def split_targets(targets: pl.DataFrame, shops: pl.DataFrame) -> tuple[pl.DataFrame, pl.DataFrame]:
    """(kept, manual_review)."""
    numbered = targets.with_row_index("row_number", offset=1)
    known = pl.col("shop_code").is_in(shops["shop_code"].drop_nulls().implode())
    reason = (
        pl.when(pl.col("shop_code").is_null())
        .then(pl.lit("target row has no shop code"))
        .when(known.not_())
        .then(pl.lit("target shop code is not in the shop table"))
        .when(pl.col("shop_code").is_first_distinct().not_())
        .then(pl.lit("duplicate target row for a shop (first row kept)"))
    )
    flagged = numbered.with_columns(reason.alias("reason"))
    kept = flagged.filter(pl.col("reason").is_null()).drop("reason", "row_number")
    return kept, flagged.filter(pl.col("reason").is_not_null())


def add_visits(shops: pl.DataFrame, default_visits: float) -> pl.DataFrame:
    """freq_type is an anonymised code (freq_N): keep the code; it carries no visit count."""
    target = pl.col("visit_target").cast(pl.Float64)
    return shops.with_columns(
        pl.col("freq_type").str.extract(r"^freq_(\d+)$").cast(pl.Int32).alias("freq_code"),
        target.fill_null(default_visits).alias("visits_per_month"),
        pl.when(target.is_not_null())
        .then(pl.lit("PUBLIC_DATASET visit_target"))
        .otherwise(pl.lit("ASSUMPTION default"))
        .alias("visits_source"),
    )


def _inside(
    lon: np.ndarray, lat: np.ndarray, district: np.ndarray, areas: Areas, buffer: float
) -> tuple[np.ndarray, np.ndarray]:
    """(inside the stated district, district whose polygon contains the point)."""
    stated = np.zeros(len(lon), dtype=bool)
    containing = np.full(len(lon), None, dtype=object)
    for name, polygon in areas.districts.items():
        grown = polygon.buffer(buffer) if buffer else polygon
        shapely.prepare(grown)
        mine = district == name
        stated[mine] = shapely.contains_xy(grown, lon[mine], lat[mine])
        containing[shapely.contains_xy(polygon, lon, lat) & (containing == None)] = name  # noqa: E711
    if buffer:  # points just outside every polygon (coast, river) take the nearby district
        for name, polygon in areas.districts.items():
            near = shapely.contains_xy(polygon.buffer(buffer), lon, lat)
            containing[near & (containing == None)] = name  # noqa: E711
    return stated, containing


def locate(shops: pl.DataFrame, areas: Areas) -> pl.DataFrame:
    """Set gps_quality (exact | imputed_upazila | missing) and the final coordinates."""
    lat = shops["latitude"].cast(pl.Float64).to_numpy()
    lon = shops["longitude"].cast(pl.Float64).to_numpy()
    zila = shops["zila"].to_numpy().astype(object)
    upazila = shops["upazila"].to_numpy().astype(object)
    has_gps = ~(np.isnan(lat) | np.isnan(lon))

    stated, containing = _inside(lon, lat, zila, areas, EDGE_DEGREES)
    no_zila = np.array([z is None for z in zila])
    exact = has_gps & np.where(no_zila, containing != None, stated)  # noqa: E711

    points = [areas.upazila_points.get((z, u)) for z, u in zip(zila, upazila, strict=True)]
    centre_lat = np.array([p[0] if p else np.nan for p in points])
    centre_lon = np.array([p[1] if p else np.nan for p in points])
    imputed = ~exact & ~np.isnan(centre_lat)

    quality = np.where(exact, "exact", np.where(imputed, "imputed_upazila", "missing"))
    return shops.rename(
        {"latitude": "latitude_source", "longitude": "longitude_source"}
    ).with_columns(
        pl.Series("latitude", np.where(exact, lat, centre_lat)).fill_nan(None),
        pl.Series("longitude", np.where(exact, lon, centre_lon)).fill_nan(None),
        pl.Series("gps_quality", quality.astype(str)),
        pl.Series(
            "district", np.where(no_zila & exact, containing, zila).tolist(), dtype=pl.String
        ),
    )


def gps_audit(shops: pl.DataFrame, areas: Areas) -> dict[str, float]:
    """Counts against the unbuffered polygons."""
    gps = shops.drop_nulls(["latitude", "longitude"])
    lat, lon = gps["latitude"].to_numpy(), gps["longitude"].to_numpy()
    zila = gps["zila"].to_numpy().astype(object)
    stated, containing = _inside(lon, lat, zila, areas, 0.0)
    outside = containing == None  # noqa: E711
    has_zila = np.array([z is not None for z in zila])
    wrong = has_zila & ~outside & ~stated
    off_km = [
        shapely.distance(areas.districts[z], shapely.Point(x, y)) * 111
        for z, x, y in zip(zila[wrong], lon[wrong], lat[wrong], strict=True)
    ]
    no_gps = shops["latitude"].is_null() | shops["longitude"].is_null()
    return {
        "shops with GPS": gps.height,
        "GPS outside every district polygon (outside Bangladesh or on an edge)": int(outside.sum()),
        "GPS inside a different district than stated": int(wrong.sum()),
        "largest distance of those from the stated district, km": float(max(off_km, default=0)),
        "shops with a stated district but no GPS": int(
            (no_gps & shops["zila"].is_not_null()).sum()
        ),
        "shops with GPS but no stated district": int((~has_zila).sum()),
    }


def audit(shops: pl.DataFrame, targets: pl.DataFrame, products: pl.DataFrame) -> dict[str, Any]:
    columns = product_columns(targets)
    coded = targets.filter(pl.col("shop_code").is_not_null())
    valued = coded.filter(~pl.all_horizontal(pl.col(columns).is_null())).unique("shop_code")
    with_values = shops.join(valued, on="shop_code", how="semi")
    mismatch = valued.filter((pl.sum_horizontal(columns) - pl.col("total")).abs() > 0.01)
    gps = pl.col("latitude").is_not_null()
    return {
        "shop rows": shops.height,
        "distinct shop codes": shops["shop_code"].n_unique(),
        "duplicate shop codes": shops.height - shops["shop_code"].n_unique(),
        "target rows": targets.height,
        "target rows with no shop code": targets.height - coded.height,
        "target codes not in the shop table": coded.join(shops, on="shop_code", how="anti").height,
        "shops without target values": shops.height - with_values.height,
        "shops with target values": with_values.height,
        "shops with GPS": shops.filter(gps).height,
        "shops with GPS and target values": with_values.filter(gps).height,
        "shops with district and target values": with_values.filter(
            pl.col("zila").is_not_null()
        ).height,
        "product columns in the target table (excluding total)": len(columns),
        "products in product_info": products["product_id"].n_unique(),
        "SKUs in product_info": products["sku_id"].n_unique(),
        "rows where total differs from the sum of products": mismatch.height,
    }


def distributors(shops: pl.DataFrame) -> pl.DataFrame:
    """One candidate end distributor per organizer, at the median of its shops. ASSUMPTION."""
    exact = pl.col("gps_quality") == "exact"
    return (
        shops.filter(pl.col("organizer").is_not_null())
        .group_by("organizer")
        .agg(
            pl.len().alias("shop_count"),
            pl.col("latitude").filter(exact).median().alias("exact_lat"),
            pl.col("longitude").filter(exact).median().alias("exact_lon"),
            pl.col("latitude").median().alias("any_lat"),
            pl.col("longitude").median().alias("any_lon"),
            pl.col("district").drop_nulls().mode().sort().first().alias("main_district"),
        )
        .select(
            "organizer",
            "shop_count",
            "main_district",
            pl.coalesce("exact_lat", "any_lat").alias("latitude"),
            pl.coalesce("exact_lon", "any_lon").alias("longitude"),
            pl.lit("ASSUMPTION").alias("source_label"),
        )
        .sort("organizer")
    )
