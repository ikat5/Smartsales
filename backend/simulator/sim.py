"""Bangladesh-standard weekly sales simulator (pure: no DB, no files).

expected = k_p * base(shop_type, tier) * area(shop cell, product) * weather(upazila, week, product)
           * festival(week, product) * monsoon_access(shop, week) * promo(district, product, week) * trend(week, product)

Demand per shop x product x week: purchase occurs with a tier-dependent probability, then quantity is
1 + negative binomial, so the mean equals `expected`. 3-5% of series-weeks are stockouts: only part of the demand
is sold and the row is flagged (censored). All randomness comes from one numpy Generator seeded from config, drawn in a
fixed order, so the same seed and inputs give identical output.
"""
from dataclasses import dataclass, field
from datetime import timedelta

import numpy as np
import pandas as pd

DRIVERS = ("affluence", "women", "student", "rural", "worker")
WEATHER = ("cold", "heat", "humidity")


@dataclass
class SimInputs:
    shops: pd.DataFrame      # shop_id, h3, upazila_id, district_id, shop_type, importance (candidate universe)
    cells: pd.DataFrame      # index h3: affluence_index, women_share, youth_share, dist_university_km,
                             # dist_college_km, pop_density_km2, n_tea_estate, n_industrial, haor_flag
    weather: pd.DataFrame    # upazila_id, week_start, tmin_c, tmax_c, humidity_pct (weekly means)
    events: pd.DataFrame     # event_key, start_date, end_date (calendar_events)
    weeks: pd.DatetimeIndex  # Mondays
    weather_upazila: dict = field(default_factory=dict)  # shop upazila -> upazila with weather (e.g. SCC)


@dataclass
class SimResult:
    sales: pd.DataFrame      # shop_id, sku, week_start, qty, stockout_flag, promo_flag, true_expected, true_demand
    truth: dict              # name -> DataFrame of true drivers
    summary: dict


def _z(x) -> np.ndarray:
    x = np.asarray(x, dtype=float)
    sd = x.std()
    return (x - x.mean()) / sd if sd > 0 else np.zeros_like(x)


def area_drivers(cells: pd.DataFrame) -> pd.DataFrame:
    """Standardised area drivers per cell (computed over the cells given)."""
    student = (_z(cells.youth_share) + _z(-np.log1p(cells.dist_university_km))
               + _z(-np.log1p(cells.dist_college_km))) / 3
    worker = ((cells.n_tea_estate > 0) | (cells.n_industrial > 0)).astype(float)
    return pd.DataFrame({"affluence": _z(cells.affluence_index), "women": _z(cells.women_share),
                         "student": _z(student), "rural": _z(-np.log1p(cells.pop_density_km2)),
                         "worker": _z(worker)}, index=cells.index)


def festival_intensity(events: pd.DataFrame, weeks: pd.DatetimeIndex, fcfg: dict) -> pd.DataFrame:
    """Weekly mean of daily festival intensity per event group (weeks x groups)."""
    days = pd.date_range(weeks[0], weeks[-1] + timedelta(days=6), freq="D")
    week_of_day = np.repeat(np.arange(len(weeks)), 7)
    out = {}
    for key, windows in fcfg.items():
        daily = np.zeros(len(days))
        ev = events[events.event_key == key]
        for w in windows:
            for e in ev.itertuples():
                if w.get("season"):
                    lo, hi = pd.Timestamp(e.start_date), pd.Timestamp(e.end_date)
                else:
                    d0 = pd.Timestamp(e.start_date)
                    lo, hi = d0 + timedelta(days=w["from"]), d0 + timedelta(days=w["to"])
                daily[(days >= lo) & (days <= hi)] += w["intensity"]
        out[key] = np.bincount(week_of_day, weights=daily, minlength=len(weeks)) / 7
    return pd.DataFrame(out, index=weeks)


