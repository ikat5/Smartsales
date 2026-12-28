"""The dealers' accounts with the company. Mounted under /trade. Management writes; a dealer reads its own account."""
from datetime import date, datetime
from decimal import Decimal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field

from app.clock import now, today
from app.db import get_engine
from app.security import CompanyCtx, assert_own_dealer, company, company_for, writable_company
from app.trade import dealer_accounts as accounts

router = APIRouter(tags=["trade"])
READER, WRITER = Depends(company), Depends(writable_company)


class ReasonIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    reason: str = Field(min_length=3, max_length=500)


class LimitIn(BaseModel):
    limit: Decimal | None = Field(None, ge=0, le=1_000_000_000, decimal_places=2)


@router.get("/receivables")
def receivables(c: CompanyCtx = READER, day: date = Depends(today)):
    with get_engine().connect() as conn:
        return accounts.receivables(conn, c.id, day)


@router.get("/dealers/{dealer_id}/account")
def dealer_account(dealer_id: int, c: CompanyCtx = Depends(company_for("company_user", "dealer")), day: date = Depends(today)):
    assert_own_dealer(c.principal, dealer_id)
    with get_engine().connect() as conn:
        return accounts.account(conn, c.id, dealer_id, day)


@router.post("/dealers/{dealer_id}/payments", status_code=201)
def add_payment(dealer_id: int, body: accounts.PaymentIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        accounts.pay(conn, c.id, dealer_id, body, today(at), at, c.principal.user_id, "real")
        return accounts.account(conn, c.id, dealer_id, today(at))


@router.post("/dealers/{dealer_id}/corrections", status_code=201)
def add_correction(dealer_id: int, body: accounts.CorrectionIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        accounts.correct(conn, c.id, dealer_id, body, today(at), at, c.principal.user_id, "real")
        return accounts.account(conn, c.id, dealer_id, today(at))


@router.post("/cash/{entry_id}/reverse")
def reverse_entry(entry_id: int, body: ReasonIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    """Take back a wrong payment or correction. Only the company can, with a reason."""
    with get_engine().begin() as conn:
        did = accounts.take_back(conn, c.id, entry_id, body.reason, today(at), at, c.principal.user_id)
        return accounts.account(conn, c.id, did, today(at))


@router.put("/dealers/{dealer_id}/credit-limit")
def set_limit(dealer_id: int, body: LimitIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        accounts.set_limit(conn, c.id, dealer_id, body.limit, at, c.principal.user_id)
        return accounts.account(conn, c.id, dealer_id, today(at))


@router.put("/credit-policy")
def set_policy(body: accounts.CreditPolicy, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        accounts.save_policy(conn, c.id, body, at, c.principal.user_id)
        return accounts.policy(conn, c.id)
