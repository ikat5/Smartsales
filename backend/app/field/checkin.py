"""Start-point check-in as a pure function (lane C, ticket C2). The caller passes the server's clock, never the phone's."""
import math
from dataclasses import dataclass
from datetime import datetime, time, timedelta, timezone

from engines.roads import haversine_km

BD = timezone(timedelta(hours=6))  # shortcut: Bangladesh has no daylight saving; switch to zoneinfo if that changes


def _check(p) -> None:
    lon, lat = p
    if not (all(isinstance(v, (int, float)) and math.isfinite(v) for v in p) and -180 <= lon <= 180 and -90 <= lat <= 90):
        raise ValueError(f"Bad coordinate {p}: longitude must be -180..180 and latitude -90..90.")


def distance_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Metres between two (lon, lat) points."""
    return float(haversine_km(a[0], a[1], b[0], b[1])) * 1000


@dataclass(frozen=True)
class CheckIn:
    inside: bool
    status: str | None  # on_time | late; None when the SR is too far away and must retry
    distance_m: float


def check_in(point, start_point, radius_m: float, work_start: time, now: datetime) -> CheckIn:
    """Inside the radius (inclusive): on_time up to and including work_start, late after. Outside: refused."""
    if radius_m <= 0:
        raise ValueError("The start radius must be more than 0 metres.")
    if now.tzinfo is None:
        raise ValueError("The check-in clock needs a time zone.")
    _check(point)
    _check(start_point)
    d = distance_m(point, start_point)
    if d > radius_m:
        return CheckIn(False, None, d)
    return CheckIn(True, "on_time" if now.astimezone(BD).time() <= work_start else "late", d)
