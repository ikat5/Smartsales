"""What the company sees of the collected data. Every table is one query on the same facts (facts.LINES), limited to the caller's company, with one set of
filters, one way to sort and search, and the same rows in a CSV or Excel file.

Order filters look at the order day. Goods given back count on the day the dealer took them, because they belong to a shop and not to one order."""
import re
from dataclasses import dataclass
from datetime import date, datetime
from io import BytesIO
from typing import Literal

from fastapi import HTTPException, Response
from sqlalchemy import text

from app.clock import DHAKA
from app.collect.facts import LINES, STOCK_DAYS
from app.report_frame import Column as C
from app.report_frame import _csv_cell, to_csv

MAX_FILE = 20_000  # rows in one file: a small host builds it in memory
SETTLED = "(now() at time zone 'Asia/Dhaka')::date - 3"  # the weather of younger days is not collected yet


@dataclass
class Filters:
    """All optional. The router fills it from the address."""
    date_from: date | None = None
    date_to: date | None = None
    product_id: int | None = None
    sku: str | None = None
    shop_id: int | None = None
    dealer_id: int | None = None
    salesman_id: int | None = None
    district: str | None = None
    upazila: str | None = None
    union: str | None = None
    locality: str | None = None
    shop_type: str | None = None
    tier: str | None = None
    status: str | None = None
    channel: str | None = None
    order_id: int | None = None
    issue: str | None = None


WHERE = {"date_from": "h.order_day >= :date_from", "date_to": "h.order_day <= :date_to", "product_id": "s.product_id = :product_id", "sku": "lower(s.sku) = lower(:sku)",
         "shop_id": "h.shop_id = :shop_id", "dealer_id": "h.dealer_id = :dealer_id", "salesman_id": "h.salesman_id = :salesman_id",
         "district": "h.upazila_id in (select id from admin_units where district_id = :district)", "upazila": "h.upazila_id = :upazila", "union": "h.union_id = :union",
         "locality": "h.locality = :locality", "shop_type": "h.shop_type = :shop_type", "tier": "h.shop_tier = :tier", "status": "o.status = :status", "channel": "h.channel = :channel",
         "order_id": "h.order_id = :order_id"}
BACK_WHERE = {"date_from": "z.day >= :date_from", "date_to": "z.day <= :date_to", "product_id": "z.product_id = :product_id", "sku": "lower(z.sku) = lower(:sku)", "shop_id": "z.shop_id = :shop_id",
              "dealer_id": "z.dealer_id = :dealer_id", "salesman_id": "z.salesman_id = :salesman_id", "district": "z.upazila_id in (select id from admin_units where district_id = :district)",
              "upazila": "z.upazila_id = :upazila", "union": "z.union_id = :union", "shop_type": "z.shop_type = :shop_type", "tier": "z.tier = :tier"}

# what can be missing or wrong with a collected line: key: (label, missing | invalid, condition, what to do)
ISSUES = {
    "no_place": ("Shop without a place on the map", "missing", "h.lon is null", "Set the place of the shop on the map."),
    "guessed_place": ("Shop placed in the middle of its area", "missing", "h.lon is not null and h.gps_guessed", "Set the real place of the shop on the map."),
    "no_shop_type": ("Shop without a type", "missing", "h.shop_type is null", "Add the type of the shop."),
    "no_tier": ("Shop without a tier", "missing", "h.shop_tier is null", "Upload a shop file with the column tier."),
    "no_dealer": ("Order without a dealer", "missing", "h.dealer_id is null", "Give the market of the shop a dealer."),
    "no_category": ("Product without a category", "missing", "s.category is null", "Upload a product file with the column category."),
    "no_brand": ("Product without a brand", "missing", "s.brand is null", "Upload a product file with the column brand."),
    "no_launch": ("Product without a launch date", "missing", "s.launched_on is null", "Upload a product file with the column launched_on."),
    "no_price": ("Line without a price", "missing", "s.unit_price is null", "The line was removed before prices were kept; nothing to do."),
    "no_stock": ("Dealer stock before the order not known", "missing", "s.dealer_stock is null", "The dealer must count the stock once in the app."),
    "no_weather": ("No weather for the area and day", "missing", f"h.order_day < {SETTLED} and not exists (select 1 from weather_daily w where w.upazila_id = h.upazila_id and w.date = h.order_day)",
                   "It is asked for again by itself. See the last collection above."),
    "no_calendar": ("No calendar for the day", "missing", "not exists (select 1 from calendar_days k where k.day = h.order_day)", "The platform admin adds the festivals of this year."),
    "late": ("Copied after the order, not with it", "missing", "h.late", "The order is older than the collection. Shop and product details are those of the day of the copy."),
    "bad_qty": ("Quantity of zero or less", "invalid", "s.qty <= 0", "Tell the developer: the order pages do not allow this."),
    "over_mrp": ("Price above the MRP", "invalid", "s.unit_price > s.mrp", "Check the trade price and the MRP of the product."),
    "too_much": ("More delivered than ordered", "invalid", "q.delivered + q.refused > s.qty", "Check the deliveries of the order."),
    "too_early": ("Delivered before it was ordered", "invalid", "x.at < h.placed_at", "Check the clock of the phone that sent the order."),
    "far_place": ("Shop place outside its upazila", "invalid",
                  "h.lon is not null and exists (select 1 from admin_units u where u.id = h.upazila_id and u.geom is not null and not st_dwithin(u.geom, st_setsrid(st_point(h.lon, h.lat), 4326), 0.005))",
                  "Set the place of the shop again."),
}


def _where(f: Filters, table: dict) -> tuple[str, dict]:
    given = {k: v for k, v in vars(f).items() if v not in (None, "") and k in table}
    return "".join(f" and {table[k]}" for k in given), given


def facts(f: Filters) -> tuple[str, dict]:
    sql, p = _where(f, WHERE)
    if f.issue:
        if f.issue not in ISSUES:
            raise HTTPException(422, f"Unknown issue. Use one of: {', '.join(ISSUES)}.")
        sql += f" and ({ISSUES[f.issue][2]})"
    return LINES + sql, p


def _back(f: Filters) -> tuple[str, dict]:
    """Goods given back after a delivery, at the last price the shop paid."""
    from app.trade.returned import PRICE
    sql, p = _where(f, BACK_WHERE)
    if f.status or f.channel or f.locality or f.order_id or f.issue:  # a return has none of these
        sql += " and false"
    return f"""select * from (select t.shop_id, t.product_id, t.dealer_id, t.collected_by salesman_id, t.qty, t.qty * {PRICE} as value, p.sku, v.upazila_id, v.union_or_ward_id union_id, v.shop_type, v.tier,
        coalesce((t.decided_at at time zone 'Asia/Dhaka')::date, t.day) as day from returns t join products p on p.id = t.product_id join shops v on v.id = t.shop_id
        where t.company_id = :c and (t.status = 'approved' or t.status = 'closed' and t.order_id is null)) z where true{sql}""", p


QTY = ("ordered", "delivered", "refused", "cancelled", "open_qty")
PIECES = ", ".join(f"coalesce(sum({q}), 0)::int {q}, round(coalesce(sum({q} * unit_price), 0), 2)::float8 {q}_value" for q in QTY)
SUMS = PIECES + """,
    count(distinct order_id)::int orders, round(sum(ordered)::numeric / nullif(count(distinct order_id), 0), 1)::float8 avg_order_qty,
    round(sum(ordered * unit_price) / nullif(sum(ordered) filter (where unit_price is not null), 0), 2)::float8 avg_price, min(order_day) first_order, max(order_day) last_order,
    bool_or(source_tag = 'simulated') any_simulated"""
