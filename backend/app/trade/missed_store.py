"""Closing a salesman's day, and what happens to the shops that were missed. The rules are in missed.py; this reads and writes.

There is no night job (the host sleeps): `roll` runs when somebody opens a page, and does what is due by then. Every step can run twice.
A missed stop stays as it was. A row in `missed_shops` points back to it and says where the shop went:
moving (that day's plan is not made yet) > moved | ask (the dealer must answer) | removed | undone (a late visit proved that it was not missed)."""
import json
from datetime import date, datetime, time, timedelta

from fastapi import HTTPException
from sqlalchemy import text

from app.alerts import write_alert
from app.clock import DHAKA
from app.erp_config import get_erp_config
from app.trade.change_log import log_change
from app.trade.dues import balances
from app.trade.holidays import Calendar
from app.trade.missed import LOOK_DAYS, Rules, Stop, free_days, group_of, place, share, suggest_day, who_passes

SALESMAN_REASONS = ("no_time", "road", "rain", "vehicle", "market_closed", "other")  # besides: not_given (the server closed the day), refused (by the dealer)
FOLLOW_UP = ("closed", "owner_away")  # the salesman was there, but the job is still open
VISIT = """(select v.id, v.left_at, v.outcome, v.decision from visits v where v.company_id = z.company_id and v.shop_id = z.shop_id
    and v.visit_ts >= :lo and v.visit_ts < :hi order by (v.decision is distinct from 'refused') desc, v.visit_ts desc limit 1)"""


def bounds(day: date) -> tuple[datetime, datetime]:
    lo = datetime.combine(day, time.min, DHAKA)
    return lo, lo + timedelta(days=1)


def close_at(day: date) -> datetime:
    return datetime.combine(day, time.fromisoformat(get_erp_config()["day_close_time"].value), DHAKA)


def numbers(conn, dealer_id: int) -> dict:
    """The rules of this dealer: config/erp.yaml, with the dealer's own numbers over it."""
    own = conn.execute(text("select numbers from dealer_route_settings where dealer_id = :d"), {"d": dealer_id}).scalar() or {}
    return {**get_erp_config()["route_rules"].value, **own}


def rules(n: dict, start: time) -> Rules:
    cfg = get_erp_config()
    return Rules(n["extra_km"], n["extra_min"], n["early_min"], n["near_km"], int(n["most"]), int(n["many"]), start, time.fromisoformat(n["end"]),
                 float(cfg["planned_visit_min"].value), float(cfg["field_speed_kmh"].value), float(cfg["road_detour"].value))


def _start(market_start: time | None) -> time:
    return market_start or time.fromisoformat(get_erp_config()["work_start"].value)


def lock(conn, dealer_id: int) -> None:
    """One change of this dealer's routes at a time."""
    conn.execute(text("select pg_advisory_xact_lock(hashtext(:k))"), {"k": f"missed:{dealer_id}"})


def _days_off(conn, dealer_id: int, salesman_id: int) -> set[date]:
    return set(conn.execute(text("select day from days_off where company_id = (select company_id from dealers where id = :d) and dealer_id = :d and (salesman_id is null or salesman_id = :s)"), {"d": dealer_id, "s": salesman_id}).scalars())


def _shop(conn, cid, shop_id: int) -> dict:
    """The place, the market's closed days and the route of a shop."""
    return dict(conn.execute(text("""select s.id, coalesce(s.name, s.ext_id) as name, st_x(s.geom) lon, st_y(s.geom) lat, s.closed is not null gone, r.id route_id, r.market_id,
            coalesce(k.closed_days, '[]'::jsonb) closed_days from shops s left join route_shops rs on rs.shop_id = s.id left join routes r on r.id = rs.route_id
            left join markets k on k.id = r.market_id where s.id = :s and s.company_id = :c order by r.id limit 1"""), {"s": shop_id, "c": cid}).mappings().one())


def _free(conn, dealer_id: int, salesman_id: int, shop: dict, after: date) -> list[date]:
    cid = conn.execute(text("select company_id from dealers where id = :d"), {"d": dealer_id}).scalar()
    off = Calendar(conn, cid, dealer_id).off(after, LOOK_DAYS, shop["market_id"])  # the company's holidays; no day is one by itself
    return free_days(after, set(), _days_off(conn, dealer_id, salesman_id) | off, set(shop["closed_days"]))


