"""News for shops, dealers and salesmen (NTF-003): read from the records themselves, so nothing can be missing or doubled.
What is new is kept per user, so it is the same on every phone."""
from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import AwareDatetime, BaseModel, Field
from sqlalchemy import text

from app.clock import now
from app.db import get_engine
from app.security import CompanyCtx, company_for

router = APIRouter(prefix="/news", tags=["news"])
READER = Depends(company_for("shop", "dealer", "sr"))
DAYS, MOST = 14, 30
SHOP = "coalesce(s.name, s.ext_id)"
SQL = {
    "shop": """select e.ts at, 'order_' || e.status kind, o.order_no subject, e.reason note from order_events e join orders o on o.id = e.order_id
          where e.company_id = :c and o.shop_id = :me and e.actor_role <> 'shop' and e.status <> 'requested'
        union all select e.ts, 'order_by_salesman', o.order_no, coalesce(m.name, m.ext_id) from order_events e join orders o on o.id = e.order_id left join salesmen m on m.id = o.salesman_id
          where e.company_id = :c and o.shop_id = :me and e.actor_role = 'sr' and e.status = 'requested'
        union all select t.decided_at, 'return_' || t.status, p.name, t.decision_note from returns t join products p on p.id = t.product_id where t.company_id = :c and t.shop_id = :me and t.decided_at is not null
        union all select g.answered_at, g.kind || '_' || g.status, coalesce(g.amount::text, ''), g.answer from shop_messages g where g.company_id = :c and g.shop_id = :me and g.answered_at is not null""",
    "dealer": f"""select e.ts at, case when e.status = 'cancelled' then 'shop_cancelled' else 'new_order' end kind, o.order_no || ' · ' || {SHOP} subject, null note from order_events e
          join orders o on o.id = e.order_id join shops s on s.id = o.shop_id where e.company_id = :c and o.dealer_id = :me and ((e.status = 'requested') or (e.status = 'cancelled' and e.actor_role = 'shop'))
        union all select e.ts, 'failed_delivery', o.order_no || ' · ' || {SHOP}, e.reason from order_events e join orders o on o.id = e.order_id join shops s on s.id = o.shop_id
          where e.company_id = :c and o.dealer_id = :me and e.status = 'failed' and e.actor_role = 'sr'
        union all select g.at, 'shop_' || g.kind, {SHOP}, g.note from shop_messages g join shops s on s.id = g.shop_id where g.company_id = :c and g.dealer_id = :me
        union all select z.submitted_at, 'hand_over', coalesce(m.name, m.ext_id), z.note from sr_closings z join salesmen m on m.id = z.salesman_id where z.company_id = :c and z.dealer_id = :me
        union all select a.ts, 'problem', coalesce(m.name, m.ext_id), a.detail->>'note' from alerts a join salesmen m on m.id = a.salesman_id
          where a.company_id = :c and m.dealer_id = :me and a.kind = 'problem_report'
        union all select x.answered_at, 'em_transfer_' || x.status, coalesce(m.name, m.ext_id), x.note from emergency_transfers x join salesmen m on m.id = x.to_salesman_id
          where x.company_id = :c and x.dealer_id = :me and x.answered_at is not null
        union all select x.created_at, 'missed_twice', {SHOP}, null from missed_shops x join shops s on s.id = x.shop_id where x.company_id = :c and x.dealer_id = :me and x.missed_days = 2 and x.status <> 'undone'
        union all select max(x.asked_at), 'missed_ask', case when count(*) = 1 then min({SHOP}) else count(*)::text end, null from missed_shops x join shops s on s.id = x.shop_id
          where x.company_id = :c and x.dealer_id = :me and x.asked_at is not null and x.status <> 'undone' group by x.salesman_id, x.from_day
        union all select x.auto_at, 'missed_auto', {SHOP}, x.to_day::text from missed_shops x join shops s on s.id = x.shop_id where x.company_id = :c and x.dealer_id = :me and x.auto_at is not null""",
    "sr": f"""select e.ts at, 'order_' || e.status kind, o.order_no || ' · ' || {SHOP} subject, e.reason note from order_events e join orders o on o.id = e.order_id join shops s on s.id = o.shop_id
          where e.company_id = :c and o.salesman_id = :me and e.actor_role in ('dealer', 'company_user') and e.status in ('placed', 'cancelled')
        union all select e.ts, case when e.status = 'cancelled' then 'shop_cancelled' else 'shop_order' end, o.order_no || ' · ' || {SHOP}, null from order_events e join orders o on o.id = e.order_id
          join shops s on s.id = o.shop_id join salesmen m on m.id = :me and m.dealer_id = o.dealer_id where e.company_id = :c and e.actor_role = 'shop' and e.status in ('requested', 'cancelled')
        union all select z.accepted_at, 'hand_over_accepted', to_char(z.cash_counted, 'FM999999990.00'), z.dealer_note from sr_closings z where z.company_id = :c and z.salesman_id = :me and z.accepted_at is not null
        union all select p.saved_at, 'plan', p.day::text, null from dealer_day_plans p join salesmen m on m.dealer_id = p.dealer_id where p.company_id = :c and m.id = :me and p.confirmed_by is not null
          and exists (select 1 from sr_day_shops z where z.salesman_id = m.id and z.day = p.day)
        union all select v.at, 'em_' || v.action, '', v.note from emergency_events v join emergencies e on e.id = v.emergency_id
          where v.company_id = :c and e.salesman_id = :me and v.role in ('dealer', 'company_user') and v.action in ('pause', 'resume', 'assist', 'reassign', 'resolve')
        union all select v.at, 'em_shops', coalesce(m.name, m.ext_id), v.note from emergency_events v join emergencies e on e.id = v.emergency_id join salesmen m on m.id = e.salesman_id
          where v.company_id = :c and v.action = 'reassign' and (v.detail->>'to')::int = :me
        union all select x.created_at, 'em_transfer', coalesce(m.name, m.ext_id), null from emergency_transfers x join salesmen m on m.id = x.from_salesman_id where x.company_id = :c and x.to_salesman_id = :me""",
}


