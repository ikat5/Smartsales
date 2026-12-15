"""Run the sales simulator for the `demo` company and load the result.

Steps: demo company + products (config/products.yaml) -> synthetic top-up shops where Mendeley is thin ->
inputs from the DB (shops, H3 features, NASA POWER weather, calendar) -> simulator.sim.simulate ->
sales_weekly (company demo, tag simulated) + true drivers in data/derived/simulator/ + plots in reports/.
Usage: python -m simulator.run
"""
import hashlib
import io
import json

import geopandas as gpd
import h3
import numpy as np
import pandas as pd
from sqlalchemy import text

from app.db import get_engine
from etl.common import DERIVED_DIR, REPORTS_DIR, etl_run, load_yaml, log, upsert_gdf
from simulator.plots import make_plots
from simulator.sim import SimInputs, checksum, simulate

L = log("simulator")
TRUTH_DIR = DERIVED_DIR / "simulator"
CELL_COLS = ["affluence_index", "women_share", "youth_share", "dist_university_km", "dist_college_km",
             "pop_density_km2", "n_tea_estate", "n_industrial", "haor_flag", "pop_total"]


def ensure_company(c, comp: dict) -> str:
    profile = json.dumps({"factory_city": comp["factory_city"], "simulated": True})
    return str(c.execute(text("""insert into companies (id, slug, name, profile) values (gen_random_uuid(), :s, :n,
                                 cast(:p as jsonb)) on conflict (slug) do update set name = excluded.name
                                 returning id"""), dict(s=comp["slug"], n=comp["name"], p=profile)).scalar())


def upsert_products(c, company_id: str, products: list[dict], tag: str) -> dict:
    for p in products:
        attrs = json.dumps({k: p[k] for k in ("volume_share", "reach", "annual_growth", "sensitivity")})
        c.execute(text("""insert into products (company_id, sku, name, category, pack_type, mrp, ptr, cogs, case_size,
                          weight_g, attrs, source_tag) values (:cid, :sku, :name, :cat, :pack, :mrp, :ptr, :cogs, :case,
                          :w, cast(:attrs as jsonb), :tag)
                          on conflict (company_id, sku) do update set name=excluded.name, category=excluded.category,
                          pack_type=excluded.pack_type, mrp=excluded.mrp, ptr=excluded.ptr, cogs=excluded.cogs,
                          case_size=excluded.case_size, weight_g=excluded.weight_g, attrs=excluded.attrs,
                          source_tag=excluded.source_tag"""),
                  dict(cid=company_id, sku=p["sku"], name=p["name"], cat=p["category"], pack=p["pack_type"],
                       mrp=p["mrp"], ptr=p["ptr"], cogs=p["cogs"], case=p["case_size"], w=p["weight_g"],
                       attrs=attrs, tag=tag))
    rows = c.execute(text("select sku, id, ptr from products where company_id = :cid"), dict(cid=company_id)).all()
    return {r.sku: (r.id, float(r.ptr)) for r in rows}


