"""All shops of a dealer with their numbers, the dealer's cash book, and the months next to each other. Read from the records; nothing is stored."""
from datetime import date, datetime, time, timedelta

from sqlalchemy import text

from app.clock import DHAKA
from app.trade import closing, dues, period

LOCAL = "at time zone 'Asia/Dhaka')::date"
SHOPS_SQL = f"""with mine as (select distinct rs.shop_id from route_shops rs join routes r on r.id = rs.route_id join markets k on k.id = r.market_id where rs.company_id = :c and k.dealer_id = :d
        union select shop_id from orders where company_id = :c and dealer_id = :d union select shop_id from shop_ledger where company_id = :c and dealer_id = :d),
    o as (select o.shop_id, count(*) total, count(*) filter (where o.status = 'requested') requested, count(*) filter (where o.status = 'placed' or o.rest_open) pending,
            count(*) filter (where o.status = 'delivered' or (o.status = 'part_delivered' and not o.rest_open)) completed,
            count(*) filter (where o.status = 'cancelled') cancelled, max(o.order_day) filter (where o.status <> 'cancelled') last_order,
            min(o.delivery_day) filter (where o.status = 'placed' or o.rest_open) next_delivery from orders o where o.company_id = :c and o.dealer_id = :d group by 1),
    l as (select o.shop_id, sum(l.delivered_qty) qty, sum(l.delivered_qty * l.unit_price) amount,
            sum(l.qty - coalesce(l.delivered_qty, 0)) filter (where o.status = 'placed' or o.rest_open) pending_qty,
            sum((l.qty - coalesce(l.delivered_qty, 0)) * l.unit_price) filter (where o.status = 'placed' or o.rest_open) pending_amount
          from orders o join order_lines l on l.order_id = o.id where o.company_id = :c and o.dealer_id = :d group by 1),
    v as (select o.shop_id, max(v.delivered_at) last_delivery, sum(v.amount_collected) taken, max(v.delivered_at) filter (where v.amount_collected > 0) at
          from deliveries v join orders o on o.id = v.order_id where v.company_id = :c and o.dealer_id = :d group by 1),
    g as (select shop_id, sum(paid) filter (where coalesce(method, 'cash') not in ('return', 'adjust')) paid, sum(paid) filter (where method in ('return', 'adjust')) credits, sum(due_added) older,
            max(at) filter (where paid > 0 and coalesce(method, 'cash') not in ('return', 'adjust')) at from shop_ledger where company_id = :c and dealer_id = :d group by 1)
    select s.id, coalesce(s.name, s.ext_id) as name, s.ext_id code, s.owner_name, s.phone, s.attrs->>'address' address, s.closed, st_x(s.geom) lon, st_y(s.geom) lat, k.market_id, k.market,
      w.salesman_id, w.salesman, coalesce(o.total, 0)::int orders, coalesce(o.requested, 0)::int requested, coalesce(o.pending, 0)::int pending, coalesce(o.completed, 0)::int completed, coalesce(o.cancelled, 0)::int cancelled,
      coalesce(l.qty, 0)::int delivered_qty, coalesce(l.amount, 0)::float8 sales, coalesce(l.pending_qty, 0)::int pending_qty, coalesce(l.pending_amount, 0)::float8 pending_amount,
      (coalesce(v.taken, 0) + coalesce(g.paid, 0))::float8 paid, coalesce(g.credits, 0)::float8 credits, coalesce(g.older, 0)::float8 older_dues,
      o.last_order, (v.last_delivery {LOCAL} last_delivery, o.next_delivery, (greatest(v.at, g.at) {LOCAL} last_payment, x.last_visit
    from mine join shops s on s.id = mine.shop_id and s.company_id = :c left join o on o.shop_id = s.id left join l on l.shop_id = s.id left join v on v.shop_id = s.id left join g on g.shop_id = s.id
    left join lateral (select k.id market_id, k.name market from route_shops rs join routes r on r.id = rs.route_id join markets k on k.id = r.market_id where rs.shop_id = s.id and k.dealer_id = :d order by r.id limit 1) k on true
    left join lateral (select m.id salesman_id, coalesce(m.name, m.ext_id) salesman from sr_day_shops z join salesmen m on m.id = z.salesman_id where z.company_id = :c and z.shop_id = s.id and m.dealer_id = :d order by z.day desc limit 1) w on true
    left join lateral (select (max(visit_ts) {LOCAL} last_visit from visits where company_id = :c and shop_id = s.id) x on true
    where (cast(:one as bigint) is null or s.id = :one) and s.removed_at is null order by name, s.id"""


