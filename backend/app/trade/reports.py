"""B6 reports: primary vs secondary sales (RPT-06, FR-SAL-02) and returns (RPT-10).

Built on app.report_frame primitives (Column, search, weakest_tag, to_csv, SHOP_REGION) with
pure aggregation functions testable without a database.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Literal

import pandas as pd
from fastapi import Response

from app.report_frame import NOT_ASSIGNED, SHOP_REGION, Column, _norm, search, to_csv, weakest_tag

PrimarySecondaryGroup = Literal["day", "week", "product", "dealer", "overall"]
ReturnsGroup = Literal["shop", "product", "reason", "person", "area", "region", "overall"]

PRIMARY_VS_SECONDARY_GROUPS: tuple[PrimarySecondaryGroup, ...] = ("day", "week", "product", "dealer", "overall")
RETURNS_GROUPS: tuple[ReturnsGroup, ...] = ("shop", "product", "reason", "person", "area", "region", "overall")


@dataclass(frozen=True)
class PrimarySecondaryQuery:
    date_from: date
    date_to: date
    q: str
    group: PrimarySecondaryGroup
    format: Literal["json", "csv"]


@dataclass(frozen=True)
class ReturnsQuery:
    date_from: date
    date_to: date
    q: str
    group: ReturnsGroup
    format: Literal["json", "csv"]


PRIMARY_SQL = """
    select l.day, l.dealer_id, d.code dealer_code, d.name dealer,
           l.product_id, p.name product, p.sku,
           l.cartons::float8 primary_cartons,
           coalesce(l.amount, l.cartons * coalesce(p.case_size, 0) * coalesce(p.ptr, 0))::float8 primary_value,
           l.source_tag
    from liftings l
    join products p on p.id = l.product_id and p.company_id = l.company_id
    left join dealers d on d.id = l.dealer_id and d.company_id = l.company_id
    where l.company_id = :cid and l.day between :date_from and :date_to
"""

SECONDARY_SQL = """
    select o.delivery_day as day, coalesce(o.dealer_id, k.dealer_id) dealer_id,
           d.code dealer_code, d.name dealer,
           ol.product_id, p.name product, p.sku,
           ol.delivered_qty::float8 secondary_qty,
           (ol.delivered_qty * ol.unit_price)::float8 secondary_value,
           ol.source_tag
    from orders o
    join order_lines ol on ol.order_id = o.id and ol.company_id = o.company_id
    join products p on p.id = ol.product_id and p.company_id = o.company_id
    left join routes r on r.id = o.route_id and r.company_id = o.company_id
    left join markets k on k.id = r.market_id and k.company_id = o.company_id
    left join dealers d on d.id = coalesce(o.dealer_id, k.dealer_id) and d.company_id = o.company_id
    where o.company_id = :cid and o.status <> 'cancelled'
      and coalesce(ol.delivered_qty, 0) > 0
      and o.delivery_day between :date_from and :date_to
"""

RETURNS_SQL = f"""
    select rt.shop_id, s.name shop, s.phone shop_phone,
           rt.product_id, p.name product, p.sku,
           rt.reason,
           case when m.id is not null then 'sr:' || m.id::text
                else 'role:' || coalesce(nullif(rt.entered_role, ''), 'unknown') end person_id,
           case when m.id is not null then m.name
                when rt.entered_role = 'dealer' then 'Dealer'
                when rt.entered_role = 'sr' then 'SR'
                else nullif(rt.entered_role, '') end person,
           m.phone sr_phone,
           coalesce(
             k.name,
             (select mk.name from route_shops rs
              join routes rr on rr.id = rs.route_id and rr.company_id = rs.company_id
              join markets mk on mk.id = rr.market_id and mk.company_id = rs.company_id
              where rs.shop_id = s.id and rs.company_id = rt.company_id
              order by rr.id limit 1),
             (select up.name from admin_units u
              join admin_units up on up.id = coalesce(u.upazila_id, s.upazila_id)
              where u.id = s.union_or_ward_id),
             (select up.name from admin_units up where up.id = s.upazila_id)
           ) area,
           {SHOP_REGION} region,
           1::int return_count,
           rt.qty::int qty,
           (rt.qty * coalesce(p.ptr, 0))::float8 value,
           rt.source_tag
    from returns rt
    join shops s on s.id = rt.shop_id and s.company_id = rt.company_id
    join products p on p.id = rt.product_id and p.company_id = rt.company_id
    left join orders o on o.id = rt.order_id and o.company_id = rt.company_id
    left join users eu on eu.id = rt.entered_by and eu.company_id = rt.company_id
    left join salesmen m on m.id = coalesce(o.salesman_id, eu.salesman_id) and m.company_id = rt.company_id
    left join routes r on r.id = o.route_id and r.company_id = rt.company_id
    left join sr_assignments a on a.salesman_id = m.id and a.day = rt.day and a.company_id = rt.company_id
    left join markets k on k.id = coalesce(r.market_id, a.market_id) and k.company_id = rt.company_id
    where rt.company_id = :cid and rt.day between :date_from and :date_to
