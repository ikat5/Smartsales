"""Golden-dataset unit tests for the Phase 4 engines: tiny synthetic worlds with known answers, no database."""
import h3
import numpy as np
import pandas as pd
import pytest
import yaml
from scipy.sparse import csr_matrix
from scipy.spatial import cKDTree

from app.config import CONFIG_DIR
from engines import distribution as DI
from engines import forecast as F
from engines import hotspots as HS
from engines import routes as R
from engines import targets as TG
from engines.roads import Network, km_xy

CFG = yaml.safe_load((CONFIG_DIR / "engines.yaml").read_text())
LAT0, LON0 = 24.9, 91.85


# ---------- a tiny world ----------
def world(weeks=120, n_shops=20, seed=1):
    rng = np.random.default_rng(seed)
    wk = pd.date_range("2023-01-02", periods=weeks, freq="W-MON")
    cells = [h3.latlng_to_cell(LAT0 + 0.01 * (i % 5), LON0 + 0.01 * (i // 5), 8) for i in range(n_shops)]
    shops = pd.DataFrame({"shop_id": np.arange(1, n_shops + 1), "h3": cells, "shop_type": "t1", "shop_style": "s1",
                          "union_or_ward_id": ["u1" if i < n_shops // 2 else "u2" for i in range(n_shops)],
                          "lat": [h3.cell_to_latlng(c)[0] for c in cells], "lon": [h3.cell_to_latlng(c)[1] for c in cells]})
    shops["upazila_id"] = shops.union_or_ward_id.map({"u1": "p1", "u2": "p2"})
    cf = pd.DataFrame(index=pd.Index(sorted(set(cells)), name="h3"))
    for c in F.AREA:
        cf[c] = rng.random(len(cf))
    cf["haor_flag"] = 0.0
    eid = pd.to_datetime(["2023-04-22", "2024-04-11", "2025-03-31"])
    events = pd.DataFrame({"event_key": "eid_ul_fitr", "kind": "festival", "start_date": eid, "end_date": eid})
    wx = pd.DataFrame([dict(upazila_id=u, week_start=w, days=7, tmin_c=18 - 8 * np.cos(2 * np.pi * (w.day_of_year - 15) / 365),
                            tmax_c=30.0, humidity_pct=75.0, rain_mm=10.0, solar_kwh_m2=5.0)
                       for u in ("p1", "p2") for w in wk])
    products = pd.DataFrame({"product_id": [1, 2], "sku": ["A1", "B1"], "category": ["c1", "c1"], "ptr": [100.0, 50.0],
                             "cogs": [50.0, 25.0], "weight_g": [100.0, 100.0], "case_size": [48, 48],
                             "pack_type": ["bottle", "sachet"], "name": ["Alpha bottle", "Alpha sachet"],
                             "attrs": [{}, {}]})
    rows = []
    for s in shops.shop_id:
        for p in (1, 2):
            for w in wk:
                season = 1 + 0.6 * np.cos(2 * np.pi * (w.day_of_year - 15) / 365)   # winter peak
                fest = 1.8 if any(0 <= (e - w).days < 14 for e in eid) else 1.0
                q = int(rng.poisson((6 if p == 1 else 0.15) * season * fest))
                so = bool(rng.random() < 0.03)
                if so:
                    q //= 3
                if q > 0 or so:
                    rows.append(dict(shop_id=s, product_id=p, week_start=w, qty=float(q), stockout=so, promo=False,
                                     value=q * (100.0 if p == 1 else 50.0)))
    hier = pd.DataFrame({"union_or_ward_id": ["u1", "u2"], "upazila_id": ["p1", "p2"], "district_id": "d1",
                         "zone": "A", "division_id": "div"})
    return dict(sales=pd.DataFrame(rows), shops=shops, cells=cf, weather=wx, events=events, products=products, hier=hier)


def fcfg():
    c = dict(CFG["forecast"], seed=1, train_weeks=52, shap_sample_series=50)
    c["lightgbm"] = dict(c["lightgbm"], num_boost_round=60, min_data_in_leaf=20, num_threads=2)
    return c


def finput(w):
    return F.ForecastInput(w["sales"], w["products"], w["shops"], w["cells"], w["weather"], {"p1": "p1", "p2": "p2"},
                           w["events"], w["hier"], fcfg(), "simulated")


@pytest.fixture(scope="module")
def fc():
    w = world()
    return w, F.run(finput(w))


# ---------- forecast ----------
def test_forecast_shapes_and_quantile_order(fc):
    w, r = fc
    assert r.blocked is None
    n = w["sales"][["shop_id", "product_id"]].drop_duplicates().shape[0]
    assert len(r.series) == n * CFG["forecast"]["horizon_weeks"]
    assert (r.series.p10 <= r.series.p50 + 1e-6).all() and (r.series.p50 <= r.series.p90 + 1e-6).all()
    assert (r.series[["p10", "p50", "p90"]] >= 0).all().all()


def test_forecast_adds_up_the_hierarchy(fc):
    _, r = fc
    total = r.series.groupby("week_start").p50.sum()
    for level in F.LEVELS:
        a = r.agg[(r.agg.kind == "forecast") & (r.agg.level == level) & (r.agg.product_id == 0)]
        np.testing.assert_allclose(a.groupby("week_start").p50.sum().values, total.values, rtol=1e-4)


def test_forecast_beats_seasonal_naive_on_a_patterned_world(fc):
    _, r = fc
    m = r.metrics["division_product_week"]
    assert m["wape_model"] < m["wape_seasonal_naive"]


def test_forecast_drivers_are_plain_words(fc):
    _, r = fc
    assert len(r.drivers) and r.drivers.text.str.contains("%").all()


def test_croston_and_adida_recover_the_demand_rate():
    y = np.tile([0, 0, 6.0], 40)[None, :].astype(float)
    assert F.croston(y, CFG["forecast"]["croston_alphas"])[0] == pytest.approx(2.0, rel=0.1)
    assert F.adida(y, CFG["forecast"]["croston_alphas"])[0] == pytest.approx(2.0, rel=0.1)


def test_seasonal_naive_repeats_last_year():
    qty = np.arange(60, dtype=float)[None, :]
    np.testing.assert_allclose(F.seasonal_naive(qty, 60, 4, 52)[0], qty[0, 8:12])


def test_short_history_is_blocked():
    assert F.run(finput(world(weeks=4, n_shops=2))).blocked


# ---------- hotspots ----------
def hot_world():
    centre = h3.latlng_to_cell(LAT0, LON0, 8)
    idx = sorted(h3.grid_disk(centre, 8))
    rng = np.random.default_rng(3)
    cells = pd.DataFrame(index=pd.Index(idx, name="h3"))
    ll = np.array([h3.cell_to_latlng(c) for c in idx])
    cells["lat"], cells["lon"] = ll[:, 0], ll[:, 1]
    d = np.array([h3.grid_distance(centre, c) for c in idx])
    near = d <= 2
    cells["pop_total"] = np.where(near, 5000, 300)
    cells["pop_density_km2"] = cells.pop_total / 0.74
    for c in ("affluence_index", "women_share", "youth_share", "women_15_49_share", "census_students_5_29_share"):
        cells[c] = rng.random(len(cells))
    for c in ("n_pharmacy", "n_cosmetics_shop", "n_beauty_parlour", "n_hairdresser", "n_grocery", "n_supermarket",
              "n_market", "n_tea_estate", "n_industrial"):
        cells[c] = 0
    cells["n_shops_mendeley"] = np.where(near, 20, 1)
    for k in ("university", "college", "girls_hostel", "beauty_parlour", "market"):
        cells[f"dist_{k}_km"] = d * 1.0
    cells["union_or_ward_id"], cells["upazila_id"], cells["district_id"], cells["zone"] = "u1", "p1", "d1", "A"
    far = idx[int(np.argmax(d))]
    loc = pd.DataFrame({"id": [1, 2], "name": ["Alpha Bazar", "Beta Village"], "kind": ["bazar", "village"],
                        "lat": [LAT0, cells.loc[far, "lat"]], "lon": [LON0, cells.loc[far, "lon"]]})
    units = pd.DataFrame({"id": ["u1", "p1", "d1"], "level": ["union", "upazila", "district"],
                          "name": ["Union One", "Upazila One", "District One"]})
    sel = [c for c, dd in zip(idx, d) if dd <= 1]
    shops = pd.DataFrame({"shop_id": range(1, 31), "h3": [sel[i % len(sel)] for i in range(30)]})
    shops["lat"] = shops.h3.map(cells.lat) + rng.normal(0, 0.001, 30)
    shops["lon"] = shops.h3.map(cells.lon) + rng.normal(0, 0.001, 30)
    wk = pd.date_range("2026-01-05", periods=12, freq="W-MON")
    sales = pd.DataFrame([dict(shop_id=s, product_id=1, week_start=w, qty=5.0, value=500.0, stockout=False, promo=False)
                          for s in shops.shop_id for w in wk])
    wx = pd.DataFrame([dict(upazila_id="p1", week_start=w, days=7, tmin_c=12.0, tmax_c=31.0, humidity_pct=80.0)
                       for w in pd.date_range("2025-01-06", periods=60, freq="W-MON")])
    products = pd.DataFrame({"product_id": [1, 2], "sku": ["A1", "B1"], "name": ["Alpha", "Beta"],
                             "category": ["default", "default"], "pack_type": ["bottle", "bottle"], "attrs": [{}, {}]})
    profiles = yaml.safe_load((CONFIG_DIR / "hotspot_profiles.yaml").read_text())
    cfg = dict(CFG["hotspots"], seed=1, hdbscan={"min_cluster_size": 5, "max_copies": 3})
    return HS.HotspotInput(cells, wx, {"p1": "p1"}, units, loc, shops, sales, products, profiles, cfg, tag="simulated")


def test_gi_star_finds_a_planted_cluster():
    rng = np.random.default_rng(0)
    xy = rng.random((3000, 2))
    y = rng.random(3000)
    y[xy[:, 0] < 0.2] += 2
    z = HS.gi_star(y, xy, 8)
    assert z[xy[:, 0] < 0.15].mean() > 3 > z[xy[:, 0] > 0.3].mean()


def test_hotspots_named_from_input_tables_and_potential_only_without_sales():
    r = HS.run(hot_world())
    top = r.top[(r.top.product_id == 1) & (r.top.kind == "hotspot")]
    assert top.iloc[0].locality == "Alpha Bazar"          # nearest locality from the input table, not code
    assert top.iloc[0].upazila == "Upazila One"
    assert (r.cells[r.cells.product_id == 1].gi == "hot").any()
    p2 = r.top[r.top.product_id == 2]
    assert len(p2) and (~p2.has_sales).all()              # no sales: potential only, and it says so
    assert p2.reasons.map(lambda x: any("potential only" in s for s in x)).all()
    assert len(r.clusters) >= 1


def test_hotspot_weight_override_changes_potential():
    inp = hot_world()
    a = HS.run(inp).cells.potential.values
    inp.weights = {"default": {"affluence": 1.0}}
    b = HS.run(inp).cells.potential.values
    assert not np.allclose(a, b)


# ---------- distribution ----------
def costs_from_yaml():
    items = yaml.safe_load((CONFIG_DIR / "costs.yaml").read_text())["items"]
    return {i["key"]: dict(value=i.get("value"), value_min=i.get("value_min"), value_max=i.get("value_max"),
                           unit=i["unit"], tag=i["tag"], source=i["source"]) for i in items}


def places(f=1.0):
    P = DI.Place
    ps = [P("U1", "Town one", "D1", "A", 91.87, 24.89, 600, 700, 90000, 45000, 75, 13, 300, 900, 0.0, 245.0),
          P("U2", "Town two", "D1", "A", 91.70, 24.70, 300, 360, 45000, 22000, 38, 7, 150, 450, 0.0, 225.0),
          P("U3", "Haor town", "D2", "D", 91.40, 24.95, 250, 300, 40000, 20000, 30, 6, 120, 380, 0.4, 230.0)]
    return DI.scale(ps, f)


KM = np.array([[0.0, 30.0, 55.0], [30.0, 0.0, 50.0], [55.0, 50.0, 0.0]])


def dcfg(**kw):
    return dict(CFG["distribution"], **kw)


def _brute(ps, km, cfg, profile):
    """Every assignment of one way per place; open sites follow. Same cost model as the MILP."""
    import itertools
    x = DI.Ctx.make(costs_from_yaml(), cfg, profile)
    ways = DI.options(ps, km, x)
    lin = {k: DI.site_cost(k, 0, x, exact=False) for k in cfg["warehouse_kinds"]}
    best = None
    for combo in itertools.product(*ways):
        kind = {}
        if any(kind.setdefault(w["site"], w["mode"]) != w["mode"] for w in combo if w["site"] is not None):
            continue
        sq = {}
        for w in combo:
            if w["site"] is not None:
                sq[w["site"]] = sq.get(w["site"], 0) + w["sqft"]
        m = sum(w["monthly"] for w in combo) + sum(
            lin[kind[j]]["fixed"] + lin[kind[j]]["per_sqft"] * max(0, s - lin[kind[j]]["min_sqft"]) for j, s in sq.items())
        best = m if best is None or m < best else best
    return best


@pytest.mark.parametrize("f", [0.2, 1.0, 20.0])
def test_milp_matches_brute_force(f):
    cfg = dcfg(capacity_units_day={})
    ps = places(f)
    plan = DI.solve(ps, KM, DI.Ctx.make(costs_from_yaml(), cfg, {}), {})
    assert plan.status == "optimal" and plan.monthly == pytest.approx(_brute(ps, KM, cfg, {}), rel=1e-6)


def test_zero_capex_budget_rules_out_building():
    plan, _, sr, _, tot, _ = DI.evaluate(places(20), KM, costs_from_yaml(), dcfg(), {"capex_budget_bdt": 0})
    assert tot["capex_bdt"] == 0 and "own_warehouse" not in plan.sites.values()


def test_budget_too_low_is_reported_not_hidden():
    plan, *_ = DI.evaluate(places(), KM, costs_from_yaml(), dcfg(), {"monthly_budget_bdt": 1})
    assert plan.status.startswith("fallback")


def test_no_warehouse_beyond_the_last_mile_radius():
    far = KM * 10
    plan, *_ = DI.evaluate(places(20), far, costs_from_yaml(), dcfg(), {})
    assert all(plan.site.get(p.id) in (None, p.id) for p in places())


def test_every_place_is_priced_and_lines_add_up():
    r = DI.run(places(5), KM, costs_from_yaml(), dcfg(sensitivity_points=3), {}, "simulated")
    assert len(r.places) == 3 and r.places.monthly_bdt.gt(0).all()
    assert set(r.lines.tag) <= {"real", "estimated", "simulated", "quote_needed", "benchmark"}
    per_place = r.lines[~r.lines.place_id.str.startswith("site:")].groupby("place_id").monthly_bdt.sum()
    assert per_place.round().sub(r.places.set_index("place_id").monthly_bdt).abs().max() <= 1
    if r.places.quote_needed.any():
        assert r.banner


def test_dcf_verdict_flips_at_the_break_even_rent():
    costs = costs_from_yaml()
    base = DI.dcf(1500, DI.Ctx.make(costs, dcfg(), {}))
    be = base["break_even_rent_bdt_sqft_month"]
    for factor, verdict in ((0.5, "rent"), (2.0, "own")):
        c = dict(costs)
        c["warehouse.rented_godown.rent_per_sqft_month"] = dict(costs["warehouse.rented_godown.rent_per_sqft_month"],
                                                                value=be * factor)
        assert DI.dcf(1500, DI.Ctx.make(c, dcfg(), {}))["verdict"] == verdict


# ---------- targets ----------
def test_water_fill_is_exact_and_bounded():
    rng = np.random.default_rng(0)
    w, rec = rng.random(50) + 0.1, rng.random(50) * 10 + 1
    lo, hi = 0.9 * rec, 1.35 * rec
    for total in (lo.sum() * 1.01, rec.sum(), hi.sum() * 0.99):
        x, st = TG.water_fill(total, w, lo, hi)
        assert st == "ok" and x.sum() == pytest.approx(total, rel=1e-6)
        assert (x >= lo - 1e-9).all() and (x <= hi + 1e-9).all()
    assert TG.water_fill(lo.sum() / 2, w, lo, hi)[1] == "floor"
    assert TG.water_fill(hi.sum() * 2, w, lo, hi)[1] == "cap"


def test_eb_shrinks_short_histories_more():
    m = np.array([10.0, 10.0, 2.0, 2.0, 6.0, 6.0])
    th = TG.eb_shrink(m, np.full(6, 4.0), np.array([1, 50, 1, 50, 10, 10]), np.zeros(6))
    mu = m.mean()
    assert abs(th[0] - mu) < abs(th[1] - mu) and abs(th[2] - mu) < abs(th[3] - mu)


def test_headcount_formula():
    sh = pd.DataFrame({"tier": ["A"] * 64 + ["B"] * 52 + ["C"] * 10, "union_or_ward_id": "u1"})
    hier = pd.DataFrame({"union_or_ward_id": ["u1"], "upazila_id": "p1", "district_id": "d1", "zone": "A",
                         "division_id": "div"}).set_index("union_or_ward_id")
    c = CFG["targets"]
    hc, heads = TG.headcount(sh, hier, c)
    fte = (c["visits_per_month"]["A"] * 64 + c["visits_per_month"]["B"] * 52) / (c["days_per_month"] * c["calls_per_day"]["A"])
    assert hc[hc.level == "union_or_ward"].fte.iloc[0] == pytest.approx(round(fte, 2))
    assert heads["A"] == int(np.ceil(fte))
    assert hc[hc.level == "zone"].supervisors.iloc[0] == np.ceil(heads["A"] / c["supervisor_span"])


def test_territories_balance_and_never_cross_a_river():
    rng = np.random.default_rng(2)
    n = 24
    at = pd.DataFrame({"work": rng.uniform(800, 1200, n), "visits": rng.integers(40, 60, n),
                       "x": np.r_[rng.random(12), rng.random(12) + 5]})
    T = np.abs(at.x.values[:, None] - at.x.values[None, :]) * 30
    side = at.x.values > 3
    T[side[:, None] != side[None, :]] = np.inf          # a river with no road between the two halves
    cfg = dict(CFG["targets"], territory=dict(CFG["targets"]["territory"], time_limit_s=10))
    centre, status, info = TG._pmedian(at, T, 4, cfg, 26)
    assert centre is not None, status
    for c in set(centre):
        assert len(set(side[centre == c])) == 1          # no territory spans both banks
    load = pd.Series(at.work.values + 2 * T[np.arange(n), centre] * at.visits.values / 26).groupby(centre).sum()
    assert (np.abs(load / load.mean() - 1) <= info["tolerance"] + 1e-6).all()


# ---------- routes ----------
def test_vrptw_orders_a_line_and_drops_lowest_value_when_short():
    pos = np.arange(6, dtype=float)
    T = np.abs(pos[:, None] - pos[None, :]) * 10
    cfg = dict(CFG["routes"], shift_minutes=480, time_limit_s=1)
    order, _ = R.solve_day(T, np.r_[0, [1000] * 5], cfg, 12)
    assert order in ([1, 2, 3, 4, 5], [5, 4, 3, 2, 1])
    order, _ = R.solve_day(T, np.r_[0, 5000, 4000, 10, 3000, 20], dict(cfg, shift_minutes=90), 12)
    assert order and 3 not in order and 5 not in order


def test_nearest_neighbour_baseline_is_greedy():
    pos = np.array([0, 5, 1, 2], float)
    assert R.nearest_neighbour(np.abs(pos[:, None] - pos[None, :])) == [2, 3, 1]


def test_beat_plan_visits_a_weekly_and_b_fortnightly():
    sh = pd.DataFrame({"shop_id": range(1, 13), "tier": ["A"] * 6 + ["B"] * 6, "territory_id": "T1",
                       "lat": LAT0 + np.linspace(-0.05, 0.05, 12), "lon": LON0 + np.linspace(0.05, -0.05, 12)})
    terr = pd.DataFrame({"territory_id": ["T1"], "base_lat": [LAT0], "base_lon": [LON0]})
    cfg = dict(CFG["routes"], weeks=2)
    b = R.beat_plan(sh, terr, cfg)
    per = b.groupby("shop_id").size()
    assert (per[per.index <= 6] == 2).all() and (per[per.index > 6] == 1).all()
    assert b.day.between(1, cfg["days_per_week"]).all()


# ---------- roads ----------
def test_network_times_and_unreachable():
    lon = np.array([LON0, LON0 + 0.01, LON0 + 0.02, LON0 + 0.5])
    lat = np.full(4, LAT0)
    m = csr_matrix((np.full(4, 5.0), (np.array([0, 1, 1, 2]), np.array([1, 0, 2, 1]))), shape=(4, 4))
    net = Network("test", m, np.arange(4), cKDTree(km_xy(lon, lat)), 10.0)
    t = net.times(lon, lat)
    assert t[0, 2] == pytest.approx(10.0, abs=0.01) and np.isinf(t[0, 3])