SUM_COLS = [C("orders", "Orders", "number"), C("ordered", "Ordered", "number"), C("ordered_value", "Ordered (BDT)", "money"), C("delivered", "Delivered", "number"), C("delivered_value", "Delivered (BDT)", "money"),
            C("cancelled", "Cancelled", "number"), C("cancelled_value", "Cancelled (BDT)", "money"), C("refused", "Refused at the door", "number"), C("refused_value", "Refused (BDT)", "money"),
            C("open_qty", "Still open", "number"), C("open_qty_value", "Still open (BDT)", "money"), C("returned", "Given back", "number"), C("returned_value", "Given back (BDT)", "money"),
            C("avg_order_qty", "Average per order", "number"), C("avg_price", "Average price", "money")]
BACK_SUMS = "coalesce(b.returned, 0)::int returned, coalesce(b.returned_value, 0)::float8 returned_value"
TAG = "case when {}any_simulated then 'simulated' else {} end source_tag"
AREA = """left join admin_units ua on ua.id = {0}.upazila_id left join admin_units un on un.id = {0}.{1} left join admin_units di on di.id = ua.district_id"""


def _grouped(f: Filters, by: str) -> tuple[str, dict]:
    """with f, a (sums per `by`), b (given back per `by`)"""
    fs, p = facts(f)
    bs, q = _back(f)
    more = "".join(f", count(distinct {k})::int {n}" for k, n in (("shop_id", "shops"), ("dealer_id", "dealers"), ("product_id", "products"), ("salesman_id", "salesmen")) if k != by)
    return f"""with f as materialized ({fs}), a as (select {by}, {SUMS}{more} from f group by {by}),
        b as (select {by}, sum(qty)::int returned, round(sum(value), 2)::float8 returned_value from ({bs}) r group by {by})""", p | q


def _stock(f: Filters, by: str) -> tuple[str, dict]:
    """w (days with a move), st (stock now and days without stock in the period, per `by`)"""
    cond = "".join(f" and m.{k} = :{k}" for k in ("product_id", "dealer_id") if getattr(f, k))
    first, last = "cast(:date_from as date)" if f.date_from else "'2000-01-01'::date", "least(cast(:date_to as date), :today)" if f.date_to else ":today"
    return f"""w as ({STOCK_DAYS.format(cond)}), st as (select {by}, coalesce(sum(closing) filter (where until is null), 0)::int stock, count(*) filter (where until is null and stockout)::int out_now,
        coalesce(sum(greatest(least(coalesce(until, :today + 1), {last} + 1) - greatest(day, {first}), 0)) filter (where stockout), 0)::int stockout_days,
        coalesce(sum(received) filter (where day between {first} and {last}), 0)::int received,
        sum(closing * z.ptr) filter (where until is null)::float8 stock_value, sum(received * z.ptr) filter (where day between {first} and {last})::float8 received_value
        from w join (select id zid, ptr from products) z on z.zid = w.product_id group by {by})"""


ONLY_ACTIVE = ("shop_id", "dealer_id", "salesman_id", "district", "upazila", "union", "locality", "shop_type", "tier", "status", "channel", "issue")


def products(f: Filters, today: date):
    head, p = _grouped(f, "product_id")
    one = " and p.id = :product_id" if f.product_id else ""
    one += " and lower(p.sku) = lower(:sku)" if f.sku else ""
    if any(getattr(f, k) for k in ONLY_ACTIVE):  # the products of this shop, dealer or area; else every product of the company, also without orders
        one += " and (a.product_id is not null or b.product_id is not null)"
    sql = f"""{head}, {_stock(f, 'product_id')} select p.id, p.sku, p.name, p.brand, p.category, p.subcategory, p.pack_type, p.case_size,
            case when p.discontinued_on <= :today then 'stopped' else 'on sale' end status, p.launched_on, :today - p.launched_on age_days, p.mrp, p.ptr,
            {_cols('a', ('orders', *QTY, *(f'{q}_value' for q in QTY), 'shops', 'dealers'))}, a.avg_order_qty, a.avg_price, {BACK_SUMS},
            st.stock, st.stock_value, st.out_now dealers_out, st.stockout_days, (select count(*)::int from product_prices x where x.product_id = p.id and x.applied_at is not null) price_changes, a.first_order, a.last_order,
            {TAG.format('a.', 'p.source_tag')}
        from products p left join a on a.product_id = p.id left join b on b.product_id = p.id left join st on st.product_id = p.id where p.company_id = :c{one}"""
    cols = [C("name", "Product"), C("sku", "SKU"), C("brand", "Brand"), C("category", "Category"), C("subcategory", "Subcategory"), C("pack_type", "Pack"), C("case_size", "Case size", "number"), C("status", "Status"),
            *SUM_COLS, C("shops", "Shops", "number"), C("dealers", "Dealers", "number"), C("stock", "Stock at dealers now", "number"), C("stock_value", "Stock now (BDT, today's trade price)", "money"), C("dealers_out", "Dealers without stock", "number"),
            C("stockout_days", "Days without stock (all dealers)", "number"), C("ptr", "Trade price now", "money"), C("mrp", "MRP now", "money"), C("price_changes", "Price changes", "number"),
            C("launched_on", "Launched", "date"), C("age_days", "Days since launch", "number"), C("first_order", "First order", "date"), C("last_order", "Last order", "date")]
    return sql, p, cols, ("name", "sku", "category", "brand"), "ordered_value"


def _cols(a: str, names) -> str:
    return ", ".join(f"coalesce({a}.{n}, 0) {n}" for n in names)


COUNTS = ("orders", *QTY, *(f"{q}_value" for q in QTY))


def shops(f: Filters, today: date):
    head, p = _grouped(f, "shop_id")
    sql = f"""{head} select v.id, coalesce(v.name, v.ext_id) as name, v.ext_id code, v.shop_type, v.tier, case when v.removed_at is not null then 'removed' when v.closed is not null then 'closed' else 'open' end status,
            di.name district, ua.name upazila, un.name as "union", un.level area_kind, (select h.locality from order_snapshots h where h.shop_id = v.id and h.locality is not null order by h.order_id desc limit 1) locality,
            case when un.level in ('ward', 'pourashava', 'city_corporation') then 'urban' when un.level = 'union' then 'rural' end urban_rural,
            (select string_agg(distinct d.name, ', ') from route_shops rs join routes r on r.id = rs.route_id join markets k on k.id = r.market_id join dealers d on d.id = k.dealer_id where rs.shop_id = v.id) dealer,
            st_y(v.geom) lat, st_x(v.geom) lon, v.gps_imputed guessed, (v.created_at at time zone 'Asia/Dhaka')::date registered,
            {_cols('a', (*COUNTS, 'products'))}, a.avg_order_qty, a.avg_price, {BACK_SUMS}, a.first_order, a.last_order, {TAG.format('a.', 'v.source_tag')}
        from shops v left join a on a.shop_id = v.id left join b on b.shop_id = v.id {AREA.format('v', 'union_or_ward_id')} where v.company_id = :c and (a.shop_id is not null or b.shop_id is not null)"""
    cols = [C("name", "Shop"), C("code", "Code"), C("shop_type", "Type"), C("tier", "Tier"), C("status", "Status"), C("district", "District"), C("upazila", "Upazila"), C("union", "Union or ward"), C("locality", "Market or place"),
            C("urban_rural", "Urban or rural"), C("dealer", "Dealer"), *SUM_COLS, C("products", "Products", "number"), C("registered", "Registered", "date"), C("first_order", "First order", "date"),
            C("last_order", "Last order", "date"), C("lat", "Latitude", "number"), C("lon", "Longitude", "number")]
    return sql, p, cols, ("name", "code", "dealer", "upazila", "union", "locality"), "ordered_value"


