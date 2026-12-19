"""Pure raw-material consumption and wastage report logic (A2: FR-PRD-04, FR-PRD-08, FR-PRD-09; RPT-01, RPT-02)."""
from __future__ import annotations

import unicodedata
from collections.abc import Mapping, Sequence
from datetime import date
from typing import Literal

from app.report_frame import Column, to_csv, weakest_tag

TrendDirection = Literal["rising", "falling", "flat"]

SLOPE_EPS = 0.05

CONSUMPTION_COLUMNS: list[Column] = [
    Column("day", "Day", "date"),
    Column("code", "Code", "text"),
    Column("name", "Raw material", "text"),
    Column("unit", "Unit", "text"),
    Column("kg", "Consumed (kg)", "number"),
]

WASTAGE_COLUMNS: list[Column] = [
    Column("day", "Day", "date"),
    Column("input_kg", "Input (kg)", "number"),
    Column("output_kg", "Output (kg)", "number"),
    Column("wastage_kg", "Wastage (kg)", "number"),
    Column("wastage_pct", "Wastage (%)", "pct"),
    Column("status", "Status", "text"),
]


def _norm(value: object) -> str:
    return unicodedata.normalize("NFC", str(value)).casefold()


def _day_iso(value: object) -> str:
    if isinstance(value, date):
        return value.isoformat()
    return str(value)[:10]


def resolve_wastage_threshold(
    profile: Mapping[str, object] | None,
    default_value: float,
    default_tag: str = "estimated",
) -> tuple[float, str]:
    """Use company profile override if positive number; otherwise fall back to config/erp.yaml."""
    if profile and "wastage_threshold_pct" in profile:
        raw = profile["wastage_threshold_pct"]
        if isinstance(raw, (int, float)) and not isinstance(raw, bool) and float(raw) > 0:
            return round(float(raw), 2), "real"
    return round(float(default_value), 2), default_tag


def day_wastage(input_kg: float, output_kg: float, threshold_pct: float = 15.0) -> dict[str, object]:
    """Compute one production day's wastage, data-error flag, and high-wastage flag.

    - input == 0 and output == 0 -> wastage_pct is None (no division by zero), high_wastage = False.
    - output > input -> data_error = True, wastage_kg = None, wastage_pct = None (never negative wastage).
    - high_wastage is strictly greater than threshold_pct (15.0 -> False, 15.1 -> True).
    """
    in_val = round(float(input_kg), 3)
    out_val = round(float(output_kg), 3)
    thresh = float(threshold_pct)
    if in_val < 0 or out_val < 0:
        raise ValueError("input_kg and output_kg cannot be negative.")
    if thresh < 0:
        raise ValueError("threshold_pct cannot be negative.")

    if out_val > in_val:
        return {
            "input_kg": in_val,
            "output_kg": out_val,
            "wastage_kg": None,
            "wastage_pct": None,
            "high_wastage": False,
            "data_error": True,
        }

    if in_val == 0.0:
        return {
            "input_kg": 0.0,
            "output_kg": 0.0,
            "wastage_kg": 0.0,
            "wastage_pct": None,
            "high_wastage": False,
            "data_error": False,
        }

    wastage_kg = round(in_val - out_val, 3)
    wastage_pct = round((wastage_kg / in_val) * 100.0, 2)
    return {
        "input_kg": in_val,
        "output_kg": out_val,
        "wastage_kg": wastage_kg,
        "wastage_pct": wastage_pct,
        "high_wastage": wastage_pct > thresh,
        "data_error": False,
    }


def trend_direction(pcts: Sequence[float | None]) -> TrendDirection:
    """Classify chronological wastage % trend via OLS slope over index 0..n-1."""
    valid = [float(p) for p in pcts if p is not None]
    n = len(valid)
    if n < 2:
        return "flat"
    x_mean = (n - 1) / 2.0
    y_mean = sum(valid) / n
    numerator = sum((i - x_mean) * (y - y_mean) for i, y in enumerate(valid))
    denominator = sum((i - x_mean) ** 2 for i in range(n))
    slope = numerator / denominator
    if slope > SLOPE_EPS:
        return "rising"
    if slope < -SLOPE_EPS:
        return "falling"
    return "flat"


