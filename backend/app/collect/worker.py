"""Works off the outbox (`data_events`) behind the orders, inside every loop of `app.jobs`. No order waits for it.

An event that fails is tried again with a doubled wait; after `data_event_tries` it stays as failed, with its error, until a person asks for a retry."""
import json
import logging
import time
from datetime import date, datetime, timedelta

from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from app.collect import calendar, events, facts, weather
from app.db import get_engine
from app.erp_config import get_erp_config
from app.geo_place import NEAR_SQL

log = logging.getLogger("collect")
BATCH, SWEEP_S = 50, 600
_next_sweep = 0.0

STOCK = """update order_line_snapshots s set dealer_stock = x.d, salesmen_stock = x.m from (
        select l.product_id, coalesce(sum(case when m.dst = 'dealer' then m.qty else 0 end - case when m.src = 'dealer' then m.qty else 0 end), 0)::int d,
            coalesce(sum(case when m.dst = 'sr' then m.qty else 0 end - case when m.src = 'sr' then m.qty else 0 end), 0)::int m
        from order_line_snapshots l join order_snapshots h on h.order_id = l.order_id
        left join stock_moves m on m.company_id = h.company_id and m.dealer_id = h.dealer_id and m.product_id = l.product_id and m.at < h.placed_at
        where l.order_id = :o and h.placed_at is not null and exists (select 1 from stock_moves y where y.company_id = h.company_id and y.dealer_id = h.dealer_id and y.at < h.placed_at)
        group by l.product_id) x where s.order_id = :o and s.product_id = x.product_id"""


def _company_stock(conn, cid, day: date, ids: list[int], seen: dict) -> dict[int, float]:
    """Cartons in the company's store at the start of the day, from the same ledger as the stock page. Empty without factory records."""
    from app.factory.stock_ledger import compute_ledger
    from app.factory.stock_router import _fetch_movements, _fetch_products
    if (cid, day) not in seen:
        before = day - timedelta(days=1)
        moves = _fetch_movements(conn, cid, before)
        counted = {m["product_id"] for m in moves if m["kind"] in ("opening", "produced", "count")}  # sales alone say nothing about a stock
        items = compute_ledger([p for p in _fetch_products(conn, cid) if p["id"] in counted], [m for m in moves if m["product_id"] in counted], before, before)["summary"] if counted else []
        seen[cid, day] = {i["product_id"]: i["closing"] for i in items if i["returned"] is not None}  # not None: every return could be turned into cartons
    return {i: seen[cid, day][i] for i in ids if i in seen[cid, day]}


def _order(conn, cid, order_id: int, cache: dict) -> dict:
    """The parts of the snapshot that need more than the order itself. Safe to repeat."""
    if not conn.execute(text("select 1 from order_snapshots where order_id = :o"), {"o": order_id}).scalar():
        events.take(conn, cid, order_id, None, True)
    h = conn.execute(text("select placed_at, order_day, lon, lat, locality from order_snapshots where order_id = :o"), {"o": order_id}).one()
    if h.lon is not None and h.locality is None:
        most = float(get_erp_config()["place_near_m"].value)
        near = conn.execute(text(NEAR_SQL), {"x": h.lon, "y": h.lat, "most": most, "deg": most / 95_000}).first()
        conn.execute(text("update order_snapshots set locality = :n where order_id = :o"), {"n": near and near.name[:160], "o": order_id})
    stock = conn.execute(text(STOCK), {"o": order_id}).rowcount > 0
    ids = conn.execute(text("select product_id from order_line_snapshots where order_id = :o"), {"o": order_id}).scalars().all()
    cartons = _company_stock(conn, cid, h.order_day, ids, cache)
    if cartons:
        conn.execute(text("update order_line_snapshots set company_cartons = :q where order_id = :o and product_id = :p"), [{"q": q, "o": order_id, "p": p} for p, q in cartons.items()])
    day = conn.execute(text("select 1 from calendar_days where day = :d"), {"d": h.order_day}).scalar() is not None
    return {"snapshot": True, "place": h.lon is not None, "dealer_stock": stock, "company_stock": bool(cartons), "calendar": day}


def totals(conn, cid, shop_id: int) -> None:
    """Work out the shop's days again from the books; the result does not depend on how often or in which order events arrive."""
    conn.execute(text("select pg_advisory_xact_lock(hashtext(:k))"), {"k": f"shop-daily:{shop_id}"})
    conn.execute(text("delete from shop_product_daily where shop_id = :s"), {"s": shop_id})
    conn.execute(text(facts.DAILY), {"c": cid, "s": shop_id})


