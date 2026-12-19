"""One frame for every ERP report (SRS section 4): date range, search, grouping, table and CSV.

A lane writes one SQL query that returns detail rows, and a Report that names its columns; the frame does the rest:

    FAILED = Report("failed-pushes", keys=[Column("product", "Product")],
                    measures=[Column("qty", "Pieces", "number"), Column("shop_id", "Shops", "number", agg="nunique")])

    @router.get("/failed-pushes")
    def failed_pushes(q: ReportQuery = Depends(report_query), c: CompanyCtx = Depends(management)):
        with get_engine().connect() as conn:
            return respond(FAILED, fetch(conn, SQL, c.id, q), q)

Detail rows use these names where they apply: sr_id, sr, sr_phone (person); market_id, market (area); region (the
district of the shop's admin unit, see SHOP_REGION); product, sku, shop, shop_phone, route, dealer (searched only);
source_tag.
"""
import csv
import io
import re
import unicodedata
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Literal

import pandas as pd
from fastapi import Depends, Query, Response
from sqlalchemy import text

from app.clock import today

DEFAULT_DAYS = 7
NOT_ASSIGNED = "Not assigned"
SEARCHED = ("sr", "sr_phone", "market", "region", "product", "sku", "shop", "shop_phone", "route", "dealer")
# SQL: region of the shop with alias `s`
SHOP_REGION = """(select d.name from admin_units u join admin_units d on d.id = u.district_id
                  where u.id = s.union_or_ward_id)"""


def market_region(market_id: str, company_id: str) -> str:
    """SQL: region of a market, for rows without a shop: the district where most shops of its routes are."""
    return f"""(select mode() within group (order by d.name) from routes r
                  join route_shops rs on rs.route_id = r.id join shops s on s.id = rs.shop_id
                  join admin_units u on u.id = s.union_or_ward_id join admin_units d on d.id = u.district_id
                  where r.market_id = {market_id} and r.company_id = {company_id})"""


TAG_ORDER = ("quote_needed", "simulated", "estimated", "benchmark")  # the weakest tag wins, as in frontend lib/tags.ts

Group = Literal["person", "area", "region", "overall"]


@dataclass(frozen=True)
class Column:
    key: str
    label: str
    kind: Literal["text", "number", "money", "pct", "date"] = "text"
    agg: str = "sum"  # pandas aggregation of a measure: sum, mean, max, count, nunique


@dataclass(frozen=True)
class Report:
    name: str  # file name of the CSV
    keys: list[Column] = field(default_factory=list)  # what one row is about, next to the group (product, day, ...)
    measures: list[Column] = field(default_factory=list)
    top: str | None = None  # a measure: highest first inside each group, ties in the order of the keys


# group -> (columns that identify it, columns shown). Two SRs with the same name stay two rows.
GROUPS: dict[str, tuple[list[str], list[Column]]] = {
    "person": (["sr_id", "sr", "sr_phone"], [Column("sr", "SR"), Column("sr_phone", "Mobile")]),
    "area": (["market_id", "market"], [Column("market", "Market")]),
    "region": (["region"], [Column("region", "Region")]),
    "overall": ([], []),
}


@dataclass(frozen=True)
class ReportQuery:
    date_from: date
    date_to: date
    q: str
    group: Group
    format: Literal["json", "csv"]


def report_defaults(days: int = DEFAULT_DAYS, group: Group = "overall"):
    """The query dependency of a report. Without dates it covers the last `days` days, today included.

    A range that ends before it starts is empty, not an error."""
    default_group = group

    def query(date_from: date | None = None, date_to: date | None = None, q: str = Query("", max_length=100),
              group: Group = default_group, format: Literal["json", "csv"] = "json",
              now: date = Depends(today)) -> ReportQuery:
        end = date_to or (max(now, date_from) if date_from else now)
        return ReportQuery(date_from or end - timedelta(days=days - 1), end, q, group, format)

    return query


report_query = report_defaults()


