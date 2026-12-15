"""Demand forecast engine (spec 6.1): weekly, shop x product, 8-week horizon, P10/P50/P90, plain-word drivers.

Pure module: DataFrames in, `ForecastResult` out; no DB access (engines/run.py loads inputs and stores outputs).
- Stockout weeks are censored: their demand is unknown (NaN), never zero. Weeks before a series' first row are NaN.
- Routing: series selling in >= 15% of observed weeks -> one global LightGBM (Tweedie, recursive 1-step);
  sparser series -> Croston (optimised alpha) or ADIDA, whichever wins the sparse backtest.
- Weather features are the upazila's week-of-year climatology (future weather is unknown; actual weather in
  training would leak). Calendar features come from calendar_events (dates, not names, drive them).
- Intervals: split-conformal from the 8-week backtest residuals (series level by size bucket; aggregate levels by
  the actual/forecast ratio at that level). They are calibrated on that window, not tested on a second one.
- Explanations: LightGBM SHAP values (`pred_contrib`), grouped and written as "Eid-ul-Fitr in 3 weeks +25%".
- Validation: last 8 weeks held out; WAPE vs SeasonalNaive(52) and MovingAverage(8), reported as measured.
The optional two-stage (buy yes/no x how many) model is not built.
"""
from __future__ import annotations

import warnings
from dataclasses import dataclass, field

import lightgbm as lgb
import numpy as np
import pandas as pd

FESTIVALS = {"eid_ul_fitr": "Eid-ul-Fitr", "eid_ul_adha": "Eid-ul-Adha",
             "durga_puja_bijoya_dashami": "Durga Puja", "pohela_boishakh": "Pohela Boishakh"}
WINDOWS = {"ramadan_run_up": "Ramadan shopping run-up", "winter_wedding": "Winter wedding season",
           "winter_dry_skin": "Dry winter skin season", "summer_heat": "Summer heat season",
           "monsoon_flood": "Monsoon", "haor_boro_harvest": "Haor boro harvest",
           "university_exams_1": "University exams", "university_exams_2": "University exams",
           "university_vacation_winter": "University winter vacation"}
WEATHER = {"wx_tmin": "Night temperature", "wx_tmax": "Day temperature", "wx_rh": "Humidity",
           "wx_rain": "Rain", "wx_solar": "Sunshine"}
AREA = ["affluence_index", "women_share", "youth_share", "dist_university_km", "haor_flag"]
CATEGORICAL = ["product_idx", "category_idx", "shop_type_idx"]


@dataclass
class ForecastInput:
    sales: pd.DataFrame        # shop_id, product_id, week_start, qty, stockout, promo
    products: pd.DataFrame     # product_id, sku, category, ptr, attrs
    shops: pd.DataFrame        # shop_id, union_or_ward_id, upazila_id, h3, shop_type
    cells: pd.DataFrame        # index h3; AREA columns
    weather: pd.DataFrame      # upazila_id, week_start, days, tmin_c, tmax_c, humidity_pct, rain_mm, solar_kwh_m2
    weather_map: dict          # shop upazila -> weather upazila
    events: pd.DataFrame       # event_key, start_date, end_date
    hierarchy: pd.DataFrame    # union_or_ward_id, upazila_id, district_id, zone, division_id
    cfg: dict
    tag: str = "estimated"


@dataclass
class ForecastResult:
    series: pd.DataFrame       # shop_id, product_id, week_start, p10, p50, p90, model
    agg: pd.DataFrame          # kind, level, unit_id, product_id (0 = all), week_start, p10, p50, p90, value_p50
    drivers: pd.DataFrame      # level, unit_id, product_id, rank, driver, effect_pct, text
    metrics: dict
    backtest: pd.DataFrame     # division x product x week: actual, forecast, seasonal_naive, moving_average
    blocked: str | None = None
    backtest_series: pd.DataFrame | None = None   # shop x product x week: actual (NaN = censored), forecast
    meta: dict = field(default_factory=dict)


def wape(y, f) -> float | None:
    y, f = np.asarray(y, float), np.asarray(f, float)
    m = ~np.isnan(y) & ~np.isnan(f)
    d = np.abs(y[m]).sum()
    return None if d == 0 else round(float(np.abs(y[m] - f[m]).sum() / d), 4)


