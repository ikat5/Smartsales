"""Did the salesman really visit the shop? Pure. The server decides from what the phone sent; an order or a comment never proves a visit."""
from dataclasses import dataclass
from datetime import datetime, timedelta

from engines.roads import haversine_km

GPS_NOISE_KM = 0.3  # a jump this small between two positions says nothing about speed


@dataclass(frozen=True)
class Limits:
    radius_m: float = 100
    accuracy_m: float = 50
    clock_min: float = 5
    kmh: float = 150


@dataclass(frozen=True)
class Fix:
    """What is known of one end of the visit. `distance_m` is None without a position (or without a place of the shop)."""
    distance_m: float | None
    accuracy_m: float | None
    at: datetime
    phone_at: datetime | None
    mocked: bool = False
    kmh: float | None = None  # from the last known position to this one
    known: bool | None = None  # a position came, although the distance is not known

    @property
    def has_place(self) -> bool:
        return self.distance_m is not None or self.accuracy_m is not None or bool(self.known)


def speed_kmh(a: tuple[float, float], t0: datetime, b: tuple[float, float], t1: datetime) -> float:
    km = float(haversine_km(*a, *b))
    return 0.0 if km <= GPS_NOISE_KM else km / (max((t1 - t0).total_seconds(), 1) / 3600)


def judge(start: Fix | None, end: Fix | None, closed: bool, r: Limits) -> tuple[str | None, str | None]:
    """(verdict, why). None while the visit goes on. `closed`: the day is over."""
    both = [f for f in (start, end) if f]
    if any(f.mocked for f in both):
        return "suspicious", "fake_gps"
    if any((f.kmh or 0) > r.kmh for f in both):
        return "suspicious", "too_fast"
    if start is None or not start.has_place:
        return "unverified", "no_start"
    if end is None:
        return ("incomplete", "no_end") if closed else (None, None)
    if not end.has_place:
        return "check", "no_end_place"
    if any(f.accuracy_m is None or f.accuracy_m > r.accuracy_m for f in both):
        return "check", "rough_gps"
    if start.distance_m is None or end.distance_m is None:
        return "check", "no_shop_place"  # the shop has no pin: not the salesman's fault
    clock = all(f.phone_at and abs(f.phone_at - f.at) <= timedelta(minutes=r.clock_min) for f in both)
    if start.distance_m <= r.radius_m and end.distance_m <= r.radius_m and clock:
        return "verified", None
    if start.distance_m <= r.radius_m + start.accuracy_m:
        return "check", "phone_clock" if not clock else "edge" if start.distance_m > r.radius_m else "left_before_end"
    return "unverified", "far"
