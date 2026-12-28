"""Missed shops, doubtful visits, days off and the numbers of the routes. Mounted under /trade. The dealer comes from the token."""
import json
from datetime import date, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import text

from app.clock import now, today
from app.db import get_engine
from app.erp_config import get_erp_config
from app.field.proof import limits
from app.security import CompanyCtx, company
from app.trade import missed_store as store
from app.trade.change_log import log_change
from app.trade.day_plan_api import DEALER, WRITER
from app.trade.holidays import Calendar

router = APIRouter(tags=["trade"])
DOUBT_DAYS = 14


class AnswerIn(BaseModel):
    """Another salesman, another day, or both."""
    salesman_id: int | None = None
    day: date | None = None

    @model_validator(mode="after")
    def _one(self):
        if self.salesman_id is None and self.day is None:
            raise ValueError("Pick a salesman or a day.")
        return self


class ShareIn(BaseModel):
    salesman_id: int
    from_day: date


class DecideIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    approve: bool
    note: str | None = Field(None, max_length=300)


class DayOffIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    day: date
    salesman_id: int | None = None  # empty: a holiday for everybody
    name: str | None = Field(None, max_length=80)


class NumbersIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    extra_km: float = Field(gt=0, le=50)
    extra_min: float = Field(gt=0, le=240)
    early_min: float = Field(ge=0, le=240)
    near_km: float = Field(gt=0, le=50)
    most: int = Field(ge=1, le=200)
    many: int = Field(ge=1, le=200)
    end: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    weekly_off: list[Annotated[int, Field(ge=0, le=6)]] | None = Field(None, max_length=7)  # an older page still sends it; the company sets the holidays
    visit_radius_m: float = Field(ge=20, le=1000)
    visit_accuracy_m: float = Field(ge=10, le=500)


