"""A salesman cannot go on: vehicle, road, accident, illness. The report, what the dealer decides, and goods or cash that go to another salesman.

A report changes nothing by itself: not the attendance, not the list, not an order. Place, time, words and pictures support it; none of them proves it.
Shops move only when the dealer decides (day_plan_store.hand_over), so an order exists once. Goods and cash stay in the salesman's books until the
other salesman counted them and agreed."""
import base64
import binascii
import json
from datetime import date, datetime
from decimal import Decimal
from statistics import median
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from app.alerts import write_alert
from app.clock import DHAKA
from app.field.proof import Proof
from app.shops.rules import MAX_PHOTO_BYTES, image_type
from app.trade import closing, day_plan_store, missed_store, photos, stock
from app.trade.closing import CountIn

TYPES = ("breakdown", "accident", "tyre", "engine", "fuel", "vehicle", "road", "personal", "other")
STATUSES = ("reported", "dealer_notified", "under_review", "assistance_arranged", "route_reassigned", "resolved")
# action of the dealer: (status it leads to; none: it stays, but a new report is then under review, needs a word)
ACTIONS = {"review": (None, False), "contacted": (None, False), "note": (None, True), "pause": (None, True), "resume": (None, False),
           "assist": ("assistance_arranged", True), "reassign": ("route_reassigned", True), "resolve": ("resolved", True)}


class ReportIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    type: Literal[TYPES]
    note: str | None = Field(None, max_length=500)
    can_continue: bool | None = None
    needs: Literal["none", "help", "vehicle"] = "none"
    here: Proof | None = None
    photos: list[str] = Field(default_factory=list, max_length=2)  # small pictures in the report itself, so that they also wait without internet
    client_key: str = Field(min_length=8, max_length=64)


class ActIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    action: Literal["review", "contacted", "note", "pause", "resume", "assist", "resolve"]
    note: str | None = Field(None, max_length=500)


class ReassignIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    to_salesman_id: int
    shop_ids: list[int] | None = Field(None, min_length=1, max_length=500)  # empty: every shop that is left
    note: str = Field(min_length=3, max_length=500)


class TransferIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    to_salesman_id: int
    lines: list[CountIn] = Field(default_factory=list, max_length=500)
    cash: Decimal = Field(Decimal(0), ge=0, le=100_000_000, decimal_places=2)
    client_key: str = Field(min_length=8, max_length=64)


class TransferAnswerIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    accept: bool
    note: str | None = Field(None, max_length=500)


# ---------- pure ----------
def next_status(status: str, action: str) -> str:
    """Raises ValueError (message = what to do) after the end."""
    if status == "resolved":
        raise ValueError("This emergency is closed. The salesman can report a new one.")
    to = ACTIONS[action][0]
    return to or ("under_review" if status in ("reported", "dealer_notified") else status)


def minutes(a: datetime | None, b: datetime | None) -> int | None:
    return None if a is None or b is None else max(0, round((b - a).total_seconds() / 60))


def pictures(raw: list[str]) -> list[tuple[bytes, str]]:
    out = []
    for r in raw:
        if len(r) > MAX_PHOTO_BYTES * 4 // 3 + 100:
            raise ValueError("The photo is larger than 2 MB. Take a smaller one.")
        try:
            data = base64.b64decode(r.split(",", 1)[-1], validate=True)
        except (binascii.Error, ValueError) as e:
            raise ValueError("The photo did not arrive whole. Take it again.") from e
        kind = image_type(data)
        if kind is None:
            raise ValueError("Send a JPEG, PNG or WebP photo.")
        out.append((data, kind))
    return out


def video_type(data: bytes) -> str | None:
    """The real type by content: MP4 and 3GP carry `ftyp`, WebM its own mark."""
    if data[4:8] == b"ftyp":
        return "video/3gpp" if data[8:11] == b"3gp" else "video/mp4"
    return "video/webm" if data[:4] == b"\x1a\x45\xdf\xa3" else None


