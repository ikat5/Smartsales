"""Shops that were missed: which day, which place in the route, and what the dealer is asked. Pure: stops and settings in, answers out."""
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, time, timedelta
from typing import NamedTuple

from engines.roads import haversine_km

LOOK_DAYS = 14  # so far ahead a free day is looked for


@dataclass(frozen=True)
class Rules:
    """Section 5 of MASTER_PROMPT.md. Defaults for tests; the app reads config/erp.yaml and the dealer's own settings."""
    extra_km: float = 2
    extra_min: float = 15
    early_min: float = 15  # groups 1 to 3 go in the first half when that adds no more than this
    near_km: float = 2
    most: int = 25
    many: int = 8  # more than this missed in one day: ask the dealer once
    start: time = time(9)
    end: time = time(18)
    visit_min: float = 20
    speed: float = 20
    detour: float = 1.3


class Stop(NamedTuple):
    id: int
    lon: float | None
    lat: float | None


class Place(NamedTuple):
    at: int  # the place in the list, 0 = first
    km: float
    minutes: float  # on the road, without the visit itself
    problem: str | None = None  # far | full

    @property
    def fits(self) -> bool:
        return self.problem is None


def road_km(a: tuple, b: tuple, r: Rules) -> float:
    # shortcut: road km = straight km x detour, as in the plan of the day; ask the road server when it is our own
    return 0.0 if None in a or None in b else float(haversine_km(*a, *b)) * r.detour


def _places(stops: list[Stop]) -> list[tuple]:
    return [(s.lon, s.lat) for s in stops if s.lon is not None and s.lat is not None]


def day_minutes(stops: list[Stop], home: tuple, r: Rules) -> float:
    """From the start of work to the end of the last visit."""
    way = [home, *_places(stops)]
    return sum(road_km(a, b, r) for a, b in zip(way, way[1:])) / r.speed * 60 + len(stops) * r.visit_min


def place(stops: list[Stop], shop: Stop, home: tuple, group: int, r: Rules) -> Place:
    """Where the shop adds the least road. Nothing planned is ever pushed out."""
    room = (r.end.hour - r.start.hour) * 60 + r.end.minute - r.start.minute
    if shop.lon is None or shop.lat is None:
        best = Place(len(stops), 0.0, 0.0)
    else:
        me, way, options = (shop.lon, shop.lat), [home, *((s.lon, s.lat) for s in stops)], []
        for i in range(len(stops) + 1):
            km = road_km(way[i], me, r) + (road_km(me, way[i + 1], r) - road_km(way[i], way[i + 1], r) if i < len(stops) else 0)
            options.append(Place(i, round(max(km, 0), 2), round(max(km, 0) / r.speed * 60, 1)))
        best = min(options, key=lambda p: (p.km, p.at))
        early = min(options[:len(stops) // 2 + 1], key=lambda p: (p.km, p.at))
        if group <= 3 and early.minutes <= r.early_min and early.km <= r.extra_km:
            best = early
    if best.km > r.extra_km or best.minutes > r.extra_min:
        return best._replace(problem="far")
    if len(stops) >= r.most or day_minutes(stops, home, r) + best.minutes + r.visit_min > room:
        return best._replace(problem="full")
    return best


def group_of(promised: bool = False, delivery: bool = False, missed_days: int = 0, late_due: bool = False) -> int:
    """1 payment promised for that day, 2 delivery waiting, 3 missed two days or more, 4 late dues, 5 the rest."""
    return 1 if promised else 2 if delivery else 3 if missed_days >= 2 else 4 if late_due else 5


def free_days(after: date, weekly_off: set[int], days_off: set[date], market_closed: set[int]) -> list[date]:
    days = (after + timedelta(days=i) for i in range(1, LOOK_DAYS + 1))
    return [d for d in days if d.weekday() not in weekly_off | market_closed and d not in days_off]


def next_day(after: date, weekly_off: set[int], days_off: set[date], market_closed: set[int]) -> date | None:
    """The next day this salesman works and this market is open."""
    return next(iter(free_days(after, weekly_off, days_off, market_closed)), None)


def suggest_day(free: list[date], planned: set[date], usual: Iterable[int]) -> date | None:
    """The next day he visits that market: a saved plan, else the weekday he came most often (twice or more), else the next free day."""
    known = [d for d in free if d in planned]
    if known:
        return known[0]
    often = Counter(usual).most_common(1)
    return next((d for d in free if often and often[0][1] > 1 and d.weekday() == often[0][0]), free[0] if free else None)


def who_passes(routes: dict[int, list[Stop]], shop: Stop, homes: dict[int, tuple], not_him: int, r: Rules) -> int | None:
    """A salesman who comes within `near_km` that day and has room; the nearest one."""
    if shop.lon is None:
        return None
    near = [(min(road_km(p, (shop.lon, shop.lat), r) for p in _places(stops)), sid) for sid, stops in routes.items() if sid != not_him and _places(stops)]
    return next((sid for km, sid in sorted(near) if km <= r.near_km and place(routes[sid], shop, homes[sid], 5, r).problem != "full"), None)


def share(shops: list[Stop], routes: dict[int, list[Stop]], r: Rules) -> dict[int, list[int]]:
    """Shops of a whole missed day, each to the nearest salesman who has room. A shop nobody has room for is left out."""
    out: dict[int, list[int]] = {sid: [] for sid in routes}
    for s in shops:
        def far(sid: int, s: Stop = s) -> tuple:
            return (min((road_km(p, (s.lon, s.lat), r) for p in _places(routes[sid])), default=0.0), len(routes[sid]) + len(out[sid]), sid)
        free = [sid for sid in routes if len(routes[sid]) + len(out[sid]) < r.most]
        if free:
            out[min(free, key=far)].append(s.id)
    return out


def tone(days: int) -> str | None:
    return None if days < 1 else "yellow" if days == 1 else "red" if days == 2 else "answer"
