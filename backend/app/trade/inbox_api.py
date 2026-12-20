"""Dealer order inbox endpoints (B4), mounted under /trade by routers/trade.py. Who the dealer is comes from the token only."""
from datetime import date

from fastapi import APIRouter, Depends, HTTPException

from app.clock import today
from app.db import get_engine
from app.security import CompanyCtx, company_for
from app.trade.inbox import default_day, fetch_orders, group_orders

router = APIRouter()
dealer_only = company_for("dealer")


@router.get("/inbox")
def inbox(day: date | None = None, today_: date = Depends(today), c: CompanyCtx = Depends(dealer_only)):
    """Orders to deliver on `day` (tomorrow by default), by market and route, with their lines so they can be printed at once."""
    day = day or default_day(today_)
    with get_engine().connect() as conn:
        orders = fetch_orders(conn, c.id, c.principal.dealer_id, day=day)
    return {"day": day, "count": len(orders), "total": sum(o["total"] for o in orders), "markets": group_orders(orders)}


@router.get("/inbox/orders/{order_id}")
def inbox_order(order_id: int, c: CompanyCtx = Depends(dealer_only)):
    """One order of this dealer. Another dealer's order is a 404, the same as an order that does not exist."""
    with get_engine().connect() as conn:
        found = fetch_orders(conn, c.id, c.principal.dealer_id, order_id=order_id)
    if not found:
        raise HTTPException(404, "Order not found.")
    return found[0]