# ---------- panel ----------
def _panel(inp: ForecastInput):
    s = inp.sales
    weeks = pd.date_range(s.week_start.min(), s.week_start.max(), freq="W-MON")
    keys = s[["shop_id", "product_id"]].drop_duplicates().sort_values(["product_id", "shop_id"]).reset_index(drop=True)
    sidx = pd.Series(np.arange(len(keys)), index=pd.MultiIndex.from_frame(keys))
    si = sidx.loc[pd.MultiIndex.from_frame(s[["shop_id", "product_id"]])].values
    wi = ((s.week_start - weeks[0]).dt.days // 7).values
    S, W = len(keys), len(weeks)
    qty = np.zeros((S, W), np.float32)
    qty[si, wi] = s.qty.values
    y = qty.copy()
    y[si[s.stockout.values], wi[s.stockout.values]] = np.nan
    promo = np.zeros((S, W), bool)
    promo[si, wi] = s.promo.values
    first = np.full(S, W)
    np.minimum.at(first, si, wi)
    y[np.arange(W)[None, :] < first[:, None]] = np.nan
    return keys, weeks, qty, y, promo, first


def _calendar(weeks: pd.DatetimeIndex, events: pd.DataFrame) -> pd.DataFrame:
    out = pd.DataFrame(index=weeks)
    ev = events.assign(start_date=pd.to_datetime(events.start_date), end_date=pd.to_datetime(events.end_date))
    for key in FESTIVALS:
        d = np.sort(ev.loc[ev.event_key == key, "start_date"].values)
        if not len(d):
            out[f"to_{key}"], out[f"since_{key}"] = 12.0, 4.0
            continue
        w = weeks.values
        nxt = np.searchsorted(d, w)  # first event on/after week start
        to = np.where(nxt < len(d), (d[np.minimum(nxt, len(d) - 1)] - w) / np.timedelta64(7, "D"), 12)
        prv = nxt - 1
        since = np.where(prv >= 0, (w - d[np.maximum(prv, 0)]) / np.timedelta64(7, "D"), 4)
        out[f"to_{key}"] = np.clip(to, 0, 12).astype(float)
        out[f"since_{key}"] = np.clip(since, 0, 4).astype(float)
    for key in WINDOWS:
        e = ev[ev.event_key == key]
        frac = np.zeros(len(weeks))
        for st, en in zip(e.start_date, e.end_date):
            lo = np.maximum(weeks, st)
            hi = np.minimum(weeks + pd.Timedelta(days=6), en)
            frac += np.clip(((hi - lo).days + 1) / 7, 0, 1)
        out[f"win_{key}"] = np.minimum(frac, 1.0)
    woy = weeks.isocalendar().week.values.astype(float)
    out["woy_sin"], out["woy_cos"] = np.sin(2 * np.pi * woy / 52.18), np.cos(2 * np.pi * woy / 52.18)
    return out


def _climatology(weeks: pd.DatetimeIndex, weather: pd.DataFrame, ups: list[str]) -> dict[str, np.ndarray]:
    """Week-of-year normal per weather upazila: dict feature -> (U x W)."""
    w = weather[weather.days == 7].copy()
    w["woy"] = pd.to_datetime(w.week_start).dt.isocalendar().week.clip(upper=52).astype(int)
    cols = {"wx_tmin": "tmin_c", "wx_tmax": "tmax_c", "wx_rh": "humidity_pct", "wx_rain": "rain_mm",
            "wx_solar": "solar_kwh_m2"}
    clim = w.groupby(["upazila_id", "woy"])[list(cols.values())].mean()
    woy = np.minimum(weeks.isocalendar().week.values.astype(int), 52)
    out = {}
    for f, c in cols.items():
        tab = clim[c].unstack("woy").reindex(index=ups, columns=range(1, 53))
        tab = tab.T.interpolate(limit_direction="both").T.fillna(clim[c].mean())
        out[f] = tab.values[:, woy - 1].astype(np.float32)
    return out


@dataclass
class _Ctx:
    keys: pd.DataFrame
    weeks: pd.DatetimeIndex   # history + horizon
    static: pd.DataFrame      # per series
    cal: pd.DataFrame         # per week
    clim: dict
    wx_idx: np.ndarray        # series -> weather upazila row
    promo: np.ndarray         # S x (W + H)
    cfg: dict


def _context(inp: ForecastInput, keys, weeks_all, promo_all) -> _Ctx:
    shops = inp.shops.set_index("shop_id")
    prod = inp.products.set_index("product_id")
    st = pd.DataFrame(index=keys.index)
    sh = shops.loc[keys.shop_id.values]
    cells = inp.cells.reindex(sh.h3.values)
    for c in AREA:
        col = cells[c].astype(float) if c in cells else pd.Series(np.nan, index=cells.index)
        st[c] = col.fillna(inp.cells[c].median() if c in inp.cells else 0.0).values
    st["product_idx"] = pd.Categorical(keys.product_id).codes
    st["category_idx"] = pd.Categorical(prod.loc[keys.product_id.values, "category"].fillna("none").values).codes
    st["shop_type_idx"] = pd.Categorical(sh.shop_type.fillna("none").values).codes
    st["price"] = prod.loc[keys.product_id.values, "ptr"].astype(float).fillna(0).values
    st["haor_flag"] = st["haor_flag"].astype(float)
    ups = sorted(set(inp.weather_map.values()))
    wmap = sh.upazila_id.map(inp.weather_map).fillna(ups[0]).values
    wx_idx = pd.Series(range(len(ups)), index=ups).loc[wmap].values
    return _Ctx(keys, weeks_all, st, _calendar(weeks_all, inp.events), _climatology(weeks_all, inp.weather, ups),
                wx_idx, promo_all, inp.cfg)


def _features(ctx: _Ctx, y: np.ndarray, t: int, rows: np.ndarray) -> pd.DataFrame:
    """Features for target week t of the given series rows, using y[:, :t] only (plus known future calendar)."""
    cfg = ctx.cfg
    f = {}
    yr = y[rows]
    warnings.filterwarnings("ignore", "Mean of empty slice", RuntimeWarning)
    for lag in cfg["lags"]:
        f[f"lag_{lag}"] = yr[:, t - lag] if t - lag >= 0 else np.full(len(rows), np.nan, np.float32)
    for k in cfg["rolling"]:
        win = yr[:, max(0, t - k):t]
        with np.errstate(invalid="ignore"):
            f[f"mean_{k}"] = np.nanmean(win, axis=1) if win.shape[1] else np.nan
            f[f"nz_{k}"] = np.nanmean(win > 0, axis=1) if win.shape[1] else np.nan
    f["obs_13"] = (~np.isnan(yr[:, max(0, t - 13):t])).sum(axis=1)
    df = pd.DataFrame(f)
    for c in ctx.static.columns:
        df[c] = ctx.static[c].values[rows]
    for c in ctx.cal.columns:
        df[c] = ctx.cal[c].values[t]
    for c, arr in ctx.clim.items():
        df[c] = arr[ctx.wx_idx[rows], t]
    df["promo"] = ctx.promo[rows, t].astype(np.float32)
    df["monsoon_haor"] = df["haor_flag"] * df["win_monsoon_flood"]
    return df


def _train_rows(ctx: _Ctx, y: np.ndarray, cutoff: int, rows: np.ndarray, first: np.ndarray):
    cfg = ctx.cfg
    lo = max(max(cfg["lags"]), cutoff - cfg["train_weeks"])
    X, Y = [], []
    for t in range(lo, cutoff):
        r = rows[(~np.isnan(y[rows, t])) & (first[rows] + max(cfg["lags"]) <= t)]
        if len(r):
            X.append(_features(ctx, y, t, r))
            Y.append(y[r, t])
    return pd.concat(X, ignore_index=True), np.concatenate(Y)


def _fit(X, Y, cfg) -> lgb.Booster:
    p = dict(cfg["lightgbm"])
    rounds = p.pop("num_boost_round")
    p["seed"] = cfg.get("seed", 42)
    p["deterministic"] = True
    ds = lgb.Dataset(X, Y, categorical_feature=CATEGORICAL, free_raw_data=True)
    return lgb.train(p, ds, num_boost_round=rounds)


def _recursive(model, ctx: _Ctx, y_hist: np.ndarray, rows: np.ndarray, cutoff: int, H: int):
    """Forecast weeks cutoff..cutoff+H-1 one step at a time, feeding predictions back as lags."""
    y = np.concatenate([y_hist[:, :cutoff], np.full((len(y_hist), H), np.nan, np.float32)], axis=1)
    out = np.zeros((len(rows), H), np.float32)
    feats = []
    for h in range(H):
        X = _features(ctx, y, cutoff + h, rows)
        p = model.predict(X)
        out[:, h] = p
        y[rows, cutoff + h] = p
        feats.append(X)
    return out, feats


# ---------- sparse models (vectorised over series) ----------
def croston(y: np.ndarray, alphas) -> np.ndarray:
    """Croston with the alpha (shared by size and interval) that minimises in-sample 1-step MSE; NaN = no observation."""
    S, W = y.shape
    best, best_err = np.zeros(S), np.full(S, np.inf)
    for a in alphas:
        z = np.full(S, np.nan); p = np.full(S, np.nan); q = np.ones(S)
        err, n = np.zeros(S), np.zeros(S)
        for t in range(W):
            v = y[:, t]
            obs = ~np.isnan(v)
            f = np.where(np.isnan(z), np.nan, z / p)
            m = obs & ~np.isnan(f)
            err[m] += (v[m] - f[m]) ** 2; n[m] += 1
            pos = obs & (v > 0)
            init = pos & np.isnan(z)
            z[init], p[init] = v[init], q[init]
            upd = pos & ~init
            z[upd] += a * (v[upd] - z[upd]); p[upd] += a * (q[upd] - p[upd])
            q = np.where(pos, 1, q + obs)
        fc = np.nan_to_num(z / p)
        mse = np.where(n > 0, err / np.maximum(n, 1), np.inf)
        better = mse < best_err
        best[better], best_err[better] = fc[better], mse[better]
        best[np.isinf(best_err)] = fc[np.isinf(best_err)]
    return best


def adida(y: np.ndarray, alphas) -> np.ndarray:
    """ADIDA: sum into buckets of the mean inter-demand interval, SES (optimised alpha), divide back to weeks."""
    S, W = y.shape
    pos = np.nansum(y > 0, axis=1)
    obs = (~np.isnan(y)).sum(axis=1)
    k = np.clip(np.round(obs / np.maximum(pos, 1)), 1, W // 2).astype(int)
    out = np.zeros(S)
    for kk in np.unique(k):
        r = np.flatnonzero(k == kk)
        nb = W // kk
        if nb < 2:
            out[r] = np.nanmean(y[r], axis=1)
            continue
        blk = y[r][:, W - nb * kk:].reshape(len(r), nb, kk)
        cnt = (~np.isnan(blk)).sum(axis=2)
        b = np.where(cnt > 0, np.nansum(blk, axis=2) * kk / np.maximum(cnt, 1), np.nan)
        best, best_err = np.zeros(len(r)), np.full(len(r), np.inf)
        for a in alphas:
            lvl = np.full(len(r), np.nan); err = np.zeros(len(r)); n = np.zeros(len(r))
            for t in range(nb):
                v = b[:, t]
                o = ~np.isnan(v)
                m = o & ~np.isnan(lvl)
                err[m] += (v[m] - lvl[m]) ** 2; n[m] += 1
                lvl = np.where(o, np.where(np.isnan(lvl), v, lvl + a * (v - lvl)), lvl)
            mse = np.where(n > 0, err / np.maximum(n, 1), np.inf)
            better = mse <= best_err
            best[better], best_err[better] = np.nan_to_num(lvl[better]) / kk, mse[better]
        out[r] = best
    return out


def seasonal_naive(qty: np.ndarray, cutoff: int, H: int, period: int) -> np.ndarray:
    idx = np.arange(cutoff, cutoff + H) - period
    return np.where(idx[None, :] >= 0, qty[:, np.maximum(idx, 0)], 0.0)


def moving_average(y: np.ndarray, cutoff: int, H: int, k: int = 8) -> np.ndarray:
    with np.errstate(invalid="ignore"):
        m = np.nan_to_num(np.nanmean(y[:, max(0, cutoff - k):cutoff], axis=1))
    return np.repeat(m[:, None], H, axis=1)


# ---------- conformal intervals ----------
def _conformal(pred_bt, actual, pred, q, buckets):
    """Series-level interval: residual quantiles of the backtest, per bucket of predicted size."""
    m = ~np.isnan(actual)
    pb, res = pred_bt[m], (actual - pred_bt)[m]
    edges = np.unique(np.quantile(pb, np.linspace(0, 1, buckets + 1)[1:-1])) if len(pb) else np.array([])
    lo, hi = np.zeros_like(pred), np.zeros_like(pred)
    bb = np.digitize(pb, edges)
    bp = np.digitize(pred, edges)
    for b in range(len(edges) + 1):
        r = res[bb == b]
        ql, qh = (np.quantile(r, q) if len(r) else (0.0, 0.0))
        lo[bp == b], hi[bp == b] = ql, qh
    return np.maximum(0, pred + lo), np.maximum(pred, pred + hi)


# ---------- driver text ----------
def _groups(cols: list[str]) -> dict[str, str]:
    g = {}
    for c in cols:
        if c.startswith(("lag_", "mean_", "nz_", "obs_")):
            g[c] = "history"
        elif c.startswith(("to_", "since_")):
            g[c] = "fest:" + c.split("_", 1)[1]
        elif c.startswith("win_"):
            g[c] = "win:" + c[4:]
        elif c in WEATHER:
            g[c] = "wx:" + c
        elif c in ("woy_sin", "woy_cos"):
            g[c] = "season_curve"
        elif c in AREA or c == "monsoon_haor":
            g[c] = "area" if c != "monsoon_haor" else "win:monsoon_flood"
        else:
            g[c] = {"promo": "promo", "price": "price"}.get(c, "mix")
    return g


def _label(group: str, to_weeks: float | None) -> str:
    if group.startswith("fest:"):
        name = FESTIVALS[group[5:]]
        if to_weeks is not None and to_weeks < 0.5:
            return f"{name} this week"
        if to_weeks is not None and to_weeks < 26:
            return f"{name} in {int(round(to_weeks))} weeks"
        return f"{name} (recently passed)"
    if group.startswith("win:"):
        return WINDOWS.get(group[4:], group[4:])
    if group.startswith("wx:"):
        return WEATHER[group[3:]]
    return {"season_curve": "Time of year", "area": "Area profile (income, women, youth, students)",
            "promo": "No promotion planned", "price": "Price", "history": "Recent sales level", "mix": "Product and shop mix"}[group]


# ---------- main ----------
def run(inp: ForecastInput) -> ForecastResult:
    cfg = inp.cfg
    H, B = cfg["horizon_weeks"], cfg["backtest_weeks"]
    keys, weeks, qty, y, promo, first = _panel(inp)
    S, W = y.shape
    if W < cfg["min_history_weeks"]:
        return ForecastResult(*(pd.DataFrame(),) * 3, {}, pd.DataFrame(),
                              blocked=f"Only {W} weeks of sales; at least {cfg['min_history_weeks']} are needed.")
    weeks_all = pd.date_range(weeks[0], periods=W + H, freq="W-MON")
    promo_all = np.concatenate([promo, np.zeros((S, H), bool)], axis=1)  # future promotions unknown: none assumed
    ctx = _context(inp, keys, weeks_all, promo_all)

    obs = ~np.isnan(y)
    share = np.where(obs.sum(1) > 0, (np.nan_to_num(y) > 0).sum(1) / np.maximum(obs.sum(1), 1), 0)
    dense = share >= cfg["dense_route_min_share"]
    rows_d, rows_s = np.flatnonzero(dense), np.flatnonzero(~dense)
    bt = B if W - B >= max(cfg["lags"]) + 13 else 0

    # Backtest: hold out the last B weeks.
    res = {}
    if bt:
        cut = W - bt
        pred_bt = np.zeros((S, bt), np.float32)
        if len(rows_d):
            X, Y = _train_rows(ctx, y, cut, rows_d, first)
            m_bt = _fit(X, Y, cfg)
            pred_bt[rows_d], _ = _recursive(m_bt, ctx, y, rows_d, cut, bt)
        sparse_fc = {}
        if len(rows_s):
            sparse_fc = {"croston": croston(y[rows_s, :cut], cfg["croston_alphas"]),
                         "adida": adida(y[rows_s, :cut], cfg["croston_alphas"])}
            sw = {k: wape(y[rows_s, cut:], np.repeat(v[:, None], bt, 1)) for k, v in sparse_fc.items()}
            sparse_model = min(sw, key=lambda k: sw[k] if sw[k] is not None else np.inf)
            pred_bt[rows_s] = sparse_fc[sparse_model][:, None]
        else:
            sw, sparse_model = {}, "croston"
        act = y[:, cut:]
        sn = seasonal_naive(qty, cut, bt, cfg["seasonal_period"])
        ma = moving_average(y, cut, bt)
        res = dict(cut=cut, pred=pred_bt, act=act, sn=sn, ma=ma, sparse_wape=sw)
    else:
        sparse_model = "croston"

    # Final fit on all weeks, forecast H weeks.
    pred = np.zeros((S, H), np.float32)
    contrib = None
    if len(rows_d):
        X, Y = _train_rows(ctx, y, W, rows_d, first)
        model = _fit(X, Y, cfg)
        pred[rows_d], feats = _recursive(model, ctx, y, rows_d, W, H)
        # TreeSHAP is costly: explain a seeded sample of series at the first, middle and last forecast week.
        rng = np.random.default_rng(cfg.get("seed", 42))
        samp = np.sort(rng.choice(len(rows_d), min(cfg["shap_sample_series"], len(rows_d)), replace=False))
        contrib = {h: feats[h].iloc[samp] for h in sorted({0, H // 2, H - 1})}
        contrib = {h: model.predict(X, pred_contrib=True) for h, X in contrib.items()}
        feat_cols = list(feats[0].columns)
    if len(rows_s):
        fn = croston if sparse_model == "croston" else adida
        pred[rows_s] = fn(y[rows_s], cfg["croston_alphas"])[:, None]

    # Intervals.
    q = cfg["interval_quantiles"]
    p10, p90 = pred.copy(), pred.copy()
    if bt:
        for rows in (rows_d, rows_s):
            if len(rows):
                p10[rows], p90[rows] = _conformal(res["pred"][rows], res["act"][rows], pred[rows], q,
                                                  cfg["interval_buckets"])
    model_name = np.where(dense, "lightgbm", sparse_model)

    fweeks = weeks_all[W:]
    series = pd.DataFrame({
        "shop_id": np.repeat(keys.shop_id.values, H), "product_id": np.repeat(keys.product_id.values, H),
        "week_start": np.tile(fweeks, S), "p10": p10.ravel(), "p50": pred.ravel(), "p90": p90.ravel(),
        "model": np.repeat(model_name, H)})
    series, cold = _cold_start(series, inp.products)

    hier = inp.hierarchy.set_index("union_or_ward_id")
    shop_unit = inp.shops.set_index("shop_id").union_or_ward_id
    price = inp.products.set_index("product_id").ptr.astype(float)
    agg, ratios = _aggregate(series, keys, weeks, y, res, hier, shop_unit, price, q, H)
    ev = inp.events.assign(start_date=pd.to_datetime(inp.events.start_date))
    to = {k: ((ev.start_date[(ev.event_key == k) & (ev.start_date >= fweeks[0])].min() - fweeks[0]).days / 7)
          for k in FESTIVALS}  # weeks from the first forecast week (NaN: none ahead)
    drivers = _drivers(contrib, feat_cols, keys, rows_d[samp], pred, hier, shop_unit, to) if contrib is not None \
        else pd.DataFrame()

    metrics = _metrics(res, keys, hier, shop_unit, dense, sparse_model) if bt else {"backtest": "not enough history"}
    metrics.update(n_series=int(S), dense_series=int(dense.sum()), sparse_series=int((~dense).sum()),
                   history_weeks=int(W), first_week=str(weeks[0].date()), last_week=str(weeks[-1].date()),
                   horizon=[str(fweeks[0].date()), str(fweeks[-1].date())], cold_start_products=cold,
                   aggregate_interval_ratios=ratios, interval_method="split-conformal on the backtest window",
                   future_promotions="none assumed")
    backtest = _backtest_table(res, keys, weeks) if bt else pd.DataFrame()
    bts = None
    if bt:
        bw = weeks[res["cut"]:]
        bts = pd.DataFrame({"shop_id": np.repeat(keys.shop_id.values, bt),
                            "product_id": np.repeat(keys.product_id.values, bt), "week_start": np.tile(bw, S),
                            "actual": res["act"].ravel(), "forecast": res["pred"].ravel()})
    return ForecastResult(series, agg, drivers, metrics, backtest, backtest_series=bts,
                          meta={"tag": inp.tag, "weeks": [str(w.date()) for w in fweeks]})


def _cold_start(series: pd.DataFrame, products: pd.DataFrame):
    """Products without sales borrow the closest product with sales (same category first)."""
    have = set(series.product_id.unique())
    out, cold = [series], []
    prods = products.set_index("product_id")
    donors = prods[prods.index.isin(have)]
    for pid, p in prods[~prods.index.isin(have)].iterrows():
        if donors.empty:
            break
        same = donors[donors.category == p.category]
        pool = same if len(same) else donors
        donor = (pool.ptr.astype(float) - float(p.ptr or 0)).abs().idxmin()
        d = series[series.product_id == donor].copy()
        want = (p["attrs"] or {}).get("expected_units_per_week")
        scale = 1.0
        if want:
            scale = float(want) / max(d.groupby("week_start").p50.sum().mean(), 1e-9)
        for c in ("p10", "p50", "p90"):
            d[c] *= scale
        d["product_id"], d["model"] = pid, "cold_start"
        out.append(d)
        cold.append({"product_id": int(pid), "borrowed_from": int(donor), "scale": round(scale, 3)})
    return pd.concat(out, ignore_index=True), cold


LEVELS = ["union_or_ward", "upazila", "district", "zone", "division"]


def _level_ids(hier, unit_ids) -> dict[str, np.ndarray]:
    h = hier.reindex(unit_ids)
    return {"union_or_ward": np.asarray(unit_ids), "upazila": h.upazila_id.values, "district": h.district_id.values,
            "zone": h.zone.values, "division": h.division_id.values}


def _aggregate(series, keys, weeks, y, res, hier, shop_unit, price, q, H):
    """Sum P50 up the hierarchy; aggregate intervals from backtest actual/forecast ratios at each level."""
    unit = shop_unit.reindex(series.shop_id.values).values
    lv = _level_ids(hier, unit)
    rows, ratios = [], {}
    if res:
        kunit = shop_unit.reindex(keys.shop_id.values).values
        klv = _level_ids(hier, kunit)
        m = ~np.isnan(res["act"])
        a = np.where(m, res["act"], 0)
        f = np.where(m, res["pred"], 0)
    for level in LEVELS:
        for by_product in (True, False):
            g = pd.DataFrame({"unit_id": lv[level], "product_id": series.product_id.values if by_product else 0,
                              "week_start": series.week_start.values, "p50": series.p50.values,
                              "value_p50": series.p50.values * price.reindex(series.product_id.values).values})
            g = g.groupby(["unit_id", "product_id", "week_start"], as_index=False).sum()
            lo, hi = 1.0, 1.0
            if res:
                key = pd.DataFrame({"u": np.repeat(klv[level], a.shape[1]),
                                    "p": np.repeat(keys.product_id.values if by_product else np.zeros(len(keys), int), a.shape[1]),
                                    "w": np.tile(np.arange(a.shape[1]), len(a)), "a": a.ravel(), "f": f.ravel()})
                t = key.groupby(["u", "p", "w"])[["a", "f"]].sum()
                t = t[t.f > 0]
                r = (t.a / t.f).values
                if len(r):
                    lo, hi = (float(x) for x in np.quantile(r, q))
                    hi = max(hi, 1.0)
                    lo = min(lo, 1.0)
            ratios[f"{level}{'' if by_product else ':all'}"] = [round(lo, 3), round(hi, 3)]
            g["p10"], g["p90"] = g.p50 * lo, g.p50 * hi
            g["level"], g["kind"] = level, "forecast"
            rows.append(g)
    # Recent actuals for charts (last 26 weeks, sold units incl. censored weeks as recorded).
    hist_w = weeks[-26:]
    act = np.nan_to_num(y[:, -26:])
    kunit = shop_unit.reindex(keys.shop_id.values).values
    klv = _level_ids(hier, kunit)
    for level in LEVELS:
        for by_product in (True, False):
            g = pd.DataFrame({"unit_id": np.repeat(klv[level], len(hist_w)),
                              "product_id": np.repeat(keys.product_id.values if by_product else np.zeros(len(keys), int),
                                                  len(hist_w)),
                              "week_start": np.tile(hist_w, len(keys)), "p50": act.ravel()})
            g["value_p50"] = g.p50 * price.reindex(np.repeat(keys.product_id.values, len(hist_w))).values
            g = g.groupby(["unit_id", "product_id", "week_start"], as_index=False).sum()
            g["p10"], g["p90"], g["level"], g["kind"] = np.nan, np.nan, level, "actual"
            rows.append(g)
    agg = pd.concat(rows, ignore_index=True)
    return agg[["kind", "level", "unit_id", "product_id", "week_start", "p10", "p50", "p90", "value_p50"]], ratios


def _drivers(contrib, cols, keys, rows_d, pred, hier, shop_unit, to):
    """Prediction-weighted SHAP per group, by (district | division) x product, over the sampled horizon weeks."""
    groups = _groups(cols)
    names = sorted(set(groups.values()))
    gidx = np.array([names.index(groups[c]) for c in cols])
    C = np.zeros((len(rows_d), len(names)))
    wsum = np.zeros(len(rows_d))
    for h, c in contrib.items():
        w = pred[rows_d, h]
        G = np.zeros((len(rows_d), len(names)))
        np.add.at(G.T, gidx, c[:, :-1].T)
        C += G * w[:, None]
        wsum += w
    unit = shop_unit.reindex(keys.shop_id.values[rows_d]).values
    lv = _level_ids(hier, unit)
    out = []
    for level in ("district", "division"):
        df = pd.DataFrame(C, columns=names)
        df["w"], df["unit_id"], df["product_id"] = wsum, lv[level], keys.product_id.values[rows_d]
        for prod_all in (False, True):
            d = df.assign(product_id=0) if prod_all else df
            g = d.groupby(["unit_id", "product_id"]).sum()
            eff = g[names].div(g.w.replace(0, np.nan), axis=0)
            for (u, p), r in eff.iterrows():
                r = r.drop("history", errors="ignore").drop("mix", errors="ignore")
                top = r.abs().sort_values(ascending=False).index[:4]
                for rank, grp in enumerate(top, 1):
                    pct = float(np.expm1(r[grp]) * 100)
                    if abs(pct) < 0.5:
                        continue
                    tw = to.get(grp[5:]) if grp.startswith("fest:") else None
                    lab = _label(grp, None if tw is None or np.isnan(tw) else tw)
                    out.append(dict(level=level, unit_id=u, product_id=int(p), rank=rank, driver=grp,
                                    effect_pct=round(pct, 1), text=f"{lab} {pct:+.0f}%"))
    return pd.DataFrame(out)


def _metrics(res, keys, hier, shop_unit, dense, sparse_model) -> dict:
    act, pred, sn, ma = res["act"], res["pred"], res["sn"], res["ma"]
    m = ~np.isnan(act)
    kunit = shop_unit.reindex(keys.shop_id.values).values
    up = hier.reindex(kunit).upazila_id.values

    def at_level(arr, ids):
        df = pd.DataFrame({"u": np.repeat(ids, arr.shape[1]), "p": np.repeat(keys.product_id.values, arr.shape[1]),
                           "w": np.tile(np.arange(arr.shape[1]), len(arr)), "v": np.where(m, arr, 0).ravel()})
        return df.groupby(["u", "p", "w"]).v.sum().values

    out = {"backtest_weeks": int(act.shape[1]), "window_start_index": int(res["cut"]),
           "sparse_model": sparse_model, "sparse_candidates_wape": res["sparse_wape"]}
    for name, ids in (("series", None), ("upazila_product_week", up), ("division_product_week", np.zeros(len(up)))):
        if ids is None:
            a, f, s_, m_ = act, pred, sn, ma
        else:
            a, f, s_, m_ = (at_level(x, ids) for x in (act, pred, sn, ma))
        w_model, w_sn, w_ma = wape(a, f), wape(a, s_), wape(a, m_)
        out[name] = {"wape_model": w_model, "wape_seasonal_naive": w_sn, "wape_moving_average_8": w_ma,
                     "beats_seasonal_naive": bool(w_model is not None and w_sn is not None and w_model < w_sn)}
    for grp, rows in (("dense_lightgbm", dense), ("sparse", ~dense)):
        if rows.any():
            out[f"series_{grp}"] = {"wape_model": wape(act[rows], pred[rows]),
                                    "wape_seasonal_naive": wape(act[rows], sn[rows]),
                                    "wape_moving_average_8": wape(act[rows], ma[rows])}
    out["by_horizon_series"] = [wape(act[:, h], pred[:, h]) for h in range(act.shape[1])]
    return out


def _backtest_table(res, keys, weeks) -> pd.DataFrame:
    act = res["act"]
    m = ~np.isnan(act)
    bw = weeks[res["cut"]:]
    rows = []
    for name, arr in (("actual", act), ("forecast", res["pred"]), ("seasonal_naive", res["sn"]),
                      ("moving_average", res["ma"])):
        df = pd.DataFrame(np.where(m, arr, 0), columns=bw).assign(product_id=keys.product_id.values)
        rows.append(df.groupby("product_id").sum().stack().rename(name))
    out = pd.concat(rows, axis=1).reset_index().rename(columns={"level_1": "week_start"})
    return out
