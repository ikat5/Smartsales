"""B4 demo seeder: simulated orders for tomorrow on the demo routes, so a dealer's inbox is not empty; a second run changes nothing."""
import secrets
from datetime import date

import pytest
from sqlalchemy import text

from simulator.erp import dealer_orders

DAY = date(2027, 3, 1)


@pytest.fixture()
def company(eng):
    tag = secrets.token_hex(3)
    with eng.begin() as c:
        one = lambda sql, **p: c.execute(text(sql), p).scalar()  # noqa: E731
        unit = one("select id from admin_units order by id limit 1")
        created_unit = unit is None  # a leaked unit would make later tests skip their own cleanup
        if created_unit:
            unit = f"b4-seed-{tag}"
            c.execute(text("""insert into admin_units (id, level, name, is_base_unit, geom_tag, stats)
                              values (:u, 'ward', 'seed', false, 'simulated', '{}')"""), {"u": unit})
        cid = one("insert into companies (id, slug, name, profile) values (gen_random_uuid(), :s, 'Seed', '{}') returning id", s=f"b4-{tag}")
        dealer = one("insert into dealers (company_id, code, name, source_tag) values (:c, 'D', 'D', 'simulated') returning id", c=cid)
        market = one("insert into markets (company_id, name, dealer_id, source_tag) values (:c, 'M', :d, 'simulated') returning id", c=cid, d=dealer)
        no_dealer = one("insert into markets (company_id, name, source_tag) values (:c, 'N', 'simulated') returning id", c=cid)
        for m, k in ((market, "a"), (no_dealer, "b")):
            r = one("insert into routes (company_id, market_id, name, source_tag) values (:c, :m, 'R', 'simulated') returning id", c=cid, m=m)
            for seq in range(1, 6):
                s = one("""insert into shops (company_id, source, ext_id, name, union_or_ward_id, upazila_id, h3, gps_imputed, attrs, source_tag)
                           values (:c, 'upload', :e, 'S', :u, 'u', 'h', false, '{}', 'simulated') returning id""", c=cid, e=f"{tag}{k}{seq}", u=unit)
                c.execute(text("insert into route_shops (route_id, shop_id, company_id, seq, source_tag) values (:r, :s, :c, :q, 'simulated')"),
                          dict(r=r, s=s, c=cid, q=seq))
        for n, ptr in (("A", 10), ("B", 20), ("Unpriced", None)):
            c.execute(text("insert into products (company_id, sku, name, ptr, attrs, source_tag) values (:c, :s, :n, :p, '{}', 'simulated')"),
                      dict(c=cid, s=f"{n}{tag}", n=n, p=ptr))
        c.execute(text("insert into salesmen (company_id, ext_id, name, attrs, source_tag) values (:c, 'DEMO-SR-1', 'SR', '{}', 'simulated')"), {"c": cid})
    yield cid
    with eng.begin() as c:
        for t in ("orders", "shops", "dealers", "markets", "salesmen", "products"):
            c.execute(text(f"delete from {t} where company_id = :c"), {"c": cid})
        c.execute(text("delete from companies where id = :c"), {"c": cid})
        if created_unit:
            c.execute(text("delete from admin_units where id = :u"), {"u": unit})


def test_orders_for_tomorrow_on_the_routes_of_a_market_with_a_dealer(company, eng):
    with eng.begin() as c:
        assert dealer_orders.seed(c, company, DAY) == {"orders": 3, "order_lines": 6}
        assert dealer_orders.seed(c, company, DAY) == {"orders": 0, "order_lines": 0}  # a second run changes nothing
    with eng.connect() as c:
        rows = c.execute(text("select distinct delivery_day, order_day, source_tag, status from orders where company_id = :c"), {"c": company}).all()
        priced = c.execute(text("select count(*) from order_lines l join products p on p.id = l.product_id where l.company_id = :c and p.ptr is null"),
                           {"c": company}).scalar()
    assert rows == [(date(2027, 3, 2), DAY, "simulated", "placed")] and priced == 0


def test_nothing_to_seed_without_markets_or_products(eng):
    with eng.begin() as c:
        cid = c.execute(text("insert into companies (id, slug, name, profile) values (gen_random_uuid(), :s, 'E', '{}') returning id"),
                        {"s": f"b4-e-{secrets.token_hex(3)}"}).scalar()
        assert dealer_orders.seed(c, cid, DAY) == {}
        c.execute(text("delete from companies where id = :c"), {"c": cid})
