"""Did he really visit the shop? The first rule that matches decides (MASTER_PROMPT.md, step B2)."""
from datetime import datetime, timedelta, timezone

import pytest

from app.field.verdict import Fix, Limits, judge, speed_kmh

T = datetime(2027, 1, 3, 10, tzinfo=timezone.utc)
L = Limits()


def fix(m=20.0, acc=10.0, at=T, **kw):
    return Fix(distance_m=m, accuracy_m=acc, at=at, phone_at=kw.pop("phone_at", at), **kw)


@pytest.mark.parametrize(("start", "end", "closed", "says"), [
    (fix(mocked=True), fix(), True, ("suspicious", "fake_gps")),
    (fix(), fix(mocked=True), True, ("suspicious", "fake_gps")),
    (fix(kmh=151), fix(), True, ("suspicious", "too_fast")),
    (None, fix(), True, ("unverified", "no_start")),
    (fix(), None, False, (None, None)),  # still in the shop
    (fix(), None, True, ("incomplete", "no_end")),
    (fix(acc=50.1), fix(), True, ("check", "rough_gps")),
    (fix(acc=None), fix(), True, ("check", "rough_gps")),
    (fix(), fix(acc=80), True, ("check", "rough_gps")),
    (fix(), Fix(None, None, T, None), True, ("check", "no_end_place")),
    (fix(100, 50), fix(100, 50), True, ("verified", None)),
    (fix(phone_at=T + timedelta(minutes=5)), fix(), True, ("verified", None)),
    (fix(phone_at=T + timedelta(minutes=6)), fix(), True, ("check", "phone_clock")),
    (fix(phone_at=None), fix(), True, ("check", "phone_clock")),
    (fix(120, 30), fix(), True, ("check", "edge")),
    (fix(), fix(400), True, ("check", "left_before_end")),
    (fix(131, 30), fix(), True, ("unverified", "far")),
    (fix(None), fix(None), True, ("check", "no_shop_place")),
])
def test_the_first_rule_that_matches_decides(start, end, closed, says):
    assert judge(start, end, closed, L) == says


def test_speed_between_two_places():
    assert speed_kmh((91.80, 24.90), T, (91.81, 24.90), T + timedelta(minutes=5)) == pytest.approx(12.1, abs=0.2)
    assert speed_kmh((91.80, 24.90), T, (91.80, 24.9005), T + timedelta(seconds=1)) == 0  # a small jump is GPS noise
    assert speed_kmh((91.80, 24.90), T, (92.80, 24.90), T) > 1000
