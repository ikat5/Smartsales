"""Supply network for the maps: real links only, honest distances, and who could supply a new place."""
import secrets
from datetime import date

import pytest
from sqlalchemy import text

from app.trade import supply as S

UNITS = [dict(name="Alpha", kind="upazila", lon=91.0, lat=24.0, upazila="Alpha", district="D"),
         dict(name="Beta", kind="upazila", lon=92.0, lat=25.0, upazila="Beta", district="D"),
         dict(name="Twin", kind="union", lon=91.1, lat=24.1, upazila="Alpha", district="D"),
         dict(name="Twin", kind="union", lon=92.1, lat=25.1, upazila="Beta", district="D")]
LOCAL = [dict(name="Old Bazar", kind="bazar", lon=91.5, lat=24.5, upazila="Alpha", district="D"),
         dict(name="Alpha", kind="village", lon=90.0, lat=23.0, upazila="Beta", district="D")]
IDX = S.place_index(UNITS, LOCAL)
FACTORY = dict(name="Factory", kind="factory", address="X", lon=91.0, lat=24.0)


def dealer(i=1, **o):
    return dict(id=i, code=f"D{i}", name=f"Dealer {i}", area=None, address=None, phone=None, source_tag="real") | o


def shop(i, lon, lat=24.0, dealer_id=None, market_id=None, **o):
    return dict(id=i, name=f"Shop {i}", lon=lon, lat=lat, dealer_id=dealer_id, market_id=market_id) | o


@pytest.mark.parametrize("d, want", [
    (dict(address="12 Main Road, old bazar, Alpha"), (91.5, 24.5)),  # the bazar before its upazila
    (dict(area="ALPHA"), (91.0, 24.0)),  # the upazila before a village of the same name
    (dict(address="Twin, Beta"), (92.1, 25.1)),  # two unions of one name: the written upazila decides
])
def test_dealer_is_placed_by_the_place_it_names(d, want):
    got = S.locate_dealer(dealer(**d), IDX, [])
    assert (got["lon"], got["lat"]) == want and got["location"] == "approximate" and "exact place is not stored" in got["location_note"]


def test_dealer_falls_back_to_its_shops_then_to_nowhere():
    assert S.locate_dealer(dealer(area="Twin"), IDX, [(91.0, 24.0), (91.2, 24.2)])["lon"] == pytest.approx(91.1)
    none = S.locate_dealer(dealer(address=" , "), IDX, [])
    assert none["lon"] is None and none["location"] is None and "Not on the map" in none["location_note"]


def test_supplying_dealer_is_the_assigned_one_and_the_nearest_is_shown_apart():
    net = S.build(FACTORY, [], [dealer(1, area="Alpha"), dealer(2, area="Beta"), dealer(3)], [shop(1, 91.01, dealer_id=2, market_id=7), shop(2, 91.02)],
                  {7: ["Rahim"]}, IDX, {})
    a, b = net["shops"]
    assert a["dealer_id"] == 2 and a["nearest_dealer_id"] == 1 and a["dealer_leg"]["km"] > 100 and a["dealer_leg"]["kind"] == S.STRAIGHT
    assert a["salesmen"] == ["Rahim"] and a["nearest_dealer_km"] == pytest.approx(1.0, abs=0.1)
    assert b["dealer_id"] is None and b["dealer_leg"] is None and b["salesmen"] == []
    assert [d["shops"] for d in net["dealers"]] == [0, 1, 0] and net["dealers"][2]["factory_leg"] is None


def test_network_without_dealers_or_shops():
    net = S.build(FACTORY, [], [], [shop(1, 91.0)], {}, {}, {})
    assert net["shops"][0]["nearest_dealer_id"] is None
    assert S.build(FACTORY, [], [dealer(area="Alpha")], [], {}, IDX, {})["shops"] == []


def test_leg_uses_the_stored_road_only_while_both_ends_still_match():
    road = {("a", "b"): dict(km=12.34, path=[[91.0, 24.0], [91.05, 24.02], [91.1, 24.0]])}
    assert S.leg("a", "b", (91.0, 24.0), (91.1, 24.0), road) == dict(km=12.3, kind="road", path=road["a", "b"]["path"])
    moved = S.leg("a", "b", (91.0, 24.0), (91.3, 24.0), road)
    assert moved["kind"] == "straight line" and moved["path"] is None


def test_salesmen_of_the_nearest_assigned_day():
    d = date(2026, 12, 20)
    rows = [dict(market_id=1, day=date(2026, 12, 19), name="Past"), dict(market_id=1, day=date(2026, 12, 21), name="Next"),
            dict(market_id=2, day=d, name="B"), dict(market_id=2, day=d, name="A"), dict(market_id=2, day=date(2026, 12, 18), name="Old")]
    assert S.pick_salesmen(rows, d) == {1: ["Past"], 2: ["A", "B"]}


