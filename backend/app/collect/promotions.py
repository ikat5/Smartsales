"""Campaigns the company ran, so a later model can tell a campaign from real demand. A record only: no order price comes from here.
A campaign is never changed. One written by mistake is taken out and a new one is written; the old row stays."""
import json
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import text

from app.trade.change_log import log_change


class PromotionIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=2, max_length=120)
    kind: Literal["discount", "bundle", "gift", "display", "other"]
    from_day: date
    to_day: date
    discount_pct: Decimal | None = Field(None, gt=0, le=100, decimal_places=2)
    price: Decimal | None = Field(None, gt=0, lt=10**10, decimal_places=2)
    offer: str | None = Field(None, max_length=300)
    products: list[int] = Field(default_factory=list, max_length=1000)  # empty: all products

    @model_validator(mode="after")
    def _makes_sense(self):
        if self.to_day < self.from_day:
            raise ValueError("The last day is before the first day.")
        if (self.to_day - self.from_day).days > 366:
            raise ValueError("A campaign can last one year at most.")
        if self.kind == "discount" and self.discount_pct is None and self.price is None:
            raise ValueError("Enter the discount in percent, or the price during the campaign.")
        if self.kind == "bundle" and not self.offer:
            raise ValueError("Write what the offer is, for example: buy 10, get 1.")
        return self


def rows(conn, cid) -> list[dict]:
    return [dict(r) for r in conn.execute(text("""select id, name, kind, discount_pct, price, offer, products, from_day, to_day, created_at, removed_at, source_tag,
        (select count(distinct l.order_id)::int from order_line_snapshots l where l.promotion_id = m.id) orders from promotions m where company_id = :c order by from_day desc, id desc"""), {"c": cid}).mappings()]


def add(conn, cid, b: PromotionIn, at: datetime, user_id, tag: str) -> int:
    if set(b.products) - set(conn.execute(text("select id from products where company_id = :c and id = any(:i)"), {"c": cid, "i": b.products}).scalars()):
        raise HTTPException(422, "Pick products from your list.")
    pid = conn.execute(text("""insert into promotions (company_id, name, kind, discount_pct, price, offer, products, from_day, to_day, created_at, created_by, source_tag)
        values (:c, :name, :kind, :discount_pct, :price, :offer, cast(:p as jsonb), :from_day, :to_day, :at, :u, :t) returning id"""),
                       b.model_dump() | {"c": cid, "p": json.dumps(sorted(set(b.products))) if b.products else None, "at": at, "u": user_id, "t": tag}).scalar()
    # orders that were placed before the campaign was written down
    conn.execute(text("""update order_line_snapshots l set promotion_id = :m from orders o where o.id = l.order_id and l.company_id = :c and l.promotion_id is null and o.order_day between :a and :b
        and (cast(:p as int[]) is null or l.product_id = any(cast(:p as int[])))"""), {"m": pid, "c": cid, "a": b.from_day, "b": b.to_day, "p": b.products or None})
    log_change(conn, cid, at, user_id, "campaign", b.name, None, b.model_dump(), tag=tag)
    return pid


def remove(conn, cid, promotion_id: int, at: datetime, user_id) -> None:
    r = conn.execute(text("update promotions set removed_at = :at where id = :i and company_id = :c and removed_at is null returning name"), {"at": at, "i": promotion_id, "c": cid}).first()
    if r is None:
        raise HTTPException(404, "Campaign not found.")
    conn.execute(text("update order_line_snapshots set promotion_id = null where promotion_id = :i and company_id = :c"), {"i": promotion_id, "c": cid})
    log_change(conn, cid, at, user_id, "campaign_removed", r.name)