# ---------- closing a day ----------
def missed_in_a_row(conn, cid, shop_id: int, day: date) -> int:
    """Missed stops since the last verified or approved visit, up to this day. Another salesman does not start the count again."""
    return conn.execute(text("""select count(distinct z.day) from sr_day_shops z where z.company_id = :c and z.shop_id = :s and z.result = 'missed' and z.miss_reason is distinct from 'holiday' and z.day <= :d
        and z.day > coalesce((select max((v.visit_ts at time zone 'Asia/Dhaka')::date) from visits v where v.company_id = :c and v.shop_id = :s and v.visit_ts < :hi
            and (v.decision = 'approved' or (v.decision is null and (v.verdict is null or v.verdict = 'verified')))), '-infinity')"""),
                        {"c": cid, "s": shop_id, "d": day, "hi": bounds(day)[1]}).scalar()


def stops_of(conn, cid, salesman_id: int, day: date) -> list[dict]:
    lo, hi = bounds(day)
    return [dict(r) for r in conn.execute(text(f"""select z.shop_id, coalesce(s.name, s.ext_id) as name, z.result, z.miss_reason, z.miss_note, z.missed_days, z.moved_from,
            v.id visit_id, v.left_at, v.outcome, v.decision from sr_day_shops z join shops s on s.id = z.shop_id left join lateral {VISIT} v on true
            where z.company_id = :c and z.salesman_id = :s and z.day = :day order by z.pos, z.route_id, z.shop_id"""),
                                          {"c": cid, "s": salesman_id, "day": day, "lo": lo, "hi": hi}).mappings()]


def is_missed(stop: dict) -> bool:
    return stop["visit_id"] is None or stop["decision"] == "refused"


def close_day(conn, cid, salesman_id: int, day: date, at: datetime, by: str, reasons: dict[int, tuple[str, str | None]], tag: str) -> bool:
    """Write the result of every stop and send the missed shops on. False when the day was closed before."""
    dealer_id = conn.execute(text("select dealer_id from salesmen where id = :s and company_id = :c"), {"s": salesman_id, "c": cid}).scalar()
    if dealer_id is not None:
        lock(conn, dealer_id)
    if not conn.execute(text("""insert into sr_day_ends (salesman_id, day, company_id, ended_at, ended_by, source_tag) values (:s, :d, :c, :at, :by, :t)
            on conflict do nothing"""), {"s": salesman_id, "d": day, "c": cid, "at": at, "by": by, "t": tag}).rowcount:
        return False
    lo, hi = bounds(day)
    conn.execute(text("""update visits set verdict = 'incomplete', verdict_why = 'no_end' where company_id = :c and salesman_id = :s and visit_ts >= :lo and visit_ts < :hi
        and left_at is null and arrive_point is not null and verdict is null"""), {"c": cid, "s": salesman_id, "lo": lo, "hi": hi})
    conn.execute(text("""update emergencies set end_status = case when interrupted_at is null then 'worked_on' when resumed_at is not null
        or exists (select 1 from visits v where v.company_id = :c and v.salesman_id = :s and v.visit_ts > interrupted_at and v.visit_ts < :hi) then 'resumed' else 'not_resumed' end
        where company_id = :c and salesman_id = :s and day = :d and end_status is null"""), {"c": cid, "s": salesman_id, "d": day, "hi": hi})
    stops = stops_of(conn, cid, salesman_id, day)
    missed = [s for s in stops if is_missed(s)]
    worked = len(missed) < len(stops) or conn.execute(text("select 1 from attendance where salesman_id = :s and day = :d"), {"s": salesman_id, "d": day}).scalar()
    unsaid = "not_given"
    if not worked and dealer_id is not None and Calendar(conn, cid, dealer_id).dealer(day):
        unsaid = "holiday"  # the company closed a day that was planned already
    elif conn.execute(text("select 1 from emergencies where company_id = :c and salesman_id = :s and day = :d limit 1"), {"c": cid, "s": salesman_id, "d": day}).scalar():
        unsaid = "emergency"  # a report must not count against the salesman
    for s in stops:
        why, note = reasons.get(s["shop_id"], ("refused" if s["decision"] == "refused" else unsaid, None)) if is_missed(s) else (None, None)
        conn.execute(text("update sr_day_shops set result = :r, miss_reason = :w, miss_note = :n where salesman_id = :s and day = :d and shop_id = :i"),
                     {"r": "missed" if is_missed(s) else "visited", "w": why, "n": note, "s": salesman_id, "d": day, "i": s["shop_id"]})
    if dealer_id is None or not stops:
        return True
    problem = None if unsaid == "holiday" else "no_work" if not worked else "many" if len(missed) > numbers(conn, dealer_id)["many"] else None
    for s in missed:
        _send_on(conn, cid, dealer_id, salesman_id, s["shop_id"], day, at, tag, problem)
    for s in stops:
        if not is_missed(s) and s["outcome"] in FOLLOW_UP and (jobs := _open_jobs(conn, cid, dealer_id, s["shop_id"], day)):
            _send_on(conn, cid, dealer_id, salesman_id, s["shop_id"], day, at, tag, None, jobs)
    _place_ready(conn, cid, dealer_id, at)
    return True