# ---------- database ----------
def _event(conn, cid, emergency_id: int, at: datetime, user_id, role: str, action: str, status: str, note: str | None, tag: str, detail: dict | None = None) -> None:
    conn.execute(text("""insert into emergency_events (company_id, emergency_id, at, user_id, role, action, status, note, detail, source_tag)
        values (:c, :e, :at, :u, :r, :a, :s, :n, cast(:d as jsonb), :t)"""),
                 dict(c=cid, e=emergency_id, at=at, u=user_id, r=role, a=action, s=status, n=note, d=json.dumps(detail or {}), t=tag))


def _left(conn, cid, salesman_id: int, day: date) -> list[int]:
    """Shops on the list of this day that nobody visited yet."""
    return [s["shop_id"] for s in missed_store.stops_of(conn, cid, salesman_id, day) if s["visit_id"] is None]


def report(conn, cid, salesman_id: int, b: ReportIn, happened_at: datetime, at: datetime, user_id, tag: str) -> int:
    """The same key again is the same report. `happened_at` is earlier than `at` when the phone had no internet."""
    if b.type == "other" and not b.note:
        raise HTTPException(422, "Write what happened.")
    try:
        files = pictures(b.photos)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    conn.execute(text("select pg_advisory_xact_lock(hashtextextended(:k, 0))"), {"k": f"emergency:{salesman_id}"})
    old = conn.execute(text("select id from emergencies where salesman_id = :s and client_key = :k"), {"s": salesman_id, "k": b.client_key}).scalar()
    if old:
        return old
    day = happened_at.astimezone(DHAKA).date()
    r = conn.execute(text("""select coalesce(m.dealer_id, k.dealer_id) dealer_id, k.id market_id from salesmen m left join sr_assignments a on a.salesman_id = m.id and a.day = :day
        left join markets k on k.id = a.market_id where m.id = :s and m.company_id = :c"""), {"s": salesman_id, "c": cid, "day": day}).one()
    here = b.here if b.here and b.here.lon is not None and b.here.lat is not None else None
    status = "dealer_notified" if r.dealer_id else "reported"
    i = conn.execute(text("""insert into emergencies (company_id, dealer_id, salesman_id, market_id, day, type, note, point, accuracy_m, mocked, reported_at, received_at, can_continue, needs, status, affected,
            client_key, interrupted_at, source_tag) values (:c, :d, :s, :m, :day, :ty, :n, case when cast(:x as float) is null then null else st_setsrid(st_point(:x, :y), 4326) end, :acc, :mock, :rep, :at,
            :go, :needs, :st, cast(:aff as jsonb), :k, :stop, :t) returning id"""),
                     dict(c=cid, d=r.dealer_id, s=salesman_id, m=r.market_id, day=day, ty=b.type, n=b.note or None, x=here and here.lon, y=here and here.lat, acc=here and here.accuracy,
                          mock=bool(here and here.mocked), rep=happened_at, at=at, go=b.can_continue, needs=b.needs, st=status, aff=json.dumps(_left(conn, cid, salesman_id, day)), k=b.client_key,
                          stop=happened_at if b.can_continue is False else None, t=tag)).scalar_one()
    for data, kind in files:
        photos.keep(conn, cid, data, kind, at, user_id, tag, emergency_id=i)
    _event(conn, cid, i, happened_at, user_id, "sr", "report", "reported", b.note or None, tag, {"needs": b.needs, "can_continue": b.can_continue})
    # the bell and the push message of the dealer read this alert, and so does the bell of the company
    write_alert(conn, cid, "problem_report", ts=happened_at, source_tag=tag, salesman_id=salesman_id, market_id=r.market_id, detail={"what": b.type, "note": b.note or "", "key": b.client_key, "emergency": i})
    if r.dealer_id:
        _event(conn, cid, i, at, None, "server", "notify", "dealer_notified", None, tag)
    return i


def _one(conn, cid, emergency_id: int, dealer_id: int | None = None, salesman_id: int | None = None):
    r = conn.execute(text("""select e.*, coalesce(m.name, m.ext_id) as salesman from emergencies e join salesmen m on m.id = e.salesman_id where e.id = :i and e.company_id = :c
        and (cast(:d as int) is null or e.dealer_id = :d) and (cast(:s as int) is null or e.salesman_id = :s) for update of e"""), {"i": emergency_id, "c": cid, "d": dealer_id, "s": salesman_id}).mappings().first()
    if r is None:
        raise HTTPException(404, "Emergency not found.")
    return r


