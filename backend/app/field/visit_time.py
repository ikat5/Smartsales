"""Visit time against the planned time, as pure functions (lane C, ticket C6)."""
from datetime import datetime


def visit_minutes(arrived: datetime, left: datetime) -> float:
    if left < arrived:
        raise ValueError("A visit cannot end before it starts.")
    return (left - arrived).total_seconds() / 60


def classify_visit(minutes: float, planned: float, tolerance: float) -> str | None:
    """'short' below planned - tolerance, 'long' above planned + tolerance, else None (the limits themselves are fine)."""
    if planned <= 0 or tolerance < 0:
        raise ValueError("The planned visit time must be more than 0 and the tolerance not negative.")
    if minutes < 0:
        raise ValueError("Visit minutes cannot be negative.")
    if minutes < planned - tolerance:
        return "short"
    return "long" if minutes > planned + tolerance else None


def visit_settings(profile: dict | None, defaults: tuple[float, float]) -> tuple[float, float]:
    """(planned, tolerance): the company's own `planned_visit_min` / `visit_tolerance_min` over the config defaults."""
    planned, tolerance = defaults
    for key, ok in (("planned_visit_min", lambda v: v > 0), ("visit_tolerance_min", lambda v: v >= 0)):
        if profile and key in profile:
            v = profile[key]
            if isinstance(v, bool) or not isinstance(v, (int, float)) or not ok(v):
                raise ValueError(f"{key} must be a number {'above 0' if key == 'planned_visit_min' else 'of 0 or more'}, not {v!r}.")
    own = profile or {}
    return own.get("planned_visit_min", planned), own.get("visit_tolerance_min", tolerance)
