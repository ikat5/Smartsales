"""Numbers over a period (DEAL-006, FIELD-006) and the company's view of its dealers. All from deliveries, ledger and orders; nothing is stored."""
from datetime import date, datetime, timedelta

from sqlalchemy import text

from app.trade import stock

GOODS = """(select t.id, (t.at at time zone 'Asia/Dhaka')::date as day, o.shop_id, t.salesman_id, (x->>'product_id')::int product_id, (x->>'delivered')::int qty,
        (x->>'delivered')::int * l.unit_price amount from delivery_trips t join orders o on o.id = t.order_id left join routes r on r.id = o.route_id
        left join markets k on k.id = r.market_id cross join lateral jsonb_array_elements(t.lines) x
        join order_lines l on l.order_id = o.id and l.product_id = (x->>'product_id')::int
    where t.company_id = :c and coalesce(o.dealer_id, k.dealer_id) = :d and t.outcome = 'delivered' and (t.at at time zone 'Asia/Dhaka')::date between :a and :b)"""


def dealer(conn, cid, dealer_id: int, a: date, b: date) -> dict:
    p = {"c": cid, "d": dealer_id, "a": a, "b": b}

    def rows(sql):
        return [{k: float(v) if k in ("amount",) else v for k, v in r.items()} for r in conn.execute(text(sql), p).mappings()]
    products = rows(f"select p.name, sum(g.qty)::int qty, sum(g.amount) amount from {GOODS} g join products p on p.id = g.product_id group by p.id, p.name having sum(g.qty) > 0 order by 3 desc, 1")
    shops = rows(f"select coalesce(s.name, s.ext_id) as name, sum(g.qty)::int qty, sum(g.amount) amount from {GOODS} g join shops s on s.id = g.shop_id group by s.id having sum(g.qty) > 0 order by 3 desc, 1 limit 100")
    men = rows(f"select coalesce(m.name, m.ext_id) as name, count(distinct g.id)::int trips, sum(g.amount) amount from {GOODS} g left join salesmen m on m.id = g.salesman_id group by m.id order by 3 desc")
    money = rows("""select method, sum(amount) amount from (select coalesce(g.method, 'cash') as method, g.paid amount from shop_ledger g where g.company_id = :c and g.dealer_id = :d
              and g.day between :a and :b and g.paid <> 0 and coalesce(g.method, 'cash') not in ('return', 'adjust')
            union all select coalesce(t.method, 'cash'), t.amount_collected from delivery_trips t join orders o on o.id = t.order_id left join routes r on r.id = o.route_id
              left join markets k on k.id = r.market_id where t.company_id = :c and coalesce(o.dealer_id, k.dealer_id) = :d and t.amount_collected <> 0
              and (t.at at time zone 'Asia/Dhaka')::date between :a and :b) x group by method having sum(amount) <> 0 order by 2 desc""")
    n = conn.execute(text("""select
        (select coalesce(sum(g.paid), 0) from shop_ledger g where g.company_id = :c and g.dealer_id = :d and g.day between :a and :b and g.method in ('return', 'adjust')) credits,
        (select coalesce(sum(g.due_added), 0) from shop_ledger g where g.company_id = :c and g.dealer_id = :d and g.day between :a and :b) older,
        (select count(*) from delivery_trips t join orders o on o.id = t.order_id where t.company_id = :c and o.dealer_id = :d and t.outcome = 'failed'
           and (t.at at time zone 'Asia/Dhaka')::date between :a and :b) failed,
        (select count(*) from orders o where o.company_id = :c and o.dealer_id = :d and o.order_day between :a and :b) orders,
        (select count(*) from orders o where o.company_id = :c and o.dealer_id = :d and o.order_day between :a and :b and o.status = 'cancelled') cancelled"""), p).mappings().one()
    return {"date_from": a, "date_to": b, "sales": round(sum(x["amount"] for x in products), 2), "collected": round(sum(x["amount"] for x in money), 2), "credits": float(n["credits"]),
            "older_dues": float(n["older"]), "orders": n["orders"], "cancelled": n["cancelled"], "failed": n["failed"], "products": products, "shops": shops, "salesmen": men, "money": money}


def salesman_month(conn, cid, salesman_id: int, day: date) -> dict:
    """This month: target and delivered pieces of the salesman's own orders (the rule of the target report), visits and money taken."""
    p = {"c": cid, "s": salesman_id, "a": day.replace(day=1), "b": day}
    rows = conn.execute(text("""select p.id product_id, p.name, coalesce(t.q, 0)::float8 target, coalesce(o.q, 0)::float8 delivered, coalesce(o.v, 0)::float8 amount from products p
        left join (select product_id, sum(target_qty) q from sr_targets where company_id = :c and salesman_id = :s and month = :a group by 1) t on t.product_id = p.id
        left join (select l.product_id, sum(coalesce(l.delivered_qty, 0)) q, sum(coalesce(l.delivered_qty, 0) * l.unit_price) v from orders o join order_lines l on l.order_id = o.id
          where o.company_id = :c and o.salesman_id = :s and o.status not in ('cancelled', 'requested') and o.order_day between :a and :b group by 1) o on o.product_id = p.id
        where p.company_id = :c and (t.q > 0 or o.q > 0) order by p.name"""), p).mappings().all()
    n = conn.execute(text("""select count(*) visits, count(*) filter (where productive) orders from visits where company_id = :c and salesman_id = :s and left_at is not null
        and (visit_ts at time zone 'Asia/Dhaka')::date between :a and :b"""), p).mappings().one()
    money = conn.execute(text("""select coalesce((select sum(g.paid) from shop_ledger g where g.company_id = :c and g.salesman_id = :s and g.day between :a and :b), 0)
        + coalesce((select sum(t.amount_collected) from delivery_trips t where t.company_id = :c and t.salesman_id = :s and (t.at at time zone 'Asia/Dhaka')::date between :a and :b), 0)"""), p).scalar()
    return {"month": p["a"], "products": [dict(r) for r in rows], "amount": round(sum(r["amount"] for r in rows), 2), "visits": n["visits"], "visits_with_order": n["orders"], "collected": float(money)}


