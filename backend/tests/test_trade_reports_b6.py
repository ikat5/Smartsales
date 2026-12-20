"""B6: Primary vs secondary sales (RPT-06) and returns (RPT-10) reports.

Pure unit tests run without a database; integration tests run against Postgres with full cleanup.
"""
import csv
import io
import secrets
from datetime import date, datetime
from uuid import uuid4

import pandas as pd
import pytest
from sqlalchemy import text

from app.main import app
from app.security import Principal, current_user
from app.trade.reports import (
    PRIMARY_VS_SECONDARY_GROUPS,
    RETURNS_GROUPS,
    PrimarySecondaryQuery,
    ReturnsQuery,
    build_primary_vs_secondary,
    build_returns,
    respond_primary_vs_secondary,
    respond_returns,
)

# Dedicated date window for B6 integration tests (avoids colliding with B8's 2026-12-20 data)
D_START, D_MID, D_NEXT_WEEK, D_END = date(2027, 11, 10), date(2027, 11, 12), date(2027, 11, 15), date(2027, 11, 18)
D_BEFORE = date(2027, 11, 1)


def _primary_df(*rows):
    cols = [
        "day", "dealer_id", "dealer_code", "dealer", "product_id", "product", "sku",
        "primary_cartons", "primary_value", "source_tag",
    ]
    return pd.DataFrame(rows, columns=cols)


def _secondary_df(*rows):
    cols = [
        "day", "dealer_id", "dealer_code", "dealer", "product_id", "product", "sku",
        "secondary_qty", "secondary_value", "source_tag",
    ]
    return pd.DataFrame(rows, columns=cols)


def _returns_df(*rows):
    cols = [
        "shop_id", "shop", "shop_phone", "product_id", "product", "sku", "reason",
        "person_id", "person", "sr_phone", "area", "region", "return_count", "qty", "value", "source_tag",
    ]
    return pd.DataFrame(rows, columns=cols)


