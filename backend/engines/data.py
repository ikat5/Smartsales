"""Engine inputs: one read-only snapshot per company, cached on disk.

Neon answers aggregates fast but moves bulk rows slowly (~0.4 MB/s from the dev machine), so bulk tables are cached
as parquet under data/derived/engine_cache/ and reused while a cheap fingerprint query returns the same answer:
- company tables: row count, sums and max week of the company's rows;
- reference tables (cells, units, weather, ...): the finish time of the latest successful ETL run.
shortcut: the fingerprint is aggregates, not a hash; an edit keeping count/sums/max equal is missed. Upgrade to
an updated_at column per table if companies edit rows in place.
Every query filters by company_id (company rows) or reads public reference rows (company_id IS NULL).
"""
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from uuid import UUID

import h3
import numpy as np
import pandas as pd
import yaml
from sqlalchemy import text

from app.clock import now, today
from app.config import CONFIG_DIR, DERIVED_DIR
from app.db import get_engine
from app.routers.costs import _costs
from app.trade import delivered_sales

CACHE = DERIVED_DIR / "engine_cache"
REF_FP = "select max(finished_at)::text from engine_runs where company_id is null and engine like 'etl.%' and status = 'succeeded'"


def load_yaml(name: str) -> dict:
    return yaml.safe_load((CONFIG_DIR / name).read_text(encoding="utf-8"))


def derived_tag(input_tags) -> str:
    """Tag of a computed number: simulated inputs stay simulated, benchmark stays benchmark, else estimated."""
    tags = set(input_tags)
    for t in ("simulated", "benchmark"):
        if t in tags:
            return t
    return "estimated"


def _cached(folder: str, name: str, fp: tuple, sql: str, params: dict | None = None) -> pd.DataFrame:
    key = hashlib.sha256(json.dumps([sql, fp], default=str).encode()).hexdigest()[:16]
    d = CACHE / folder
    path = d / f"{name}_{key}.parquet"
    if path.exists():
        return pd.read_parquet(path)
    df = pd.read_sql(text(sql), get_engine(), params=params or {})
    d.mkdir(parents=True, exist_ok=True)
    for old in d.glob(f"{name}_*.parquet"):
        old.unlink()
    df.to_parquet(path, index=False)
    return df


def reference() -> dict[str, pd.DataFrame]:
    """Public reference tables (no company rows)."""
    with get_engine().connect() as c:
        fp = (c.execute(text(REF_FP)).scalar(),)
    ref = {
        "units": _cached("_ref", "units", fp, """select id, level, name, parent_id, district_id, upazila_id, zone,
            is_base_unit, population, pop_female, area_km2, st_x(centroid) lon, st_y(centroid) lat, geom_tag
            from admin_units order by id"""),
        "cells_raw": _cached("_ref", "cells", fp, """select h3, union_or_ward_id, upazila_id, district_id, zone,
            features::text features, feature_tags::text feature_tags from h3_cells order by h3"""),
        "localities": _cached("_ref", "localities", fp, """select id, name, kind, union_or_ward_id, upazila_id,
            source_tag, st_x(geom) lon, st_y(geom) lat from localities order by id"""),
        "ghats": _cached("_ref", "ghats", fp, "select id, name, st_x(geom) lon, st_y(geom) lat from ghats order by id"),
        "weather": _cached("_ref", "weather", fp, """select upazila_id, date_trunc('week', date)::date week_start,
            count(*) days, avg(tmin_c) tmin_c, avg(tmax_c) tmax_c, avg(humidity_pct) humidity_pct, sum(rain_mm) rain_mm,
            avg(solar_kwh_m2) solar_kwh_m2 from weather_daily group by 1, 2 order by 1, 2"""),
        "events": _cached("_ref", "events", fp, """select event_key, kind, start_date, end_date, status
            from calendar_events order by 1, 3"""),
        "public_shops": _cached("_ref", "public_shops", fp, """select id shop_id, shop_type, tier, union_or_ward_id,
            upazila_id, h3, attrs->>'shop_style' shop_style, st_x(geom) lon, st_y(geom) lat, source_tag
            from shops where company_id is null order by id"""),
    }
    raw = ref.pop("cells_raw")
    cells = pd.DataFrame([json.loads(f) for f in raw.features], index=raw.h3)
    for col in ("union_or_ward_id", "upazila_id", "district_id", "zone"):
        cells[col] = raw[col].values
    ll = np.array([h3.cell_to_latlng(c) for c in raw.h3])
    cells["lat"], cells["lon"] = ll[:, 0], ll[:, 1]
    ref["cells"] = cells
    ref["cell_tags"] = json.loads(raw.feature_tags.iloc[0]) if len(raw) else {}
    return ref


