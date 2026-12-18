"""Road network for travel times: OSRM for the normal season, our own graph for the monsoon and as the fallback.

`network("normal", ...)` returns an `OsrmNetwork` when config/engines.yaml roads.osrm is enabled and the server answers
(`python -m etl.osrm serve`), else the graph `Network`. Both have the same `times()` and `paths()`, in the same units,
and name their source in `.provider`. OSRM's car speeds are tag `estimated`, like the class speeds of the graph.
The monsoon networks never use OSRM: they need the flooded-road cuts and boat edges that only the graph has.

Graph: `build()` scans the Geofabrik PBF once for drivable `highway` ways inside the Sylhet bbox and collapses them to a
junction graph (data/derived/roads/graph.npz, also kept in the database as blob roads/graph.npz). Travel time = length / speed for the road class (config/engines.yaml,
tag `estimated`). Two networks, like the two OSRM graphs in the spec:
  normal  : every road edge
  monsoon : road edges mostly inside cells flooded in 2022 are removed, and boat edges join ghats within reach
  (monsoon_no_boat: the same without boats; a leg is a boat leg when it is faster with boats.)
`Network.times()` gives an origin x destination minutes matrix (inf = no path, e.g. across a river without a road).
"""
from __future__ import annotations

import json
import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from functools import lru_cache, partial

import h3
import numpy as np
import requests
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.spatial import cKDTree
from shapely import LineString

from app import blobs
from app.config import DERIVED_DIR, RAW_DIR

GRAPH = DERIVED_DIR / "roads" / "graph.npz"
PBF = RAW_DIR / "osm" / "bangladesh-latest.osm.pbf"
NETWORKS = ("normal", "monsoon", "monsoon_no_boat")
SOURCE = {"osrm": "OSRM car routing (normal, estimated speeds)", "graph": "road graph (normal)"}
PATH_TOLERANCE_DEG = 0.00005  # about 5 m: drops map points nobody can see
L = logging.getLogger("engines.roads")


class OsrmError(RuntimeError):
    """OSRM is unreachable, timed out or sent something that is not a usable answer."""


def km_xy(lon, lat, lat0: float = 24.5) -> np.ndarray:
    """Equirectangular km coordinates (good to <1% over the division)."""
    lon, lat = np.asarray(lon, float), np.asarray(lat, float)
    return np.c_[lon * 111.320 * np.cos(np.radians(lat0)), lat * 110.574]


def haversine_km(lon1, lat1, lon2, lat2) -> np.ndarray:
    lon1, lat1, lon2, lat2 = map(np.radians, (lon1, lat1, lon2, lat2))
    a = np.sin((lat2 - lat1) / 2) ** 2 + np.cos(lat1) * np.cos(lat2) * np.sin((lon2 - lon1) / 2) ** 2
    return 6371.0 * 2 * np.arcsin(np.sqrt(a))