# ---------- Pure unit tests: Primary vs Secondary (RPT-06) ----------
def test_primary_vs_secondary_reconciles_b2_and_b5_across_all_groupings():
    # B2 3-product lifting fixture (day 1: Alpha 3 products; day 2 next week: Beta + unassigned dealer)
    prim = _primary_df(
        [D_START, 1, "D-ALPHA", "Alpha Traders", 10, "Fast Wash", "FW-1", 5.0, 3000.0, "real"],
        [D_START, 1, "D-ALPHA", "Alpha Traders", 11, "Beli Soap", "BS-1", 4.0, 1800.0, "real"],
        [D_START, 1, "D-ALPHA", "Alpha Traders", 12, "Tibet Powder", "TP-1", 2.0, 1200.0, "simulated"],
        [D_NEXT_WEEK, 2, "D-BETA", "Beta Enterprise", 10, "Fast Wash", "FW-1", 3.0, 1800.0, "real"],
        [D_NEXT_WEEK, None, None, None, 11, "Beli Soap", "BS-1", 1.0, 400.0, "estimated"],
    )
    # B5 delivery fixture: deliver 8 of 10 Fast Wash @ 55 (=440), 5 Beli Soap @ 45 (=225), next week 10 Fast Wash @ 55 (=550)
    sec = _secondary_df(
        [D_START, 1, "D-ALPHA", "Alpha Traders", 10, "Fast Wash", "FW-1", 8, 440.0, "real"],
        [D_START, 1, "D-ALPHA", "Alpha Traders", 11, "Beli Soap", "BS-1", 5, 225.0, "real"],
        [D_NEXT_WEEK, 2, "D-BETA", "Beta Enterprise", 10, "Fast Wash", "FW-1", 10, 550.0, "real"],
    )

    # Overall totals: primary 15 cartons / 8200, secondary 23 pcs / 1215, gap 6985, pct 14.8%
    _, overall = build_primary_vs_secondary(prim, sec, "", "overall")
    assert len(overall) == 1
    assert overall[0] == {
        "primary_cartons": 15.0,
        "primary_value": 8200.0,
        "secondary_qty": 23.0,
        "secondary_value": 1215.0,
        "gap_value": 6985.0,
        "secondary_pct": 14.8,
        "source_tag": "simulated",
    }

    # By day
    cols, by_day = build_primary_vs_secondary(prim, sec, "", "day")
    assert cols[0].key == "day" and cols[0].kind == "date"
    assert [(r["day"], r["primary_value"], r["secondary_value"], r["gap_value"], r["secondary_pct"]) for r in by_day] == [
        ("2027-11-10", 6000.0, 665.0, 5335.0, 11.1),
        ("2027-11-15", 2200.0, 550.0, 1650.0, 25.0),
    ]

    # By week (2027-11-10 is Wed -> Mon 2027-11-08; 2027-11-15 is Mon -> 2027-11-15)
    _, by_week = build_primary_vs_secondary(prim, sec, "", "week")
    assert [(r["week"], r["primary_value"], r["secondary_value"]) for r in by_week] == [
        ("2027-11-08", 6000.0, 665.0),
        ("2027-11-15", 2200.0, 550.0),
    ]

    # By product
    _, by_prod = build_primary_vs_secondary(prim, sec, "", "product")
    assert [(r["product"], r["sku"], r["primary_cartons"], r["primary_value"], r["secondary_qty"], r["secondary_value"]) for r in by_prod] == [
        ("Fast Wash", "FW-1", 8.0, 4800.0, 18.0, 990.0),
        ("Beli Soap", "BS-1", 5.0, 2200.0, 5.0, 225.0),
        ("Tibet Powder", "TP-1", 2.0, 1200.0, 0.0, 0.0),
    ]

    # By dealer (NULL dealer -> "Not assigned")
    _, by_dealer = build_primary_vs_secondary(prim, sec, "", "dealer")
    assert [(r["dealer"], r["dealer_code"], r["primary_value"], r["secondary_value"]) for r in by_dealer] == [
        ("Alpha Traders", "D-ALPHA", 6000.0, 665.0),
        ("Beta Enterprise", "D-BETA", 1800.0, 550.0),
        ("Not assigned", None, 400.0, 0.0),
    ]

    # Every grouping sums to the exact same grand totals
    for g in PRIMARY_VS_SECONDARY_GROUPS:
        _, rows = build_primary_vs_secondary(prim, sec, "", g)
        assert round(sum(r["primary_cartons"] for r in rows), 3) == 15.0
        assert round(sum(r["primary_value"] for r in rows), 2) == 8200.0
        assert round(sum(r["secondary_qty"] for r in rows), 2) == 23.0
        assert round(sum(r["secondary_value"] for r in rows), 2) == 1215.0
        assert round(sum(r["gap_value"] for r in rows), 2) == 6985.0


def test_primary_vs_secondary_zero_primary_divide_by_zero_and_empty():
    # Secondary sales exist with zero primary lifting -> secondary_pct must be None (no ZeroDivisionError)
    sec = _secondary_df([D_START, 1, "D1", "Solo Dealer", 10, "Fast Wash", "FW-1", 5, 250.0, "real"])
    _, rows = build_primary_vs_secondary(_primary_df(), sec, "", "dealer")
    assert rows == [{
        "dealer": "Solo Dealer",
        "dealer_code": "D1",
        "primary_cartons": 0.0,
        "primary_value": 0.0,
        "secondary_qty": 5.0,
        "secondary_value": 250.0,
        "gap_value": -250.0,
        "secondary_pct": None,
        "source_tag": "real",
    }]

    # Both empty -> headers returned, empty rows
    cols, empty_rows = build_primary_vs_secondary(_primary_df(), _secondary_df(), "", "day")
    assert [c.key for c in cols] == [
        "day", "primary_cartons", "primary_value", "secondary_qty", "secondary_value", "gap_value", "secondary_pct",
    ]
    assert empty_rows == []


