"""One salesman's day on the map: the planned route from the supplying dealer, and what the records show really happened.

Pure functions. Nothing is guessed: an arrival is a stored visit, "entered" is a stored location point inside the shop's
radius, and a planned time is always marked as an estimate."""
from __future__ import annotations

from datetime import date

import numpy as np

from app.field.tracking import route_adherence
from app.trade.supply import ROAD, STRAIGHT, leg
from engines.roads import haversine_km

DONE = ("verified", "visited", "outside_location")


def shop_status(visit: dict | None, entered: bool, on_plan: bool, later_visited: bool, past: bool, radius_m: float) -> str:
    """verified          the visit started within the radius of the shop
    outside_location  the visit started farther away: verification failed
    visited           a visit without a location (from an uploaded file): not verified
    entered           no visit, but a location point inside the radius
    skipped           no visit, and a later shop of the plan was visited
    missed            no visit, and the day is over
    pending           no visit yet
    other_route       assigned, but on a route the salesman did not work that day"""
    if visit:
        d = visit["distance_m"]
        return "visited" if d is None else "verified" if d <= radius_m else "outside_location"
    if entered:
        return "entered"
    if not on_plan:
        return "other_route"
    return "skipped" if later_visited else "missed" if past else "pending"


def road_line(stops: list[tuple[int, float, float]], stored: dict) -> list[list[float]]:
    """One line through (shop id, lon, lat) in this order, along the stored road lines, in either direction. Empty when a leg
    has no stored road: a straight line is never drawn. A repeated shop adds nothing."""
    out: list[list[float]] = []
    for (a, xa, ya), (b, xb, yb) in zip(stops, stops[1:]):
        if a == b:
            continue
        path = leg(f"s{a}", f"s{b}", (xa, ya), (xb, yb), stored)["path"]
        if path is None:
            back = leg(f"s{b}", f"s{a}", (xb, yb), (xa, ya), stored)["path"]
            if back is None:
                return []
            path = back[::-1]
        out += [list(p) for p in (path[1:] if out else path)]
    return out


def _km(lon, lat, p) -> float | None:
    return None if p is None else round(float(haversine_km(lon, lat, p[0], p[1])), 1)


