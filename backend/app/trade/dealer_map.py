"""B7 (FR-RTE-03): Pure builder for a dealer's supply map (assigned markets, routes and shops in visit order)."""
from __future__ import annotations

import json
import math
from collections.abc import Callable

import yaml

from app.config import CONFIG_DIR
from engines import roads

ROUTE_PALETTE = (
    "#0072b2",
    "#e69f00",
    "#009e73",
    "#cc79a7",
    "#d55e00",
    "#56b4e9",
    "#7f3c8d",
    "#11a579",
    "#e73f74",
    "#3969ac",
)
SHORTCUT_NOTE = "Straight-line shortcut between shops in visit order"


def _valid_coord(lat: object, lon: object) -> bool:
    try:
        la, lo = float(lat), float(lon)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return False
    return math.isfinite(la) and math.isfinite(lo) and -90.0 <= la <= 90.0 and -180.0 <= lo <= 180.0


def _polyline_km(coords: list[list[float]]) -> float:
    if len(coords) < 2:
        return 0.0
    total = 0.0
    for (lat1, lon1), (lat2, lon2) in zip(coords, coords[1:]):
        total += float(roads.haversine_km(lon1, lat1, lon2, lat2))
    return round(total, 2)


def load_local_road_network():
    """Return the cached local normal-season road graph if present on disk; never blocks on OSRM/network."""
    if not roads.GRAPH.exists():
        return None
    try:
        cfg = yaml.safe_load((CONFIG_DIR / "engines.yaml").read_text())["roads"]
        return roads.graph_network("normal", json.dumps(cfg), "[]", "km")
    except (FileNotFoundError, OSError, ValueError, KeyError):
        return None


def road_line_from_network(net, stops: list[dict]) -> list[list[float]] | None:
    """Build a continuous [[lat, lon], ...] road line across ordered stops using a cached road network."""
    if len(stops) < 2:
        return None
    lons = [s["lon"] for s in stops]
    lats = [s["lat"] for s in stops]
    pairs = [(i, i + 1) for i in range(len(stops) - 1)]
    paths = net.paths(lons, lats, pairs)
    line: list[list[float]] = []
    for pair in pairs:
        seg = paths.get(pair)
        if not seg or len(seg) < 2:
            return None
        pts = [[round(float(lat), 5), round(float(lon), 5)] for lon, lat in seg]
        if line and pts[0] == line[-1]:
            pts = pts[1:]
        line.extend(pts)
    return line if len(line) >= 2 else None


def _route_line(
    stops: list[dict],
    road_path_fn: Callable[[list[dict]], list[list[float]] | None] | None,
) -> tuple[list[list[float]], str, bool, str | None, float]:
    if len(stops) < 2:
        return [], "none", False, None, 0.0
    road_pts = road_path_fn(stops) if road_path_fn is not None else None
    if road_pts and len(road_pts) >= 2:
        line = [[round(float(p[0]), 6), round(float(p[1]), 6)] for p in road_pts]
        return line, "road", False, None, _polyline_km(line)
    # shortcut: straight lines between route shops in visit order when road graph cache is unavailable
    line = [[s["lat"], s["lon"]] for s in stops]
    return line, "straight_shortcut", True, SHORTCUT_NOTE, _polyline_km(line)


def _bounds_and_center(routes_out: list[dict]) -> tuple[dict | None, list[float] | None]:
    lats: list[float] = []
    lons: list[float] = []
    for r in routes_out:
        for s in r["stops"]:
            lats.append(s["lat"])
            lons.append(s["lon"])
        for lat, lon in r["line"]:
            lats.append(lat)
            lons.append(lon)
    if not lats:
        return None, None
    min_lat, max_lat = min(lats), max(lats)
    min_lon, max_lon = min(lons), max(lons)
    bounds = {
        "min_lat": round(min_lat, 6),
        "min_lon": round(min_lon, 6),
        "max_lat": round(max_lat, 6),
        "max_lon": round(max_lon, 6),
    }
    center = [round((min_lat + max_lat) / 2.0, 6), round((min_lon + max_lon) / 2.0, 6)]
    return bounds, center


