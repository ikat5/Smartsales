"""Shop features that use no target value: attributes, neighbours, population, OSM distances."""

from pathlib import Path

import numpy as np
import pandas as pd
import pyogrio
import shapely
from pyproj import Transformer
from scipy.spatial import cKDTree

RADII_M = (250, 500, 1000)
URBAN_DENSITY_PER_KM2 = 3000  # ASSUMPTION, as in synthetic_effects.yaml
ROAD_CLASSES = ("motorway", "trunk", "primary", "secondary")
METRES = Transformer.from_crs(4326, 32646, always_xy=True)  # UTM 46N covers Bangladesh

CATEGORICAL = [
    "shop_type", "shop_style", "shop_importance", "ss_importance", "place_nature",
    "organizer", "district", "upazila",
]  # fmt: skip
NUMERIC = [
    "visits_per_month", "population_1km", "urban", "gps_exact",
    *(f"shops_{r}m" for r in RADII_M), *(f"same_type_{r}m" for r in RADII_M),
    "market_m", "main_road_m",
]  # fmt: skip
FEATURES = [*CATEGORICAL, *NUMERIC]


def project(longitude: np.ndarray, latitude: np.ndarray) -> np.ndarray:
    x, y = METRES.transform(longitude, latitude)
    return np.column_stack([x, y])


def osm_places(pbf: Path) -> tuple[np.ndarray, np.ndarray]:
    """(market points, points along main roads), in metres."""
    market = 'other_tags LIKE \'%"amenity"=>"marketplace"%\''
    points = pyogrio.read_dataframe(pbf, layer="points", where=market, columns=["osm_id"])
    areas = pyogrio.read_dataframe(
        pbf, layer="multipolygons", where="amenity = 'marketplace'", columns=["osm_id"]
    )
    spots = np.concatenate(
        [points.geometry.to_numpy(), shapely.centroid(areas.geometry.to_numpy())]
    )
    roads = pyogrio.read_dataframe(
        pbf,
        layer="lines",
        where=f"highway IN ({', '.join(repr(c) for c in ROAD_CLASSES)})",
        columns=["highway"],
    )
    dense = shapely.segmentize(roads.geometry.to_numpy(), 0.001)  # about 100 m
    along = shapely.get_coordinates(dense)
    markets = shapely.get_coordinates(spots)
    return project(markets[:, 0], markets[:, 1]), project(along[:, 0], along[:, 1])


def spatial_features(shops: pd.DataFrame, markets: np.ndarray, roads: np.ndarray) -> pd.DataFrame:
    """One row per shop, same order. Shops without real GPS get no neighbour or distance values."""
    out = shops[["shop_code", *CATEGORICAL, "visits_per_month", "population_1km"]].copy()
    exact = (shops["gps_quality"] == "exact").to_numpy()
    out["gps_exact"] = exact.astype(int)
    density = shops["population_1km"] / np.pi  # people within 1 km, per km2
    out["urban"] = np.where(density.isna(), np.nan, density >= URBAN_DENSITY_PER_KM2)
    where = project(
        shops.loc[exact, "longitude"].to_numpy(), shops.loc[exact, "latitude"].to_numpy()
    )
    kinds = shops.loc[exact, "shop_type"].fillna("unknown").to_numpy()
    counts = {f"{p}_{r}m": np.full(len(where), 0) for p in ("shops", "same_type") for r in RADII_M}
    tree = cKDTree(where)
    for r in RADII_M:
        counts[f"shops_{r}m"] = tree.query_ball_point(where, r, return_length=True, workers=-1) - 1
    for kind in np.unique(kinds):
        mine = kinds == kind
        own = cKDTree(where[mine])
        for r in RADII_M:
            found = own.query_ball_point(where[mine], r, return_length=True, workers=-1)
            counts[f"same_type_{r}m"][mine] = found - 1
    for name, values in counts.items():
        out.loc[exact, name] = values
    for name, places in (("market_m", markets), ("main_road_m", roads)):
        if len(places):
            out.loc[exact, name] = cKDTree(places).query(where, workers=-1)[0]
        else:
            out[name] = np.nan
    return out[["shop_code", *FEATURES]]