def _open_jobs(conn, cid, dealer_id: int, shop_id: int, day: date) -> list[str]:
    """A delivery that still waits, a payment that was promised by this day."""
    delivery = conn.execute(text("select 1 from orders where company_id = :c and shop_id = :s and dealer_id = :d and (status = 'placed' or rest_open) and delivery_day <= :day limit 1"),
                            {"c": cid, "s": shop_id, "d": dealer_id, "day": day}).scalar()
    due = balances(conn, cid, dealer_id, [shop_id]).get(shop_id) or {}
    pays = (due.get("owed") or 0) > 0 and due.get("promised_day") and due["promised_day"] <= day
    return [j for j, yes in (("deliver", delivery), ("collect", pays)) if yes]


def _send_on(conn, cid, dealer_id: int, salesman_id: int, shop_id: int, day: date, at: datetime, tag: str, problem: str | None, jobs: list[str] | None = None) -> None:
    shop = _shop(conn, cid, shop_id)
    if shop["gone"] or shop["route_id"] is None:  # closed for good, or the dealer took it off every route
        return
    days = 0 if jobs else missed_in_a_row(conn, cid, shop_id, day)
    problem = problem or ("three" if days >= 3 else None)
    after = max(day, at.astimezone(DHAKA).date() - timedelta(days=1))
    to = next(iter(_free(conn, dealer_id, salesman_id, shop, after)), None)
    problem = problem or (None if to else "no_day")
    new = conn.execute(text("""insert into missed_shops (company_id, dealer_id, salesman_id, from_day, shop_id, kind, only_jobs, missed_days, status, problem, to_day, to_salesman_id,
              created_at, asked_at, source_tag) values (:c, :dl, :s, :d, :i, :k, cast(:j as jsonb), :n, :st, :p, :to, :s, :at, :asked, :t)
        on conflict (salesman_id, from_day, shop_id) do update set status = excluded.status, problem = excluded.problem, to_day = excluded.to_day, missed_days = excluded.missed_days,
              created_at = excluded.created_at, asked_at = excluded.asked_at where missed_shops.status = 'undone' returning id"""),
                       {"c": cid, "dl": dealer_id, "s": salesman_id, "d": day, "i": shop_id, "k": "followup" if jobs else "missed", "j": json.dumps(jobs) if jobs else None,
                        "n": days, "st": "ask" if problem else "moving", "p": problem, "to": to, "at": at, "asked": at if problem else None, "t": tag}).scalar()
    if new and days >= 3:  # the company sees it too
        write_alert(conn, cid, "shop_missed", ts=at, source_tag=tag, salesman_id=salesman_id, market_id=shop["market_id"], detail={"shop": shop["name"], "days": days})


# ---------- a place in the route ----------
def _planned(conn, dealer_id: int, day: date) -> bool:
    return bool(conn.execute(text("select 1 from dealer_day_plans where dealer_id = :d and day = :day"), {"d": dealer_id, "day": day}).scalar())


