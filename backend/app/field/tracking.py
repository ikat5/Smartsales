"""GPS tracking rules as pure functions (lane C, ticket C4): which pings are stored, route adherence, phone match."""
from datetime import datetime, time, timedelta

from app.field.checkin import BD
from app.security import normalize_phone


def drop_reason(at: datetime, checked_in: bool, work_start: time, work_end: time | None) -> str | None:
    """Why a ping is not stored, or None when it is. Hours are Bangladesh time, both ends inclusive.
    shortcut: a market without work_end stores until midnight; the plan has no company default for it."""
    if not checked_in:
        return "not_checked_in"
    t = at.astimezone(BD).time()
    if t < work_start:
        return "before_work_start"
    if work_end is not None and t > work_end:
        return "after_work_end"
    return None


def contact(market: bool, checked_in: bool, ended: bool, seen_at: datetime | None, at: datetime, limit_min: float) -> str:
    """What the dealer may be told about a salesman now. `no_contact` says only that: the phone can be off, without internet, or in a tunnel."""
    if not market:
        return "off"
    if not checked_in:
        return "not_started"
    if ended:
        return "finished"
    return "online" if seen_at is not None and at - seen_at <= timedelta(minutes=limit_min) else "no_contact"


FUTURE_S, BEFORE_S, MAX_AGE_H = 60, 60, 24


def late_point_reason(ts: datetime, at: datetime, checked_in_at: datetime | None, ended_at: datetime | None,
                      work_start: time, work_end: time | None) -> str | None:
    """Why a point the phone kept while it was offline is not stored, or None. `ts` comes from the phone, so it must lie between
    the check-in and the end of work, both known to the server; a minute each way allows for the network delay."""
    if ts > at + timedelta(seconds=FUTURE_S):
        return "in_future"
    if ts < at - timedelta(hours=MAX_AGE_H):
        return "too_old"
    if checked_in_at is not None and ts < checked_in_at - timedelta(seconds=BEFORE_S):
        return "before_check_in"
    if ended_at is not None and ts > ended_at:
        return "work_ended"
    return drop_reason(ts, checked_in_at is not None, work_start, work_end)


def route_adherence(routes: list[list[int]], visited: list[int]) -> dict:
    """How well the visits follow the plan. `routes`: shop ids of each route of the assigned market, in visit order;
    `visited`: shop ids in visit-time order (repeats allowed). Planned = the routes the SR worked (at least one shop
    visited), or all routes if none. in_order: the planned shops visited were first visited in plan order.
    outside: visited shops that are on no route of the market. share: planned shops visited / planned (None: no plan)."""
    seen = list(dict.fromkeys(visited))
    on_market = {s for r in routes for s in r}
    worked = [r for r in routes if set(r) & set(seen)] or routes
    planned = list(dict.fromkeys(s for r in worked for s in r))
    got = [s for s in seen if s in set(planned)]
    rank = {s: i for i, s in enumerate(planned)}
    return dict(planned=planned, visited=got, missed=[s for s in planned if s not in set(seen)],
                outside=[s for s in seen if s not in on_market], in_order=[rank[s] for s in got] == sorted(rank[s] for s in got),
                share=len(got) / len(planned) if planned else None)


def area_cover(plan: list[tuple[int, str | None]], visited: set[int]) -> list[dict]:
    """Areas of the planned shops in route order, each with its shops planned and visited. `plan`: (shop id, area name)."""
    out: dict[str, dict] = {}
    for shop, area in dict(plan).items():
        a = out.setdefault(area or "Unknown area", dict(name=area or "Unknown area", planned=0, visited=0))
        a["planned"] += 1
        a["visited"] += shop in visited
    return list(out.values())


def phone_matches(stored: str | None, query: str) -> bool:
    """True when the stored phone is the searched number, however either was written. A bad query raises ValueError."""
    want = normalize_phone(query)
    try:
        return stored is not None and normalize_phone(stored) == want
    except ValueError:
        return False
