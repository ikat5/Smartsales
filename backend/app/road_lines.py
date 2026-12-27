"""Real road lines through places, for every map. No answer means no line: a straight line is never drawn.

Uses the public OSRM server (`directions_url` in config/erp.yaml) and sends only positions, never a name or a company."""
import logging
import threading
import time
from collections import OrderedDict

import numpy as np
import requests
from shapely import LineString

from app.erp_config import get_erp_config
from app.field.day_route import road_line

log = logging.getLogger(__name__)
GAP_S, REST_S = 1.0, 30.0  # the public server allows one request a second; after a failure we leave it alone for a while
MOST_STOPS, KEEP = 80, 2000
Point = tuple[float, float]  # lon, lat

# shortcut: memory of one process, so a restart asks again; store the lines in a table when the maps get many new routes a day
_known: OrderedDict[tuple[Point, ...], list[list[float]]] = OrderedDict()
_lock = threading.Lock()
_next_at = 0.0


def reset() -> None:
    global _next_at
    _known.clear()
    _next_at = 0.0


def light(path: list) -> list[list[float]]:
    """The same road with fewer points: no bend moves more than about 10 m, so it stays on the road when zoomed in."""
    return np.round(LineString(path).simplify(1e-4).coords, 6).tolist()


def _get(url: str) -> dict:
    r = requests.get(url, params=dict(overview="full", geometries="geojson"), headers={"User-Agent": "field-route-map/1.0"}, timeout=3)
    if r.status_code != 400:  # 400 carries a code such as NoRoute
        r.raise_for_status()
    return r.json()


def _ask(stops: tuple[Point, ...]) -> list[list[float]]:
    """The road through these stops in this order; empty when no road joins them."""
    body = _get(f"{get_erp_config()['directions_url'].value}/" + ";".join(f"{x:.6f},{y:.6f}" for x, y in stops))
    if body.get("code") in ("NoRoute", "NoSegment"):
        return []
    return light(body["routes"][0]["geometry"]["coordinates"])


def roads_through(ways: list[list[Point]], seconds: float = 4.0) -> list[list[list[float]]]:
    """One road line per way, in the same order. Empty for fewer than two places, without a road, or when the server does not
    answer or `seconds` are over: the next request for the map goes on where this one stopped."""
    global _next_at
    end = time.monotonic() + seconds
    out = []
    for way in ways:
        stops = [(round(float(x), 6), round(float(y), 6)) for x, y in way]
        stops = [p for i, p in enumerate(stops) if i == 0 or p != stops[i - 1]]
        line: list[list[float]] = []
        for i in range(0, len(stops) - 1, MOST_STOPS - 1):
            part = tuple(stops[i:i + MOST_STOPS])
            with _lock:
                got = _known.get(part)
                if got is None:
                    wait = max(0.0, _next_at - time.monotonic())
                    if time.monotonic() + wait < end:
                        time.sleep(wait)
                        _next_at = time.monotonic() + GAP_S
                        try:
                            got = _known[part] = _ask(part)
                            if len(_known) > KEEP:
                                _known.popitem(last=False)
                        except (requests.RequestException, ValueError, KeyError, IndexError, TypeError, AttributeError) as e:
                            log.warning("no road line: %s", type(e).__name__)  # never the message: it holds positions
                            _next_at = time.monotonic() + REST_S
            if not got:
                line = []
                break
            line += got[1:] if line and line[-1] == got[0] else got
        out.append(line)
    return out


def shop_lines(ways: list[list[tuple[int, float, float]]], stored: dict) -> list[list[list[float]]]:
    """Road lines through (shop id, lon, lat): the lines the analysis stored, else the road server."""
    lines = [road_line(w, stored) for w in ways]
    asked = roads_through([[] if line else [(x, y) for _, x, y in w] for w, line in zip(ways, lines)])
    return [line or new for line, new in zip(lines, asked)]
