"""OSRM provider for the normal network: answers, failures, graph fallback, units, and the monsoon staying on the graph.
Every HTTP answer is mocked: no server, Docker or internet needed."""
import json
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest
import requests

from engines import distribution as DI
from engines import roads
from engines import routes as R
from engines.data import load_yaml
from engines.roads import OsrmError

CFG = load_yaml("engines.yaml")
LON, LAT = 91.80, 24.80
KM = 1 / 110.574  # degrees of latitude in one km


def roads_cfg(**osrm) -> dict:
    return dict(CFG["roads"], min_component_nodes=1, osrm={**CFG["roads"]["osrm"], "enabled": True, **osrm})


@pytest.fixture
def graph(monkeypatch):
    """Four junctions 1 km apart on a north-south tertiary road (30 km/h = 2 min each); the middle part floods.
    The first part bends through a point to the east. Points and shops use junctions 0-2, ghats junctions 1 and 2."""
    lat = LAT + np.arange(4) * KM
    shape = [[LON, lat[0]], [LON + 0.002, (lat[0] + lat[1]) / 2], [LON, lat[1]], [LON, lat[2]], [LON, lat[1]],
             [LON, lat[2]], [LON, lat[3]]]
    g = dict(node_lon=np.full(4, LON), node_lat=lat, u=np.array([0, 2, 2]), v=np.array([1, 1, 3]), km=np.ones(3),
             flood=np.array([0.0, 1.0, 0.0]), cls=np.zeros(3, int), classes=np.array(json.dumps(["tertiary"])),
             shape=np.array(shape), shape_end=np.array([3, 5, 7]))
    monkeypatch.setattr(roads, "load_graph", lambda: g)
    roads.graph_network.cache_clear()
    yield SimpleNamespace(lon=np.full(3, LON), lat=lat[:3], ghats=json.dumps([[LON, lat[1]], [LON, lat[2]]]))
    roads.graph_network.cache_clear()


class FakeOsrm:
    """Stands in for requests.Session.get. Points are known by their latitude; 2 minutes and 1 km per step north."""

    def __init__(self, monkeypatch, snap_m=0.0, break_=None):
        self.calls, self.snap_m, self.break_ = [], snap_m, break_
        monkeypatch.setattr(requests.Session, "get", lambda s, url, **kw: self.get(url, **kw))

    def get(self, url, params=None, timeout=None):
        service, pts = url.split("/")[3], url.rsplit("/", 1)[1].split(";")
        self.calls.append((service, params, timeout))
        out = self.break_(service) if self.break_ else None
        if isinstance(out, Exception):
            raise out
        status, body = out or (200, getattr(self, service)([list(map(float, p.split(","))) for p in pts], params))
        return SimpleNamespace(status_code=status, ok=status < 400, json=lambda: json.loads(body) if isinstance(body, str) else body)

    def nearest(self, pts, params):
        return {"code": "Ok", "waypoints": [{"distance": 0}]}

    def table(self, pts, params):
        a, b = ([int(i) for i in params[k].split(";")] for k in ("sources", "destinations"))
        km = np.array([[abs(pts[i][1] - pts[j][1]) / KM for j in b] for i in a])
        return {"code": "Ok", "durations": (km * 120).tolist(), "distances": (km * 1000).tolist(),
                "sources": [{"distance": self.snap_m}] * len(a), "destinations": [{"distance": self.snap_m}] * len(b)}

    def route(self, pts, params):
        mid = [pts[0][0] + 0.003, (pts[0][1] + pts[1][1]) / 2]
        return {"code": "Ok", "routes": [{"geometry": {"type": "LineString", "coordinates": [pts[0], mid, pts[1]]}}]}


def net(metric="minutes", name="normal", ghats="[]", **osrm):
    return roads.network(name, json.dumps(roads_cfg(**osrm)), ghats, metric)


def test_osrm_answers_the_normal_network_in_minutes_and_km(graph, monkeypatch):
    osrm = FakeOsrm(monkeypatch, snap_m=100)
    n, k = net(), net("km")
    t, km = n.times(graph.lon, graph.lat), k.times(graph.lon, graph.lat)
    assert (n.provider, k.provider) == ("osrm", "osrm")
    # 240 s + 2 x 100 m access at 10 km/h (1.2 min); 2000 m + 200 m access: the units the graph uses
    assert t[0, 2] == pytest.approx(4 + 1.2, abs=0.01) and km[0, 2] == pytest.approx(2.2, abs=0.01)
    assert osrm.calls[-1][2] == (CFG["roads"]["osrm"]["connect_timeout_s"], CFG["roads"]["osrm"]["request_timeout_s"])