def build(bbox: list[float], classes: list[str], flood_share: dict[str, float], pbf=PBF) -> dict:
    """One PBF pass; keep ways of the given classes with a node in the bbox; collapse degree-2 nodes."""
    import osmium

    x0, y0, x1, y1 = bbox
    cls_idx = {c: i for i, c in enumerate(classes)}
    ways = []  # (class index, refs, lons, lats)
    fp = osmium.FileProcessor(str(pbf)).with_locations().with_filter(osmium.filter.KeyFilter("highway"))
    for obj in fp:
        if not obj.is_way():
            continue
        c = cls_idx.get(obj.tags.get("highway"))
        if c is None:
            continue
        nodes = [(n.ref, n.lon, n.lat) for n in obj.nodes if n.location.valid()]
        if len(nodes) < 2:
            continue
        arr = np.array(nodes, dtype=float)
        if not ((arr[:, 1] >= x0) & (arr[:, 1] <= x1) & (arr[:, 2] >= y0) & (arr[:, 2] <= y1)).any():
            continue
        ways.append((c, arr[:, 0].astype(np.int64), arr[:, 1], arr[:, 2]))
    refs, counts = np.unique(np.concatenate([w[1] for w in ways]), return_counts=True)
    junction = set(refs[counts > 1].tolist())
    loc = {}
    eu, ev, ekm, eflood, ecls, shapes = [], [], [], [], [], []
    for c, r, lon, lat in ways:
        seg = haversine_km(lon[:-1], lat[:-1], lon[1:], lat[1:])
        mid = [h3.latlng_to_cell(a, b, 8) for a, b in zip((lat[:-1] + lat[1:]) / 2, (lon[:-1] + lon[1:]) / 2)]
        wet = np.array([flood_share.get(m, 0.0) for m in mid])
        start, km, fl = 0, 0.0, 0.0
        loc[int(r[0])] = (lon[0], lat[0])
        for i in range(1, len(r)):
            km += seg[i - 1]
            fl += seg[i - 1] * wet[i - 1]
            if i == len(r) - 1 or int(r[i]) in junction:
                if r[i] != r[start]:
                    eu.append(int(r[start])); ev.append(int(r[i])); ekm.append(km)
                    eflood.append(fl / km if km > 0 else 0.0); ecls.append(c)
                    shapes.append(np.c_[lon[start:i + 1], lat[start:i + 1]])
                loc[int(r[i])] = (lon[i], lat[i])
                start, km, fl = i, 0.0, 0.0
    ids = np.array(sorted(loc), dtype=np.int64)
    pos = {n: i for i, n in enumerate(ids.tolist())}
    g = dict(node_osm=ids, node_lon=np.array([loc[n][0] for n in ids.tolist()]),
             node_lat=np.array([loc[n][1] for n in ids.tolist()]),
             u=np.array([pos[n] for n in eu], dtype=np.int32), v=np.array([pos[n] for n in ev], dtype=np.int32),
             km=np.array(ekm), flood=np.array(eflood), cls=np.array(ecls, dtype=np.int16),
             classes=np.array(json.dumps(classes)), bbox=np.array(bbox),
             shape=np.concatenate(shapes).astype(np.float32), shape_end=np.cumsum([len(x) for x in shapes]))
    GRAPH.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(GRAPH, **g)
    blobs.put_dir("roads", GRAPH.parent)
    load_graph.cache_clear()
    return {"nodes": len(ids), "edges": len(eu), "ways": len(ways),
            "km_total": round(float(np.sum(ekm)), 1)}


@lru_cache(maxsize=1)
def load_graph() -> dict:
    if not GRAPH.exists() and not blobs.get_dir("roads", GRAPH.parent):
        raise FileNotFoundError(f"{GRAPH} is missing: run `python -m engines.run roads` first")
    with np.load(GRAPH) as z:
        return {k: z[k] for k in z.files}


def _line(points) -> list[list[float]]:
    """Map line [[lon, lat], ...], simplified and rounded to 1 m."""
    return np.round(LineString(points).simplify(PATH_TOLERANCE_DEG).coords, 5).tolist()