def topup_shops(company_id: str, cfg: dict, seed: int) -> dict:
    """Synthetic shops in unions/wards whose shops per 1,000 people are below the configured percentile."""
    eng = get_engine()
    tc = cfg["topup"]
    units = pd.read_sql(text("""select u.id, u.district_id, u.population, count(s.id) shops from admin_units u
                                left join shops s on s.union_or_ward_id = u.id and s.company_id is null
                                where u.is_base_unit group by u.id, u.district_id, u.population order by u.id"""), eng)
    units["per_1000"] = units.shops / units.population * 1000
    target = float(np.percentile(units.per_1000, tc["percentile"]))
    units["add"] = np.clip(np.round(target * units.population / 1000 - units.shops), 0, tc["max_per_unit"]).astype(int)
    need = units[units["add"] > 0]
    cells = pd.read_sql(text("""select h3, union_or_ward_id, upazila_id, (features->>'pop_total')::float pop
                                from h3_cells order by h3"""), eng)
    types = pd.read_sql(text("""select u.district_id, s.shop_type, count(*) n from shops s join admin_units u
                                on u.id = s.union_or_ward_id where s.company_id is null and s.shop_type is not null
                                group by 1, 2 order by 1, 2"""), eng)
    rng = np.random.default_rng([seed, 1])
    rows = []
    for u in need.itertuples():
        cu = cells[cells.union_or_ward_id == u.id]
        if cu.empty:
            continue
        w = cu["pop"].values + 1e-6
        picks = rng.choice(len(cu), size=u.add, p=w / w.sum())
        tt = types[types.district_id == u.district_id]
        st = rng.choice(tt.shop_type.values, size=u.add, p=(tt.n / tt.n.sum()).values)
        for i, (ci, t) in enumerate(zip(picks, st)):
            cell = cu.iloc[ci]
            lat, lng = h3.cell_to_latlng(cell.h3)
            lat, lng = lat + rng.uniform(-0.0015, 0.0015), lng + rng.uniform(-0.0015, 0.0015)
            rows.append(dict(company_id=company_id, source="simulator", ext_id=f"SIM-{u.id}-{i:03d}", name=None,
                             shop_type=t, tier=None, union_or_ward_id=u.id, upazila_id=cell.upazila_id,
                             h3=h3.latlng_to_cell(lat, lng, 8), gps_imputed=False,
                             attrs=json.dumps({"synthetic": True, "reason": "topup_thin_mendeley"}),
                             source_tag="simulated", lng=lng, lat=lat))
    df = pd.DataFrame(rows)
    gdf = gpd.GeoDataFrame(df.drop(columns=["lng", "lat"]), geometry=gpd.points_from_xy(df.lng, df.lat),
                           crs=4326).rename_geometry("geom")
    load = upsert_gdf(gdf, "shops", key=["company_id", "source", "ext_id"], geom_type="POINT",
                      where_stale=f"t.company_id = '{company_id}' and t.source = 'simulator'")
    return {"target_shops_per_1000": round(target, 3), "units_topped_up": int(len(need)), "shops_added": len(gdf),
            "load": load}


def load_inputs(company_id: str, cfg: dict) -> SimInputs:
    eng = get_engine()
    shops = pd.read_sql(text("""select s.id shop_id, s.h3, s.upazila_id, u.district_id, s.shop_type,
                                s.attrs->>'shop_importance' importance from shops s
                                join admin_units u on u.id = s.union_or_ward_id
                                where s.company_id is null or s.company_id = :cid order by s.id"""), eng,
                        params=dict(cid=company_id))
    feats = pd.read_sql(text("select h3, features from h3_cells order by h3"), eng)
    cells = pd.DataFrame(feats.features.tolist(), index=feats.h3)[CELL_COLS]
    missing = set(shops.h3) - set(cells.index)
    if missing:  # shop points just outside the polyfill: use the nearest cell's features
        for m in missing:
            ring = next((c for k in range(1, 4) for c in h3.grid_ring(m, k) if c in cells.index), None)
            cells.loc[m] = cells.loc[ring]
    wx = pd.read_sql(text("""select upazila_id, date_trunc('week', date)::date week_start, count(*) days,
                             avg(tmin_c) tmin_c, avg(tmax_c) tmax_c, avg(humidity_pct) humidity_pct
                             from weather_daily group by 1, 2 order by 1, 2"""), eng)
    wx = wx[wx.days == 7].drop(columns="days")
    wx["week_start"] = pd.to_datetime(wx.week_start)
    last_full = wx.groupby("week_start").size()
    last_full = last_full[last_full == wx.upazila_id.nunique()].index.max()
    end = last_full if cfg["end_week"] == "auto" else pd.Timestamp(cfg["end_week"])
    weeks = pd.date_range(pd.Timestamp(cfg["start_week"]), end, freq="W-MON")
    events = pd.read_sql(text("select event_key, start_date, end_date from calendar_events order by 1, 2"), eng)
    # Units without their own weather point (SCC) use the nearest upazila that has one.
    cents = pd.read_sql(text("""select id, st_x(centroid) x, st_y(centroid) y from admin_units
                                where level in ('upazila','city_corporation')"""), eng).set_index("id")
    have = cents.loc[sorted(set(wx.upazila_id))]
    mapping = {}
    for uid in set(shops.upazila_id) - set(have.index):
        d = (have.x - cents.loc[uid, "x"]) ** 2 + (have.y - cents.loc[uid, "y"]) ** 2
        mapping[uid] = d.idxmin()
    return SimInputs(shops=shops, cells=cells, weather=wx, events=events, weeks=weeks, weather_upazila=mapping)


