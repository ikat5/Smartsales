"""CSV upload: templates, quality checks (section 6.6) and loading. Demo and company data use the same tables.

Flow: POST /uploads validates and stores the file -> the user reads the quality report -> POST /uploads/{id}/confirm
queues a `load_upload` job -> the worker validates again against the current DB and loads the valid rows.
Rows with an error are excluded and counted in the report; nothing is dropped silently.
"""
import io
import re
from dataclasses import dataclass, field

import h3
import numpy as np
import pandas as pd
from sqlalchemy import text

from app.config import ROOT

UPLOAD_DIR = ROOT / "data" / "uploads"
MAX_BYTES = 50 * 2**20
LOADED_TAG = "real"  # uploaded company data is the company's own record

TEMPLATES = {
    "shops": dict(required=["shop_id", "name", "lat", "lon"], optional=["shop_type", "tier", "upazila"],
                  key=["shop_id"]),
    "products": dict(required=["sku", "name"],
                     optional=["category", "pack_type", "mrp", "ptr", "cogs", "case_size", "weight_g", "volume", "brand", "subcategory", "launched_on"],
                     key=["sku"]),
    "sales": dict(required=["week_start", "shop_id", "sku", "qty"], optional=["value", "stockout_flag", "promo_flag"],
                  key=["week_start", "shop_id", "sku"]),
    "stock": dict(required=["week_start", "shop_id", "sku", "qty_on_hand"], optional=["qty_on_order"],
                  key=["week_start", "shop_id", "sku"]),
    "salesmen": dict(required=["salesman_id", "name"], optional=["base_union_or_ward_id"], key=["salesman_id"]),
    "visits": dict(required=["salesman_id", "shop_id", "visit_ts"], optional=["productive", "lines"],
                   key=["salesman_id", "shop_id", "visit_ts"]),
}
REQUIRED_FILES = ("shops", "products", "sales")
NUMERIC = {"lat", "lon", "mrp", "ptr", "cogs", "case_size", "weight_g", "qty", "value", "qty_on_hand", "qty_on_order", "lines"}
NON_NEGATIVE = {"mrp", "ptr", "cogs", "case_size", "weight_g", "qty_on_hand", "qty_on_order", "lines"}
BOOL = {"stockout_flag", "promo_flag", "productive"}
TRUE, FALSE = {"1", "true", "yes", "y", "t"}, {"0", "false", "no", "n", "f", ""}
TIERS = {"A", "B", "C", "D"}
BANGLA = re.compile("[ঀ-৿]")
MAX_FAILED_ROWS = 200  # rows listed one by one in a report; the counts always cover the whole file
MONEY = {"mrp", "ptr", "cogs", "value", "amount"}
_CURRENCY_RE = re.compile(r"(?i)^(?:tk\.?|bdt|৳)\s*|\s*(?:/[-=]|tk\.?|bdt|৳)$")
_BN_DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
WARN_WEEKS, BLOCK_WEEKS = 13, 6  # under 3 months: warning; under 6 weeks: forecast blocked


def clean_money(raw: str) -> str:
    """A price as a plain number: 'Tk. 1,234.50', '120/-' and '১২০ ৳' lose the currency and commas; a lone dash is empty."""
    s = (raw or "").strip().translate(_BN_DIGITS)
    while (t := _CURRENCY_RE.sub("", s).strip()) != s:
        s = t
    return "" if s in ("-", "–", "—") else s.replace(",", "").strip()


