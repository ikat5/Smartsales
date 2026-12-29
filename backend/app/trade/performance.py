"""What each salesman did on each day: work, visits, orders, deliveries, money, new shops. Read from the records; nothing is stored.
The dealer's attendance page, the salesman's month and the reports all use these rows, so they always agree."""
from datetime import date

from sqlalchemy import text

LOCAL = "at time zone 'Asia/Dhaka')::date"
SQL = f"""select m.id salesman_id, coalesce(m.name, m.ext_id) as name, d::date as day, t.checked_in_at, t.status arrived,
      exists (select 1 from sr_assignments a where a.company_id = :c and a.salesman_id = m.id and a.day = d::date) has_route,
      (select o.name from days_off o where o.company_id = :c and o.dealer_id = m.dealer_id and o.day = d::date and (o.salesman_id is null or o.salesman_id = m.id) order by o.id limit 1) leave,
      coalesce(z.n, 0)::int assigned, coalesce(z.done, 0)::int completed, coalesce(v.n, 0)::int visited, coalesce(o.n, 0)::int orders, coalesce(o.v, 0)::float8 sold,
      coalesce(b.n, 0)::int deliveries, coalesce(b.q, 0)::int delivered_qty, coalesce(b.v, 0)::float8 delivered_amount, (coalesce(g.v, 0) + coalesce(c.v, 0))::float8 collected,
      coalesce(r.n, 0)::int returns, coalesce(w.n, 0)::int new_shops, coalesce(f.n, 0)::int verified_shops
    from salesmen m cross join generate_series(cast(:a as date), cast(:b as date), interval '1 day') d
    left join attendance t on t.company_id = :c and t.salesman_id = m.id and t.day = d::date
    left join (select z.salesman_id s, z.day, count(*) n, count(*) filter (where exists (select 1 from visits v where v.company_id = :c and v.salesman_id = z.salesman_id and v.shop_id = z.shop_id
                 and v.left_at is not null and (v.visit_ts {LOCAL} = z.day)) done from sr_day_shops z where z.company_id = :c and z.day between :a and :b group by 1, 2) z on z.s = m.id and z.day = d::date
    left join (select salesman_id s, (visit_ts {LOCAL} as day, count(distinct shop_id) n from visits where company_id = :c and left_at is not null and (visit_ts {LOCAL} between :a and :b group by 1, 2) v
      on v.s = m.id and v.day = d::date
    left join (select o.salesman_id s, o.order_day as day, count(distinct o.id) n, sum(l.qty * l.unit_price) v from orders o join order_lines l on l.order_id = o.id
                 where o.company_id = :c and o.status <> 'cancelled' and o.order_day between :a and :b group by 1, 2) o on o.s = m.id and o.day = d::date
    left join (select t.salesman_id s, (t.at {LOCAL} as day, count(distinct t.id) n, sum((x->>'delivered')::int) q, sum((x->>'delivered')::int * l.unit_price) v
                 from delivery_trips t cross join lateral jsonb_array_elements(t.lines) x join order_lines l on l.order_id = t.order_id and l.product_id = (x->>'product_id')::int
                 where t.company_id = :c and t.outcome = 'delivered' and (t.at {LOCAL} between :a and :b group by 1, 2) b on b.s = m.id and b.day = d::date
    left join (select salesman_id s, (at {LOCAL} as day, sum(paid) v from shop_ledger where company_id = :c and (at {LOCAL} between :a and :b group by 1, 2) g on g.s = m.id and g.day = d::date
    left join (select salesman_id s, (at {LOCAL} as day, sum(amount_collected) v from delivery_trips where company_id = :c and (at {LOCAL} between :a and :b group by 1, 2) c on c.s = m.id and c.day = d::date
    left join (select collected_by s, (collected_at {LOCAL} as day, count(*) n from returns where company_id = :c and (collected_at {LOCAL} between :a and :b group by 1, 2) r on r.s = m.id and r.day = d::date
    left join (select u.salesman_id s, (e.ts {LOCAL} as day, count(*) n from shop_application_events e join users u on u.id = e.actor_id
                 where e.company_id = :c and e.kind = 'submitted' and e.actor_role = 'sr' and (e.ts {LOCAL} between :a and :b group by 1, 2) w on w.s = m.id and w.day = d::date
    left join (select salesman_id s, (visited_at {LOCAL} as day, count(distinct application_id) n from shop_verifications where company_id = :c and (visited_at {LOCAL} between :a and :b group by 1, 2) f
      on f.s = m.id and f.day = d::date
    where m.company_id = :c and (cast(:d as int) is null or m.dealer_id = :d) and (cast(:s as int) is null or m.id = :s) order by name, m.id, d"""
SUMS = ("assigned", "completed", "visited", "orders", "sold", "deliveries", "delivered_qty", "delivered_amount", "collected", "returns", "new_shops", "verified_shops")


def state(r: dict, today: date) -> str:
    """present, late, leave, no_route, waiting, absent. Only a missing Start work on a day with a route is an absence: a lost connection never is."""
    if r["checked_in_at"] is not None:
        return "late" if r["arrived"] == "late" else "present"
    if r["leave"]:
        return "leave"
    if not r["has_route"] or r["day"] > today:
        return "no_route"
    return "waiting" if r["day"] == today else "absent"


def totals(rows: list[dict]) -> dict:
    out = {k: round(sum(r[k] for r in rows), 2) for k in SUMS}
    n = {s: sum(r["state"] == s for r in rows) for s in ("present", "late", "leave", "absent")}
    return out | {"present": n["present"] + n["late"], "late": n["late"], "leave": n["leave"], "absent": n["absent"],
                  "completion_pct": round(100 * out["completed"] / out["assigned"]) if out["assigned"] else None}


def rows(conn, cid, a: date, b: date, today: date, dealer_id: int | None = None, salesman_id: int | None = None) -> list[dict]:
    found = [dict(r) for r in conn.execute(text(SQL), {"c": cid, "a": a, "b": b, "d": dealer_id, "s": salesman_id}).mappings()]
    return [{k: v for k, v in r.items() if k not in ("arrived", "has_route")} | {"state": state(r, today)} for r in found]


def of_dealer(conn, cid, dealer_id: int, a: date, b: date, today: date) -> dict:
    """Per salesman: the sums of the period and each day; and the sums of everybody per day."""
    men: dict[int, list[dict]] = {}
    days: dict[date, list[dict]] = {}
    for r in rows(conn, cid, a, b, today, dealer_id):
        men.setdefault(r["salesman_id"], []).append(r)
        days.setdefault(r["day"], []).append(r)
    return {"date_from": a, "date_to": b, "salesmen": [{"id": i, "name": rs[0]["name"], **totals(rs), "days": [{k: v for k, v in r.items() if k not in ("salesman_id", "name")} for r in rs]} for i, rs in men.items()],
            "days": [{"day": d, **totals(rs)} for d, rs in sorted(days.items())]}