def routes_on(conn, cid, dealer_id: int, day: date) -> tuple[dict[int, list[Stop]], dict[int, tuple], dict[int, time]]:
    """({salesman: stops in walking order}, {salesman: where the day starts}, {salesman: when it starts}) of a saved plan."""
    routes, homes, starts = {}, {}, {}
    for r in conn.execute(text("""select m.id, st_x(coalesce(k.start_point, o.point)) lon, st_y(coalesce(k.start_point, o.point)) lat, k.work_start
            from salesmen m join sr_assignments a on a.salesman_id = m.id and a.day = :day join markets k on k.id = a.market_id join dealers o on o.id = m.dealer_id
            where m.company_id = :c and m.dealer_id = :d and exists (select 1 from sr_day_shops z where z.salesman_id = m.id and z.day = :day)
              and not exists (select 1 from sr_day_ends e where e.salesman_id = m.id and e.day = :day) order by m.id"""), {"c": cid, "d": dealer_id, "day": day}):
        routes[r.id], homes[r.id], starts[r.id] = [], (r.lon, r.lat), _start(r.work_start)
    for z in conn.execute(text("""select z.salesman_id, z.shop_id, st_x(s.geom) lon, st_y(s.geom) lat from sr_day_shops z join shops s on s.id = z.shop_id
            where z.day = :day and z.salesman_id = any(:men) order by z.pos nulls last, z.route_id, z.shop_id"""), {"day": day, "men": list(routes)}):
        routes[z.salesman_id].append(Stop(z.shop_id, z.lon, z.lat))
    return routes, homes, starts


def _set(conn, row_id: int, **kw) -> None:
    conn.execute(text(f"update missed_shops set {', '.join(f'{k} = :{k}' for k in kw)} where id = :id"), kw | {"id": row_id})  # the names are ours, never a user's


def _mark(conn, salesman_id: int, day: date, m) -> None:
    """The stop that is there already takes the mark, the days and the jobs of the missed one: one stop, not two."""
    conn.execute(text("""update sr_day_shops set moved_from = case when :k = 'missed' then cast(:f as date) else moved_from end, missed_days = greatest(missed_days, :n)
        where salesman_id = :s and day = :d and shop_id = :i"""), {"k": m["kind"], "f": m["from_day"], "n": m["missed_days"], "s": salesman_id, "d": day, "i": m["shop_id"]})


def _renumber(conn, salesman_id: int, day: date, ids: list[int]) -> None:
    conn.execute(text("""update sr_day_shops z set pos = x.n from unnest(cast(:ids as bigint[])) with ordinality x(id, n)
        where z.salesman_id = :s and z.day = :d and z.shop_id = x.id"""), {"ids": ids, "s": salesman_id, "d": day})


