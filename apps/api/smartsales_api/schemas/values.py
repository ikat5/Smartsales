"""Business numbers: every value travels with its unit, number type, period and source label."""

import calendar
from datetime import date, timedelta
from typing import Literal

from smartsales_api.schemas.common import Schema

SourceLabel = Literal["PUBLIC_DATASET", "PUBLIC_BENCHMARK", "SYNTHETIC", "ASSUMPTION", "PARTNER"]
NumberType = Literal[
    "historical_target", "actual_sales", "forecast_demand", "approved_target",
    "feasible_production", "metric", "parameter",
]  # fmt: skip
Grain = Literal["day", "week", "month", "snapshot"]


class Period(Schema):
    start: date
    end: date
    grain: Grain


class Source(Schema):
    label: SourceLabel
    ref: str  # model version, pipeline or parameter that produced the number


class Range(Schema):
    p10: float
    p50: float
    p90: float


class Measured(Schema):
    value: float
    unit: str
    type: NumberType
    period: Period
    source: Source
    range: Range | None = None


def month(day: date) -> Period:
    first = day.replace(day=1)
    last = first.replace(day=calendar.monthrange(first.year, first.month)[1])
    return Period(start=first, end=last, grain="month")


def week(start: date) -> Period:
    return Period(start=start, end=start + timedelta(days=6), grain="week")


def snapshot(day: date | None = None) -> Period:
    day = day or date.today()
    return Period(start=day, end=day, grain="snapshot")


def label_of(text: str | None) -> SourceLabel:
    """A stored label, defaulting to SYNTHETIC (never a stronger claim than the data allows)."""
    allowed = ("PUBLIC_DATASET", "PUBLIC_BENCHMARK", "SYNTHETIC", "ASSUMPTION", "PARTNER")
    return text if text in allowed else "SYNTHETIC"  # type: ignore[return-value]


def measured(
    value: float,
    unit: str,
    kind: NumberType,
    period: Period,
    label: str | None,
    ref: str,
    spread: Range | None = None,
) -> Measured:
    return Measured(
        value=float(value), unit=unit, type=kind, period=period,
        source=Source(label=label_of(label), ref=ref), range=spread,
    )  # fmt: skip
