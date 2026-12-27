"""The salesman's day is ready when it is opened: if the dealer saved no plan, the suggestion of last night becomes the plan."""
from datetime import datetime

from fastapi import Depends

from app.clock import now, today
from app.security import CompanyCtx, company_for
from app.trade.day_plan_store import ensure_for_salesman


def sr_with_plan(c: CompanyCtx = Depends(company_for("sr")), at: datetime = Depends(now)) -> CompanyCtx:
    if not c.is_demo:
        ensure_for_salesman(c.id, c.principal.salesman_id, today(at), at)
    return c