def place_day(conn, cid, dealer_id: int, day: date, at: datetime) -> None:
    """Give every shop that moves to this day its place, once the plan of the day is made. A shop with no room, or too far, becomes a question."""
    if not _planned(conn, dealer_id, day):
        return
    rows = [dict(r) for r in conn.execute(text("""select * from missed_shops where dealer_id = :d and to_day = :day and status in ('moving', 'moved') order by from_day, id"""),
                                          {"d": dealer_id, "day": day}).mappings()]
    if not rows:
        return
    routes, homes, starts = routes_on(conn, cid, dealer_id, day)
    n, dues = numbers(conn, dealer_id), balances(conn, cid, dealer_id, [m["shop_id"] for m in rows])
    for m in rows:
        due = dues.get(m["shop_id"]) or {}
        owes, pays = (due.get("owed") or 0) > 0, due.get("promised_day")
        m["group"] = group_of(bool(owes and pays == day), "deliver" in _open_jobs(conn, cid, dealer_id, m["shop_id"], day), m["missed_days"], bool(owes and pays and pays < day))
    for m in sorted(rows, key=lambda m: (m["group"], m["from_day"], m["id"])):
        on = next((sid for sid, stops in routes.items() if any(s.id == m["shop_id"] for s in stops)), None)
        if on is not None:
            _mark(conn, on, day, m)
            _set(conn, m["id"], status="moved", to_salesman_id=on, problem=None)
            continue
        shop, sid = _shop(conn, cid, m["shop_id"]), m["to_salesman_id"]
        if sid not in routes:  # a day off, or the day is over: the next day he works
            to = next(iter(_free(conn, dealer_id, sid, shop, day)), None)
            if to is None or (to - m["from_day"]).days > LOOK_DAYS:
                _set(conn, m["id"], status="ask", problem="no_day", asked_at=at)
            else:
                _set(conn, m["id"], status="moving", to_day=to)
                place_day(conn, cid, dealer_id, to, at)  # goes only forward in time, so it ends
            continue
        spot = place(routes[sid], Stop(shop["id"], shop["lon"], shop["lat"]), homes[sid], m["group"], rules(n, starts[sid]))
        if not spot.fits and not m["forced"]:
            _set(conn, m["id"], status="ask", problem=spot.problem, added_km=spot.km, asked_at=at)
            continue
        conn.execute(text("""insert into sr_day_shops (company_id, salesman_id, day, shop_id, route_id, reasons, source_tag, pos, moved_from, missed_days, only_jobs, added, added_min)
            values (:c, :s, :d, :i, :r, '[{"code": "missed"}]'::jsonb, :t, 0, :f, :n, cast(:j as jsonb), true, :min)"""),
                     {"c": cid, "s": sid, "d": day, "i": m["shop_id"], "r": shop["route_id"], "t": m["source_tag"], "f": m["from_day"] if m["kind"] == "missed" else None,
                      "n": m["missed_days"], "j": json.dumps(m["only_jobs"]) if m["only_jobs"] else None, "min": spot.minutes})
        routes[sid].insert(spot.at, Stop(shop["id"], shop["lon"], shop["lat"]))
        _renumber(conn, sid, day, [s.id for s in routes[sid]])
        _set(conn, m["id"], status="moved", problem=None, added_km=spot.km)


def _place_ready(conn, cid, dealer_id: int, at: datetime) -> None:
    today = at.astimezone(DHAKA).date()
    for m in conn.execute(text("select id, shop_id, to_salesman_id from missed_shops where dealer_id = :d and status = 'moving' and to_day < :t"), {"d": dealer_id, "t": today}).mappings().all():
        # nobody opened the app on that day: from today on
        to = next(iter(_free(conn, dealer_id, m["to_salesman_id"], _shop(conn, cid, m["shop_id"]), today - timedelta(days=1))), None)
        _set(conn, m["id"], **({"to_day": to} if to else {"status": "ask", "problem": "no_day", "asked_at": at}))
    for day in conn.execute(text("""select distinct m.to_day from missed_shops m join dealer_day_plans p on p.dealer_id = m.dealer_id and p.day = m.to_day
            where m.dealer_id = :d and m.status = 'moving' order by m.to_day"""), {"d": dealer_id}).scalars().all():
        place_day(conn, cid, dealer_id, day, at)


# ---------- what is due by now ----------
def roll(conn, cid, dealer_id: int, at: datetime) -> None:
    """Close the days that are over, use the second suggestion where the dealer did not answer in time, and place what waits."""
    today = at.astimezone(DHAKA).date()
    p = {"c": cid, "d": dealer_id, "t": today, "since": today - timedelta(days=LOOK_DAYS)}
    # `pos` is empty on lists older than these rules: their days are not closed afterwards
    open_days = [r for r in conn.execute(text("""select distinct z.day, z.salesman_id from sr_day_shops z join salesmen m on m.id = z.salesman_id
            where z.company_id = :c and m.dealer_id = :d and z.day between :since and :t and z.pos is not null
              and not exists (select 1 from sr_day_ends e where e.salesman_id = z.salesman_id and e.day = z.day) order by z.day, z.salesman_id"""), p).all() if at >= close_at(r.day)]
    late = conn.execute(text("""select m.*, k.work_start from missed_shops m left join sr_assignments a on a.salesman_id = m.to_salesman_id and a.day = m.to_day
            left join markets k on k.id = a.market_id where m.dealer_id = :d and m.status = 'ask' and m.to_day <= :t order by m.id"""), p).mappings().all()
    late = [m for m in late if at >= datetime.combine(m["to_day"], _start(m["work_start"]), DHAKA)]
    waits = conn.execute(text("select 1 from missed_shops where dealer_id = :d and status = 'moving' and to_day <= cast(:t as date) + 1 limit 1"), p).scalar()
    if not (open_days or late or waits):
        return
    lock(conn, dealer_id)
    for r in open_days:
        close_day(conn, cid, r.salesman_id, r.day, close_at(r.day), "server", {}, "real")
    for m in late:
        later = max(m["to_day"], today)
        if day := _his_next_visit(conn, cid, dealer_id, m["to_salesman_id"], _shop(conn, cid, m["shop_id"]), later):
            conn.execute(text("update missed_shops set status = 'moving', to_day = :day, forced = true, auto_at = :at where id = :id and status = 'ask'"), {"day": day, "at": at, "id": m["id"]})
    _place_ready(conn, cid, dealer_id, at)