def build(plan: list[dict], visits: list[dict], pings: list[dict], dealer: dict | None, stored: dict, day: date, today: date,
          radius_m: float, speed_kmh: float, detour: float, visit_min: float) -> dict:
    """`plan`: the shops of the market's routes (route_id, route, seq, shop fields); `visits` and `pings` in time order.
    `dealer` (id, lon, lat) is where the planned route starts; without one it starts at the first shop."""
    by_id = {p["shop_id"]: p for p in reversed(plan)}
    routes: dict[int, list[int]] = {}
    for p in plan:
        routes.setdefault(p["route_id"], []).append(p["shop_id"])
    first: dict[int, dict] = {}  # one visit per shop: a verified one before another, then the earliest
    for v in visits:
        old = first.get(v["shop_id"])
        ok = v["distance_m"] is not None and v["distance_m"] <= radius_m
        if old is None or (ok and not (old["distance_m"] is not None and old["distance_m"] <= radius_m)):
            first[v["shop_id"]] = v
    order = [v["shop_id"] for v in sorted(first.values(), key=lambda v: v["ts"])]
    ad = route_adherence(list(routes.values()), order)
    planned = [s for s in ad["planned"] if by_id[s]["lon"] is not None]
    rank = {s: i for i, s in enumerate(planned)}
    last = max((rank[s] for s in order if s in rank), default=-1)

    start = None if dealer is None or dealer["lon"] is None else (f"d{dealer['id']}", (dealer["lon"], dealer["lat"]))
    legs, prev = {}, start
    for s in planned:
        at = (f"s{s}", (by_id[s]["lon"], by_id[s]["lat"]))
        if prev:
            x = leg(prev[0], at[0], prev[1], at[1], stored)
            km = x["km"] * (1 if x["kind"] == ROAD else detour)
            legs[s] = x | dict(minutes=round(km / speed_kmh * 60))
        prev = at

    p_xy = np.array([(p["lon"], p["lat"]) for p in pings], float).reshape(-1, 2)
    live = pings[-1] if pings and day == today else None
    here = live and (live["lon"], live["lat"])
    out, before = [], start and start[1]
    was_at = {}
    for s in order:  # the point before each visited shop: the shop visited before it, else the dealer
        info = by_id.get(s) or first[s]
        if info["lon"] is not None:
            was_at[s], before = before, (info["lon"], info["lat"])
    for s in [*by_id, *(s for s in order if s not in by_id)]:
        info, v = by_id.get(s) or first[s], first.get(s)
        if info["lon"] is None:
            continue
        inside = np.flatnonzero(haversine_km(info["lon"], info["lat"], p_xy[:, 0], p_xy[:, 1]) * 1000 <= radius_m) if len(p_xy) else []
        out.append(dict(
            shop_id=s, name=info["name"], address=info.get("address"), area=info.get("area"), upazila=info.get("upazila"), lon=info["lon"], lat=info["lat"],
            route=info.get("route"), on_market=s in by_id, plan_no=rank[s] + 1 if s in rank else None, visit_no=order.index(s) + 1 if v else None,
            status=shop_status(v, len(inside) > 0, s in rank, rank.get(s, 0) < last, day < today, radius_m),
            arrived=v and v["ts"], left=v and v["left_at"], source_tag=v and v["source_tag"],
            minutes=round((v["left_at"] - v["ts"]).total_seconds() / 60) if v and v["left_at"] else None,
            visit_distance_m=None if not v or v["distance_m"] is None else round(v["distance_m"]),
            visit_point=v and v.get("at_lon") is not None and [v["at_lon"], v["at_lat"]] or None,
            entered_at=pings[inside[0]]["ts"] if len(inside) else None, exited_at=pings[inside[-1]]["ts"] if len(inside) else None,
            planned_leg=legs.get(s), from_previous_km=_km(info["lon"], info["lat"], was_at.get(s)),
            from_dealer_km=_km(info["lon"], info["lat"], start and start[1]), from_salesman_km=_km(info["lon"], info["lat"], here)))
    walked = float(haversine_km(p_xy[:-1, 0], p_xy[:-1, 1], p_xy[1:, 0], p_xy[1:, 1]).sum()) if len(p_xy) > 1 else None
    km = sum(x["km"] for x in legs.values())
    n: dict[str, int] = {}
    for x in out:
        n[x["status"]] = n.get(x["status"], 0) + 1
    kinds = {x["kind"] for x in legs.values()}
    return dict(
        shops=sorted(out, key=lambda x: (x["plan_no"] is None, x["plan_no"] or 0, x["visit_no"] or 0)), counts=n,
        planned=dict(order=planned, km=round(km, 1), kind=ROAD if kinds == {ROAD} else STRAIGHT if kinds <= {STRAIGHT} else "part road, part straight line",
                     travel_min=sum(x["minutes"] for x in legs.values()), visit_min=round(visit_min * len(planned)), tag="estimated",
                     legs=[dict(to=s, **x) for s, x in legs.items()]),
        actual=dict(order=order, km=None if walked is None else round(walked, 1), in_order=ad["in_order"], path=pings,
                    tag=None if not pings else "simulated" if any(p["source_tag"] == "simulated" for p in pings) else pings[0]["source_tag"]),
        live=live, visited=sum(n.get(k, 0) for k in DONE), assigned=len(by_id))


def default_day(days: list[date], active: list[date], today: date) -> date:
    """The day shown first: today when assigned, else the last day with records, else the assigned day nearest to today."""
    if today in days:
        return today
    if active:
        return max(active)
    return min(days, key=lambda d: (abs((d - today).days), d > today)) if days else today
