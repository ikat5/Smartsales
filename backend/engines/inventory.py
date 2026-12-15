"""Shop stock, stock-out risk, overstock and product range (inventory module). Pure module: no database.

Reuses the demand forecast (shop x product x week, P10/P50/P90); it fits no model of its own.

Policy: periodic review, order-up-to. A shop is restocked at each salesman visit (review period R from its tier),
and an order arrives after the delivery lead time L of its upazila's delivery mode (from the distribution plan).
- Demand over a period = forecast P50 summed day by day (linear inside a week), so seasons and festivals in the
  forecast carry through. Past the 8-week horizon the last week's rate continues.
- Weekly spread = (P90 - P10) / 2.563 (normal 10-90 width); weeks add as independent; lead-time spread adds
  (daily demand x lead-time sd)^2.
- safety = z(service level of the tier) x sd over L + R
  reorder point = demand over L + safety; max (order-up-to) = demand over L + R + safety; min = safety.
- Stock-out risk = P(demand over L > stock on hand + on order): the chance of running out before a delivery
  ordered today arrives (only an urgent delivery can help then).
- Expected stock-out day = first day the cumulative P50 forecast passes the stock available.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd
from scipy.special import ndtr, ndtri

from engines.roads import haversine_km

Z_10_90 = 2.5631  # width of the 10-90 percentile band of a standard normal
HORIZON_DAYS_MAX = 182  # stock-out dates further out than this are not reported


@dataclass
class InventoryInput:
    series: pd.DataFrame        # forecast: shop_id, product_id, week_start, p10, p50, p90
    stock: pd.DataFrame         # shop_id, product_id, week_start (count week), qty_on_hand, qty_on_order (may be empty)
    sales: pd.DataFrame         # shop_id, product_id, week_start, qty
    products: pd.DataFrame      # product_id, sku, name, ptr, cogs
    shops: pd.DataFrame         # shop_id, tier, upazila_id, lon, lat, suggested_lines (list of dicts), name
    lead_mode: dict             # upazila_id -> delivery mode (distribution plan); missing -> "default"
    holding_pct_year: float     # capital + storage + shrinkage, % of unit cost per year
    cfg: dict
    tag: str = "estimated"


@dataclass
class InventoryResult:
    items: pd.DataFrame
    shops: pd.DataFrame
    assortment: pd.DataFrame
    transfers: pd.DataFrame
    meta: dict = field(default_factory=dict)


# ---------- forecast arithmetic (vectorised over rows) ----------
def cum_at(W: np.ndarray, t) -> np.ndarray:
    """Units from day 0 to day t for each row of weekly amounts W (rows x weeks): linear inside a week,
    the last week's rate after the horizon."""
    n, H = W.shape
    cum = np.concatenate([np.zeros((n, 1)), W.cumsum(1)], 1)
    t = np.broadcast_to(np.asarray(t, float), (n,))
    k = np.minimum((t // 7).astype(int), H - 1)
    r = np.arange(n)
    return cum[r, k] + (t - 7 * k) * W[r, k] / 7


def stockout_day(W: np.ndarray, avail: np.ndarray) -> np.ndarray:
    """First day the cumulative forecast passes `avail` (0 if nothing is available); NaN if not within the cap."""
    n, H = W.shape
    cum = np.concatenate([np.zeros((n, 1)), W.cumsum(1)], 1)
    out = np.full(n, np.nan)
    over = cum[:, 1:] > avail[:, None]
    hit = over.any(1)
    k = over.argmax(1)
    r = np.arange(n)
    with np.errstate(divide="ignore", invalid="ignore"):
        out[hit] = 7 * k[hit] + (avail[hit] - cum[r, k][hit]) / W[r, k][hit] * 7
        rate = W[:, -1] / 7
        beyond = ~hit & (rate > 0)
        out[beyond] = 7 * H + (avail[beyond] - cum[:, H][beyond]) / rate[beyond]
    out[avail <= 0] = 0.0
    out[out > HORIZON_DAYS_MAX] = np.nan
    return out


def policy(W, S, lead, lead_sd, review, service) -> dict:
    """Order-up-to policy per row. W, S: weekly P50 and weekly sd (rows x weeks)."""
    P = lead + review
    mu_L, mu_P = cum_at(W, lead), cum_at(W, P)
    lt_var = (mu_L / np.maximum(lead, 1e-9) * lead_sd) ** 2            # lead-time spread x daily demand
    sd_P = np.sqrt(cum_at(S ** 2, P) + lt_var)
    sd_L = np.sqrt(cum_at(S ** 2, lead) + lt_var)
    safety = ndtri(service) * sd_P
    return dict(mu_L=mu_L, mu_P=mu_P, sd_L=sd_L, sd_P=sd_P, safety=safety, rop=mu_L + safety, max=mu_P + safety)


def risk(avail, mu, sd) -> np.ndarray:
    """P(demand > avail) under a normal demand; 0 or 1 when there is no spread."""
    avail, mu, sd = (np.asarray(x, float) for x in (avail, mu, sd))
    with np.errstate(divide="ignore", invalid="ignore"):
        p = 1 - ndtr((avail - mu) / sd)
    flat = ~(sd > 0)
    p[flat] = (mu[flat] > avail[flat]).astype(float)
    return p


# ---------- the run ----------
def _wide(series: pd.DataFrame):
    if series.empty:
        e = pd.DataFrame(index=pd.MultiIndex.from_arrays([[], []], names=["shop_id", "product_id"]))
        return e, e, []
    s = series.assign(sd=(series.p90 - series.p10).clip(lower=0) / Z_10_90)
    weeks = sorted(s.week_start.unique())
    p50 = s.pivot_table(index=["shop_id", "product_id"], columns="week_start", values="p50", aggfunc="sum").reindex(columns=weeks)
    sd = s.pivot_table(index=["shop_id", "product_id"], columns="week_start", values="sd", aggfunc="sum").reindex(columns=weeks)
    return p50.fillna(0), sd.reindex(p50.index).fillna(0), weeks


def _history(sales: pd.DataFrame, last_week, cfg) -> pd.DataFrame:
    """Per shop x product: average of the last 4 weeks, weeks since the last sale, selling weeks in the slow window."""
    cols = ["recent_week", "weeks_since_sale", "selling_weeks"]
    s = sales[sales.qty.notna()] if len(sales) else sales
    if len(s) == 0:
        return pd.DataFrame(columns=cols, index=pd.MultiIndex.from_arrays([[], []], names=["shop_id", "product_id"]),
                            dtype=float)
    g = s.assign(age=((last_week - s.week_start).dt.days // 7).astype(int))
    recent = g[g.age < 4].groupby(["shop_id", "product_id"]).qty.sum() / 4
    last = g[g.qty > 0].groupby(["shop_id", "product_id"]).age.min()
    sell = g[(g.qty > 0) & (g.age < cfg["slow_weeks"])].groupby(["shop_id", "product_id"]).size()
    return pd.DataFrame({"recent_week": recent, "weeks_since_sale": last, "selling_weeks": sell})


def _roll_forward(stock: pd.DataFrame, sales: pd.DataFrame) -> pd.DataFrame:
    """Latest count per shop x product, with the sales recorded after the count week (to subtract)."""
    cols = ["count_week", "qty_on_hand", "qty_on_order", "sold_since"]
    if stock.empty:
        e = pd.DataFrame(columns=cols, index=pd.MultiIndex.from_arrays([[], []], names=["shop_id", "product_id"]),
                         dtype=float)
        return e.assign(count_week=pd.to_datetime(e.count_week))
    st = stock.sort_values("week_start").groupby(["shop_id", "product_id"]).last().rename(columns={"week_start": "count_week"})
    if "qty_on_order" not in st:
        st["qty_on_order"] = 0.0
    st["qty_on_order"] = st.qty_on_order.fillna(0)
    after = sales.merge(st.count_week.reset_index(), on=["shop_id", "product_id"]) if len(sales) else pd.DataFrame()
    sold = (after[after.week_start > after.count_week].groupby(["shop_id", "product_id"]).qty.sum().clip(lower=0)
            if len(after) else pd.Series(dtype=float))
    st["sold_since"] = sold.reindex(st.index).fillna(0)
    return st[cols]


def run(inp: InventoryInput) -> InventoryResult:
    cfg = inp.cfg
    W_df, S_df, weeks = _wide(inp.series)
    last_week = inp.sales.week_start.max() if len(inp.sales) else None
    as_of = pd.Timestamp(weeks[0]) if weeks else (last_week + pd.Timedelta(days=7) if last_week is not None
                                                  else pd.Timestamp.today().normalize())
    if last_week is None:
        last_week = as_of - pd.Timedelta(days=7)
    stock = _roll_forward(inp.stock, inp.sales)

    idx = W_df.index.union(stock.index)            # every shop x product with a forecast or a stock count
    H = max(len(weeks), 1)
    W = W_df.reindex(idx).fillna(0).to_numpy(float).reshape(len(idx), -1) if len(weeks) else np.zeros((len(idx), H))
    S = S_df.reindex(idx).fillna(0).to_numpy(float).reshape(len(idx), -1) if len(weeks) else np.zeros((len(idx), H))
    sh = inp.shops.set_index("shop_id")
    pr = inp.products.set_index("product_id")
    it = pd.DataFrame(index=idx).reset_index()
    it["tier"] = it.shop_id.map(sh.tier).fillna("C") if len(sh) else "C"
    it["upazila_id"] = it.shop_id.map(sh.upazila_id) if len(sh) else None
    it["mode"] = it.upazila_id.map(inp.lead_mode).fillna("default")
    ld = cfg["lead_days"]
    it["lead_days"] = it["mode"].map(lambda m: ld.get(m, ld["default"])).astype(float)
    it["lead_sd_days"] = it.lead_days * cfg["lead_days_sd_share"]
    it["review_days"] = it.tier.map(cfg["review_days"]).fillna(cfg["review_days"]["C"]).astype(float)
    it["service"] = it.tier.map(cfg["service_level"]).fillna(cfg["service_level"]["C"]).astype(float)

    pol = policy(W, S, it.lead_days.values, it.lead_sd_days.values, it.review_days.values, it.service.values)
    it["forecast_week"] = W[:, : min(4, W.shape[1])].mean(1)
    hist = _history(inp.sales, last_week, cfg).reindex(idx)
    it["recent_week"] = hist.recent_week.fillna(0).values
    it["weeks_since_sale"] = hist.weeks_since_sale.astype(float).values
    it["selling_weeks"] = hist.selling_weeks.fillna(0).values

    st = stock.reindex(idx)
    has = st.qty_on_hand.notna().values
    it["has_stock"] = has
    it["count_week"] = pd.to_datetime(st.count_week.values)
    it["on_hand"] = np.where(has, (st.qty_on_hand.fillna(0) - st.sold_since.fillna(0)).clip(lower=0), np.nan)
    it["on_order"] = np.where(has, st.qty_on_order.fillna(0), 0.0)
    a = np.where(has, np.nan_to_num(it.on_hand.values) + it.on_order.values, 0.0)   # stock available

    active = ((it.forecast_week >= cfg["zero_forecast_units_week"]) | (it.selling_weeks >= 2)).values
    it["safety"] = np.ceil(np.maximum(pol["safety"], 0) - 1e-9)
    it["min"] = np.maximum(it.safety, np.where(active, cfg["min_units"], 0))
    it["reorder_point"] = np.maximum(np.ceil(pol["rop"] - 1e-9), it["min"])
    it["max"] = np.maximum(np.ceil(pol["max"] - 1e-9), it.reorder_point)
    it.loc[~active, ["safety", "min", "reorder_point", "max"]] = 0.0
    it["demand_lead_review"] = pol["mu_P"].round(2)

    r = risk(a, pol["mu_L"], pol["sd_L"])
    day = stockout_day(W, a)
    show = has & active
    it["stockout_risk"] = np.where(show, r, np.nan).round(3)
    it["days_left"] = np.where(show, np.floor(day), np.nan)
    it["stockout_date"] = [(as_of + pd.Timedelta(days=int(d))).date().isoformat() if s and not np.isnan(d) else None
                           for d, s in zip(day, show)]
    it["replenish"] = np.where(active, np.maximum(it["max"].values - a, 0), 0.0).round()
    fw = it.forecast_week.values
    with np.errstate(divide="ignore", invalid="ignore"):
        it["cover_weeks"] = np.where(has & (fw > 1e-6), a / fw, np.nan)
    slow = ~active | ((np.nan_to_num(it.weeks_since_sale.values, nan=1e9) >= cfg["slow_weeks"]) &
                      (fw < cfg["zero_forecast_units_week"]))
    cap = np.ceil(it["max"].values * (1 + cfg["overstock_tolerance"]))
    over = has & ~slow & (a > cap) & (np.nan_to_num(it.cover_weeks.values) > cfg["overstock_cover_weeks"])
    it["excess"] = np.where(has & slow, a, np.where(over, a - it["max"].values, 0.0))
    cogs = it.product_id.map(pr.cogs) if "cogs" in pr else pd.Series(np.nan, index=it.index)
    it["unit_cost"] = cogs.where(cogs > 0, it.product_id.map(pr.ptr)).fillna(0).values
    it["excess_value"] = (it.excess * it.unit_cost).round(0)
    it["holding_cost_month"] = (it.excess_value * inp.holding_pct_year / 100 / 12).round(0)
    it["replenish_value"] = (it.replenish * it.product_id.map(pr.ptr).fillna(0)).round(0)

    it["status"] = _status(it, a, active, slow, cfg)
    transfers = _transfers(it, sh, cfg)
    it["action"], it["why"] = _explain(it, transfers, inp, cfg)
    it["sku"] = it.product_id.map(pr.sku)
    it["product"] = it.product_id.map(pr["name"])
    it["shop_name"] = it.shop_id.map(sh["name"]) if "name" in sh else None
    it["tag"] = inp.tag

    assort = _assortment(it, inp, cfg)
    shops = _shops(it, assort, sh, cfg)
    n_stock = int(it[it.has_stock].shop_id.nunique())
    st_ = it.status
    meta = dict(
        as_of=as_of.date().isoformat(), last_sales_week=str(pd.Timestamp(last_week).date()),
        stock_count_week=str(pd.Timestamp(stock.count_week.max()).date()) if len(stock) else None,
        shops=int(it.shop_id.nunique()), shops_with_stock=n_stock, items=len(it),
        stock_status="ok" if n_stock else "missing",
        totals=dict(out_of_stock=int((st_ == "out_of_stock").sum()), at_risk=int((st_ == "at_risk").sum()),
                    reorder=int((st_ == "reorder").sum()), overstock=int((st_ == "overstock").sum()),
                    slow=int((st_ == "slow").sum()), no_stock_count=int((st_ == "no_stock_count").sum()),
                    replenish_units=float(it.replenish.sum()), replenish_value=float(it.replenish_value.sum()),
                    excess_units=float(it.excess.sum()), excess_value=float(it.excess_value.sum()),
                    holding_cost_month=float(it.holding_cost_month.sum()), transfers=len(transfers),
                    transfer_units=float(transfers.qty.sum()) if len(transfers) else 0.0,
                    add_lines=int((assort.change == "add").sum()), remove_lines=int((assort.change == "remove").sum())),
        holding_pct_year=inp.holding_pct_year)
    cols = ["shop_id", "shop_name", "tier", "upazila_id", "product_id", "sku", "product", "status", "action", "why",
            "has_stock", "count_week", "on_hand", "on_order", "forecast_week", "recent_week", "weeks_since_sale",
            "mode", "lead_days", "review_days", "service", "safety", "min", "reorder_point", "max",
            "demand_lead_review", "replenish", "replenish_value", "stockout_risk", "stockout_date", "days_left",
            "cover_weeks", "excess", "excess_value", "holding_cost_month", "unit_cost", "tag"]
    it = it[cols].copy()
    it["count_week"] = it.count_week.dt.strftime("%Y-%m-%d")
    return InventoryResult(it.round(3), shops, assort, transfers, meta)


def _status(it, a, active, slow, cfg) -> np.ndarray:
    has = it.has_stock.values
    s = np.full(len(it), "ok", dtype=object)
    s[(it.reorder_point.values > 0) & (a <= it.reorder_point.values)] = "reorder"
    s[np.nan_to_num(it.stockout_risk.values) >= cfg["risk_alert"]] = "at_risk"
    s[it.excess.values > 0] = "overstock"
    s[has & slow & (a > 0)] = "slow"
    s[has & active & (a <= 0)] = "out_of_stock"
    s[~has] = "no_stock_count"
    s[~active & (a <= 0)] = "not_needed"
    return s


def _transfers(it, sh, cfg) -> pd.DataFrame:
    """Move excess to the nearest shops that need the same product (within transfer_max_km by road)."""
    cols = ["product_id", "from_shop", "to_shop", "qty", "km", "value"]
    need = it[it.status.isin(["out_of_stock", "at_risk", "reorder"]) & (it.replenish > 0)]
    give = it[(it.excess >= 1) & it.status.isin(["overstock", "slow"])]
    if need.empty or give.empty or "lon" not in sh:
        return pd.DataFrame(columns=cols)
    left = need.set_index(["shop_id", "product_id"]).replenish.to_dict()
    rows = []
    for p, g in give.groupby("product_id"):
        n = need[need.product_id == p]
        if n.empty:
            continue
        for row in g.sort_values("excess", ascending=False).itertuples():
            spare = float(row.excess)
            d = haversine_km(sh.lon.get(row.shop_id), sh.lat.get(row.shop_id), sh.lon.reindex(n.shop_id).values,
                             sh.lat.reindex(n.shop_id).values) * cfg["road_detour"]
            for j in np.argsort(d):
                if spare < 1 or not d[j] <= cfg["transfer_max_km"]:
                    break
                to = int(n.shop_id.iloc[j])
                q = float(np.floor(min(spare, left.get((to, p), 0))))
                if q < 1:
                    continue
                rows.append(dict(product_id=int(p), from_shop=int(row.shop_id), to_shop=to, qty=q,
                                 km=round(float(d[j]), 1), value=round(q * row.unit_cost)))
                spare -= q
                left[(to, p)] -= q
    return pd.DataFrame(rows, columns=cols)


def _units(n) -> str:
    return f"{n:.0f} unit" + ("" if round(n) == 1 else "s")


def _fmt(x) -> str:
    return f"{x:,.0f}" if abs(x) >= 10 else f"{x:,.1f}"


def _explain(it, transfers, inp, cfg):
    """A plain-words action and the reasons behind it, per row."""
    names = inp.shops.set_index("shop_id")["name"].to_dict() if "name" in inp.shops else {}
    out_t = {k: g for k, g in transfers.groupby(["from_shop", "product_id"])} if len(transfers) else {}
    in_t = transfers.groupby(["to_shop", "product_id"]).qty.sum().to_dict() if len(transfers) else {}
    mode_txt = cfg["mode_text"]
    actions, whys = [], []
    for r in it.itertuples():
        why = []
        fw, rw = r.forecast_week, r.recent_week
        if fw >= cfg["zero_forecast_units_week"]:
            trend = ""
            if rw > 0.2:
                ch = fw / rw - 1
                if ch >= 0.15:
                    trend = f", {ch:.0%} more than the last 4 weeks (season or festival in the forecast)"
                elif ch <= -0.15:
                    trend = f", {-ch:.0%} less than the last 4 weeks"
            elif rw == 0:
                trend = " (no sales in the last 4 weeks)"
            why.append(f"Forecast: {_fmt(fw)} units a week for the next 4 weeks{trend}.")
        else:
            since = "never sold here" if np.isnan(r.weeks_since_sale) else f"last sold {int(r.weeks_since_sale)} weeks ago"
            why.append(f"Almost no demand expected ({fw:.2f} units a week); {since}.")
        if r.max > 0:
            why.append(f"Delivery takes about {r.lead_days:.0f} days ({mode_txt.get(r.mode, r.mode)}) and the next visit "
                       f"is in {r.review_days:.0f} days (tier {r.tier}): stock must cover {r.lead_days + r.review_days:.0f} "
                       f"days, about {_fmt(r.demand_lead_review)} units.")
            why.append(f"Safety stock of {r.safety:.0f} keeps {r.service:.0%} of these periods free of stock-outs. "
                       f"Keep {r.min:.0f} to {r.max:.0f} units; reorder at {r.reorder_point:.0f}.")
        if r.has_stock:
            note = f", counted in the week of {r.count_week:%d %b} less sales since" if pd.notna(r.count_week) else ""
            oo = f" + {r.on_order:.0f} on order" if r.on_order else ""
            why.append(f"In stock: {r.on_hand:.0f}{oo}{note}.")
        else:
            why.append("No stock count for this shop and product: levels are shown, risk is not. Upload a stock file.")
        s, key = r.status, (r.shop_id, r.product_id)
        if s == "out_of_stock":
            act = f"Out of stock: send {_units(r.replenish)} now."
        elif s == "at_risk":
            when = f", around {pd.Timestamp(r.stockout_date):%d %b}" if r.stockout_date else ""
            why.append(f"Stock-out risk {r.stockout_risk:.0%} before a delivery ordered today can arrive "
                       f"({r.lead_days:.0f} days){when}.")
            act = f"Order {_units(r.replenish)} now; ask for the fastest delivery."
        elif s == "reorder":
            act = f"At or below the reorder point: order {_units(r.replenish)}."
        elif s in ("overstock", "slow"):
            cover = "" if np.isnan(r.cover_weeks) else f" ({r.cover_weeks:.0f} weeks of sales)"
            why.append(f"Excess {r.excess:.0f} units{cover} ties up ৳{_fmt(r.excess_value)} and costs about "
                       f"৳{_fmt(r.holding_cost_month)} a month to hold ({inp.holding_pct_year:.0f}% a year).")
            if key in out_t:
                act = "Move " + ", ".join(f"{m.qty:.0f} to {names.get(m.to_shop) or 'shop ' + str(m.to_shop)} ({m.km:.0f} km)"
                                          for m in out_t[key].itertuples()) + "."
            elif s == "slow":
                act = "Stop reordering; take the stock back or move it to a shop that sells it."
            else:
                act = f"Skip orders for about {int(np.ceil(r.excess / fw))} weeks."
        elif s == "no_stock_count":
            act = f"Keep {r.min:.0f} to {_units(r.max)}." if r.max > 0 else "No stock needed."
        elif s == "not_needed":
            act = "No stock needed."
        else:
            act = f"Enough stock; top up {r.replenish:.0f} at the next visit." if r.replenish > 0 else "Enough stock."
        if key in in_t:
            act += f" {in_t[key]:.0f} of these can come from a nearby shop with too much."
        actions.append(act)
        whys.append(why)
    return actions, whys


def _assortment(it, inp, cfg) -> pd.DataFrame:
    """Add: lines similar shops carry (targets' suggested lines) with enough expected demand. Remove: slow lines."""
    ac = cfg["assortment"]
    pr = inp.products.set_index("product_id")
    sh = inp.shops.set_index("shop_id")
    carried = it[it.forecast_week >= cfg["zero_forecast_units_week"]]
    rows = []
    for sid, sugg in (sh["suggested_lines"].items() if "suggested_lines" in sh else []):
        for sg in sugg if isinstance(sugg, list) else []:
            p = sg["product_id"]
            if ((it.shop_id == sid) & (it.product_id == p) & (it["max"] > 0)).any():
                continue
            peers = carried[(carried.product_id == p) & (carried.upazila_id == sh.upazila_id.get(sid)) & (carried.shop_id != sid)]
            basis = "in the same upazila"
            if len(peers) < 2:
                peers = carried[(carried.product_id == p) & (carried.tier == sh.tier.get(sid)) & (carried.shop_id != sid)]
                basis = f"of tier {sh.tier.get(sid)}"
            if peers.empty:
                continue
            exp = float(peers.forecast_week.median())
            if exp < ac["min_expected_units_week"]:
                continue
            start = int(np.ceil(peers["max"].median()))
            rows.append(dict(shop_id=int(sid), product_id=int(p), change="add", expected_week=round(exp, 2),
                             expected_value_month=round(exp * 4.33 * float(pr.ptr.get(p) or 0)), start_qty=start,
                             why=[f"{sg['peer_carry_pct']}% of similar shops carry {pr.sku.get(p)}.",
                                  f"Shops {basis} that carry it are forecast to sell a median {_fmt(exp)} units a week.",
                                  f"Start with {start} units (their typical maximum stock)."]))
    slow = it[(it.status == "slow") | ((it.status == "not_needed") & it.weeks_since_sale.notna())]
    for r in slow.itertuples():
        since = "never sold" if np.isnan(r.weeks_since_sale) else f"no sale in the last {int(r.weeks_since_sale)} weeks"
        held = (f"{r.on_hand:.0f} units in stock worth ৳{_fmt(r.excess_value)}: move or take back."
                if r.has_stock and r.on_hand > 0 else "Nothing in stock: stop ordering it.")
        rows.append(dict(shop_id=int(r.shop_id), product_id=int(r.product_id), change="remove",
                         expected_week=round(r.forecast_week, 2), expected_value_month=0, start_qty=0,
                         why=[f"{since[0].upper() + since[1:]}; forecast {r.forecast_week:.2f} units a week.", held]))
    out = pd.DataFrame(rows, columns=["shop_id", "product_id", "change", "expected_week", "expected_value_month",
                                      "start_qty", "why"])
    out["sku"] = out.product_id.map(pr.sku)
    out["product"] = out.product_id.map(pr["name"])
    out["shop_name"] = out.shop_id.map(sh["name"]) if "name" in sh else None
    out["tag"] = inp.tag
    return out


def _shops(it, assort, sh, cfg) -> pd.DataFrame:
    ac = cfg["assortment"]
    g = it.groupby("shop_id")
    cnt = lambda *v: g.status.agg(lambda s: int(s.isin(v).sum()))  # noqa: E731
    out = pd.DataFrame({"lines": g.size(), "with_count": g.has_stock.sum(), "out_of_stock": cnt("out_of_stock"),
                        "at_risk": cnt("at_risk"), "reorder": cnt("reorder"), "overstock": cnt("overstock", "slow"),
                        "replenish_units": g.replenish.sum(), "replenish_value": g.replenish_value.sum(),
                        "excess_value": g.excess_value.sum(), "holding_cost_month": g.holding_cost_month.sum(),
                        "active_lines": g["max"].agg(lambda s: int((s > 0).sum()))})
    n_add = assort[assort.change == "add"].groupby("shop_id").size().reindex(out.index).fillna(0).astype(int)
    n_rem = assort[assort.change == "remove"].groupby("shop_id").size().reindex(out.index).fillna(0).astype(int)
    out["add_lines"], out["remove_lines"] = n_add, n_rem
    dec = np.select([(n_add > 0) & (n_rem > 0), n_add >= ac["expand_min_adds"], n_rem >= ac["reduce_min_slow"],
                     n_add > 0, n_rem > 0], ["swap", "expand", "reduce", "expand", "reduce"], "keep")
    out["assortment"] = dec
    out["assortment_why"] = [{"expand": f"Add {a} line(s) that similar shops sell well.",
                              "reduce": f"Drop {r} line(s) that no longer sell.",
                              "swap": f"Swap {r} slow line(s) for {a} line(s) that similar shops sell well.",
                              "keep": "The range fits local demand."}[d] for d, a, r in zip(dec, n_add, n_rem)]
    out = out.reset_index()
    for c in ("name", "tier", "upazila_id"):
        out[c] = out.shop_id.map(sh[c]) if c in sh else None
    return out.round(1)