def shops(conn, cid, dealer_id: int, shop_id: int | None = None) -> list[dict]:
    """`owed` comes from the same place as everywhere else. The salesman is the one who had the shop on the list last."""
    owes = dues.balances(conn, cid, dealer_id)
    return [dict(r) | {"owed": (owes.get(r["id"]) or {}).get("owed", 0.0), "promised_day": (owes.get(r["id"]) or {}).get("promised_day"), "unknown": (owes.get(r["id"]) or {}).get("unknown", 0)}
            for r in conn.execute(text(SHOPS_SQL), {"c": cid, "d": dealer_id, "one": shop_id}).mappings()]


def assignments(conn, cid, dealer_id: int, shop_id: int) -> list[dict]:
    """Who had this shop on the list, the newest day first."""
    return [dict(r) for r in conn.execute(text("""select z.day, coalesce(m.name, m.ext_id) as salesman, z.result, z.miss_reason from sr_day_shops z join salesmen m on m.id = z.salesman_id
        where z.company_id = :c and z.shop_id = :s and m.dealer_id = :d order by z.day desc limit 60"""), {"c": cid, "s": shop_id, "d": dealer_id}).mappings()]


# ---------- the cash book ----------
# `cash` is what came in (+) or went out (-) for the dealer; a sale, a credit and a hand-over between two people move no money of the dealer
BOOK_SQL = """select * from (
    select 'payment' kind, 'D' || t.id id, t.at, t.amount_collected amount, t.amount_collected cash, coalesce(s.name, s.ext_id) party, coalesce(m.name, m.ext_id) as salesman, t.salesman_id,
        coalesce(t.method, 'cash') as method, null::text reference, o.order_no note, false reversed
      from delivery_trips t join orders o on o.id = t.order_id join shops s on s.id = o.shop_id left join salesmen m on m.id = t.salesman_id where t.company_id = :c and o.dealer_id = :d and t.amount_collected <> 0
    union all select case when g.reverses_id is not null then 'reversal' when g.method in ('return', 'adjust') then 'credit' when g.paid <> 0 then 'payment' else 'older_due' end, 'L' || g.id,
        coalesce(g.at, g.day::timestamp at time zone 'Asia/Dhaka'), case when g.paid <> 0 then g.paid else g.due_added end, case when coalesce(g.method, 'cash') in ('return', 'adjust') then 0 else g.paid end,
        coalesce(s.name, s.ext_id), coalesce(m.name, m.ext_id), g.salesman_id, g.method, g.reference, g.note, exists (select 1 from shop_ledger z where z.reverses_id = g.id)
      from shop_ledger g join shops s on s.id = g.shop_id left join salesmen m on m.id = g.salesman_id where g.company_id = :c and g.dealer_id = :d and (g.paid <> 0 or g.due_added <> 0)
    union all select 'sale', 'S' || t.id, t.at, x.amount, 0, coalesce(s.name, s.ext_id), coalesce(m.name, m.ext_id), t.salesman_id, null, null, o.order_no, false
      from delivery_trips t join orders o on o.id = t.order_id join shops s on s.id = o.shop_id left join salesmen m on m.id = t.salesman_id
      cross join lateral (select sum((x->>'delivered')::int * l.unit_price) amount from jsonb_array_elements(t.lines) x join order_lines l on l.order_id = t.order_id and l.product_id = (x->>'product_id')::int) x
      where t.company_id = :c and o.dealer_id = :d and t.outcome = 'delivered' and x.amount <> 0
    union all select 'hand_over', 'H' || z.id, z.accepted_at, z.cash_counted, 0, coalesce(m.name, m.ext_id), coalesce(m.name, m.ext_id), z.salesman_id, 'cash', null, coalesce(z.dealer_note, z.note), false
      from sr_closings z join salesmen m on m.id = z.salesman_id where z.company_id = :c and z.dealer_id = :d and z.accepted_at is not null and (z.cash_counted <> 0 or z.cash_expected <> 0)
    union all select case when x.reverses_id is not null then 'company_reversal' when x.kind in ('credit', 'opening') then 'company_note' else 'company_payment' end, 'C' || x.id,
        coalesce(x.at, x.day::timestamp at time zone 'Asia/Dhaka'), case when x.kind in ('credit', 'opening') then x.due else abs(x.cash_in - x.cash_out) end,
        case when x.kind in ('credit', 'opening') then 0 else x.cash_out - x.cash_in end, null, null, null, x.method, x.reference, x.note, exists (select 1 from dealer_cash z where z.reverses_id = x.id)
      from dealer_cash x where x.company_id = :c and x.dealer_id = :d and x.kind is distinct from 'closing') b
    where b.at >= :lo and b.at < :hi order by b.at desc, b.id desc"""