def test_primary_vs_secondary_search_and_csv():
    prim = _primary_df(
        [D_START, 1, "D-ALPHA", "Alpha Traders", 10, "Fast Wash", "FW-1", 5.0, 3000.0, "real"],
        [D_START, 2, "D-BETA", "Beta Enterprise", 11, "Beli Soap", "BS-1", 2.0, 800.0, "real"],
    )
    sec = _secondary_df([D_START, 1, "D-ALPHA", "Alpha Traders", 10, "Fast Wash", "FW-1", 8, 440.0, "real"])
    assert len(build_primary_vs_secondary(prim, sec, "d-alpha", "dealer")[1]) == 1
    assert len(build_primary_vs_secondary(prim, sec, "BS-1", "product")[1]) == 1
    assert build_primary_vs_secondary(prim, sec, "nomatch", "overall")[1] == []

    q = PrimarySecondaryQuery(D_START, D_END, "", "product", "csv")
    resp = respond_primary_vs_secondary(prim, sec, q)
    assert resp.media_type == "text/csv; charset=utf-8"
    assert resp.body.decode("utf-8").startswith("\ufeff")
    body = list(csv.reader(io.StringIO(resp.body.decode("utf-8").lstrip("\ufeff"))))
    assert body[0] == [
        "Product", "Code", "Primary cartons", "Primary value", "Secondary pieces",
        "Secondary value", "Gap value", "Secondary %", "Source",
    ]
    assert len(body) == 3

    # JSON response + datetime / ISO-string date normalization
    mixed_prim = _primary_df(
        [datetime(2027, 11, 10, 9, 30), 1, "D-ALPHA", "Alpha Traders", 10, "Fast Wash", "FW-1", 1.0, 600.0, "real"],
        ["2027-11-11", 1, "D-ALPHA", "Alpha Traders", 10, "Fast Wash", "FW-1", 2.0, 1200.0, "real"],
    )
    js = respond_primary_vs_secondary(mixed_prim, _secondary_df(), PrimarySecondaryQuery(D_START, D_END, "", "day", "json"))
    assert js["group"] == "day" and [r["day"] for r in js["rows"]] == ["2027-11-10", "2027-11-11"]


# ---------- Pure unit tests: Returns (RPT-10) ----------
def test_returns_reconciles_all_groupings_and_totals():
    df = _returns_df(
        [100, "Shop One", "01711000001", 10, "Fast Wash", "FW-1", "no_demand", "sr:1", "Hasan", "01711000010", "Colony Bazar", "Sylhet", 1, 2, 100.0, "real"],
        [101, "Shop Two", "01711000002", 11, "Beli Soap", "BS-1", "damaged", "role:dealer", "Dealer", None, "Beanibazar", "Sylhet", 1, 3, 120.0, "simulated"],
        [101, "Shop Two", "01711000002", 10, "Fast Wash", "FW-1", "no_demand", "sr:2", "Hasan", "01711000020", "Beanibazar", "Habiganj", 1, 1, 50.0, "real"],
        [102, "Shop Three", None, 11, "Beli Soap", "BS-1", "other", "role:dealer", "Dealer", None, None, None, 1, 4, 160.0, "real"],
    )

    # Overall: 4 returns, 10 pcs, 430 value
    _, overall = build_returns(df, "", "overall")
    assert overall == [{"return_count": 4, "qty": 10, "value": 430.0, "source_tag": "simulated"}]

    # By reason
    _, by_reason = build_returns(df, "", "reason")
    assert [(r["reason"], r["return_count"], r["qty"], r["value"]) for r in by_reason] == [
        ("other", 1, 4, 160.0),
        ("no_demand", 2, 3, 150.0),
        ("damaged", 1, 3, 120.0),
    ]

    # By shop
    _, by_shop = build_returns(df, "", "shop")
    assert [(r["shop"], r["return_count"], r["qty"], r["value"]) for r in by_shop] == [
        ("Shop Two", 2, 4, 170.0),
        ("Shop Three", 1, 4, 160.0),
        ("Shop One", 1, 2, 100.0),
    ]

    # By product
    _, by_prod = build_returns(df, "", "product")
    assert [(r["product"], r["sku"], r["return_count"], r["qty"], r["value"]) for r in by_prod] == [
        ("Beli Soap", "BS-1", 2, 7, 280.0),
        ("Fast Wash", "FW-1", 2, 3, 150.0),
    ]

    # By person (two different SRs named Hasan stay separate via person_id!)
    _, by_person = build_returns(df, "", "person")
    assert [(r["person"], r["sr_phone"], r["return_count"], r["qty"], r["value"]) for r in by_person] == [
        ("Dealer", None, 2, 7, 280.0),
        ("Hasan", "01711000010", 1, 2, 100.0),
        ("Hasan", "01711000020", 1, 1, 50.0),
    ]

    # By area & region (NULL becomes "Not assigned")
    _, by_area = build_returns(df, "", "area")
    assert [(r["area"], r["return_count"], r["qty"], r["value"]) for r in by_area] == [
        ("Beanibazar", 2, 4, 170.0),
        ("Not assigned", 1, 4, 160.0),
        ("Colony Bazar", 1, 2, 100.0),
    ]
    _, by_region = build_returns(df, "", "region")
    assert [(r["region"], r["return_count"], r["qty"], r["value"]) for r in by_region] == [
        ("Sylhet", 2, 5, 220.0),
        ("Not assigned", 1, 4, 160.0),
        ("Habiganj", 1, 1, 50.0),
    ]

    # Every grouping sums to the exact same totals
    for g in RETURNS_GROUPS:
        _, rows = build_returns(df, "", g)
        assert sum(r["return_count"] for r in rows) == 4
        assert sum(r["qty"] for r in rows) == 10
        assert round(sum(r["value"] for r in rows), 2) == 430.0