def test_osrm_and_graph_agree_on_units(graph, monkeypatch):
    """The fake server has the graph's own speed and distances, so both must give the same numbers."""
    FakeOsrm(monkeypatch)
    for metric in ("minutes", "km"):
        g = roads.graph_network("normal", json.dumps(roads_cfg()), "[]", metric)
        np.testing.assert_allclose(net(metric).times(graph.lon, graph.lat), g.times(graph.lon, graph.lat), atol=0.01)


def test_big_tables_are_split_and_reassembled(graph, monkeypatch):
    osrm = FakeOsrm(monkeypatch)
    lat = LAT + np.arange(7) * KM
    t = net(table_chunk=3).times(np.full(7, LON), lat, np.full(5, LON), lat[:5])
    np.testing.assert_allclose(t, 2.0 * np.abs(np.arange(7)[:, None] - np.arange(5)[None, :]), atol=0.01)
    assert sum(c[0] == "table" for c in osrm.calls) == 6  # 3 x 2 blocks


FAILURES = {
    "refused": requests.ConnectionError("refused"),
    "timeout": requests.ReadTimeout("slow"),
    "not json": (200, "<html>"),
    "error code": (400, {"code": "InvalidValue"}),
    "http 500": (500, {"code": "Ok"}),
    "missing matrix": (200, {"code": "Ok", "durations": [[0]]}),
    "wrong shape": (200, {"code": "Ok", "durations": [[0]], "distances": [[0]], "sources": [{"distance": 0}],
                          "destinations": [{"distance": 0}]}),
}


@pytest.mark.parametrize("why", FAILURES)
def test_failed_table_falls_back_to_the_graph(graph, monkeypatch, why):
    osrm = FakeOsrm(monkeypatch, break_=lambda service: FAILURES[why] if service == "table" else None)
    n = net()
    t = n.times(graph.lon, graph.lat)
    assert n.provider == "graph"
    assert t[0, 2] == pytest.approx(4.0, abs=0.01)  # the graph's answer, never zero
    n.times(graph.lon, graph.lat)
    assert sum(c[0] == "table" for c in osrm.calls) == 1  # stays on the graph: one timeout per run, not one per call


def test_osrm_down_or_disabled_gives_the_graph(graph, monkeypatch):
    osrm = FakeOsrm(monkeypatch, break_=lambda service: requests.ConnectionError("refused"))
    assert net().provider == "graph" and len(osrm.calls) == 1
    assert net(enabled=False).provider == "graph" and len(osrm.calls) == 1


def test_fallback_can_be_forbidden(graph, monkeypatch):
    FakeOsrm(monkeypatch, break_=lambda service: requests.ConnectionError("refused"))
    with pytest.raises(OsrmError):
        net(fallback_to_graph=False)


def test_unreachable_is_inf_not_zero(graph, monkeypatch):
    def null_pair(service):
        if service == "table":
            return 200, {"code": "Ok", "durations": [[0, None], [None, 0]], "distances": [[0, None], [None, 0]],
                         "sources": [{"distance": 0}] * 2, "destinations": [{"distance": 0}] * 2}
        return (400, {"code": "NoRoute"}) if service == "route" else None
    FakeOsrm(monkeypatch, break_=null_pair)
    n = net()
    t = n.times(graph.lon[:2], graph.lat[:2])
    assert np.isinf(t[0, 1]) and t[0, 0] == 0 and n.provider == "osrm"
    assert n.paths(graph.lon, graph.lat, [(0, 1)]) == {(0, 1): None}


def test_flipped_sign_on_one_segment_is_fixed_but_other_negatives_are_refused(graph, monkeypatch):
    def two(sec, m):
        ends = [{"distance": 0}] * 2
        return lambda service: (200, {"code": "Ok", "durations": [[0, sec], [sec, 0]], "distances": [[0, m], [m, 0]],
                                      "sources": ends, "destinations": ends}) if service == "table" else None
    FakeOsrm(monkeypatch, break_=two(0, -1.1))
    n = net("km")
    assert n.times(graph.lon[:2], graph.lat[:2])[0, 1] == pytest.approx(0.0011) and n.provider == "osrm"
    FakeOsrm(monkeypatch, break_=two(4, -50))
    n = net("km")
    assert n.times(graph.lon[:2], graph.lat[:2])[0, 1] == pytest.approx(1.0, abs=0.01) and n.provider == "graph"


def test_times_over_the_limit_are_unreachable_in_both(graph, monkeypatch):
    FakeOsrm(monkeypatch)
    g = roads.graph_network("normal", json.dumps(roads_cfg()))
    for n in (net(), g):
        t = n.times(graph.lon, graph.lat, limit=3.0)
        assert np.isfinite(t[0, 1]) and np.isinf(t[0, 2])


