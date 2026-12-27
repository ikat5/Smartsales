"""Numbered invoices (ORD-007). An invoice is one delivery, computed from its record, so it is the same every time it is opened."""
from fastapi import HTTPException
from sqlalchemy import text


def for_order(conn, cid, order_id: int, dealer_id: int | None = None, shop_id: int | None = None) -> dict:
    """The invoices of one order: one for each delivery that brought goods. 404 outside the caller's own dealer or shop."""
    o = conn.execute(text("""select o.id, o.order_no, o.order_day, o.shop_id, coalesce(s.name, s.ext_id) shop, s.owner_name, s.phone shop_phone, d.name dealer, d.phone dealer_phone,
            d.address dealer_address, c.name company, o.source_tag from orders o join shops s on s.id = o.shop_id join companies c on c.id = o.company_id
        left join routes r on r.id = o.route_id left join markets k on k.id = r.market_id left join dealers d on d.id = coalesce(o.dealer_id, k.dealer_id)
        where o.id = :o and o.company_id = :c and (cast(:d as int) is null or d.id = :d) and (cast(:s as bigint) is null or o.shop_id = :s)"""),
                     {"o": order_id, "c": cid, "d": dealer_id, "s": shop_id}).mappings().first()
    if o is None:
        raise HTTPException(404, "Order not found.")
    items = {r["product_id"]: r for r in conn.execute(text("""select l.product_id, p.sku, p.name, l.unit_price, l.delivered_qty from order_lines l join products p on p.id = l.product_id
        where l.order_id = :o order by p.name"""), {"o": order_id}).mappings()}
    trips = [(t.at, {x["product_id"]: x["delivered"] for x in t.lines}, t.amount_collected, t.method) for t in conn.execute(text(
        "select at, lines, amount_collected, method from delivery_trips where order_id = :o and outcome = 'delivered' order by at, id"), {"o": order_id})]
    if not trips:  # delivered before each try had its own record
        trips = [(v.delivered_at, {i: x["delivered_qty"] or 0 for i, x in items.items()}, v.amount_collected, None) for v in conn.execute(text(
            "select delivered_at, amount_collected from deliveries where order_id = :o"), {"o": order_id})]
    out = []
    for at, got, paid, how in trips:
        lines = [{"product_id": i, "sku": x["sku"], "name": x["name"], "qty": got[i], "unit_price": float(x["unit_price"]), "amount": float(x["unit_price"] * got[i])}
                 for i, x in items.items() if got.get(i)]
        if lines:
            out.append({"number": f"{o['order_no']}/{len(out) + 1}", "at": at, "lines": lines, "total": float(sum(x["unit_price"] * got.get(i, 0) for i, x in items.items())),
                        "paid": None if paid is None else float(paid), "method": how})
    return {"order": dict(o), "invoices": out}
