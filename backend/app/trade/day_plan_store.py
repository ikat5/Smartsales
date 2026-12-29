"""The dealer's daily plan in the database: the suggestion, the saved lists, and the night rule.

There is no night job: the host sleeps when nobody uses it. The first person who opens the day after `plan_auto_time` of the
evening before turns the suggestion into the plan, with the facts known at that moment."""
import json
from datetime import date, datetime, time, timedelta

from fastapi import HTTPException
from sqlalchemy import text

from app.clock import DHAKA
from app.db import get_engine
from app.erp_config import get_erp_config
from app.pictures import SHOP
from app.trade.day_plan import PlanMarket, PlanShop, Rules, build
from app.trade import missed_store, territory
from app.trade.change_log import log_change
from app.trade.dues import DUES, PROMISE
from app.trade.holidays import Calendar

SHOPS_SQL = f"""select distinct on (s.id) s.id, coalesce(s.name, s.ext_id) as name, s.phone, s.tier, {SHOP} picture, st_x(s.geom) lon, st_y(s.geom) lat, rs.seq,
        r.id route_id, r.market_id, k.name market, coalesce(u.owed, 0) owed, {PROMISE} promised_day,
        exists (select 1 from orders o where o.company_id = :c and o.shop_id = s.id and (o.status = 'placed' or o.rest_open) and o.delivery_day = :day) arriving,
        (select max(v.visit_ts) from visits v where v.company_id = :c and v.shop_id = s.id and v.visit_ts < :start) last_visit,
        coalesce((select v.followup_day <= :day from visits v where v.company_id = :c and v.shop_id = s.id and v.visit_ts < :start order by v.visit_ts desc limit 1), false) followup,
        h.first_order, h.last_order, h.order_days,
        exists (select 1 from sr_day_shops z where z.shop_id = s.id and z.day = :last and z.company_id = :c and not exists (select 1 from visits v
                where v.company_id = :c and v.shop_id = s.id and v.visit_ts >= :last_start)) missed
    from markets k join routes r on r.market_id = k.id join route_shops rs on rs.route_id = r.id join shops s on s.id = rs.shop_id
    left join {DUES} u on u.shop_id = s.id
    left join lateral (select min(o.order_day) first_order, max(o.order_day) last_order, count(distinct o.order_day) order_days from orders o
        where o.company_id = :c and o.shop_id = s.id and o.status <> 'cancelled' and o.order_day between cast(:day as date) - 90 and cast(:day as date) - 1) h on true
    where k.company_id = :c and k.dealer_id = :d and s.closed is null order by s.id, r.id"""
MARKETS_SQL = """select id, name, closed_days, haat_days, (start_point is not null or exists (select 1 from dealers d where d.id = :d and d.point is not null)) ready from markets
                 where company_id = :c and dealer_id = :d order by name, id"""
MEN_SQL = """select m.id, coalesce(m.name, m.ext_id) as name, a.market_id, (t.salesman_id is not null) checked_in,
        (select coalesce(json_agg(distinct w.market_id), '[]') from sr_assignments w where w.salesman_id = m.id
           and w.day between cast(:day as date) - 30 and cast(:day as date) - 1) usual,
        (select o.name from days_off o where o.dealer_id = :d and o.day = :day and (o.salesman_id is null or o.salesman_id = m.id) order by o.id limit 1) leave
    from salesmen m left join sr_assignments a on a.salesman_id = m.id and a.day = :day
    left join attendance t on t.salesman_id = m.id and t.day = :day
    where m.company_id = :c and m.dealer_id = :d order by m.name, m.id"""


def _start(day: date) -> datetime:
    return datetime.combine(day, time.min, DHAKA)


def _rules() -> Rules:
    cfg = get_erp_config()
    return Rules(cfg["plan_points"].value, cfg["plan_visit_gap_days"].value, int(cfg["plan_shops_per_day"].value),
                 float(cfg["plan_extra_km"].value), float(cfg["plan_usual_salesman_factor"].value))


def by_itself() -> bool:
    """Whether the suggestion becomes the plan without the dealer. Off since 2026-12-28: a salesman sees no shops until the dealer assigns them."""
    return bool(get_erp_config()["plan_by_itself"].value)