def _his_next_visit(conn, cid, dealer_id: int, salesman_id: int, shop: dict, after: date) -> date | None:
    rows = conn.execute(text("select day from sr_assignments where company_id = :c and salesman_id = :s and market_id = :m and day > cast(:a as date) - 56"),
                        {"c": cid, "s": salesman_id, "m": shop["market_id"], "a": after}).scalars().all()
    return suggest_day(_free(conn, dealer_id, salesman_id, shop, after), {d for d in rows if d > after}, [d.weekday() for d in rows if d <= after])


# ---------- the dealer's answers ----------
def asks(conn, cid, dealer_id: int) -> list[dict]:
    """What the dealer must answer, the longest waiting first, each with two ways out."""
    rows = conn.execute(text("""select m.id, m.shop_id, coalesce(s.name, s.ext_id) as shop, m.salesman_id, coalesce(x.name, x.ext_id) as salesman, m.to_salesman_id, m.from_day, m.to_day,
            m.missed_days, m.problem, m.added_km from missed_shops m join shops s on s.id = m.shop_id join salesmen x on x.id = m.salesman_id
            where m.company_id = :c and m.dealer_id = :d and m.status = 'ask' order by m.missed_days desc, m.from_day, m.id"""), {"c": cid, "d": dealer_id}).mappings().all()
    names = dict(conn.execute(text("select id, coalesce(name, ext_id) from salesmen where company_id = :c and dealer_id = :d"), {"c": cid, "d": dealer_id}).all())
    n, out, plans = numbers(conn, dealer_id), [], {}
    for m in rows:
        shop, day, other = _shop(conn, cid, m["shop_id"]), m["to_day"], None
        if day and m["problem"] not in ("no_work", "many"):  # those are shared in one go
            routes, homes, starts = plans.setdefault(day, routes_on(conn, cid, dealer_id, day))
            other = who_passes(routes, Stop(shop["id"], shop["lon"], shop["lat"]), homes, m["to_salesman_id"], rules(n, min(starts.values(), default=_start(None))))
        out.append(dict(m) | {"other": other and {"id": other, "name": names.get(other)},
                              "later": _his_next_visit(conn, cid, dealer_id, m["to_salesman_id"], shop, day or m["from_day"])})
    return out


def _question(conn, cid, dealer_id: int, row_id: int):
    m = conn.execute(text("""select m.*, coalesce(s.name, s.ext_id) as shop from missed_shops m join shops s on s.id = m.shop_id
        where m.id = :i and m.company_id = :c and m.dealer_id = :d for update of m"""), {"i": row_id, "c": cid, "d": dealer_id}).mappings().first()
    if m is None:
        raise HTTPException(404, "Shop not found.")
    if m["status"] != "ask":
        raise HTTPException(409, f"{m['shop']} already has an answer.")
    return m


