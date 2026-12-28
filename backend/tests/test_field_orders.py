"""C3: SR order taking, failed pushes, returns and visit timing (endpoints, tenancy, roles). The clock is set by the test."""
import secrets
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import text

from app import clock
from app.field.checkin import BD
from app.main import app
from app.security import create_user

START = (91.8700, 24.9000)
SHOP_AT = (91.8710, 24.9000)  # about 100 m east of the start point
DAY0 = date(2027, 3, 1)


def bd(day: date, h: int, m: int = 0, s: int = 0) -> datetime:
    return datetime(day.year, day.month, day.day, h, m, s, tzinfo=BD).astimezone(timezone.utc)


def at(d, h, m=0, s=0):
    app.dependency_overrides[clock.now] = lambda: bd(d, h, m, s)


def rows(eng, sql, **p):
    with eng.connect() as c:
        return c.execute(text(sql), p).mappings().all()


@pytest.fixture(scope="module")
def f(world, eng):
    """Company A: dealer, market (assigned to Hasan and Rafi) with route R1 of shops s1..s3 in this order, another market
    with one shop, products. Company B: its own SR, market, shop and product. Plus a production and a dealer login."""
    pw, tag, out = world["pw"], secrets.token_hex(3), {"n": 0}
    out["dealer_phone"] = "017" + str(secrets.randbelow(10**8)).zfill(8)
    with eng.begin() as c:
        unit = c.execute(text("select id from admin_units order by id limit 1")).scalar()
        if unit is None:  # an empty reference table (no ETL data): add one unit; a loaded database is never touched
            unit = "test-c3-unit"
            c.execute(text("""insert into admin_units (id, level, name, district_id, is_base_unit, stats, geom_tag)
                              values (:u, 'ward', 'test c3', null, false, '{}', 'simulated') on conflict do nothing"""), {"u": unit})

        def one(sql, **p):
            return c.execute(text(sql), p).scalar()

        def shop(cid, name, k, lonlat=SHOP_AT):
            return one("""insert into shops (company_id, source, ext_id, name, owner_name, union_or_ward_id, upazila_id, h3,
                          gps_imputed, attrs, source_tag, geom) values (:c, 'upload', :e, :n, :o, :u, 'u', 'h',
                          false, '{}', 'simulated', st_setsrid(st_makepoint(:lon, :lat), 4326)) returning id""",
                       c=cid, e=f"{tag}-{k}", n=name, o=f"Owner {name}", u=unit, lon=lonlat[0], lat=lonlat[1])

        def market(cid, name, dealer=None):
            return one("""insert into markets (company_id, name, dealer_id, start_point, start_radius_m, work_start, source_tag)
                          values (:c, :n, :d, st_setsrid(st_makepoint(:lon, :lat), 4326), 100, '09:00', 'simulated')
                          returning id""", c=cid, n=name, d=dealer, lon=START[0], lat=START[1])

        def route(cid, mid, name="R1"):
            return one("insert into routes (company_id, market_id, name, source_tag) values (:c, :m, :n, 'simulated') "
                       "returning id", c=cid, m=mid, n=name)

        def product(cid, name, ptr, case=12):
            return one("""insert into products (company_id, sku, name, ptr, mrp, case_size, attrs, source_tag)
                          values (:c, :s, :n, :p, 99, :cs, '{}', 'simulated') returning id""",
                       c=cid, s=f"{name}-{tag}", n=name, p=ptr, cs=case)

        def sr(cid, name, k):
            sid = one("""insert into salesmen (company_id, ext_id, name, phone, attrs, source_tag)
                         values (:c, :e, :n, :p, '{}', 'simulated') returning id""",
                      c=cid, e=f"{name}-{tag}", n=name, p="017" + str(secrets.randbelow(10**8)).zfill(8))
            create_user(c, f"{name.lower()}-{tag}@test.local", pw, "sr", cid, salesman_id=sid)
            return sid, f"{name.lower()}-{tag}@test.local"

        a, b = world["a"], world["b"]
        out["dealer"] = one("insert into dealers (company_id, code, name, source_tag) values (:c, :k, 'Dealer', 'simulated') "
                            "returning id", c=a, k=f"C3-{tag}")
        out["market"], out["market2"], out["market_b"] = market(a, "Colony Bazar", out["dealer"]), market(a, "Other"), market(b, "Zindabazar")
        out["no_dealer_market"] = market(a, "Orphan")
        out["route"], out["route2"], out["route_b"] = route(a, out["market"]), route(a, out["market2"]), route(b, out["market_b"])
        out["route_orphan"] = route(a, out["no_dealer_market"])
        out["shops"] = [shop(a, f"Shop {k}", k) for k in (1, 2, 3)]
        out["other_shop"], out["shop_b"], out["orphan_shop"] = shop(a, "Far shop", "far"), shop(b, "Bela shop", "b"), shop(a, "Orphan shop", "o")
        # inserted out of route order on purpose: the list must follow seq, not insertion
        for seq, sid in ((2, out["shops"][1]), (1, out["shops"][0]), (3, out["shops"][2])):
            c.execute(text("insert into route_shops (route_id, shop_id, company_id, seq, source_tag) values (:r, :s, :c, :q, 'simulated')"),
                      dict(r=out["route"], s=sid, c=a, q=seq))
        for r, s, cid in ((out["route2"], out["other_shop"], a), (out["route_b"], out["shop_b"], b), (out["route_orphan"], out["orphan_shop"], a)):
            c.execute(text("insert into route_shops (route_id, shop_id, company_id, seq, source_tag) values (:r, :s, :c, 1, 'simulated')"),
                      dict(r=r, s=s, c=cid))
        out["p1"], out["p2"], out["p3"] = product(a, "Biscuit", 10.50), product(a, "Chips", 25), product(a, "Juice", 8, 24)
        out["p_free"], out["p_b"] = product(a, "Unpriced", None), product(b, "Other co", 5)
        out["hasan"], out["hasan_email"] = sr(a, "Hasan", 1)
        out["rafi"], out["rafi_email"] = sr(a, "Rafi", 2)
        out["bela"], out["bela_email"] = sr(b, "Bela", 3)
        create_user(c, f"prod-{tag}@test.local", pw, "production", a)
        create_user(c, f"dealer-{tag}@test.local", pw, "dealer", a, phone=out["dealer_phone"], dealer_id=out["dealer"])
    for k, who in (("hasan", out["hasan_email"]), ("rafi", out["rafi_email"]), ("bela", out["bela_email"]),
                   ("production", f"prod-{tag}@test.local"), ("dealer", out["dealer_phone"])):
        r = world["client"].post("/auth/login", json={"identifier": who, "password": pw})
        assert r.status_code == 200, r.text
        out[f"h_{k}"] = {"Authorization": f"Bearer {r.json()['access_token']}"}
    yield out
    app.dependency_overrides.pop(clock.now, None)