@pytest.mark.parametrize("name", ["monsoon", "monsoon_no_boat"])
def test_monsoon_networks_never_call_osrm(graph, monkeypatch, name):
    osrm = FakeOsrm(monkeypatch)
    n = net(name=name, ghats=graph.ghats)
    t = n.times(graph.lon, graph.lat)
    assert osrm.calls == [] and n.provider == "graph"
    boat = roads_cfg()["boat"]
    if name == "monsoon":  # the flooded road is gone; the boat between the ghats replaces it
        assert n.boat_edges == 1
        assert t[1, 2] == pytest.approx(boat["detour"] / boat["speed_kmh"] * 60, abs=0.05)
    else:  # no boat: the north side is cut off
        assert n.boat_edges == 0 and np.isinf(t[1, 2])


def test_paths_follow_the_road_not_a_straight_line(graph, monkeypatch):
    g = roads.graph_network("normal", json.dumps(roads_cfg()))
    out = g.paths(graph.lon, graph.lat, [(0, 2), (2, 0)])
    assert [round(LON + 0.002, 5), round(LAT + KM / 2, 5)] in out[0, 2]
    assert out[0, 2] == out[2, 0][::-1]
    assert out[0, 2][0] == [LON, LAT] and out[0, 2][-1][1] == pytest.approx(graph.lat[2], abs=1e-5)
    FakeOsrm(monkeypatch)
    road = net().paths(graph.lon, graph.lat, [(0, 1)])[0, 1]
    assert len(road) == 3 and road[1][0] == pytest.approx(LON + 0.003)


def _plan(graph, base_lon=LON):
    shops = pd.DataFrame({"shop_id": [1, 2], "tier": "A", "territory_id": "T1", "lon": LON, "lat": graph.lat[1:],
                          "recent_value_week": 5000.0})
    terr = pd.DataFrame({"territory_id": ["T1"], "base_lon": [base_lon], "base_lat": [LAT]})
    ghats = pd.DataFrame(json.loads(graph.ghats), columns=["lon", "lat"])
    cfg = dict(CFG["routes"], weeks=1, days_per_week=1, time_limit_s=0.1, visit_minutes=12, shift_minutes=480)
    return R.run(shops, terr, ghats, cfg, roads_cfg(), {"salesman_bdt_per_min": 2.0, "bike_bdt_per_km": 3.0}, workers=1)


def test_route_planner_on_osrm_records_the_provider(graph, monkeypatch):
    FakeOsrm(monkeypatch)
    _, routes, legs, paths = _plan(graph)
    by = routes.set_index("network")
    assert by.provider.to_dict() == {"normal": "osrm", "monsoon": "graph"} and set(legs.time_tag) == {"estimated"}
    assert by.visited["normal"] == 2 and by.km["normal"] == pytest.approx(4.0, abs=0.05)
    assert by.drive_min["normal"] == pytest.approx(8.0, abs=0.1)
    assert len(paths[(paths.network == "normal") & (paths.kind == "optimised")]) == 3  # base-1-2-base


def test_a_day_without_visits_costs_nothing(graph, monkeypatch):
    """The base is far from any road and the shift too short for a visit: the way to the road must not be booked."""
    FakeOsrm(monkeypatch, snap_m=20_000)
    _, routes, legs, paths = _plan(graph, base_lon=LON + 0.5)
    assert (routes.planned == 2).all() and (routes.visited == 0).all() and set(routes.network) == {"normal", "monsoon"}
    cost = ["km", "drive_min", "day_min", "bdt", "baseline_km", "baseline_day_min", "baseline_bdt", "km_saved", "bdt_saved"]
    assert (routes[cost] == 0).all(axis=None) and routes.dropped.map(len).eq(2).all()
    assert legs.empty and paths.empty and "kind" in legs


def test_minutes_and_km_always_share_one_source(graph, monkeypatch):
    """OSRM dies after the minutes table: the km must not come from the graph while the minutes stay OSRM's."""
    seen = []

    def dies(service):
        seen.append(service)
        return requests.ReadTimeout("gone") if seen.count("table") > 1 else None
    FakeOsrm(monkeypatch, break_=dies)
    _, routes, _, _ = _plan(graph)
    assert set(routes.provider) == {"graph"} and len(routes) == 2


def test_distribution_distances_and_lines(graph, monkeypatch):
    FakeOsrm(monkeypatch)
    km, src, lines = DI.road_km(graph.lon, graph.lat, json.dumps(roads_cfg()), 1.3, max_km=1.5)
    assert km[0, 2] == pytest.approx(2.0, abs=0.01) and src.startswith("OSRM") and "estimated" in src
    assert set(lines) == {(0, 1), (1, 0), (1, 2), (2, 1)}


def test_osrm_containers_keep_their_limits():
    from etl import osrm
    assert osrm.LIMITS == ["--memory=3g", "--memory-swap=3g", "--cpus=2"] and osrm.BIND.startswith("127.0.0.1:")
    assert CFG["roads"]["osrm"]["base_url"] == f"http://{osrm.BIND}"
