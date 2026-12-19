"""B8: SR orders, most-ordered products, top sellers per route and failed pushes. The first tests need no database."""
import csv
import io
import secrets
from datetime import date
from uuid import uuid4

import pandas as pd
import pytest
from sqlalchemy import text

from app.main import app
from app.report_frame import Column, Report, build
from app.security import Principal, current_user
from app.trade.sales import FAILED_PUSHES, top_sellers

DAY, BEFORE, EARLY = date(2026, 12, 20), date(2026, 12, 19), date(2026, 12, 1)


def _lines(*rows):
    cols = ["route_id", "route", "market", "product", "sku", "qty", "value", "source_tag"]
    return pd.DataFrame(rows, columns=cols)


def _places(df):
    return [(r.route, r.place, r.product, r.qty) for r in df.itertuples()]


def test_top_three_per_route_adds_up_lines_and_drops_the_fourth():
    df = _lines([1, "Ulukhola Road", "M", "Fast Wash", "A", 6, 60, "real"], [1, "Ulukhola Road", "M", "Fast Wash", "A", 5, 50, "simulated"],
                [1, "Ulukhola Road", "M", "Tibet Detergent", "B", 9, 90, "real"], [1, "Ulukhola Road", "M", "Sandalina Soap", "C", 4, 40, "real"],
                [1, "Ulukhola Road", "M", "Beli Soap", "D", 3, 30, "real"], [2, "Station Road", "M", "Beli Soap", "D", 1, 10, "real"])
    out = top_sellers(df)
    assert _places(out) == [("Ulukhola Road", 1, "Fast Wash", 11), ("Ulukhola Road", 2, "Tibet Detergent", 9),
                            ("Ulukhola Road", 3, "Sandalina Soap", 4), ("Station Road", 1, "Beli Soap", 1)]
    assert out.iloc[0].value == 110 and out.iloc[0].source_tag == "simulated"


def test_top_three_ties_go_by_quantity_then_name_whatever_the_input_order():
    rows = [[1, "R", "M", name, name, qty, 0, "real"] for name, qty in [("Delta", 5), ("Beta", 5), ("Alpha", 5), ("Zeta", 8)]]
    want = [("R", 1, "Zeta", 8), ("R", 2, "Alpha", 5), ("R", 3, "Beta", 5)]
    assert _places(top_sellers(_lines(*rows))) == _places(top_sellers(_lines(*rows[::-1]))) == want


def test_two_routes_with_the_same_name_are_ranked_apart():
    df = _lines([1, "Road 1", "North", "Soap", "A", 2, 0, "real"], [2, "Road 1", "South", "Soap", "A", 9, 0, "real"])
    assert [(r.market, r.place, r.qty) for r in top_sellers(df).itertuples()] == [("North", 1, 2), ("South", 1, 9)]


def test_top_three_of_nothing_and_of_orders_without_a_route_is_empty():
    assert top_sellers(_lines()).empty
    assert top_sellers(_lines([None, None, None, "Soap", "A", 2, 0, "real"])).empty


def test_shops_refused_counts_different_shops_not_rows():
    cols = ["product", "sku", "shops", "srs", "qty", "source_tag"]
    df = pd.DataFrame([["Soap", "A", 1, 7, 5, "real"], ["Soap", "A", 1, 7, 5, "real"], ["Soap", "A", 1, 8, 1, "real"],
                       ["Wash", "B", 1, 7, 1, "real"], ["Wash", "B", 2, 7, 1, "real"]], columns=cols)
    rows = build(FAILED_PUSHES, df, "", "overall")[1]
    assert [(r["product"], r["shops"], r["srs"], r["qty"]) for r in rows] == [("Wash", 2, 1, 2), ("Soap", 1, 2, 11)]


def test_frame_puts_the_highest_first_inside_each_group_and_shows_a_column_once():
    report = Report("r", keys=[Column("market", "Market"), Column("product", "Product")], measures=[Column("qty", "Pieces", "number")], top="qty")
    df = pd.DataFrame([[2, "South", "B", 5], [2, "South", "A", 5], [1, "North", "A", 1], [1, "North", "B", 9]],
                      columns=["market_id", "market", "product", "qty"]).assign(source_tag="real")
    columns, rows = build(report, df, "", "area")
    assert [c.key for c in columns] == ["market", "product", "qty"]
    assert [tuple(r.values())[:3] for r in rows] == [("North", "B", 9), ("North", "A", 1), ("South", "A", 5), ("South", "B", 5)]
    assert [r["qty"] for r in build(report, df, "", "overall")[1]] == [9, 5, 5, 1]


