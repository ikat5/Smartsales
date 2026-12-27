"""Which salesman visits which shops on a day. Pure: shops and settings in, lists out. The points are in config/erp.yaml."""
from dataclasses import dataclass
from datetime import date, timedelta
from math import ceil

from engines.roads import haversine_km


@dataclass(frozen=True)
class PlanShop:
    id: int
    market_id: int
    route_id: int
    seq: int
    lon: float | None = None
    lat: float | None = None
    tier: str | None = None
    owed: float = 0
    promised_day: date | None = None  # the day the shop said it will pay
    arriving: bool = False  # goods of this shop are delivered on the day
    last_visit: date | None = None
    first_order: date | None = None  # of the last 90 days
    last_order: date | None = None
    order_days: int = 0
    followup: bool = False  # the salesman wrote down to come back on this day, or on a day since then
    missed: bool = False  # on the last list, and nobody came


@dataclass(frozen=True)
class PlanMarket:
    id: int
    closed_days: tuple[int, ...] = ()  # weekdays, Monday = 0
    haat_days: tuple[int, ...] = ()
    ready: bool = True  # has a start point, so a salesman can check in


@dataclass(frozen=True)
class Rules:
    points: dict
    visit_gap: dict
    limit: int
    extra_km: float
    usual_factor: float


def score(s: PlanShop, m: PlanMarket, day: date, r: Rules) -> tuple[float, list[dict]]:
    """(points, reasons). A shop whose payment day is still to come gets no money reason: nobody asks before the day."""
    p, out = r.points, []

    def add(code: str, points: float, days: int | None = None):
        out.append((points, {"code": code} | ({} if days is None else {"days": days})))
    if s.owed > 0:
        late = (day - s.promised_day).days if s.promised_day else None
        if late is None:
            add("owes", p["owes"])
        elif late == 0:
            add("promise_today", p["promise"])
        elif late > 0:
            add("promise_late", p["promise"] + p["promise_late_per_day"] * min(late, p["promise_late_days_max"]), late)
    if s.arriving:
        add("goods_arrive", p["goods_arrive"])
    if s.followup:
        add("followup", p["followup"])
    if s.missed:
        add("missed", p["missed"])
    if s.last_visit is None:
        add("never_visited", p["never_visited"])
    else:
        gap, need = (day - s.last_visit).days, r.visit_gap.get(s.tier, r.visit_gap["other"])
        if gap >= need:
            add("visit_due", p["visit_due"] * min(gap / need, 2), gap)
    if s.order_days >= 3:  # fewer orders show no habit
        since = (day - s.last_order).days
        if since >= (s.last_order - s.first_order).days / (s.order_days - 1):
            add("order_due", p["order_due"], since)
    if (day + timedelta(days=1)).weekday() in m.haat_days:
        add("haat_tomorrow", p["haat_tomorrow"])
    out.sort(key=lambda x: -x[0])
    return p["any_shop"] + sum(x for x, _ in out), [x for _, x in out]


def build(shops: list[PlanShop], markets: list[PlanMarket], salesmen: dict[int, set[int]], day: date, r: Rules):
    """`salesmen`: id -> markets they worked in lately. Returns ({salesman: (market, [shop ids in walking order])},
    {shop: (points, reasons)}). Each salesman gets the market worth most, up to an even share of the shops."""
    by_market = {m.id: m for m in markets}
    scored = {s.id: score(s, by_market[s.market_id], day, r) for s in shops}
    can = [s for s in shops if by_market[s.market_id].ready and day.weekday() not in by_market[s.market_id].closed_days]
    if not can or not salesmen:
        return {}, scored
    share = min(r.limit, ceil(len(can) / len(salesmen)))
    left: dict[int, list[PlanShop]] = {}
    for s in sorted(can, key=lambda s: (-scored[s.id][0], s.route_id, s.seq, s.id)):
        left.setdefault(s.market_id, []).append(s)
    took: dict[int, tuple[int, list[PlanShop]]] = {}
    free = dict(salesmen)
    while free and left:
        worth = {m: sum(scored[s.id][0] for s in x[:share]) for m, x in left.items()}
        sid, mid = max(((sid, m) for sid in free for m in left),
                       key=lambda x: (worth[x[1]] * (r.usual_factor if x[1] in free[x[0]] else 1), all(m != x[1] for m, _ in took.values()), -x[1], -x[0]))
        took[sid] = (mid, left[mid][:share])
        left[mid] = left[mid][share:]
        if not left[mid]:
            del left[mid]
        del free[sid]
    for mid in {m for m, _ in took.values()}:  # fill up to the limit; salesmen who share a market each walk one piece of it
        team = sorted(sid for sid, (m, _) in took.items() if m == mid)
        pool, at = [s for sid in team for s in took[sid][1]], 0
        room = r.limit * len(team) - len(pool)
        pool, left[mid] = sorted(pool + left.get(mid, [])[:room], key=lambda s: (s.route_id, s.seq, s.id)), left.get(mid, [])[room:]
        for i, sid in enumerate(team):
            n = ceil((len(pool) - at) / (len(team) - i))
            took[sid] = (mid, pool[at:at + n])
            at += n
    lists = {sid: list(x) for sid, (_, x) in took.items() if x}
    for s in (s for x in left.values() for s in x):  # money promised for the day must not wait for the next visit to that market
        if s.lon is None or not any(x["code"].startswith("promise") for x in scored[s.id][1]):
            continue
        near = [(min(haversine_km(s.lon, s.lat, o.lon, o.lat) for o in x if o.lon is not None), sid) for sid, x in lists.items()
                if len(x) < r.limit and any(o.lon is not None for o in x)]
        if near and min(near)[0] <= r.extra_km:
            lists[min(near)[1]].append(s)
    return {sid: (took[sid][0], [s.id for s in x]) for sid, x in lists.items()}, scored
