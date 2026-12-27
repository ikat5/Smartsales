"""Upload kinds of lane C (field force). Add each one with app.uploads.register(); app.uploads imports this module.

markets        market, start_lat, start_lon [, dealer_code, start_radius_m, work_start, work_end]  - same fields as the form
route_shops    market, route, seq, shop_id [, owner_name, phone]  - the ordered shops of each route (FR-ORD-01, FR-ORD-02)
sr_assignments salesman_id, day, market                           - which market each SR works on a day (FR-ORD-03)
"""
import numpy as np
import pandas as pd
from sqlalchemy import text

from app import uploads
from app.field.geofence import check_assignments
from app.field.store import refresh_auto_fence
from app.security import normalize_phone


def _check_markets(df, rep, conn, company_id):
    rep.add("name", "error", "`market` is longer than 200 characters.", df.market.str.len() > 200)
    rep.add("duplicate_name", "error", "The same market is in the file twice; the first one is kept.",
            df.market.str.lower().duplicated(keep="first"))
    rep.add("position", "error", "`start_lat` or `start_lon` is not a position on the map.",
            (df.start_lat > 90) | (df.start_lon > 180))
    rep.add("radius", "error", "`start_radius_m` must be a whole number from 1 to 5000.",
            df.start_radius_m.notna() & (~df.start_radius_m.between(1, 5000) | (df.start_radius_m % 1 != 0)))
    rep.add("unknown_dealer", "error", "Unknown `dealer_code`: upload dealers.csv first, or leave it empty.",
            (df.dealer_code != "") & ~df.dealer_code.isin(
                uploads._known(conn, "select code from dealers where company_id = :cid", company_id)))
    at = {c: pd.to_datetime(df[c], format="%H:%M", errors="coerce") for c in ("work_start", "work_end")}
    for c, t in at.items():
        rep.add("time", "error", f"`{c}` is not a time like 09:00.", (df[c] != "") & t.isna())
    rep.add("hours", "error", "`work_end` must be after `work_start`.", at["work_end"] <= at["work_start"])
    return df


def _load_markets(df: pd.DataFrame, conn, p: dict) -> int:
    """Add or update by name (any letter case). An empty cell keeps what is stored."""
    for r in uploads._rows(df, p):
        r["dealer"] = conn.execute(text("select id from dealers where company_id = :cid and code = :dealer_code"), r).scalar()
        r["id"] = conn.execute(text("select min(id) from markets where company_id = :cid and lower(name) = lower(:market)"), r).scalar()
        conn.execute(text("""insert into markets (company_id, source_tag, name, dealer_id, start_radius_m, work_start,
                work_end, start_point) values (:cid, :tag, :market, :dealer, :start_radius_m,
                cast(nullif(:work_start, '') as time), cast(nullif(:work_end, '') as time),
                st_setsrid(st_point(:start_lon, :start_lat), 4326))""" if r["id"] is None else
            """update markets set dealer_id = coalesce(:dealer, dealer_id),
                start_radius_m = coalesce(:start_radius_m, start_radius_m),
                work_start = coalesce(cast(nullif(:work_start, '') as time), work_start),
                work_end = coalesce(cast(nullif(:work_end, '') as time), work_end),
                start_point = st_setsrid(st_point(:start_lon, :start_lat), 4326)
                where id = :id and company_id = :cid"""), r)
    return len(df)


def _check_route_shops(df, rep, conn, company_id):
    rep.add("unknown_market", "error", "Unknown `market`: upload markets.csv first.",
            ~df.market.isin(uploads._known(conn, "select name from markets where company_id = :cid", company_id)))
    rep.add("unknown_shop", "error", "Unknown `shop_id`: upload shops.csv first.",
            ~df.shop_id.isin(uploads._known(conn, "select ext_id from shops where company_id = :cid", company_id)))
    rep.add("seq", "error", "`seq` must be a whole number from 1.", df.seq.notna() & ((df.seq < 1) | (df.seq % 1 != 0)))
    rep.add("duplicate_seq", "error", "Two shops share the same `seq` on one route.",
            df.duplicated(["market", "route", "seq"], keep="first"))

    def clean(v):
        try:
            return normalize_phone(v) if v else ""
        except ValueError:
            return None

    phones = df.phone.map(clean)
    rep.add("phone", "error", "`phone` is not a Bangladesh mobile number (e.g. 01712345678).", phones.isna())
    df["phone"] = phones.fillna("")
    return df


