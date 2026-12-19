"""Bangladesh time. Routes take `now` / `today` as dependencies, so tests set the clock with dependency_overrides."""
from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

from fastapi import Depends

DHAKA = ZoneInfo("Asia/Dhaka")


def now() -> datetime:
    return datetime.now(timezone.utc)


def today(at: datetime = Depends(now)) -> date:
    return at.astimezone(DHAKA).date()
