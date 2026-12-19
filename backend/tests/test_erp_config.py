"""config/erp.yaml: every value carries value, unit, source, as_of and tag (master prompt rule 5, NFR-09)."""
import pytest
import yaml
from pydantic import ValidationError

from app.config import CONFIG_DIR
from app.erp_config import load_erp_config

REQUIRED_KEYS = {
    "return_reasons", "start_radius_m", "ping_interval_s", "wastage_threshold_pct", "fence_buffer_m",
    "planned_visit_min", "visit_tolerance_min", "report_p95_target_s",
}
GOOD = {"value": 100, "unit": "m", "source": "plan section 2", "as_of": "2026-12-20", "tag": "estimated"}


def write(tmp_path, entry):
    p = tmp_path / "erp.yaml"
    p.write_text(yaml.safe_dump({"start_radius_m": entry}))
    return p


def test_shipped_file_has_every_required_key_and_sane_values():
    cfg = load_erp_config()
    assert REQUIRED_KEYS <= cfg.keys()
    assert cfg["start_radius_m"].value == 100
    assert cfg["fence_buffer_m"].value == 300
    assert cfg["ping_interval_s"].value == 60
    assert cfg["planned_visit_min"].value == 20 and cfg["visit_tolerance_min"].value == 10
    assert cfg["wastage_threshold_pct"].value == 15
    reasons = cfg["return_reasons"].value
    assert "damaged" in reasons and "other" in reasons and len(reasons) == len(set(reasons))
    assert all(e.tag == "estimated" for e in cfg.values()), "interpreted numbers stay 'estimated' until the advisor confirms"


def test_good_entry_loads(tmp_path):
    assert load_erp_config(write(tmp_path, GOOD))["start_radius_m"].value == 100


@pytest.mark.parametrize("missing", ["value", "unit", "source", "as_of", "tag"])
def test_entry_missing_a_field_is_rejected(tmp_path, missing):
    with pytest.raises(ValidationError, match=missing):
        load_erp_config(write(tmp_path, {k: v for k, v in GOOD.items() if k != missing}))


@pytest.mark.parametrize("field,bad", [("value", None), ("unit", ""), ("source", "  "), ("as_of", "soon"), ("tag", "guess")])
def test_entry_with_empty_or_invalid_field_is_rejected(tmp_path, field, bad):
    with pytest.raises(ValidationError, match=field):
        load_erp_config(write(tmp_path, {**GOOD, field: bad}))


def test_numbers_must_be_positive(tmp_path):
    with pytest.raises(ValidationError, match="positive"):
        load_erp_config(write(tmp_path, {**GOOD, "value": 0}))


def test_the_shipped_file_is_in_the_config_folder():
    assert (CONFIG_DIR / "erp.yaml").is_file()