def _load_route_shops(df: pd.DataFrame, conn, p: dict) -> int:
    cid, tag = p["cid"], p["tag"]
    market = dict(conn.execute(text("select name, min(id) from markets where company_id = :c group by name"), {"c": cid}).all())
    touched = set()
    for (mname, rname), g in df.groupby(["market", "route"], sort=False):
        mid = market[mname]
        key = {"c": cid, "m": mid, "n": rname}
        rid = conn.execute(text("select min(id) from routes where company_id = :c and market_id = :m and name = :n"), key).scalar()
        if rid is None:
            rid = conn.execute(text("""insert into routes (company_id, market_id, name, source_tag) values (:c, :m, :n, :t)
                                       returning id"""), {**key, "t": tag}).scalar()
        conn.execute(text("delete from route_shops where route_id = :r and company_id = :c"), {"r": rid, "c": cid})
        rows = [{"c": cid, "r": rid, "t": tag, "shop": x.shop_id, "seq": int(x.seq), "o": x.owner_name, "ph": x.phone}
                for x in g.itertuples()]
        shop = "(select id from shops where company_id = :c and ext_id = :shop order by id limit 1)"
        conn.execute(text(f"""insert into route_shops (company_id, route_id, shop_id, seq, source_tag)
                              values (:c, :r, {shop}, :seq, :t)"""), rows)
        conn.execute(text(f"""update shops set owner_name = coalesce(nullif(:o, ''), owner_name),
                              phone = coalesce(nullif(:ph, ''), phone) where id = {shop}"""), rows)
        touched.add(mid)
    for mid in touched:
        refresh_auto_fence(conn, cid, mid)
    return len(df)


def _check_sr_assignments(df, rep, conn, company_id):
    rep.add("unknown_salesman", "error", "Unknown `salesman_id`: add the salesman first (Field > Salesmen).",
            ~df.salesman_id.isin(uploads._known(conn, "select ext_id from salesmen where company_id = :cid", company_id)))
    rep.add("unknown_market", "error", "Unknown `market`: upload markets.csv first.",
            ~df.market.isin(uploads._known(conn, "select name from markets where company_id = :cid", company_id)))
    rep.add("dealer_plans", "error", "The dealer of this salesman plans the days: leave these rows out.",
            df.salesman_id.isin(uploads._known(conn, "select ext_id from salesmen where company_id = :cid and dealer_id is not null", company_id)))
    _, problems = check_assignments(list(zip(df.salesman_id, df.day, df.market)))
    for n, msg in problems:
        rep.add("assignment", "error", f"Row {n}: {msg}.", np.arange(len(df)) == n - 1)
    df["day"] = pd.to_datetime(df.day, format="%Y-%m-%d", errors="coerce").dt.date
    return df


def _load_sr_assignments(df: pd.DataFrame, conn, p: dict) -> int:
    rows = [{**p, **r} for r in df.to_dict("records")]
    # a repeated day replaces the earlier assignment; a market name resolves to its lowest id
    conn.execute(text("""insert into sr_assignments (company_id, salesman_id, day, market_id, source_tag)
        select :cid, m.id, :day, (select min(id) from markets where company_id = :cid and name = :market), :tag
        from salesmen m where m.company_id = :cid and m.ext_id = :salesman_id
        on conflict (salesman_id, day) do update set market_id = excluded.market_id, source_tag = excluded.source_tag"""), rows)
    return len(rows)


uploads.register("markets", required=["market", "start_lat", "start_lon"],
                 optional=["dealer_code", "start_radius_m", "work_start", "work_end"], key=["market"],
                 check=_check_markets, loader=_load_markets, numeric=("start_lat", "start_lon", "start_radius_m"))
uploads.register("route_shops", required=["market", "route", "seq", "shop_id"], optional=["owner_name", "phone"],
                 key=["market", "route", "shop_id"], check=_check_route_shops, loader=_load_route_shops, numeric=("seq",))
uploads.register("sr_assignments", required=["salesman_id", "day", "market"], optional=[],
                 key=["salesman_id", "day", "market"], check=_check_sr_assignments, loader=_load_sr_assignments)