def dealers(f: Filters, today: date):
    head, p = _grouped(f, "dealer_id")
    one = " and d.id = :dealer_id" if f.dealer_id else ""
    sql = f"""{head}, {_stock(f, 'dealer_id')} select d.id, d.name, d.code, d.area, d.phone, case when d.removed_at is not null then 'removed' when d.active then 'active' else 'stopped' end status,
            {_cols('a', (*COUNTS, 'shops', 'products', 'salesmen'))}, a.avg_order_qty, a.avg_price, {BACK_SUMS}, st.received, st.received_value, st.stock, st.stock_value, st.out_now products_out, st.stockout_days,
            a.first_order, a.last_order, {TAG.format('a.', 'd.source_tag')}
        from dealers d left join a on a.dealer_id = d.id left join b on b.dealer_id = d.id left join st on st.dealer_id = d.id where d.company_id = :c{one}"""
    cols = [C("name", "Dealer"), C("code", "Code"), C("area", "Area"), C("phone", "Mobile"), C("status", "Status"), C("received", "Received from the company", "number"), C("received_value", "Received (BDT, today's trade price)", "money"), *SUM_COLS,
            C("shops", "Shops", "number"), C("products", "Products", "number"), C("salesmen", "Salesmen", "number"), C("stock", "Stock now", "number"), C("stock_value", "Stock now (BDT, today's trade price)", "money"), C("products_out", "Products without stock", "number"),
            C("stockout_days", "Days without stock (all products)", "number"), C("first_order", "First order", "date"), C("last_order", "Last order", "date")]
    return sql, p, cols, ("name", "code", "area", "phone"), "ordered_value"


VISIT_WHERE = {"date_from": "(v.visit_ts at time zone 'Asia/Dhaka')::date >= :date_from", "date_to": "(v.visit_ts at time zone 'Asia/Dhaka')::date <= :date_to", "shop_id": "v.shop_id = :shop_id",
               "salesman_id": "v.salesman_id = :salesman_id", "dealer_id": "m.dealer_id = :dealer_id", "district": "s.upazila_id in (select id from admin_units where district_id = :district)",
               "upazila": "s.upazila_id = :upazila", "union": "s.union_or_ward_id = :union", "shop_type": "s.shop_type = :shop_type", "tier": "s.tier = :tier"}


def visits(f: Filters, today: date):
    """Every visit, with and without an order. The one before may lie outside the chosen days."""
    cond, p = _where(f, VISIT_WHERE)
    sql = f"""select v.id, v.visit_ts, v.left_at, round(extract(epoch from v.left_at - v.visit_ts) / 60)::int minutes, v.salesman_id, coalesce(m.name, m.ext_id) as salesman, v.shop_id, coalesce(s.name, s.ext_id) as shop,
            ua.name upazila, un.name as "union", r.name route, case when o.id is null then 'no order' when not exists (select 1 from order_line_snapshots l where l.order_id = o.id) then 'all refused' else 'order' end result,
            v.outcome reason, o.order_no, v.order_id, st_y(v.arrive_point) lat, st_x(v.arrive_point) lon, round(v.distance_m)::int distance_m, v.verdict, b.visit_ts before_ts,
            (v.visit_ts at time zone 'Asia/Dhaka')::date - (b.visit_ts at time zone 'Asia/Dhaka')::date days_since, v.source_tag
        from visits v join salesmen m on m.id = v.salesman_id join shops s on s.id = v.shop_id left join orders o on o.id = v.order_id left join routes r on r.id = o.route_id {AREA.format('s', 'union_or_ward_id')}
        left join lateral (select y.visit_ts from visits y where y.company_id = v.company_id and y.shop_id = v.shop_id and y.visit_ts < v.visit_ts order by y.visit_ts desc limit 1) b on true
        where v.company_id = :c{cond}"""
    cols = [C("visit_ts", "Arrived"), C("salesman", "Salesman"), C("shop", "Shop"), C("result", "Result"), C("order_no", "Order"), C("reason", "Reason without an order"), C("minutes", "Minutes in the shop", "number"),
            C("before_ts", "Visit before"), C("days_since", "Days since then", "number"), C("upazila", "Upazila"), C("union", "Union or ward"), C("route", "Route"), C("distance_m", "Metres from the shop", "number"),
            C("verdict", "Check of the place"), C("lat", "Latitude", "number"), C("lon", "Longitude", "number")]
    return sql, p, cols, ("salesman", "shop", "order_no", "upazila"), "visit_ts"


def salesmen(f: Filters, today: date):
    head, p = _grouped(f, "salesman_id")
    cond, q = _where(f, VISIT_WHERE)
    one = " and m.id = :salesman_id" if f.salesman_id else ""
    one += " and m.dealer_id = :dealer_id" if f.dealer_id else ""
    sql = f"""{head}, y as (select v.salesman_id, count(*)::int visits, count(*) filter (where v.productive is not true)::int no_order_visits, max(v.visit_ts) last_visit, count(distinct v.shop_id)::int visited_shops,
            count(distinct s.upazila_id)::int areas, round(avg(extract(epoch from v.left_at - v.visit_ts) / 60))::int avg_minutes
            from visits v join salesmen m on m.id = v.salesman_id join shops s on s.id = v.shop_id where v.company_id = :c{cond} group by 1)
        select m.id, coalesce(m.name, m.ext_id) as name, m.ext_id code, m.phone, d.name dealer,
            (select count(distinct rs.shop_id)::int from sr_assignments g join routes r on r.market_id = g.market_id join route_shops rs on rs.route_id = r.id where g.salesman_id = m.id
             and g.day = (select max(day) from sr_assignments where salesman_id = m.id and day <= :today)) assigned_shops,
            {_cols('y', ('visits', 'no_order_visits', 'visited_shops', 'areas'))}, y.last_visit, y.avg_minutes, {_cols('a', (*COUNTS, 'shops', 'products'))}, a.avg_order_qty, a.avg_price, {BACK_SUMS},
            a.first_order, a.last_order, {TAG.format('a.', 'm.source_tag')}
        from salesmen m left join dealers d on d.id = m.dealer_id left join a on a.salesman_id = m.id left join b on b.salesman_id = m.id left join y on y.salesman_id = m.id where m.company_id = :c{one}"""
    cols = [C("name", "Salesman"), C("code", "Code"), C("phone", "Mobile"), C("dealer", "Dealer"), C("assigned_shops", "Shops of the last market", "number"), C("visits", "Visits", "number"),
            C("no_order_visits", "Visits without an order", "number"), C("visited_shops", "Shops visited", "number"), C("avg_minutes", "Minutes per visit", "number"), C("areas", "Upazilas visited", "number"),
            C("last_visit", "Last visit"), *SUM_COLS, C("products", "Products", "number"), C("last_order", "Last order", "date")]
    return sql, p | q, cols, ("name", "code", "phone", "dealer"), "ordered_value"