@router.get("/dealer/missed")
def questions(c: CompanyCtx = DEALER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        if not c.is_demo:
            store.roll(conn, c.id, c.principal.dealer_id, at)
        return store.asks(conn, c.id, c.principal.dealer_id)


@router.post("/dealer/missed/{row_id}/answer")
def answer(row_id: int, body: AnswerIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        store.answer(conn, c.id, c.principal.dealer_id, row_id, body.salesman_id, body.day, at, c.principal.user_id)
        return store.asks(conn, c.id, c.principal.dealer_id)


@router.post("/dealer/missed/share")
def share(body: ShareIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        n = store.share_out(conn, c.id, c.principal.dealer_id, body.salesman_id, body.from_day, at, c.principal.user_id)
        return {"shared": n, "asks": store.asks(conn, c.id, c.principal.dealer_id)}


# ---------- doubtful visits ----------
@router.get("/dealer/visits/doubtful")
def doubtful(c: CompanyCtx = DEALER, at: datetime = Depends(now)):
    """Visits the server could not prove and nobody decided on yet, the newest first."""
    with get_engine().connect() as conn:
        rows = conn.execute(text("""select v.id, v.visit_ts, v.left_at, coalesce(s.name, s.ext_id) as shop, coalesce(m.name, m.ext_id) as salesman, v.verdict, v.verdict_why, v.distance_m, v.end_distance_m,
                v.start_accuracy_m, v.end_accuracy_m, v.outcome, v.comment, v.order_id is not null has_order, v.source_tag
            from visits v join shops s on s.id = v.shop_id join salesmen m on m.id = v.salesman_id
            where v.company_id = :c and m.dealer_id = :d and v.verdict <> 'verified' and v.decision is null and v.visit_ts > :since order by v.visit_ts desc limit 100"""),
                            {"c": c.id, "d": c.principal.dealer_id, "since": at - timedelta(days=DOUBT_DAYS)}).mappings().all()
    return [dict(r) for r in rows]


@router.post("/dealer/visits/{visit_id}/decide")
def decide(visit_id: int, body: DecideIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    """The first verdict stays next to the decision. A refused visit of a closed day is a missed shop, and moves to the next route."""
    if not body.approve and len(body.note or "") < 3:
        raise HTTPException(422, "Write why you refuse this visit.")
    with get_engine().begin() as conn:
        v = conn.execute(text("""select v.id, v.shop_id, v.salesman_id, v.visit_ts, v.verdict, v.decision, v.source_tag, coalesce(s.name, s.ext_id) as shop from visits v join salesmen m on m.id = v.salesman_id
            join shops s on s.id = v.shop_id where v.id = :v and v.company_id = :c and m.dealer_id = :d for update of v"""),
                         {"v": visit_id, "c": c.id, "d": c.principal.dealer_id}).mappings().first()
        if v is None:
            raise HTTPException(404, "Visit not found.")
        if v["verdict"] in (None, "verified"):
            raise HTTPException(409, "This visit needs no decision.")
        if v["decision"]:
            raise HTTPException(409, f"This visit was already {v['decision']}.")
        word = "approved" if body.approve else "refused"
        conn.execute(text("update visits set decision = :w, decided_at = :at, decided_by = :u, decision_note = :n where id = :v"),
                     {"w": word, "at": at, "u": c.principal.user_id, "n": body.note, "v": visit_id})
        log_change(conn, c.id, at, c.principal.user_id, f"visit_{word}", v["shop"], {"verdict": v["verdict"]}, {"decision": word}, body.note)
        if not body.approve:
            store.refused(conn, c.id, dict(v), at, v["source_tag"])
    return {"ok": True}


# ---------- days off and numbers ----------
def _days_off(conn, dealer_id: int, day: date) -> list[dict]:
    return [dict(r) for r in conn.execute(text("""select o.id, o.day, o.salesman_id, coalesce(m.name, m.ext_id) salesman, o.name from days_off o left join salesmen m on m.id = o.salesman_id
        where o.dealer_id = :d and o.day >= :t order by o.day, o.id"""), {"d": dealer_id, "t": day}).mappings()]


@router.get("/dealer/days-off")
def days_off(c: CompanyCtx = DEALER, day: date = Depends(today)):
    with get_engine().connect() as conn:
        return _days_off(conn, c.principal.dealer_id, day)


@router.post("/dealer/days-off", status_code=201)
def add_day_off(body: DayOffIn, c: CompanyCtx = WRITER, day: date = Depends(today)):
    did = c.principal.dealer_id
    if body.day < day:
        raise HTTPException(422, "Pick today or a later day.")
    with get_engine().begin() as conn:
        if body.salesman_id and not conn.execute(text("select 1 from salesmen where id = :s and dealer_id = :d and company_id = :c"), {"s": body.salesman_id, "d": did, "c": c.id}).scalar():
            raise HTTPException(422, "Pick one of your own salesmen.")
        conn.execute(text("""insert into days_off (company_id, dealer_id, salesman_id, day, name, source_tag) select :c, :d, :s, :day, :n, 'real'
            where not exists (select 1 from days_off where dealer_id = :d and day = :day and salesman_id is not distinct from cast(:s as int))"""),
                     {"c": c.id, "d": did, "s": body.salesman_id, "day": body.day, "n": body.name})
        return _days_off(conn, did, day)


@router.delete("/dealer/days-off/{row_id}")
def remove_day_off(row_id: int, c: CompanyCtx = WRITER, day: date = Depends(today)):
    with get_engine().begin() as conn:
        if not conn.execute(text("delete from days_off where id = :i and dealer_id = :d and day >= :t"), {"i": row_id, "d": c.principal.dealer_id, "t": day}).rowcount:
            raise HTTPException(404, "Day not found.")
        return _days_off(conn, c.principal.dealer_id, day)


def _numbers(conn, dealer_id: int) -> dict:
    n = store.numbers(conn, dealer_id)
    lim = limits(n)
    cid = conn.execute(text("select company_id from dealers where id = :d"), {"d": dealer_id}).scalar()
    # only to read: the company sets the holidays
    n |= {"weekly_off": sorted({h["weekday"] for h in Calendar(conn, cid, dealer_id).rows if h["weekday"] is not None and not h["areas"] and (not h["dealers"] or dealer_id in h["dealers"]) and not h["to_day"]})}
    return n | {"visit_radius_m": lim.radius_m, "visit_accuracy_m": lim.accuracy_m, "day_close_time": get_erp_config()["day_close_time"].value}


@router.get("/dealer/route-settings")
def route_settings(c: CompanyCtx = DEALER):
    with get_engine().connect() as conn:
        return _numbers(conn, c.principal.dealer_id)


@router.put("/dealer/route-settings")
def set_route_settings(body: NumbersIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    did, new = c.principal.dealer_id, body.model_dump(exclude={"weekly_off"})
    with get_engine().begin() as conn:
        old = _numbers(conn, did)
        conn.execute(text("""insert into dealer_route_settings (dealer_id, company_id, numbers, source_tag) values (:d, :c, cast(:n as jsonb), 'real')
            on conflict (dealer_id) do update set numbers = excluded.numbers"""), {"d": did, "c": c.id, "n": json.dumps(new)})
        log_change(conn, c.id, at, c.principal.user_id, "route_settings", None, old, new)
        return _numbers(conn, did)


# ---------- the report, for the dealer and for the company ----------
def _span(period: Literal["day", "week", "month"] = Query("week"), day: date = Depends(today)) -> tuple[date, date]:
    return day - timedelta(days={"day": 0, "week": 6, "month": 29}[period]), day


@router.get("/dealer/missed/report")
def dealer_report(span: tuple[date, date] = Depends(_span), c: CompanyCtx = DEALER):
    with get_engine().connect() as conn:
        return {"since": span[0], "until": span[1], "salesmen": store.report(conn, c.id, *span, c.principal.dealer_id)}


@router.get("/missed/report")
def company_report(span: tuple[date, date] = Depends(_span), c: CompanyCtx = Depends(company)):
    """Also the shops that were missed three days or more in a row and still wait."""
    with get_engine().connect() as conn:
        waiting = conn.execute(text("""select coalesce(s.name, s.ext_id) as shop, coalesce(m.name, m.ext_id) as salesman, d.name dealer, x.missed_days, x.from_day, x.status, x.to_day from missed_shops x
            join shops s on s.id = x.shop_id join salesmen m on m.id = x.salesman_id join dealers d on d.id = x.dealer_id where x.company_id = :c and x.missed_days >= 3 and x.from_day >= :a
              and x.status in ('ask', 'moving', 'moved') and not exists (select 1 from missed_shops y where y.shop_id = x.shop_id and y.from_day > x.from_day)
              and not exists (select 1 from sr_day_shops z where z.shop_id = x.shop_id and z.day = x.to_day and z.result = 'visited') order by x.missed_days desc, shop limit 100"""),
                               {"c": c.id, "a": span[0]}).mappings().all()
        return {"since": span[0], "until": span[1], "salesmen": store.report(conn, c.id, *span), "waiting": [dict(r) for r in waiting]}
