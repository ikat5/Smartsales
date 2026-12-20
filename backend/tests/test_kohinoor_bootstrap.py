"""Z1: the Kohinoor demo bootstrap. Pure spec helpers, then the database run (one transaction, a second run changes nothing).
The price list is the made-up fixture of A5; the client's real file is never used or copied here."""
import secrets
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.main import app
from app.security import MIN_PASSWORD, normalize_phone, validate_user_input
from simulator.erp import kohinoor

PRICES = Path(__file__).parent / "fixtures" / "price_list_sample.xls"
SHARED = "demo-password-123"


# ---- pure helpers --------------------------------------------------------------------------------------------

def test_people_are_one_management_one_production_two_dealers_three_srs():
    roles = [p.role for p in kohinoor.build_people()]
    assert {r: roles.count(r) for r in set(roles)} == {"company_user": 1, "production": 1, "dealer": 2, "sr": 3}


def test_every_person_passes_the_real_user_validation_and_logins_are_unique():
    people = kohinoor.build_people()
    cid = uuid.uuid4()
    for p in people:
        email, phone = validate_user_input(p.email, p.phone, "x" * MIN_PASSWORD, p.role, cid,
                                           salesman_id=1 if p.role == "sr" else None,
                                           dealer_id=1 if p.role == "dealer" else None)
        assert phone == p.phone and (phone is None or normalize_phone(phone) == phone)
    logins = [p.email or p.phone for p in people]
    assert len(set(logins)) == len(logins)
    assert all((p.email is None) == (p.role in ("dealer", "sr")) for p in people)  # dealers and SRs sign in by phone
    assert all(p.code for p in people if p.role in ("dealer", "sr"))


def test_password_is_the_shared_one_or_a_fresh_random_one():
    assert kohinoor.pick_password(SHARED) == SHARED
    a, b = kohinoor.pick_password(None), kohinoor.pick_password(None)
    assert a != b and len(a) >= MIN_PASSWORD


# ---- database ------------------------------------------------------------------------------------------------