def lines(f: Filters, today: date):
    """The records behind every number: one row per order and product."""
    fs, p = facts(f)
    vals = ", ".join(f"round(f.{q} * f.unit_price, 2)::float8 {q}_value" for q in (*QTY, "approved", "dispatched"))
    vals += ", " + ", ".join(f"round(f.{q} * f.list_price, 2)::float8 {q}_value" for q in ("dealer_stock", "salesmen_stock"))
    sql = f"""with f as materialized ({fs}) select f.*, {vals}, round(f.list_price - f.unit_price, 2) discount, round(100 * (f.list_price - f.unit_price) / nullif(f.list_price, 0), 1)::float8 discount_pct,
            d.name dealer, coalesce(m.name, m.ext_id) as salesman, di.name district, ua.name upazila, un.name as "union", dv.name division,
            case when un.level in ('ward', 'pourashava', 'city_corporation') then 'urban' when un.level = 'union' then 'rural' end urban_rural, f.order_day - f.launched_on age_days, g.name promotion,
            w.tavg_c, w.tmin_c, w.tmax_c, w.rain_mm, w.humidity_pct, w.wind_kmh, k.season, k.climate, k.ramadan, k.eid, k.durga_puja, k.pohela_boishakh, k.holiday, null::int shop_stock
        from f left join dealers d on d.id = f.dealer_id left join salesmen m on m.id = f.salesman_id left join promotions g on g.id = f.promotion_id {AREA.format('f', 'union_id')}
        left join admin_units dv on dv.id = di.parent_id and dv.level = 'division'
        left join weather_daily w on w.upazila_id = f.upazila_id and w.date = f.order_day left join calendar_days k on k.day = f.order_day"""
    n, m, t = "number", "money", "date"
    cols = [C("order_day", "Order day", t), C("placed_at", "Placed at"), C("order_no", "Order"), C("status", "Status"), C("channel", "Came through"), C("shop_name", "Shop"), C("product", "Product"), C("sku", "SKU"),
            C("ordered", "Ordered", n), C("ordered_value", "Ordered (BDT)", m), C("approved", "Accepted", n), C("approved_value", "Accepted (BDT)", m), C("dispatched", "Sent", n), C("dispatched_value", "Sent (BDT)", m), C("delivered", "Delivered", n), C("delivered_value", "Delivered (BDT)", m),
            C("refused", "Refused at the door", n), C("refused_value", "Refused (BDT)", m), C("cancelled", "Cancelled", n), C("cancelled_value", "Cancelled (BDT)", m), C("open_qty", "Still open", n),
            C("open_qty_value", "Still open (BDT)", m), C("unit_price", "Price paid", m), C("list_price", "Trade price that day", m), C("mrp", "MRP that day", m), C("discount", "Discount per piece", m),
            C("discount_pct", "Discount", "pct"), C("promotion", "Campaign"), C("dealer", "Dealer"), C("salesman", "Salesman"), C("dealer_stock", "Dealer stock before", n), C("dealer_stock_value", "Dealer stock before (BDT)", m), C("salesmen_stock", "Stock with salesmen before", n),
            C("salesmen_stock_value", "Stock with salesmen before (BDT)", m),
            C("company_cartons", "Company stock before (cartons)", n), C("shop_stock", "Shop stock before", n), C("delivery_day", "Delivery day", t), C("delivered_at", "Delivered at"), C("brand", "Brand"), C("category", "Category"),
            C("subcategory", "Subcategory"), C("pack_type", "Pack"), C("case_size", "Case size", n), C("launched_on", "Launched", t), C("age_days", "Days since launch", n), C("shop_type", "Shop type"),
            C("shop_tier", "Tier"), C("division", "Division"), C("district", "District"), C("upazila", "Upazila"), C("union", "Union or ward"), C("locality", "Market or place"), C("urban_rural", "Urban or rural"),
            C("lat", "Latitude", n), C("lon", "Longitude", n), C("dealer_km", "Km from the dealer (straight)", n), C("tavg_c", "Average temperature °C", n), C("tmin_c", "Lowest °C", n), C("tmax_c", "Highest °C", n),
            C("rain_mm", "Rain mm", n), C("humidity_pct", "Humidity %", n), C("wind_kmh", "Wind km/h", n), C("season", "Season"), C("climate", "Climate"), C("ramadan", "Ramadan"), C("eid", "Eid period"),
            C("durga_puja", "Durga Puja period"), C("pohela_boishakh", "Pohela Boishakh period"), C("holiday", "Holiday"), C("late", "Copied later")]
    return sql, p, cols, ("order_no", "shop_name", "product", "sku", "dealer", "salesman"), "order_day"


def stock_days(f: Filters, today: date):
    """The dealers' stock after each day on which it changed."""
    cond = "".join(f" and m.{k} = :{k}" for k in ("product_id", "dealer_id") if getattr(f, k))
    when, p = _where(f, {"date_from": "coalesce(w.until, :today + 1) > :date_from", "date_to": "w.day <= :date_to"})
    p |= {k: getattr(f, k) for k in ("product_id", "dealer_id") if getattr(f, k)}
    sql = f"""with w as ({STOCK_DAYS.format(cond)}) select w.day, d.name dealer, p.name product, p.sku, w.opening, w.received, w.delivered, w.closing, w.until - 1 last_day,
            (w.opening * p.ptr)::float8 opening_value, (w.received * p.ptr)::float8 received_value, (w.delivered * p.ptr)::float8 delivered_value, (w.closing * p.ptr)::float8 closing_value,
            case when w.stockout then coalesce(w.until, :today + 1) - w.day end days_out, p.source_tag from w join dealers d on d.id = w.dealer_id join products p on p.id = w.product_id where true{when}"""
    cols = [C("day", "Day", "date"), C("dealer", "Dealer"), C("product", "Product"), C("sku", "SKU"), C("opening", "Before", "number"), C("received", "Received", "number"), C("delivered", "Delivered", "number"),
            C("closing", "After", "number"),
            *(C(f"{k}_value", f"{v} (BDT, today's trade price)", "money") for k, v in (("opening", "Before"), ("received", "Received"), ("delivered", "Delivered"), ("closing", "After"))), C("last_day", "Stayed so until", "date"), C("days_out", "Days without stock", "number")]
    return sql, p, cols, ("dealer", "product", "sku"), "day"


WEATHER = [C("tavg_c", "Average °C", "number"), C("tmin_c", "Lowest °C", "number"), C("tmax_c", "Highest °C", "number"), C("rain_mm", "Rain mm", "number"), C("humidity_pct", "Humidity %", "number"),
           C("wind_kmh", "Strongest wind km/h", "number"), C("cloud_pct", "Clouds %", "number"), C("weather_code", "Condition (WMO code)", "number"), C("uv_index", "UV index", "number")]


def weather(f: Filters, today: date):
    """One row per upazila and order day, also when the weather is missing."""
    fs, p = facts(f)
    sql = f"""with f as ({fs}), n as (select upazila_id, order_day as day, count(distinct order_id)::int orders, sum(ordered)::int ordered, round(sum(ordered * unit_price), 2)::float8 ordered_value, bool_or(source_tag = 'simulated') any_simulated from f group by 1, 2)
        select n.day, n.upazila_id, ua.name upazila, di.name district, n.orders, n.ordered, n.ordered_value, {', '.join('w.' + c.key for c in WEATHER)},
            case when w.date is not null then 'seen' when n.day >= {SETTLED} then 'too new' else 'missing' end state, w.source, coalesce(w.source_tag, 'real') source_tag
        from n left join weather_daily w on w.upazila_id = n.upazila_id and w.date = n.day left join admin_units ua on ua.id = n.upazila_id left join admin_units di on di.id = ua.district_id"""
    return sql, p, [C("day", "Day", "date"), C("upazila", "Upazila"), C("district", "District"), C("state", "Weather"), *WEATHER, C("orders", "Orders", "number"), C("ordered", "Pieces ordered", "number"), C("ordered_value", "Ordered (BDT)", "money")], ("upazila", "district"), "day"


