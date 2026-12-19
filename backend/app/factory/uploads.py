"""Upload kinds of lane A (factory and data). Add each one with app.uploads.register(); app.uploads imports this module."""
import pandas as pd
from sqlalchemy import text

from app import uploads


def _check_raw_materials(df: pd.DataFrame, rep: uploads.Report, conn, company_id) -> pd.DataFrame:
    df = df.copy()
    df["unit"] = df["unit"].where(df["unit"] != "", "kg")
    rep.add("name_length", "error", "`name` is longer than 120 characters.", df["name"].str.len() > 120)
    rep.add("code_length", "error", "`code` is longer than 32 characters.", df["code"].str.len() > 32)
    rep.add("unit_length", "error", "`unit` is longer than 16 characters.", df["unit"].str.len() > 16)
    return df


def _load_raw_materials(df: pd.DataFrame, conn, p: dict) -> int:
    rows = [{**p, **r} for r in df.to_dict("records")]
    if not rows:
        return 0
    conn.execute(
        text("""insert into raw_materials (company_id, code, name, unit, source_tag)
                values (:cid, nullif(:code, ''), :name, coalesce(nullif(:unit, ''), 'kg'), :tag)
                on conflict (company_id, name) do update set
                  code = coalesce(excluded.code, raw_materials.code),
                  unit = excluded.unit,
                  source_tag = excluded.source_tag"""),
        rows,
    )
    return len(rows)


uploads.register(
    "raw_materials",
    required=["name"],
    optional=["code", "unit"],
    key=["name"],
    check=_check_raw_materials,
    loader=_load_raw_materials,
)