@dataclass
class Report:
    kind: str
    rows_in: int
    issues: list = field(default_factory=list)
    stats: dict = field(default_factory=dict)
    fatal: bool = False
    bad: np.ndarray | None = None
    forecast_blocked: bool | None = None
    lines: list[int] | None = None  # file line of each row, when the file was not a plain CSV
    labels: list[str] = field(default_factory=list)  # what each row calls itself, for the list of failed rows
    why: dict = field(default_factory=dict)  # row -> reasons it was excluded
    duplicate: int = 0

    def line(self, i) -> int:
        return int(self.lines[i]) if self.lines else int(i) + 2  # CSV line numbers (header is line 1)

    def add(self, check: str, severity: str, message: str, mask=None, exclude: bool | None = None):
        """File-level issue when mask is None; otherwise a row-level issue (errors exclude the rows)."""
        if mask is None:
            self.fatal |= severity == "error"
            self.issues.append(dict(check=check, severity=severity, rows=0, examples=[], message=message))
            return
        mask = np.asarray(mask, dtype=bool)
        if not mask.any():
            return
        if exclude if exclude is not None else severity == "error":
            self.bad |= mask
            for i in np.flatnonzero(mask):
                self.why.setdefault(int(i), []).append(message)
        idx = np.flatnonzero(mask)
        if check == "duplicate":
            self.duplicate = len(idx)
        self.issues.append(dict(check=check, severity=severity, rows=int(len(idx)),
                                examples=[self.line(i) for i in idx[:5]],
                                message=message))

    def as_dict(self) -> dict:
        valid = 0 if self.fatal or self.bad is None else int((~self.bad).sum())
        failed = [dict(line=self.line(i), label=self.labels[i] if i < len(self.labels) else "", reasons=self.why[i])
                  for i in sorted(self.why)[:MAX_FAILED_ROWS]]
        return dict(kind=self.kind, rows_in=self.rows_in, rows_valid=valid, rows_excluded=self.rows_in - valid,
                    rows_duplicate=self.duplicate, failed_rows=failed,
                    can_load=not self.fatal and valid > 0, forecast_blocked=self.forecast_blocked,
                    issues=self.issues, stats=self.stats)


def read_csv(raw: bytes, kind: str, lines: list[int] | None = None, notes=()) -> tuple[pd.DataFrame | None, Report]:
    """`lines` and `notes` come from the column mapping (app.factory.excel_import.apply_mapping)."""
    rep = Report(kind, 0, lines=lines)
    try:
        txt = raw.decode("utf-8-sig")
    except UnicodeDecodeError as e:
        rep.add("encoding", "error", f"The file is not UTF-8 (bad byte at position {e.start}). "
                                     "Save it as 'CSV UTF-8' and upload again; Bangla text needs UTF-8.")
        return None, rep
    try:
        df = pd.read_csv(io.StringIO(txt), dtype=str, keep_default_na=False)
    except (pd.errors.ParserError, pd.errors.EmptyDataError) as e:
        rep.add("csv_format", "error", f"Could not read the CSV: {e}")
        return None, rep
    df.columns = [str(c).strip().lower() for c in df.columns]
    df = df.apply(lambda s: s.str.strip())
    rep.rows_in = len(df)
    rep.bad = np.zeros(len(df), dtype=bool)
    if df.empty:
        rep.add("empty", "error", "The file has a header but no rows.")
    for check, severity, message, rows in notes:
        rep.add(check, severity, message, np.isin(np.arange(len(df)), rows) if rows else None)
    return df, rep