@pytest.fixture
def day(world, eng, f):
    """A fresh day with Hasan and Rafi on the market, Bela on company B's."""
    f["n"] += 1
    d = DAY0 + timedelta(days=f["n"])
    with eng.begin() as c:
        for cid, sid, mid in ((world["a"], f["hasan"], f["market"]), (world["a"], f["rafi"], f["market"]),
                              (world["b"], f["bela"], f["market_b"])):
            c.execute(text("insert into sr_assignments (salesman_id, day, company_id, market_id, source_tag) "
                           "values (:s, :d, :c, :m, 'simulated')"), dict(s=sid, d=d, c=cid, m=mid))
            c.execute(text("insert into attendance (salesman_id, day, company_id, checked_in_at, status, point, distance_m, source_tag) "
                           "values (:s, :d, :c, :at, 'on_time', st_setsrid(st_point(91.8, 24.9), 4326), 0, 'simulated')"), dict(s=sid, d=d, c=cid, at=bd(d, 8)))  # work has started
    return d


def open_visit(world, who, shop, **body):
    return world["client"].post("/field/sr/visits", json={"shop_id": shop, "lon": SHOP_AT[0], "lat": SHOP_AT[1]} | body, headers=who)


def end(world, who, visit_id, lines=(), **body):
    return world["client"].post(f"/field/sr/visits/{visit_id}/end", json={"lines": list(lines)} | body, headers=who)