def answer(conn, cid, dealer_id: int, row_id: int, salesman_id: int | None, day: date | None, at: datetime, user_id) -> None:
    """Give the shop to a salesman, or choose the day. It goes there even when it is far or the route is full: a person decided."""
    lock(conn, dealer_id)
    m, today = _question(conn, cid, dealer_id, row_id), at.astimezone(DHAKA).date()
    to_day, to = day or max(m["to_day"] or today, today), salesman_id or m["to_salesman_id"]
    if not conn.execute(text("select 1 from salesmen where id = :s and company_id = :c and dealer_id = :d"), {"s": to, "c": cid, "d": dealer_id}).scalar():
        raise HTTPException(422, "Pick one of your own salesmen.")
    if not today <= to_day <= today + timedelta(days=LOOK_DAYS):
        raise HTTPException(422, f"Pick a day from today to {LOOK_DAYS} days ahead.")
    _set(conn, row_id, status="moving", to_day=to_day, to_salesman_id=to, forced=True, answered_at=at, answered_by=user_id)
    log_change(conn, cid, at, user_id, "missed_answer", m["shop"], {"salesman": m["salesman_id"], "from": m["from_day"]}, {"salesman": to, "day": to_day})
    place_day(conn, cid, dealer_id, to_day, at)


def share_out(conn, cid, dealer_id: int, salesman_id: int, from_day: date, at: datetime, user_id) -> int:
    """The shops of a day that was missed as a whole, shared among the team by distance. What nobody has room for stays a question."""
    lock(conn, dealer_id)
    rows = conn.execute(text("""select m.id, m.to_day, s.id shop, st_x(s.geom) lon, st_y(s.geom) lat from missed_shops m join shops s on s.id = m.shop_id
        where m.company_id = :c and m.dealer_id = :d and m.salesman_id = :s and m.from_day = :f and m.status = 'ask' and m.problem in ('no_work', 'many') order by m.missed_days desc, m.id"""),
                        {"c": cid, "d": dealer_id, "s": salesman_id, "f": from_day}).all()
    if not rows:
        raise HTTPException(409, "These shops already have an answer.")
    today, done = at.astimezone(DHAKA).date(), 0
    for day in sorted({max(r.to_day or today, today) for r in rows}):
        routes, _, starts = routes_on(conn, cid, dealer_id, day)
        if not routes:
            raise HTTPException(409, "Save the route of that day first, then share the shops.")
        mine = {r.shop: r.id for r in rows if max(r.to_day or today, today) == day}
        for sid, ids in share([Stop(r.shop, r.lon, r.lat) for r in rows if r.shop in mine], routes, rules(numbers(conn, dealer_id), min(starts.values()))).items():
            for i in ids:
                _set(conn, mine[i], status="moving", to_day=day, to_salesman_id=sid, forced=True, answered_at=at, answered_by=user_id)
                done += 1
        place_day(conn, cid, dealer_id, day, at)
    log_change(conn, cid, at, user_id, "missed_shared", str(from_day), {"salesman": salesman_id, "shops": len(rows)}, {"shared": done})
    return done


def after_plan(conn, cid, dealer_id: int, day: date, removed: dict[int, str], at: datetime, user_id) -> None:
    """The plan of the day was written again. A moved shop the dealer left out needs a reason; without one it keeps its place in the queue."""
    for m in conn.execute(text("""select m.id, m.shop_id, m.from_day, coalesce(s.name, s.ext_id) as shop from missed_shops m join shops s on s.id = m.shop_id
            where m.dealer_id = :d and m.to_day = :day and m.status in ('moving', 'moved') and m.shop_id = any(:ids) and not exists (select 1 from sr_day_shops z join salesmen x on x.id = z.salesman_id
              where z.day = :day and z.shop_id = m.shop_id and x.dealer_id = :d)"""), {"d": dealer_id, "day": day, "ids": list(removed)}).mappings().all():
        _set(conn, m["id"], status="removed", note=removed[m["shop_id"]], answered_at=at, answered_by=user_id)
        log_change(conn, cid, at, user_id, "missed_removed", m["shop"], {"from": m["from_day"], "day": day}, None, removed[m["shop_id"]])
    place_day(conn, cid, dealer_id, day, at)