def act(conn, cid, emergency_id: int, action: str, note: str | None, at: datetime, user_id, role: str, dealer_id: int | None = None, salesman_id: int | None = None, detail: dict | None = None) -> None:
    """One step. The salesman himself may only stop and go on again."""
    e = _one(conn, cid, emergency_id, dealer_id, salesman_id)
    try:
        status = next_status(e["status"], action)
    except ValueError as x:
        raise HTTPException(409, str(x)) from x
    if role == "sr":
        status = e["status"]
    elif ACTIONS[action][1] and not note:
        raise HTTPException(422, "Write your decision and why; the salesman and the company see it.")
    paused = e["interrupted_at"] is not None and e["resumed_at"] is None
    if action == "pause" and paused:
        raise HTTPException(409, "The route stands still already.")
    if action == "resume" and not paused:
        raise HTTPException(409, "The route is not paused.")
    sets = {"status": status}
    if role != "sr" and e["first_action_at"] is None:
        sets["first_action_at"] = at
    if action == "pause":
        sets |= {"interrupted_at": at if e["resumed_at"] is None else e["interrupted_at"], "resumed_at": None}
    if action == "resume":
        sets["resumed_at"] = at
    if action == "resolve":
        sets |= {"resolved_at": at, "resolution": note}
    conn.execute(text(f"update emergencies set {', '.join(f'{k} = :{k}' for k in sets)} where id = :i"), sets | {"i": emergency_id})  # the names are ours
    _event(conn, cid, emergency_id, at, user_id, role, action, status, note, e["source_tag"], detail)


def reassign(conn, cid, emergency_id: int, b: ReassignIn, today: date, at: datetime, user_id, role: str, dealer_id: int | None) -> None:
    """The shops that are left, with their deliveries and dues, go to another salesman of the dealer."""
    e = _one(conn, cid, emergency_id, dealer_id)
    if e["day"] != today:
        raise HTTPException(409, "That day is over. The missed shops are on the page of the next route.")
    if e["dealer_id"] is None:
        raise HTTPException(409, "This salesman has no dealer, so there is no team to take the shops.")
    left = set(_left(conn, cid, e["salesman_id"], today))
    shops = sorted(left if b.shop_ids is None else left & set(b.shop_ids))
    if b.shop_ids is not None and set(b.shop_ids) - left:
        raise HTTPException(409, "A shop is not on the list any more, or it was visited. Open the page again.")
    if b.to_salesman_id != e["salesman_id"] and conn.execute(text("""select 1 from emergencies where company_id = :c and salesman_id = :s and day = :d and interrupted_at is not null and resumed_at is null and status <> 'resolved'"""),
                                                             {"c": cid, "s": b.to_salesman_id, "d": today}).scalar():
        raise HTTPException(409, "That salesman stands still too. Pick another one.")
    n = day_plan_store.hand_over(conn, cid, e["dealer_id"], e["salesman_id"], b.to_salesman_id, today, shops)
    act(conn, cid, emergency_id, "reassign", b.note, at, user_id, role, dealer_id, detail={"to": b.to_salesman_id, "shops": shops, "moved": n})


# ---------- goods and cash ----------
def _open_closing(conn, salesman_id: int) -> bool:
    return bool(conn.execute(text("select 1 from sr_closings where salesman_id = :s and accepted_at is null"), {"s": salesman_id}).scalar())


def _has(conn, cid, dealer_id: int, giver: int, lines: dict[int, int], cash: Decimal, at: datetime) -> None:
    """409 when the giver does not hold what goes over, or when a hand-over of the day is being counted."""
    have = closing._goods(conn, cid, dealer_id, giver)
    short = [p for p, q in lines.items() if have.get(p, 0) < q]
    if short:
        n = stock.names(conn, cid, short)
        raise HTTPException(409, "The salesman does not hold that much: " + ", ".join(f"{n.get(p, p)}: {have.get(p, 0)}" for p in short))
    if cash and cash > closing._money(conn, cid, giver, dealer_id, at).get("cash", Decimal(0)):
        raise HTTPException(409, "The salesman does not hold that much cash.")


