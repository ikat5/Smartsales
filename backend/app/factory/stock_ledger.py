"""Pure company stock ledger engine (A3: FR-STK-01..04, RPT-03). Zero DB or HTTP."""
from collections import defaultdict
from collections.abc import Mapping, Sequence
from datetime import date, timedelta
from typing import Any
import unicodedata

from app.report_frame import Column, to_csv, weakest_tag

MOVEMENT_KINDS = frozenset({"opening", "produced", "sold", "returned", "damaged", "count"})

LEDGER_COLUMNS = [
    Column("sku", "SKU"),
    Column("product", "Product"),
    Column("opening", "Opening (ctn)", "number"),
    Column("produced", "Produced (ctn)", "number"),
    Column("delivered", "Delivered (ctn)", "number"),
    Column("damaged", "Damaged (ctn)", "number"),
    Column("returned", "Returned (ctn)", "number"),
    Column("closing", "Closing (ctn)", "number"),
    Column("delivery_rate_pct", "Delivery rate (%)", "pct"),
    Column("days_of_cover_csv", "Days of cover"),
    Column("runout_risk_csv", "Run-out risk"),
    Column("monthly_holding_cost_csv", "Holding cost / mo (BDT)", "money"),
]


def _round_ctn(value: float) -> float:
    r = round(float(value), 3)
    return 0.0 if r == 0 else r


def _parse_day(value: date | str) -> date:
    return value if isinstance(value, date) else date.fromisoformat(str(value))


def _norm(text: str) -> str:
    return unicodedata.normalize("NFC", str(text)).casefold()


def delivery_rate_pct(delivered: float, produced: float) -> float | None:
    """Delivered cartons / produced cartons as a percentage, or None when nothing was produced."""
    if produced <= 0:
        return None
    return round(float(delivered) / float(produced) * 100.0, 1)


def _valid_case_size(raw: Any) -> float | None:
    if raw is None:
        return None
    val = float(raw)
    return val if val > 0 else None


def _aggregate_day(items: Sequence[tuple[str, float, str]]) -> tuple[float, float, float, float, float, float | None, list[str]]:
    opening_adj = produced = sold = damaged = returned_pcs = 0.0
    last_count: float | None = None
    tags: list[str] = []
    for kind, qty, tag in items:
        tags.append(tag)
        if kind == "opening":
            opening_adj += qty
        elif kind == "produced":
            produced += qty
        elif kind == "sold":
            sold += qty
        elif kind == "damaged":
            damaged += qty
        elif kind == "returned":
            returned_pcs += qty
        elif kind == "count":
            last_count = qty
    return opening_adj, produced, sold, damaged, returned_pcs, last_count, tags