def line(p, qty, refused=False):
    return {"product_id": p, "qty": qty, "refused": refused}


# ---- the flow -------------------------------------------------------------------------------------------------------------

def test_shops_come_in_route_order_with_their_status(world, f, day):
    at(day, 9, 0)
    r = world["client"].get("/field/sr/routes", headers=f["h_hasan"])
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["market"]["name"] == "Colony Bazar"
    [route] = j["routes"]
    assert [s["id"] for s in route["shops"]] == f["shops"]  # seq 1, 2, 3, not insertion order
    assert all(s["status"] is None for s in route["shops"])
    v = open_visit(world, f["h_hasan"], f["shops"][0]).json()
    shops = world["client"].get("/field/sr/routes", headers=f["h_hasan"]).json()["routes"][0]["shops"]
    assert (shops[0]["status"], shops[0]["visit_id"]) == ("open", v["id"]) and shops[1]["status"] is None


def test_order_with_three_lines_one_refused(world, eng, f, day):
    at(day, 10, 0)
    v = open_visit(world, f["h_hasan"], f["shops"][0])
    assert v.status_code == 200, v.text
    at(day, 10, 17, 30)
    r = end(world, f["h_hasan"], v.json()["id"], [line(f["p1"], 10), line(f["p2"], 4, refused=True), line(f["p3"], 6)])
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["minutes"] == 17.5 and j["failed_today"] == 1
    assert j["order"]["status"] == "requested" and j["order"]["total"] == pytest.approx(10 * 10.5 + 6 * 8)
    [o] = rows(eng, "select * from orders where salesman_id = :s and order_day = :d", s=f["hasan"], d=day)
    assert (o["dealer_id"], o["delivery_day"], o["route_id"], o["shop_id"]) == (f["dealer"], day + timedelta(days=1), f["route"], f["shops"][0])
    assert o["order_no"] == j["order"]["order_no"] and o["status"] == "requested"
    lines = rows(eng, "select product_id, qty, unit_price from order_lines where order_id = :o order by product_id", o=o["id"])
    assert [(x["product_id"], x["qty"], float(x["unit_price"])) for x in lines] == [(f["p1"], 10, 10.5), (f["p3"], 6, 8.0)]
    [fp] = rows(eng, "select product_id, qty, order_id, visit_id, day from failed_pushes where salesman_id = :s", s=f["hasan"])
    assert (fp["product_id"], fp["qty"], fp["order_id"], fp["day"]) == (f["p2"], 4, o["id"], day)
    [vis] = rows(eng, "select * from visits where id = :v", v=v.json()["id"])
    assert vis["left_at"] - vis["visit_ts"] == timedelta(minutes=17, seconds=30)
    assert (vis["order_id"], vis["productive"], vis["lines"], vis["planned_min"]) == (o["id"], True, 2, 20)
    assert vis["distance_m"] == pytest.approx(0, abs=1) and vis["arrive_point"] is not None
    # it waits for the dealer's answer, as an order from the shop's own phone does
    assert len(rows(eng, "select 1 from orders where dealer_id = :d and delivery_day = :t and status = 'requested'",
                    d=f["dealer"], t=day + timedelta(days=1))) >= 1


