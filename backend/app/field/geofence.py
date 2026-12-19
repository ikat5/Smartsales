"""Market fences and daily SR assignments as pure functions: no database, no HTTP (lane C, ticket C1)."""
import math
from datetime import date

from shapely.affinity import affine_transform
from shapely.geometry import MultiPoint, Polygon, shape

M_PER_DEG_LAT = 110_574.0
M_PER_DEG_LON_AT_EQUATOR = 111_320.0


def _check_position(lon, lat) -> None:
    ok = all(isinstance(v, (int, float)) and math.isfinite(v) for v in (lon, lat))
    if not (ok and -180 <= lon <= 180 and -90 <= lat <= 90):
        raise ValueError(f"Bad coordinate ({lon}, {lat}): longitude must be -180..180 and latitude -90..90.")


def auto_fence(points: list[tuple[float, float]], buffer_m: float) -> Polygon:
    """Convex hull of the route shops (lon, lat), grown by `buffer_m` metres. One or two shops still give a polygon."""
    if buffer_m <= 0:
        raise ValueError("The fence buffer must be more than 0 metres.")
    if not points:
        raise ValueError("A fence needs at least one shop with a location: add route shops to the market first.")
    for lon, lat in points:
        _check_position(lon, lat)
    lon0 = sum(p[0] for p in points) / len(points)
    lat0 = sum(p[1] for p in points) / len(points)
    kx, ky = M_PER_DEG_LON_AT_EQUATOR * math.cos(math.radians(lat0)), M_PER_DEG_LAT  # shortcut: flat local grid, fine for one market
    hull = affine_transform(MultiPoint(points).convex_hull, [kx, 0, 0, ky, -lon0 * kx, -lat0 * ky])  # to metres
    return affine_transform(hull.buffer(buffer_m), [1 / kx, 0, 0, 1 / ky, lon0, lat0])  # back to degrees


def _positions(coords):
    if coords and isinstance(coords[0], (int, float)):
        yield coords
    else:
        for c in coords:
            yield from _positions(c)


def parse_fence_geojson(obj) -> Polygon:
    """The one polygon in an uploaded GeoJSON (Polygon, Feature, or FeatureCollection of one). Anything else is rejected."""
    if not isinstance(obj, dict) or "type" not in obj:
        raise ValueError("This is not GeoJSON: expected an object with a `type`.")
    if obj["type"] == "FeatureCollection":
        feats = obj.get("features")
        if not isinstance(feats, list) or len(feats) != 1:
            raise ValueError("The file must hold exactly one polygon (one fence per market).")
        obj = feats[0]
    if isinstance(obj, dict) and obj.get("type") == "Feature":
        obj = obj.get("geometry")
    if not isinstance(obj, dict) or "type" not in obj:
        raise ValueError("This is not GeoJSON: the feature has no geometry.")
    if obj["type"] == "MultiPolygon":
        raise ValueError("The fence must be one polygon, not several (MultiPolygon).")
    if obj["type"] != "Polygon":
        raise ValueError(f"The fence must be a polygon, not a {obj['type']}.")
    coords = obj.get("coordinates")
    if not isinstance(coords, list):
        raise ValueError("The polygon is invalid: it has no coordinates.")
    try:
        for p in _positions(coords):
            _check_position(*p[:2])
        poly = shape(obj)
    except (ValueError, TypeError, IndexError) as e:
        if "coordinate" in str(e):
            raise
        raise ValueError(f"The polygon is invalid: {e}") from e
    if poly.is_empty:
        raise ValueError("The polygon is invalid: it is empty.")
    if not poly.is_valid:
        from shapely.validation import explain_validity
        raise ValueError(f"The polygon is invalid: {explain_validity(poly)}.")
    return poly


def check_assignments(rows: list[tuple[str, str, str]]) -> tuple[list[tuple[str, str, str]], list[tuple[int, str]]]:
    """Rows are (salesman, day, market). Returns (clean rows, [(row number, problem)]); row numbers start at 1.

    An SR works one market per day: a repeated identical row is dropped, a different market for the same SR and day is an error.
    """
    seen: dict[tuple[str, str], tuple[str, int]] = {}
    clean, errors = [], []
    for n, (sr, day, market) in enumerate(rows, start=1):
        sr, day, market = (str(v or "").strip() for v in (sr, day, market))
        if not (sr and day and market):
            errors.append((n, "salesman, date and market are all required"))
            continue
        try:
            day = date.fromisoformat(day).isoformat()
        except ValueError:
            errors.append((n, f"'{day}' is not a date; use YYYY-MM-DD"))
            continue
        first = seen.get((sr, day))
        if first is None:
            seen[sr, day] = (market, n)
            clean.append((sr, day, market))
        elif first[0] != market:
            errors.append((n, f"{sr} is already on market {first[0]} on {day} (row {first[1]}); one market per SR per day"))
    return clean, errors
