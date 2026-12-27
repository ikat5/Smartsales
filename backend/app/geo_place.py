"""What we know about a point on the map: its area from the official boundaries and the nearest known place. Nothing leaves our server."""
from sqlalchemy import text

from app.erp_config import get_erp_config

POINT = "st_setsrid(st_point(:x, :y), 4326)"
UNIT_SQL = f"""select b.id, b.level, b.name, p.level parent_level, p.name parent, u.name upazila, d.name district, v.name division
    from admin_units b left join admin_units p on p.id = b.parent_id left join admin_units u on u.id = b.upazila_id and u.level = 'upazila'
    left join admin_units d on d.id = b.district_id left join admin_units v on v.level = 'division'
    where b.is_base_unit and st_intersects(b.geom, {POINT}) limit 1"""
# the box (in degrees, a little too large) lets the index work; the metres decide
NEAR_SQL = f"""select name, kind, m from (
      select name, kind, st_distance(geom::geography, {POINT}::geography) m from localities where geom && st_expand({POINT}, :deg)
      union all select name, category, st_distance(geom::geography, {POINT}::geography) from pois where name is not null
        and category in ('market', 'mall') and geom && st_expand({POINT}, :deg)) x where m <= :most order by m limit 1"""


def address_of(place: dict) -> str:
    """A first text for the address field, from the smallest area to the largest; each name once."""
    near = place["near"] and place["near"]["name"]
    return ", ".join(dict.fromkeys(x for x in (near, place["area"], place["upazila"] or place["city"], place["district"]) if x))


def describe(conn, lon: float, lat: float) -> dict:
    """`known` is false outside the boundaries we have: the user then writes the address, and a shop cannot be stored there."""
    p = {"x": lon, "y": lat, "most": float(get_erp_config()["place_near_m"].value)}
    p["deg"] = p["most"] / 95_000  # a degree of longitude is at least 95 km here
    u = conn.execute(text(UNIT_SQL), p).mappings().first()
    near = conn.execute(text(NEAR_SQL), p).mappings().first()
    out = dict(lon=lon, lat=lat, known=u is not None, level=u and u["level"], area=u and u["name"], upazila=u and u["upazila"],
               city=u["parent"] if u and u["parent_level"] == "city_corporation" else None, district=u and u["district"], division=u and u["division"],
               near=near and dict(name=near["name"], kind=near["kind"], m=round(near["m"])))
    return out | dict(address=address_of(out) if u else "")