def forecasts(f: Filters, today: date):
    cond, p = _where(f, {"date_from": "w.day >= :date_from", "date_to": "w.day <= :date_to", "upazila": "w.upazila_id = :upazila", "district": "ua.district_id = :district"})
    sql = f"""select w.day, w.issued_at, ua.name upazila, {', '.join('w.' + c.key for c in WEATHER)}, w.source_tag from weather_forecasts w join admin_units ua on ua.id = w.upazila_id
        where w.upazila_id in (select upazila_id from order_snapshots where company_id = :c){cond}"""
    return sql, p, [C("day", "Day", "date"), C("issued_at", "Forecast made at"), C("upazila", "Upazila"), *WEATHER], ("upazila",), "issued_at"


HOLIDAY = """(select string_agg(distinct y.name, ', ') from holidays y where y.company_id = :c and y.removed_at is null and y.dealers->0 is null and y.areas->0 is null and (y.day = {0} or
    y.weekday = extract(isodow from {0})::int - 1 and (y.from_day is null or y.from_day <= {0}) and (y.to_day is null or y.to_day >= {0})))"""


def days(f: Filters, today: date):
    cond, p = _where(f, {"date_from": "k.day >= :date_from", "date_to": "k.day <= :date_to"})
    sql = f"""select k.day, k.iso_week, trim(to_char(k.day, 'Day')) weekday, k.weekend, k.bn_day || '/' || k.bn_month || '/' || k.bn_year bengali, k.season, k.climate, k.ramadan, k.eid, k.pohela_boishakh, k.durga_puja, k.holiday,
            {HOLIDAY.format('k.day')} company_holiday, (k.days_to->>'eid_ul_fitr')::int to_eid_ul_fitr, (k.days_to->>'eid_ul_adha')::int to_eid_ul_adha, (k.days_to->>'durga_puja_bijoya_dashami')::int to_durga_puja,
            (k.days_to->>'pohela_boishakh')::int to_pohela_boishakh, (k.days_since->>'eid_ul_fitr')::int since_eid_ul_fitr, (k.days_since->>'eid_ul_adha')::int since_eid_ul_adha, k.confirmed, k.source_tag
        from calendar_days k where true{cond}{'' if f.date_to else ' and k.day <= :today'}"""
    n = "number"
    return sql, p, [C("day", "Day", "date"), C("weekday", "Weekday"), C("weekend", "Weekend"), C("iso_week", "Week", n), C("bengali", "Bengali day/month/year"), C("season", "Season"), C("climate", "Climate"), C("ramadan", "Ramadan"),
                    C("eid", "Eid period"), C("pohela_boishakh", "Pohela Boishakh period"), C("durga_puja", "Durga Puja period"), C("holiday", "National holiday"), C("company_holiday", "Company holiday"),
                    C("to_eid_ul_fitr", "Days to Eid-ul-Fitr", n), C("to_eid_ul_adha", "Days to Eid-ul-Adha", n), C("to_durga_puja", "Days to Durga Puja", n), C("to_pohela_boishakh", "Days to Pohela Boishakh", n),
                    C("since_eid_ul_fitr", "Days since Eid-ul-Fitr", n), C("since_eid_ul_adha", "Days since Eid-ul-Adha", n), C("confirmed", "Confirmed")], ("weekday", "season", "holiday"), "day"


def events(f: Filters, today: date):
    """The work behind the orders: done, waiting, failed."""
    cond, p = _where(f, {"date_from": "(e.at at time zone 'Asia/Dhaka')::date >= :date_from", "date_to": "(e.at at time zone 'Asia/Dhaka')::date <= :date_to", "shop_id": "e.shop_id = :shop_id",
                         "status": "e.status = :status", "order_id": "e.order_id = :order_id"})
    sql = f"""select e.id, e.at, e.kind, o.order_no, e.order_id, coalesce(s.name, s.ext_id) as shop, e.status, e.tries, e.repeats, e.error, e.next_at, e.done_at, e.steps, e.source_tag
        from data_events e left join orders o on o.id = e.order_id join shops s on s.id = e.shop_id where e.company_id = :c{cond}"""
    return sql, p, [C("at", "Time"), C("kind", "What happened"), C("order_no", "Order"), C("shop", "Shop"), C("status", "Status"), C("tries", "Tries", "number"), C("repeats", "Repeats ignored", "number"), C("error", "Error"),
                    C("next_at", "Next try"), C("done_at", "Done at")], ("order_no", "shop", "error"), "at"


WEEK = "g.week_start"
WEEK_WEATHER = f"""left join lateral (select round(avg(coalesce(w.tavg_c, (w.tmin_c + w.tmax_c) / 2))::numeric, 1)::float8 tavg_c, min(w.tmin_c) tmin_c, max(w.tmax_c) tmax_c,
        round(sum(w.rain_mm)::numeric, 1)::float8 rain_mm, round(avg(w.humidity_pct)::numeric, 1)::float8 humidity_pct, count(*)::int weather_days
        from weather_daily w where w.upazila_id = g.upazila_id and w.date >= {WEEK} and w.date < {WEEK} + 7) w on true"""
WEEK_CALENDAR = f"""left join lateral (select mode() within group (order by d.season) season, mode() within group (order by d.climate) climate, count(*) filter (where d.ramadan)::int ramadan_days,
        count(*) filter (where d.eid)::int eid_days, count(*) filter (where d.durga_puja)::int puja_days, count(*) filter (where d.pohela_boishakh)::int boishakh_days, count(d.holiday)::int holidays, bool_and(d.confirmed) confirmed
        from calendar_days d where d.day >= {WEEK} and d.day < {WEEK} + 7 having count(*) > 0) c on true"""
SUMS_DAILY = """sum(d.orders)::int orders, sum(d.ordered_qty)::int ordered, sum(d.delivered_qty)::int delivered, sum(d.cancelled_qty)::int cancelled, sum(d.refused_qty)::int refused, sum(d.returned_qty)::int returned,
        sum(d.ordered_value)::float8 ordered_value, sum(d.delivered_value)::float8 delivered_value, round(sum(d.ordered_value) / nullif(sum(d.ordered_qty), 0), 2)::float8 avg_price,
        round(100 * (1 - sum(d.ordered_value) / nullif(sum(d.list_value), 0)), 1)::float8 discount_pct, max(d.source_tag) source_tag"""
DONE = ("orders", "ordered", "delivered", "cancelled", "refused", "returned", "ordered_value", "delivered_value")
PAGE = "/*page*/"  # the page is cut here, before the costly parts are looked up for its rows
SEASON_COLS = [C("tavg_c", "Average °C", "number"), C("tmin_c", "Lowest °C", "number"), C("tmax_c", "Highest °C", "number"), C("rain_mm", "Rain mm", "number"), C("humidity_pct", "Humidity %", "number"),
               C("weather_days", "Days with weather", "number"), C("season", "Season"), C("climate", "Climate"), C("ramadan_days", "Ramadan days", "number"), C("eid_days", "Eid period days", "number"),
               C("puja_days", "Durga Puja days", "number"), C("boishakh_days", "Pohela Boishakh days", "number"), C("holidays", "National holidays", "number"), C("calendar_confirmed", "Calendar confirmed")]
SALES_COLS = [C("ordered", "Ordered", "number"), C("ordered_value", "Ordered (BDT)", "money"), C("delivered", "Delivered", "number"), C("delivered_value", "Delivered (BDT)", "money"), C("cancelled", "Cancelled", "number"),
              C("refused", "Refused", "number"), C("returned", "Given back", "number"), C("orders", "Orders", "number"), C("avg_price", "Average price", "money"), C("discount_pct", "Discount", "pct")]
