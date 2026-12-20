"""Lane B: upload kinds of trade. Imported at the end of app.uploads."""
import pandas as pd
from sqlalchemy import text

from app.factory.stock_uploads import load_company_delivery
from app.trade.dealers import contact_phone
from app.trade.liftings import check_lifting
from app.uploads import _rows, register

DEALER_LIMITS = {"dealer_code": 32, "name": 200, "area": 120, "phone": 32}  # column widths of the table


def _check_dealers(df, rep, conn, company_id):
    for c, most in DEALER_LIMITS.items():
        rep.add("too_long", "error", f"`{c}` is longer than {most} characters.", df[c].str.len() > most)
    given = df.phone != ""
    df["phone"] = pd.Series([contact_phone(v) for v in df.phone], index=df.index, dtype=object)
    rep.add("phone", "warning", "`phone` is not a Bangladesh mobile number: kept as written.",
            given & ~df.phone.map(lambda v: str(v).startswith("+8801")))
    return df


def _load_dealers(df, conn, p: dict) -> int:
    rows = _rows(df, p)
    conn.execute(text("""insert into dealers (company_id, code, name, area, phone, address, source_tag)
        values (:cid, :dealer_code, :name, nullif(:area, ''), :phone, nullif(:address, ''), :tag)
        on conflict (company_id, code) do update set name=excluded.name, area=excluded.area, phone=excluded.phone,
        address=excluded.address, source_tag=excluded.source_tag"""), rows)
    return len(rows)


register("dealers", required=["dealer_code", "name"], optional=["area", "phone", "address"], key=["dealer_code"],
         check=_check_dealers, loader=_load_dealers)

# Same table and loader as `company_delivery`; here the dealer is required and a blank amount is priced.
register("lifting", required=["day", "dealer_code", "sku", "cartons"], optional=["amount"],
         key=["day", "dealer_code", "sku"], numeric=("cartons", "amount"), check=check_lifting,
         loader=load_company_delivery)
