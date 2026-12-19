"""Geo-fence breach detection for one SR and one day, as a state machine over pings (lane C, ticket C5)."""
from dataclasses import dataclass
from datetime import datetime, time

from app.field.checkin import BD


@dataclass(frozen=True)
class Breach:
    start: datetime  # first in-hours ping outside the fence
    end: datetime  # first ping back inside, or work end when the SR never came back
    open_at_close: bool

    @property
    def minutes(self) -> float:
        return (self.end - self.start).total_seconds() / 60


def find_breaches(pings: list[tuple[datetime, bool]], work_start: time, work_end: time,
                  has_fence: bool = True) -> tuple[list[Breach], list[str]]:
    """`pings` are (time, inside the fence). Only pings inside working hours (inclusive) count. Returns (breaches, warnings)."""
    if not has_fence:
        return [], ["This market has no fence, so no breach can be detected. Add route shops or upload a fence."]
    if any(t.tzinfo is None for t, _ in pings):
        raise ValueError("Ping times need a time zone.")
    breaches: list[Breach] = []
    out_since: datetime | None = None
    last_day = None
    for t, inside in sorted(pings):
        local = t.astimezone(BD)
        if not work_start <= local.time() <= work_end:
            continue
        last_day = local.date()
        if not inside and out_since is None:
            out_since = t
        elif inside and out_since is not None:
            breaches.append(Breach(out_since, t, False))
            out_since = None
    if out_since is not None:
        close = datetime.combine(last_day, work_end, tzinfo=BD)
        breaches.append(Breach(out_since, close, True))
    return breaches, []