def test_returns_search_empty_and_csv():
    df = _returns_df(
        [100, "Shop One", "+8801711000001", 10, "Fast Wash", "FW-1", "no_demand", "sr:1", "Hasan", "+8801711000010", "Colony Bazar", "Sylhet", 1, 2, 100.0, "real"],
        [101, "Shop Two", "+8801711000002", 11, "Beli Soap", "BS-1", "damaged", "role:dealer", "Dealer", None, "Beanibazar", "Habiganj", 1, 3, 120.0, "real"],
    )
    assert len(build_returns(df, "damaged", "reason")[1]) == 1
    assert len(build_returns(df, "01711000001", "shop")[1]) == 1
    assert len(build_returns(df, "habiganj", "region")[1]) == 1
    assert build_returns(df, "nobody", "overall")[1] == []
    assert build_returns(_returns_df(), "", "reason")[1] == []

    q = ReturnsQuery(D_START, D_END, "", "reason", "csv")
    resp = respond_returns(df, q)
    assert resp.media_type == "text/csv; charset=utf-8"
    body = list(csv.reader(io.StringIO(resp.body.decode("utf-8").lstrip("\ufeff"))))
    assert body[0] == ["Reason", "Returns", "Pieces", "Value", "Source"]
    assert len(body) == 3

    # JSON response + missing return_count column defaults to 1 per row
    js = respond_returns(df.drop(columns=["return_count"]), ReturnsQuery(D_START, D_END, "", "overall", "json"))
    assert js["rows"] == [{"return_count": 2, "qty": 5, "value": 220.0, "source_tag": "real"}]