# ---------- proof that comes later ----------
def prove(conn, cid, salesman_id: int, shop_id: int, day: date) -> None:
    """A visit of a closed day arrived late (no internet), or was made after the salesman finished: the stop was not missed. The moved stop goes away unless its visit began."""
    if not conn.execute(text("""update sr_day_shops set result = 'visited', miss_reason = null, miss_note = null where salesman_id = :s and day = :d and shop_id = :i and result = 'missed'"""),
                        {"s": salesman_id, "d": day, "i": shop_id}).rowcount:
        return
    m = conn.execute(text("""select id, status, to_day, to_salesman_id from missed_shops where company_id = :c and salesman_id = :s and from_day = :d and shop_id = :i
        and status in ('moving', 'moved', 'ask') for update"""), {"c": cid, "s": salesman_id, "d": day, "i": shop_id}).mappings().first()
    if m is None:
        return
    if m["status"] == "moved":
        lo, hi = bounds(m["to_day"])
        p = {"c": cid, "s": m["to_salesman_id"], "d": m["to_day"], "i": shop_id, "lo": lo, "hi": hi}
        if conn.execute(text("select 1 from visits where company_id = :c and shop_id = :i and visit_ts >= :lo and visit_ts < :hi limit 1"), p).scalar():
            return  # the new visit has started: both stay
        conn.execute(text("delete from sr_day_shops where salesman_id = :s and day = :d and shop_id = :i and added and result is null"), p)
        conn.execute(text("update sr_day_shops set moved_from = null, missed_days = 0 where salesman_id = :s and day = :d and shop_id = :i and result is null"), p)
    _set(conn, m["id"], status="undone")


def refused(conn, cid, visit: dict, at: datetime, tag: str) -> None:
    """The dealer refused a visit. When its day is closed the stop is missed after all, and the shop moves on now."""
    day = visit["visit_ts"].astimezone(DHAKA).date()
    lo, hi = bounds(day)
    p = {"c": cid, "s": visit["salesman_id"], "d": day, "i": visit["shop_id"], "lo": lo, "hi": hi}
    if conn.execute(text("select 1 from visits where company_id = :c and shop_id = :i and visit_ts >= :lo and visit_ts < :hi and decision is distinct from 'refused' limit 1"), p).scalar():
        return  # another visit of that day stands
    if not conn.execute(text("update sr_day_shops set result = 'missed', miss_reason = 'refused' where salesman_id = :s and day = :d and shop_id = :i and result = 'visited'"), p).rowcount:
        return  # the day is still open: closing it sees the refusal
    dealer_id = conn.execute(text("select dealer_id from salesmen where id = :s"), p).scalar()
    if dealer_id is not None:
        lock(conn, dealer_id)
        _send_on(conn, cid, dealer_id, visit["salesman_id"], visit["shop_id"], day, at, tag, None)
        _place_ready(conn, cid, dealer_id, at)


# ---------- the report ----------
def report(conn, cid, since: date, until: date, dealer_id: int | None = None) -> list[dict]:
    """Per salesman: planned, visited and missed without the moved shops, which are counted apart, and the reasons."""
    rows = conn.execute(text("""select m.id, coalesce(m.name, m.ext_id) as name, d.name dealer, count(*) filter (where not z.added) planned, count(*) filter (where not z.added and z.result = 'visited') visited,
            count(*) filter (where not z.added and z.result = 'missed') missed, count(*) filter (where z.moved_from is not null) moved,
            count(*) filter (where z.moved_from is not null and z.result = 'visited') moved_visited from sr_day_shops z join salesmen m on m.id = z.salesman_id left join dealers d on d.id = m.dealer_id
            where z.company_id = :c and z.day between :a and :b and z.result is not null and (cast(:d as int) is null or m.dealer_id = :d) group by m.id, m.name, m.ext_id, d.name order by missed desc, name"""),
                        {"c": cid, "a": since, "b": until, "d": dealer_id}).mappings().all()
    why: dict[int, dict[str, int]] = {}
    for r in conn.execute(text("""select z.salesman_id, z.miss_reason, count(*) n from sr_day_shops z where z.company_id = :c and z.day between :a and :b and z.result = 'missed'
            group by 1, 2 order by n desc"""), {"c": cid, "a": since, "b": until}):
        why.setdefault(r.salesman_id, {})[r.miss_reason or "not_given"] = r.n
    return [dict(r) | {"reasons": why.get(r["id"], {})} for r in rows]


