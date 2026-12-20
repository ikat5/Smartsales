"""Demo data of lane B (B4): a few simulated orders for tomorrow on each demo route, so a dealer's inbox shows something.

Runs after the field seeder (markets, routes, SRs) and the factory seeder (priced products). A second run on the same day changes nothing."""
from datetime import date, timedelta

from sqlalchemy import text

from app.clock import DHAKA, now

SHOPS_PER_ROUTE = 3


def seed(conn, company_id, today: date | None = None) -> dict[str, int]:
    day = today or now().astimezone(DHAKA).date()
    sr = conn.execute(text("select min(id) from salesmen where company_id = :c and ext_id like 'DEMO-SR-%'"), {"c": company_id}).scalar()
    prods = conn.execute(text("select id, ptr from products where company_id = :c and ptr is not null order by id limit 2"), {"c": company_id}).all()
    shops = conn.execute(text("""select rs.shop_id, rs.route_id, m.dealer_id from route_shops rs join routes r on r.id = rs.route_id
        join markets m on m.id = r.market_id where rs.company_id = :c and m.dealer_id is not null and m.source_tag = 'simulated'
        and rs.seq <= :n order by r.id, rs.seq"""), {"c": company_id, "n": SHOPS_PER_ROUTE}).all()
    out = {"orders": 0, "order_lines": 0}
    if not (sr and prods and shops):
        return {}
    for shop, route, dealer in shops:
        oid = conn.execute(text("""insert into orders (company_id, order_no, salesman_id, shop_id, route_id, dealer_id, order_day, delivery_day, source_tag)
                values (:c, :no, :sr, :s, :r, :d, :day, :dd, 'simulated') on conflict (company_id, order_no) do nothing returning id"""),
                           dict(c=company_id, no=f"DEMO-{day:%y%m%d}-{shop}", sr=sr, s=shop, r=route, d=dealer, day=day, dd=day + timedelta(days=1))).scalar()
        if oid is None:
            continue
        out["orders"] += 1
        for i, (pid, ptr) in enumerate(prods):
            out["order_lines"] += conn.execute(text("""insert into order_lines (order_id, product_id, company_id, qty, unit_price, source_tag)
                    values (:o, :p, :c, :q, :pr, 'simulated')"""), dict(o=oid, p=pid, c=company_id, q=6 * (1 + (shop + i) % 4), pr=ptr)).rowcount
    return out