def simulate(inp: SimInputs, cfg: dict, products: list[dict]) -> SimResult:
    rng = np.random.default_rng(cfg["seed"])
    tcfg = cfg["tiers"]
    weeks = inp.weeks
    W, P = len(weeks), len(products)
    skus = [p["sku"] for p in products]
    sens = pd.DataFrame([p["sensitivity"] for p in products], index=skus).fillna(0.0)

    # 1. Latent tier for every candidate shop, then the brand's coverage.
    uni = inp.shops.sort_values("shop_id").reset_index(drop=True)
    probs = tcfg["prob_by_importance"]
    pa = uni.importance.map(lambda i: probs.get(i, probs["default"])["A"]).values
    pb = uni.importance.map(lambda i: probs.get(i, probs["default"])["B"]).values
    u = rng.random(len(uni))
    uni["tier"] = np.where(u < pa, "A", np.where(u < pa + pb, "B", "C"))
    n_cov = min(cfg["coverage_shops"], len(uni))
    w = uni.tier.map(tcfg["coverage_weight"]).values.astype(float)
    idx = np.sort(rng.choice(len(uni), size=n_cov, replace=False, p=w / w.sum()))
    shops = uni.iloc[idx].reset_index(drop=True)
    S = len(shops)

    # 2. Shop potential and assortment.
    stm = cfg["shop_type_multiplier"]
    potential = (shops.tier.map(tcfg["base"]).values * rng.lognormal(0, cfg["shop_potential_sigma"], S)
                 * shops.shop_type.map(lambda t: stm.get(t, stm["default"])).values)
    reach = np.array([p["reach"] for p in products])
    carried = rng.random((S, P)) < shops.tier.map(tcfg["carry_prob"]).values[:, None] * reach[None, :]

    # 3. Area multiplier (z-scores over the covered shops' cells).
    drv = area_drivers(inp.cells.loc[shops.h3.values].reset_index(drop=True))
    acfg = cfg["area"]
    area = np.clip(np.exp(acfg["gamma"] * drv[list(DRIVERS)].values @ sens[list(DRIVERS)].values.T), *acfg["clip"])

    # 4. Weather effect per (upazila, week, product).
    wcfg = cfg["weather"]
    wx = inp.weather[inp.weather.week_start.isin(weeks)].copy()
    wx["cold"] = np.maximum(0, (wcfg["cold"]["ref_tmin_c"] - wx.tmin_c) / wcfg["cold"]["scale_c"])
    wx["heat"] = np.maximum(0, (wx.tmax_c - wcfg["heat"]["ref_tmax_c"]) / wcfg["heat"]["scale_c"])
    wx["humidity"] = np.maximum(0, (wx.humidity_pct - wcfg["humidity"]["ref_pct"]) / wcfg["humidity"]["scale_pct"])
    beta = np.array([wcfg[k]["beta"] for k in WEATHER])
    eff = np.clip(np.exp((wx[list(WEATHER)].values * beta) @ sens[list(WEATHER)].values.T), *wcfg["clip"])
    ups = sorted(set(wx.upazila_id))
    up_idx = {u_: i for i, u_ in enumerate(ups)}
    wk_idx = pd.Series(np.arange(W), index=weeks)
    wcube = np.ones((len(ups), W, P))
    wcube[wx.upazila_id.map(up_idx).values, wk_idx[wx.week_start].values] = eff
    weff = pd.DataFrame(eff, columns=skus).assign(upazila_id=wx.upazila_id.values,
                                                  week_start=pd.to_datetime(wx.week_start.values).date)
    shop_up = shops.upazila_id.map(lambda x: inp.weather_upazila.get(x, x)).map(up_idx)
    if shop_up.isna().any():
        raise ValueError("some shops have no weather upazila")
    shop_up = shop_up.astype(int).values

    # 5. Festival lift, 6. monsoon access, 7. trend.
    fint = festival_intensity(inp.events, weeks, cfg["festival"])
    fest = 1 + fint.values.sum(axis=1)[:, None] * sens["festival"].values[None, :]          # W x P
    mcfg = cfg["monsoon_access"]
    haor = inp.cells.loc[shops.h3.values, "haor_flag"].values.astype(bool)
    in_monsoon = np.isin(weeks.month, mcfg["months"])
    monsoon = np.where(haor[:, None] & in_monsoon[None, :], mcfg["multiplier"], 1.0)        # S x W
    growth = np.array([p["annual_growth"] for p in products])
    trend = (1 + growth[None, :]) ** (np.arange(W)[:, None] / 52.0)                         # W x P

    # 8. Promotions per (district, product).
    pc = cfg["promo"]
    districts = sorted(shops.district_id.unique())
    promo = np.zeros((len(districts), W, P), dtype=bool)
    n_promo = rng.poisson(pc["per_year_per_district_product"] * W / 52.0, size=(len(districts), P))
    for di in range(len(districts)):
        for pi in range(P):
            for s0 in rng.integers(0, max(1, W - pc["weeks"]), size=n_promo[di, pi]):
                promo[di, s0:s0 + pc["weeks"], pi] = True
    shop_d = shops.district_id.map({d: i for i, d in enumerate(districts)}).values
    promo_sw = promo[shop_d]                                                                 # S x W x P

    # 9. Expected demand, scaled so the division averages scale_units_per_day.
    mu = (potential[:, None, None] * area[:, None, :] * wcube[shop_up] * fest[None, :, :]
          * monsoon[:, :, None] * np.where(promo_sw, pc["lift"], 1.0) * trend[None, :, :])
    mu *= carried[:, None, :]
    share = np.array([p["volume_share"] for p in products])
    target = share / share.sum() * cfg["scale_units_per_day"] * 7 * W
    k = target / mu.sum(axis=(0, 1))
    mu *= k[None, None, :]

    # 10. Purchase occurrence and quantity (mean of the result equals mu).
    pmax = shops.tier.map(tcfg["max_purchase_prob"]).values[:, None, None]
    q = shops.tier.map(tcfg["typical_order"]).values[:, None, None]
    p_buy = pmax * (1 - np.exp(-mu / q))
    buy = rng.random(mu.shape) < p_buy
    cond_mean = np.divide(mu, p_buy, out=np.ones_like(mu), where=p_buy > 0)
    extra = np.maximum(cond_mean - 1, 1e-9)
    r = cfg["nb_dispersion"]
    qty = np.where(buy, 1 + rng.negative_binomial(r, r / (r + extra)), 0)

    # 11. Stockouts (censored): sell part of the demand, flag the week.
    sc = cfg["stockout"]
    rate = rng.uniform(sc["rate_min"], sc["rate_max"], S)
    out_ = (rng.random(mu.shape) < rate[:, None, None]) & carried[:, None, :]
    sold = np.where(out_, np.floor(qty * rng.uniform(0, sc["sold_fraction_max"], mu.shape)), qty).astype(np.int64)

    keep = carried[:, None, :] & ((sold > 0) | out_)
    si, wi, pi = np.nonzero(keep)
    sales = pd.DataFrame({
        "shop_id": shops.shop_id.values[si], "sku": np.array(skus)[pi], "week_start": weeks[wi].date,
        "qty": sold[si, wi, pi], "stockout_flag": out_[si, wi, pi], "promo_flag": promo_sw[si, wi, pi],
        "true_expected": mu[si, wi, pi].round(4), "true_demand": qty[si, wi, pi],
    })

    car3 = np.broadcast_to(carried[:, None, :], mu.shape)
    zero_share = 1 - ((sold > 0) & car3).sum(axis=1)[carried] / W
    truth = {
        "series": pd.DataFrame({"shop_id": np.repeat(shops.shop_id.values, P), "sku": np.tile(skus, S),
                                "tier": np.repeat(shops.tier.values, P), "potential": np.repeat(potential, P),
                                "area_mult": area.ravel(), "carried": carried.ravel(),
                                "stockout_rate": np.repeat(rate, P)}),
        "shops": shops[["shop_id", "tier", "h3", "upazila_id", "district_id"]].assign(haor=haor),
        "weather_effect": weff,
        "festival": pd.DataFrame(fest, index=weeks.date, columns=skus).rename_axis("week_start").reset_index(),
        "festival_intensity": fint.set_axis(weeks.date).rename_axis("week_start").reset_index(),
        "trend": pd.DataFrame(trend, index=weeks.date, columns=skus).rename_axis("week_start").reset_index(),
        "promo": pd.DataFrame([(districts[d], skus[p_], weeks[w_].date()) for d, w_, p_ in zip(*np.nonzero(promo))],
                              columns=["district_id", "sku", "week_start"]),
        "scale": pd.DataFrame({"sku": skus, "k": k, "target_units": target}),
        "area_drivers": drv.assign(shop_id=shops.shop_id.values),
    }
    summary = {
        "weeks": W, "first_week": str(weeks[0].date()), "last_week": str(weeks[-1].date()),
        "covered_shops": S, "carried_series": int(carried.sum()), "rows": len(sales),
        "tier_counts": {t: int(n) for t, n in shops.tier.value_counts().items()},
        "expected_units_per_day": round(float(mu.sum() / (7 * W)), 1),
        "demand_units_per_day": round(float(qty[car3].sum() / (7 * W)), 1),
        "sold_units_per_day": round(float(sold[car3].sum() / (7 * W)), 1),
        "zero_week_share_median": round(float(np.median(zero_share)), 4),
        "series_selling_in_15pct_of_weeks": round(float((zero_share <= 0.85).mean()), 4),
        "stockout_share_series_weeks": round(float(out_.sum() / (carried.sum() * W)), 4),
        "promo_share_series_weeks": round(float((promo_sw & car3).sum() / (carried.sum() * W)), 4),
    }
    return SimResult(sales=sales, truth=truth, summary=summary)


def checksum(sales: pd.DataFrame) -> str:
    cols = ["shop_id", "sku", "week_start", "qty", "stockout_flag", "promo_flag"]
    s = sales[cols].sort_values(cols[:3]).reset_index(drop=True)
    return "%016x" % (int(pd.util.hash_pandas_object(s, index=False).sum()) & (2**64 - 1))
