"""Holidays of the company: one day, or a weekday from a day on, for everybody, for some dealers or for some areas.

No day is a holiday by itself. On a holiday no route is planned by the server; orders, payments, dues and stock work as on any day.
A holiday that has begun is not changed: it ends, and a new one starts."""
import json
from datetime import date, datetime, timedelta

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import text

from app.trade.change_log import log_change

# the place of a market: its starting point, else its fence, else its shops
PLACE = """coalesce(k.start_point, st_centroid(k.fence), (select st_centroid(st_collect(s.geom)) from routes r join route_shops rs on rs.route_id = r.id
    join shops s on s.id = rs.shop_id where r.market_id = k.id))"""


class HolidayIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=2, max_length=80)
    day: date | None = None
    weekday: int | None = Field(None, ge=0, le=6)  # Monday = 0
    from_day: date | None = None
    to_day: date | None = None
    dealers: list[int] = Field(default_factory=list, max_length=1000)  # both empty: everybody
    areas: list[str] = Field(default_factory=list, max_length=500)

    @model_validator(mode="after")
    def _one(self):
        if (self.day is None) == (self.weekday is None):
            raise ValueError("Pick one day, or a day of the week.")
        if self.day and (self.from_day or self.to_day):
            raise ValueError("Only a weekly holiday has a first and a last day.")
        if self.from_day and self.to_day and self.to_day < self.from_day:
            raise ValueError("The last day is before the first day.")
        return self


def counts(h: dict, day: date, dealer_id: int | None, units: set[str]) -> bool:
    """This holiday, on this day, for this dealer or a market in these areas."""
    if h["day"] is not None and h["day"] != day:
        return False
    if h["weekday"] is not None and (h["weekday"] != day.weekday() or (h["from_day"] and day < h["from_day"]) or (h["to_day"] and day > h["to_day"])):
        return False
    if not h["dealers"] and not h["areas"]:
        return True
    return dealer_id in (h["dealers"] or []) or bool(units & set(h["areas"] or []))


def rows(conn, cid) -> list[dict]:
    return [dict(r) for r in conn.execute(text("select id, name, day, weekday, from_day, to_day, dealers, areas, source_tag from holidays where company_id = :c and removed_at is null order by day nulls first, weekday, id"),
                                          {"c": cid}).mappings()]


class Calendar:
    """The holidays that touch one dealer. `units`: market -> its district and upazila."""

    def __init__(self, conn, cid, dealer_id: int | None):
        self.dealer_id, self.rows, self.units = dealer_id, rows(conn, cid), {}
        if self.rows and dealer_id is not None:
            areas = any(h["areas"] for h in self.rows)
            self.units = {r.id: set(r.units) for r in conn.execute(text(f"""select k.id, {"array(select u.id from admin_units u where u.level in ('district', 'upazila') and st_covers(u.geom, " + PLACE + "))" if areas else "array[]::text[]"} units
                from markets k where k.company_id = :c and k.dealer_id = :d"""), {"c": cid, "d": dealer_id})}

    def market(self, day: date, market_id: int | None) -> str | None:
        """The name of the holiday in this market."""
        return next((h["name"] for h in self.rows if counts(h, day, self.dealer_id, self.units.get(market_id, set()))), None)

    def dealer(self, day: date) -> str | None:
        """The name of the holiday when nobody of this dealer works: for the dealer, or in every market."""
        own = next((h["name"] for h in self.rows if counts(h, day, self.dealer_id, set())), None)
        if own or not self.units:
            return own
        names = [self.market(day, m) for m in self.units]
        return names[0] if all(names) else None

    def off(self, first: date, days: int, market_id: int | None) -> set[date]:
        return {d for d in (first + timedelta(days=i) for i in range(days + 1)) if self.market(d, market_id)}

    def coming(self, first: date, days: int = 60) -> list[dict]:
        """For the dealer and the salesmen: every holiday of the next days, also one that closes only some markets."""
        out = []
        for d in (first + timedelta(days=i) for i in range(days + 1)):
            if name := self.dealer(d):
                out.append({"day": d, "name": name, "markets": None})
            else:
                part = {m: n for m in self.units if (n := self.market(d, m))}
                if part:
                    out.append({"day": d, "name": next(iter(part.values())), "markets": sorted(part)})
        return out