@dataclass
class Network:
    name: str
    matrix: object            # csr, minutes, symmetric
    nodes: np.ndarray         # usable node indices (snap targets)
    tree: cKDTree
    access_kmh: float
    boat_edges: int = 0
    edge: np.ndarray | None = None   # graph edge behind each matrix entry (-1 = boat), for `paths()`
    provider: str = "graph"

    def snap(self, lon, lat) -> tuple[np.ndarray, np.ndarray]:
        d, i = self.tree.query(km_xy(lon, lat))
        return self.nodes[i], d / self.access_kmh * 60.0

    def times(self, lon_a, lat_a, lon_b=None, lat_b=None, limit: float = np.inf, chunk: int = 64) -> np.ndarray:
        """Minutes from each point A to each point B (B = A if omitted): access + shortest path + access."""
        na, aa = self.snap(lon_a, lat_a)
        nb, ab = (na, aa) if lon_b is None else self.snap(lon_b, lat_b)
        out = np.empty((len(na), len(nb)), dtype=np.float32)
        uniq, inv = np.unique(na, return_inverse=True)
        for s in range(0, len(uniq), chunk):
            d = dijkstra(self.matrix, indices=uniq[s:s + chunk], limit=limit)
            sel = np.flatnonzero((inv >= s) & (inv < s + chunk))
            out[sel] = d[inv[sel] - s][:, nb]
        out += (aa[:, None] + ab[None, :]).astype(np.float32)
        return out

    def _hop(self, a: int, b: int) -> np.ndarray:
        """Road shape from junction a to its neighbour b (a straight line for a boat, or a graph without shapes)."""
        g = load_graph()
        lo, hi = self.matrix.indptr[a], self.matrix.indptr[a + 1]
        e = -1 if self.edge is None else self.edge[lo + np.searchsorted(self.matrix.indices[lo:hi], b)]
        if e < 0 or "shape" not in g:
            return np.c_[g["node_lon"][[a, b]], g["node_lat"][[a, b]]]
        pts = g["shape"][g["shape_end"][e - 1] if e else 0:g["shape_end"][e]]
        return pts if g["u"][e] == a else pts[::-1]

    def paths(self, lon, lat, pairs, limit: float = np.inf, chunk: int = 16) -> dict[tuple[int, int], list | None]:
        """Map line for each (from, to) pair of point indices; None where there is no path."""
        lon, lat = np.asarray(lon, float), np.asarray(lat, float)
        node, _ = self.snap(lon, lat)
        out, src = {}, np.unique([node[i] for i, _ in pairs]) if len(pairs) else []
        for s in range(0, len(src), chunk):
            d, prev = dijkstra(self.matrix, indices=src[s:s + chunk], limit=limit, return_predecessors=True)
            row = {n: k for k, n in enumerate(src[s:s + chunk])}
            for i, j in pairs:
                if node[i] not in row:
                    continue
                k, at = row[node[i]], node[j]
                if not np.isfinite(d[k, at]):
                    out[i, j] = None
                    continue
                hops = []
                while at != node[i]:
                    hops.append(self._hop(prev[k, at], at))
                    at = prev[k, at]
                out[i, j] = _line(np.concatenate([[[lon[i], lat[i]]], *hops[::-1], [[lon[j], lat[j]]]]))
        return out