# ---------- Live Postgres DB integration tests ----------
@pytest.fixture(scope="module")
def b6_world(world, eng):
    """Seed Company A & B liftings, orders/deliveries, returns and throwaway admin_units for 2027-11-10..2027-11-18."""
    tag, a, b = secrets.token_hex(3), world["a"], world["b"]
    dist_id, upa_id, uni_id = f"b6d-{tag}", f"b6u-{tag}", f"b6w-{tag}"
    dist_name, upa_name = f"Dist-{tag}", f"Upa-{tag}"

    with eng.begin() as c:
        def add(table, cid, **v):
            v = {"company_id": cid, "source_tag": "simulated", **v}
            got = c.execute(
                text(f"insert into {table} ({', '.join(v)}) values ({', '.join(':' + k for k in v)}) returning *"),
                v,
            )
            return got.mappings().one().get("id")

        # Always create a throwaway district -> upazila -> union hierarchy so area/region work on an empty scratch DB
        c.execute(
            text("""
                insert into admin_units (id, level, name, parent_id, district_id, upazila_id, is_base_unit, stats, geom_tag)
                values
                  (:d, 'district', :dn, null, null, null, false, '{}', 'simulated'),
                  (:u, 'upazila',  :un, :d,   :d,   null, false, '{}', 'simulated'),
                  (:w, 'union',    :wn, :u,   :d,   :u,   true,  '{}', 'simulated')
            """),
            {"d": dist_id, "dn": dist_name, "u": upa_id, "un": upa_name, "w": uni_id, "wn": f"Union-{tag}"},
        )

        # Company A entities
        d_alpha = add("dealers", a, code=f"B6A-{tag}", name="Alpha Traders", area="Colony")
        d_beta = add("dealers", a, code=f"B6B-{tag}", name="Beta Enterprise", area="Upazila")
        p_wash = add("products", a, sku=f"B6-FW-{tag}", name="Fast Wash", case_size=12, ptr=50, attrs="{}")
        p_soap = add("products", a, sku=f"B6-BS-{tag}", name="Beli Soap", case_size=10, ptr=40, attrs="{}")
        p_pwdr = add("products", a, sku=f"B6-TP-{tag}", name="Tibet Powder", case_size=20, ptr=30, attrs="{}")

        sr_hasan = add("salesmen", a, ext_id=f"B6-H-{tag}", name="Hasan", phone=f"+88017{secrets.randbelow(10**8):08d}", attrs="{}")
        sr_karim = add("salesmen", a, ext_id=f"B6-K-{tag}", name="Karim", phone=f"+88018{secrets.randbelow(10**8):08d}", attrs="{}")

        shop1 = add("shops", a, source="upload", ext_id=f"B6-S1-{tag}", name="Mayer Doa Store",
                    phone="+8801711223344", union_or_ward_id=uni_id, upazila_id=upa_id, h3="h", gps_imputed=False, attrs="{}")
        shop2 = add("shops", a, source="upload", ext_id=f"B6-S2-{tag}", name="Bhai Bhai Store",
                    phone="+8801711223355", union_or_ward_id=uni_id, upazila_id=upa_id, h3="h", gps_imputed=False, attrs="{}")

        m_colony = add("markets", a, name="Colony Bazar", dealer_id=d_alpha)
        r_main = add("routes", a, market_id=m_colony, name="Main Road")
        add("route_shops", a, route_id=r_main, shop_id=shop1, seq=1)

        # Primary liftings (B2 3-product fixture + next week + out-of-range)
        add("liftings", a, day=D_START, dealer_id=d_alpha, product_id=p_wash, cartons=5, amount=None, source_tag="real")       # 5*12*50 = 3000
        add("liftings", a, day=D_START, dealer_id=d_alpha, product_id=p_soap, cartons=4, amount=1800, source_tag="real")       # override 1800
        add("liftings", a, day=D_START, dealer_id=d_alpha, product_id=p_pwdr, cartons=2, amount=None, source_tag="simulated")  # 2*20*30 = 1200
        add("liftings", a, day=D_NEXT_WEEK, dealer_id=d_beta, product_id=p_wash, cartons=3, amount=1800, source_tag="real")
        add("liftings", a, day=D_NEXT_WEEK, dealer_id=None, product_id=p_soap, cartons=1, amount=400, source_tag="estimated")
        add("liftings", a, day=D_BEFORE, dealer_id=d_alpha, product_id=p_wash, cartons=99, amount=99000, source_tag="real")    # outside window

        # Secondary orders & deliveries (B5 deliver 8 of 10 + full delivery + cancelled + undelivered)
        o1 = add("orders", a, order_no=f"B6-O1-{tag}", salesman_id=sr_hasan, shop_id=shop1, route_id=r_main,
                 dealer_id=d_alpha, order_day=D_START, delivery_day=D_START, status="part_delivered", source_tag="real")
        add("order_lines", a, order_id=o1, product_id=p_wash, qty=10, unit_price=55, delivered_qty=8, source_tag="real")       # 440
        add("order_lines", a, order_id=o1, product_id=p_soap, qty=5, unit_price=45, delivered_qty=5, source_tag="real")        # 225

        o2 = add("orders", a, order_no=f"B6-O2-{tag}", salesman_id=sr_karim, shop_id=shop2, route_id=None,
                 dealer_id=d_beta, order_day=D_NEXT_WEEK, delivery_day=D_NEXT_WEEK, status="delivered", source_tag="real")
        add("order_lines", a, order_id=o2, product_id=p_wash, qty=10, unit_price=55, delivered_qty=10, source_tag="real")      # 550

        o_cancel = add("orders", a, order_no=f"B6-OC-{tag}", salesman_id=sr_hasan, shop_id=shop1, route_id=r_main,
                       dealer_id=d_alpha, order_day=D_NEXT_WEEK, delivery_day=D_NEXT_WEEK, status="cancelled", source_tag="real")
        add("order_lines", a, order_id=o_cancel, product_id=p_wash, qty=100, unit_price=55, delivered_qty=100, source_tag="real")

        o_placed = add("orders", a, order_no=f"B6-OP-{tag}", salesman_id=sr_hasan, shop_id=shop1, route_id=r_main,
                       dealer_id=d_alpha, order_day=D_NEXT_WEEK, delivery_day=D_NEXT_WEEK, status="placed", source_tag="real")
        add("order_lines", a, order_id=o_placed, product_id=p_soap, qty=50, unit_price=45, delivered_qty=None, source_tag="real")

        # Returns (B5 kick-back + unlinked dealer return + SR return + out-of-range return)
        add("returns", a, day=D_START, shop_id=shop1, product_id=p_wash, qty=2, reason="no_demand",
            note="Shop had stock", order_id=o1, entered_role="dealer", source_tag="real")               # value 2*50 = 100
        add("returns", a, day=D_MID, shop_id=shop2, product_id=p_soap, qty=3, reason="damaged",
            note="Wet carton", order_id=None, entered_role="dealer", source_tag="simulated")            # value 3*40 = 120
        add("returns", a, day=D_NEXT_WEEK, shop_id=shop2, product_id=p_wash, qty=1, reason="no_demand",
            note=None, order_id=o2, entered_role="sr", source_tag="real")                               # value 1*50 = 50
        add("returns", a, day=D_BEFORE, shop_id=shop1, product_id=p_wash, qty=99, reason="damaged",
            note=None, order_id=None, entered_role="dealer", source_tag="real")                         # outside window

        # Company B entities (must stay invisible to Company A and vice versa)
        db1 = add("dealers", b, code=f"B6B-ONLY-{tag}", name="Other Co Dealer")
        pb1 = add("products", b, sku=f"B6B-SKU-{tag}", name="Other Product", case_size=10, ptr=100, attrs="{}")
        srb = add("salesmen", b, ext_id=f"B6B-SR-{tag}", name="Other SR", phone=f"+88019{secrets.randbelow(10**8):08d}", attrs="{}")
        shb = add("shops", b, source="upload", ext_id=f"B6B-SH-{tag}", name="Other Shop",
                  union_or_ward_id=uni_id, upazila_id=upa_id, h3="h", gps_imputed=False, attrs="{}")
        add("liftings", b, day=D_START, dealer_id=db1, product_id=pb1, cartons=2, amount=2000, source_tag="real")
        ob1 = add("orders", b, order_no=f"B6B-O1-{tag}", salesman_id=srb, shop_id=shb,
                  dealer_id=db1, order_day=D_START, delivery_day=D_START, status="delivered", source_tag="real")
        add("order_lines", b, order_id=ob1, product_id=pb1, qty=5, unit_price=100, delivered_qty=5, source_tag="real")
        add("returns", b, day=D_START, shop_id=shb, product_id=pb1, qty=1, reason="damaged",
            order_id=ob1, entered_role="dealer", source_tag="real")

    try:
        yield {**world, "tag": tag, "dist_name": dist_name, "upa_name": upa_name, "alpha_code": f"B6A-{tag}"}
    finally:
        with eng.begin() as c:
            for t in ("returns", "orders", "liftings", "route_shops", "routes", "markets", "shops", "salesmen", "products", "dealers"):
                c.execute(text(f"delete from {t} where company_id in (:a, :b)"), {"a": a, "b": b})
            c.execute(text("delete from admin_units where id in (:w, :u, :d)"), {"w": uni_id, "u": upa_id, "d": dist_id})