@dataclass
class Snapshot:
    company_id: UUID
    slug: str
    profile: dict
    products: pd.DataFrame
    shops: pd.DataFrame          # shops the company sells to or owns (public + company rows)
    sales: pd.DataFrame          # shop_id, product_id, week_start, qty, value, stockout, promo
    sales_tag: str               # tag of the company's sales rows (simulated for demo, real for uploads)
    costs: dict                  # key -> {value, unit, tag, source, ...} (platform seeds + company overrides)
    ref: dict = field(repr=False)
    fingerprint: str = ""

    @property
    def data_tag(self) -> str:
        return derived_tag([self.sales_tag])


def drop_unfinished_week(sales: pd.DataFrame, last_day) -> pd.DataFrame:
    """Leave out the newest week while its daily sales have not reached Sunday: a part of a week would look like a
    fall in demand. `last_day` is the newest day of daily sales (None if the company sends weeks)."""
    if last_day is None or sales.empty:
        return sales
    newest = sales.week_start.max()
    done = sales[sales.week_start < newest]
    return done if 0 <= (pd.Timestamp(last_day) - newest).days < 6 and len(done) else sales


def add_delivered(sales: pd.DataFrame, delivered: pd.DataFrame, uploaded_until, today, least_weeks: int) -> tuple[pd.DataFrame, list[str]]:
    """(sales, tags of the added rows): the uploaded weeks, then the weeks delivered through this app. Nothing is added while the newest
    uploaded week is unfinished: it was left out, and the hole would look like a week without demand."""
    if uploaded_until is not None and (sales.empty or sales.week_start.max() < pd.Timestamp(uploaded_until)):
        return sales, []
    d = delivered_sales.usable(delivered, uploaded_until, today, least_weeks)
    if d.empty:
        return sales, []
    rows = d.drop(columns="tags").assign(week_start=pd.to_datetime(d.week_start), stockout=False, promo=False)
    out = rows if sales.empty else pd.concat([sales, rows], ignore_index=True)
    return out.sort_values(["product_id", "shop_id", "week_start"]).reset_index(drop=True), sorted({t for x in d.tags for t in x.split(",")})


