"""Goods the company sent against goods the dealer found (INV-003). The company's side is the lifting of the day; the dealer counts pieces."""
from datetime import date, datetime

import json

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from app.trade import photos, stock

DAYS = 60  # older liftings are from before the dealer used this page


class GotIn(BaseModel):
    product_id: int
    qty: int = Field(ge=0, le=1_000_000)  # all that arrived
    damaged: int = Field(0, ge=0, le=1_000_000)  # how many of them cannot be sold


class ReceiveIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    lines: list[GotIn] = Field(max_length=500)
    note: str | None = Field(None, max_length=500)


def _sent(conn, cid, dealer_id: int, since: date, until: date) -> dict[date, list[dict]]:
    out: dict[date, list[dict]] = {}
    for r in conn.execute(text("""select l.day, l.product_id, p.name, sum(l.cartons) cartons, p.case_size from liftings l join products p on p.id = l.product_id
            where l.company_id = :c and l.dealer_id = :d and l.day between :a and :b group by l.day, l.product_id, p.name, p.case_size order by l.day, p.name"""),
                          {"c": cid, "d": dealer_id, "a": since, "b": until}).mappings():
        out.setdefault(r["day"], []).append({"product_id": r["product_id"], "name": r["name"], "cartons": float(r["cartons"]),
                                             "sent": None if not r["case_size"] else round(r["cartons"] * r["case_size"])})
    return out


def waiting(conn, cid, dealer_id: int, day: date) -> list[dict]:
    """Liftings the dealer has not counted yet."""
    done = set(conn.execute(text("select day from lifting_receipts where dealer_id = :d"), {"d": dealer_id}).scalars())
    return [{"day": d, "lines": x} for d, x in _sent(conn, cid, dealer_id, date.fromordinal(day.toordinal() - DAYS), day).items() if d not in done]


def receive(conn, cid, dealer_id: int, day: date, b: ReceiveIn, at: datetime, user_id, tag: str) -> None:
    """Book what was found. The store's stock grows only when the dealer already keeps stock here."""
    stock.lock(conn, dealer_id)
    if conn.execute(text("select 1 from lifting_receipts where dealer_id = :d and day = :day"), {"d": dealer_id, "day": day}).scalar():
        raise HTTPException(409, "The goods of this day are already received.")
    sent = {x["product_id"]: x["sent"] for x in _sent(conn, cid, dealer_id, day, day).get(day, [])}
    if not sent:
        raise HTTPException(404, "The company sent nothing on this day.")
    got = {x.product_id: x.qty for x in b.lines}
    if len(got) != len(b.lines) or not sent.keys() <= got.keys():
        raise HTTPException(422, "Count every product once; enter 0 for one that did not arrive.")
    if got.keys() - stock.names(conn, cid, got).keys():
        raise HTTPException(422, "Unknown product: pick products from the list.")
    bad = {x.product_id: x.damaged for x in b.lines if x.damaged}
    if any(n > got[i] for i, n in bad.items()):
        raise HTTPException(422, "More damaged pieces than arrived. Count all that arrived, then how many of them are damaged.")
    rows = [{"product_id": i, "sent": sent.get(i, 0), "got": q, "damaged": bad.get(i, 0)} for i, q in sorted(got.items())]
    if bad and not b.note:
        raise HTTPException(422, "Write what is damaged; the company sees it.")
    if any(x["sent"] != x["got"] for x in rows if x["sent"] is not None) and not b.note:
        raise HTTPException(422, "What you found differs from what was sent. Write why; the company sees it.")
    conn.execute(text("""insert into lifting_receipts (company_id, dealer_id, day, lines, note, received_at, received_by, source_tag)
        values (:c, :d, :day, cast(:l as jsonb), :n, :at, :u, :t)"""),
                 dict(c=cid, d=dealer_id, day=day, l=json.dumps(rows), n=b.note or None, at=at, u=user_id, t=tag))
    if stock.tracked(conn, cid, dealer_id):
        stock.move(conn, cid, dealer_id, "receive", "company", "dealer", got, at, user_id, "dealer", tag, note=f"{day}")
        stock.move(conn, cid, dealer_id, "damage", "dealer", "damaged", bad, at, user_id, "dealer", tag, note=f"{day}")


def received(conn, cid, days: list[date], dealer_id: int) -> bool:
    return bool(conn.execute(text("select 1 from lifting_receipts where company_id = :c and dealer_id = :d and day = any(:x) limit 1"),
                             {"c": cid, "d": dealer_id, "x": days}).scalar())


def for_company(conn, cid) -> list[dict]:
    """The last receipts of all dealers, each product that differs first."""
    rows = [dict(r) for r in conn.execute(text("""select x.id, x.day, d.name dealer, x.lines, x.note, x.received_at, x.source_tag from lifting_receipts x join dealers d on d.id = x.dealer_id
        where x.company_id = :c order by x.day desc, x.id desc limit 200"""), {"c": cid}).mappings()]
    n = stock.names(conn, cid, {x["product_id"] for r in rows for x in r["lines"]})
    shown = photos.of(conn, cid, receipt_ids=[r["id"] for r in rows])
    for r in rows:
        r["photos"] = shown.get(("receipt", r["id"]), [])
        r["lines"] = sorted(({"damaged": 0, **x, "name": n.get(x["product_id"], "?"), "differs": (x["sent"] is not None and x["sent"] != x["got"]) or bool(x.get("damaged"))} for x in r["lines"]),
                            key=lambda x: (not x["differs"], x["name"]))
        r["differs"] = any(x["differs"] for x in r["lines"])
    return rows