def _get(w, name, query="", h="h_a", dates=True):
    window = f"date_from={D_START}&date_to={D_END}&" if dates else ""
    r = w["client"].get(f"/trade/reports/{name}?{window}{query}", headers=w[h])
    assert r.status_code == 200, r.text
    return r


def test_db_primary_vs_secondary_all_groups_search_csv_and_tenancy(b6_world):
    # group=day (default)
    r_day = _get(b6_world, "primary-vs-secondary")
    assert r_day.json()["group"] == "day"
    assert [(r["day"], r["primary_cartons"], r["primary_value"], r["secondary_qty"], r["secondary_value"], r["gap_value"], r["secondary_pct"])
            for r in r_day.json()["rows"]] == [
        ("2027-11-10", 11.0, 6000.0, 13.0, 665.0, 5335.0, 11.1),
        ("2027-11-15", 4.0, 2200.0, 10.0, 550.0, 1650.0, 25.0),
    ]

    # group=week
    r_week = _get(b6_world, "primary-vs-secondary", "group=week").json()
    assert [(r["week"], r["primary_value"], r["secondary_value"]) for r in r_week["rows"]] == [
        ("2027-11-08", 6000.0, 665.0),
        ("2027-11-15", 2200.0, 550.0),
    ]

    # group=product
    r_prod = _get(b6_world, "primary-vs-secondary", "group=product").json()
    assert [(r["product"], r["primary_cartons"], r["primary_value"], r["secondary_qty"], r["secondary_value"])
            for r in r_prod["rows"]] == [
        ("Fast Wash", 8.0, 4800.0, 18.0, 990.0),
        ("Beli Soap", 5.0, 2200.0, 5.0, 225.0),
        ("Tibet Powder", 2.0, 1200.0, 0.0, 0.0),
    ]

    # group=dealer
    r_dealer = _get(b6_world, "primary-vs-secondary", "group=dealer").json()
    assert [(r["dealer"], r["primary_value"], r["secondary_value"]) for r in r_dealer["rows"]] == [
        ("Alpha Traders", 6000.0, 665.0),
        ("Beta Enterprise", 1800.0, 550.0),
        ("Not assigned", 400.0, 0.0),
    ]

    # group=overall
    r_all = _get(b6_world, "primary-vs-secondary", "group=overall").json()
    assert r_all["rows"] == [{
        "primary_cartons": 15.0,
        "primary_value": 8200.0,
        "secondary_qty": 23.0,
        "secondary_value": 1215.0,
        "gap_value": 6985.0,
        "secondary_pct": 14.8,
        "source_tag": "simulated",
    }]

    # Search by dealer code & product name
    assert [(r["dealer"], r["primary_value"]) for r in _get(b6_world, "primary-vs-secondary", f"group=dealer&q={b6_world['alpha_code']}").json()["rows"]] == [
        ("Alpha Traders", 6000.0),
    ]
    assert [(r["product"], r["secondary_qty"]) for r in _get(b6_world, "primary-vs-secondary", "group=product&q=fast").json()["rows"]] == [
        ("Fast Wash", 18.0),
    ]

    # CSV export
    csv_resp = _get(b6_world, "primary-vs-secondary", "group=dealer&format=csv")
    assert csv_resp.headers["content-type"].startswith("text/csv")
    rows = list(csv.reader(io.StringIO(csv_resp.text.lstrip("\ufeff"))))
    assert rows[0] == [
        "Dealer", "Code", "Primary cartons", "Primary value", "Secondary pieces",
        "Secondary value", "Gap value", "Secondary %", "Source",
    ]
    assert [r[0] for r in rows[1:]] == ["Alpha Traders", "Beta Enterprise", "Not assigned"]

    # Tenancy isolation: Company B sees only its own 2000 primary / 500 secondary
    b_rows = _get(b6_world, "primary-vs-secondary", "group=overall", h="h_b").json()["rows"]
    assert b_rows == [{
        "primary_cartons": 2.0,
        "primary_value": 2000.0,
        "secondary_qty": 5.0,
        "secondary_value": 500.0,
        "gap_value": 1500.0,
        "secondary_pct": 25.0,
        "source_tag": "real",
    }]


