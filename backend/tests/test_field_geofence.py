"""C1: market fences and daily assignments, as pure functions (FR-GEO-01/02, FR-ORD-03)."""
import math

import pytest
from shapely.geometry import Point, Polygon, shape

from app.field.geofence import auto_fence, check_assignments, parse_fence_geojson

SYLHET = (91.87, 24.90)


def metres_between(a, b):
    """Great-circle distance in metres, independent of the code under test."""
    (lo1, la1), (lo2, la2) = [(math.radians(x), math.radians(y)) for x, y in (a, b)]
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * 6371008.8 * math.asin(math.sqrt(h))


def grid(n, step=0.002):
    return [(SYLHET[0] + (i % 10) * step, SYLHET[1] + (i // 10) * step) for i in range(n)]


# ---------- auto fence ----------


def test_fence_contains_every_shop_of_a_market_with_two_routes_of_fifty():
    shops = grid(100)
    fence = auto_fence(shops, 300)
    assert isinstance(fence, Polygon) and fence.is_valid
    assert all(fence.contains(Point(p)) for p in shops)


def test_fence_reaches_the_buffer_distance_beyond_the_outermost_shop():
    shops = [(91.87, 24.90), (91.88, 24.90), (91.88, 24.91)]
    fence = auto_fence(shops, 300)
    east_edge = max(x for x, _ in fence.exterior.coords)
    assert metres_between((91.88, 24.90), (east_edge, 24.90)) == pytest.approx(300, abs=15)  # within 5 %
    assert not fence.contains(Point(91.88 + 0.004, 24.90))  # about 400 m east is outside


@pytest.mark.parametrize("n", [1, 2])
def test_a_market_with_fewer_than_three_shops_still_gets_a_valid_polygon(n):
    shops = grid(n)
    fence = auto_fence(shops, 300)
    assert isinstance(fence, Polygon) and fence.is_valid and not fence.is_empty
    assert all(fence.contains(Point(p)) for p in shops)


def test_collinear_shops_get_a_valid_polygon():
    shops = [(SYLHET[0] + i * 0.001, SYLHET[1]) for i in range(5)]
    assert auto_fence(shops, 300).is_valid


def test_duplicate_shop_points_do_not_break_the_fence():
    assert auto_fence([SYLHET] * 4, 300).is_valid


def test_no_shops_is_an_error_that_says_what_to_do():
    with pytest.raises(ValueError, match="route shops"):
        auto_fence([], 300)


@pytest.mark.parametrize("bad", [(200, 24.9), (91.8, 95), (float("nan"), 24.9)])
def test_coordinates_outside_the_world_are_rejected(bad):
    with pytest.raises(ValueError, match="coordinate"):
        auto_fence([SYLHET, bad], 300)


@pytest.mark.parametrize("buffer_m", [0, -5])
def test_buffer_must_be_positive(buffer_m):
    with pytest.raises(ValueError, match="buffer"):
        auto_fence([SYLHET], buffer_m)


# ---------- uploaded GeoJSON fence ----------

SQUARE = {"type": "Polygon", "coordinates": [[[91.8, 24.8], [91.9, 24.8], [91.9, 24.9], [91.8, 24.9], [91.8, 24.8]]]}


def test_a_plain_polygon_is_accepted():
    assert parse_fence_geojson(SQUARE).equals(shape(SQUARE))


def test_a_feature_and_a_one_feature_collection_are_accepted():
    feature = {"type": "Feature", "properties": {}, "geometry": SQUARE}
    assert parse_fence_geojson(feature).equals(shape(SQUARE))
    assert parse_fence_geojson({"type": "FeatureCollection", "features": [feature]}).equals(shape(SQUARE))


@pytest.mark.parametrize("obj,msg", [
    ({"type": "Point", "coordinates": [91.8, 24.8]}, "polygon"),
    ({"type": "LineString", "coordinates": [[91.8, 24.8], [91.9, 24.9]]}, "polygon"),
    ({"type": "MultiPolygon", "coordinates": [SQUARE["coordinates"]]}, "one polygon"),
    ({"type": "FeatureCollection", "features": []}, "one polygon"),
    ({"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": SQUARE}] * 2}, "one polygon"),
    ({"type": "Polygon", "coordinates": [[[91.8, 24.8], [91.9, 24.9], [91.9, 24.8], [91.8, 24.9], [91.8, 24.8]]]}, "invalid"),
    ({"type": "Polygon", "coordinates": [[[91.8, 24.8], [91.9, 24.8], [91.8, 24.8]]]}, "invalid"),
    ({"type": "Polygon", "coordinates": []}, "invalid"),
    ({"type": "Polygon", "coordinates": [[[191.8, 24.8], [191.9, 24.8], [191.9, 24.9], [191.8, 24.8]]]}, "coordinate"),
    ({"type": "Polygon"}, "invalid"),
    ({"hello": "world"}, "GeoJSON"),
    ([], "GeoJSON"),
    (None, "GeoJSON"),
])
def test_bad_fence_uploads_are_rejected_with_a_reason(obj, msg):
    with pytest.raises(ValueError, match=msg):
        parse_fence_geojson(obj)


# ---------- daily assignments ----------


def test_one_market_per_sr_per_day_and_a_repeated_row_is_harmless():
    rows = [("sr1", "2026-12-21", "m1"), ("sr1", "2026-12-22", "m2"), ("sr2", "2026-12-21", "m1"), ("sr1", "2026-12-21", "m1")]
    clean, errors = check_assignments(rows)
    assert errors == [] and sorted(clean) == [("sr1", "2026-12-21", "m1"), ("sr1", "2026-12-22", "m2"), ("sr2", "2026-12-21", "m1")]


def test_the_same_sr_on_two_markets_the_same_day_is_reported_with_both_row_numbers():
    rows = [("sr1", "2026-12-21", "m1"), ("sr2", "2026-12-21", "m1"), ("sr1", "2026-12-21", "m2")]
    clean, errors = check_assignments(rows)
    assert errors == [(3, "sr1 is already on market m1 on 2026-12-21 (row 1); one market per SR per day")]
    assert ("sr1", "2026-12-21", "m2") not in clean


def test_blank_fields_are_reported_per_row():
    clean, errors = check_assignments([("sr1", "", "m1"), ("", "2026-12-21", "m1"), ("sr1", "2026-12-21", " ")])
    assert clean == [] and [row for row, _ in errors] == [1, 2, 3]


def test_a_bad_date_is_reported():
    clean, errors = check_assignments([("sr1", "21/12/2026", "m1")])
    assert clean == [] and errors[0][0] == 1 and "date" in errors[0][1]


def test_five_hundred_assignments_in_one_file():
    rows = [(f"sr{i % 50}", f"2026-12-{1 + i // 50:02d}", f"m{i % 7}") for i in range(500)]
    clean, errors = check_assignments(rows)
    assert errors == [] and len(clean) == 500
