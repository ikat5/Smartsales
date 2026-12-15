"""Engine benchmark (spec 4.2.1 and 6.7): Kaggle FMCG smoke test through the real upload path and forecast engine.

The Kaggle dataset `beatafaron/fmcg-daily-sales-data-to-2022-2024` (synthetic FMCG daily sales, not Sylhet) is mapped
to our upload templates and run end-to-end in a throwaway company:
  shops.csv    one shop per region x channel. The dataset has no locations, so shops are placed at Sylhet
               base-unit points read from the DB only to pass the "inside Sylhet" check; these points mean nothing.
  products.csv one row per sku (price = median price_unit, in the dataset's own currency)
  sales.csv    daily rows (`date`), units_sold as qty (negative = returns), stock_available == 0 as stockout
Then: upload validator -> loader -> forecast engine -> WAPE vs SeasonalNaive -> `benchmarks` row (tag benchmark).
The company and its cached results are deleted afterwards. M5 is not run (the competition rules are not accepted).
  python -m engines.benchmark
"""
from __future__ import annotations

import io
import json
import logging
import secrets
import shutil
import time

import pandas as pd
from sqlalchemy import text

from app import uploads
from app.config import RAW_DIR, REPORTS_DIR
from app.db import get_engine
from engines import data as D
from engines.run import run_engine

L = logging.getLogger("engines.benchmark")
DATASET = "beatafaron/fmcg-daily-sales-data-to-2022-2024"
FILE = RAW_DIR / "kaggle" / "fmcg" / "FMCG_2022_2024.csv"


def templates(df: pd.DataFrame, points: pd.DataFrame) -> dict[str, bytes]:
    """Map the Kaggle columns to our upload templates (CSV bytes)."""
    shops = df[["region", "channel"]].drop_duplicates().sort_values(["region", "channel"]).reset_index(drop=True)
    shops["shop_id"] = "KG-" + shops.region + "-" + shops.channel
    shops["name"] = "Kaggle " + shops.region + " " + shops.channel
    shops[["lat", "lon"]] = points[["lat", "lon"]].iloc[: len(shops)].values
    prods = df.groupby("sku").agg(name=("sku", "first"), category=("category", "first"),
                                  ptr=("price_unit", "median")).reset_index()
    prods["mrp"] = prods.ptr
    sales = pd.DataFrame({"date": df.date, "shop_id": "KG-" + df.region + "-" + df.channel, "sku": df.sku,
                          "qty": df.units_sold, "stockout_flag": (df.stock_available == 0).astype(int),
                          "promo_flag": df.promotion_flag.astype(int)})
    out = {}
    for k, t in (("shops", shops[["shop_id", "name", "lat", "lon"]]), ("products", prods), ("sales", sales)):
        buf = io.StringIO()
        t.to_csv(buf, index=False)
        out[k] = buf.getvalue().encode()
    return out


def load_kind(kind: str, raw: bytes, cid) -> dict:
    """The same path as POST /uploads + the load_upload job: read, validate, load valid rows."""
    with get_engine().begin() as conn:
        df, rep = uploads.read_csv(raw, kind)
        clean = uploads.validate(kind, df, rep, conn, cid) if df is not None else None
        report = rep.as_dict()
        if not report["can_load"]:
            raise RuntimeError(f"{kind}.csv rejected by the validator: {report['issues']}")
        written = uploads.load(kind, clean, conn, cid)
    return {"report": {k: report[k] for k in ("rows_in", "rows_valid", "rows_excluded", "forecast_blocked")},
            "issues": [{k: i[k] for k in ("check", "severity", "rows", "message")} for i in report["issues"]], **written}


def main() -> dict:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    status = {"dataset": DATASET, "tag": "benchmark", "label": D.load_yaml("engines.yaml")["benchmark"]["label"]}
    if not FILE.exists():
        status.update(status="skipped", reason=f"{FILE} missing: run `python -m etl.kaggle_fetch`")
        L.warning(status["reason"])
        return status
    t0 = time.time()
    eng = get_engine()
    df = pd.read_csv(FILE)
    points = pd.read_sql(text("""select st_y(st_pointonsurface(geom)) lat, st_x(st_pointonsurface(geom)) lon
                                 from admin_units where is_base_unit order by id limit 50"""), eng)
    files = templates(df, points)
    slug = f"kaggle-smoke-{secrets.token_hex(3)}"
    with eng.begin() as c:
        cid = c.execute(text("""insert into companies (id, slug, name, profile) values (gen_random_uuid(), :s,
                                'Kaggle FMCG smoke test (benchmark)', '{"benchmark": true}') returning id"""),
                        {"s": slug}).scalar()
    try:
        steps = {k: load_kind(k, files[k], cid) for k in ("shops", "products", "sales")}
        with eng.begin() as c:  # benchmark rows, not the company's own record
            c.execute(text("update sales_weekly set source_tag = 'benchmark' where company_id = :cid"), {"cid": cid})
        run = run_engine(cid, "forecast")
        res = json.loads((D.CACHE / str(cid) / "results" / "forecast" / "summary.json").read_text())
        m = res["metrics"]
        status.update(status="ok", crashed=False, steps=steps, forecast_run=run, tag_seen=res["tag"],
                      metrics={k: m.get(k) for k in ("series", "upazila_product_week", "division_product_week",
                                                     "series_dense_lightgbm", "series_sparse", "sparse_model",
                                                     "n_series", "history_weeks")},
                      seconds=round(time.time() - t0, 1))
        with eng.begin() as c:
            c.execute(text("""insert into benchmarks (name, dataset, metric, value, baseline_value, details, source_tag)
                              values (:n, :d, 'WAPE', :v, :b, cast(:det as jsonb), 'benchmark')"""),
                      dict(n="Kaggle FMCG daily sales: pipeline smoke test (8-week holdout, series level)", d=DATASET,
                           v=m["series"]["wape_model"], b=m["series"]["wape_seasonal_naive"],
                           det=json.dumps({"metrics": status["metrics"], "baseline": "SeasonalNaive(52)",
                                           "label": status["label"], "note": "synthetic public data; M5 not run",
                                           "steps": steps}, default=str)))
    except Exception as e:  # report the crash; the demo does not depend on Kaggle
        status.update(status="failed", crashed=True, error=f"{type(e).__name__}: {e}"[:2000])
        L.exception("benchmark failed")
    finally:
        with eng.begin() as c:
            c.execute(text("delete from engine_runs where company_id = :cid"), {"cid": cid})
            c.execute(text("delete from companies where id = :cid"), {"cid": cid})  # cascades to its rows
        shutil.rmtree(D.CACHE / str(cid), ignore_errors=True)
    (REPORTS_DIR / "phase_4_kaggle_smoke.json").write_text(json.dumps(status, indent=1, default=str))
    L.info("benchmark %s", {k: status.get(k) for k in ("status", "seconds")})
    return status


if __name__ == "__main__":
    print(json.dumps(main(), indent=1, default=str)[:4000])