def auto_at(day: date) -> datetime:
    """From this moment the suggestion counts for `day`: the evening before."""
    return datetime.combine(day - timedelta(days=1), time.fromisoformat(get_erp_config()["plan_auto_time"].value), DHAKA)


def opens_at(conn, dealer_id: int, day: date) -> datetime:
    """From this moment the dealer publishes the route of `day`: the evening before, when the orders of the day are in."""
    return datetime.combine(day - timedelta(days=1), time.fromisoformat(missed_store.numbers(conn, dealer_id).get("next_route_from") or get_erp_config()["next_route_from"].value), DHAKA)


def _saved(conn, dealer_id: int, day: date):
    return conn.execute(text("select confirmed_by, saved_at from dealer_day_plans where dealer_id = :d and day = :day"),
                        {"d": dealer_id, "day": day}).mappings().first()


def _load(conn, cid, dealer_id: int, day: date) -> tuple[list[dict], list[dict], list[dict]]:
    p = {"c": cid, "d": dealer_id, "day": day, "start": _start(day)}
    last = conn.execute(text("select max(day) from dealer_day_plans where dealer_id = :d and day < :day and day >= cast(:day as date) - 7"), p).scalar()
    p |= {"last": last, "last_start": _start(last) if last else None}
    markets, men = ([dict(r) for r in conn.execute(text(q), p).mappings()] for q in (MARKETS_SQL, MEN_SQL))
    off = Calendar(conn, cid, dealer_id)
    markets = [m | {"holiday": off.market(day, m["id"])} for m in markets]
    shops = [dict(r) | {"owed": float(r["owed"]), "promised_day": r["promised_day"] if r["owed"] > 0 else None,
                        "last_visit": r["last_visit"] and r["last_visit"].astimezone(DHAKA).date()}
             for r in conn.execute(text(SHOPS_SQL), p).mappings()]
    return shops, markets, men


def _suggest(shops: list[dict], markets: list[dict], men: list[dict], day: date):
    return build([PlanShop(**{k: v for k, v in s.items() if k not in ("name", "phone", "picture", "market")}) for s in shops],
                 [PlanMarket(m["id"], tuple({*m["closed_days"], *([day.weekday()] if m["holiday"] else [])}), tuple(m["haat_days"]), m["ready"]) for m in markets],
                 {m["id"]: set(m["usual"]) for m in men}, day, _rules())


def _write(conn, cid, dealer_id: int, day: date, lists: dict[int, tuple[int, list[int]]], men: list[int], facts: dict[int, tuple[int, list]],
           at: datetime, user_id, tag: str) -> None:
    """Replace the lists of these salesmen. `facts`: shop -> (route, reasons)."""
    p = {"c": cid, "d": dealer_id, "day": day, "men": men, "tag": tag}
    conn.execute(text("delete from sr_day_shops where day = :day and salesman_id = any(:men)"), p)
    conn.execute(text("delete from sr_assignments where day = :day and salesman_id = any(:men) and salesman_id <> all(:keep)"), p | {"keep": list(lists)})
    if lists:
        conn.execute(text("""insert into sr_assignments (company_id, salesman_id, day, market_id, source_tag) values (:c, :s, :day, :m, :tag)
            on conflict (salesman_id, day) do update set market_id = excluded.market_id, source_tag = excluded.source_tag"""),
                     [p | {"s": s, "m": m} for s, (m, _) in lists.items()])
        conn.execute(text("""insert into sr_day_shops (company_id, salesman_id, day, shop_id, route_id, reasons, source_tag, pos)
            values (:c, :s, :day, :shop, :r, cast(:why as jsonb), :tag, :pos)"""),
                     [p | {"s": s, "shop": i, "pos": n, "r": facts[i][0], "why": json.dumps(facts[i][1])} for s, (_, ids) in lists.items() for n, i in enumerate(ids, 1)])
    conn.execute(text("""insert into dealer_day_plans (dealer_id, day, company_id, saved_at, confirmed_by, source_tag) values (:d, :day, :c, :at, :u, :tag)
        on conflict (dealer_id, day) do update set saved_at = excluded.saved_at, confirmed_by = excluded.confirmed_by"""), p | {"at": at, "u": user_id})