def validate(kind: str, df: pd.DataFrame, rep: Report, conn, company_id) -> pd.DataFrame:
    """Run every check, record issues in `rep`, and return the valid rows, typed (empty if the file is rejected)."""
    t = TEMPLATES[kind]
    if kind == "sales" and "week_start" not in df.columns and "date" in df.columns:
        df = df.rename(columns={"date": "week_start"})  # daily sales: summed into Monday weeks below
        rep.stats["daily_rows_aggregated"] = True
    missing = [c for c in t["required"] if c not in df.columns]
    if missing:
        rep.add("columns", "error", f"Missing required columns: {', '.join(missing)}. "
                                    f"Download the {kind}.csv template.")
    if rep.fatal:
        return df.iloc[0:0]
    extra = [c for c in df.columns if c not in t["required"] + t["optional"]]
    if extra:
        rep.add("columns", "warning", f"Ignored unknown columns: {', '.join(extra)}.")
    for c in t["optional"]:
        if c not in df.columns:
            df[c] = ""
    df = df[t["required"] + t["optional"]].copy()

    for c in MONEY & set(df.columns):
        df[c] = df[c].map(clean_money)
    rep.labels = next((df[c].tolist() for c in ("name", *t["key"]) if c in df.columns), [])
    for c in t["required"]:
        if c not in ("lat", "lon"):  # missing GPS has its own rule
            rep.add("blank", "error", f"`{c}` is blank.", df[c] == "")
    out = df.copy()
    for c in NUMERIC & set(df.columns):
        out[c] = pd.to_numeric(df[c], errors="coerce")
        rep.add("number", "error", f"`{c}` is not a number.", (df[c] != "") & out[c].isna())
        if c in NON_NEGATIVE:
            rep.add("negative", "error", f"`{c}` is negative.", out[c] < 0)
    for c in BOOL & set(df.columns):
        low = df[c].str.lower()
        rep.add("boolean", "error", f"`{c}` must be yes/no, true/false or 1/0.", ~low.isin(TRUE | FALSE))
        out[c] = low.isin(TRUE)
    if "week_start" in df.columns:
        out["week_start"] = pd.to_datetime(df["week_start"], format="%Y-%m-%d", errors="coerce")
        rep.add("date", "error", "`week_start` is not a date in YYYY-MM-DD form.",
                (df["week_start"] != "") & out["week_start"].isna())
    if "visit_ts" in df.columns:
        ts = pd.to_datetime(df["visit_ts"], format="ISO8601", errors="coerce", utc=False)
        rep.add("date", "error", "`visit_ts` is not an ISO date-time (YYYY-MM-DD HH:MM).",
                (df["visit_ts"] != "") & ts.isna())
        out["visit_ts"] = ts
    rep.add("duplicate", "error", f"Duplicate row for the same {' + '.join(t['key'])}; the first one is kept.",
            df.duplicated(t["key"], keep="first"))
    rep.stats["bangla_text_rows"] = int(df.apply(lambda s: s.str.contains(BANGLA)).any(axis=1).sum())

    out = CHECKS[kind](out, rep, conn, company_id)
    return out[~rep.bad].copy()


def _check_shops(df, rep, conn, company_id):
    no_gps = df.lat.isna() | df.lon.isna()
    ups = pd.read_sql(text("""select lower(name) k, st_x(st_pointonsurface(geom)) lon, st_y(st_pointonsurface(geom)) lat
                              from admin_units where level = 'upazila' union all
                              select lower(name_bn), st_x(st_pointonsurface(geom)), st_y(st_pointonsurface(geom))
                              from admin_units where level = 'upazila' and name_bn is not null"""), conn)
    ups = ups.drop_duplicates("k").set_index("k")
    key = df.upazila.str.lower()
    can_impute = no_gps & key.isin(ups.index)
    rep.add("gps_missing", "error", "No GPS and no known `upazila` to place the shop.", no_gps & ~can_impute)
    rep.add("gps_missing", "warning", "No GPS: placed at the upazila centre and flagged gps_imputed.", can_impute)
    df["gps_imputed"] = can_impute
    if can_impute.any():  # (an empty assignment fails on the float columns in pandas 3)
        df.loc[can_impute, "lon"] = key[can_impute].map(ups.lon).values
        df.loc[can_impute, "lat"] = key[can_impute].map(ups.lat).values
    has = df.lat.notna() & df.lon.notna() & df.lat.between(-90, 90) & df.lon.between(-180, 180)
    df["union_or_ward_id"], df["upazila_id"] = None, None
    if has.any():
        loc = pd.read_sql(text("""select p.i, u.id uow, u.upazila_id from unnest(cast(:lon as float8[]),
                                  cast(:lat as float8[])) with ordinality p(lon, lat, i)
                                  left join lateral (select id, upazila_id from admin_units where is_base_unit and
                                  st_intersects(geom, st_setsrid(st_point(p.lon, p.lat), 4326)) limit 1) u on true
                                  order by p.i"""), conn,
                          params={"lon": df.lon[has].tolist(), "lat": df.lat[has].tolist()})
        df.loc[has, "union_or_ward_id"] = loc.uow.values
        df.loc[has, "upazila_id"] = loc.upazila_id.values
    rep.add("outside_sylhet", "error", "The shop is outside Sylhet Division (check lat/lon order).",
            ~no_gps & df.union_or_ward_id.isna())
    bad_tier = (df.tier != "") & ~df.tier.str.upper().isin(TIERS)
    rep.add("tier", "warning", "Unknown tier (use A, B, C or D); left empty.", bad_tier)
    df["tier"] = df.tier.str.upper().where(~bad_tier & (df.tier != ""), None)
    df["h3"] = [h3.latlng_to_cell(la, lo, 8) if pd.notna(u) else None
                for la, lo, u in zip(df.lat, df.lon, df.union_or_ward_id)]
    rep.stats["shops_gps_imputed"] = int((can_impute & ~rep.bad).sum())
    return df


