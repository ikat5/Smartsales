"""The dealer's live view of the own salesmen: who works, where they were last, how far the day is. Mounted under /trade/dealer/live.

Positions exist only between start and end of work. An old position is given with its time; the page must show it as old."""
from datetime import date, datetime, time
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from app.alerts import write_alert
from app.clock import DHAKA, now, today
from app.db import get_engine
from app.erp_config import get_erp_config
from app.field.attendance import on_list, today_market
from app.field.demo_walk import day_map
from app.field.tracking import contact
from app.field.tracking_api import looked
from app.security import CompanyCtx, company_for
from app.trade import closing, emergencies, performance, shop_accounts

router = APIRouter(prefix="/dealer/live", tags=["trade"])
DEALER = Depends(company_for("dealer"))

MEN_SQL = """select m.id, coalesce(m.name, m.ext_id) as name, m.phone, k.id market_id, k.name market, t.checked_in_at,
      (select max(g.ts) from alerts g where g.company_id = :c and g.salesman_id = m.id and g.day = :day and g.kind = 'work_ended' and g.detail->>'resumed_at' is null) ended_at,
      p.ts last_at, st_x(p.point) lon, st_y(p.point) lat, p.accuracy_m accuracy, p.heading_deg heading, p.speed_mps speed, p.source_tag,
      greatest(f.seen_at, p.ts) seen_at, f.waiting, f.refused,
      (select coalesce(sum(l.qty * l.unit_price), 0)::float from orders o join order_lines l on l.order_id = o.id where o.company_id = :c and o.salesman_id = m.id and o.order_day = :day and o.status <> 'cancelled') sold,
      ((select coalesce(sum(x.paid), 0) from shop_ledger x where x.company_id = :c and x.salesman_id = m.id and x.at between :lo and :hi)
        + (select coalesce(sum(t.amount_collected), 0) from delivery_trips t where t.company_id = :c and t.salesman_id = m.id and t.at between :lo and :hi))::float collected,
      (select count(*) from visits v where v.company_id = :c and v.salesman_id = m.id and v.verdict <> 'verified' and v.decision is null and v.visit_ts between :lo and :hi) doubtful
    from salesmen m left join sr_assignments a on a.salesman_id = m.id and a.day = :day
    left join markets k on k.id = a.market_id and k.company_id = m.company_id
    left join attendance t on t.salesman_id = m.id and t.day = :day left join sr_phones f on f.salesman_id = m.id
    left join lateral (select ts, point, accuracy_m, heading_deg, speed_mps, source_tag from location_pings
        where company_id = m.company_id and salesman_id = m.id and ts between :lo and :hi order by ts desc limit 1) p on true
    where m.company_id = :c and m.dealer_id = :d and (cast(:one as int) is null or m.id = :one) order by m.name, m.id"""
# a visit counts when it has an ending; standing near a shop is no visit
SHOPS_SQL = """select s.id, coalesce(s.name, s.ext_id) as name, st_x(s.geom) lon, st_y(s.geom) lat, exists (select 1 from visits v where v.company_id = :c and v.salesman_id = :s and v.shop_id = s.id
        and v.left_at is not null and v.visit_ts between :lo and :hi) done
    from routes r join route_shops rs on rs.route_id = r.id and rs.company_id = r.company_id join shops s on s.id = rs.shop_id
    left join sr_day_shops z0 on z0.salesman_id = :s and z0.day = :day and z0.shop_id = s.id where r.company_id = :c and """ + on_list("s", "day", "m") + " order by z0.pos nulls last, r.market_id <> :m, r.id, rs.seq"


class IncidentIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    what: Literal["phone", "network", "other"]
    note: str = Field("", max_length=500)


def day_params(cid, day: date) -> dict:
    return dict(c=cid, day=day, lo=datetime.combine(day, time.min, DHAKA), hi=datetime.combine(day, time.max, DHAKA))


def _params(c: CompanyCtx, day: date, one: int | None = None) -> dict:
    return day_params(c.id, day) | dict(d=c.principal.dealer_id, one=one)