def _lock(conn, dealer_id: int, day: date) -> None:
    conn.execute(text("select pg_advisory_xact_lock(hashtext(:k))"), {"k": f"dayplan:{dealer_id}:{day}"})


def ensure(conn, cid, dealer_id: int, day: date, at: datetime) -> None:
    """The night rule. Does nothing when the dealer saved a plan, or before the evening."""
    if not by_itself() or at < auto_at(day) or _saved(conn, dealer_id, day):
        return
    _lock(conn, dealer_id, day)
    if _saved(conn, dealer_id, day):
        return
    shops, markets, men = _load(conn, cid, dealer_id, day)
    if markets and all(m["holiday"] for m in markets):
        return  # a holiday of the company: no route by itself
    men = [m for m in men if m["market_id"] is None]  # a market the company gave before the dealer took over stays
    lists, scored = _suggest(shops, markets, men, day)
    _write(conn, cid, dealer_id, day, lists, [m["id"] for m in men], {s["id"]: (s["route_id"], scored[s["id"]][1]) for s in shops}, at, None, "real")
    missed_store.place_day(conn, cid, dealer_id, day, at)


def ensure_for_salesman(cid, salesman_id: int, day: date, at: datetime) -> None:
    with get_engine().begin() as conn:
        dealer_id = conn.execute(text("select dealer_id from salesmen where id = :s and company_id = :c"), {"s": salesman_id, "c": cid}).scalar()
        if dealer_id is not None:
            territory.apply_due(conn, cid, at.astimezone(DHAKA).date(), at)
            missed_store.roll(conn, cid, dealer_id, at)
            ensure(conn, cid, dealer_id, day, at)


def view(conn, cid, dealer_id: int, day: date, at: datetime) -> dict:
    """The saved lists of the day, or the suggestion; and every other shop of the dealer, the most urgent first."""
    saved = _saved(conn, dealer_id, day)
    shops, markets, men = _load(conn, cid, dealer_id, day)
    lists, scored = _suggest(shops, markets, [m for m in men if not m["leave"]], day)
    why, extra = {i: r for i, (_, r) in scored.items()}, {}
    if saved:
        lists = {m["id"]: (m["market_id"], []) for m in men if m["market_id"]}
        for r in conn.execute(text("""select z.* from sr_day_shops z join routes r on r.id = z.route_id
                left join route_shops rs on rs.route_id = r.id and rs.shop_id = z.shop_id where z.day = :day and z.company_id = :c
                and z.salesman_id = any(:men) order by z.pos nulls last, r.id, rs.seq"""), {"day": day, "c": cid, "men": [m["id"] for m in men]}).mappings():
            if r["salesman_id"] in lists and r["shop_id"] in why:
                lists[r["salesman_id"]][1].append(r["shop_id"])
                why[r["shop_id"]] = r["reasons"]
                extra[r["shop_id"]] = {k: r[k] for k in ("moved_from", "missed_days", "added_min", "only_jobs", "result")}
    seen = set(conn.execute(text("select distinct shop_id from visits where company_id = :c and visit_ts >= :a and visit_ts < :b"),
                            {"c": cid, "a": _start(day), "b": _start(day + timedelta(days=1))}).scalars())
    by = {s["id"]: {k: s[k] for k in ("id", "name", "phone", "picture", "lon", "lat", "market_id", "market", "owed", "promised_day")}
          | {"reasons": why[s["id"]], "visited": s["id"] in seen, "arriving": s["arriving"]} | extra.get(s["id"], {}) for s in shops}
    on = {i for _, ids in lists.values() for i in ids}
    opens, late = opens_at(conn, dealer_id, day), day > at.astimezone(DHAKA).date()
    return {"day": day, "opens_at": opens if late else None, "open": not late or at >= opens, "status": "suggested" if not saved else "confirmed" if saved["confirmed_by"] else "auto", "auto_at": auto_at(day) if by_itself() else None,
            "markets": markets, "asks": missed_store.asks(conn, cid, dealer_id),
            "salesmen": [{"id": m["id"], "name": m["name"], "checked_in": m["checked_in"], "leave": m["leave"], "market_id": lists.get(m["id"], (None,))[0],
                          "shops": [by[i] for i in lists.get(m["id"], (None, []))[1]]} for m in men],
            "rest": [by[i] for i in sorted((i for i in by if i not in on), key=lambda i: (-scored[i][0], i))]}