SEASON_SQL = "w.tavg_c, w.tmin_c, w.tmax_c, w.rain_mm, w.humidity_pct, w.weather_days, c.season, c.climate, c.ramadan_days, c.eid_days, c.puja_days, c.boishakh_days, c.holidays, c.confirmed calendar_confirmed"
WEEK_WHERE = {"product_id": "k.product_id = :product_id", "sku": "lower(p.sku) = lower(:sku)", "district": "ua.district_id = :district", "upazila": "k.upazila_id = :upazila"}


def _weeks(f: Filters, first: str) -> str:
    """Finished weeks from Monday `first` on."""
    start = f"greatest({first}, date_trunc('week', cast(:date_from as date))::date)" if f.date_from else first
    return f"generate_series(({start})::timestamp, ({'least(cast(:date_to as date), :today - 7)' if f.date_to else ':today - 7'})::timestamp, interval '7 days')"


def weekly(f: Filters, today: date):
    """The main table for a later model: one row per shop, product and week from the first order on, also for weeks without an order.

    Monday to Sunday, finished weeks only. Each number stands in the week it happened, so a row holds nothing of a later week.
    `stockout_days` is empty when the dealer keeps no stock in the app: then nobody knows whether zero sales means no demand."""
    from app.trade.prices import PRICE_ON
    cond, p = _where(f, WEEK_WHERE | {"shop_id": "k.shop_id = :shop_id", "union": "s.union_or_ward_id = :union", "shop_type": "s.shop_type = :shop_type", "tier": "s.tier = :tier",
                                      "dealer_id": "(select y.dealer_id from order_snapshots y where y.shop_id = k.shop_id order by y.order_day desc, y.order_id desc limit 1) = :dealer_id"})
    p |= {k: v for k in ("date_from", "date_to") if (v := getattr(f, k))}
    stock = " and m.product_id = :product_id" if f.product_id else ""
    price = PRICE_ON.replace(":day", WEEK)
    sql = f"""with k as (select d.shop_id, d.product_id, s.upazila_id, date_trunc('week', min(d.day))::date since from shop_product_daily d join shops s on s.id = d.shop_id where d.company_id = :c group by 1, 2, 3),
        g as materialized (select x.*, count(*) over () total_rows from (select k.shop_id, k.product_id, k.upazila_id, n::date week_start, coalesce(s.name, s.ext_id) as shop, p.name product, p.sku
            from k join shops s on s.id = k.shop_id join products p on p.id = k.product_id left join admin_units ua on ua.id = k.upazila_id cross join lateral {_weeks(f, 'k.since')} n where true{cond}) x {PAGE}),
        sd as materialized ({STOCK_DAYS.format(stock)})
        select g.*, extract(isoyear from {WEEK})::int as year, extract(week from {WEEK})::int week, h.dealer_id, coalesce(h.shop_type, s.shop_type) shop_type, coalesce(h.shop_tier, s.tier) tier, ua.name upazila, di.name district,
            un.name as "union", st_y(s.geom) lat, st_x(s.geom) lon, {_cols('q', DONE)}, q.avg_price, q.discount_pct, {price} list_price,
            (select count(*)::int from promotions x where x.company_id = :c and x.removed_at is null and x.from_day < {WEEK} + 7 and x.to_day >= {WEEK} and (x.products is null or x.products @> to_jsonb(p.id))) campaigns,
            z.stock_start, z.stockout_days, vi.visits, vi.visits_no_order, {SEASON_SQL}, p.category, p.brand, case when {WEEK} >= p.launched_on then ({WEEK} - p.launched_on) / 7 end age_weeks,
            coalesce(q.source_tag, s.source_tag) source_tag
        from g join shops s on s.id = g.shop_id join products p on p.id = g.product_id {AREA.format('s', 'union_or_ward_id')}
        left join lateral (select y.dealer_id, y.shop_type, y.shop_tier from order_snapshots y where y.company_id = :c and y.shop_id = g.shop_id and y.order_day < {WEEK} + 7 order by y.order_day desc, y.order_id desc limit 1) h on true
        left join lateral (select {SUMS_DAILY} from shop_product_daily d where d.shop_id = g.shop_id and d.product_id = g.product_id and d.day >= {WEEK} and d.day < {WEEK} + 7) q on true
        left join lateral (select (array_agg(case when sd.day < {WEEK} then sd.closing else sd.opening end order by sd.day))[1] stock_start,
                coalesce(sum(greatest(least(coalesce(sd.until, {WEEK} + 7), {WEEK} + 7) - greatest(sd.day, {WEEK}), 0)) filter (where sd.stockout), 0)::int stockout_days
            from sd where sd.dealer_id = h.dealer_id and sd.product_id = g.product_id and sd.day < {WEEK} + 7 and coalesce(sd.until, {WEEK} + 7) > {WEEK} having count(*) > 0) z on true
        left join lateral (select count(*)::int visits, count(*) filter (where v.productive is not true)::int visits_no_order from visits v where v.company_id = :c and v.shop_id = g.shop_id
            and v.visit_ts >= {WEEK}::timestamp at time zone 'Asia/Dhaka' and v.visit_ts < ({WEEK} + 7)::timestamp at time zone 'Asia/Dhaka') vi on true
        {WEEK_WEATHER} {WEEK_CALENDAR}"""
    n = "number"
    cols = [C("week_start", "Week from", "date"), C("year", "Year", n), C("week", "Week", n), C("shop_id", "Shop number", n), C("shop", "Shop"), C("product_id", "Product number", n), C("sku", "SKU"), C("product", "Product"),
            *SALES_COLS, C("list_price", "Trade price", "money"), C("campaigns", "Campaigns", n), C("dealer_id", "Dealer number", n), C("stock_start", "Dealer stock at the start", n), C("stockout_days", "Days without dealer stock", n),
            C("visits", "Visits", n), C("visits_no_order", "Visits without an order", n), *SEASON_COLS, C("category", "Category"), C("brand", "Brand"), C("age_weeks", "Weeks since launch", n), C("shop_type", "Shop type"), C("tier", "Tier"),
            C("district", "District"), C("upazila", "Upazila"), C("union", "Union or ward"), C("lat", "Latitude", n), C("lon", "Longitude", n)]
    return sql, p, cols, ("shop", "product", "sku"), "week_start"


def area_weekly(f: Filters, today: date):
    """The same weeks per upazila and product."""
    cond, p = _where(f, WEEK_WHERE)
    p |= {k: v for k in ("date_from", "date_to") if (v := getattr(f, k))}
    sql = f"""with a as materialized (select s.upazila_id, d.product_id, date_trunc('week', d.day)::date week_start, count(distinct d.shop_id) filter (where d.ordered_qty > 0)::int shops_ordered, {SUMS_DAILY}
            from shop_product_daily d join shops s on s.id = d.shop_id where d.company_id = :c group by 1, 2, 3),
        k as (select upazila_id, product_id, min(week_start) since from a group by 1, 2),
        g as materialized (select x.*, count(*) over () total_rows from (select k.upazila_id, k.product_id, n::date week_start, ua.name upazila, ua.district_id, p.name product, p.sku, p.source_tag product_tag
            from k join products p on p.id = k.product_id left join admin_units ua on ua.id = k.upazila_id cross join lateral {_weeks(f, 'k.since')} n where true{cond}) x {PAGE})
        select g.*, di.name district, extract(isoyear from {WEEK})::int as year, extract(week from {WEEK})::int week, {_cols('a', (*DONE, 'shops_ordered'))}, a.avg_price, a.discount_pct, {SEASON_SQL}, coalesce(a.source_tag, g.product_tag) source_tag
        from g left join a on a.upazila_id = g.upazila_id and a.product_id = g.product_id and a.week_start = {WEEK} left join admin_units di on di.id = g.district_id {WEEK_WEATHER} {WEEK_CALENDAR}"""
    cols = [C("week_start", "Week from", "date"), C("year", "Year", "number"), C("week", "Week", "number"), C("upazila", "Upazila"), C("district", "District"), C("sku", "SKU"), C("product", "Product"), *SALES_COLS,
            C("shops_ordered", "Shops that ordered", "number"), *SEASON_COLS]
    return sql, p, cols, ("upazila", "product", "sku"), "week_start"