@dataclass
class OsrmNetwork:
    """Normal-season roads from an OSRM server. Same calls and units as `Network`; after a failed request it stays on
    the graph for the rest of its life (one engine run), so a hanging server costs one timeout, not one per request."""
    conf: dict                        # engines.yaml roads.osrm
    metric: str
    access_kmh: float
    graph: Callable[[], Network]
    provider: str = "osrm"
    http: requests.Session = field(default_factory=requests.Session)
    name: str = "normal"

    def _get(self, service: str, lon, lat, **params) -> dict:
        at = ";".join(f"{x:.6f},{y:.6f}" for x, y in zip(lon, lat))
        try:
            r = self.http.get(f"{self.conf['base_url'].rstrip('/')}/{service}/v1/driving/{at}", params=params,
                              timeout=(self.conf["connect_timeout_s"], self.conf["request_timeout_s"]))
            body = r.json()
        except (requests.RequestException, ValueError) as e:
            raise OsrmError(f"{service}: {type(e).__name__}: {e}") from e
        if not isinstance(body, dict) or body.get("code") not in ("Ok", "NoRoute") or (body["code"] == "Ok") != r.ok:
            raise OsrmError(f"{service}: HTTP {r.status_code}, {str(body)[:200]}")
        return body

    def up(self) -> bool:
        try:
            self._get("nearest", [0.0], [0.0])
            return True
        except OsrmError as e:
            L.warning("OSRM is not available (%s)", e)
            return False

    def fail(self, why) -> Network:
        """Switch to the graph, or raise when the config does not allow that."""
        if not self.conf["fallback_to_graph"]:
            raise why if isinstance(why, OsrmError) else OsrmError(str(why))
        if self.provider != "graph":
            L.warning("OSRM failed, using the road graph: %s", why)
        self.provider = "graph"
        return self.graph()

    def _block(self, lon, lat, na: int, limit: float) -> np.ndarray:
        """Cost matrix from the first `na` points to the others, access legs to the road included."""
        nb = len(lon) - na
        body = self._get("table", lon, lat, sources=";".join(map(str, range(na))),
                         destinations=";".join(map(str, range(na, na + nb))), annotations="duration,distance")
        try:  # null = no route
            sec, m = (np.array(body[k], dtype=float) for k in ("durations", "distances"))
            a, b = (np.array([w["distance"] for w in body[k]], dtype=float) for k in ("sources", "destinations"))
        except (KeyError, TypeError, ValueError) as e:
            raise OsrmError(f"table: unusable answer ({type(e).__name__}: {e})") from e
        if sec.shape == m.shape:  # OSRM flips the sign for two points on one road segment, 0 s apart (-1.1 m is 1.1 m)
            m = np.where(sec == 0, np.abs(m), m)
        if sec.shape != (na, nb) or m.shape != (na, nb) or a.shape != (na,) or b.shape != (nb,) or \
                (sec < 0).any() or (m < 0).any() or not np.isfinite(np.r_[a, b]).all():
            raise OsrmError(f"table: expected {na} x {nb}, got {sec.shape} and {m.shape}; lowest values "
                            f"{np.nanmin(sec, initial=0)} s, {np.nanmin(m, initial=0)} m")
        cost = np.where(np.isnan(sec) | np.isnan(m), np.inf, sec / 60.0 if self.metric == "minutes" else m / 1000.0)
        cost[cost > limit] = np.inf
        return cost + (a[:, None] + b[None, :]) / 1000.0 / self.access_kmh * 60.0

    def times(self, lon_a, lat_a, lon_b=None, lat_b=None, limit: float = np.inf) -> np.ndarray:
        """Like `Network.times`: minutes (or km) with access legs, inf = no route or beyond the limit."""
        if self.provider == "osrm":
            lon_a, lat_a = np.asarray(lon_a, float), np.asarray(lat_a, float)
            lb, tb = (lon_a, lat_a) if lon_b is None else (np.asarray(lon_b, float), np.asarray(lat_b, float))
            n = self.conf["table_chunk"]  # osrm-routed refuses tables over 100 x 100 by default
            try:
                return np.block([[self._block(np.r_[lon_a[i:i + n], lb[j:j + n]], np.r_[lat_a[i:i + n], tb[j:j + n]],
                                              len(lon_a[i:i + n]), limit) for j in range(0, len(lb), n)]
                                 for i in range(0, len(lon_a), n)]).astype(np.float32)
            except OsrmError as e:
                self.fail(e)
        return self.fail("OSRM failed earlier in this run").times(lon_a, lat_a, lon_b, lat_b, limit=limit)

    def paths(self, lon, lat, pairs, limit: float = np.inf) -> dict[tuple[int, int], list | None]:
        if self.provider == "osrm":
            lon, lat, out = np.asarray(lon, float), np.asarray(lat, float), {}
            try:
                for i, j in pairs:
                    body = self._get("route", lon[[i, j]], lat[[i, j]], overview="full", geometries="geojson")
                    if body["code"] == "NoRoute":
                        out[i, j] = None
                        continue
                    try:
                        road = body["routes"][0]["geometry"]["coordinates"]
                        out[i, j] = _line([[lon[i], lat[i]], *road, [lon[j], lat[j]]])
                    except Exception as e:  # any shape surprise inside the answer
                        raise OsrmError(f"route: unusable answer ({type(e).__name__}: {e})") from e
                return out
            except OsrmError as e:
                self.fail(e)
        return self.fail("OSRM failed earlier in this run").paths(lon, lat, pairs, limit=limit)


