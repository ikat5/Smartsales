"""Database side of lane C1: the market fence kept in step with its route shops."""
from sqlalchemy import text

from app.erp_config import get_erp_config
from app.field.geofence import auto_fence


def refresh_auto_fence(conn, company_id, market_id) -> None:
    """Rebuild the auto fence of a market from its route shops (FR-GEO-01). An uploaded fence is left alone;
    a market with no located shop has no fence."""
    p = {"m": market_id, "c": company_id}
    if conn.execute(text("select fence_source from markets where id = :m and company_id = :c"), p).scalar() == "upload":
        return
    pts = conn.execute(text("""select distinct st_x(s.geom), st_y(s.geom) from route_shops rs
        join routes r on r.id = rs.route_id join shops s on s.id = rs.shop_id
        where r.market_id = :m and r.company_id = :c and s.company_id = :c and s.geom is not null"""), p).all()
    wkt = auto_fence([(x, y) for x, y in pts], float(get_erp_config()["fence_buffer_m"].value)).wkt if pts else None
    conn.execute(text("""update markets set fence = case when cast(:w as text) is null then null
                         else st_geomfromtext(cast(:w as text), 4326) end,
                         fence_source = case when cast(:w as text) is null then null else 'auto' end
                         where id = :m and company_id = :c"""), {**p, "w": wkt})