def cash_book(conn, cid, dealer_id: int, a: date, b: date, at: datetime) -> dict:
    """Every money event of the period once. A payment counts when the shop pays; its hand-over to the dealer only changes who holds it."""
    p = {"c": cid, "d": dealer_id, "lo": datetime.combine(a, time.min, DHAKA), "hi": datetime.combine(b + timedelta(days=1), time.min, DHAKA)}
    rows = [dict(r) | {"amount": float(r["amount"]), "cash": float(r["cash"])} for r in conn.execute(text(BOOK_SQL), p).mappings()]
    done = dict(conn.execute(text("select salesman_id, max(submitted_at) from sr_closings where company_id = :c and dealer_id = :d and accepted_at is not null group by 1"), p).all())
    for r in rows:  # money a salesman took: with the dealer after an accepted hand-in, before that with the salesman
        if r["kind"] == "payment" and r["salesman_id"]:
            r["held_by"] = "dealer" if r["method"] != "cash" or (done.get(r["salesman_id"]) and r["at"] <= done[r["salesman_id"]]) else "salesman"
        else:
            r["held_by"] = None
        del r["salesman_id"]

    def of(*kinds, k="amount"):
        return round(sum(r[k] for r in rows if r["kind"] in kinds), 2)
    received, paid = of("payment", "reversal", k="cash"), -of("company_payment", "company_reversal", k="cash")
    men = conn.execute(text("select id, coalesce(name, ext_id) as name from salesmen where company_id = :c and dealer_id = :d order by name, id"), p).all()
    held = [{"id": m.id, "name": m.name, "cash": float(closing._money(conn, cid, m.id, dealer_id, at).get("cash", 0))} for m in men]
    methods: dict[str, float] = {}
    for r in rows:
        if r["kind"] in ("payment", "reversal"):
            methods[r["method"] or "cash"] = round(methods.get(r["method"] or "cash", 0) + r["cash"], 2)
    return {"date_from": a, "date_to": b, "entries": rows[:500], "more": len(rows) > 500, "methods": methods, "with_salesmen": [m for m in held if m["cash"]],
            "totals": {"sales": of("sale"), "received": received, "handed_over": of("hand_over"), "credits": of("credit"), "to_company": paid, "balance": round(received - paid, 2)}}


def months(conn, cid, dealer_id: int, day: date, n: int = 12) -> list[dict]:
    """Each month from zero, the newest first. A finished month never changes, because its records do not."""
    out, first = [], day.replace(day=1)
    for _ in range(n):
        last = (first + timedelta(days=31)).replace(day=1) - timedelta(days=1)
        r = period.dealer(conn, cid, dealer_id, first, last)
        out.append({"month": first, **{k: r[k] for k in ("sales", "collected", "credits", "orders", "cancelled", "delivered_qty", "returned_qty", "bought", "paid_company")}})
        first = (first - timedelta(days=1)).replace(day=1)
    return out
