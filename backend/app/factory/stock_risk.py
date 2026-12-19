"""Pure company stock run-out risk & monthly holding cost (A4: FR-STK-05, RPT-03). Zero DB or HTTP."""
from collections import defaultdict
from collections.abc import Mapping, Sequence
from datetime import date, timedelta
from typing import Any

COVER_WINDOW_DAYS = 28
DEFAULT_LEAD_DAYS = 4.0
# Exact same 3 keys as engines/run.py HOLDING_COSTS (no new rate introduced).
HOLDING_COST_KEYS = (
    "finance.sme_loan_rate_pct",
    "inventory.storage_pct_year",
    "inventory.shrinkage_pct_year",
)


def _parse_day(value: date | str) -> date:
    return value if isinstance(value, date) else date.fromisoformat(str(value))


def _zero_safe(value: float) -> float:
    return 0.0 if value == 0 else value


def sum_holding_pct(
    cost_items_by_key: Mapping[str, Mapping[str, Any]],
    fallback_by_key: Mapping[str, Mapping[str, Any]] | None = None,
) -> float:
    """Sum the 3 yearly holding-cost % components from DB cost items with config/costs.yaml fallback."""
    total = 0.0
    for key in HOLDING_COST_KEYS:
        item = cost_items_by_key.get(key) or (fallback_by_key.get(key) if fallback_by_key else None)
        if item is None:
            raise KeyError(f"Missing holding cost item '{key}'.")
        raw = item.get("value")
        if raw is None:
            lo, hi = item.get("value_min"), item.get("value_max")
            if lo is None or hi is None:
                raise ValueError(f"Holding cost item '{key}' has no value or range.")
            raw = (float(lo) + float(hi)) / 2.0
        total += float(raw)
    return _zero_safe(round(total, 2))


def lifted_in_window(
    movements: Sequence[Mapping[str, Any]],
    as_of: date | str,
    window_days: int = COVER_WINDOW_DAYS,
) -> dict[int, float]:
    """Sum lifted ('sold') cartons per product in [as_of - (window_days - 1) days, as_of]."""
    end = _parse_day(as_of)
    start = end - timedelta(days=window_days - 1)
    totals: dict[int, float] = defaultdict(float)
    for mv in movements:
        if mv.get("kind") != "sold":
            continue
        day = _parse_day(mv["day"])
        if start <= day <= end:
            totals[int(mv["product_id"])] += float(mv["qty"])
    return dict(totals)


def days_of_cover(
    closing_cartons: float,
    lifted_28d_cartons: float,
    lead_days: float,
) -> dict[str, Any]:
    """Days current closing stock lasts at the 28-day average daily lifting rate.

    Zero or non-positive lifting in the last 28 days returns cover_status='no_recent_lifting'
    with days_of_cover=None and runout_risk=False (never infinity or ZeroDivisionError).
    """
    lifted = float(lifted_28d_cartons)
    if lifted <= 0:
        return {
            "avg_daily_lifted": 0.0,
            "days_of_cover": None,
            "cover_status": "no_recent_lifting",
            "runout_risk": False,
        }
    avg_daily = lifted / float(COVER_WINDOW_DAYS)
    doc = _zero_safe(round(max(0.0, float(closing_cartons)) / avg_daily, 1))
    runout_risk = doc < float(lead_days)
    return {
        "avg_daily_lifted": _zero_safe(round(avg_daily, 3)),
        "days_of_cover": doc,
        "cover_status": "at_risk" if runout_risk else "ok",
        "runout_risk": runout_risk,
    }


def monthly_holding_cost(
    closing_cartons: float,
    unit_cost: float | None,
    case_size: int | float | None,
    holding_pct_year: float,
) -> float | None:
    """Monthly holding cost (BDT) = max(0, closing) * (unit_cost * case_size) * (holding_pct_year / 100) / 12.

    Returns None whenever unit_cost or positive case_size is missing (never silently 0).
    """
    if unit_cost is None or case_size is None:
        return None
    u_cost = float(unit_cost)
    c_size = float(case_size)
    if c_size <= 0 or u_cost < 0:
        return None
    carton_cost = u_cost * c_size
    cost = round(max(0.0, float(closing_cartons)) * carton_cost * (float(holding_pct_year) / 100.0) / 12.0, 2)
    return _zero_safe(cost)


def enrich_ledger_risk(
    summary_rows: Sequence[Mapping[str, Any]],
    products_by_id: Mapping[int, Mapping[str, Any]],
    lifted_28d_by_product: Mapping[int, float],
    holding_pct_year: float,
    lead_days: float,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Attach run-out risk and monthly holding cost (tagged 'estimated') to ledger summary rows & totals."""
    enriched: list[dict[str, Any]] = []
    at_risk_count = 0
    known_costs: list[float] = []

    for row in summary_rows:
        pid = int(row["product_id"])
        prod = products_by_id.get(pid) or {}
        lifted_28d = float(lifted_28d_by_product.get(pid, 0.0))
        cover = days_of_cover(row["closing"], lifted_28d, lead_days)

        cogs = prod.get("cogs")
        ptr = prod.get("ptr")
        unit_cost = float(cogs) if cogs is not None else (float(ptr) if ptr is not None else None)
        hold = monthly_holding_cost(row["closing"], unit_cost, prod.get("case_size"), holding_pct_year)

        if cover["runout_risk"]:
            at_risk_count += 1
        if hold is not None:
            known_costs.append(hold)

        enriched.append({
            **row,
            **cover,
            "monthly_holding_cost": hold,
            "risk_tag": "estimated",
        })

    if not enriched:
        total_holding: float | None = 0.0
    elif known_costs:
        total_holding = _zero_safe(round(sum(known_costs), 2))
    else:
        total_holding = None

    totals = {
        "at_risk_count": at_risk_count,
        "total_monthly_holding_cost": total_holding,
        "holding_pct_year": _zero_safe(round(float(holding_pct_year), 2)),
        "lead_days": _zero_safe(round(float(lead_days), 1)),
        "risk_tag": "estimated",
    }
    return enriched, totals