def build_consumption_report(rows: Sequence[Mapping[str, object]], q: str = "") -> dict[str, object]:
    """Build RPT-01 daily raw-material consumption rows, per-material totals, and daily totals."""
    needle = _norm(q.strip()) if q and q.strip() else ""
    items: list[dict[str, object]] = []
    for r in rows:
        day_str = _day_iso(r["day"])
        code = str(r["code"]) if r.get("code") is not None else None
        name = str(r["name"])
        unit = str(r.get("unit") or "kg")
        if needle and not (
            needle in _norm(name)
            or (code is not None and needle in _norm(code))
            or needle in _norm(day_str)
        ):
            continue
        items.append({
            "day": day_str,
            "raw_material_id": int(r["raw_material_id"]),
            "code": code,
            "name": name,
            "unit": unit,
            "kg": round(float(r["kg"]), 3),
            "source_tag": str(r["source_tag"]),
        })

    items.sort(key=lambda x: (str(x["day"]), str(x["name"]).casefold(), int(x["raw_material_id"])))

    mat_agg: dict[int, dict[str, object]] = {}
    day_agg: dict[str, dict[str, object]] = {}
    for item in items:
        rm_id = int(item["raw_material_id"])
        kg = float(item["kg"])
        tag = str(item["source_tag"])
        day_str = str(item["day"])

        if rm_id not in mat_agg:
            mat_agg[rm_id] = {
                "raw_material_id": rm_id,
                "code": item["code"],
                "name": item["name"],
                "unit": item["unit"],
                "total_kg": 0.0,
                "_days": set(),
                "_tags": [],
            }
        mat_agg[rm_id]["total_kg"] = round(float(mat_agg[rm_id]["total_kg"]) + kg, 3)
        mat_agg[rm_id]["_days"].add(day_str)
        mat_agg[rm_id]["_tags"].append(tag)

        if day_str not in day_agg:
            day_agg[day_str] = {"day": day_str, "total_kg": 0.0, "_mats": set(), "_tags": []}
        day_agg[day_str]["total_kg"] = round(float(day_agg[day_str]["total_kg"]) + kg, 3)
        day_agg[day_str]["_mats"].add(rm_id)
        day_agg[day_str]["_tags"].append(tag)

    by_material = [
        {
            "raw_material_id": m["raw_material_id"],
            "code": m["code"],
            "name": m["name"],
            "unit": m["unit"],
            "total_kg": m["total_kg"],
            "days": len(m["_days"]),
            "source_tag": weakest_tag(m["_tags"]),
        }
        for m in mat_agg.values()
    ]
    by_material.sort(key=lambda m: (-float(m["total_kg"]), str(m["name"]).casefold(), int(m["raw_material_id"])))

    daily_totals = [
        {
            "day": d["day"],
            "total_kg": d["total_kg"],
            "materials_count": len(d["_mats"]),
            "source_tag": weakest_tag(d["_tags"]),
        }
        for d in sorted(day_agg.values(), key=lambda x: str(x["day"]))
    ]

    total_kg = round(sum(float(x["kg"]) for x in items), 3)
    overall_tag = weakest_tag([str(x["source_tag"]) for x in items]) if items else "real"
    return {
        "rows": items,
        "by_material": by_material,
        "daily_totals": daily_totals,
        "total_kg": total_kg,
        "materials_count": len(by_material),
        "days_count": len(daily_totals),
        "source_tag": overall_tag,
    }


def consumption_to_csv(report: Mapping[str, object]) -> str:
    """Serialize an RPT-01 consumption report to Excel-safe UTF-8 CSV."""
    rows = [
        {
            "day": r["day"],
            "code": r.get("code") or "",
            "name": r["name"],
            "unit": r["unit"],
            "kg": r["kg"],
            "source_tag": r["source_tag"],
        }
        for r in report.get("rows", [])
    ]
    return to_csv(CONSUMPTION_COLUMNS, rows)


def _wastage_status_label(row: Mapping[str, object]) -> str:
    if row["data_error"]:
        return "Data error"
    if row["high_wastage"]:
        return "High wastage"
    return "OK"


def build_wastage_report(
    rows: Sequence[Mapping[str, object]],
    threshold_pct: float = 15.0,
    q: str = "",
    *,
    threshold_tag: str = "estimated",
) -> dict[str, object]:
    """Build RPT-02 daily wastage rows, trend direction, and threshold flags."""
    needle = _norm(q.strip()) if q and q.strip() else ""
    ordered = sorted(rows, key=lambda r: _day_iso(r["day"]))

    items: list[dict[str, object]] = []
    for r in ordered:
        day_str = _day_iso(r["day"])
        w = day_wastage(float(r["input_kg"]), float(r["output_kg"]), threshold_pct)
        note = r.get("note")
        entry: dict[str, object] = {
            "day": day_str,
            **w,
            "manpower": r.get("manpower"),
            "note": note,
            "source_tag": str(r["source_tag"]),
        }
        status = _wastage_status_label(entry)
        if needle and not (
            needle in _norm(day_str)
            or (note is not None and needle in _norm(note))
            or needle in _norm(status)
        ):
            continue
        items.append(entry)

    trend = trend_direction([r["wastage_pct"] for r in items])
    high_days = sum(1 for r in items if r["high_wastage"])
    error_days = sum(1 for r in items if r["data_error"])
    total_in = round(sum(float(r["input_kg"]) for r in items), 3)
    total_out = round(sum(float(r["output_kg"]) for r in items), 3)
    valid_wastage = [float(r["wastage_kg"]) for r in items if not r["data_error"] and r["wastage_kg"] is not None]
    total_wastage = round(sum(valid_wastage), 3)
    valid_pcts = [float(r["wastage_pct"]) for r in items if not r["data_error"] and r["wastage_pct"] is not None]
    avg_pct = round(sum(valid_pcts) / len(valid_pcts), 2) if valid_pcts else None
    overall_tag = weakest_tag([str(r["source_tag"]) for r in items]) if items else "real"

    return {
        "rows": items,
        "trend": trend,
        "threshold_pct": round(float(threshold_pct), 2),
        "threshold_tag": threshold_tag,
        "high_wastage_days": high_days,
        "data_error_days": error_days,
        "total_input_kg": total_in,
        "total_output_kg": total_out,
        "total_wastage_kg": total_wastage,
        "avg_wastage_pct": avg_pct,
        "source_tag": overall_tag,
    }


def wastage_to_csv(report: Mapping[str, object]) -> str:
    """Serialize an RPT-02 wastage report to Excel-safe UTF-8 CSV."""
    rows = [
        {
            "day": r["day"],
            "input_kg": r["input_kg"],
            "output_kg": r["output_kg"],
            "wastage_kg": "" if r["wastage_kg"] is None else r["wastage_kg"],
            "wastage_pct": "" if r["wastage_pct"] is None else r["wastage_pct"],
            "status": _wastage_status_label(r),
            "source_tag": r["source_tag"],
        }
        for r in report.get("rows", [])
    ]
    return to_csv(WASTAGE_COLUMNS, rows)
