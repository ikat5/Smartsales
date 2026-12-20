"""Demo data of lane A. Tag every row `simulated`, use a fixed random seed, and make a second run change nothing."""
import random
from datetime import date

from sqlalchemy import text

from app.clock import now as clock_now
from app.clock import today as clock_today
from app.factory.production_seed import seed_production
from app.factory.stock_seed import seed_stock


def _seed_sr_targets(conn, company_id, *, month: date | None = None) -> dict[str, int]:
    rng = random.Random(42)
    men = list(conn.execute(text("select id from salesmen where company_id = :c order by id limit 10"),
                            {"c": company_id}).scalars())
    prods = list(conn.execute(text("select id from products where company_id = :c order by id limit 5"),
                              {"c": company_id}).scalars())
    if not men or not prods:
        return {"sr_targets": 0}
    ref = month or clock_today(clock_now())
    target_month = date(ref.year, ref.month, 1)
    rows = [
        dict(cid=company_id, sid=sid, pid=pid, m=target_month, qty=rng.choice([80, 100, 120, 150, 200]), tag="simulated")
        for sid in men for pid in prods
    ]
    res = conn.execute(text("""
        insert into sr_targets (company_id, salesman_id, product_id, month, target_qty, source_tag)
        values (:cid, :sid, :pid, :m, :qty, :tag)
        on conflict (salesman_id, product_id, month) do nothing
    """), rows)
    return {"sr_targets": res.rowcount or 0}


def seed(conn, company_id, *, today: date | None = None) -> dict[str, int]:
    out = seed_production(conn, company_id, today=today)
    out.update(_seed_sr_targets(conn, company_id, month=today))
    for k, v in seed_stock(conn, company_id, as_of=today).items():
        out[k] = out.get(k, 0) + v
    return out
