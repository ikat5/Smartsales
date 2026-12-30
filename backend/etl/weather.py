"""NASA POWER daily weather, one point per upazila (representative point of its polygon).

Raw JSON responses are cached under data/raw/nasa_power/; re-runs only fetch missing upazilas.
"""
import json
import time
from datetime import date, timedelta

import pandas as pd
import requests
from sqlalchemy import text

from app.db import get_engine
from etl.common import RAW_DIR, UA, etl_run, load_yaml, log, read_units, replace_rows

L = log("etl.weather")
API = "https://power.larc.nasa.gov/api/temporal/daily/point"
MISSING = -999.0


def fetch_point(lat: float, lon: float, start: date, end: date, params: list[str], community: str) -> dict:
    q = dict(parameters=",".join(params), community=community, latitude=round(lat, 4), longitude=round(lon, 4),
             start=start.strftime("%Y%m%d"), end=end.strftime("%Y%m%d"), format="JSON")
    for attempt in range(4):
        r = requests.get(API, params=q, headers=UA, timeout=120)
        if r.status_code == 200:
            return r.json()
        time.sleep(10 * (attempt + 1))
    r.raise_for_status()
    return {}


def to_frame(payload: dict, upazila_id: str, mapping: dict) -> pd.DataFrame:
    p = payload["properties"]["parameter"]
    df = pd.DataFrame({col: pd.Series(p[k]) for k, col in mapping.items()})
    df.index = pd.to_datetime(df.index, format="%Y%m%d").date
    df = df.where(df != MISSING)
    df = df.dropna(how="all")  # trailing days NASA has not processed yet
    df.index.name = "date"
    df = df.reset_index()
    df.insert(0, "upazila_id", upazila_id)
    df["source_tag"] = "real"
    return df


def main() -> dict:
    cfg = load_yaml("etl.yaml")["weather"]
    start = date.fromisoformat(str(cfg["start"]))
    end = date.today() - timedelta(days=1)
    mapping = cfg["parameters"]
    ups = read_units(("upazila",))
    cache = RAW_DIR / "nasa_power"
    cache.mkdir(parents=True, exist_ok=True)
    with etl_run("weather", __file__, params={"start": start, "end": end, "parameters": list(mapping)},
                 inputs={"api": API, "points": len(ups)}) as out:
        frames = []
        for u in ups.itertuples():
            f = cache / f"{u.id}_{start:%Y%m%d}_{end:%Y%m%d}.json"
            if not f.exists():
                pt = u.geom.representative_point()
                f.write_text(json.dumps(fetch_point(pt.y, pt.x, start, end, list(mapping), cfg["community"])))
                time.sleep(1)
            frames.append(to_frame(json.loads(f.read_text()), u.id, mapping))
        df = pd.concat(frames, ignore_index=True)
        with get_engine().connect() as c:  # days that app/collect/weather.py filled stay as they are
            held = {tuple(r) for r in c.execute(text("select upazila_id, date from weather_daily where source is not null"))}
        df = df[[k not in held for k in zip(df.upazila_id, df.date)]]
        out["rows"] = replace_rows("weather_daily", df, "source is null")
        out["upazilas"] = int(df.upazila_id.nunique())
        out["first"], out["last"] = df.date.min(), df.date.max()
        out["null_share"] = {c: round(float(df[c].isna().mean()), 4) for c in mapping.values()}
    L.info("weather_daily loaded: %s", out)
    return out


if __name__ == "__main__":
    main()
