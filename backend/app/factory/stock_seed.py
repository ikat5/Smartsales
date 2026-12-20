"""Deterministic, idempotent demo seeder for company stock ledger (SRS 6.3: 100 produced, 50 delivered = 50%)."""
from datetime import date, timedelta

from sqlalchemy import text

from app.clock import now as utc_now, today as bd_today

SEED = 20261220
SRS_OPENING_CARTONS = 20.0
SRS_PRODUCED_CARTONS = 100.0
SRS_DELIVERED_CARTONS = 50.0
SRS_DAMAGED_CARTONS = 5.0


def seed_stock(conn, company_id, *, as_of: date | None = None) -> dict[str, int]:
    """Seed SRS 6.3 company stock movements tagged `simulated`. A second run inserts nothing."""
    anchor = as_of or bd_today(utc_now())
    day_open = anchor - timedelta(days=2)
    day_prod = anchor - timedelta(days=1)
    counts: dict[str, int] = {}

    prods = conn.execute(
        text("""select id, case_size, ptr, weight_g from products
                where company_id = :cid and sku = 'SIM-SOAP-75' limit 1"""),
        {"cid": company_id},
    ).mappings().all()
    prod = prods[0] if prods else None
    if prod is None:
        pid = conn.execute(
            text("""insert into products (company_id, sku, name, category, pack_type, mrp, ptr, cogs,
                                          case_size, weight_g, attrs, source_tag)
                    values (:cid, 'SIM-SOAP-75', 'Demo Herbal Soap 75g', 'Personal Care', 'carton',
                            55.00, 48.00, 32.00, 60, 75.0, '{}', 'simulated')
                    on conflict (company_id, sku) do nothing
                    returning id"""),
            {"cid": company_id},
        ).scalar()
        if pid is not None:
            counts["products"] = 1
        prods = conn.execute(
            text("""select id, case_size, ptr, weight_g from products
                    where company_id = :cid and sku = 'SIM-SOAP-75' limit 1"""),
            {"cid": company_id},
        ).mappings().all()
        prod = prods[0] if prods else None
    if prod is None:
        return counts

    pid = prod["id"]
    case_size = int(prod["case_size"] or 60)
    weight_g = float(prod["weight_g"] or 75.0)
    ptr = float(prod["ptr"] or 48.0)

    # 1. Opening stock (20 cartons) and damaged stock (5 cartons)
    adj_added = 0
    for day, kind, cartons, note in (
        (day_open, "opening", SRS_OPENING_CARTONS, "Simulated opening stock (SRS 6.3)"),
        (anchor, "damaged", SRS_DAMAGED_CARTONS, "Simulated damaged cartons"),
    ):
        exists = conn.execute(
            text("""select 1 from stock_adjustments
                    where company_id = :cid and product_id = :pid and day = :day
                      and kind = :kind and source_tag = 'simulated' limit 1"""),
            {"cid": company_id, "pid": pid, "day": day, "kind": kind},
        ).scalar()
        if not exists:
            conn.execute(
                text("""insert into stock_adjustments (company_id, day, product_id, kind, cartons, note, source_tag)
                        values (:cid, :day, :pid, :kind, :cartons, :note, 'simulated')"""),
                {"cid": company_id, "day": day, "pid": pid, "kind": kind, "cartons": cartons, "note": note},
            )
            adj_added += 1
    if adj_added:
        counts["stock_adjustments"] = adj_added

    # 2. Production day + output: 100 cartons produced (SRS 6.3)
    pday_id = conn.execute(
        text("select id from production_days where company_id = :cid and day = :day"),
        {"cid": company_id, "day": day_prod},
    ).scalar()
    if pday_id is None:
        pday_id = conn.execute(
            text("""insert into production_days (company_id, day, manpower, note, source_tag)
                    values (:cid, :day, 12, 'Simulated production batch (SRS 6.3)', 'simulated')
                    returning id"""),
            {"cid": company_id, "day": day_prod},
        ).scalar()
        counts["production_days"] = 1

    out_kg = round(SRS_PRODUCED_CARTONS * case_size * weight_g / 1000.0, 3)
    inserted_out = conn.execute(
        text("""insert into production_outputs (production_day_id, product_id, company_id, cartons, kg, source_tag)
                values (:pd, :pid, :cid, :cartons, :kg, 'simulated')
                on conflict (production_day_id, product_id) do nothing
                returning product_id"""),
        {"pd": pday_id, "pid": pid, "cid": company_id, "cartons": SRS_PRODUCED_CARTONS, "kg": out_kg},
    ).scalar()
    if inserted_out is not None:
        counts["production_outputs"] = 1

    # 3. Lifting / delivery: 50 cartons delivered -> 50 / 100 = 50.0% delivery rate (SRS 6.3)
    lift_exists = conn.execute(
        text("""select 1 from liftings
                where company_id = :cid and product_id = :pid and day = :day
                  and source_tag = 'simulated' limit 1"""),
        {"cid": company_id, "pid": pid, "day": anchor},
    ).scalar()
    if not lift_exists:
        amount = round(SRS_DELIVERED_CARTONS * case_size * ptr, 2)
        conn.execute(
            text("""insert into liftings (company_id, day, dealer_id, product_id, cartons, amount, source_tag)
                    values (:cid, :day, null, :pid, :cartons, :amount, 'simulated')"""),
            {"cid": company_id, "day": anchor, "pid": pid, "cartons": SRS_DELIVERED_CARTONS, "amount": amount},
        )
        counts["liftings"] = 1

    return counts