def load(company_id) -> Snapshot:
    cid = str(company_id)
    eng = get_engine()
    with eng.connect() as c:
        co = c.execute(text("select slug, profile from companies where id = :cid"), {"cid": cid}).first()
        if co is None:
            raise ValueError(f"company {cid} not found")
        sfp = tuple(c.execute(text("""select count(*), sum(qty), sum(value), max(week_start), sum(stockout_flag::int),
                                      sum(promo_flag::int), string_agg(distinct source_tag, ',')
                                      from sales_weekly where company_id = :cid"""), {"cid": cid}).first())
        last_day = c.execute(text("select max(day) from sales_daily where company_id = :cid"), {"cid": cid}).scalar()
        shfp = tuple(c.execute(text("select count(*), max(id), sum(id) from shops where company_id = :cid"),
                               {"cid": cid}).first())
        products = pd.read_sql(text("""select id product_id, sku, name, category, pack_type, mrp::float mrp,
            ptr::float ptr, cogs::float cogs, case_size, weight_g, attrs::text attrs, source_tag from products
            where company_id = :cid order by id"""), c, params={"cid": cid})
        costs = {r["key"]: r for r in _costs(c, cid)}
        delivered = delivered_sales.read(c, cid)
    products["attrs"] = products["attrs"].map(json.loads)
    sales = _cached(cid, "sales", sfp, """select shop_id, product_id, week_start, qty, value::float value,
        stockout_flag stockout, promo_flag promo from sales_weekly where company_id = :cid
        order by product_id, shop_id, week_start""", {"cid": cid})
    sales["week_start"] = pd.to_datetime(sales.week_start)
    if sales.empty:   # SQL gives an empty result no number types
        sales = sales.astype({"qty": float, "value": float})
    sales = drop_unfinished_week(sales, last_day).reset_index(drop=True)
    sales, more_tags = add_delivered(sales, delivered, sfp[3], today(now()), delivered_sales.least_weeks())
    company_shops = _cached(cid, "shops", shfp + sfp[:1], """select id shop_id, shop_type, tier, union_or_ward_id,
        upazila_id, h3, attrs->>'shop_style' shop_style, st_x(geom) lon, st_y(geom) lat, source_tag
        from shops where company_id = :cid order by id""", {"cid": cid})
    ref = reference()
    pub = ref["public_shops"]
    shops = pd.concat([company_shops, pub[pub.shop_id.isin(sales.shop_id.unique())]], ignore_index=True)
    shops = shops.drop_duplicates("shop_id").set_index("shop_id", drop=False)
    sales_tag = sorted({*(sfp[6].split(",") if sfp[6] else []), *more_tags}) or ["estimated"]
    fp = hashlib.sha256(json.dumps([sfp, sales[sales.week_start > pd.Timestamp(sfp[3] or 0)].to_json() if more_tags else None, last_day, shfp, products.to_json()], default=str).encode()).hexdigest()[:16]
    return Snapshot(company_id=UUID(cid), slug=co.slug, profile=co.profile or {}, products=products, shops=shops,
                    sales=sales, sales_tag=derived_tag(sales_tag) if len(sales_tag) > 1 else sales_tag[0],
                    costs=costs, ref=ref, fingerprint=fp)


def stock(company_id, shop_ids) -> tuple[pd.DataFrame, str | None, dict]:
    """Shop stock counts of the last 26 weeks, their tag (None if there are none) and shop names by id."""
    with get_engine().connect() as c:
        st = pd.read_sql(text("""select shop_id, product_id, week_start, qty_on_hand, qty_on_order, source_tag
            from stock_weekly where company_id = :cid
            and week_start >= (select max(week_start) from stock_weekly where company_id = :cid) - 182"""),
                         c, params={"cid": str(company_id)})
        names = dict(c.execute(text("select id, coalesce(name, ext_id) from shops where id = any(:ids)"),
                               {"ids": [int(i) for i in shop_ids]}).all())
    st["week_start"] = pd.to_datetime(st.week_start)
    tags = sorted(set(st.source_tag))
    tag = None if not tags else (tags[0] if len(tags) == 1 else derived_tag(tags))
    return st.drop(columns="source_tag"), tag, names


def cost(costs: dict, key: str) -> tuple[float, str, str]:
    """(value, tag, unit) of a cost item; a range with no value uses its midpoint (the tag still says so)."""
    item = costs.get(key)
    if item is None:
        raise KeyError(f"cost item {key} is missing: add it to config/costs.yaml and run `python -m etl.costs`")
    v = item["value"]
    if v is None:
        lo, hi = item.get("value_min"), item.get("value_max")
        if lo is None or hi is None:
            raise ValueError(f"cost item {key} has no value and no range")
        v = (float(lo) + float(hi)) / 2
    return float(v), item["tag"], item["unit"]


def weather_upazila(units: pd.DataFrame, weather: pd.DataFrame) -> dict[str, str]:
    """Upazila-level units without their own weather point (the SCC) use the nearest upazila that has one."""
    have = units[units.id.isin(set(weather.upazila_id))].set_index("id")
    out = {u: u for u in have.index}
    for _, r in units[units.level.isin(["upazila", "city_corporation"]) & ~units.id.isin(have.index)].iterrows():
        out[r.id] = ((have.lon - r.lon) ** 2 + (have.lat - r.lat) ** 2).idxmin()
    return out
