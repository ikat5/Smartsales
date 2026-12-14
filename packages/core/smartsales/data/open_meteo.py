"""Daily ERA5 weather per district from the Open-Meteo archive, cached per district."""

import logging
import time
from datetime import date, timedelta
from pathlib import Path

import geopandas as gpd
import polars as pl
import requests

URL = "https://archive-api.open-meteo.com/v1/archive"
START = date(2015, 1, 1)
VARIABLES = (
    "temperature_2m_mean",
    "temperature_2m_min",
    "temperature_2m_max",
    "relative_humidity_2m_mean",
    "precipitation_sum",
)


log = logging.getLogger(__name__)


class DailyLimit(RuntimeError):
    pass


def last_complete_month_end(today: date) -> date:
    return today.replace(day=1) - timedelta(days=1)


def district_points(adm2: Path) -> list[tuple[str, float, float]]:
    """(name, lat, lon). A point inside the polygon: a plain centroid can fall in the sea."""
    frame = gpd.read_file(adm2)
    points = frame.geometry.representative_point()
    return [(n, p.y, p.x) for n, p in zip(frame["shapeName"], points, strict=True)]


def slug(name: str) -> str:
    return "".join(c if c.isalnum() else "_" for c in name.lower()).strip("_")


def is_cached(path: Path, end: date) -> bool:
    if not path.exists():
        return False
    latest = pl.read_parquet(path)["date"].max()
    return isinstance(latest, date) and latest >= end


def _wait(seconds: float, why: str) -> None:
    log.warning("Open-Meteo: %s; waiting %.0f s", why, seconds)
    # Wall clock in short steps: one long sleep does not advance while the computer is suspended.
    until = time.time() + seconds
    while time.time() < until:
        time.sleep(min(30, seconds))


def _request(params: dict[str, str | float]) -> dict[str, list[object]]:
    for attempt in range(8):
        try:
            response = requests.get(URL, params=params, timeout=120)
        except requests.RequestException as exc:
            _wait(30 * (attempt + 1), type(exc).__name__)
            continue
        if response.ok:
            daily: dict[str, list[object]] = response.json()["daily"]
            return daily
        reason = str(response.json().get("reason", "")) if response.status_code == 429 else ""
        if "Daily" in reason:
            raise DailyLimit(reason)
        if "Hourly" in reason:
            _wait(3660 - time.time() % 3600, reason)
        else:
            _wait(65, reason or f"HTTP {response.status_code}")
    raise RuntimeError("Open-Meteo kept failing")


def fetch_district(name: str, lat: float, lon: float, end: date, out: Path) -> None:
    daily = _request(
        {
            "latitude": lat,
            "longitude": lon,
            "start_date": START.isoformat(),
            "end_date": end.isoformat(),
            "daily": ",".join(VARIABLES),
            "models": "era5",
            "timezone": "Asia/Dhaka",
        }
    )
    frame = pl.DataFrame(daily).rename({"time": "date"})
    frame = frame.with_columns(pl.col("date").str.to_date(), pl.lit(name).alias("district"))
    out.parent.mkdir(parents=True, exist_ok=True)
    partial = out.with_suffix(".part")
    frame.write_parquet(partial)
    partial.rename(out)