def _men(conn, c: CompanyCtx, at: datetime, one: int | None = None) -> list[dict]:
    p, limit = _params(c, today(at), one), float(get_erp_config()["no_contact_min"].value)
    did = {r["salesman_id"]: r for r in performance.rows(conn, c.id, p["day"], p["day"], p["day"], c.principal.dealer_id, one)}
    out = []
    for m in conn.execute(text(MEN_SQL), p).mappings().all():
        shops = {r["id"]: r for r in conn.execute(text(SHOPS_SQL), p | dict(s=m["id"], m=m["market_id"])).mappings()} if m["market_id"] else {}
        out.append({k: v for k, v in m.items() if k != "market_id"} | dict(
            state=contact(m["market_id"] is not None, m["checked_in_at"] is not None, m["ended_at"] is not None, m["seen_at"], at, limit),
            day={k: did[m["id"]][k] for k in ("state", "leave", "orders", "deliveries", "delivered_qty", "delivered_amount", "returns")},
            stops=[{k: r[k] for k in ("id", "name", "lon", "lat", "done")} for r in shops.values()], shops=len(shops), done=sum(r["done"] for r in shops.values()), next_shop=next((r["name"] for r in shops.values() if not r["done"]), None)))
    return out


def _one(conn, c: CompanyCtx, at: datetime, salesman_id: int) -> dict:
    found = _men(conn, c, at, salesman_id)
    if not found:
        raise HTTPException(404, "This is not one of your salesmen.")
    return found[0]


@router.get("")
def live(c: CompanyCtx = DEALER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        office = conn.execute(text("select name, st_x(point) lon, st_y(point) lat from dealers where id = :d and company_id = :c and point is not null"), _params(c, today(at))).mappings().first()
        men = _men(conn, c, at)
        for m in men:
            if m["last_at"]:  # a place is shown, so this is a look at it
                looked(conn, c, m["id"], today(at), at)
    return {"at": at, "no_contact_min": get_erp_config()["no_contact_min"].value, "office": office and dict(office), "salesmen": men}


@router.get("/{salesman_id}")
def live_day(salesman_id: int, c: CompanyCtx = DEALER, at: datetime = Depends(now)):
    """The map of one salesman's day: the same data as on the salesman's own map. Opening it is written down."""
    with get_engine().begin() as conn:
        man, did = _one(conn, c, at, salesman_id), c.principal.dealer_id
        looked(conn, c, salesman_id, today(at), at)
        facts = {s["id"]: s for s in shop_accounts.shops(conn, c.id, did)}
        urgent = [e for e in emergencies.listing(conn, c.id, did, salesman_id)["rows"] if e["status"] != "resolved" or e["day"] == today(at)]
        goods = closing.goods_of_day(conn, c.id, did, salesman_id, today(at))
    keep = ("owed", "promised_day", "pending", "pending_qty", "next_delivery", "last_delivery", "last_payment", "last_order")
    return {"salesman": man | {"stops": [s | {k: facts[s["id"]][k] for k in keep if s["id"] in facts} for s in man["stops"]]}, "emergencies": urgent, "goods": goods,
            "map": day_map(c.id, salesman_id, today(at))}


@router.post("/{salesman_id}/incident", status_code=201)
def incident(salesman_id: int, body: IncidentIn, c: CompanyCtx = DEALER, at: datetime = Depends(now)):
    """The dealer heard why there is no contact. Management sees it with the alerts; it explains missing positions of the day."""
    if c.is_demo:
        raise HTTPException(403, "The demo company is read-only.")
    if body.what == "other" and not body.note:
        raise HTTPException(422, "Write what happened.")
    with get_engine().begin() as conn:
        _one(conn, c, at, salesman_id)
        market = today_market(conn, c.id, salesman_id, today(at))
        write_alert(conn, c.id, "phone_incident", ts=at, source_tag="real", salesman_id=salesman_id, market_id=market and market["id"],
                    detail={"what": body.what, "note": body.note})
    return {"ok": True}