# ---------- with the database ----------
@pytest.fixture(scope="module")
def trade(world, eng):
    """Company A on 20 December: Hasan (market Colony, route Ulukhola) sells, Karim (market Station) has no order yet,
    Rahim sells without a route. One cancelled order, one order of the day before, two failed pushes at one shop."""
    tag, a, b = secrets.token_hex(3), world["a"], world["b"]
    made_unit = None
    with eng.begin() as c:
        def add(table, cid, **v):
            v = {"company_id": cid, "source_tag": "simulated", **v}
            got = c.execute(text(f"insert into {table} ({', '.join(v)}) values ({', '.join(':' + k for k in v)}) returning *"), v)
            return got.mappings().one().get("id")

        unit = c.execute(text("select id from admin_units where is_base_unit and district_id is not null order by id limit 1")).scalar()
        if unit is None:  # an empty database without the reference data
            made_unit = unit = f"u-{tag}"
            c.execute(text("""insert into admin_units (id, level, name, district_id, is_base_unit, stats, geom_tag) values
                              (:d, 'district', :d, null, false, '{}', 'simulated'), (:u, 'ward', :u, :d, false, '{}', 'simulated')"""),
                      {"d": f"d-{tag}", "u": unit})

        def people(cid):
            srs = [add("salesmen", cid, ext_id=f"B8-{n}", name=n, attrs="{}", phone=f"017{secrets.randbelow(10**8):08d}")
                   for n in ("Hasan", "Karim", "Rahim")]
            shops = [add("shops", cid, source="upload", ext_id=f"B8-{i}", name=f"Shop {i}", union_or_ward_id=unit, upazila_id="u",
                         h3="h", gps_imputed=False, attrs="{}") for i in (1, 2)]
            prods = [add("products", cid, sku=f"B8-{n}", name=n, attrs="{}") for n in ("Fast Wash", "Beli Soap")]
            return srs, shops, prods

        def order(cid, no, sr, shop, lines, **v):
            oid = add("orders", cid, order_no=f"{tag}-{no}", salesman_id=sr, shop_id=shop, **{"order_day": DAY, "delivery_day": DAY, **v})
            for product, qty, price in lines:
                add("order_lines", cid, order_id=oid, product_id=product, qty=qty, unit_price=price)
            return oid

        srs, shops, (wash, soap) = people(a)
        colony, station = (add("markets", a, name=n) for n in ("Colony Bazar", "Station Bazar"))
        road = add("routes", a, market_id=colony, name="Ulukhola Road")
        for sr, day, market in ((srs[0], DAY, colony), (srs[1], DAY, station), (srs[1], EARLY, station)):
            add("sr_assignments", a, salesman_id=sr, day=day, market_id=market)
        first = order(a, 1, srs[0], shops[0], [(wash, 10, 20), (soap, 4, 50)], route_id=road)
        order(a, 2, srs[0], shops[1], [(wash, 5, 20)], route_id=road, status="delivered")
        order(a, 3, srs[2], shops[1], [(soap, 30, 50)])
        order(a, 4, srs[0], shops[1], [(wash, 999, 20)], route_id=road, status="cancelled")
        order(a, 5, srs[0], shops[1], [(wash, 100, 20)], route_id=road, order_day=BEFORE)
        for shop, oid in ((shops[0], first), (shops[0], None), (shops[1], None)):
            add("failed_pushes", a, day=DAY, salesman_id=srs[0], shop_id=shop, product_id=soap, qty=6, order_id=oid)
        srs_b, shops_b, (wash_b, _) = people(b)
        order(b, 1, srs_b[0], shops_b[0], [(wash_b, 7, 1)])
        add("failed_pushes", b, day=DAY, salesman_id=srs_b[0], shop_id=shops_b[0], product_id=wash_b, qty=1)
    yield world
    with eng.begin() as c:
        for t in ("failed_pushes", "orders", "sr_assignments", "routes", "markets", "shops", "salesmen", "products"):
            c.execute(text(f"delete from {t} where company_id in (:a, :b)"), {"a": a, "b": b})
        if made_unit:
            c.execute(text("delete from admin_units where id in (:u, :d)"), {"u": made_unit, "d": f"d-{tag}"})


def _report(world, name, query="", h="h_a", day=True):
    dates = "date_from=2026-12-20&date_to=2026-12-20&" if day else ""
    r = world["client"].get(f"/trade/reports/{name}?{dates}{query}", headers=world[h])
    assert r.status_code == 200, r.text
    return r


def _rows(r, *keys):
    return [tuple(row[k] for k in keys) for row in r.json()["rows"]]