def write_sales(company_id: str, sales: pd.DataFrame, prod: dict) -> int:
    df = pd.DataFrame({
        "company_id": company_id, "shop_id": sales.shop_id.values,
        "product_id": sales.sku.map(lambda s: prod[s][0]).values, "week_start": sales.week_start.values,
        "qty": sales.qty.values.astype(float),
        "value": (sales.qty * sales.sku.map(lambda s: prod[s][1])).round(2).values,
        "stockout_flag": sales.stockout_flag.values, "promo_flag": sales.promo_flag.values, "source_tag": "simulated"})
    buf = io.StringIO()
    df.to_csv(buf, index=False, header=False)
    raw = get_engine().raw_connection()
    try:
        with raw.cursor() as cur:
            cur.execute("delete from sales_weekly where company_id = %s", (company_id,))
            with cur.copy("copy sales_weekly (company_id, shop_id, product_id, week_start, qty, value, stockout_flag, "
                          "promo_flag, source_tag) from stdin with (format csv)") as cp:
                cp.write(buf.getvalue())
        raw.commit()
    finally:
        raw.close()
    return len(df)


def main() -> dict:
    cfg = load_yaml("simulator.yaml")
    pcfg = load_yaml("products.yaml")
    products = pcfg["products"]
    cfg_hash = hashlib.sha256(json.dumps([cfg, pcfg], sort_keys=True, default=str).encode()).hexdigest()[:16]
    with etl_run("simulator", __file__, params={"seed": cfg["seed"], "config_sha": cfg_hash, **cfg},
                 inputs={"products": [p["sku"] for p in products]}) as out:
        with get_engine().begin() as c:
            company_id = ensure_company(c, cfg["company"])
            prod = upsert_products(c, company_id, products, pcfg["_meta"]["tag"])
            # Old demo sales go first: re-creating synthetic shops would otherwise cascade into them anyway.
            c.execute(text("delete from sales_weekly where company_id = :cid"), dict(cid=company_id))
        out["company_id"] = company_id
        out["topup"] = topup_shops(company_id, cfg, cfg["seed"])
        inp = load_inputs(company_id, cfg)
        res = simulate(inp, cfg, products)
        if len(res.sales) > cfg["max_rows"]:
            raise RuntimeError(f"{len(res.sales)} sales rows exceeds max_rows {cfg['max_rows']}")
        out["sales_rows"] = write_sales(company_id, res.sales, prod)
        out["checksum"] = checksum(res.sales)
        out["summary"] = res.summary
        TRUTH_DIR.mkdir(parents=True, exist_ok=True)
        for name, df in res.truth.items():
            df.to_parquet(TRUTH_DIR / f"{name}.parquet", index=False)
        res.sales.to_parquet(TRUTH_DIR / "sales_with_truth.parquet", index=False)
        out["plots"] = make_plots(res, inp.events, REPORTS_DIR, products)
        (REPORTS_DIR / "phase_2_simulator_summary.json").write_text(json.dumps(out, indent=2, default=str))
    L.info("simulator done: %s", {k: v for k, v in out.items() if k != "plots"})
    return out


if __name__ == "__main__":
    main()
