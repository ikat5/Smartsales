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
    return {"company_id": str(cid)}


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


def test_hotspot_preview_is_estimated_and_checks_features(world, demo):
    cl, h = world["client"], world["h_admin"]
    pid = cl.get("/products", headers=h, params=demo).json()[0]["id"]
    base = cl.get("/engines/hotspots", headers=h, params=dict(demo, product_id=pid)).json()
    w = dict(base["weights"])
    first = next(iter(w))
    w[first] = round(w[first] + 0.3, 2)
    r = cl.post("/engines/hotspots/preview", headers=h, params=demo, json={"product_id": pid, "weights": w})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["tag"] == "estimated" and len(out["h3"]) == len(out["potential"]) > 0
    bad = cl.post("/engines/hotspots/preview", headers=h, params=demo, json={"product_id": pid, "weights": {"no_such": 1}})
    assert bad.status_code == 422


def test_route_day_has_before_and_after_on_same_shops(world, demo):
    cl, h = world["client"], world["h_admin"]
    allr = cl.get("/engines/routes", headers=h, params=demo).json()
    t = allr["territories"][0]["territory_id"]
    r = cl.get("/engines/routes", headers=h, params=dict(demo, territory_id=t, week=1, day=1)).json()
    d = r["day"]
    shops = lambda legs: sorted(x["shop_id"] for x in legs if x["shop_id"] is not None)  # noqa: E731
    assert d["after"] and shops(d["after"]) == shops(d["before"])
    one = r["routes"][0]
    assert one["km"] <= one["baseline_km"] + 1e-6
    miss = cl.get("/engines/routes", headers=h, params=dict(demo, territory_id="Z-99", week=1, day=1))
    assert miss.status_code == 404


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