def test_sr_orders_show_value_and_market_and_srs_without_an_order(trade):
    r = _report(trade, "sr-orders")  # by person unless asked otherwise
    assert r.json()["group"] == "person"
    assert sorted(_rows(r, "sr", "market", "order_id", "qty", "value")) == [
        ("Hasan", "Colony Bazar", 2, 19, 500), ("Karim", "Station Bazar", 0, 0, 0), ("Rahim", None, 1, 30, 1500)]
    assert _rows(_report(trade, "sr-orders", "group=area"), "market", "value") == [
        ("Colony Bazar", 500), ("Station Bazar", 0), ("Not assigned", 1500)]
    assert _rows(_report(trade, "sr-orders", "group=overall&q=hasan"), "market", "value") == [("Colony Bazar", 500)]
    assert sum(v for v, in _rows(_report(trade, "sr-orders", "group=region"), "value")) == 2000


def test_sr_orders_before_anyone_has_ordered(trade):
    r = _report(trade, "sr-orders", "date_from=2026-12-01&date_to=2026-12-01", day=False)
    assert _rows(r, "sr", "market", "order_id", "qty", "value") == [("Karim", "Station Bazar", 0, 0, 0)]


def test_products_ordered_are_sorted_by_pieces(trade):
    assert _rows(_report(trade, "products-ordered"), "product", "qty", "order_id", "value") == [
        ("Beli Soap", 34, 2, 1700), ("Fast Wash", 15, 2, 300)]


def test_top_sellers_per_route_keep_their_place_when_searched(trade):
    assert _rows(_report(trade, "top-sellers"), "route", "place", "product", "qty") == [
        ("Ulukhola Road", 1, "Fast Wash", 15), ("Ulukhola Road", 2, "Beli Soap", 4)]
    r = _report(trade, "top-sellers", "q=beli&group=person")
    assert r.json()["group"] == "overall" and _rows(r, "place", "product") == [(2, "Beli Soap")]
    assert len(_report(trade, "top-sellers", "q=ulukhola").json()["rows"]) == 2


@pytest.mark.parametrize("group, label", [("overall", {}), ("person", {"sr": "Hasan"}), ("area", {"market": "Colony Bazar"}), ("region", {})])
def test_failed_pushes_in_every_grouping(trade, group, label):
    rows = _report(trade, "failed-pushes", f"group={group}").json()["rows"]
    assert [(r["product"], r["shops"], r["srs"], r["qty"]) for r in rows] == [("Beli Soap", 2, 1, 18)]
    assert label.items() <= rows[0].items() and rows[0]["source_tag"] == "simulated"


def test_default_period_is_today_or_the_last_week(trade):
    for name, days in (("sr-orders", 0), ("products-ordered", 0), ("top-sellers", 6), ("failed-pushes", 6)):
        r = _report(trade, name, day=False).json()
        assert (date.fromisoformat(r["date_to"]) - date.fromisoformat(r["date_from"])).days == days


def test_csv_has_the_table_rows(trade):
    body = list(csv.reader(io.StringIO(_report(trade, "products-ordered", "format=csv").text.lstrip("\ufeff"))))
    assert body[0] == ["Product", "Code", "Pieces", "Orders", "Order value", "Source"]
    assert [b[0] for b in body[1:]] == ["Beli Soap", "Fast Wash"]


@pytest.mark.parametrize("name", ["sr-orders", "products-ordered", "top-sellers", "failed-pushes"])
def test_access_and_input(trade, name):
    cl, url = trade["client"], f"/trade/reports/{name}"
    assert cl.get(url).status_code == 401
    assert cl.get(f"{url}?company_id={trade['a']}", headers=trade["h_admin"]).status_code == 403
    assert cl.get(f"{url}?company_id={trade['a']}", headers=trade["h_b"]).status_code == 403
    for role in ("production", "dealer", "sr"):
        app.dependency_overrides[current_user] = lambda role=role: Principal(
            uuid4(), None, role, trade["a"], "a", salesman_id=1 if role == "sr" else None, dealer_id=1 if role == "dealer" else None)
        try:
            assert cl.get(url).status_code == 403, role
        finally:
            del app.dependency_overrides[current_user]
    assert cl.get(f"{url}?date_from=x", headers=trade["h_a"]).status_code == 422
    assert _report(trade, name, "q=nobody").json()["rows"] == []


def test_company_b_sees_only_its_own_rows(trade):
    assert _rows(_report(trade, "sr-orders", h="h_b"), "sr", "value") == [("Hasan", 7)]
    assert _rows(_report(trade, "products-ordered", h="h_b"), "product", "qty") == [("Fast Wash", 7)]
    assert _report(trade, "top-sellers", h="h_b").json()["rows"] == []
    assert _rows(_report(trade, "failed-pushes", h="h_b"), "product", "shops") == [("Fast Wash", 1)]
