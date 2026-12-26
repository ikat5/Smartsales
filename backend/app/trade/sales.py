"""Detail rows and rules of the sales reports: SR orders (RPT-07), top sellers per route (RPT-08), failed pushes (RPT-09).

Ordered = lines of orders that are not cancelled and not waiting for the dealer's answer, in pieces, at the price stored on the line.
The market of a row is the market of its route; without a route, the market the SR was assigned to that day.
"""
import pandas as pd

from app.report_frame import SHOP_REGION, Column, Report, market_region, weakest_tag

ORDERED_SQL = f"""
    select o.order_day as day, o.id order_id, o.salesman_id sr_id, coalesce(m.name, 'Shop order') sr, m.phone sr_phone,
           k.id market_id, k.name market, {SHOP_REGION} region, r.id route_id, r.name route,
           s.name shop, s.phone shop_phone, p.name product, p.sku, l.qty, l.qty * l.unit_price as value, l.source_tag
    from orders o
    join order_lines l on l.order_id = o.id and l.company_id = o.company_id
    join products p on p.id = l.product_id and p.company_id = o.company_id
    left join salesmen m on m.id = o.salesman_id and m.company_id = o.company_id
    join shops s on s.id = o.shop_id and s.company_id = o.company_id
    left join routes r on r.id = o.route_id and r.company_id = o.company_id
    left join sr_assignments a on a.salesman_id = o.salesman_id and a.day = o.order_day and a.company_id = o.company_id
    left join markets k on k.id = coalesce(r.market_id, a.market_id) and k.company_id = o.company_id
    where o.company_id = :cid and o.status not in ('cancelled', 'requested') and o.order_day between :date_from and :date_to"""

# SRs sent to a market who have no order that day: they must show with 0, not disappear.
NO_ORDER_SQL = f"""
    select a.day, a.salesman_id sr_id, m.name sr, m.phone sr_phone, k.id market_id, k.name market,
           {market_region("a.market_id", "a.company_id")} region, null as order_id, 0 as qty, 0 as value,
           a.source_tag
    from sr_assignments a
    join salesmen m on m.id = a.salesman_id and m.company_id = a.company_id
    join markets k on k.id = a.market_id and k.company_id = a.company_id
    where a.company_id = :cid and a.day between :date_from and :date_to
      and not exists (select 1 from orders o join order_lines l on l.order_id = o.id where o.company_id = a.company_id
                      and o.salesman_id = a.salesman_id and o.order_day = a.day and o.status <> 'cancelled')"""

FAILED_SQL = f"""
    select f.day, f.salesman_id sr_id, f.salesman_id srs, m.name sr, m.phone sr_phone, k.id market_id, k.name market,
           {SHOP_REGION} region, f.shop_id shops, s.name shop, s.phone shop_phone, p.name product, p.sku, f.qty,
           f.source_tag
    from failed_pushes f
    join products p on p.id = f.product_id and p.company_id = f.company_id
    join salesmen m on m.id = f.salesman_id and m.company_id = f.company_id
    join shops s on s.id = f.shop_id and s.company_id = f.company_id
    left join orders o on o.id = f.order_id and o.company_id = f.company_id
    left join routes r on r.id = o.route_id and r.company_id = f.company_id
    left join sr_assignments a on a.salesman_id = f.salesman_id and a.day = f.day and a.company_id = f.company_id
    left join markets k on k.id = coalesce(r.market_id, a.market_id) and k.company_id = f.company_id
    where f.company_id = :cid and f.day between :date_from and :date_to"""

PRODUCT = [Column("product", "Product"), Column("sku", "Code")]
PIECES, VALUE = Column("qty", "Pieces", "number"), Column("value", "Order value", "money")
ORDERS = Column("order_id", "Orders", "number", agg="nunique")

SR_ORDERS = Report("sr-orders", keys=[Column("market", "Market")], measures=[ORDERS, PIECES, VALUE], top="value")
PRODUCTS = Report("products-ordered", keys=PRODUCT, measures=[PIECES, ORDERS, VALUE], top="qty")
TOP_SELLERS = Report("top-sellers", keys=[Column("market", "Market"), Column("route", "Route"),
                                          Column("place", "Place", "number"), *PRODUCT], measures=[PIECES, VALUE])
FAILED_PUSHES = Report("failed-pushes", keys=PRODUCT,
                       measures=[Column("shops", "Shops refused", "number", agg="nunique"),
                                 Column("srs", "SRs who tried", "number", agg="nunique"), PIECES], top="shops")


def top_sellers(lines: pd.DataFrame, n: int = 3) -> pd.DataFrame:
    """The `n` most ordered products of each route, in pieces; equal quantities go by product name, then code."""
    route = ["route_id", "route", "market"]
    on_route = lines[lines.route_id.notna()]
    if on_route.empty:
        return pd.DataFrame(columns=[*route, "product", "sku", "qty", "value", "source_tag", "place"])
    out = on_route.groupby([*route, "product", "sku"], as_index=False, dropna=False).agg(
        qty=("qty", "sum"), value=("value", "sum"), source_tag=("source_tag", weakest_tag))
    out = out.sort_values(["route_id", "qty", "product", "sku"], ascending=[True, False, True, True])
    out["place"] = out.groupby("route_id").cumcount() + 1
    return out[out.place <= n]