PRODUCT_LIMITS = {"sku": 64, "name": 200, "category": 64, "pack_type": 16, "brand": 64, "subcategory": 64}  # column widths of the table
MAX_PRICE = 1e10  # numeric(12, 2)


def _check_products(df, rep, conn, company_id):
    for c, most in PRODUCT_LIMITS.items():
        rep.add("too_long", "error", f"`{c}` is longer than {most} characters.", df[c].str.len() > most)
    for c in ("mrp", "ptr", "cogs"):
        rep.add("price_size", "error", f"`{c}` is too large to be a price.", df[c] >= MAX_PRICE)
    rep.add("case_size", "error", "`case_size` must be a whole number.", df.case_size.notna() & ((df.case_size % 1 != 0) | (df.case_size > 1e6)))
    rep.add("date", "error", "`launched_on` is not a date in YYYY-MM-DD form.",
            (df.launched_on != "") & pd.to_datetime(df.launched_on, format="%Y-%m-%d", errors="coerce").isna())
    rep.add("price", "warning", "`ptr` is above `mrp`.", df.ptr > df.mrp)
    rep.add("no_price", "warning", "No price in this row; a price stored earlier stays as it is.", ~(df.ptr > 0) & ~(df.mrp > 0))
    if conn is not None:
        old = dict(conn.execute(text("select sku, name from products where company_id = :cid"), {"cid": company_id}).all())
        norm = lambda v: re.sub(r"[\W_]+", "", str(v or "").lower())  # noqa: E731
        rep.add("renamed", "warning", "This code belongs to a product with another name: loading changes its name and price. "
                "Stop here if the code column is a row number.", [s in old and norm(old[s]) != norm(n) for s, n in zip(df.sku, df.name)])
    return df


def _known(conn, sql: str, company_id) -> set:
    return set(conn.execute(text(sql), {"cid": company_id}).scalars())


