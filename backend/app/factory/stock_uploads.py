"""Lane A6: validation and idempotent loading for company stock and delivery uploads.

Kinds registered via `app.factory.uploads`:
- `opening_stock` -> `stock_adjustments` (`kind = 'opening'`)
- `damaged_stock` -> `stock_adjustments` (`kind = 'damaged'`)
- `company_delivery` -> `liftings` (`dealer_id` NULL when `dealer_code` is blank, matching SRS 6.1)
"""
from __future__ import annotations

from datetime import date, datetime
import re

import pandas as pd
from sqlalchemy import text

_ISO_DAY_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def parse_iso_day(raw: object) -> date | None:
    """Parse a strict YYYY-MM-DD calendar date, returning None when blank or invalid."""
    if isinstance(raw, datetime):
        return raw.date()
    if isinstance(raw, date):
        return raw
    s = str(raw or "").strip()
    if not _ISO_DAY_RE.fullmatch(s):
        return None
    try:
        return date.fromisoformat(s)
    except ValueError:
        return None


def _to_date(val: object) -> date:
    parsed = parse_iso_day(val)
    if parsed is None:
        raise ValueError(f"Invalid ISO date: {val!r}")
    return parsed


def _clean_opt_str(val: object) -> str | None:
    if val is None or pd.isna(val):
        return None
    s = str(val).strip()
    return s or None


def _clean_opt_float(val: object) -> float | None:
    if val is None or pd.isna(val):
        return None
    return float(val)


def _known_values(conn, sql: str, company_id) -> set[str]:
    return set(conn.execute(text(sql), {"cid": company_id}).scalars())


def _validate_day_and_sku(df: pd.DataFrame, rep, conn, company_id) -> pd.DataFrame:
    parsed = [parse_iso_day(v) for v in df["day"]]
    bad_day = (df["day"] != "") & pd.Series([d is None for d in parsed], index=df.index)
    rep.add("date", "error", "`day` must be a valid date in YYYY-MM-DD form.", bad_day)
    df["day"] = pd.Series(parsed, index=df.index, dtype=object)

    skus = _known_values(conn, "select sku from products where company_id = :cid", company_id)
    rep.add(
        "unknown_product",
        "error",
        "Unknown `sku`: upload products.csv first.",
        (df["sku"] != "") & ~df["sku"].isin(skus),
    )
    return df


def check_stock_adjustment(df: pd.DataFrame, rep, conn, company_id) -> pd.DataFrame:
    """Validate opening_stock / damaged_stock rows against strict ISO dates and company products."""
    return _validate_day_and_sku(df, rep, conn, company_id)


def check_company_delivery(df: pd.DataFrame, rep, conn, company_id) -> pd.DataFrame:
    """Validate company_delivery rows: ISO date, known SKU, and optional dealer_code (blank -> NULL dealer)."""
    df = _validate_day_and_sku(df, rep, conn, company_id)
    has_dealer = df["dealer_code"] != ""
    if has_dealer.any():
        dealers = _known_values(conn, "select code from dealers where company_id = :cid", company_id)
        rep.add(
            "unknown_dealer",
            "error",
            "Unknown `dealer_code`: add the dealer first or leave blank for a delivery without a dealer.",
            has_dealer & ~df["dealer_code"].isin(dealers),
        )
    return df


def _load_stock_adjustment(df: pd.DataFrame, conn, p: dict, *, adj_kind: str) -> int:
    if df.empty:
        return 0
    rows = [
        {
            "cid": p["cid"],
            "tag": p["tag"],
            "kind": adj_kind,
            "day": _to_date(r["day"]),
            "sku": str(r["sku"]),
            "cartons": float(r["cartons"]),
            "note": _clean_opt_str(r.get("note")),
        }
        for r in df.to_dict("records")
    ]
    conn.execute(
        text("""delete from stock_adjustments sa
                using products pr
                where sa.company_id = :cid
                  and pr.company_id = :cid
                  and sa.product_id = pr.id
                  and sa.kind = :kind
                  and sa.day = :day
                  and pr.sku = :sku"""),
        rows,
    )
    conn.execute(
        text("""insert into stock_adjustments (company_id, day, product_id, kind, cartons, note, source_tag)
                select :cid, :day, pr.id, :kind, :cartons, cast(:note as text), :tag
                from products pr
                where pr.company_id = :cid and pr.sku = :sku"""),
        rows,
    )
    return len(rows)


def load_opening_stock(df: pd.DataFrame, conn, p: dict) -> int:
    """Idempotently replace and insert `opening` stock_adjustments rows for (company_id, day, product_id)."""
    return _load_stock_adjustment(df, conn, p, adj_kind="opening")


def load_damaged_stock(df: pd.DataFrame, conn, p: dict) -> int:
    """Idempotently replace and insert `damaged` stock_adjustments rows for (company_id, day, product_id)."""
    return _load_stock_adjustment(df, conn, p, adj_kind="damaged")


def load_company_delivery(df: pd.DataFrame, conn, p: dict) -> int:
    """Idempotently replace and insert `liftings` rows for (company_id, day, product_id, dealer_id)."""
    if df.empty:
        return 0
    without_dealer: list[dict] = []
    with_dealer: list[dict] = []
    for r in df.to_dict("records"):
        dealer_code = _clean_opt_str(r.get("dealer_code"))
        base = {
            "cid": p["cid"],
            "tag": p["tag"],
            "day": _to_date(r["day"]),
            "sku": str(r["sku"]),
            "cartons": float(r["cartons"]),
            "amount": _clean_opt_float(r.get("amount")),
        }
        if dealer_code is None:
            without_dealer.append(base)
        else:
            with_dealer.append({**base, "dealer_code": dealer_code})

    if without_dealer:
        conn.execute(
            text("""delete from liftings l
                    using products pr
                    where l.company_id = :cid
                      and pr.company_id = :cid
                      and l.product_id = pr.id
                      and l.day = :day
                      and pr.sku = :sku
                      and l.dealer_id is null"""),
            without_dealer,
        )
        conn.execute(
            text("""insert into liftings (company_id, day, dealer_id, product_id, cartons, amount, source_tag)
                    select :cid, :day, null, pr.id, :cartons, cast(:amount as numeric(14, 2)), :tag
                    from products pr
                    where pr.company_id = :cid and pr.sku = :sku"""),
            without_dealer,
        )

    if with_dealer:
        conn.execute(
            text("""delete from liftings l
                    using products pr, dealers d
                    where l.company_id = :cid
                      and pr.company_id = :cid
                      and d.company_id = :cid
                      and l.product_id = pr.id
                      and l.dealer_id = d.id
                      and l.day = :day
                      and pr.sku = :sku
                      and d.code = :dealer_code"""),
            with_dealer,
        )
        conn.execute(
            text("""insert into liftings (company_id, day, dealer_id, product_id, cartons, amount, source_tag)
                    select :cid, :day, d.id, pr.id, :cartons, cast(:amount as numeric(14, 2)), :tag
                    from products pr, dealers d
                    where pr.company_id = :cid and pr.sku = :sku
                      and d.company_id = :cid and d.code = :dealer_code"""),
            with_dealer,
        )

    return len(without_dealer) + len(with_dealer)