def test_db_returns_all_groups_search_csv_and_tenancy(b6_world):
    # group=reason (default)
    r_reason = _get(b6_world, "returns")
    assert r_reason.json()["group"] == "reason"
    assert [(r["reason"], r["return_count"], r["qty"], r["value"]) for r in r_reason.json()["rows"]] == [
        ("no_demand", 2, 3, 150.0),
        ("damaged", 1, 3, 120.0),
    ]

    # group=shop
    r_shop = _get(b6_world, "returns", "group=shop").json()
    assert [(r["shop"], r["return_count"], r["qty"], r["value"]) for r in r_shop["rows"]] == [
        ("Bhai Bhai Store", 2, 4, 170.0),
        ("Mayer Doa Store", 1, 2, 100.0),
    ]

    # group=product
    r_prod = _get(b6_world, "returns", "group=product").json()
    assert [(r["product"], r["return_count"], r["qty"], r["value"]) for r in r_prod["rows"]] == [
        ("Fast Wash", 2, 3, 150.0),
        ("Beli Soap", 1, 3, 120.0),
    ]

    # group=person (Hasan via Order 1, Dealer unlinked, Karim via Order 2)
    r_person = _get(b6_world, "returns", "group=person").json()
    assert [(r["person"], r["return_count"], r["qty"], r["value"]) for r in r_person["rows"]] == [
        ("Dealer", 1, 3, 120.0),
        ("Hasan", 1, 2, 100.0),
        ("Karim", 1, 1, 50.0),
    ]

    # group=area (Colony Bazar via route/market, upazila fallback for Shop 2)
    r_area = _get(b6_world, "returns", "group=area").json()
    assert [(r["area"], r["return_count"], r["qty"], r["value"]) for r in r_area["rows"]] == [
        (b6_world["upa_name"], 2, 4, 170.0),
        ("Colony Bazar", 1, 2, 100.0),
    ]

    # group=region (district from throwaway admin_units)
    r_region = _get(b6_world, "returns", "group=region").json()
    assert [(r["region"], r["return_count"], r["qty"], r["value"], r["source_tag"]) for r in r_region["rows"]] == [
        (b6_world["dist_name"], 3, 6, 270.0, "simulated"),
    ]

    # group=overall
    r_all = _get(b6_world, "returns", "group=overall").json()
    assert r_all["rows"] == [{"return_count": 3, "qty": 6, "value": 270.0, "source_tag": "simulated"}]

    # Search q (phone without +88, reason, district)
    assert [(r["shop"], r["qty"]) for r in _get(b6_world, "returns", "group=shop&q=01711223344").json()["rows"]] == [
        ("Mayer Doa Store", 2),
    ]
    assert [(r["reason"], r["qty"]) for r in _get(b6_world, "returns", "group=reason&q=damaged").json()["rows"]] == [
        ("damaged", 3),
    ]

    # CSV export
    csv_resp = _get(b6_world, "returns", "group=reason&format=csv")
    assert csv_resp.headers["content-type"].startswith("text/csv")
    rows = list(csv.reader(io.StringIO(csv_resp.text.lstrip("\ufeff"))))
    assert rows[0] == ["Reason", "Returns", "Pieces", "Value", "Source"]
    assert [r[0] for r in rows[1:]] == ["no_demand", "damaged"]

    # Tenancy isolation: Company B sees only its own 1 return (qty 1, value 100)
    b_rows = _get(b6_world, "returns", "group=overall", h="h_b").json()["rows"]
    assert b_rows == [{"return_count": 1, "qty": 1, "value": 100.0, "source_tag": "real"}]