def build_dealer_map(
    dealer: dict,
    markets: list[dict],
    routes: list[dict],
    route_shops: list[dict],
    *,
    assigned_market_ids: set[int] | list[int] | None = None,
    road_path_fn: Callable[[list[dict]], list[list[float]] | None] | None = None,
) -> dict:
    """Build the dealer supply map strictly for the dealer's assigned markets."""
    dealer_id = int(dealer["id"])
    if assigned_market_ids is not None:
        allowed = {int(mid) for mid in assigned_market_ids}
        owned_markets = [
            m for m in markets
            if int(m["id"]) in allowed and (m.get("dealer_id") is None or int(m["dealer_id"]) == dealer_id)
        ]
    else:
        owned_markets = [
            m for m in markets
            if "dealer_id" not in m or (m["dealer_id"] is not None and int(m["dealer_id"]) == dealer_id)
        ]

    owned_markets.sort(key=lambda m: (str(m["name"]).lower(), int(m["id"])))
    market_by_id = {int(m["id"]): m for m in owned_markets}

    owned_routes = [r for r in routes if int(r["market_id"]) in market_by_id]
    owned_routes.sort(
        key=lambda r: (
            str(market_by_id[int(r["market_id"])]["name"]).lower(),
            int(r["market_id"]),
            str(r["name"]).lower(),
            int(r["id"]),
        )
    )
    route_market_id = {int(r["id"]): int(r["market_id"]) for r in owned_routes}

    stops_by_route: dict[int, list[dict]] = {rid: [] for rid in route_market_id}
    for rs in route_shops:
        rid = int(rs["route_id"])
        if rid not in route_market_id:
            continue
        if rs.get("market_id") is not None and int(rs["market_id"]) != route_market_id[rid]:
            continue
        if not _valid_coord(rs.get("lat"), rs.get("lon")):
            continue
        stops_by_route[rid].append(rs)

    routes_out: list[dict] = []
    unique_shops: set[int] = set()
    for idx, r in enumerate(owned_routes):
        rid = int(r["id"])
        mid = int(r["market_id"])
        raw_stops = sorted(stops_by_route[rid], key=lambda s: (int(s["seq"]), int(s["shop_id"])))
        stops: list[dict] = []
        seen: set[int] = set()
        for s in raw_stops:
            sid = int(s["shop_id"])
            if sid in seen:
                continue
            seen.add(sid)
            unique_shops.add(sid)
            raw_name = str(s["name"]).strip() if s.get("name") is not None else ""
            fallback_name = str(s.get("ext_id") or f"Shop {sid}")
            stops.append(
                {
                    "seq": int(s["seq"]),
                    "shop_id": sid,
                    "name": raw_name or fallback_name,
                    "lat": round(float(s["lat"]), 6),
                    "lon": round(float(s["lon"]), 6),
                    "owner_name": s.get("owner_name"),
                    "phone": s.get("phone"),
                }
            )
        line, line_kind, is_shortcut, note, distance_km = _route_line(stops, road_path_fn)
        routes_out.append(
            {
                "id": rid,
                "name": r["name"],
                "market_id": mid,
                "market_name": market_by_id[mid]["name"],
                "color": ROUTE_PALETTE[idx % len(ROUTE_PALETTE)],
                "is_shortcut": is_shortcut,
                "line_kind": line_kind,
                "note": note,
                "distance_km": distance_km,
                "source_tag": r.get("source_tag") or market_by_id[mid].get("source_tag") or dealer.get("source_tag"),
                "stops": stops,
                "line": line,
            }
        )

    bounds, center = _bounds_and_center(routes_out)
    markets_out = [
        {"id": int(m["id"]), "name": m["name"], "source_tag": m.get("source_tag") or dealer.get("source_tag")}
        for m in owned_markets
    ]
    return {
        "dealer": {
            "id": dealer_id,
            "code": dealer.get("code"),
            "name": dealer.get("name"),
            "area": dealer.get("area"),
            "phone": dealer.get("phone"),
            "address": dealer.get("address"),
            "source_tag": dealer.get("source_tag"),
        },
        "markets": markets_out,
        "routes": routes_out,
        "bounds": bounds,
        "center": center,
        "summary": {
            "markets": len(markets_out),
            "routes": len(routes_out),
            "shops": len(unique_shops),
            "has_shortcut": any(r["is_shortcut"] for r in routes_out),
            "total_distance_km": round(sum(r["distance_km"] for r in routes_out), 2),
        },
    }