def network(name: str, cfg_json: str, ghats_json: str = "[]", metric: str = "minutes") -> Network | OsrmNetwork:
    """`normal`, `monsoon` or `monsoon_no_boat` network; only `normal` may come from OSRM. See `graph_network`."""
    if name == "normal":
        cfg = json.loads(cfg_json)
        conf = cfg.get("osrm") or {}
        if conf.get("enabled"):
            net = OsrmNetwork(conf, metric, cfg["access_speed_kmh"] if metric == "minutes" else 60.0,
                              partial(graph_network, name, cfg_json, ghats_json, metric))
            if net.up():
                return net
            return net.fail("no answer to the first request")
    return graph_network(name, cfg_json, ghats_json, metric)


@lru_cache(maxsize=6)
def graph_network(name: str, cfg_json: str, ghats_json: str = "[]", metric: str = "minutes") -> Network:
    """Network from the cached graph (args are JSON so results cache).
    metric: "minutes" (travel time) or "km" (road distance; `times()` then returns km, access legs included)."""
    if name not in NETWORKS:
        raise ValueError(f"network must be one of {NETWORKS}")
    cfg, ghats = json.loads(cfg_json), np.array(json.loads(ghats_json), dtype=float).reshape(-1, 2)
    g = load_graph()
    classes = json.loads(str(g["classes"]))
    speed = np.array([cfg["speeds_kmh"][c] for c in classes])[g["cls"]]
    minutes = g["km"] / speed * 60.0 if metric == "minutes" else g["km"].astype(float)
    keep = np.ones(len(g["u"]), bool) if name == "normal" else g["flood"] < cfg["flood_share_cut"]
    u, v, minutes = g["u"][keep], g["v"][keep], minutes[keep]
    n = len(g["node_lon"])
    used = np.unique(np.r_[u, v])
    xy_all = km_xy(g["node_lon"], g["node_lat"])
    tree = cKDTree(xy_all[used])
    bu, bv, bm = [], [], []
    if name == "monsoon" and len(ghats):
        b = cfg["boat"]
        gxy = km_xy(ghats[:, 0], ghats[:, 1])
        gnode = used[tree.query(gxy)[1]]
        for i, j in sorted(cKDTree(gxy).query_pairs(b["max_km"])):
            if gnode[i] != gnode[j]:
                km = float(np.hypot(*(gxy[i] - gxy[j]))) * b["detour"]
                bu.append(gnode[i]); bv.append(gnode[j])
                bm.append(km / b["speed_kmh"] * 60.0 if metric == "minutes" else km)
    uu = np.r_[u, v, bu, bv].astype(np.int64)
    vv = np.r_[v, u, bv, bu].astype(np.int64)
    ww = np.r_[minutes, minutes, bm, bm]
    kept, boat = np.flatnonzero(keep), np.full(len(bu), -1)
    edge = np.r_[kept, kept, boat, boat].astype(np.int64)
    order = np.lexsort((ww, vv, uu))  # parallel edges: keep the fastest (a sparse build would sum them)
    uu, vv, ww, edge = uu[order], vv[order], ww[order], edge[order]
    first = np.r_[True, (uu[1:] != uu[:-1]) | (vv[1:] != vv[:-1])]
    m = coo_matrix((ww[first], (uu[first], vv[first])), shape=(n, n)).tocsr()
    # Snap only to sizeable road components: tiny unmapped fragments would make a point look unreachable.
    _, comp = connected_components(m, directed=False)
    size = np.bincount(comp)
    snap = used[size[comp[used]] >= cfg.get("min_component_nodes", 500)]
    access = cfg["access_speed_kmh"] if metric == "minutes" else 60.0  # km metric: access leg counts its km
    return Network(name, m, snap, cKDTree(xy_all[snap]), access, boat_edges=len(bu), edge=edge[first])