def test_price_and_order_time_come_from_the_server_not_the_phone(world, eng, f, day):
    at(day, 10, 0)
    v = open_visit(world, f["h_hasan"], f["shops"][0]).json()
    r = end(world, f["h_hasan"], v["id"], [{"product_id": f["p1"], "qty": 2, "unit_price": 0.01, "refused": False}],
            order_day="2020-01-01", delivery_day="2020-01-02", dealer_id=999999, salesman_id=f["rafi"], status="delivered")
    assert r.status_code == 200, r.text
    [o] = rows(eng, "select * from orders where salesman_id = :s and order_day = :d", s=f["hasan"], d=day)
    assert (o["status"], o["dealer_id"]) == ("requested", f["dealer"])
    assert float(rows(eng, "select unit_price from order_lines where order_id = :o", o=o["id"])[0]["unit_price"]) == 10.5


def test_all_refused_is_a_cancelled_order_and_only_failed_pushes(world, eng, f, day):
    at(day, 10)
    v = open_visit(world, f["h_hasan"], f["shops"][1]).json()
    r = end(world, f["h_hasan"], v["id"], [line(f["p1"], 3, True), line(f["p2"], 1, True)])
    assert r.status_code == 200 and r.json()["order"]["status"] == "cancelled" and r.json()["failed_today"] == 2
    [o] = rows(eng, "select id, status from orders where salesman_id = :s and order_day = :d", s=f["hasan"], d=day)
    assert o["status"] == "cancelled"
    assert rows(eng, "select 1 from order_lines where order_id = :o", o=o["id"]) == []
    assert len(rows(eng, "select 1 from failed_pushes where order_id = :o", o=o["id"])) == 2


def test_cancel_marks_every_line_refused(world, eng, f, day):
    at(day, 10)
    v = open_visit(world, f["h_hasan"], f["shops"][1]).json()
    r = end(world, f["h_hasan"], v["id"], [line(f["p1"], 3), line(f["p2"], 1)], cancel=True)
    assert r.json()["order"]["status"] == "cancelled"
    assert len(rows(eng, "select 1 from failed_pushes where salesman_id = :s and day = :d", s=f["hasan"], d=day)) == 2


def test_no_order_ends_the_visit_and_writes_no_order(world, eng, f, day):
    at(day, 10)
    v = open_visit(world, f["h_hasan"], f["shops"][2]).json()
    at(day, 10, 4)
    r = end(world, f["h_hasan"], v["id"])
    assert r.status_code == 200 and r.json()["order"] is None and r.json()["minutes"] == 4
    [vis] = rows(eng, "select left_at, productive, lines, order_id from visits where id = :v", v=v["id"])
    assert vis["left_at"] == bd(day, 10, 4) and vis["productive"] is False and vis["order_id"] is None
    assert rows(eng, "select 1 from orders where salesman_id = :s and order_day = :d", s=f["hasan"], d=day) == []
    assert rows(eng, "select 1 from alerts where salesman_id = :s and day = :d and kind = 'failed_push'", s=f["hasan"], d=day) == []
    assert world["client"].get("/field/sr/routes", headers=f["h_hasan"]).json()["routes"][0]["shops"][2]["status"] == "no_order"


def test_one_failed_push_alert_per_sr_per_day_and_its_count_grows(world, eng, f, day):
    at(day, 10)
    v1 = open_visit(world, f["h_hasan"], f["shops"][0]).json()
    end(world, f["h_hasan"], v1["id"], [line(f["p1"], 1, True), line(f["p2"], 1, True), line(f["p3"], 1)])
    [a] = rows(eng, "select detail, market_id, seen_at from alerts where salesman_id = :s and day = :d and kind = 'failed_push'",
               s=f["hasan"], d=day)
    assert a["detail"]["count"] == 2 and a["market_id"] == f["market"]
    with eng.begin() as c:  # the manager read it; a new refusal must show up again
        c.execute(text("update alerts set seen_at = now() where salesman_id = :s and day = :d"), dict(s=f["hasan"], d=day))
    at(day, 11)
    v2 = open_visit(world, f["h_hasan"], f["shops"][1]).json()
    end(world, f["h_hasan"], v2["id"], [line(f["p3"], 5, True)])
    [a] = rows(eng, "select detail, seen_at from alerts where salesman_id = :s and day = :d and kind = 'failed_push'", s=f["hasan"], d=day)
    assert a["detail"]["count"] == 3 and a["seen_at"] is None
    # another SR the same day has their own alert
    v3 = open_visit(world, f["h_rafi"], f["shops"][2]).json()
    end(world, f["h_rafi"], v3["id"], [line(f["p1"], 1, True)])
    assert len(rows(eng, "select 1 from alerts where day = :d and kind = 'failed_push' and market_id = :m", d=day, m=f["market"])) == 2


