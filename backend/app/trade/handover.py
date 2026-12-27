"""The morning: goods from the store to a salesman, counted by both. The evening is `closing.py`.

The dealer gives, the salesman counts. A difference needs the salesman's reason and the dealer's yes; only then the books follow the count."""
import json
from datetime import date, datetime

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from app.trade import stock
from app.trade.closing import CountIn
from app.trade.live_api import SHOPS_SQL, day_params


class GiveIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    salesman_id: int
    lines: list[CountIn] = Field(min_length=1, max_length=500)
    client_key: str = Field(min_length=8, max_length=64)


class CountedIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    lines: list[CountIn] = Field(min_length=1, max_length=500)
    note: str | None = Field(None, max_length=500)


def to_give(need: dict[int, int], have: dict[int, int], store: dict[int, int]) -> list[dict]:
    """What a salesman still needs for the orders of the day: `need` less what the salesman holds, and never more than the store has."""
    out = []
    for p, n in sorted(need.items()):
        missing = max(n - have.get(p, 0), 0)
        out.append({"product_id": p, "need": n, "have": have.get(p, 0), "suggested": min(missing, max(store.get(p, 0), 0)), "short": max(missing - max(store.get(p, 0), 0), 0)})
    return out


def state(h: dict) -> str:
    if h["confirmed_at"] is None:
        return "waits"
    if all(x["qty"] == x["counted"] for x in h["lines"]):
        return "confirmed"
    return "differs" if h["settled_at"] is None else "settled"


SELECT = """select h.id, h.salesman_id, coalesce(m.name, m.ext_id) as salesman, h.day, h.lines, h.given_at, h.confirmed_at, h.note, h.settled_at
    from handovers h join salesmen m on m.id = h.salesman_id where h.company_id = :c and h.dealer_id = :d"""


def _show(conn, cid, rows) -> list[dict]:
    rows = [dict(r) for r in rows]
    n = stock.names(conn, cid, {x["product_id"] for r in rows for x in r["lines"]})
    return [r | {"state": state(r), "lines": [x | {"name": n.get(x["product_id"], "?")} for x in r["lines"]]} for r in rows]


def morning(conn, cid, dealer_id: int, day: date) -> dict:
    """For each salesman: the goods of the accepted orders on today's list, also those a missed visit left over, and what was given today."""
    hand = stock.on_hand(conn, cid, dealer_id)
    store = {p: q for (p, place, _), q in hand.items() if place == "dealer"}
    p = day_params(cid, day)
    men = conn.execute(text("""select m.id, coalesce(m.name, m.ext_id) as name, a.market_id from salesmen m left join sr_assignments a on a.salesman_id = m.id and a.day = :day
        where m.company_id = :c and m.dealer_id = :d order by name, m.id"""), p | {"d": dealer_id}).mappings().all()
    given = _show(conn, cid, conn.execute(text(SELECT + " and (h.day = :day or h.confirmed_at is null or h.settled_at is null) order by h.id desc limit 200"), p | {"d": dealer_id}).mappings())
    out = []
    for m in men:
        shops = [s["id"] for s in conn.execute(text(SHOPS_SQL), p | {"s": m["id"], "m": m["market_id"]}).mappings()]
        need = dict(conn.execute(text("""select l.product_id, sum(l.qty - coalesce(l.delivered_qty, 0))::int from orders o join order_lines l on l.order_id = o.id
            where o.company_id = :c and o.dealer_id = :d and o.shop_id = any(:shops) and (o.status = 'placed' or o.rest_open) and o.delivery_day <= :day
            group by l.product_id having sum(l.qty - coalesce(l.delivered_qty, 0)) > 0"""), p | {"d": dealer_id, "shops": shops}).all())
        lines = to_give(need, {i: q for (i, place, s), q in hand.items() if place == "sr" and s == m["id"]}, store)
        for x in lines:
            store[x["product_id"]] = store.get(x["product_id"], 0) - x["suggested"]  # two salesmen must not get the same pieces suggested
        out.append({"id": m["id"], "name": m["name"], "shops": len(shops), "lines": lines, "given": [g for g in given if g["salesman_id"] == m["id"] and (g["day"] == day or g["state"] in ("waits", "differs"))]})
    n = stock.names(conn, cid, {x["product_id"] for m in out for x in m["lines"]})
    for m in out:
        m["lines"] = sorted((x | {"name": n.get(x["product_id"], "?")} for x in m["lines"]), key=lambda x: x["name"])
    return {"day": day, "tracked": stock.tracked(conn, cid, dealer_id), "salesmen": out}


