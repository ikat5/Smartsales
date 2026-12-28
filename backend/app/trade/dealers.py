"""Dealers of a company: contact, the markets they serve (their area) and their logins."""
import re
from datetime import datetime

from sqlalchemy import text

from app.clock import DHAKA
from app.security import normalize_phone
from app.trade import territory

SELECT = """select d.id, d.code, d.name, d.area, d.phone, d.address, d.source_tag, d.active, st_x(d.point) lon, st_y(d.point) lat, d.credit_limit::float credit_limit,
    coalesce((select json_agg(json_build_object('id', m.id, 'name', m.name) order by m.name, m.id) from markets m
              where m.dealer_id = d.id and m.company_id = d.company_id), '[]') markets,
    coalesce((select json_agg(coalesce(u.phone, u.email) order by u.created_at) from users u
              where u.dealer_id = d.id and u.company_id = d.company_id), '[]') logins
    from dealers d where d.company_id = :cid and d.removed_at is null"""


def contact_phone(raw: str | None) -> str | None:
    """A mobile number in the form +8801XXXXXXXXX; a land line or a note stays as it was written."""
    raw = (raw or "").strip()
    try:
        return normalize_phone("0" + raw if re.fullmatch(r"1\d{9}", raw) else raw)  # Excel drops the first zero
    except ValueError:
        return raw or None


def all_dealers(conn, cid) -> list[dict]:
    return [dict(r) for r in conn.execute(text(SELECT + " order by d.code"), {"cid": cid}).mappings()]


def one_dealer(conn, cid, dealer_id: int) -> dict | None:
    r = conn.execute(text(SELECT + " and d.id = :id"), {"cid": cid, "id": dealer_id}).mappings().first()
    return dict(r) if r else None


def set_markets(conn, cid, dealer_id: int, market_ids: list[int], at: datetime, user_id) -> None:
    """The dealer serves exactly these markets. A market has one dealer, so it leaves the dealer it had."""
    known = set(conn.execute(text("select id from markets where company_id = :cid and id = any(:ids)"),
                             {"cid": cid, "ids": market_ids}).scalars())
    if unknown := sorted(set(market_ids) - known):
        raise ValueError(f"Unknown market: {', '.join(map(str, unknown))}.")
    if not conn.execute(text("select active from dealers where id = :d"), {"d": dealer_id}).scalar() and market_ids:
        raise ValueError("This dealer is not active. Set it to active first.")
    gone = list(conn.execute(text("select id from markets where company_id = :cid and dealer_id = :d and id <> all(:ids)"), {"cid": cid, "d": dealer_id, "ids": market_ids}).scalars())
    for ids, to in ((gone, None), (market_ids, dealer_id)):
        if ids:
            territory.record(conn, cid, ids, to, at.astimezone(DHAKA).date(), at, user_id, "manual", None, "real")