def ask_transfer(conn, cid, emergency_id: int, b: TransferIn, at: datetime, user_id, role: str, dealer_id: int | None = None, salesman_id: int | None = None) -> int:
    e = _one(conn, cid, emergency_id, dealer_id, salesman_id)
    if e["dealer_id"] is None:
        raise HTTPException(409, "This salesman has no dealer, so there is no team to take the goods.")
    stock.lock(conn, e["dealer_id"])
    old = conn.execute(text("select id from emergency_transfers where dealer_id = :d and client_key = :k"), {"d": e["dealer_id"], "k": b.client_key}).scalar()
    if old:
        return old
    if e["status"] == "resolved":
        raise HTTPException(409, "This emergency is closed. The salesman can report a new one.")
    lines = {x.product_id: x.qty for x in b.lines if x.qty}
    if len({x.product_id for x in b.lines}) != len(b.lines) or not (lines or b.cash):
        raise HTTPException(422, "Enter each product once, or the cash.")
    if b.to_salesman_id == e["salesman_id"] or not conn.execute(text("select 1 from salesmen where id = :s and company_id = :c and dealer_id = :d"), {"s": b.to_salesman_id, "c": cid, "d": e["dealer_id"]}).scalar():
        raise HTTPException(422, "Pick another salesman of the same dealer.")
    if _open_closing(conn, e["salesman_id"]) or _open_closing(conn, b.to_salesman_id):
        raise HTTPException(409, "One of them already handed in the day. Accept that hand-over first.")
    _has(conn, cid, e["dealer_id"], e["salesman_id"], lines, b.cash, at)
    i = conn.execute(text("""insert into emergency_transfers (company_id, emergency_id, dealer_id, from_salesman_id, to_salesman_id, lines, cash, status, client_key, created_at, created_by, created_role, source_tag)
        values (:c, :e, :d, :f, :to, cast(:l as jsonb), :cash, 'asked', :k, :at, :u, :r, :t) returning id"""),
                     dict(c=cid, e=emergency_id, d=e["dealer_id"], f=e["salesman_id"], to=b.to_salesman_id, l=json.dumps([{"product_id": p, "qty": q} for p, q in sorted(lines.items())]), cash=b.cash,
                          k=b.client_key, at=at, u=user_id, r=role, t=e["source_tag"])).scalar_one()
    _event(conn, cid, emergency_id, at, user_id, role, "transfer_asked", e["status"], None, e["source_tag"], {"transfer": i, "to": b.to_salesman_id})
    return i


def answer_transfer(conn, cid, transfer_id: int, salesman_id: int, accept: bool, note: str | None, at: datetime, user_id) -> None:
    """The other salesman counted. Yes moves goods and cash in the books; no leaves everything with the first one."""
    x = conn.execute(text("select * from emergency_transfers where id = :i and company_id = :c and to_salesman_id = :s"), {"i": transfer_id, "c": cid, "s": salesman_id}).mappings().first()
    if x is None:
        raise HTTPException(404, "Hand-over not found.")
    stock.lock(conn, x["dealer_id"])
    status = conn.execute(text("select status from emergency_transfers where id = :i for update"), {"i": transfer_id}).scalar()
    to = "confirmed" if accept else "refused"
    if status == to:
        return  # sent twice
    if status != "asked":
        raise HTTPException(409, "You already answered this hand-over.")
    if not accept and not note:
        raise HTTPException(422, "Write what is different, so it can be counted again.")
    if accept:
        if _open_closing(conn, x["from_salesman_id"]) or _open_closing(conn, salesman_id):
            raise HTTPException(409, "One of you already handed in the day. The dealer must accept that first.")
        lines = {r["product_id"]: r["qty"] for r in x["lines"]}
        _has(conn, cid, x["dealer_id"], x["from_salesman_id"], lines, x["cash"], at)
        p = dict(at=at, user_id=user_id, role="sr", tag=x["source_tag"], note=f"emergency {x['emergency_id']}, hand-over {transfer_id}")
        stock.move(conn, cid, x["dealer_id"], "take_back", "sr", "dealer", lines, salesman_id=x["from_salesman_id"], **p)
        stock.move(conn, cid, x["dealer_id"], "issue", "dealer", "sr", lines, salesman_id=salesman_id, **p)
    conn.execute(text("update emergency_transfers set status = :st, answered_at = :at, answered_by = :u, note = :n where id = :i"), {"st": to, "at": at, "u": user_id, "n": note or None, "i": transfer_id})
    e = conn.execute(text("select status, source_tag from emergencies where id = :e"), {"e": x["emergency_id"]}).one()
    _event(conn, cid, x["emergency_id"], at, user_id, "sr", f"transfer_{to}", e.status, note, e.source_tag, {"transfer": transfer_id})


