"""The dealer sees when the own salesmen started, ended and left the market. Mounted under /trade/dealer/attendance."""
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import text

from app.clock import now, today
from app.db import get_engine
from app.security import CompanyCtx, company_for

router = APIRouter(prefix="/dealer/attendance", tags=["trade"])
DAYS_SQL = """select a.salesman_id, a.day, k.name market, t.checked_in_at, t.status, t.source_tag,
      (select max(g.ts) from alerts g where g.company_id = :c and g.salesman_id = a.salesman_id and g.day = a.day and g.kind = 'work_ended' and g.detail->>'resumed_at' is null) ended_at,
      (select coalesce(json_agg(json_build_object('at', g.ts, 'back', g.detail->>'returned_at') order by g.ts), '[]') from alerts g
         where g.company_id = :c and g.salesman_id = a.salesman_id and g.day = a.day and g.kind = 'geofence_exit') outs
    from sr_assignments a join salesmen m on m.id = a.salesman_id join markets k on k.id = a.market_id left join attendance t on t.salesman_id = a.salesman_id and t.day = a.day
    where a.company_id = :c and m.dealer_id = :d and a.day between :lo and :day order by a.day desc"""


@router.get("")
def attendance(days: int = Query(14, ge=1, le=60), c: CompanyCtx = Depends(company_for("dealer")), at: datetime = Depends(now)):
    """The days with a route, the newest first. A day without a start is `absent`, and `waiting` while it is still today."""
    day = today(at)
    p = {"c": c.id, "d": c.principal.dealer_id, "day": day, "lo": day - timedelta(days=days - 1)}
    with get_engine().connect() as conn:
        men = conn.execute(text("select id, coalesce(name, ext_id) as name, phone from salesmen where company_id = :c and dealer_id = :d order by name, id"), p).mappings().all()
        rows = [dict(r) for r in conn.execute(text(DAYS_SQL), p).mappings()]
    for r in rows:
        r["status"] = r["status"] or ("waiting" if r["day"] == day else "absent")
    out = []
    for m in men:
        mine = [{k: v for k, v in r.items() if k != "salesman_id"} for r in rows if r["salesman_id"] == m["id"]]
        out.append({**m, "present": sum(r["checked_in_at"] is not None for r in mine), "late": sum(r["status"] == "late" for r in mine),
                    "absent": sum(r["status"] == "absent" for r in mine), "outs": sum(len(r["outs"]) for r in mine), "days": mine})
    return {"today": day, "from_day": p["lo"], "salesmen": out}