@pytest.mark.parametrize("name, bad_group", [
    ("primary-vs-secondary", "shop"),
    ("returns", "dealer"),
])
def test_db_b6_access_and_validation(b6_world, name, bad_group):
    cl, url = b6_world["client"], f"/trade/reports/{name}"
    assert cl.get(url).status_code == 401
    assert cl.get(f"{url}?company_id={b6_world['a']}", headers=b6_world["h_admin"]).status_code == 403
    assert cl.get(f"{url}?company_id={b6_world['a']}", headers=b6_world["h_b"]).status_code == 403
    for role in ("production", "dealer", "sr"):
        app.dependency_overrides[current_user] = lambda role=role: Principal(
            uuid4(), None, role, b6_world["a"], "a",
            salesman_id=1 if role == "sr" else None,
            dealer_id=1 if role == "dealer" else None,
        )
        try:
            assert cl.get(url).status_code == 403, role
        finally:
            del app.dependency_overrides[current_user]
    assert cl.get(f"{url}?date_from=not-a-date", headers=b6_world["h_a"]).status_code == 422
    assert cl.get(f"{url}?group={bad_group}", headers=b6_world["h_a"]).status_code == 422
    assert cl.get(f"{url}?format=xml", headers=b6_world["h_a"]).status_code == 422
    assert cl.get(f"{url}?q=" + "x" * 101, headers=b6_world["h_a"]).status_code == 422
    assert _get(b6_world, name, "q=nobody").json()["rows"] == []
    # Default period is 7 days (date_to - date_from == 6 days)
    default_r = _get(b6_world, name, dates=False).json()
    assert (date.fromisoformat(default_r["date_to"]) - date.fromisoformat(default_r["date_from"])).days == 6