# ---------- reading ----------
SELECT = """select e.id, e.day, e.type, e.note, st_x(e.point) lon, st_y(e.point) lat, e.accuracy_m, e.mocked, e.reported_at, e.received_at, e.can_continue, e.needs, e.status, e.first_action_at, e.interrupted_at,
        e.resumed_at, e.end_status, e.resolved_at, e.resolution, e.source_tag, e.affected, e.salesman_id, coalesce(m.name, m.ext_id) as salesman, m.phone, e.dealer_id, d.name dealer, k.name market
    from emergencies e join salesmen m on m.id = e.salesman_id left join dealers d on d.id = e.dealer_id left join markets k on k.id = e.market_id where e.company_id = :c"""


def _row(r) -> dict:
    return {k: r[k] for k in r.keys() if k != "affected"} | {"affected": len(r["affected"]), "response_min": minutes(r["received_at"], r["first_action_at"]), "resolution_min": minutes(r["received_at"], r["resolved_at"]),
                                                             "paused": r["interrupted_at"] is not None and r["resumed_at"] is None and r["status"] != "resolved"}


def listing(conn, cid, dealer_id=None, salesman_id=None, day_from=None, day_to=None, type_=None, status=None) -> dict:
    """Open ones first, then the newest; with the usual times until the first answer and the end."""
    out = [_row(r) for r in conn.execute(text(SELECT + """ and (cast(:d as int) is null or e.dealer_id = :d) and (cast(:s as int) is null or e.salesman_id = :s) and (cast(:a as date) is null or e.day >= :a)
        and (cast(:b as date) is null or e.day <= :b) and (cast(:ty as text) is null or e.type = :ty) and (cast(:st as text) is null or e.status = :st)
        order by e.status = 'resolved', e.reported_at desc, e.id desc limit 500"""), {"c": cid, "d": dealer_id, "s": salesman_id, "a": day_from, "b": day_to, "ty": type_, "st": status}).mappings()]

    def usual(k):
        v = [r[k] for r in out if r[k] is not None]
        return round(median(v)) if v else None
    return {"rows": out, "open": sum(r["status"] != "resolved" for r in out), "response_min": usual("response_min"), "resolution_min": usual("resolution_min")}


def _transfers(conn, cid, where: str, **p) -> list[dict]:
    rows = [dict(r) for r in conn.execute(text(f"""select x.id, x.emergency_id, x.from_salesman_id, coalesce(a.name, a.ext_id) as giver, x.to_salesman_id, coalesce(b.name, b.ext_id) as taker, x.lines, x.cash::float cash, x.status,
        x.created_at, x.created_role, x.answered_at, x.note from emergency_transfers x join salesmen a on a.id = x.from_salesman_id join salesmen b on b.id = x.to_salesman_id
        where x.company_id = :c and {where} order by x.id"""), {"c": cid, **p}).mappings()]
    n = stock.names(conn, cid, {x["product_id"] for r in rows for x in r["lines"]})
    return [r | {"lines": [x | {"name": n.get(x["product_id"], "?")} for x in r["lines"]]} for r in rows]