@pytest.fixture()
def public_shops(eng):
    """A few public shops (company_id null) in a throwaway admin unit, removed afterwards."""
    unit = f"z1-{secrets.token_hex(3)}"
    with eng.begin() as c:
        c.execute(text("""insert into admin_units (id, level, name, is_base_unit, geom_tag, stats)
                          values (:u, 'union', 'z1 unit', false, 'simulated', '{}')"""), {"u": unit})
        c.execute(text("""insert into shops (company_id, source, ext_id, name, union_or_ward_id, upazila_id, h3, gps_imputed,
                          source_tag, attrs, geom) values (null, 'z1test', :e, :e, :u, 'x', :h, false, 'real', '{}',
                          st_setsrid(st_point(:lon, :lat), 4326))"""),
                  [dict(e=f"{unit}-{i:03d}", u=unit, h=f"zz{i:04d}", lon=91.8 + (i % 10) * 0.003, lat=24.8 + (i // 10) * 0.003)
                   for i in range(30)])
    yield unit
    with eng.begin() as c:
        c.execute(text("delete from shops where company_id is null and source = 'z1test'"))
        c.execute(text("delete from admin_units where id = :u"), {"u": unit})


@pytest.fixture()
def clean_company(eng, public_shops):  # public_shops first, so its teardown runs after the company is gone
    """The bootstrap's own company (fixed slug). Skips if the database already holds a real one. Removes everything after."""
    with eng.connect() as c:
        if c.execute(text("select 1 from companies where slug = :s"), {"s": kohinoor.SLUG}).scalar():
            pytest.skip("this database already has a company 'kohinoor'; the test will not touch it")
    yield
    with eng.begin() as c:
        cid = c.execute(text("select id from companies where slug = :s"), {"s": kohinoor.SLUG}).scalar()
        if cid is None:
            return
        c.execute(text("delete from users where company_id = :c"), {"c": cid})  # before salesmen and dealers
        c.execute(text("delete from companies where id = :c"), {"c": cid})  # every company table cascades
        left = {t: n for (t,) in c.execute(text("""select table_name from information_schema.columns
                                                   where column_name = 'company_id' and table_schema = 'public'""")).all()
                if (n := c.execute(text(f'select count(*) from "{t}" where company_id = :c'), {"c": cid}).scalar())}
        assert not left, f"rows left behind: {left}"


def _counts(eng) -> dict:
    with eng.connect() as c:
        cid = c.execute(text("select id from companies where slug = :s"), {"s": kohinoor.SLUG}).scalar()
        tables = [t for (t,) in c.execute(text("""select table_name from information_schema.columns where column_name = 'company_id'
                                                  and table_schema = 'public' order by 1""")).all()]
        return {t: n for t in tables if (n := c.execute(text(f'select count(*) from "{t}" where company_id = :c'), {"c": cid}).scalar())} \
            | {"users": c.execute(text("select count(*) from users where company_id = :c"), {"c": cid}).scalar()}


def test_bootstrap_creates_the_seven_users_with_links_and_a_second_run_changes_nothing(eng, clean_company):
    with eng.begin() as c:
        first = kohinoor.bootstrap(c, PRICES, SHARED)
    assert first["company_created"] and [pw for _, _, pw in first["logins"]] == [SHARED] * 7
    snap = _counts(eng)
    assert snap["users"] == 7 and snap["products"] == 5  # 4 priced ones (the sample lists one product twice) + lane A's simulated stock product
    with eng.connect() as c:
        rows = c.execute(text("""select u.role, u.dealer_id is not null d, u.salesman_id is not null s, d.source_tag dt, s.phone sp
                                 from users u left join dealers d on d.id = u.dealer_id left join salesmen s on s.id = u.salesman_id
                                 where u.company_id = (select id from companies where slug = 'kohinoor')""")).all()
    assert sum(r.d for r in rows if r.role == "dealer") == 2 and sum(r.s for r in rows if r.role == "sr") == 3
    assert {r.dt for r in rows if r.dt} == {"simulated"} and all(r.sp for r in rows if r.role == "sr")
    with eng.begin() as c:
        again = kohinoor.bootstrap(c, PRICES, SHARED)
    assert not again["company_created"] and [pw for _, _, pw in again["logins"]] == [None] * 7
    assert _counts(eng) == snap


def test_every_user_can_sign_in_by_email_or_phone(eng, clean_company):
    with eng.begin() as c:
        done = kohinoor.bootstrap(c, None, SHARED)
    client = TestClient(app)
    for role, login, pw in done["logins"]:
        r = client.post("/auth/login", json={"identifier": login, "password": pw})
        assert r.status_code == 200 and r.json()["role"] == role, (login, r.text)
    assert client.post("/auth/login", json={"identifier": done["logins"][0][1], "password": "wrong-password-1"}).status_code == 401


def test_price_list_goes_through_the_a5_path_and_lands_real_with_prices(eng, clean_company):
    with eng.begin() as c:
        done = kohinoor.bootstrap(c, PRICES, SHARED)
    assert done["price_list"] == {"rows_in": 5, "rows_valid": 4, "rows_written": 4}  # line 5 repeats line 1
    with eng.connect() as c:
        tags = c.execute(text("""select distinct source_tag from products where company_id = :c and ptr > 0 and mrp > 0"""),
                         {"c": done["company_id"]}).scalars().all()
    assert "real" in tags and len(tags) == 2  # 'simulated' is lane A's demo stock product


def test_a_bad_price_list_rolls_everything_back(eng, clean_company, tmp_path):
    bad = tmp_path / "prices.csv"
    bad.write_text("colour,size\nred,big\n")
    with pytest.raises(ValueError, match="Missing required column"), eng.begin() as c:
        kohinoor.bootstrap(c, bad, SHARED)
    with eng.connect() as c:
        assert c.execute(text("select count(*) from companies where slug = :s"), {"s": kohinoor.SLUG}).scalar() == 0
        assert c.execute(text("select count(*) from users where email like '%@kohinoor.demo'")).scalar() == 0


def test_public_shops_are_copied_once_tagged_simulated_and_feed_lane_c(eng, clean_company):
    with eng.begin() as c:
        first = kohinoor.bootstrap(c, None, SHARED)
        public = c.execute(text("select count(*) from shops where company_id is null")).scalar()
    assert first["shops_copied"] == min(kohinoor.SHOP_LIMIT, public)
    with eng.connect() as c:
        tags = c.execute(text("select distinct source_tag from shops where company_id = :c"), {"c": first["company_id"]}).scalars().all()
    assert tags == ["simulated"] and first["seeded"]["field"]["sr_assignments"] > 0
    with eng.begin() as c:
        assert kohinoor.copy_public_shops(c, first["company_id"]) == 0


def test_a_user_that_belongs_to_another_company_stops_the_run(eng, clean_company, world):
    from app.security import create_user
    with eng.begin() as c:
        cid, _ = kohinoor.ensure_company(c)
        create_user(c, "management@kohinoor.demo", SHARED, "company_user", world["a"])
    try:
        with pytest.raises(SystemExit, match="another company"), eng.begin() as c:
            kohinoor.ensure_people(c, cid, SHARED)
    finally:
        with eng.begin() as c:
            c.execute(text("delete from users where email = 'management@kohinoor.demo'"))