def run_batch(at: datetime, cid=None, limit: int = BATCH) -> int:
    """Process waiting events, of one company or of all. Returns how many it took."""
    with get_engine().begin() as conn:
        rows = conn.execute(text("""select id, company_id, order_id, shop_id, tries from data_events where status = 'waiting' and next_at <= :at
            and (cast(:c as uuid) is null or company_id = :c) order by next_at, id limit :n for update skip locked"""), {"at": at, "c": cid, "n": limit}).all()
        if not rows:
            return 0
        calendar.ensure(conn)
        steps, bad, cache = {}, {}, {}
        for r in rows:
            try:
                with conn.begin_nested():
                    steps[r.id] = _order(conn, r.company_id, r.order_id, cache) if r.order_id else {}
            except OperationalError:
                raise
            except Exception as e:
                log.exception("data event %s failed", r.id)
                bad[r.id] = f"{type(e).__name__}: {e}"
        for shop, company in sorted({(r.shop_id, r.company_id) for r in rows if r.id not in bad}):
            try:
                with conn.begin_nested():
                    totals(conn, company, shop)
            except OperationalError:
                raise
            except Exception as e:
                log.exception("daily totals of shop %s failed", shop)
                bad |= {r.id: f"{type(e).__name__}: {e}" for r in rows if r.shop_id == shop and r.id not in bad}
        most = int(get_erp_config()["data_event_tries"].value)
        for r in rows:
            if r.id in bad:
                conn.execute(text("update data_events set tries = tries + 1, status = :st, error = :e, next_at = :n where id = :i"),
                             {"st": "failed" if r.tries + 1 >= most else "waiting", "e": bad[r.id][:1000], "n": at + timedelta(minutes=2 ** r.tries), "i": r.id})
            else:
                conn.execute(text("update data_events set tries = tries + 1, status = 'done', error = null, steps = cast(:s as jsonb), done_at = :at where id = :i"),
                             {"s": json.dumps(steps[r.id] | {"totals": True}), "at": at, "i": r.id})
    return len(rows)


# shortcut: looks at all order events each time; keep the last seen id when a company has millions
SWEEP = ["""insert into data_events (company_id, key, kind, order_id, shop_id, at, source_tag)
        select e.company_id, 'event:' || e.id, e.status, o.id, o.shop_id, e.ts, o.source_tag from order_events e join orders o on o.id = e.order_id
        where not exists (select 1 from data_events d where d.company_id = e.company_id and d.key = 'event:' || e.id) order by e.id limit :n on conflict do nothing""",
         """insert into data_events (company_id, key, kind, order_id, shop_id, at, source_tag)
        select o.company_id, 'order:' || o.id, 'late', o.id, o.shop_id, cast(:at as timestamptz), o.source_tag from orders o
        where not exists (select 1 from order_events e where e.company_id = o.company_id and e.order_id = o.id) and not exists (select 1 from data_events d where d.order_id = o.id) order by o.id limit :n on conflict do nothing""",
         """insert into data_events (company_id, key, kind, shop_id, at, source_tag)
        select r.company_id, 'return:' || r.id, 'return', r.shop_id, coalesce(r.decided_at, cast(:at as timestamptz)), r.source_tag from returns r
        where (r.status = 'approved' or r.status = 'closed' and r.order_id is null)
        and not exists (select 1 from data_events d where d.company_id = r.company_id and d.key = 'return:' || r.id) order by r.id limit :n on conflict do nothing"""]

HISTORY = """insert into master_history (company_id, kind, ref_id, from_at, facts, source_tag)
    select n.company_id, n.kind, n.ref_id, :at, n.facts, n.source_tag from (
        select p.company_id, 'product' kind, p.id::bigint ref_id, p.source_tag, jsonb_build_object('sku', p.sku, 'name', p.name, 'brand', p.brand, 'category', p.category, 'subcategory', p.subcategory,
            'pack_type', p.pack_type, 'case_size', p.case_size, 'mrp', p.mrp, 'ptr', p.ptr, 'launched_on', p.launched_on, 'discontinued_on', p.discontinued_on) facts from products p
        union all select s.company_id, 'shop', s.id, s.source_tag, jsonb_build_object('name', s.name, 'type', s.shop_type, 'tier', s.tier, 'lon', st_x(s.geom), 'lat', st_y(s.geom),
            'union', s.union_or_ward_id, 'upazila', s.upazila_id, 'closed', s.closed, 'removed', s.removed_at is not null,
            'dealers', (select jsonb_agg(distinct k.dealer_id) from route_shops rs join routes r on r.id = rs.route_id join markets k on k.id = r.market_id where rs.shop_id = s.id)) from shops s
        union all select d.company_id, 'dealer', d.id, d.source_tag, jsonb_build_object('name', d.name, 'lon', st_x(d.point), 'lat', st_y(d.point), 'active', d.active, 'removed', d.removed_at is not null) from dealers d) n
    left join lateral (select h.facts from master_history h where h.company_id = n.company_id and h.kind = n.kind and h.ref_id = n.ref_id order by h.from_at desc, h.id desc limit 1) h on true
    where n.company_id in (select company_id from order_snapshots) and h.facts is distinct from n.facts"""


def sweep(at: datetime, limit: int = 500) -> int:
    """Find what has no event: orders from before this existed, from a seeder, or whose event could not be stored. Returns how many it added."""
    with get_engine().begin() as conn:
        found = sum(conn.execute(text(q), {"n": limit, "at": at}).rowcount for q in SWEEP)
    with get_engine().begin() as conn:
        if conn.execute(text("select pg_try_advisory_xact_lock(hashtext('master_history'))")).scalar():
            conn.execute(text(HISTORY), {"at": at})
    return found


def tick(at: datetime) -> bool:
    """One round, called by every job worker. True: there was work, ask again at once. A fault here must not stop the jobs."""
    global _next_sweep
    try:
        done = run_batch(at)
        if not done and time.monotonic() >= _next_sweep:
            _next_sweep = time.monotonic() + SWEEP_S
            if sweep(at):
                _next_sweep = 0.0
                return True
            weather.run_if_due(at)
        return bool(done)
    except OperationalError:
        raise
    except Exception:
        log.exception("data collection round failed")
        _next_sweep = time.monotonic() + SWEEP_S
        return False