def detail(conn, cid, emergency_id: int, at: datetime, dealer_id: int | None = None) -> dict:
    r = conn.execute(text(SELECT + " and e.id = :i and (cast(:d as int) is null or e.dealer_id = :d)"), {"c": cid, "i": emergency_id, "d": dealer_id}).mappings().first()
    if r is None:
        raise HTTPException(404, "Emergency not found.")
    lo, hi = missed_store.bounds(r["day"])
    p = {"c": cid, "ids": r["affected"], "day": r["day"], "d": r["dealer_id"], "e": emergency_id, "lo": lo, "hi": hi}
    shops = conn.execute(text("""select s.id, coalesce(s.name, s.ext_id) as name, s.phone, z.salesman_id, coalesce(m.name, m.ext_id) as salesman,
            exists (select 1 from visits v where v.company_id = :c and v.shop_id = s.id and v.visit_ts >= :lo and v.visit_ts < :hi) visited,
            (select count(*) from orders o where o.company_id = :c and o.shop_id = s.id and o.dealer_id = :d and (o.status = 'placed' or o.rest_open) and o.delivery_day <= :day) deliveries
        from shops s left join sr_day_shops z on z.shop_id = s.id and z.day = :day and z.company_id = :c left join salesmen m on m.id = z.salesman_id
        where s.company_id = :c and s.id = any(:ids) order by z.pos nulls last, s.id"""), p).mappings().all()
    names = dict(conn.execute(text("select id, coalesce(name, ext_id) from salesmen where company_id = :c"), p).all())
    events = [dict(x) for x in conn.execute(text("""select v.at, v.role, coalesce(u.email, u.phone) by, v.action, v.status, v.note, v.detail from emergency_events v left join users u on u.id = v.user_id
        where v.company_id = :c and v.emergency_id = :e order by v.id"""), p).mappings()]
    team = conn.execute(text("""select m.id, coalesce(m.name, m.ext_id) as name, (select count(*) from sr_day_shops z where z.salesman_id = m.id and z.day = :day) shops, t.salesman_id is not null checked_in
        from salesmen m left join attendance t on t.salesman_id = m.id and t.day = :day where m.company_id = :c and m.dealer_id = :d and m.id <> :s order by name, m.id"""), p | {"s": r["salesman_id"]}).mappings().all()
    held = {"goods": [], "cash": 0.0}
    if r["dealer_id"]:
        goods = closing._goods(conn, cid, r["dealer_id"], r["salesman_id"])
        n = stock.names(conn, cid, goods)
        held = {"goods": [{"product_id": i, "name": n[i], "qty": q} for i, q in sorted(goods.items(), key=lambda x: n[x[0]])], "cash": float(closing._money(conn, cid, r["salesman_id"], r["dealer_id"], at).get("cash", 0))}
    return _row(r) | {"shops": [dict(s) for s in shops], "events": [x | {"to": names.get(x["detail"].get("to"))} for x in events], "photos": photos.of_emergency(conn, cid, emergency_id),
                      "team": [dict(m) for m in team], "holds": held, "transfers": _transfers(conn, cid, "x.emergency_id = :e", e=emergency_id)}


def for_salesman(conn, cid, salesman_id: int, dealer_id: int | None, day: date, at: datetime) -> dict:
    """His own reports that are open or of today with the answers, the hand-overs that wait for his count, and what he could hand over."""
    rows = [_row(r) for r in conn.execute(text(SELECT + " and e.salesman_id = :s and (e.status <> 'resolved' or e.day = :day) order by e.id desc limit 10"), {"c": cid, "s": salesman_id, "day": day}).mappings()]
    said: dict[int, list] = {}
    for x in conn.execute(text("select emergency_id, at, action, note from emergency_events where company_id = :c and emergency_id = any(:i) and role not in ('sr', 'server') order by id"), {"c": cid, "i": [r["id"] for r in rows]}).mappings():
        said.setdefault(x["emergency_id"], []).append({k: x[k] for k in ("at", "action", "note")})
    team = conn.execute(text("select id, coalesce(name, ext_id) as name from salesmen where company_id = :c and dealer_id = :d and id <> :s order by name, id"), {"c": cid, "d": dealer_id, "s": salesman_id}).mappings().all()
    held = closing.mine(conn, cid, salesman_id, dealer_id, at) if dealer_id and rows else {"stock": [], "cash": 0}
    return {"reports": [r | {"answers": said.get(r["id"], [])} for r in rows], "transfers": _transfers(conn, cid, "x.to_salesman_id = :s and x.status = 'asked'", s=salesman_id),
            "given": _transfers(conn, cid, "x.emergency_id = any(:e)", e=[r["id"] for r in rows]), "team": [dict(m) for m in team], "holds": {"goods": held["stock"], "cash": held["cash"]}}
