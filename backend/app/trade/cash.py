"""Dealer cash book (FR-DST-04) and the lifting and daily reports (RPT-04, RPT-05, FR-DST-05).

Cash: one row per payment received (cash in) or refund/credit (cash out). Total sales = lifting value, total delivery =
cartons lifted. A lifting row with no cartons is not a lifting; a lifting without a dealer counts in the totals but is
not a dealer who lifted."""
from datetime import date
from decimal import Decimal

from sqlalchemy import text

from app.report_frame import Column, Report

# Detail rows of the lifting report: one per day, dealer and product. A dealer unknown in a client file stays visible.
LIFTING_SQL = """
    select l.day, coalesce(d.name, 'Unknown dealer') dealer, p.name product, p.sku,
           cast(l.cartons as float) cartons, cast(coalesce(l.amount, 0) as float) value, l.source_tag
    from liftings l
    join products p on p.id = l.product_id and p.company_id = l.company_id
    left join dealers d on d.id = l.dealer_id and d.company_id = l.company_id
    where l.company_id = :cid and l.cartons > 0 and l.day between :date_from and :date_to"""

# Detail rows of the daily report: lifting rows carry sales and cartons, cash rows carry cash in and out.
# `lifted` is the dealer of a lifting, so counting its distinct values gives the dealers who lifted that day.
DAILY_SQL = """
    select l.day, l.dealer_id lifted, cast(l.cartons as float) cartons, cast(coalesce(l.amount, 0) as float) sales,
           0.0 cash_in, 0.0 cash_out, l.source_tag
    from liftings l
    where l.company_id = :cid and l.cartons > 0 and l.day between :date_from and :date_to
    union all
    select c.day, null, 0.0, 0.0, cast(c.cash_in as float), cast(c.cash_out as float), c.source_tag
    from dealer_cash c
    where c.company_id = :cid and c.day between :date_from and :date_to"""

DAY = Column("day", "Day", "date")
DEALER_LIFTING = Report("dealer-lifting", keys=[DAY, Column("dealer", "Dealer"), Column("product", "Product"), Column("sku", "Code")],
                        measures=[Column("cartons", "Cartons", "number"), Column("value", "Value", "money")])
DAILY_TRADE = Report("daily-trade", keys=[DAY], measures=[
    Column("lifted", "Dealers who lifted", "number", agg="nunique"), Column("cartons", "Total delivery (cartons)", "number"),
    Column("sales", "Total sales", "money"), Column("cash_in", "Cash in", "money"), Column("cash_out", "Cash out", "money")])

ENTRY_SQL = """
    select c.id, c.day, c.dealer_id, d.code dealer_code, d.name dealer, c.cash_in, c.cash_out, c.note, c.source_tag,
           c.kind, c.method, c.reference, c.reverses_id, exists (select 1 from dealer_cash z where z.reverses_id = c.id) reversed
    from dealer_cash c join dealers d on d.id = c.dealer_id and d.company_id = c.company_id
    where c.company_id = :cid and c.day between :date_from and :date_to and (cast(:d as int) is null or c.dealer_id = :d)
    order by c.day desc, c.id desc"""


def check_entry(cash_in: Decimal, cash_out: Decimal, day: date, today: date) -> None:
    """Raises ValueError (message = what to fix) for an empty entry or a day that has not come yet."""
    if cash_in <= 0 and cash_out <= 0:
        raise ValueError("Enter cash in or cash out.")
    if day > today:
        raise ValueError("The day cannot be in the future.")


def entries(conn, cid, dealer_id: int | None, date_from: date, date_to: date) -> list[dict]:
    q = conn.execute(text(ENTRY_SQL), {"cid": cid, "d": dealer_id, "date_from": date_from, "date_to": date_to})
    return [dict(r) for r in q.mappings()]