def test_opening_the_same_shop_twice_gives_the_same_visit(world, eng, f, day):
    at(day, 10)
    first = open_visit(world, f["h_hasan"], f["shops"][0]).json()
    at(day, 10, 5)
    assert open_visit(world, f["h_hasan"], f["shops"][0]).json()["id"] == first["id"]
    assert len(rows(eng, "select 1 from visits where salesman_id = :s and visit_ts >= :t", s=f["hasan"], t=bd(day, 0))) == 1


def test_a_visit_from_an_upload_is_left_alone(world, eng, f, day):
    with eng.begin() as c:
        up = c.execute(text("""insert into visits (company_id, salesman_id, shop_id, visit_ts, productive, lines, source_tag)
                               values (:c, :s, :h, :t, true, 3, 'real') returning id"""),
                       dict(c=world["a"], s=f["hasan"], h=f["shops"][0], t=bd(day, 9))).scalar()
    at(day, 10)
    v = open_visit(world, f["h_hasan"], f["shops"][0]).json()
    assert v["id"] != up
    end(world, f["h_hasan"], v["id"])
    [row] = rows(eng, "select left_at, lines, productive, arrive_point from visits where id = :v", v=up)
    assert (row["left_at"], row["lines"], row["productive"], row["arrive_point"]) == (None, 3, True, None)


def test_ending_a_visit_twice_is_refused_and_writes_one_order(world, eng, f, day):
    at(day, 10)
    v = open_visit(world, f["h_hasan"], f["shops"][0]).json()
    assert end(world, f["h_hasan"], v["id"], [line(f["p1"], 1)]).status_code == 200
    again = end(world, f["h_hasan"], v["id"], [line(f["p1"], 1)])
    assert again.status_code == 409 and "already" in again.json()["detail"]
    assert len(rows(eng, "select 1 from orders where salesman_id = :s and order_day = :d", s=f["hasan"], d=day)) == 1


def test_order_numbers_are_unique_and_the_second_visit_gets_its_own_order(world, eng, f, day):
    at(day, 10)
    nos = []
    for shop in f["shops"][:2]:
        v = open_visit(world, f["h_hasan"], shop).json()
        nos.append(end(world, f["h_hasan"], v["id"], [line(f["p1"], 1)]).json()["order"]["order_no"])
    assert len(set(nos)) == 2 and all(n.startswith(f"{day:%y%m%d}-") for n in nos)


# ---- rules ----------------------------------------------------------------------------------------------------------------

def test_a_shop_of_another_market_cannot_be_visited_or_ordered_for(world, eng, f, day):
    at(day, 10)
    r = open_visit(world, f["h_hasan"], f["other_shop"])
    assert r.status_code == 403 and "not on your market" in r.json()["detail"]
    assert open_visit(world, f["h_hasan"], f["shop_b"]).status_code == 403  # another company's shop
    assert rows(eng, "select 1 from visits where salesman_id = :s and visit_ts >= :t", s=f["hasan"], t=bd(day, 0)) == []


def test_no_market_assigned_today_is_a_conflict_with_a_clear_message(world, f, day):
    at(day + timedelta(days=400), 10)
    r = open_visit(world, f["h_hasan"], f["shops"][0])
    assert r.status_code == 409 and "No market is assigned" in r.json()["detail"]
    assert world["client"].get("/field/sr/routes", headers=f["h_hasan"]).json() == {"day": str(day + timedelta(days=400)), "market": None, "routes": []}


