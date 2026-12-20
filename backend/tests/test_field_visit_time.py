"""C6: visit time against the planned time (FR-VST-01..03). Defaults come from config/erp.yaml; a company may override them."""
from datetime import datetime, timedelta, timezone

import pytest

from app.field.visit_time import classify_visit, visit_minutes, visit_settings

DEFAULTS = (20, 10)  # planned minutes, tolerance minutes (config/erp.yaml)


@pytest.mark.parametrize("minutes,want", [
    (9, "short"), (31, "long"), (25, None),
    (10, None), (9.9, "short"),   # exactly planned - tolerance is fine
    (30, None), (30.1, "long"),   # exactly planned + tolerance is fine
    (20, None), (0, "short"), (240, "long"),
])
def test_planned_20_tolerance_10(minutes, want):
    assert classify_visit(minutes, 20, 10) == want


def test_a_wider_tolerance_changes_the_verdict():
    assert classify_visit(9, 20, 15) is None and classify_visit(36, 20, 15) == "long"


@pytest.mark.parametrize("planned,tol", [(0, 10), (-5, 10), (20, -1)])
def test_planned_must_be_positive_and_tolerance_not_negative(planned, tol):
    with pytest.raises(ValueError, match="planned|tolerance"):
        classify_visit(10, planned, tol)


def test_negative_minutes_are_refused():
    with pytest.raises(ValueError, match="minutes"):
        classify_visit(-1, 20, 10)


def test_visit_minutes_is_departure_minus_arrival():
    a = datetime(2026, 12, 21, 10, 0, tzinfo=timezone.utc)
    assert visit_minutes(a, a + timedelta(minutes=12, seconds=30)) == 12.5
    assert visit_minutes(a, a) == 0


def test_a_visit_cannot_end_before_it_starts():
    a = datetime(2026, 12, 21, 10, 0, tzinfo=timezone.utc)
    with pytest.raises(ValueError, match="before"):
        visit_minutes(a, a - timedelta(minutes=1))


def test_company_settings_override_the_defaults_and_missing_ones_fall_back():
    assert visit_settings(None, DEFAULTS) == (20, 10)
    assert visit_settings({}, DEFAULTS) == (20, 10)
    assert visit_settings({"planned_visit_min": 30}, DEFAULTS) == (30, 10)
    assert visit_settings({"visit_tolerance_min": 5, "unrelated": 1}, DEFAULTS) == (20, 5)
    assert visit_settings({"planned_visit_min": 45, "visit_tolerance_min": 15}, DEFAULTS) == (45, 15)


@pytest.mark.parametrize("profile", [{"planned_visit_min": 0}, {"planned_visit_min": "soon"}, {"visit_tolerance_min": -1}, {"visit_tolerance_min": -0.5},
                                     {"planned_visit_min": True}])
def test_a_bad_company_setting_is_refused_not_ignored(profile):
    with pytest.raises(ValueError, match="planned_visit_min|visit_tolerance_min"):
        visit_settings(profile, DEFAULTS)
