"""Cash book and daily trade report endpoints (B3), mounted under /trade by routers/trade.py.

Management writes and reads everything; a dealer reads only its own cash book, and who it is comes from the token."""
from dataclasses import replace
from datetime import date, datetime, timedelta
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from app.clock import now, today
from app.db import get_engine
from app.report_frame import ReportQuery, fetch, report_defaults, respond
from app.security import CompanyCtx, assert_own_dealer, company, company_for, writable_company
from app.trade import cash, dealers
from app.trade.change_log import log_change

router = APIRouter()
MONEY = {"max_digits": 14, "decimal_places": 2, "ge": 0}


class CashIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    dealer_id: int
    day: date
    cash_in: Decimal = Field(Decimal(0), **MONEY)  # payment received
    cash_out: Decimal = Field(Decimal(0), **MONEY)  # refund or credit
    note: str | None = Field(None, max_length=500)


@router.get("/cash")
def cash_book(dealer_id: int | None = None, date_from: date | None = None, date_to: date | None = None,
              today_: date = Depends(today), c: CompanyCtx = Depends(company_for("company_user", "dealer"))):
    """Cash entries, newest day first, for the last 30 days unless dates are given. A dealer always gets its own."""
    if c.principal.role == "dealer":
        if c.principal.dealer_id is None:
            raise HTTPException(403, "Your login is not linked to a dealer. Ask your company to fix it.")
        dealer_id = dealer_id or c.principal.dealer_id
        assert_own_dealer(c.principal, dealer_id)
    end = date_to or today_
    with get_engine().connect() as conn:
        if dealer_id is not None and dealers.one_dealer(conn, c.id, dealer_id) is None:
            raise HTTPException(404, "Dealer not found.")
        rows = cash.entries(conn, c.id, dealer_id, date_from or end - timedelta(days=29), end)
    return {"entries": rows, "cash_in": sum(r["cash_in"] for r in rows), "cash_out": sum(r["cash_out"] for r in rows)}


@router.post("/cash", status_code=201)
def add_cash(body: CashIn, today_: date = Depends(today), c: CompanyCtx = Depends(writable_company)):
    try:
        cash.check_entry(body.cash_in, body.cash_out, body.day, today_)
    except ValueError as e:
        raise HTTPException(422, str(e))
    with get_engine().begin() as conn:
        if dealers.one_dealer(conn, c.id, body.dealer_id) is None:
            raise HTTPException(404, "Dealer not found.")
        new = conn.execute(text("""insert into dealer_cash (company_id, day, dealer_id, cash_in, cash_out, note, source_tag)
                                   values (:cid, :day, :d, :i, :o, :note, 'real') returning id"""),
                           {"cid": c.id, "day": body.day, "d": body.dealer_id, "i": body.cash_in, "o": body.cash_out,
                            "note": body.note or None}).scalar()
        return next(r for r in cash.entries(conn, c.id, body.dealer_id, body.day, body.day) if r["id"] == new)


@router.delete("/cash/{entry_id}", status_code=204)
def delete_cash(entry_id: int, c: CompanyCtx = Depends(writable_company), at: datetime = Depends(now)):
    """Remove a plain entry of this page; it stays in the change log. Payments of a dealer's account and hand-overs are only taken back (POST …/reverse)."""
    with get_engine().begin() as conn:
        r = conn.execute(text("select x.*, d.name from dealer_cash x join dealers d on d.id = x.dealer_id where x.company_id = :cid and x.id = :id for update of x"), {"cid": c.id, "id": entry_id}).mappings().first()
        if r is None:
            raise HTTPException(404, "Cash entry not found.")
        if r["kind"] or conn.execute(text("select 1 from dealer_cash where reverses_id = :id"), {"id": entry_id}).scalar():
            raise HTTPException(409, "This entry belongs to the dealer's account. Take it back with a reason instead.")
        conn.execute(text("delete from dealer_cash where id = :id"), {"id": entry_id})
        log_change(conn, c.id, at, c.principal.user_id, "cash_deleted", r["name"], {k: r[k] for k in ("day", "cash_in", "cash_out", "note")}, tag=r["source_tag"])
    return Response(status_code=204)


def _report(report, sql, q: ReportQuery, c: CompanyCtx):
    with get_engine().connect() as conn:
        return respond(report, fetch(conn, sql, c.id, q), replace(q, group="overall"))  # one fixed grouping, like top-sellers


@router.get("/reports/dealer-lifting")
def dealer_lifting(q: ReportQuery = Depends(report_defaults(days=1)), c: CompanyCtx = Depends(company)):
    """Lifting per dealer per product per day, today by default."""
    return _report(cash.DEALER_LIFTING, cash.LIFTING_SQL, q, c)


@router.get("/reports/daily-trade")
def daily_trade(q: ReportQuery = Depends(report_defaults()), c: CompanyCtx = Depends(company)):
    """Per day: dealers who lifted, cartons delivered, sales, cash in and cash out."""
    return _report(cash.DAILY_TRADE, cash.DAILY_SQL, q, c)
