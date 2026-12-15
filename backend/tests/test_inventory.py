"""Inventory module: hand-checkable answers for the stock policy, risk, overstock, transfers and range changes."""
import numpy as np
import pandas as pd
import pytest
import yaml
from scipy.special import ndtri

from app.config import CONFIG_DIR
from engines import inventory as IV

CFG = yaml.safe_load((CONFIG_DIR / "engines.yaml").read_text())["inventory"]
WEEKS = pd.date_range("2026-12-07", periods=8, freq="W-MON")
HIST = pd.date_range("2026-08-03", periods=18, freq="W-MON")          # last sales week 2026-11-30


def series(shop, product, p50, width=0.0):
    p50 = np.broadcast_to(np.asarray(p50, float), (8,))
    return pd.DataFrame({"shop_id": shop, "product_id": product, "week_start": WEEKS, "p50": p50,
                         "p10": np.maximum(p50 - width / 2, 0), "p90": p50 + width / 2})


def sales(shop, product, qty):
    return pd.DataFrame({"shop_id": shop, "product_id": product, "week_start": HIST,
                         "qty": np.broadcast_to(np.asarray(qty, float), (len(HIST),))})


def make(series_rows, stock_rows, sales_rows, shops=None, lead_mode=None, **cfg):
    shops = shops if shops is not None else pd.DataFrame({
        "shop_id": [1, 2, 3], "name": ["Rahman Store", "Karim Traders", "Far Shop"], "tier": ["A", "A", "B"],
        "upazila_id": ["p1", "p1", "p2"], "lon": [91.85, 91.86, 92.5], "lat": [24.9, 24.9, 24.5],
        "suggested_lines": [[], [], []]})
    products = pd.DataFrame({"product_id": [10, 20, 30], "sku": ["SOAP", "CREAM", "OIL"], "name": ["Soap", "Cream", "Oil"],
                             "ptr": [100.0, 200.0, 50.0], "cogs": [80.0, None, 40.0]})
    stock = pd.DataFrame(stock_rows, columns=["shop_id", "product_id", "week_start", "qty_on_hand", "qty_on_order"])
    stock["week_start"] = pd.to_datetime(stock.week_start)
    return IV.InventoryInput(pd.concat(series_rows, ignore_index=True) if series_rows else
                             pd.DataFrame(columns=["shop_id", "product_id", "week_start", "p10", "p50", "p90"]),
                             stock, pd.concat(sales_rows, ignore_index=True) if sales_rows else
                             pd.DataFrame(columns=["shop_id", "product_id", "week_start", "qty"]),
                             products, shops, lead_mode or {"p1": "direct", "p2": "full_3pl"}, 23.5, {**CFG, **cfg})


def row(res, shop, product):
    return res.items.set_index(["shop_id", "product_id"]).loc[(shop, product)]


# ---------- arithmetic ----------
def test_cum_at_is_linear_inside_weeks_and_extends_past_the_horizon():
    W = np.array([[7.0, 14.0]])
    assert IV.cum_at(W, 3)[0] == pytest.approx(3)
    assert IV.cum_at(W, 10)[0] == pytest.approx(7 + 6)
    assert IV.cum_at(W, 21)[0] == pytest.approx(7 + 14 + 14)   # third week at the last week's rate


def test_policy_without_spread_is_plain_demand_cover():
    W = np.full((1, 8), 7.0)                                      # 1 unit a day
    p = IV.policy(W, np.zeros((1, 8)), np.array([3.0]), np.array([0.0]), np.array([7.0]), np.array([0.95]))
    assert p["safety"][0] == pytest.approx(0)
    assert p["rop"][0] == pytest.approx(3)
    assert p["max"][0] == pytest.approx(10)


def test_safety_stock_adds_weekly_and_lead_time_spread():
    W, S = np.full((1, 8), 7.0), np.full((1, 8), 2.0)
    z = ndtri(0.95)
    p = IV.policy(W, S, np.array([7.0]), np.array([0.0]), np.array([7.0]), np.array([0.95]))
    assert p["safety"][0] == pytest.approx(z * 2 * np.sqrt(2))   # two independent weeks
    q = IV.policy(W, S, np.array([7.0]), np.array([2.0]), np.array([7.0]), np.array([0.95]))
    assert q["safety"][0] == pytest.approx(z * np.sqrt(8 + (1 * 2) ** 2))   # + (daily demand x lead sd)^2


