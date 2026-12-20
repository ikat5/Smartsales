"""Phase 5: endpoints the frontend needs (geo units, hotspot preview, route day before/after) and helpers."""
import pandas as pd
import pytest
from sqlalchemy import text

from app import security
from app.routers.engines import _records
from engines.run import ENGINES, load_result


@pytest.fixture
def demo(world, eng):
    cid = eng.connect().execute(text("select id from companies where slug = 'demo'")).scalar()
    if cid is None or any(load_result(cid, e) is None for e in ENGINES):
        pytest.skip("demo results not precomputed")
    tok = world["client"].post("/auth/demo").json()["access_token"]
    return {"Authorization": f"Bearer {tok}"}


def test_records_decode_json_but_keep_plain_text():
    df = pd.DataFrame({"a": ['["x", 1]', "", "[not json", '{"k": 2}', None]}, dtype="str")
    out = [r["a"] for r in _records(df)]
    assert out[0] == ["x", 1] and out[1] == "" and out[2] == "[not json" and out[3] == {"k": 2}


def test_geo_units_need_login_and_give_geojson(world):
    cl, h = world["client"], world["h_a"]
    assert cl.get("/geo/units", params={"level": "district"}).status_code == 401
    r = cl.get("/geo/units", headers=h, params={"level": "district", "geometry": "false"})
    assert r.status_code == 200, r.text
    fc = r.json()
    assert fc["type"] == "FeatureCollection" and len(fc["features"]) >= 1
    p = fc["features"][0]["properties"]
    assert {"id", "name", "level", "zone", "pop_tag", "geom_tag"} <= p.keys() and p["level"] == "district"
    assert cl.get("/geo/units", headers=h, params={"level": "planet"}).status_code == 422


def test_a_unit_without_a_shape_is_left_out_and_does_not_break_the_map(eng, monkeypatch, tmp_path):
    import json
    from contextlib import nullcontext
    from types import SimpleNamespace

    from sqlalchemy import text

    from app.routers import geo
    with eng.connect() as c, c.begin() as tx:  # rolled back: other users of this database never see the unit
        c.execute(text("insert into admin_units (id, level, name, is_base_unit, stats, geom_tag) values ('t-noshape', 'district', 'No shape', false, '{}', 'simulated')"))
        monkeypatch.setattr(geo, "get_engine", lambda: SimpleNamespace(connect=lambda: nullcontext(c)))
        monkeypatch.setattr(geo, "DERIVED_DIR", tmp_path)
        monkeypatch.setattr(geo, "_version", lambda: "t")
        ids = [f["id"] for f in json.loads(geo._payload.__wrapped__("district", False))["features"]]
        tx.rollback()
    assert ids and "t-noshape" not in ids


def test_hotspot_preview_is_estimated_and_checks_features(world, demo):
    cl, h = world["client"], demo
    pid = cl.get("/products", headers=h).json()[0]["id"]
    base = cl.get("/engines/hotspots", headers=h, params={"product_id": pid}).json()
    w = dict(base["weights"])
    first = next(iter(w))
    w[first] = round(w[first] + 0.3, 2)
    r = cl.post("/engines/hotspots/preview", headers=h, json={"product_id": pid, "weights": w})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["tag"] == "estimated" and len(out["h3"]) == len(out["potential"]) > 0
    bad = cl.post("/engines/hotspots/preview", headers=h, json={"product_id": pid, "weights": {"no_such": 1}})
    assert bad.status_code == 422


def test_route_day_has_before_and_after_on_same_shops(world, demo):
    cl, h = world["client"], demo
    allr = cl.get("/engines/routes", headers=h).json()
    t = allr["territories"][0]["territory_id"]
    r = cl.get("/engines/routes", headers=h, params={"territory_id": t, "week": 1, "day": 1}).json()
    d = r["day"]
    shops = lambda legs: sorted(x["shop_id"] for x in legs if x["shop_id"] is not None)  # noqa: E731
    assert d["after"] and shops(d["after"]) == shops(d["before"])
    stops = [x for x in d["after"] if x["shop_id"] is not None] + d["dropped"]
    assert all(x["shop_name"] and x["area"] for x in stops)
    one = r["routes"][0]
    assert one["km"] <= one["baseline_km"] + 1e-6
    miss = cl.get("/engines/routes", headers=h, params={"territory_id": "Z-99", "week": 1, "day": 1})
    assert miss.status_code == 404


def test_maps_get_road_lines_that_start_and_end_at_the_stops(world, demo):
    cl, h = world["client"], demo
    r = cl.get("/engines/routes", headers=h).json()
    one = {"territory_id": r["territories"][0]["territory_id"], "week": 1, "day": 1}
    for net in ("normal", "monsoon"):
        legs = cl.get("/engines/routes", headers=h, params=dict(one, network=net)).json()["day"]["after"]
        lines = [x for x in legs if x["path"]]
        assert len(lines) == len(legs) and max(len(x["path"]) for x in lines) > 2
        for x in lines:
            assert x["path"][-1] == pytest.approx([x["lon"], x["lat"]], abs=1e-4)
    for d in (cl.get("/engines/distribution", headers=h).json(),
              cl.post("/engines/distribution/what-if", headers=h, json={"units_per_day": 8000}).json()):
        served = [p for p in d["places"] if p["site_id"] and p["site_id"] != p["place_id"]]
        assert served and all(p["path"] and len(p["path"]) > 2 for p in served)


def test_results_without_road_lines_still_open(world, demo, monkeypatch):
    """Results saved before road lines existed: the API answers without a path and the map joins the stops."""
    from app.routers import engines as E

    def old(cid, engine, tables=()):
        if {"paths", "links"} & set(tables):
            raise FileNotFoundError
        return load_result(cid, engine, tables)
    monkeypatch.setattr(E, "load_result", old)
    cl, h = world["client"], demo
    t = cl.get("/engines/routes", headers=h).json()["territories"][0]["territory_id"]
    r = cl.get("/engines/routes", headers=h, params={"territory_id": t, "week": 1, "day": 1})
    assert r.status_code == 200 and not any(x.get("path") for x in r.json()["day"]["after"])
    d = cl.get("/engines/distribution", headers=h)
    assert d.status_code == 200 and all(p["path"] is None for p in d.json()["places"])


def test_auth_cache_expires(monkeypatch):
    calls = []
    security.clear_auth_cache()
    monkeypatch.setattr(security, "AUTH_CACHE_SECONDS", 0.0)
    security._cached(("t", 1), lambda: calls.append(1) or "v")
    security._cached(("t", 1), lambda: calls.append(1) or "v")
    assert len(calls) == 2                       # 0 s TTL: always reloads
    monkeypatch.setattr(security, "AUTH_CACHE_SECONDS", 60.0)
    security.clear_auth_cache()
    for _ in range(3):
        assert security._cached(("t", 2), lambda: calls.append(1) or "v") == "v"
    assert len(calls) == 3                       # one load, then cached
    security.clear_auth_cache()
