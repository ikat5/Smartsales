from app.models import SOURCE_TAGS
from etl.common import load_yaml


def test_h3_required_features_have_no_nulls(q):
    req = load_yaml("etl.yaml")["h3_features"]["required"]
    cols = ", ".join(f"count(*) filter (where features->>'{c}' is null) as \"{c}\"" for c in req)
    nulls = q(f"select count(*) total, {cols} from h3_cells").iloc[0]
    assert nulls.total > 10_000
    bad = {c: int(nulls[c]) for c in req if nulls[c] > 0}
    assert bad == {}


def test_h3_cells_assigned_to_units(q):
    r = q("""select count(*) filter (where c.union_or_ward_id is null) unassigned,
                    count(*) filter (where c.h3 !~ '^88') wrong_res,
                    count(*) filter (where u.is_base_unit is not true) not_base
             from h3_cells c left join admin_units u on u.id = c.union_or_ward_id""").iloc[0]
    assert r.unassigned == 0 and r.wrong_res == 0 and r.not_base == 0


def test_h3_feature_tags_valid(q):
    tags = q("select feature_tags from h3_cells limit 1").feature_tags.iloc[0]
    assert set(tags.values()) <= set(SOURCE_TAGS)


def test_h3_population_consistent_with_units(q):
    r = q("""select (select sum((features->>'pop_total')::float) from h3_cells) cells,
                    (select sum(population) from admin_units where is_base_unit) units""").iloc[0]
    assert abs(r.cells / r.units - 1) < 0.01
