"""Road network for travel times: a stand-in for OSRM, which needs Docker (not available on the dev machine).

`build()` scans the Geofabrik PBF once for drivable `highway` ways inside the Sylhet bbox and collapses them to a
junction graph (data/derived/roads/graph.npz, also kept in the database as blob roads/graph.npz). Travel time = length / speed for the road class (config/engines.yaml,
tag `estimated`). Two networks, like the two OSRM graphs in the spec:
  normal  : every road edge
  monsoon : road edges mostly inside cells flooded in 2022 are removed, and boat edges join ghats within reach
  (monsoon_no_boat: the same without boats; a leg is a boat leg when it is faster with boats.)
`Network.times()` gives an origin x destination minutes matrix (inf = no path, e.g. across a river without a road).
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from functools import lru_cache

import h3
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.spatial import cKDTree

from app import blobs
from app.config import DERIVED_DIR, RAW_DIR

GRAPH = DERIVED_DIR / "roads" / "graph.npz"
PBF = RAW_DIR / "osm" / "bangladesh-latest.osm.pbf"
NETWORKS = ("normal", "monsoon", "monsoon_no_boat")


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
    eu, ev, ekm, eflood, ecls = [], [], [], [], []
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
                loc[int(r[i])] = (lon[i], lat[i])
                start, km, fl = i, 0.0, 0.0
    ids = np.array(sorted(loc), dtype=np.int64)
    pos = {n: i for i, n in enumerate(ids.tolist())}
    g = dict(node_osm=ids, node_lon=np.array([loc[n][0] for n in ids.tolist()]),
             node_lat=np.array([loc[n][1] for n in ids.tolist()]),
             u=np.array([pos[n] for n in eu], dtype=np.int32), v=np.array([pos[n] for n in ev], dtype=np.int32),
             km=np.array(ekm), flood=np.array(eflood), cls=np.array(ecls, dtype=np.int16),
             classes=np.array(json.dumps(classes)), bbox=np.array(bbox))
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


@dataclass
class Network:
    name: str
    matrix: object            # csr, minutes, symmetric
    nodes: np.ndarray         # usable node indices (snap targets)
    tree: cKDTree
    access_kmh: float
    boat_edges: int = 0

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


@lru_cache(maxsize=6)
def network(name: str, cfg_json: str, ghats_json: str = "[]", metric: str = "minutes") -> Network:
    """`normal`, `monsoon` or `monsoon_no_boat` network from the cached graph (args are JSON so results cache).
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
    order = np.lexsort((ww, vv, uu))  # parallel edges: keep the fastest (a sparse build would sum them)
    uu, vv, ww = uu[order], vv[order], ww[order]
    first = np.r_[True, (uu[1:] != uu[:-1]) | (vv[1:] != vv[:-1])]
    m = coo_matrix((ww[first], (uu[first], vv[first])), shape=(n, n)).tocsr()
    # Snap only to sizeable road components: tiny unmapped fragments would make a point look unreachable.
    _, comp = connected_components(m, directed=False)
    size = np.bincount(comp)
    snap = used[size[comp[used]] >= cfg.get("min_component_nodes", 500)]
    access = cfg["access_speed_kmh"] if metric == "minutes" else 60.0  # km metric: access leg counts its km
    return Network(name, m, snap, cKDTree(xy_all[snap]), access, boat_edges=len(bu))