def test_opportunity_types():
    near = dealer(1, area="Alpha")
    def kind(shops, dealers=(near,), lon=91.05, depots=()):
        net = S.build(FACTORY, list(depots), list(dealers), shops, {}, IDX, {})
        return S.opportunity(lon, 24.0, net, 15, 40, 3)
    covered = kind([shop(1, 91.05, dealer_id=1), shop(2, 91.051)])
    assert covered["type"] == "dealer_nearby" and covered["shops_served"] == 1 and covered["shops_around"] == 2  # exactly half is enough
    assert kind([shop(1, 91.05, dealer_id=1), shop(2, 91.051), shop(3, 91.052)])["type"] == "dealer_insufficient"
    assert kind([])["type"] == "dealer_insufficient" and "none of your shops" in kind([])["advice"]
    direct = kind([], dealers=())
    assert direct["type"] == "direct_supply" and direct["dealer"] is None and direct["source"]["kind"] == "factory"
    far = kind([], lon=93.0)
    assert far["type"] == "no_dealer" and far["dealer"]["km"] > 15 and far["factory"]["km"] > 40
    depot = dict(FACTORY, name="Planned warehouse, P", kind="planned_warehouse", lon=93.01)
    assert kind([], lon=93.0, depots=[depot])["source"]["kind"] == "planned_warehouse"


def test_road_pairs_follow_the_chain_and_stay_inside_the_graph():
    net = S.build(dict(FACTORY, lon=80.0), [], [dealer(1, area="Alpha")], [shop(1, 91.01, dealer_id=1), shop(2, 91.02, dealer_id=1), shop(3, 91.03)], {}, IDX, {})
    pairs = [p[:2] for p in S.road_pairs(net, [[2, 1]], lambda lon, lat: lon > 90)]
    assert pairs == [("d1", "s1"), ("d1", "s2"), ("s2", "s1")]  # no factory leg from outside, no line to a shop without a dealer


def test_feature_contributions_add_up_to_the_engine_score():
    from app.routers.engines import contributions, intelligence
    from engines.data import load_yaml
    prof = load_yaml("hotspot_profiles.yaml")
    got = contributions({"a": 2.0, "b": -1.0}, {"a": 0.3, "b": -0.1, "c": 0.0}, {"a": "A"})
    assert [x["key"] for x in got] == ["a", "b"] and sum(x["value"] for x in got) == pytest.approx((0.3 * 2 + 0.1) / 0.4, abs=0.002)
    soap = intelligence(prof, prof["profiles"]["sachet_soap"], [dict(contributions=[dict(key="rural", value=0.2)])], False)
    by = {f["key"]: f for f in soap["features"]}
    assert by["affluence"]["direction"] == "less" and by["rural"]["in_top_places"] == 0.2 and soap["sales_used"]
    assert sum(f["share_pct"] for f in soap["features"]) == pytest.approx(100, abs=0.5)
    assert set(prof["features"]) == set(prof["feature_info"])  # every feature can be explained


# ---------- endpoint ----------
@pytest.fixture(scope="module")
def net(world, eng):
    tag = secrets.token_hex(3)
    with eng.begin() as c:
        unit = c.execute(text("select id, name from admin_units where level = 'upazila' order by id limit 1")).first()
        did = c.execute(text("insert into dealers (company_id, code, name, area, address, source_tag) values (:c, :k, 'Map Dealer', :a, 'Road 1', 'simulated') returning id"),
                        dict(c=world["a"], k=f"M{tag}", a=unit.name)).scalar()
        mid = c.execute(text("insert into markets (company_id, name, dealer_id, source_tag) values (:c, 'Map market', :d, 'simulated') returning id"), dict(c=world["a"], d=did)).scalar()
        rid = c.execute(text("insert into routes (company_id, market_id, name, source_tag) values (:c, :m, 'R', 'simulated') returning id"), dict(c=world["a"], m=mid)).scalar()
        shops = [c.execute(text("""insert into shops (company_id, source, ext_id, name, union_or_ward_id, upazila_id, h3, gps_imputed, attrs, source_tag, geom)
            values (:c, 'upload', :e, :e, :u, :u, 'h', false, '{}', 'simulated', st_setsrid(st_point(91.9, 24.9), 4326)) returning id"""),
                           dict(c=cid, e=f"map-{tag}-{i}", u=unit.id)).scalar() for i, cid in enumerate([world["a"], world["a"], world["b"]])]
        c.execute(text("insert into route_shops (company_id, route_id, shop_id, seq, source_tag) values (:c, :r, :s, 1, 'simulated')"), dict(c=world["a"], r=rid, s=shops[0]))
    yield dict(dealer=did, shops=shops)
    with eng.begin() as c:  # the test companies are shared with other files
        c.execute(text("delete from route_shops where route_id = :r"), {"r": rid})
        c.execute(text("delete from routes where id = :r"), {"r": rid})
        c.execute(text("delete from markets where id = :m"), {"m": mid})
        c.execute(text("delete from dealers where id = :d"), {"d": did})
        c.execute(text("delete from shops where id = any(:s)"), {"s": shops})


def test_supply_map_endpoint_links_tenancy_and_roles(world, net):
    cl = world["client"]
    r = cl.get("/trade/supply-map", headers=world["h_a"])
    assert r.status_code == 200, r.text
    got = r.json()
    by = {s["id"]: s for s in got["shops"]}
    assert by[net["shops"][0]]["dealer_id"] == net["dealer"] and by[net["shops"][1]]["dealer_id"] is None
    assert net["shops"][2] not in by
    d = next(d for d in got["dealers"] if d["id"] == net["dealer"])
    assert d["location"] == "approximate" and d["shops"] == 1 and d["factory_leg"]["kind"] == "straight line" and got["factory"]["kind"] == "factory"
    other = cl.get("/trade/supply-map", headers=world["h_b"]).json()
    assert net["dealer"] not in [d["id"] for d in other["dealers"]]
    assert cl.get("/trade/supply-map").status_code == 401
    assert cl.get("/trade/supply-map?paths=maybe", headers=world["h_a"]).status_code == 422
