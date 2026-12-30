"""What happened to every ordered product, in one query. Ordered, accepted, sent, delivered, refused, cancelled and open are separate numbers:

    ordered = delivered + refused + cancelled + open        sent (dispatched) = delivered + refused

Goods given back after a delivery are in `returns` and belong to a shop and a product, not to one order."""
from app.trade.stock import HOLDS

TRIPS = """(select sum((x->>'delivered')::int)::int d, sum((x->>'returned')::int)::int r, max(t.at) at from delivery_trips t, jsonb_array_elements(t.lines) x
    where t.company_id = h.company_id and t.order_id = h.order_id and t.outcome = 'delivered' and (x->>'product_id')::int = s.product_id)"""
# goods refused at the door before delivery_trips existed
REFUSED = "(select sum(b.qty)::int from returns b where b.company_id = h.company_id and b.order_id = h.order_id and b.product_id = s.product_id and b.status = 'closed')"
ACCEPTED = "(select min(e.ts) from order_events e where e.company_id = h.company_id and e.order_id = h.order_id and e.status = 'placed')"

# add " and ..." conditions on h (shop, dealer, place), s (product) and o (order) behind it
LINES = f"""select h.order_id, o.order_no, h.company_id, h.placed_at, h.order_day, o.delivery_day, o.status, o.rest_open, h.channel, h.late, h.source_tag,
        h.shop_id, h.shop_name, h.shop_type, h.shop_tier, h.upazila_id, h.union_id, h.locality, h.lon, h.lat, h.gps_guessed, h.dealer_id, h.dealer_km, h.salesman_id, h.route_id,
        s.product_id, s.sku, s.name product, s.brand, s.category, s.subcategory, s.pack_type, s.case_size, s.mrp, s.list_price, s.unit_price, s.on_sale, s.launched_on,
        s.promotion_id, s.dealer_stock, s.salesmen_stock, s.company_cartons, a.at accepted_at, x.at delivered_at,
        s.qty ordered, q.approved, q.delivered + q.refused dispatched, q.delivered, q.refused, q.cancelled, s.qty - q.delivered - q.refused - q.cancelled open_qty
    from order_line_snapshots s join order_snapshots h on h.order_id = s.order_id join orders o on o.id = s.order_id
    left join order_lines l on l.order_id = s.order_id and l.product_id = s.product_id
    left join lateral {TRIPS} x on true
    cross join lateral (select {ACCEPTED} at) a
    cross join lateral (select coalesce(x.d, l.delivered_qty, 0) delivered, coalesce(x.r, {REFUSED}, 0) refused,
        case when o.status = 'requested' then null when o.status = 'cancelled' and a.at is null then 0 else coalesce(l.qty, 0) end approved) z
    cross join lateral (select z.*, case o.status when 'requested' then 0 when 'cancelled' then s.qty - z.delivered - z.refused
        else s.qty - coalesce(l.qty, 0) + case when o.status in ('delivered', 'part_delivered') and not o.rest_open then coalesce(l.qty, 0) - z.delivered - z.refused else 0 end end cancelled) q
    where s.company_id = :c"""

LAST = "(select max(e.ts) from order_events e where e.company_id = f.company_id and e.order_id = f.order_id and e.status = any({}))"
BD = "({} at time zone 'Asia/Dhaka')::date"
# every quantity on the day it happened, so a day never knows what came later
DAILY = f"""with f as materialized ({LINES} and h.shop_id = :s),
    d as (
        select order_day as day, product_id, order_id, ordered, ordered * coalesce(unit_price, list_price, 0) ordered_value, ordered * coalesce(list_price, unit_price, 0) list_value,
            0 cancelled, 0 refused, 0 delivered, 0::numeric delivered_value, 0 returned, source_tag from f
        union all select {BD.format("coalesce(accepted_at, placed_at, order_day::timestamp at time zone 'Asia/Dhaka')")}, product_id, null, 0, 0, 0, ordered - approved, 0, 0, 0, 0, source_tag
            from f where status not in ('requested', 'cancelled') and ordered > approved
        union all select coalesce({BD.format(LAST.format("array['cancelled']"))}, order_day), product_id, null, 0, 0, 0, cancelled, 0, 0, 0, 0, source_tag
            from f where status = 'cancelled' and cancelled > 0
        union all select coalesce({BD.format(LAST.format("array['rest_closed', 'delivered', 'part_delivered']"))}, delivery_day), product_id, null, 0, 0, 0,
            approved - delivered - refused, 0, 0, 0, 0, source_tag from f where status in ('delivered', 'part_delivered') and not rest_open and approved > delivered + refused
        union all select {BD.format("t.at")}, f.product_id, null, 0, 0, 0, 0, (x->>'returned')::int, (x->>'delivered')::int, (x->>'delivered')::int * coalesce(f.unit_price, 0), 0, f.source_tag
            from f join delivery_trips t on t.company_id = f.company_id and t.order_id = f.order_id and t.outcome = 'delivered' cross join jsonb_array_elements(t.lines) x
            where (x->>'product_id')::int = f.product_id
        union all select coalesce((select {BD.format("v.delivered_at")} from deliveries v where v.order_id = f.order_id), delivery_day), product_id, null, 0, 0, 0, 0, refused, delivered,
            delivered * coalesce(unit_price, 0), 0, source_tag from f where delivered_at is null and delivered + refused > 0
        union all select coalesce({BD.format("r.decided_at")}, r.day), r.product_id, null, 0, 0, 0, 0, 0, 0, 0, r.qty, r.source_tag from returns r
            where r.company_id = :c and r.shop_id = :s and (r.status = 'approved' or r.status = 'closed' and r.order_id is null))
    insert into shop_product_daily (shop_id, product_id, day, company_id, orders, ordered_qty, ordered_value, list_value, cancelled_qty, refused_qty, delivered_qty, delivered_value, returned_qty, source_tag)
    select :s, product_id, day, :c, count(distinct order_id), sum(ordered), sum(ordered_value), sum(list_value), sum(cancelled), sum(refused), sum(delivered), sum(delivered_value), sum(returned),
        case when bool_or(source_tag = 'simulated') then 'simulated' when bool_or(source_tag <> 'real') then 'estimated' else 'real' end
    from d group by product_id, day having sum(ordered) + sum(cancelled) + sum(refused) + sum(delivered) + sum(returned) > 0"""

_HOLD = ", ".join(f"'{h}'" for h in HOLDS if h != "damaged")
# The dealer's stock of a product after each day with a move; it stays so until `until`. Pieces in the store and with the salesmen, without damaged goods.
STOCK_DAYS = f"""select *, closing - net opening, closing <= 0 stockout, lead(day) over (partition by dealer_id, product_id order by day) until from (
        select dealer_id, product_id, day, net, received, delivered, sum(net) over (partition by dealer_id, product_id order by day)::int closing from (
            select m.dealer_id, m.product_id, {BD.format("m.at")} as day, sum(case when m.dst in ({_HOLD}) then m.qty else 0 end - case when m.src in ({_HOLD}) then m.qty else 0 end)::int net,
                sum(case when m.src = 'company' then m.qty else 0 end)::int received, sum(case when m.kind = 'deliver' then m.qty else 0 end)::int delivered
            from stock_moves m where m.company_id = :c {{}} group by 1, 2, 3) a) b"""