def company(conn, cid, day: date, at: datetime) -> dict:
    """One row per dealer: what waits, what is late, what shops owe, what runs out."""
    p = {"c": cid, "day": day, "a": day - timedelta(days=29)}
    out = [dict(r) | {"sales": float(r["sales"]), "owed": float(r["owed"]), "overdue": float(r["overdue"])} for r in conn.execute(text("""
        with o as (select o.*, coalesce(o.dealer_id, k.dealer_id) did from orders o left join routes r on r.id = o.route_id left join markets k on k.id = r.market_id where o.company_id = :c),
        b as (select did, shop_id, sum(amount) owed from (
            select o.did, o.shop_id, (select coalesce(sum(l.delivered_qty * l.unit_price), 0) from order_lines l where l.order_id = o.id) - v.amount_collected amount
              from deliveries v join o on o.id = v.order_id
            union all select dealer_id, shop_id, due_added - paid from shop_ledger where company_id = :c) x group by did, shop_id)
        select d.id, d.name, d.phone,
          (select count(*) from o where o.did = d.id and o.status = 'requested') waiting,
          (select count(*) from o where o.did = d.id and (o.status = 'placed' or o.rest_open) and o.delivery_day < :day) late,
          (select coalesce(sum(l.delivered_qty * l.unit_price), 0) from o join order_lines l on l.order_id = o.id join deliveries v on v.order_id = o.id
             where o.did = d.id and (v.delivered_at at time zone 'Asia/Dhaka')::date between :a and :day) sales,
          (select coalesce(sum(b.owed), 0) from b where b.did = d.id and b.owed > 0) owed,
          (select coalesce(sum(b.owed), 0) from b where b.did = d.id and b.owed > 0 and exists (select 1 from shop_ledger g where g.dealer_id = d.id and g.shop_id = b.shop_id
             and g.closed_at is null and g.promised_day < :day)) overdue,
          (select count(*) from returns t where t.dealer_id = d.id and t.status = 'requested') returns,
          (select count(*) from sr_closings z where z.dealer_id = d.id and z.accepted_at is null) closings,
          (select count(*) from shop_messages g where g.dealer_id = d.id and g.status = 'open') messages
        from dealers d where d.company_id = :c and d.removed_at is null order by d.name, d.id"""), p).mappings()]
    for r in out:
        r["low_stock"] = [x["name"] for x in stock.view(conn, cid, r["id"], at)["products"] if x["low"]] if stock.tracked(conn, cid, r["id"]) else None
    return {"day": day, "dealers": out}


def audit(conn, cid, limit: int = 200) -> list[dict]:
    """Who did what with orders, money, stock and prices, the newest first."""
    return [dict(r) | {"amount": None if r["amount"] is None else float(r["amount"])} for r in conn.execute(text("""
        select x.at, x.kind, x.what, x.subject, x.amount, x.note, coalesce(m.name, u.phone, u.email) who, coalesce(x.role, u.role) as role from (
          (select e.ts at, 'order' kind, e.status what, o.order_no subject, null::numeric amount, e.reason note, e.actor_id uid, e.actor_role as role
             from order_events e join orders o on o.id = e.order_id where e.company_id = :c order by e.id desc limit :n)
          union all (select coalesce(g.at, g.day::timestamptz), 'money', case when g.reverses_id is not null then 'taken_back' when g.method in ('return', 'adjust') then 'credit' when g.paid <> 0 then 'payment'
               when g.due_added <> 0 then 'older_due' else 'promise' end, coalesce(s.name, s.ext_id), case when g.paid <> 0 then g.paid else g.due_added end, g.note, g.entered_by, g.entered_role
             from shop_ledger g join shops s on s.id = g.shop_id where g.company_id = :c order by g.id desc limit :n)
          union all (select v.at, 'stock', v.kind, p.name, v.qty, v.note, v.entered_by, v.entered_role from stock_moves v join products p on p.id = v.product_id
             where v.company_id = :c order by v.id desc limit :n)
          union all (select z.accepted_at, 'hand_over', 'accepted', coalesce(m.name, m.ext_id), z.cash_counted, z.dealer_note, z.accepted_by, 'dealer' from sr_closings z
             join salesmen m on m.id = z.salesman_id where z.company_id = :c and z.accepted_at is not null order by z.id desc limit :n)
          union all (select x.applied_at, 'price', 'changed', p.name, x.ptr, null, x.entered_by, null from product_prices x join products p on p.id = x.product_id
             where x.company_id = :c and x.applied_at is not null order by x.id desc limit :n)
          union all (select g.at, 'route', g.what, coalesce(g.subject, ''), null, g.note, g.user_id, null from change_log g where g.company_id = :c order by g.id desc limit :n)) x
        left join users u on u.id = x.uid left join salesmen m on m.id = u.salesman_id order by x.at desc limit :n"""), {"c": cid, "n": limit}).mappings()]