def compute_ledger(
    products: Sequence[Mapping[str, Any]],
    movements: Sequence[Mapping[str, Any]],
    date_from: date | str,
    date_to: date | str,
    *,
    q: str = "",
) -> dict[str, Any]:
    """Compute per-product daily and period-summary stock ledger in cartons (derived, never stored).

    Formula per day: closing = opening + produced + returned - sold - damaged.
    A 'count' adjustment on day d resets closing to the counted value.
    Returns arrive in pieces and convert via products.case_size; missing/non-positive case_size
    with non-zero returns is reported in `warnings` and marks `returned` as None (never silent 0).
    """
    start = _parse_day(date_from)
    end = _parse_day(date_to)
    empty_totals = {
        "opening": 0.0,
        "produced": 0.0,
        "delivered": 0.0,
        "damaged": 0.0,
        "returned": 0.0,
        "closing": 0.0,
        "delivery_rate_pct": None,
        "source_tag": "real",
    }
    if end < start:
        return {"daily": [], "summary": [], "totals": empty_totals, "warnings": []}

    needle = _norm(q.strip()) if q and q.strip() else ""
    selected = [
        p for p in products
        if not needle or needle in _norm(p["name"]) or needle in _norm(p["sku"])
    ]
    selected.sort(key=lambda p: (str(p["name"]).casefold(), str(p["sku"]).casefold(), int(p["id"])))
    product_ids = {int(p["id"]) for p in selected}

    by_prod_day: dict[int, dict[date, list[tuple[str, float, str]]]] = defaultdict(lambda: defaultdict(list))
    for mv in movements:
        pid = int(mv["product_id"])
        if pid not in product_ids:
            continue
        kind = str(mv["kind"])
        if kind not in MOVEMENT_KINDS:
            raise ValueError(f"Unknown stock movement kind '{kind}'.")
        day = _parse_day(mv["day"])
        if day > end:
            continue
        qty = float(mv["qty"])
        tag = str(mv.get("source_tag") or "real")
        by_prod_day[pid][day].append((kind, qty, tag))

    daily_rows: list[dict[str, Any]] = []
    summary_rows: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []

    span_days = (end - start).days + 1
    window_days = [start + timedelta(days=i) for i in range(span_days)]

    for p in selected:
        pid = int(p["id"])
        sku = str(p["sku"])
        name = str(p["name"])
        case_size = _valid_case_size(p.get("case_size"))
        prod_tag = str(p.get("source_tag") or "real")
        day_map = by_prod_day.get(pid, {})

        running = 0.0
        prior_tags: list[str] = []
        unconvertible_pcs = 0.0

        # Roll forward all movements strictly before `start` so opening(start) is exact.
        for d in sorted(d for d in day_map if d < start):
            open_adj, prod, sold, dmg, ret_pcs, last_cnt, tags = _aggregate_day(day_map[d])
            prior_tags.extend(tags)
            ret_ctn = 0.0
            if ret_pcs != 0:
                if case_size is not None:
                    ret_ctn = ret_pcs / case_size
                else:
                    unconvertible_pcs += ret_pcs
            day_open = running + open_adj
            running = last_cnt if last_cnt is not None else (day_open + prod + ret_ctn - sold - dmg)

        window_prior_closing = running
        window_open_adj = 0.0
        sum_produced = 0.0
        sum_sold = 0.0
        sum_damaged = 0.0
        sum_returned = 0.0
        window_tags: list[str] = []
        has_window_movement = False
        prod_daily: list[dict[str, Any]] = []

        for d in window_days:
            items = day_map.get(d)
            if items:
                has_window_movement = True
                open_adj, prod, sold, dmg, ret_pcs, last_cnt, tags = _aggregate_day(items)
            else:
                open_adj = prod = sold = dmg = ret_pcs = 0.0
                last_cnt = None
                tags = []

            window_open_adj += open_adj
            day_open = running + open_adj
            day_returned: float | None = 0.0
            if ret_pcs != 0:
                if case_size is not None:
                    day_returned = ret_pcs / case_size
                    sum_returned += day_returned
                else:
                    day_returned = None
                    unconvertible_pcs += ret_pcs

            if last_cnt is not None:
                day_close = last_cnt
                count_reset = True
            else:
                day_close = day_open + prod + (day_returned or 0.0) - sold - dmg
                count_reset = False

            running = day_close
            sum_produced += prod
            sum_sold += sold
            sum_damaged += dmg
            window_tags.extend(tags)
            day_tag = weakest_tag([prod_tag, *prior_tags, *tags]) if (prior_tags or tags) else prod_tag

            prod_daily.append({
                "day": d.isoformat(),
                "product_id": pid,
                "sku": sku,
                "product": name,
                "opening": _round_ctn(day_open),
                "produced": _round_ctn(prod),
                "sold": _round_ctn(sold),
                "damaged": _round_ctn(dmg),
                "returned": None if day_returned is None else _round_ctn(day_returned),
                "closing": _round_ctn(day_close),
                "count_reset": count_reset,
                "source_tag": day_tag,
            })

        if has_window_movement or window_prior_closing != 0 or running != 0:
            daily_rows.extend(prod_daily)

        if unconvertible_pcs > 0:
            warnings.append({
                "product_id": pid,
                "sku": sku,
                "name": name,
                "returned_pieces": _round_ctn(unconvertible_pcs),
                "message": "Missing case_size: cannot convert returned pieces to cartons",
            })

        summary_tag = weakest_tag([prod_tag, *prior_tags, *window_tags])
        summary_rows.append({
            "product_id": pid,
            "sku": sku,
            "product": name,
            "opening": _round_ctn(window_prior_closing + window_open_adj),
            "produced": _round_ctn(sum_produced),
            "delivered": _round_ctn(sum_sold),
            "damaged": _round_ctn(sum_damaged),
            "returned": None if unconvertible_pcs > 0 else _round_ctn(sum_returned),
            "closing": _round_ctn(running),
            "delivery_rate_pct": delivery_rate_pct(sum_sold, sum_produced),
            "source_tag": summary_tag,
        })

    tot_open = sum(r["opening"] for r in summary_rows)
    tot_prod = sum(r["produced"] for r in summary_rows)
    tot_deliv = sum(r["delivered"] for r in summary_rows)
    tot_dmg = sum(r["damaged"] for r in summary_rows)
    tot_ret = sum(r["returned"] for r in summary_rows if r["returned"] is not None)
    tot_close = sum(r["closing"] for r in summary_rows)
    tot_tag = weakest_tag([r["source_tag"] for r in summary_rows]) if summary_rows else "real"

    totals = {
        "opening": _round_ctn(tot_open),
        "produced": _round_ctn(tot_prod),
        "delivered": _round_ctn(tot_deliv),
        "damaged": _round_ctn(tot_dmg),
        "returned": _round_ctn(tot_ret),
        "closing": _round_ctn(tot_close),
        "delivery_rate_pct": delivery_rate_pct(tot_deliv, tot_prod),
        "source_tag": tot_tag,
    }
    return {"daily": daily_rows, "summary": summary_rows, "totals": totals, "warnings": warnings}


def _csv_row(row: Mapping[str, Any]) -> dict[str, Any]:
    out = dict(row)
    if "cover_status" not in out and "days_of_cover" not in out:
        out["days_of_cover_csv"] = ""
        out["runout_risk_csv"] = ""
    else:
        out["days_of_cover_csv"] = (
            "No recent lifting"
            if out.get("cover_status") == "no_recent_lifting"
            else ("" if out.get("days_of_cover") is None else out["days_of_cover"])
        )
        out["runout_risk_csv"] = "Yes" if out.get("runout_risk") else "No"
    hold = out.get("monthly_holding_cost")
    out["monthly_holding_cost_csv"] = "" if hold is None else hold
    return out


def ledger_to_csv(summary_rows: Sequence[Mapping[str, Any]]) -> str:
    """Export the ledger summary as UTF-8 BOM CSV with formula-injection protection."""
    return to_csv(LEDGER_COLUMNS, [_csv_row(r) for r in summary_rows])