def save(conn, cid, dealer_id: int, day: date, wanted: dict[int, tuple[int, list[int]]], at: datetime, today: date, user_id, tag: str,
         removed: dict[int, str] | None = None, early_reason: str | None = None) -> None:
    """The dealer's own plan: salesman -> (market, shops). A salesman who is left out has a day off.
    `removed`: moved shops the dealer takes off, with the reason; without one a moved shop comes back by itself."""
    if not today <= day <= today + timedelta(days=7):
        raise HTTPException(422, "You can plan today and the next 7 days.")
    if day > today and at < (opens := opens_at(conn, dealer_id, day)) and not early_reason:
        raise HTTPException(409, f"The route of {day:%d %b} can be published from {opens:%H:%M} on {opens:%d %b}. If it must be earlier, write why.")
    _lock(conn, dealer_id, day)
    shops, markets, men = _load(conn, cid, dealer_id, day)
    before = _lists(conn, cid, day, [m["id"] for m in men])
    closed = set(conn.execute(text("select salesman_id from sr_day_ends where day = :day and salesman_id = any(:men)"), {"day": day, "men": [m["id"] for m in men]}).scalars())
    for m in (m for m in men if m["id"] in closed):  # a finished day stays as it is
        if m["id"] in wanted and set(wanted[m["id"]][1]) != set(before.get(m["id"], [])):
            raise HTTPException(409, f"{m['name']} finished the day, so that list stays as it is.")
        wanted = {s: x for s, x in wanted.items() if s != m["id"]}
    men = [m for m in men if m["id"] not in closed]
    team, places, known = {m["id"]: m for m in men}, {m["id"]: m for m in markets}, {s["id"]: s for s in shops}
    if set(wanted) - set(team):
        raise HTTPException(422, "Pick only your own salesmen.")
    every = [i for _, ids in wanted.values() for i in ids]
    if len(every) != len(set(every)):
        raise HTTPException(422, "A shop can be on one list only.")
    if set(every) - set(known):
        raise HTTPException(422, "Pick only shops on your own routes.")
    for sid, (mid, ids) in wanted.items():
        name = team[sid]["name"]
        if team[sid]["leave"] and not team[sid]["checked_in"]:
            raise HTTPException(409, f"{name} is on leave on this day: {team[sid]['leave']}. Give the shops to another salesman, or take the leave away first.")
        if mid not in places:
            raise HTTPException(422, f"Pick one of your markets for {name}.")
        if not places[mid]["ready"]:
            raise HTTPException(422, f"{places[mid]['name']} has no starting point yet, so {name} cannot start work there. Set your office on the map in Settings.")
        if places[mid]["holiday"] and not team[sid]["checked_in"] and mid != team[sid]["market_id"]:
            raise HTTPException(409, f"The company set a holiday in {places[mid]['name']} on this day: {places[mid]['holiday']}. Ask the company if you must work.")
        if not ids:
            raise HTTPException(422, f"Give {name} at least one shop, or a day off.")
    done: dict[int, set[int]] = {}
    for r in conn.execute(text("""select salesman_id, shop_id from visits where company_id = :c and salesman_id = any(:men)
                                  and visit_ts >= :a and visit_ts < :b"""), {"c": cid, "men": list(team), "a": _start(day), "b": _start(day + timedelta(days=1))}):
        done.setdefault(r.salesman_id, set()).add(r.shop_id)
    for m in men:
        mid, ids = wanted.get(m["id"], (None, []))
        if m["checked_in"] and mid != m["market_id"]:
            raise HTTPException(409, f"{m['name']} already started work, so the market of today stays. You can still change the shops.")
        planned = {s for s in done.get(m["id"], ()) if s in known}
        if planned - set(ids):
            raise HTTPException(409, f"{m['name']} already visited {known[min(planned - set(ids))]['name']}. That shop stays on the list.")
    _, scored = _suggest(shops, markets, men, day)
    _write(conn, cid, dealer_id, day, wanted, list(team), {i: (known[i]["route_id"], scored[i][1]) for i in every}, at, user_id, tag)
    conn.execute(text("update dealer_day_plans set early_reason = :r where dealer_id = :d and day = :day"), {"r": early_reason if day > today else None, "d": dealer_id, "day": day})
    missed_store.after_plan(conn, cid, dealer_id, day, removed or {}, at, user_id)
    if (after := _lists(conn, cid, day, list(team))) != before:
        log_change(conn, cid, at, user_id, "route", str(day), before, after, tag=tag)


