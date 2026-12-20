"""Upload kinds of lane A (factory and data). Add each one with app.uploads.register(); app.uploads imports this module."""
import pandas as pd
from sqlalchemy import text

from app import uploads
from app.factory.sr_targets import parse_month
from app.factory.stock_uploads import (
    check_company_delivery,
    check_stock_adjustment,
    load_company_delivery,
    load_damaged_stock,
    load_opening_stock,
)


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


def _check_sr_targets(df: pd.DataFrame, rep: uploads.Report, conn, company_id) -> pd.DataFrame:
    men = set(conn.execute(text("select ext_id from salesmen where company_id = :cid"), {"cid": company_id}).scalars())
    skus = set(conn.execute(text("select sku from products where company_id = :cid"), {"cid": company_id}).scalars())
    rep.add("unknown_salesman", "error", "Unknown `salesman_id`: upload salesmen first.", ~df.salesman_id.isin(men))
    rep.add("unknown_product", "error", "Unknown `sku`: upload products first.", ~df.sku.isin(skus))
    parsed, bad = [], []
    for raw in df["month"]:
        try:
            parsed.append(parse_month(str(raw)))
            bad.append(False)
        except ValueError:
            parsed.append(None)
            bad.append(True)
    rep.add("month", "error", "`month` must be YYYY-MM or YYYY-MM-DD.", bad)
    df["month"] = parsed
    return df


def _load_sr_targets(df: pd.DataFrame, conn, p: dict) -> int:
    rows = [{**p, **r} for r in df.to_dict("records")]
    conn.execute(text("""insert into sr_targets (company_id, salesman_id, product_id, month, target_qty, source_tag)
        select :cid, m.id, pr.id, :month, :target_qty, :tag
        from salesmen m, products pr
        where m.company_id = :cid and m.ext_id = :salesman_id
          and pr.company_id = :cid and pr.sku = :sku
        on conflict (salesman_id, product_id, month) do update set
          target_qty = excluded.target_qty, source_tag = excluded.source_tag"""), rows)
    return len(rows)


uploads.register(
    "sr_targets",
    required=["salesman_id", "sku", "month", "target_qty"],
    optional=[],
    key=["salesman_id", "sku", "month"],
    numeric=("target_qty",),
    check=_check_sr_targets,
    loader=_load_sr_targets,
)

uploads.register(
    "opening_stock",
    required=["day", "sku", "cartons"],
    optional=["note"],
    key=["day", "sku"],
    numeric=("cartons",),
    check=check_stock_adjustment,
    loader=load_opening_stock,
)
uploads.register(
    "damaged_stock",
    required=["day", "sku", "cartons"],
    optional=["note"],
    key=["day", "sku"],
    numeric=("cartons",),
    check=check_stock_adjustment,
    loader=load_damaged_stock,
)
uploads.register(
    "company_delivery",
    required=["day", "sku", "cartons"],
    optional=["dealer_code", "amount"],
    key=["day", "sku", "dealer_code"],
    numeric=("cartons", "amount"),
    check=check_company_delivery,
    loader=load_company_delivery,
)
