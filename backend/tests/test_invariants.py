"""Sylhet geography invariants (master prompt section 3) and union/ward codes + population."""
from etl.boundaries import check_invariants
from etl.common import load_yaml


def test_invariants_pass(q):
    units = q("select id, level, name, parent_id, district_id from admin_units")
    assert check_invariants(units, load_yaml("etl.yaml")["invariants"]) == []


def test_check_invariants_detects_missing_upazila(q):
    units = q("select id, level, name, parent_id, district_id from admin_units")
    broken = units[~units.name.str.contains("Madhyanagar")]
    errs = check_invariants(broken, load_yaml("etl.yaml")["invariants"])
    assert any("Madhyanagar" in e for e in errs)


def test_hierarchy_counts(q):
    n = q("select level, count(*) n from admin_units group by level").set_index("level").n
    assert n["division"] == 1 and n["district"] == 4 and n["upazila"] == 41 and n["city_corporation"] == 1
    assert n["ward"] >= 42 and n["union"] > 250


def test_unions_and_wards_have_codes_and_population(q):
    base = q("select id, level, bbs_code, geom_tag, population, pop_female, pop_male, pop_tag, upazila_id, zone "
             "from admin_units where is_base_unit")
    # Every unit with a real (BBS-matched) geometry has its BBS geocode.
    assert base[base.geom_tag == "real"].bbs_code.notna().all()
    # Units without a BBS code are explicitly estimated (e.g. SCC wards 28-42).
    assert (base[base.bbs_code.isna()].geom_tag == "estimated").all()
    assert base.bbs_code.notna().mean() > 0.9
    assert (base.population > 0).all()
    assert (base.pop_tag == "estimated").all()
    assert base.upazila_id.notna().all() and base.zone.notna().all()


def test_base_population_matches_census_district_totals(q):
    d = q("""select d.id, d.population census, sum(b.population) spread from admin_units d
             join admin_units b on b.district_id = d.id and b.is_base_unit
             where d.level = 'district' group by d.id, d.population""")
    assert (d.census == d.spread).all()
    assert (q("select pop_tag from admin_units where level in ('district','division')").pop_tag == "real").all()


def test_base_units_partition_division(q):
    r = q("""select (select st_area(geom::geography) from admin_units where level='division') div_area,
                    (select sum(st_area(geom::geography)) from admin_units where is_base_unit) base_area""").iloc[0]
    assert abs(r.base_area / r.div_area - 1) < 0.03


def test_union_match_report_exists():
    import pandas as pd
    from etl.common import REPORTS_DIR
    m = pd.read_csv(REPORTS_DIR / "union_match.csv")
    assert {"status", "bbs_code", "score"} <= set(m.columns)