def test_risk_and_stockout_day():
    assert IV.risk(np.array([10.0]), np.array([10.0]), np.array([3.0]))[0] == pytest.approx(0.5)
    assert IV.risk(np.array([5.0]), np.array([10.0]), np.array([0.0]))[0] == 1.0
    W = np.full((3, 8), 7.0)
    d = IV.stockout_day(W, np.array([10.0, 0.0, 70.0]))
    assert d[0] == pytest.approx(10) and d[1] == 0 and d[2] == pytest.approx(70)
    assert np.isnan(IV.stockout_day(W[:1], np.array([500.0]))[0])    # beyond 26 weeks: not reported


# ---------- a whole run ----------
def test_statuses_transfers_and_reasons():
    inp = make([series(1, 10, 7), series(2, 10, 7), series(3, 10, 7, width=4), series(1, 20, 0.0)],
               [(1, 10, "2026-11-30", 0, 0), (2, 10, "2026-11-30", 200, 0), (1, 20, "2026-11-30", 6, 0)],
               [sales(1, 10, 7), sales(2, 10, 7), sales(3, 10, 7), sales(1, 20, [3] * 4 + [0] * 14)])
    r = IV.run(inp)
    out, over, slow, unknown = row(r, 1, 10), row(r, 2, 10), row(r, 1, 20), row(r, 3, 10)
    assert out.status == "out_of_stock" and out.stockout_risk == 1.0 and out.days_left == 0
    # tier A, courier lead 4 days (sd 1.2), review 7 days, 1 unit a day with no demand spread:
    # safety = ceil(z(0.98) x 1 x 1.2) = 3; reorder point = 4 + 3; max = 11 + 3
    assert (out.safety, out.reorder_point, out["max"], out.replenish) == (3, 7, 14, 14)
    assert over.status == "overstock" and over.excess == 200 - 14
    assert over.holding_cost_month == round(round(186 * 80) * 23.5 / 100 / 12)
    assert slow.status == "slow" and slow.excess == 6 and slow["max"] == 0
    assert unknown.status == "no_stock_count" and np.isnan(unknown.stockout_risk) and unknown["max"] > 0
    t = r.transfers.iloc[0]
    assert (t.from_shop, t.to_shop, t.qty) == (2, 1, 14) and t.km < 3
    assert "Rahman Store" in over.action and "from a nearby shop" in out.action
    assert any("Delivery takes about 4 days (courier from the factory)" in w for w in out.why)
    rem = r.assortment[r.assortment.change == "remove"]
    assert list(rem.product_id) == [20] and "No sale in the last" in rem.why.iloc[0][0]
    assert r.meta["totals"]["out_of_stock"] == 1 and r.meta["stock_status"] == "ok"


def test_stock_count_is_rolled_forward_with_later_sales():
    inp = make([series(1, 10, 7)], [(1, 10, "2026-11-16", 30, 5)], [sales(1, 10, 7)])
    x = row(IV.run(inp), 1, 10)
    assert x.on_hand == 30 - 14 and x.on_order == 5                 # sales of 23 and 30 Nov came after the count


def test_longer_lead_time_and_a_rising_season_raise_the_max():
    base = row(IV.run(make([series(1, 10, 7)], [], [sales(1, 10, 7)])), 1, 10)
    slow_road = row(IV.run(make([series(1, 10, 7)], [], [sales(1, 10, 7)], lead_mode={"p1": "default"},
                                lead_days={**CFG["lead_days"], "default": 9})), 1, 10)
    festival = row(IV.run(make([series(1, 10, [14] * 2 + [7] * 6)], [], [sales(1, 10, 7)])), 1, 10)
    assert slow_road["max"] > base["max"] and festival["max"] > base["max"]
    assert any("more than the last 4 weeks" in w for w in festival.why)


def test_add_lines_from_similar_shops():
    shops = pd.DataFrame({"shop_id": [1, 2, 3], "name": ["A", "B", "C"], "tier": ["A", "A", "A"],
                          "upazila_id": ["p1"] * 3, "lon": [91.85] * 3, "lat": [24.9] * 3,
                          "suggested_lines": [[{"product_id": 30, "sku": "OIL", "peer_carry_pct": 67}], [], []]})
    inp = make([series(2, 30, 3), series(3, 30, 5), series(1, 10, 7)], [], [sales(1, 10, 7)], shops=shops)
    r = IV.run(inp)
    add = r.assortment[r.assortment.change == "add"].iloc[0]
    assert (add.shop_id, add.product_id, add.expected_week) == (1, 30, 4.0)
    assert r.shops.set_index("shop_id").loc[1, "assortment"] == "expand"


def test_no_stock_file_and_no_sales_do_not_fail():
    r = IV.run(make([series(1, 10, 7)], [], []))
    assert r.meta["stock_status"] == "missing" and row(r, 1, 10).status == "no_stock_count"
    empty = IV.run(make([], [], []))
    assert empty.items.empty and empty.meta["items"] == 0