class DeviceIn(BaseModel):
    token: str = Field(min_length=20, max_length=512)
    lang: Literal["bn", "en"] = "bn"


class SeenIn(BaseModel):
    up_to: AwareDatetime  # the newest one on the screen: what came after it stays new


@router.get("")
def news(c: CompanyCtx = READER, at: datetime = Depends(now)):
    me = {"shop": c.principal.shop_id, "dealer": c.principal.dealer_id, "sr": c.principal.salesman_id}[c.principal.role]
    if me is None:
        return {"unread": 0, "items": []}
    with get_engine().connect() as conn:
        seen = conn.execute(text("select news_seen_at from users where id = :u"), {"u": c.principal.user_id}).scalar()
        rows = conn.execute(text(f"select * from ({SQL[c.principal.role]}) x where at >= :since order by at desc limit {MOST}"),
                            {"c": c.id, "me": me, "since": at - timedelta(days=DAYS)}).mappings().all()
    items = [{**r, "unread": seen is None or r["at"] > seen} for r in rows]
    return {"unread": sum(x["unread"] for x in items), "items": items}


@router.post("/seen", status_code=204)
def mark_seen(body: SeenIn, c: CompanyCtx = READER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        conn.execute(text("update users set news_seen_at = greatest(coalesce(news_seen_at, :t), :t) where id = :u"), {"t": min(body.up_to, at), "u": c.principal.user_id})


@router.post("/device", status_code=204)
def add_device(body: DeviceIn, c: CompanyCtx = READER, at: datetime = Depends(now)):
    """This phone gets the news of this user from now on; a phone belongs to the last one who signed in on it."""
    with get_engine().begin() as conn:
        conn.execute(text("""insert into push_devices (company_id, user_id, token, lang, pushed_at, source_tag) values (:c, :u, :t, :l, :at, 'real')
            on conflict (token) do update set lang = excluded.lang, company_id = excluded.company_id, user_id = excluded.user_id,
            pushed_at = case when push_devices.user_id = excluded.user_id then push_devices.pushed_at else excluded.pushed_at end"""),
                     {"c": c.id, "u": c.principal.user_id, "t": body.token, "l": body.lang, "at": at})


@router.post("/device/off", status_code=204)
def remove_device(body: DeviceIn, c: CompanyCtx = READER):
    with get_engine().begin() as conn:
        conn.execute(text("delete from push_devices where token = :t and user_id = :u"), {"t": body.token, "u": c.principal.user_id})