def _check(conn, cid, b: HolidayIn, today: date) -> None:
    if b.day and b.day < today or b.from_day and b.from_day < today:
        raise HTTPException(422, "A holiday can start today or later. The past stays as it was.")
    if set(b.dealers) - set(conn.execute(text("select id from dealers where company_id = :c and id = any(:i)"), {"c": cid, "i": b.dealers}).scalars()):
        raise HTTPException(422, "Pick dealers from your list.")
    if set(b.areas) - set(conn.execute(text("select id from admin_units where id = any(:i) and level in ('district', 'upazila')"), {"i": b.areas}).scalars()):
        raise HTTPException(422, "Pick districts or upazilas from the list.")


def _shown(h) -> dict:
    return {k: h[k] for k in ("name", "day", "weekday", "from_day", "to_day", "dealers", "areas")}


def add(conn, cid, b: HolidayIn, today: date, at: datetime, user_id, tag: str, before: dict | None = None) -> int:
    _check(conn, cid, b, today)
    p = b.model_dump() | {"from_day": b.from_day or (today if b.weekday is not None else None)}
    if conn.execute(text("""select 1 from holidays where company_id = :c and removed_at is null and day is not distinct from cast(:day as date) and weekday is not distinct from cast(:w as int)
            and coalesce(dealers, '[]') = cast(:dl as jsonb) and coalesce(areas, '[]') = cast(:ar as jsonb) and (to_day is null or to_day >= :t)"""),
                    {"c": cid, "day": b.day, "w": b.weekday, "dl": json.dumps(sorted(set(b.dealers))), "ar": json.dumps(sorted(set(b.areas))), "t": p["from_day"] or b.day}).scalar():
        raise HTTPException(409, "This holiday is in the calendar already.")
    i = conn.execute(text("""insert into holidays (company_id, name, day, weekday, from_day, to_day, dealers, areas, source_tag)
        values (:c, :name, :day, :weekday, :from_day, :to_day, cast(:dl as jsonb), cast(:ar as jsonb), :t) returning id"""),
                     p | {"c": cid, "t": tag, "dl": json.dumps(sorted(set(b.dealers))) if b.dealers else None, "ar": json.dumps(sorted(set(b.areas))) if b.areas else None}).scalar_one()
    log_change(conn, cid, at, user_id, "holiday_changed" if before else "holiday_added", b.name, before, _shown(p), tag=tag)
    return i


def _end(conn, cid, holiday_id: int, today: date, at: datetime):
    h = conn.execute(text("select * from holidays where id = :i and company_id = :c and removed_at is null for update"), {"i": holiday_id, "c": cid}).mappings().first()
    if h is None:
        raise HTTPException(404, "Holiday not found.")
    last = h["day"] or h["to_day"]
    if last and last < today:
        raise HTTPException(409, "This holiday is over. The past stays as it was.")
    if h["weekday"] is not None and h["from_day"] and h["from_day"] < today:
        conn.execute(text("update holidays set to_day = :d where id = :i"), {"d": today - timedelta(days=1), "i": holiday_id})
    else:
        conn.execute(text("update holidays set removed_at = :at where id = :i"), {"at": at, "i": holiday_id})
    return h


def change(conn, cid, holiday_id: int, b: HolidayIn, today: date, at: datetime, user_id, tag: str) -> None:
    add(conn, cid, b, today, at, user_id, tag, _shown(_end(conn, cid, holiday_id, today, at)))


def remove(conn, cid, holiday_id: int, today: date, at: datetime, user_id) -> None:
    h = _end(conn, cid, holiday_id, today, at)
    log_change(conn, cid, at, user_id, "holiday_removed", h["name"], _shown(h), None, tag=h["source_tag"])


def listing(conn, cid, today: date) -> list[dict]:
    """The company's calendar with names, without what is over."""
    out = [h for h in rows(conn, cid) if not (h["day"] or h["to_day"]) or (h["day"] or h["to_day"]) >= today]
    dealers = dict(conn.execute(text("select id, name from dealers where company_id = :c"), {"c": cid}).all())
    units = dict(conn.execute(text("select id, name from admin_units where id = any(:i)"), {"i": [a for h in out for a in h["areas"] or []]}).all())
    plans = dict(conn.execute(text("select day, count(*) from dealer_day_plans where company_id = :c and day >= :t group by day"), {"c": cid, "t": today}).all())
    return [h | {"dealer_names": [dealers.get(d, "?") for d in h["dealers"] or []], "area_names": [units.get(a, a) for a in h["areas"] or []], "plans": plans.get(h["day"], 0)} for h in out]