def give(conn, cid, dealer_id: int, b: GiveIn, day: date, at: datetime, user_id, tag: str) -> None:
    stock.lock(conn, dealer_id)
    if conn.execute(text("select 1 from handovers where dealer_id = :d and client_key = :k"), {"d": dealer_id, "k": b.client_key}).scalar():
        return
    if not conn.execute(text("select 1 from salesmen where id = :s and company_id = :c and dealer_id = :d"), {"s": b.salesman_id, "c": cid, "d": dealer_id}).scalar():
        raise HTTPException(422, "Pick one of your salesmen.")
    lines = {x.product_id: x.qty for x in b.lines if x.qty}
    if len({x.product_id for x in b.lines}) != len(b.lines) or not lines:
        raise HTTPException(422, "Enter each product once, with 1 or more pieces.")
    if lines.keys() - stock.names(conn, cid, lines).keys():
        raise HTTPException(422, "Unknown product: pick products from the list.")
    i = conn.execute(text("""insert into handovers (company_id, dealer_id, salesman_id, day, lines, client_key, given_at, given_by, source_tag)
        values (:c, :d, :s, :day, cast(:l as jsonb), :k, :at, :u, :t) returning id"""),
                     dict(c=cid, d=dealer_id, s=b.salesman_id, day=day, l=json.dumps([{"product_id": p, "qty": q, "counted": None} for p, q in sorted(lines.items())]),
                          k=b.client_key, at=at, u=user_id, t=tag)).scalar()
    stock.move(conn, cid, dealer_id, "issue", "dealer", "sr", lines, at, user_id, "dealer", tag, salesman_id=b.salesman_id, note=f"handover {i}")


def waiting(conn, cid, dealer_id: int, salesman_id: int) -> list[dict]:
    """What this salesman must count, the oldest first."""
    return _show(conn, cid, conn.execute(text(SELECT + " and h.salesman_id = :s and h.confirmed_at is null order by h.id"), {"c": cid, "d": dealer_id, "s": salesman_id}).mappings())


def _one(conn, cid, dealer_id: int, handover_id: int, salesman_id: int | None = None):
    r = conn.execute(text("""select * from handovers where id = :i and company_id = :c and dealer_id = :d and (cast(:s as int) is null or salesman_id = :s) for update"""),
                     {"i": handover_id, "c": cid, "d": dealer_id, "s": salesman_id}).mappings().first()
    if r is None:
        raise HTTPException(404, "Handover not found.")
    return r


def confirm(conn, cid, dealer_id: int, salesman_id: int, handover_id: int, b: CountedIn, at: datetime) -> None:
    h = _one(conn, cid, dealer_id, handover_id, salesman_id)
    counted = {x.product_id: x.qty for x in b.lines}
    if len(counted) != len(b.lines) or counted.keys() != {x["product_id"] for x in h["lines"]}:
        raise HTTPException(422, "Count every product once; enter 0 for one that you did not get.")
    lines = [x | {"counted": counted[x["product_id"]]} for x in h["lines"]]
    if h["confirmed_at"] is not None:
        if lines == h["lines"]:
            return  # the phone sent it twice
        raise HTTPException(409, "You already confirmed these goods. Tell the dealer about a mistake.")
    if any(x["counted"] != x["qty"] for x in lines) and not b.note:
        raise HTTPException(422, "Your count differs. Write why; the dealer decides.")
    conn.execute(text("update handovers set lines = cast(:l as jsonb), confirmed_at = :at, note = :n where id = :i"), {"l": json.dumps(lines), "at": at, "n": b.note or None, "i": handover_id})


def settle(conn, cid, dealer_id: int, handover_id: int, at: datetime, user_id) -> None:
    """The dealer says yes to the salesman's count: pieces that were not handed over are in the store again."""
    stock.lock(conn, dealer_id)
    h = _one(conn, cid, dealer_id, handover_id)
    if state(h) != "differs":
        raise HTTPException(409, "There is no difference to accept.")
    p = dict(at=at, user_id=user_id, role="dealer", tag=h["source_tag"], salesman_id=h["salesman_id"], note=f"handover {handover_id}")
    stock.move(conn, cid, dealer_id, "take_back", "sr", "dealer", {x["product_id"]: max(x["qty"] - x["counted"], 0) for x in h["lines"]}, **p)
    stock.move(conn, cid, dealer_id, "issue", "dealer", "sr", {x["product_id"]: max(x["counted"] - x["qty"], 0) for x in h["lines"]}, **p)
    conn.execute(text("update handovers set settled_at = :at, settled_by = :u where id = :i"), {"at": at, "u": user_id, "i": handover_id})
