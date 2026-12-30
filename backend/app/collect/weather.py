"""Weather of the upazilas where shops order: one planned collection for all orders, never a request per order.

Seen weather goes to `weather_daily`, forecasts to `weather_forecasts` with the time they were made. An order finds its weather by upazila and day,
so a service that is down never holds an order back: the days stay missing, are shown as missing, and are asked for again."""
import json
import logging
from datetime import date, datetime, timedelta

import httpx
from sqlalchemy import text

from app.clock import today
from app.config import get_settings
from app.db import get_engine
from app.erp_config import get_erp_config

log = logging.getLogger("collect")
SOURCE = "open-meteo"
# CC BY 4.0. Free for non-commercial use only; with OPEN_METEO_KEY the paid address is used
HOSTS = {"archive": "archive-api.open-meteo.com/v1/archive", "forecast": "api.open-meteo.com/v1/forecast"}
# column: (name at the service, factor)
FIELDS = {"tmin_c": ("temperature_2m_min", 1), "tmax_c": ("temperature_2m_max", 1), "tavg_c": ("temperature_2m_mean", 1), "humidity_pct": ("relative_humidity_2m_mean", 1),
          "rain_mm": ("precipitation_sum", 1), "wind_kmh": ("wind_speed_10m_max", 1), "weather_code": ("weather_code", 1), "cloud_pct": ("cloud_cover_mean", 1)}
SEEN = FIELDS | {"solar_kwh_m2": ("shortwave_radiation_sum", 1 / 3.6)}  # MJ to kWh
AHEAD = FIELDS | {"uv_index": ("uv_index_max", 1)}  # the archive has no UV index
PLACES, DAYS = 40, 366  # at most this much in one request


def ask(kind: str, params: dict) -> list[dict]:
    """One request; a list with one answer per place."""
    host, key = HOSTS[kind], get_settings().open_meteo_key
    r = httpx.get(f"https://{'customer-' if key else ''}{host}", params=params | ({"apikey": key} if key else {}), timeout=60)
    if r.status_code != 200:  # without the address: it can hold the key
        raise RuntimeError(f"The weather service answered {r.status_code}: {r.text[:200]}")
    out = r.json()
    return out if isinstance(out, list) else [out]


def read(answer: dict, fields: dict) -> list[dict]:
    """One row per day; a value the service does not have stays empty."""
    d = answer["daily"]
    return [{"day": date.fromisoformat(day)} | {col: None if (v := (d.get(name) or [None] * (i + 1))[i]) is None else round(v * k, 3) for col, (name, k) in fields.items()}
            for i, day in enumerate(d["time"])]


def _params(places: list, fields: dict) -> dict:
    return {"latitude": ",".join(f"{p.lat:.3f}" for p in places), "longitude": ",".join(f"{p.lon:.3f}" for p in places),
            "daily": ",".join(n for n, _ in fields.values()), "timezone": "Asia/Dhaka"}


def missing(conn, last: date) -> list:
    """Upazilas with orders whose weather is not complete up to `last`, with the first and the last missing day."""
    return conn.execute(text("""select n.id, st_x(st_pointonsurface(u.geom)) lon, st_y(st_pointonsurface(u.geom)) lat, n.a, n.b from (
            select h.id, min(g::date) a, max(g::date) b from (select upazila_id id, min(order_day) since from order_snapshots group by 1) h
            cross join generate_series(h.since::timestamp, cast(:last as date)::timestamp, interval '1 day') g
            where not exists (select 1 from weather_daily w where w.upazila_id = h.id and w.date = g::date and (w.tavg_c is not null or w.source is not null)) group by 1) n
        join admin_units u on u.id = n.id and u.geom is not null order by n.a, n.id"""), {"last": last}).all()


def _store(table: str, keys: dict, rows: list[dict], cols: list[str]) -> None:
    names = [*keys, *cols, "source", "source_tag"]
    # what an earlier import measured stays; only empty fields are filled
    rule = "nothing" if table == "weather_forecasts" else "update set source = excluded.source, fetched_at = excluded.fetched_at, " + ", ".join(
        f"{c} = coalesce(weather_daily.{c}, excluded.{c})" for c in cols)
    extra, at = ("", "") if table == "weather_forecasts" else (", fetched_at", ", :at")
    clash = "" if table == "weather_forecasts" else "(upazila_id, date) "
    with get_engine().begin() as conn:
        conn.execute(text(f"insert into {table} ({', '.join(names)}{extra}) values ({', '.join(':' + k for k in [*keys.values(), *cols, 'source', 'tag'])}{at}) on conflict {clash}do {rule}"), rows)