"""

_PVS_MEASURES = [
    Column("primary_cartons", "Primary cartons", "number"),
    Column("primary_value", "Primary value", "money"),
    Column("secondary_qty", "Secondary pieces", "number"),
    Column("secondary_value", "Secondary value", "money"),
    Column("gap_value", "Gap value", "money"),
    Column("secondary_pct", "Secondary %", "pct"),
]

_PVS_GROUP_SPEC: dict[PrimarySecondaryGroup, tuple[list[str], list[Column], list[str]]] = {
    "day": (["day"], [Column("day", "Day", "date")], []),
    "week": (["week"], [Column("week", "Week", "date")], []),
    "product": (["product_id", "product", "sku"], [Column("product", "Product"), Column("sku", "Code")], ["product"]),
    "dealer": (["dealer_id", "dealer", "dealer_code"], [Column("dealer", "Dealer"), Column("dealer_code", "Code")], ["dealer"]),
    "overall": ([], [], []),
}

_RETURNS_MEASURES = [
    Column("return_count", "Returns", "number"),
    Column("qty", "Pieces", "number"),
    Column("value", "Value", "money"),
]

_RETURNS_GROUP_SPEC: dict[ReturnsGroup, tuple[list[str], list[Column], list[str]]] = {
    "shop": (["shop_id", "shop", "shop_phone"], [Column("shop", "Shop"), Column("shop_phone", "Mobile")], ["shop"]),
    "product": (["product_id", "product", "sku"], [Column("product", "Product"), Column("sku", "Code")], ["product"]),
    "reason": (["reason"], [Column("reason", "Reason")], ["reason"]),
    "person": (["person_id", "person", "sr_phone"], [Column("person", "Person"), Column("sr_phone", "Mobile")], ["person"]),
    "area": (["area"], [Column("area", "Area")], ["area"]),
    "region": (["region"], [Column("region", "Region")], ["region"]),
    "overall": ([], [], []),
}


def _to_date(v) -> date:
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    return date.fromisoformat(str(v)[:10])


def _week_start_iso(d: date) -> str:
    return (d - timedelta(days=d.weekday())).isoformat()


def _search_with_extra(df: pd.DataFrame, q: str, extra_cols: tuple[str, ...]) -> pd.DataFrame:
    """Reuse report_frame.search (Bangla NFC + mobile normalization) plus report-specific columns."""
    needle = q.strip()
    if not needle or df.empty:
        return df
    hit = pd.Series(False, index=df.index)
    hit.loc[search(df, needle).index] = True
    norm_q = _norm(needle)
    for col in extra_cols:
        if col in df.columns:
            known = df[col].notna()
            hit |= known & df[col].map(lambda v: norm_q in _norm(v)).astype(bool)
    return df[hit]


def secondary_pct(secondary_value: float, primary_value: float) -> float | None:
    """Secondary value as a percentage of primary value; None when primary_value <= 0."""
    if primary_value <= 0:
        return None
    return round(secondary_value / primary_value * 100.0, 1)


def _normalize_pvs_frames(primary_df: pd.DataFrame, secondary_df: pd.DataFrame) -> pd.DataFrame:
    frames: list[pd.DataFrame] = []
    if not primary_df.empty:
        p = primary_df.copy()
        p["secondary_qty"] = 0.0
        p["secondary_value"] = 0.0
        frames.append(p)
    if not secondary_df.empty:
        s = secondary_df.copy()
        s["primary_cartons"] = 0.0
        s["primary_value"] = 0.0
        frames.append(s)
    if not frames:
        return pd.DataFrame()
    df = pd.concat(frames, ignore_index=True)
    days = df["day"].map(_to_date)
    df["day"] = days.map(date.isoformat)
    df["week"] = days.map(_week_start_iso)
    return df


def build_primary_vs_secondary(
    primary_df: pd.DataFrame,
    secondary_df: pd.DataFrame,
    q: str,
    group: PrimarySecondaryGroup,
) -> tuple[list[Column], list[dict]]:
    """Combine primary liftings and secondary deliveries into one grouped comparison table."""
    by, shown, label_cols = _PVS_GROUP_SPEC[group]
    columns = [*shown, *_PVS_MEASURES]
    df = _search_with_extra(_normalize_pvs_frames(primary_df, secondary_df), q, ("dealer_code",))
    if df.empty:
        return columns, []

    out = df.groupby(by or (lambda _: 0), dropna=False, sort=True).agg(
        primary_cartons=("primary_cartons", "sum"),
        primary_value=("primary_value", "sum"),
        secondary_qty=("secondary_qty", "sum"),
        secondary_value=("secondary_value", "sum"),
        source_tag=("source_tag", weakest_tag),
    )
    out = out.reset_index(drop=not by)
    if label_cols:
        out[label_cols] = out[label_cols].astype(object).where(out[label_cols].notna(), NOT_ASSIGNED)

    if group in ("day", "week"):
        out = out.sort_values([group], ascending=[True], kind="stable")
    elif group == "product":
        out = out.sort_values(["primary_value", "secondary_value", "product", "sku"],
                              ascending=[False, False, True, True], kind="stable", na_position="last")
    elif group == "dealer":
        out = out.sort_values(["primary_value", "secondary_value", "dealer", "dealer_code"],
                              ascending=[False, False, True, True], kind="stable", na_position="last")

    out = out.astype(object).where(out.notna(), None)
    rows: list[dict] = []
    for rec in out.to_dict("records"):
        p_val = round(float(rec["primary_value"] or 0.0), 2)
        s_val = round(float(rec["secondary_value"] or 0.0), 2)
        row = {c.key: rec[c.key] for c in shown}
        row.update({
            "primary_cartons": round(float(rec["primary_cartons"] or 0.0), 3),
            "primary_value": p_val,
            "secondary_qty": round(float(rec["secondary_qty"] or 0.0), 2),
            "secondary_value": s_val,
            "gap_value": round(p_val - s_val, 2),
            "secondary_pct": secondary_pct(s_val, p_val),
            "source_tag": rec["source_tag"],
        })
        rows.append(row)
    return columns, rows


def build_returns(df: pd.DataFrame, q: str, group: ReturnsGroup) -> tuple[list[Column], list[dict]]:
    """Aggregate returns by shop, product, reason, person, area, region, or overall."""
    by, shown, label_cols = _RETURNS_GROUP_SPEC[group]
    columns = [*shown, *_RETURNS_MEASURES]
    filtered = _search_with_extra(df, q, ("reason", "person", "area"))
    if filtered.empty:
        return columns, []

    work = filtered.copy()
    if "return_count" not in work.columns:
        work["return_count"] = 1

    out = work.groupby(by or (lambda _: 0), dropna=False, sort=True).agg(
        return_count=("return_count", "sum"),
        qty=("qty", "sum"),
        value=("value", "sum"),
        source_tag=("source_tag", weakest_tag),
    )
    out = out.reset_index(drop=not by)
    if label_cols:
        out[label_cols] = out[label_cols].astype(object).where(out[label_cols].notna(), NOT_ASSIGNED)

    if by:
        tie_cols = [c.key for c in shown]
        out = out.sort_values(["value", "qty", *tie_cols],
                              ascending=[False, False, *([True] * len(tie_cols))],
                              kind="stable", na_position="last")

    out = out.astype(object).where(out.notna(), None)
    rows: list[dict] = []
    for rec in out.to_dict("records"):
        row = {c.key: rec[c.key] for c in shown}
        row.update({
            "return_count": int(rec["return_count"] or 0),
            "qty": int(rec["qty"] or 0),
            "value": round(float(rec["value"] or 0.0), 2),
            "source_tag": rec["source_tag"],
        })
        rows.append(row)
    return columns, rows


def _respond_table(name: str, columns: list[Column], rows: list[dict], query: PrimarySecondaryQuery | ReturnsQuery) -> dict | Response:
    if query.format == "csv":
        filename = f"{name}_{query.group}_{query.date_from}_{query.date_to}.csv"
        return Response(
            to_csv(columns, rows),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    return {
        "date_from": query.date_from,
        "date_to": query.date_to,
        "group": query.group,
        "columns": [{"key": c.key, "label": c.label, "kind": c.kind} for c in columns],
        "rows": rows,
    }


def respond_primary_vs_secondary(
    primary_df: pd.DataFrame, secondary_df: pd.DataFrame, query: PrimarySecondaryQuery,
) -> dict | Response:
    columns, rows = build_primary_vs_secondary(primary_df, secondary_df, query.q, query.group)
    return _respond_table("primary-vs-secondary", columns, rows, query)


def respond_returns(df: pd.DataFrame, query: ReturnsQuery) -> dict | Response:
    columns, rows = build_returns(df, query.q, query.group)
    return _respond_table("returns", columns, rows, query)