def test_the_market_without_a_dealer_cannot_take_an_order_but_a_no_order_visit_ends(world, eng, f, day):
    with eng.begin() as c:
        c.execute(text("update sr_assignments set market_id = :m where salesman_id = :s and day = :d"),
                  dict(m=f["no_dealer_market"], s=f["hasan"], d=day))
    at(day, 10)
    v = open_visit(world, f["h_hasan"], f["orphan_shop"]).json()
    r = end(world, f["h_hasan"], v["id"], [line(f["p1"], 1)])
    assert r.status_code == 409 and "no dealer" in r.json()["detail"]
    assert rows(eng, "select left_at from visits where id = :v", v=v["id"])[0]["left_at"] is None  # nothing half-written
    assert end(world, f["h_hasan"], v["id"]).status_code == 200


def test_a_product_of_another_company_or_without_a_price_is_refused(world, eng, f, day):
    at(day, 10)
    v = open_visit(world, f["h_hasan"], f["shops"][0]).json()
    for p in (f["p_b"], 987654321, f["p_free"]):
        assert end(world, f["h_hasan"], v["id"], [line(f["p1"], 1), line(p, 1)]).status_code == 422
    assert rows(eng, "select left_at from visits where id = :v", v=v["id"])[0]["left_at"] is None


@pytest.mark.parametrize("lines", [[{"product_id": 1, "qty": 0}], [{"product_id": 1, "qty": -1}], [{"product_id": 1, "qty": 1.5}],
                                   [{"qty": 1}], [{"product_id": "x", "qty": 1}], "nope"])
def test_bad_lines_are_422(world, f, day, lines):
    at(day, 10)
    v = open_visit(world, f["h_hasan"], f["shops"][0]).json()
    assert world["client"].post(f"/field/sr/visits/{v['id']}/end", json={"lines": lines}, headers=f["h_hasan"]).status_code == 422


def test_the_same_product_twice_is_422(world, f, day):
    at(day, 10)
    v = open_visit(world, f["h_hasan"], f["shops"][0]).json()
    assert end(world, f["h_hasan"], v["id"], [line(f["p1"], 1), line(f["p1"], 2)]).status_code == 422


@pytest.mark.parametrize("body", [{}, {"shop_id": "x", "lon": 1, "lat": 1}, {"shop_id": 1, "lon": 200, "lat": 1},
                                  {"shop_id": 1, "lon": 1, "lat": -91}, {"shop_id": 1, "lon": 1}])
def test_open_visit_needs_a_shop_and_a_position(world, f, day, body):
    assert world["client"].post("/field/sr/visits", json=body, headers=f["h_hasan"]).status_code == 422


def test_ending_someone_elses_visit_or_a_missing_one_is_404(world, eng, f, day):
    at(day, 10)
    v = open_visit(world, f["h_hasan"], f["shops"][0]).json()
    assert end(world, f["h_rafi"], v["id"], [line(f["p1"], 1)]).status_code == 404
    assert end(world, f["h_bela"], v["id"]).status_code == 404
    assert end(world, f["h_hasan"], 2**40).status_code == 404
    assert rows(eng, "select left_at from visits where id = :v", v=v["id"])[0]["left_at"] is None


def test_a_visit_from_an_earlier_day_cannot_be_ended_today(world, f, day):
    at(day, 10)
    v = open_visit(world, f["h_hasan"], f["shops"][0]).json()
    at(day + timedelta(days=1), 10)
    r = end(world, f["h_hasan"], v["id"])
    assert r.status_code == 409 and "earlier day" in r.json()["detail"]


def test_products_list_shows_only_priced_products_of_my_company(world, f, day):
    r = world["client"].get("/field/sr/products", headers=f["h_hasan"])
    assert r.status_code == 200
    ids = {p["id"]: p for p in r.json()}
    assert f["p1"] in ids and f["p_free"] not in ids and f["p_b"] not in ids
    assert ids[f["p1"]]["price"] == 10.5 and ids[f["p3"]]["case_size"] == 24