def fetch(conn, sql: str, company_id, query: ReportQuery) -> pd.DataFrame:
    """Detail rows. The SQL must filter by :cid and by day between :date_from and :date_to."""
    if ":cid" not in sql or ":date_from" not in sql or ":date_to" not in sql:
        raise ValueError("a report query must filter by :cid, :date_from and :date_to")
    return pd.read_sql(text(sql), conn, params=dict(cid=company_id, date_from=query.date_from, date_to=query.date_to))


def _norm(s) -> str:
    return unicodedata.normalize("NFC", str(s)).casefold()  # NFC: the same Bangla letter can be typed in two ways


def _digits(s) -> str:
    d = re.sub(r"\D", "", str(s))
    return d[2:] if d.startswith("880") else d  # +8801712... and 01712... are the same number


def search(df: pd.DataFrame, q: str) -> pd.DataFrame:
    """Rows where a name, mobile number or product contains `q`, in any letter case."""
    q = q.strip()
    if not q or df.empty:
        return df
    hit = pd.Series(False, index=df.index)
    is_number = re.fullmatch(r"\+?[\d\s-]+", q) and _digits(q)
    for c in (c for c in SEARCHED if c in df.columns):
        known = df[c].notna()
        hit |= known & df[c].map(lambda v: _norm(q) in _norm(v)).astype(bool)
        if is_number and c.endswith("phone"):
            hit |= known & df[c].map(lambda v: _digits(q) in _digits(v)).astype(bool)
    return df[hit]


def weakest_tag(tags) -> str:
    tags = set(tags)
    return next((t for t in TAG_ORDER if t in tags), "real")


def build(report: Report, df: pd.DataFrame, q: str, group: Group) -> tuple[list[Column], list[dict]]:
    """The table: shown columns and one row per group and key, each with the weakest source tag of its detail rows."""
    by, shown = GROUPS[group]
    keys = [k for k in report.keys if k.key not in by]  # a report by market, grouped by market, shows it once
    columns = [*shown, *keys, *report.measures]
    df = search(df, q)
    if df.empty:
        return columns, []
    group_by, by = by, [*by, *(k.key for k in keys)]
    missing = [c for c in [*by, *(m.key for m in report.measures), "source_tag"] if c not in df.columns]
    if missing:
        raise ValueError(f"report '{report.name}' needs the columns {', '.join(missing)} to group by {group}")
    aggs = {m.key: (m.key, m.agg) for m in report.measures} | {"source_tag": ("source_tag", weakest_tag)}
    out = df.groupby(by or (lambda _: 0), dropna=False, sort=True).agg(**aggs)
    out = out.reset_index(drop=not by)
    if report.top:
        out = out.sort_values([*group_by, report.top], ascending=[True] * len(group_by) + [False], kind="stable")
    names = [c.key for c in shown if c.key != "sr_phone"]
    out[names] = out[names].astype(object).where(out[names].notna(), NOT_ASSIGNED)
    out = out.astype(object).where(out.notna(), None)
    return columns, out[[c.key for c in columns] + ["source_tag"]].to_dict("records")


def _csv_cell(v):
    # A cell that starts like a formula would run in Excel; names come from uploads. Numbers and mobiles stay as they are.
    if isinstance(v, str) and v[:1] in ("=", "+", "-", "@", "\t", "\r") and not re.fullmatch(r"\+?[\d\s-]+", v):
        return "'" + v
    return v


def to_csv(columns: list[Column], rows: list[dict]) -> str:
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\n")
    w.writerow([*(c.label for c in columns), "Source"])
    w.writerows([*(_csv_cell(r[c.key]) for c in columns), r["source_tag"]] for r in rows)
    return "\ufeff" + out.getvalue()  # the mark makes Excel read Bangla as UTF-8


def respond(report: Report, df: pd.DataFrame, query: ReportQuery) -> dict | Response:
    columns, rows = build(report, df, query.q, query.group)
    if query.format == "csv":
        name = f"{report.name}_{query.group}_{query.date_from}_{query.date_to}.csv"
        return Response(to_csv(columns, rows), media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": f'attachment; filename="{name}"'})
    return {"date_from": query.date_from, "date_to": query.date_to, "group": query.group,
            "columns": [{"key": c.key, "label": c.label, "kind": c.kind} for c in columns], "rows": rows}
