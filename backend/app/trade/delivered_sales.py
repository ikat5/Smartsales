"""Delivered goods as weekly sales for the analyses (AI-002). Orders that were not delivered never count."""
from datetime import date, timedelta

import pandas as pd
import yaml
from sqlalchemy import text

from app.config import CONFIG_DIR

SQL = """select o.shop_id, (x->>'product_id')::int product_id, cast(date_trunc('week', t.at at time zone 'Asia/Dhaka') as date) week_start,
        sum((x->>'delivered')::int)::float8 qty, sum((x->>'delivered')::int * l.unit_price)::float8 as value, string_agg(distinct t.source_tag, ',') tags
    from delivery_trips t join orders o on o.id = t.order_id cross join lateral jsonb_array_elements(t.lines) x
    join order_lines l on l.order_id = o.id and l.product_id = (x->>'product_id')::int
    where t.company_id = :c and t.outcome = 'delivered' and (x->>'delivered')::int > 0 group by 1, 2, 3 order by 2, 1, 3"""


def usable(d: pd.DataFrame, last_upload: date | None, today: date, least_weeks: int) -> pd.DataFrame:
    """The full weeks after the uploaded sales. An uploaded week is never counted again. If weeks are missing between the upload and the first
    delivery, nothing is used: the hole would look like weeks without demand. Without any upload, `least_weeks` full weeks are needed."""
    this_week = today - timedelta(days=today.weekday())
    d = d[d.week_start < this_week]
    if last_upload is not None:
        d = d[d.week_start > last_upload]
        return d if not d.empty and d.week_start.min() == last_upload + timedelta(days=7) else d.iloc[:0]
    return d if not d.empty and (this_week - d.week_start.min()).days >= 7 * least_weeks else d.iloc[:0]


def read(conn, cid) -> pd.DataFrame:
    return pd.read_sql(text(SQL), conn, params={"c": str(cid)})


def least_weeks() -> int:
    return yaml.safe_load((CONFIG_DIR / "engines.yaml").read_text(encoding="utf-8"))["forecast"]["min_history_weeks"]


def enough(conn, cid, today: date) -> bool:
    """A company without uploaded sales: are its deliveries enough for the analyses?"""
    first = conn.execute(text("""select min((at at time zone 'Asia/Dhaka')::date) from delivery_trips where company_id = :c and outcome = 'delivered'"""), {"c": cid}).scalar()
    this_week = today - timedelta(days=today.weekday())
    return first is not None and (this_week - (first - timedelta(days=first.weekday()))).days >= 7 * least_weeks()