def _check_weekly(df, rep, conn, company_id):
    skus = _known(conn, "select sku from products where company_id = :cid", company_id)
    shops = _known(conn, "select ext_id from shops where company_id = :cid", company_id)
    rep.add("unknown_product", "error", "Unknown `sku`: upload products.csv first.", ~df.sku.isin(skus))
    rep.add("unknown_shop", "error", "Unknown `shop_id`: upload shops.csv first.", ~df.shop_id.isin(shops))
    if rep.stats.get("daily_rows_aggregated"):
        df["day"] = df.week_start  # the loader keeps each day
    ws = df.week_start.dt.normalize() - pd.to_timedelta(df.week_start.dt.day_of_week, unit="D")
    moved = df.week_start.notna() & (ws != df.week_start) & (not rep.stats.get("daily_rows_aggregated"))
    rep.add("week_start", "warning", "Not a Monday: moved to the Monday that starts its week.", moved)
    df["week_start"] = ws
    ok = df.week_start[~rep.bad]
    weeks = int((ok.max() - ok.min()).days // 7 + 1) if len(ok) else 0
    rep.stats.update(history_weeks=weeks, first_week=str(ok.min().date()) if len(ok) else None,
                     last_week=str(ok.max().date()) if len(ok) else None)
    return df, weeks


def _check_sales(df, rep, conn, company_id):
    df, weeks = _check_weekly(df, rep, conn, company_id)
    rep.add("returns", "warning", "Negative `qty`: kept and treated as returns.", df.qty < 0)
    if "day" in df.columns:  # one day must not replace the total of a whole week
        totals = set(map(tuple, conn.execute(text("""select w.week_start, s.ext_id, p.sku from sales_weekly w
            join shops s on s.id = w.shop_id join products p on p.id = w.product_id
            where w.company_id = :cid and w.week_start = any(:weeks) and not exists (select 1 from sales_daily d
                where d.company_id = w.company_id and d.shop_id = w.shop_id and d.product_id = w.product_id
                and d.day between w.week_start and w.week_start + 6)"""),
            {"cid": company_id, "weeks": [d.date() for d in df.week_start.dropna().unique()]})))
        rep.add("weekly_total", "error", "A total for this whole week is already stored for this shop and product. "
                "To change it, upload the week again with `week_start` in place of `date`.",
                pd.Series([(w.date(), s, k) in totals if pd.notna(w) else False
                           for w, s, k in zip(df.week_start, df.shop_id, df.sku)], index=df.index, dtype=bool))
    # a weekly top-up is added to the stored history: count the weeks of both together
    have = {d.isoformat() for d in conn.execute(text("select distinct week_start from sales_weekly where company_id = :cid"),
                                                {"cid": company_id}).scalars()}
    ok = df.week_start[~rep.bad]
    if have and len(ok):
        mine = {str(d.date()) for d in ok.unique()}
        first, last = min(min(have), min(mine)), max(max(have), max(mine))
        weeks = (pd.Timestamp(last) - pd.Timestamp(first)).days // 7 + 1
        rep.stats.update(stored_weeks=len(have), new_weeks=len(mine - have), updated_weeks=len(mine & have),
                         history_weeks=weeks, first_week=first, last_week=last)
    rep.forecast_blocked = weeks < BLOCK_WEEKS
    if weeks < BLOCK_WEEKS:
        rep.add("history", "warning", f"Only {weeks} weeks of sales: the forecast stays blocked until there are "
                                      f"at least {BLOCK_WEEKS}.")
    elif weeks < WARN_WEEKS:
        rep.add("history", "warning", f"Only {weeks} weeks of sales (under 3 months): forecasts will be rough.")
    return df


def _check_stock(df, rep, conn, company_id):
    return _check_weekly(df, rep, conn, company_id)[0]


def _check_salesmen(df, rep, conn, company_id):
    units = set(conn.execute(text("select id from admin_units where is_base_unit")).scalars())
    bad = (df.base_union_or_ward_id != "") & ~df.base_union_or_ward_id.isin(units)
    rep.add("unknown_unit", "warning", "Unknown `base_union_or_ward_id`; left empty.", bad)
    df["base_union_or_ward_id"] = df.base_union_or_ward_id.where(~bad & (df.base_union_or_ward_id != ""), None)
    return df


def _check_visits(df, rep, conn, company_id):
    men = _known(conn, "select ext_id from salesmen where company_id = :cid", company_id)
    shops = _known(conn, "select ext_id from shops where company_id = :cid", company_id)
    rep.add("unknown_salesman", "error", "Unknown `salesman_id`: upload salesmen.csv first.", ~df.salesman_id.isin(men))
    rep.add("unknown_shop", "error", "Unknown `shop_id`: upload shops.csv first.", ~df.shop_id.isin(shops))
    ts = df.visit_ts  # naive times are Bangladesh local time
    df["visit_ts"] = ts.dt.tz_localize("Asia/Dhaka") if ts.dt.tz is None else ts
    return df


CHECKS = {"shops": _check_shops, "products": _check_products, "sales": _check_sales, "stock": _check_stock,
          "salesmen": _check_salesmen, "visits": _check_visits}


# ---------- Loading ----------
# Product by sku and shop by ext_id, both inside the caller's company.
_BY_KEYS = """from products pr, shops s where pr.company_id = :cid and pr.sku = :sku
              and s.id = (select id from shops where company_id = :cid and ext_id = :shop_id limit 1)"""


def _rows(df: pd.DataFrame, p: dict) -> list[dict]:
    """One dict of SQL parameters per row: the shared ones (`cid`, `tag`) plus the row's columns, NaN as None."""
    return [{**p, **r} for r in df.replace({np.nan: None}).to_dict("records")]


# A blank cell keeps what is stored: a price list has no category or cost, and must not erase them.
# A loader writes the valid rows of one upload kind and returns how many rows it wrote. `p` holds `cid` and `tag`.
def _load_products(df: pd.DataFrame, conn, p: dict) -> int:
    rows = [{"volume": None, "brand": None, "subcategory": None, "launched_on": None, **r} for r in _rows(df, p)]
    conn.execute(text("""insert into products (company_id, sku, name, category, pack_type, mrp, ptr, cogs,
        case_size, weight_g, brand, subcategory, launched_on, attrs, source_tag) values (:cid, :sku, :name, nullif(:category, ''),
        nullif(:pack_type, ''), :mrp, :ptr, :cogs, :case_size, :weight_g, nullif(:brand, ''), nullif(:subcategory, ''), cast(nullif(cast(:launched_on as text), '') as date),
        case when nullif(:volume, '') is not null then jsonb_build_object('volume', cast(:volume as text)) else '{}'::jsonb end,
        :tag)
        on conflict (company_id, sku) do update set name=excluded.name,
        category=coalesce(excluded.category, products.category), pack_type=coalesce(excluded.pack_type, products.pack_type),
        mrp=coalesce(excluded.mrp, products.mrp), ptr=coalesce(excluded.ptr, products.ptr),
        cogs=coalesce(excluded.cogs, products.cogs), case_size=coalesce(excluded.case_size, products.case_size),
        weight_g=coalesce(excluded.weight_g, products.weight_g), brand=coalesce(excluded.brand, products.brand),
        subcategory=coalesce(excluded.subcategory, products.subcategory), launched_on=coalesce(excluded.launched_on, products.launched_on),
        attrs=coalesce(products.attrs, '{}'::jsonb) || excluded.attrs, source_tag=excluded.source_tag"""), rows)
    return len(rows)


def _load_shops(df: pd.DataFrame, conn, p: dict) -> int:
    rows = _rows(df, p)
    conn.execute(text("""insert into shops (company_id, source, ext_id, name, shop_type, tier, union_or_ward_id,
        upazila_id, h3, gps_imputed, attrs, source_tag, geom) values (:cid, 'upload', :shop_id, :name,
        nullif(:shop_type, ''), :tier, :union_or_ward_id, :upazila_id, :h3, :gps_imputed, '{}', :tag,
        st_setsrid(st_point(:lon, :lat), 4326))
        on conflict (company_id, source, ext_id) do update set name=excluded.name, shop_type=excluded.shop_type,
        tier=excluded.tier, union_or_ward_id=excluded.union_or_ward_id, upazila_id=excluded.upazila_id,
        h3=excluded.h3, gps_imputed=excluded.gps_imputed, source_tag=excluded.source_tag, geom=excluded.geom"""),
                 rows)
    return len(rows)


def _load_sales_daily(df: pd.DataFrame, conn, p: dict) -> int:
    """Store each day, then set the weeks it touches to the sum of their stored days."""
    rows = _rows(df, p)
    conn.execute(text(f"""insert into sales_daily (company_id, day, shop_id, product_id, qty, value,
        stockout_flag, promo_flag, source_tag) select :cid, :day, s.id, pr.id, :qty,
        coalesce(:value, :qty * pr.ptr), :stockout_flag, :promo_flag, :tag {_BY_KEYS}
        on conflict (company_id, day, shop_id, product_id) do update set qty=excluded.qty, value=excluded.value,
        stockout_flag=excluded.stockout_flag, promo_flag=excluded.promo_flag, source_tag=excluded.source_tag"""), rows)
    conn.execute(text("""insert into sales_weekly (company_id, shop_id, product_id, week_start, qty, value,
        stockout_flag, promo_flag, source_tag) select company_id, shop_id, product_id,
        cast(date_trunc('week', day) as date), sum(qty), sum(value), bool_or(stockout_flag), bool_or(promo_flag), :tag
        from sales_daily where company_id = :cid and cast(date_trunc('week', day) as date) = any(:weeks)
        group by 1, 2, 3, 4
        on conflict (company_id, shop_id, product_id, week_start) do update set qty=excluded.qty,
        value=excluded.value, stockout_flag=excluded.stockout_flag, promo_flag=excluded.promo_flag,
        source_tag=excluded.source_tag"""), {**p, "weeks": [d.date() for d in df.week_start.unique()]})
    return len(rows)


def _load_sales(df: pd.DataFrame, conn, p: dict) -> int:
    if "day" in df.columns:
        return _load_sales_daily(df, conn, p)
    g = df.groupby(["week_start", "shop_id", "sku"], as_index=False).agg(
        qty=("qty", "sum"), value=("value", lambda v: v.sum(min_count=1)),
        stockout_flag=("stockout_flag", "any"), promo_flag=("promo_flag", "any"))
    rows = _rows(g, p)
    # a weekly total replaces the days of that week
    conn.execute(text("""delete from sales_daily d using shops s, products pr,
        unnest(cast(:weeks as date[]), cast(:shops as text[]), cast(:skus as text[])) x(week, shop, sku)
        where d.company_id = :cid and s.id = d.shop_id and pr.id = d.product_id and s.ext_id = x.shop
        and pr.sku = x.sku and d.day between x.week and x.week + 6"""),
                 {"cid": p["cid"], "weeks": [d.date() for d in g.week_start], "shops": g.shop_id.tolist(),
                  "skus": g.sku.tolist()})
    conn.execute(text(f"""insert into sales_weekly (company_id, shop_id, product_id, week_start, qty, value,
        stockout_flag, promo_flag, source_tag) select :cid, s.id, pr.id, :week_start, :qty,
        coalesce(:value, :qty * pr.ptr), :stockout_flag, :promo_flag, :tag {_BY_KEYS}
        on conflict (company_id, shop_id, product_id, week_start) do update set qty=excluded.qty,
        value=excluded.value, stockout_flag=excluded.stockout_flag, promo_flag=excluded.promo_flag,
        source_tag=excluded.source_tag"""), rows)
    return len(rows)


def _load_stock(df: pd.DataFrame, conn, p: dict) -> int:
    df = df.drop_duplicates(["week_start", "shop_id", "sku"], keep="last")  # several days in one week: last wins
    rows = _rows(df, p)
    rows = [{"qty_on_order": None, **r} for r in rows]
    conn.execute(text(f"""insert into stock_weekly (company_id, shop_id, product_id, week_start, qty_on_hand,
        qty_on_order, source_tag) select :cid, s.id, pr.id, :week_start, :qty_on_hand, :qty_on_order, :tag {_BY_KEYS}
        on conflict (company_id, shop_id, product_id, week_start) do update set qty_on_hand=excluded.qty_on_hand,
        qty_on_order=excluded.qty_on_order, source_tag=excluded.source_tag"""), rows)
    return len(rows)


def _load_salesmen(df: pd.DataFrame, conn, p: dict) -> int:
    rows = _rows(df, p)
    conn.execute(text("""insert into salesmen (company_id, ext_id, name, base_union_or_ward_id, attrs, source_tag)
        values (:cid, :salesman_id, :name, :base_union_or_ward_id, '{}', :tag)
        on conflict (company_id, ext_id) do update set name=excluded.name,
        base_union_or_ward_id=excluded.base_union_or_ward_id, source_tag=excluded.source_tag"""), rows)
    return len(rows)


def _load_visits(df: pd.DataFrame, conn, p: dict) -> int:
    rows = _rows(df, p)
    # Visits have no natural key: replace this upload's salesmen x time window, then insert.
    conn.execute(text("""delete from visits v using salesmen m where v.company_id = :cid and m.company_id = :cid
        and v.salesman_id = m.id and m.ext_id = any(:men) and v.visit_ts between :t0 and :t1"""),
                 dict(cid=p["cid"], men=df.salesman_id.unique().tolist(),
                      t0=df.visit_ts.min().to_pydatetime(), t1=df.visit_ts.max().to_pydatetime()))
    for r in rows:
        r["visit_ts"] = r["visit_ts"].to_pydatetime()
    conn.execute(text("""insert into visits (company_id, salesman_id, shop_id, visit_ts, productive, lines,
        source_tag) select :cid, m.id, s.id, :visit_ts, :productive, :lines, :tag
        from salesmen m, shops s where m.company_id = :cid and m.ext_id = :salesman_id
        and s.id = (select id from shops where company_id = :cid and ext_id = :shop_id limit 1)"""), rows)
    return len(rows)


LOADERS = {"products": _load_products, "shops": _load_shops, "sales": _load_sales, "stock": _load_stock,
           "salesmen": _load_salesmen, "visits": _load_visits}


def register(kind: str, *, required: list[str], optional: list[str], key: list[str], check, loader,
             numeric: tuple[str, ...] = ()) -> None:
    """Add an upload kind from a lane's own package (app/factory, app/trade, app/field), without editing this file.

    `check(df, rep, conn, company_id)` adds issues to the quality report and returns the typed rows;
    `loader(df, conn, p)` writes them and returns the number of rows written.
    `numeric` columns are parsed before the check and may not be negative."""
    if kind in TEMPLATES:
        raise ValueError(f"The upload kind '{kind}' is already registered.")
    TEMPLATES[kind] = dict(required=required, optional=optional, key=key)
    NUMERIC.update(numeric)
    NON_NEGATIVE.update(numeric)
    CHECKS[kind], LOADERS[kind] = check, loader


def load(kind: str, df: pd.DataFrame, conn, company_id) -> dict:
    """Write valid rows (tag `real`). Upserts on natural keys, so loading the same file twice changes nothing."""
    if kind not in LOADERS:
        raise ValueError(f"Unknown upload kind '{kind}'. Known kinds: {', '.join(LOADERS)}.")
    return {"rows_written": LOADERS[kind](df, conn, dict(cid=company_id, tag=LOADED_TAG))}


def template_csv(kind: str) -> str:
    t = TEMPLATES[kind]
    return ",".join(t["required"] + t["optional"]) + "\n"


# Last, because these modules call register() above. Imported here so that the API, the worker and the engines
# all know every kind.
import app.factory.uploads  # noqa: E402, F401
import app.field.uploads  # noqa: E402, F401
import app.trade.uploads  # noqa: E402, F401