def test_routes_and_visit_status_are_per_sr(world, f, day):
    at(day, 10)
    open_visit(world, f["h_hasan"], f["shops"][0])
    rafi = world["client"].get("/field/sr/routes", headers=f["h_rafi"]).json()["routes"][0]["shops"]
    assert all(s["status"] is None and s["visit_id"] is None for s in rafi)
    bela = world["client"].get("/field/sr/routes", headers=f["h_bela"]).json()
    assert bela["market"]["name"] == "Zindabazar" and [s["name"] for s in bela["routes"][0]["shops"]] == ["Bela shop"]


# ---- returns --------------------------------------------------------------------------------------------------------------

def give_back(world, who, shop, product, qty=2, reason="damaged", **body):
    return world["client"].post("/field/sr/returns", json=dict(shop_id=shop, product_id=product, qty=qty, reason=reason, **body), headers=who)


def test_sr_return_is_stored_with_reason_note_and_role(world, eng, f, day):
    at(day, 12)
    r = give_back(world, f["h_hasan"], f["shops"][0], f["p1"], 3, "expired_or_near_expiry", note="melted in the sun")
    assert r.status_code == 200, r.text
    [row] = rows(eng, "select * from returns where id = :i", i=r.json()["id"])
    assert (row["entered_role"], row["reason"], row["note"], row["qty"], row["day"], row["shop_id"], row["order_id"]) == \
           ("sr", "expired_or_near_expiry", "melted in the sun", 3, day, f["shops"][0], None)
    assert row["entered_by"] is not None and row["source_tag"] == "real"


def test_return_reason_must_be_on_the_list_and_qty_positive(world, eng, f, day):
    at(day, 12)
    for body in (dict(reason="because"), dict(reason=""), dict(qty=0), dict(qty=-4), dict(qty=1.5), dict(note="x" * 501)):
        r = give_back(world, f["h_hasan"], f["shops"][0], f["p1"], **({"qty": 1, "reason": "damaged"} | body))
        assert r.status_code == 422, body
    assert rows(eng, "select 1 from returns where day = :d", d=day) == []


def test_return_for_a_shop_outside_my_market_or_another_company_is_refused(world, f, day):
    at(day, 12)
    assert give_back(world, f["h_hasan"], f["other_shop"], f["p1"]).status_code == 403
    assert give_back(world, f["h_hasan"], f["shop_b"], f["p1"]).status_code == 403
    assert give_back(world, f["h_hasan"], f["shops"][0], f["p_b"]).status_code == 422
    assert give_back(world, f["h_hasan"], f["shops"][0], 987654321).status_code == 422


# ---- roles and tenancy ----------------------------------------------------------------------------------------------------

ENDPOINTS = [("get", "/field/sr/routes", None), ("get", "/field/sr/products", None),
             ("post", "/field/sr/visits", {"shop_id": 1, "lon": 91.8, "lat": 24.9}),
             ("post", "/field/sr/visits/1/end", {"lines": []}),
             ("post", "/field/sr/returns", {"shop_id": 1, "product_id": 1, "qty": 1, "reason": "damaged"})]


@pytest.mark.parametrize("method,path,body", ENDPOINTS)
def test_not_signed_in_is_401(world, method, path, body):
    assert getattr(world["client"], method)(path, **({"json": body} if body else {})).status_code == 401


@pytest.mark.parametrize("who", ["h_a", "h_production", "h_dealer", "h_admin"])
@pytest.mark.parametrize("method,path,body", ENDPOINTS)
def test_only_the_sr_role_may_use_them(world, f, who, method, path, body):
    h = f.get(who) or world[who]
    assert getattr(world["client"], method)(path, headers=h, **({"json": body} if body else {})).status_code == 403