TABLES = {"products": products, "shops": shops, "dealers": dealers, "salesmen": salesmen, "lines": lines, "visits": visits, "stock": stock_days, "weather": weather, "forecasts": forecasts, "calendar": days, "events": events,
          "weekly": weekly, "area-weekly": area_weekly}


# columns that make the order of two equal rows sure, so no row is on two pages
TIE = {"lines": "order_id, product_id", "stock": "dealer, product", "weather": "upazila_id", "forecasts": "upazila, day", "calendar": "day", "weekly": "shop_id, product_id", "area-weekly": "upazila_id, product_id"}


def table(conn, cid, name: str, f: Filters, today: date, q: str = "", sort: str | None = None, desc: bool = True, limit: int = 50, offset: int = 0,
          form: Literal["json", "csv", "xlsx"] = "json") -> dict | Response:
    sql, p, cols, searched, first = TABLES[name](f, today)
    early = PAGE in sql  # only columns known before the page is cut
    may_sort = {*searched, first} if early else {c.key for c in cols}
    if sort and sort not in may_sort:
        raise HTTPException(422, f"Sort by one of: {', '.join(sorted(may_sort))}.")
    p |= {"c": cid, "today": today, "n": limit if form == "json" else MAX_FILE + 1, "skip": offset if form == "json" else 0}
    where = ""
    if q.strip():
        p["q"] = "%" + re.sub(r"([\\%_])", r"\\\1", q.strip()) + "%"
        where = " where " + " or ".join(f'"{k}"::text ilike :q' for k in searched)
    order = f'order by "{sort or first}" {"desc" if desc else "asc"} nulls last, {TIE.get(name, "id")}'
    page = f"{where} {order} limit :n offset :skip"
    sql = f"select * from ({sql.replace(PAGE, page)}) t {order}" if early else f"select *, count(*) over () total_rows from ({sql}) t{page}"
    rows = [dict(r) for r in conn.execute(text(sql), p).mappings()]
    total = rows[0]["total_rows"] if rows else 0
    for r in rows:
        del r["total_rows"]
    if form == "json":
        return {"columns": [{"key": c.key, "label": c.label, "kind": c.kind, "sortable": c.key in may_sort} for c in cols], "rows": rows, "total": total, "limit": limit, "offset": offset}
    if total > MAX_FILE:
        raise HTTPException(422, f"{total:,} rows are too many for one file; {MAX_FILE:,} is the most. Choose fewer days or one area.")
    return file(name, cols, rows, form)


def _cell(v):
    """For a file: times as in Bangladesh, yes and no as words."""
    if isinstance(v, datetime):
        return f"{v.astimezone(DHAKA):%Y-%m-%d %H:%M}"
    return {True: "yes", False: "no"}[v] if isinstance(v, bool) else v


def file(name: str, cols: list[C], rows: list[dict], form: str) -> Response:
    rows = [{k: _cell(r[k]) for k in (*(c.key for c in cols), "source_tag")} for r in rows]
    if form == "csv":
        body, kind = to_csv(cols, rows), "text/csv; charset=utf-8"
    else:
        from openpyxl import Workbook
        book = Workbook(write_only=True)
        sheet = book.create_sheet(name)
        sheet.append([*(c.label for c in cols), "Source"])
        for r in rows:  # _csv_cell: a name that starts like a formula stays a name
            sheet.append([_csv_cell(v) for v in r.values()])
        out = BytesIO()
        book.save(out)
        body, kind = out.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    return Response(body, media_type=kind, headers={"Content-Disposition": f'attachment; filename="salesgate_{name}.{form}"'})


def overview(conn, cid, f: Filters, today: date) -> dict:
    fs, p = facts(f)
    bs, q = _back(f)
    p |= q | {"c": cid}
    cards = dict(conn.execute(text(f"""with f as materialized ({fs}) select {SUMS}, count(*)::int items, count(distinct product_id)::int products, count(distinct shop_id)::int shops, count(distinct dealer_id)::int dealers,
        count(distinct salesman_id)::int salesmen, count(distinct order_id) filter (where salesman_id is not null)::int by_salesman from f"""), p).mappings().one())
    back = conn.execute(text(f"select coalesce(sum(qty), 0)::int q, coalesce(round(sum(value), 2), 0)::float8 v from ({bs}) r"), p).one()
    first, last = cards["first_order"], cards["last_order"]
    step = "day" if first is None or (last - first).days <= 62 else "week"
    series = [dict(r) for r in conn.execute(text(f"""with f as ({fs}) select date_trunc('{step}', order_day)::date as day, count(distinct order_id)::int orders, {PIECES}
        from f group by 1 order by 1"""), p).mappings()] if first else []
    top = [dict(r) for r in conn.execute(text(f"""with f as ({fs}) select product_id id, max(product) as name, sum(ordered)::int ordered, round(sum(ordered * unit_price), 2)::float8 ordered_value, sum(delivered)::int delivered,
        round(sum(delivered * unit_price), 2)::float8 delivered_value from f group by 1 order by 4 desc nulls last, 1 limit 10"""), p).mappings()]
    tag = "simulated" if cards.pop("any_simulated") else "real"
    return {**cards, "returned": back.q, "returned_value": back.v, "source_tag": tag, "step": step, "series": series, "top": top}


def quality(conn, cid, f: Filters, today: date) -> dict:
    """How complete the collection is. Counted now, not remembered, so a repair shows at once."""
    from app.collect.weather import last_run
    fs, p = facts(f)
    p["c"] = cid
    sums = ", ".join(f"count(*) filter (where {cond})::int \"{k}\"" for k, (_, _, cond, _) in ISSUES.items())
    # the same joins as the facts, with the conditions as counts
    got = conn.execute(text(f"select count(*)::int lines, {sums} {fs[fs.index('from order_line_snapshots'):]}"), p).mappings().one()
    work = conn.execute(text("""select count(*) filter (where status = 'done')::int done, count(*) filter (where status = 'waiting')::int waiting, count(*) filter (where status = 'waiting' and tries > 0)::int again,
        count(*) filter (where status = 'failed')::int failed, coalesce(sum(repeats), 0)::int repeats, max(done_at) last_done, min(at) filter (where status = 'waiting') oldest from data_events where company_id = :c"""), {"c": cid}).mappings().one()
    orders = conn.execute(text("""select count(*)::int total, count(h.order_id)::int copied, count(*) filter (where h.order_id is not null and not exists (select 1 from data_events e where e.order_id = o.id and e.status <> 'done')
        and exists (select 1 from data_events e where e.order_id = o.id))::int complete from orders o left join order_snapshots h on h.order_id = o.id where o.company_id = :c"""), {"c": cid}).mappings().one()
    run = last_run(conn)
    found = [{"key": k, "label": label, "kind": kind, "hint": hint, "lines": got[k]} for k, (label, kind, _, hint) in ISSUES.items()]
    return {"lines": got["lines"], "issues": found, "missing": sum(x["lines"] for x in found if x["kind"] == "missing"), "invalid": sum(x["lines"] for x in found if x["kind"] == "invalid"), "events": dict(work), "orders": dict(orders),
            "success_pct": round(100 * orders["complete"] / orders["total"], 1) if orders["total"] else None,
            "weather": run and {"status": run["status"], "at": run["created_at"], "error": run["error"] and "The weather service did not answer. It is asked again by itself."},
            "unconfirmed_days": conn.execute(text("select count(*)::int from calendar_days where not confirmed and day between :a - 60 and :a + 120"), {"a": today}).scalar()}


