"""C1 demo seeder: simulated owners, phones, markets, routes, SRs and a week of assignments; a second run changes nothing."""
import secrets
from datetime import date

import pytest
from sqlalchemy import text

from simulator.erp import field

TABLES = ("markets", "routes", "route_shops", "salesmen", "sr_assignments")


@pytest.fixture()
def company(eng):
    tag = secrets.token_hex(3)
    unit = f"c1-seed-{tag}"
    with eng.begin() as c:
        cid = c.execute(text("insert into companies (id, slug, name, profile) values (gen_random_uuid(), :s, 'Seed', '{}') returning id"),
                        {"s": f"seed-{tag}"}).scalar()
        c.execute(text("""insert into admin_units (id, level, name, is_base_unit, geom_tag, stats)
                          values (:u, 'union', 'seed unit', false, 'simulated', '{}')"""), {"u": unit})
        c.execute(text("""insert into shops (company_id, source, ext_id, name, union_or_ward_id, upazila_id, h3, gps_imputed,
                          source_tag, attrs, geom) values (:c, 'upload', :e, :e, :u, 'x', :h, false, 'simulated', '{}',
                          st_setsrid(st_point(:lon, :lat), 4326))"""),
                  [dict(c=cid, e=f"S{i:03d}", u=unit, h=f"h{i // 25:02d}{i:03d}", lon=91.8 + (i % 20) * 0.003,
                        lat=24.8 + (i // 20) * 0.003) for i in range(240)])
    yield cid
    with eng.begin() as c:
        c.execute(text("delete from shops where company_id = :c"), {"c": cid})
        c.execute(text("delete from companies where id = :c"), {"c": cid})
        c.execute(text("delete from admin_units where id = :u"), {"u": unit})


def _snapshot(eng, cid):
    with eng.connect() as c:
        return {t: c.execute(text(f"select count(*) from {t} where company_id = :c"), {"c": cid}).scalar() for t in TABLES} | {
            "owners": c.execute(text("select count(*) from shops where company_id = :c and owner_name is not null"), {"c": cid}).scalar(),
            "fences": c.execute(text("select count(*) from markets where company_id = :c and fence is not null"), {"c": cid}).scalar(),
            "tags": c.execute(text("""select count(*) from markets where company_id = :c and source_tag != 'simulated'"""), {"c": cid}).scalar(),
        }


def test_seed_fills_every_c1_table_and_a_second_run_changes_nothing(eng, company):
    day = date(2027, 3, 1)
    with eng.begin() as c:
        first = field.seed(c, company, today=day)
    snap = _snapshot(eng, company)
    track = {k: first.pop(k) for k in ("attendance", "location_pings", "visits")}
    assert first == {"markets": 4, "routes": 8, "route_shops": 200, "salesmen": 6, "sr_assignments": 42}
    assert track["attendance"] == 18 and track["visits"] >= 18 and track["location_pings"] > track["visits"]  # 6 SRs x 3 finished days
    assert snap == {"markets": 4, "routes": 8, "route_shops": 200, "salesmen": 6, "sr_assignments": 60,
                    "owners": 200, "fences": 4, "tags": 0}
    with eng.begin() as c:
        again = field.seed(c, company, today=day)
    assert again == dict.fromkeys([*first, *track], 0) and _snapshot(eng, company) == snap


def test_seed_is_deterministic_and_phones_are_valid_bd_numbers(eng, company):
    with eng.begin() as c:
        field.seed(c, company, today=date(2027, 3, 1))
        rows = c.execute(text("select owner_name, phone from shops where company_id = :c and owner_name is not null order by ext_id"),
                         {"c": company}).all()
        sr = c.execute(text("select phone from salesmen where company_id = :c"), {"c": company}).scalars().all()
    assert all(p.startswith("+8801") and len(p) == 14 for _, p in rows) and len(set(sr)) == 6
    with eng.begin() as c:
        c.execute(text("update shops set owner_name = null, phone = null where company_id = :c"), {"c": company})
        c.execute(text("delete from markets where company_id = :c"), {"c": company})
        field.seed(c, company, today=date(2027, 3, 1))
        again = c.execute(text("select owner_name, phone from shops where company_id = :c and owner_name is not null order by ext_id"),
                          {"c": company}).all()
    assert again == rows


def test_seed_with_no_shops_writes_nothing(eng):
    with eng.begin() as c:
        cid = c.execute(text("insert into companies (id, slug, name, profile) values (gen_random_uuid(), :s, 'E', '{}') returning id"),
                        {"s": f"empty-{secrets.token_hex(3)}"}).scalar()
        assert field.seed(c, cid, today=date(2027, 3, 1)) == {}
        c.execute(text("delete from companies where id = :c"), {"c": cid})
