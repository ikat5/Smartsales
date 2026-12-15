"""Shared ETL helpers: config, idempotent downloads, DB writes and run records (rule 4)."""
import hashlib
import json
import logging
import time
import zipfile
from contextlib import contextmanager
from datetime import date, datetime, timezone
from pathlib import Path

import geopandas as gpd
import pandas as pd
import requests
import yaml
from sqlalchemy import text

from app.config import CONFIG_DIR, DERIVED_DIR, RAW_DIR, REPORTS_DIR  # noqa: F401  (re-exported)
from app.db import get_engine

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
UA = {"User-Agent": "sylhet-smartsales-etl/0.1"}
BASE_LEVELS = ("union", "pourashava", "ward")
UTM = 32646  # metric CRS for Sylhet (UTM 46N)


def log(name: str) -> logging.Logger:
    return logging.getLogger(name)


def load_yaml(name: str) -> dict:
    return yaml.safe_load((CONFIG_DIR / name).read_text(encoding="utf-8"))


def download(url: str, dest: Path, min_bytes: int = 1024, timeout: int = 600) -> Path:
    """Download once; skip if the file exists. Refuses HTML bodies (blocked/challenge pages)."""
    if dest.exists() and dest.stat().st_size >= min_bytes:
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    for attempt in range(3):
        try:
            with requests.get(url, stream=True, timeout=timeout, headers=UA) as r:
                r.raise_for_status()
                if "text/html" in r.headers.get("content-type", ""):
                    raise RuntimeError(f"{url} returned HTML (blocked or moved)")
                with open(tmp, "wb") as f:
                    for chunk in r.iter_content(1 << 20):
                        f.write(chunk)
            if tmp.stat().st_size < min_bytes:
                raise RuntimeError(f"{url} too small ({tmp.stat().st_size} bytes)")
            tmp.rename(dest)
            return dest
        except Exception:
            if attempt == 2:
                raise
            time.sleep(5 * (attempt + 1))
    return dest


def unzip(zip_path: Path, out_dir: Path) -> Path:
    marker = out_dir / ".unzipped"
    if not marker.exists():
        out_dir.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(zip_path) as z:
            z.extractall(out_dir)
        marker.touch()
    return out_dir


def code_version(script: str | Path) -> str:
    return "sha256:" + hashlib.sha256(Path(script).read_bytes()).hexdigest()[:16]


def _json_default(o):
    if isinstance(o, (date, datetime)):
        return o.isoformat()
    if hasattr(o, "item"):
        return o.item()
    return str(o)


@contextmanager
def etl_run(name: str, script: str, params: dict | None = None, inputs: dict | None = None):
    """Record an ETL run in engine_runs (inputs, params, code version, outputs)."""
    outputs: dict = {}
    started = datetime.now(timezone.utc)
    status = "failed"
    try:
        yield outputs
        status = "succeeded"
    except Exception as e:
        outputs["error"] = repr(e)[:2000]
        raise
    finally:
        with get_engine().begin() as c:
            c.execute(
                text("""insert into engine_runs (id, company_id, engine, code_version, seed, params, inputs, outputs,
                         status, started_at, finished_at)
                        values (gen_random_uuid(), null, :engine, :cv, :seed, cast(:params as jsonb),
                         cast(:inputs as jsonb), cast(:outputs as jsonb), :status, :started, now())"""),
                dict(engine=f"etl.{name}", cv=code_version(script), seed=(params or {}).get("seed"),
                     params=json.dumps(params or {}, default=_json_default),
                     inputs=json.dumps(inputs or {}, default=_json_default),
                     outputs=json.dumps(outputs, default=_json_default), status=status, started=started),
            )


def replace_rows(table: str, df: pd.DataFrame | gpd.GeoDataFrame, where: str = "true", params: dict | None = None,
                 dtype: dict | None = None) -> int:
    """Idempotent load: delete matching rows, then append, in one transaction."""
    with get_engine().begin() as c:
        c.execute(text(f"delete from {table} where {where}"), params or {})
        if len(df):
            if isinstance(df, gpd.GeoDataFrame):
                df.to_postgis(table, c, if_exists="append", index=False, dtype=dtype, chunksize=2000)
            else:
                df.to_sql(table, c, if_exists="append", index=False, dtype=dtype, method="multi", chunksize=1000)
    return len(df)


def read_units(levels: tuple[str, ...] | None = None) -> gpd.GeoDataFrame:
    q = "select * from admin_units"
    if levels:
        q += " where level in (" + ",".join(f"'{lv}'" for lv in levels) + ")"
    return gpd.read_postgis(text(q), get_engine(), geom_col="geom")


def upsert_gdf(gdf: gpd.GeoDataFrame, table: str, key: list[str], geom_type: str, where_stale: str | None = None) -> dict:
    """Upsert rows through a staging table; staged columns are cast to the target column types.

    Rows matching `where_stale` but absent from gdf are deleted. Used instead of delete+insert where other tables
    reference the rows (deleting would cascade). Dict/JSON columns must already be JSON text.
    """
    from geoalchemy2 import Geometry
    stage = f"_stage_{table}"
    cols = list(gdf.columns)
    with get_engine().begin() as c:
        types = dict(c.execute(text("""select attname, format_type(atttypid, atttypmod) from pg_attribute
                                       where attrelid = cast(:t as regclass) and attnum > 0 and not attisdropped"""),
                               {"t": table}).all())
        s = {col: f"cast(s.{col} as {types[col]})" for col in cols}
        key_match = " and ".join(f"t.{k} is not distinct from {s[k]}" for k in key)
        c.execute(text(f"drop table if exists {stage}"))
        gdf.to_postgis(stage, c, index=False, chunksize=5000, dtype={gdf.geometry.name: Geometry(geom_type, 4326)})
        n_upd = c.execute(text(f"update {table} t set " + ", ".join(f"{col} = {s[col]}" for col in cols if col not in key)
                               + f" from {stage} s where {key_match}")).rowcount
        n_ins = c.execute(text(f"insert into {table} ({', '.join(cols)}) select {', '.join(s[c_] for c_ in cols)} "
                               f"from {stage} s where not exists (select 1 from {table} t where {key_match})")).rowcount
        n_del = 0
        if where_stale:
            n_del = c.execute(text(f"delete from {table} t where ({where_stale}) and not exists "
                                   f"(select 1 from {stage} s where {key_match})")).rowcount
        c.execute(text(f"drop table {stage}"))
    return {"updated": n_upd, "inserted": n_ins, "deleted": n_del}
