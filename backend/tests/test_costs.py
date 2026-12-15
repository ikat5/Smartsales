import pytest

from app.models import SOURCE_TAGS
from etl.costs import validate


def test_cost_items_have_unit_source_as_of_tag(q):
    df = q("select key, value, value_min, unit, source, as_of, tag from cost_items where company_id is null")
    assert len(df) >= 30
    assert df[["unit", "source", "as_of", "tag"]].notna().all().all()
    assert set(df.tag) <= set(SOURCE_TAGS)
    assert (df.tag == "quote_needed").sum() > 0
    assert df[df.tag != "quote_needed"].value.notna().all()


def test_validate_rejects_bad_items():
    ok = {"key": "a", "value": 1, "unit": "BDT", "source": "s", "tag": "estimated"}
    validate([ok], "2026-01-01")
    with pytest.raises(ValueError):
        validate([{**ok, "tag": "guess"}], "2026-01-01")
    with pytest.raises(ValueError):
        validate([{**ok, "value": None}], "2026-01-01")
    with pytest.raises(ValueError):
        validate([ok, ok], "2026-01-01")
