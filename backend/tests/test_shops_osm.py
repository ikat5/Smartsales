def test_mendeley_shops_loaded_inside_units(q):
    r = q("""select count(*) n, count(*) filter (where s.company_id is not null) owned,
                    count(*) filter (where u.is_base_unit is not true) outside,
                    bool_and(s.source_tag = 'real') real
             from shops s left join admin_units u on u.id = s.union_or_ward_id where s.source = 'mendeley'""").iloc[0]
    assert r.n > 30_000 and r.owned == 0 and r.outside == 0 and r.real


def test_localities_at_least_60_named(q):
    n = q("select count(*) n from localities where kind <> 'village' and name is not null").n.iloc[0]
    assert n >= 60


def test_pois_have_student_and_beauty_categories(q):
    cats = set(q("select distinct category from pois").category)
    assert {"university", "college", "pharmacy", "market"} <= cats