def _lists(conn, cid, day: date, men: list[int]) -> dict[int, list[int]]:
    out: dict[int, list[int]] = {}
    for r in conn.execute(text("select salesman_id, shop_id from sr_day_shops where company_id = :c and day = :day and salesman_id = any(:men) order by pos nulls last, shop_id"),
                          {"c": cid, "day": day, "men": men}):
        out.setdefault(r.salesman_id, []).append(r.shop_id)
    return out


def hand_over(conn, cid, dealer_id: int, giver: int, taker: int, day: date, shops: list[int] | None = None) -> int:
    """A salesman cannot go on (vehicle, road, illness): another one takes the shops that nobody visited today, or only `shops` of them. Returns how many.
    An order and a due belong to the shop, so they go along and exist once."""
    _lock(conn, dealer_id, day)
    men = {m["id"]: m for m in (dict(r) for r in conn.execute(text(MEN_SQL), {"c": cid, "d": dealer_id, "day": day}).mappings())}
    if giver == taker or giver not in men or taker not in men:
        raise HTTPException(422, "Pick two of your own salesmen.")
    p = {"c": cid, "day": day, "g": giver, "t": taker, "a": _start(day), "b": _start(day + timedelta(days=1)), "ids": shops}
    if men[taker]["market_id"] and not conn.execute(text("select 1 from sr_day_shops where salesman_id = :t and day = :day limit 1"), p).scalar():
        raise HTTPException(409, f"{men[taker]['name']} has a whole market today, not a list. Save the plan of today first.")
    if conn.execute(text("select 1 from sr_day_ends where day = :day and salesman_id in (:g, :t) limit 1"), p).scalar():
        raise HTTPException(409, "One of them already finished the day. Missed shops are on the page of the next route.")
    n = conn.execute(text("""update sr_day_shops z set salesman_id = :t, pos = z.pos + 1000 where z.company_id = :c and z.day = :day and z.salesman_id = :g and (cast(:ids as bigint[]) is null or z.shop_id = any(:ids)) and not exists (
        select 1 from visits v where v.company_id = :c and v.shop_id = z.shop_id and v.visit_ts >= :a and v.visit_ts < :b)"""), p).rowcount
    if not n:
        raise HTTPException(409, f"{men[giver]['name']} has no shop left to give away today.")
    conn.execute(text("""update missed_shops m set to_salesman_id = :t from sr_day_shops z where z.salesman_id = :t and z.day = :day and m.to_day = z.day
        and m.shop_id = z.shop_id and m.to_salesman_id = :g and m.status = 'moved'"""), p)
    if men[taker]["market_id"] is None:
        conn.execute(text("""insert into sr_assignments (company_id, salesman_id, day, market_id, source_tag)
            select company_id, :t, day, market_id, source_tag from sr_assignments where salesman_id = :g and day = :day"""), p)
    # without a list the whole market would count again
    conn.execute(text("""delete from sr_assignments a where a.salesman_id = :g and a.day = :day
        and not exists (select 1 from sr_day_shops z where z.salesman_id = :g and z.day = :day)"""), p)
    return n


def set_market_days(conn, cid, dealer_id: int, market_id: int, closed: list[int], haat: list[int]) -> None:
    if not conn.execute(text("""update markets set closed_days = cast(:x as jsonb), haat_days = cast(:h as jsonb)
                                where id = :m and company_id = :c and dealer_id = :d"""),
                        {"x": json.dumps(sorted(set(closed))), "h": json.dumps(sorted(set(haat))), "m": market_id, "c": cid, "d": dealer_id}).rowcount:
        raise HTTPException(404, "Market not found.")