def product_detail(conn, cid, product_id: int, f: Filters, today: date) -> dict:
    f.product_id = product_id
    got = table(conn, cid, "products", Filters(**{k: v for k, v in vars(f).items() if k in ("date_from", "date_to", "product_id")}), today, limit=1)["rows"]
    if not got:
        raise HTTPException(404, "Product not found.")
    p = {"c": cid, "p": product_id, "product_id": product_id, "today": today}
    many = lambda sql: [dict(r) for r in conn.execute(text(sql), p).mappings()]  # noqa: E731
    return got[0] | {
        "prices": many("select from_day, old_ptr::float8 old_ptr, ptr::float8 ptr, applied_at is null planned from product_prices where company_id = :c and product_id = :p order by from_day desc"),
        "campaigns": many("select * from promotions where company_id = :c and removed_at is null and (products is null or products @> to_jsonb(cast(:p as int))) order by from_day desc limit 50"),
        "stocks": many(f"""with w as ({STOCK_DAYS.format('and m.product_id = :p')}) select d.id, d.name dealer, w.closing stock, (w.closing * z.ptr)::float8 stock_value, w.day since, w.stockout,
            (select coalesce(sum(coalesce(x.until, :today + 1) - x.day), 0)::int from w x where x.dealer_id = w.dealer_id and x.stockout) stockout_days from w join dealers d on d.id = w.dealer_id join products z on z.id = w.product_id where w.until is null order by w.closing, d.name"""),
        "weeks": many(f"""with b as ({_back(Filters(product_id=product_id))[0]}), w as (select date_trunc('week', day)::date week_start, sum(ordered_qty)::int ordered, sum(ordered_value)::float8 ordered_value,
                sum(delivered_qty)::int delivered, sum(delivered_value)::float8 delivered_value, sum(returned_qty)::int returned from shop_product_daily where company_id = :c and product_id = :p group by 1)
            select w.*, (select coalesce(sum(b.value), 0)::float8 from b where b.day >= w.week_start and b.day < w.week_start + 7) returned_value from w order by week_start desc limit 53""")[::-1]}


def order_detail(conn, cid, order_id: int, today: date) -> dict:
    """One order with all that was kept about it, in the order it happened."""
    p = {"c": cid, "o": order_id}
    head = conn.execute(text("""select o.id, o.order_no, o.status, o.rest_open, o.order_day, o.delivery_day, o.channel, o.confirmed_how, o.source_tag, u.role ordered_by, h.placed_at, h.delivery_day first_delivery_day, h.shop_id, h.shop_name,
            h.shop_type, h.shop_tier, h.lat, h.lon, h.locality, h.dealer_km, h.order_lat, h.order_lon, h.late, d.name dealer, coalesce(m.name, m.ext_id) as salesman, r.name route, ua.name upazila, un.name as "union", di.name district,
            v.id visit_id, v.visit_ts, v.left_at from orders o left join order_snapshots h on h.order_id = o.id left join users u on u.id = o.created_by left join dealers d on d.id = o.dealer_id left join salesmen m on m.id = o.salesman_id
            left join routes r on r.id = o.route_id left join visits v on v.id = o.visit_id left join admin_units ua on ua.id = h.upazila_id left join admin_units un on un.id = h.union_id left join admin_units di on di.id = ua.district_id
            where o.id = :o and o.company_id = :c"""), p).mappings().first()
    if head is None:
        raise HTTPException(404, "Order not found.")
    many = lambda sql: [dict(r) for r in conn.execute(text(sql), p).mappings()]  # noqa: E731
    history = many("select ts, status, actor_role, reason, detail from order_events where company_id = :c and order_id = :o order by ts, id")
    ended = {"cancelled": ("cancelled",), "delivered": ("delivered",), "part_delivered": ("part_delivered", "rest_closed")}.get(head["status"], ())
    last = [e for e in history if e["status"] in ended]
    return dict(head) | {
        "updated_at": history[-1]["ts"] if history else None, "completed_at": last[-1]["ts"] if last and head["status"] != "cancelled" and not head["rest_open"] else None,
        "cancelled": {k: last[-1][k] for k in ("ts", "actor_role", "reason")} if last and head["status"] == "cancelled" else None, "history": history,
        "lines": table(conn, cid, "lines", Filters(order_id=order_id), today, limit=500)["rows"],
        "trips": many("""select t.at, t.outcome, t.reason, t.entered_role, s.* from delivery_trips t cross join lateral (select coalesce(sum(j.delivered), 0)::int delivered, coalesce(sum(j.returned), 0)::int returned,
            sum(j.delivered * l.unit_price)::float8 delivered_value, sum(j.returned * l.unit_price)::float8 returned_value from jsonb_to_recordset(t.lines) j(product_id int, delivered int, returned int)
            left join order_lines l on l.order_id = t.order_id and l.product_id = j.product_id) s where t.company_id = :c and t.order_id = :o order by t.at, t.id"""),
        "stock_moves": many("""select m.at, m.kind, m.src, m.dst, m.qty, (m.qty * l.unit_price)::float8 qty_value, p.name product from stock_moves m join products p on p.id = m.product_id
            left join order_lines l on l.order_id = m.order_id and l.product_id = m.product_id where m.company_id = :c and m.order_id = :o order by m.at, m.id"""),
        "work": many("select id, at, kind, status, tries, repeats, error, steps, done_at from data_events where company_id = :c and order_id = :o order by id")}


def options(conn, cid) -> dict:
    """What the filters can offer: only what this company's orders contain."""
    many = lambda sql: [dict(r) for r in conn.execute(text(sql), {"c": cid}).mappings()]  # noqa: E731
    return {
        "areas": many("""select distinct di.id district_id, di.name district, ua.id upazila_id, ua.name upazila, un.id union_id, un.name as "union", h.locality from order_snapshots h
            join admin_units ua on ua.id = h.upazila_id join admin_units un on un.id = h.union_id left join admin_units di on di.id = ua.district_id where h.company_id = :c order by 2, 4, 6, 7"""),
        "shop_types": conn.execute(text("select distinct shop_type from order_snapshots where company_id = :c and shop_type is not null order by 1"), {"c": cid}).scalars().all(),
        "tiers": conn.execute(text("select distinct shop_tier from order_snapshots where company_id = :c and shop_tier is not null order by 1"), {"c": cid}).scalars().all(),
        "dealers": many("select id, name from dealers where company_id = :c order by name"), "salesmen": many("select id, coalesce(name, ext_id) as name from salesmen where company_id = :c order by 2"),
        "products": many("select id, sku, name from products where company_id = :c order by name"),
        "shops": many("select s.id, coalesce(s.name, s.ext_id) as name from shops s where s.company_id = :c and exists (select 1 from order_snapshots h where h.company_id = :c and h.shop_id = s.id) order by 2")}
