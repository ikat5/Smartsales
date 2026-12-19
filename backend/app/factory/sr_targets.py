"""SR x product monthly targets and achievement report (FR-TGT-01, A7). Pure module: no DB or HTTP."""
from __future__ import annotations

import re
from datetime import date

import pandas as pd
from fastapi import Response

from app.report_frame import Column, Group, Report, ReportQuery, build, to_csv

_MONTH_RE = re.compile(r"^(\d{4})-(\d{2})(?:-(\d{2}))?$")

BASE_REPORT = Report(
    name="sr-targets",
    keys=[Column("product", "Product")],
    measures=[
        Column("target_qty", "Target", "number"),
        Column("ordered_qty", "Ordered", "number"),
        Column("delivered_qty", "Delivered", "number"),
    ],
)

OUT_MEASURES = [
    Column("target_qty", "Target", "number"),
    Column("ordered_qty", "Ordered", "number"),
    Column("ordered_pct", "Ordered %", "pct"),
    Column("delivered_qty", "Delivered", "number"),
    Column("delivered_pct", "Delivered %", "pct"),
]


def parse_month(raw: str | date) -> date:
    """Normalise YYYY-MM, YYYY-MM-DD, or date to the first day of its month."""
    if isinstance(raw, date):
        return date(raw.year, raw.month, 1)
    s = (raw or "").strip()
    m = _MONTH_RE.fullmatch(s)
    if not m:
        raise ValueError("Month must be in YYYY-MM or YYYY-MM-DD form.")
    y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3) or 1)
    date(y, mo, d)  # validates month (1..12) and day
    return date(y, mo, 1)


def achievement_pct(actual: float, target: float) -> float | None:
    """Percentage achieved (0..100+); returns None when target <= 0 instead of dividing by zero."""
    if target is None or target <= 0:
        return None
    return round(float(actual or 0) / float(target) * 100.0, 1)


def build_achievement_report(df: pd.DataFrame, q: str, group: Group) -> tuple[list[Column], list[dict]]:
    """Aggregate targets/ordered/delivered via report_frame, then compute achievement % on the totals."""
    base_cols, rows = build(BASE_REPORT, df, q, group)
    prefix = [c for c in base_cols if c.key not in ("target_qty", "ordered_qty", "delivered_qty")]
    columns = [*prefix, *OUT_MEASURES]
    enriched = []
    for r in rows:
        t = float(r.get("target_qty") or 0)
        o = float(r.get("ordered_qty") or 0)
        d = float(r.get("delivered_qty") or 0)
        enriched.append({
            **r,
            "target_qty": t,
            "ordered_qty": o,
            "ordered_pct": achievement_pct(o, t),
            "delivered_qty": d,
            "delivered_pct": achievement_pct(d, t),
        })
    return columns, enriched


def respond_achievement(df: pd.DataFrame, query: ReportQuery) -> dict | Response:
    columns, rows = build_achievement_report(df, query.q, query.group)
    if query.format == "csv":
        name = f"{BASE_REPORT.name}_{query.group}_{query.date_from}_{query.date_to}.csv"
        return Response(
            to_csv(columns, rows),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{name}"'},
        )
    return {
        "date_from": query.date_from,
        "date_to": query.date_to,
        "group": query.group,
        "columns": [{"key": c.key, "label": c.label, "kind": c.kind} for c in columns],
        "rows": rows,
    }