def collect(at: datetime, get=ask) -> dict:
    """Fetch what is missing. Each answer is stored at once, so a fault later keeps it."""
    cfg, day = get_erp_config(), today(at)
    last, n = day - timedelta(days=int(cfg["weather_settle_days"].value)), {"seen": 0, "forecast": 0, "requests": 0}
    shared = {"at": at, "source": SOURCE, "tag": "real"}
    while True:
        with get_engine().connect() as conn:
            todo = missing(conn, last)[:PLACES]
        if not todo:
            break
        first = min(p.a for p in todo)
        end = min(max(p.b for p in todo), first + timedelta(days=DAYS - 1))
        part = [p for p in todo if p.a <= end]
        answers = get("archive", _params(part, SEEN) | {"start_date": str(first), "end_date": str(end)})
        rows = [r | shared | {"u": p.id} for p, a in zip(part, answers, strict=True) for r in read(a, SEEN) if p.a <= r["day"] <= p.b and any(r[c] is not None for c in FIELDS)]
        if not rows:  # the service has nothing for these days yet
            break
        _store("weather_daily", {"upazila_id": "u", "date": "day"}, rows, list(SEEN))
        n["seen"] += len(rows)
        n["requests"] += 1
    with get_engine().connect() as conn:
        places = conn.execute(text("""select u.id, st_x(st_pointonsurface(u.geom)) lon, st_y(st_pointonsurface(u.geom)) lat from admin_units u where u.geom is not null
            and u.id in (select upazila_id from order_snapshots where order_day > :since) order by u.id"""), {"since": day - timedelta(days=30)}).all()
    for i in range(0, len(places), PLACES):
        part = places[i:i + PLACES]
        answers = get("forecast", _params(part, AHEAD) | {"forecast_days": int(cfg["weather_forecast_days"].value)})
        rows = [r | shared | {"u": p.id} for p, a in zip(part, answers, strict=True) for r in read(a, AHEAD)]
        _store("weather_forecasts", {"upazila_id": "u", "day": "day", "issued_at": "at"}, rows, list(AHEAD))
        n["forecast"] += len(rows)
        n["requests"] += 1
    return n


def last_run(conn) -> dict | None:
    r = conn.execute(text("select id, status, result, error, created_at, updated_at from jobs where kind = 'weather' order by created_at desc limit 1")).mappings().first()
    return r and dict(r)


def run_if_due(at: datetime, get=ask, now_please: bool = False) -> bool:
    """One worker at a time. After a fault it tries again sooner; the fault is kept in `jobs` and shown on the quality page."""
    cfg = get_erp_config()
    with get_engine().begin() as conn:
        if not conn.execute(text("select pg_try_advisory_xact_lock(hashtext('weather'))")).scalar():
            return False
        old = last_run(conn)
        wait = {"succeeded": timedelta(hours=float(cfg["weather_every_h"].value)), "failed": timedelta(minutes=float(cfg["weather_retry_min"].value))}
        if old and old["status"] == "running" and at - old["created_at"] < timedelta(hours=1):
            return False
        if old and not now_please and at - old["created_at"] < wait.get(old["status"], timedelta(0)):
            return False
        if not conn.execute(text("select 1 from order_snapshots limit 1")).scalar():
            return False
        job = conn.execute(text("""insert into jobs (id, kind, status, params, created_at, updated_at) values (gen_random_uuid(), 'weather', 'running', '{}', :at, :at) returning id"""),
                           {"at": at}).scalar()
    try:
        result, status, error = collect(at, get), "succeeded", None
    except Exception as e:
        log.warning("weather not collected, trying again later: %s", type(e).__name__)
        result, status, error = None, "failed", f"{type(e).__name__}: {e}"[:500]
    with get_engine().begin() as conn:
        conn.execute(text("update jobs set status = :s, result = cast(:r as jsonb), error = :e, updated_at = greatest(now(), created_at) where id = :i"),
                     {"s": status, "r": json.dumps(result), "e": error, "i": job})
        conn.execute(text("delete from jobs where kind = 'weather' and created_at < :old"), {"old": at - timedelta(days=30)})
    return True
