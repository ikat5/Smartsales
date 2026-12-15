"""Phase 2 validation plots: zero share, seasonality, Eid peaks, pack mix."""
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import pandas as pd  # noqa: E402

EVENT_STYLE = {"eid_ul_fitr": ("tab:red", "Eid-ul-Fitr"), "eid_ul_adha": ("tab:orange", "Eid-ul-Adha"),
               "durga_puja_bijoya_dashami": ("tab:purple", "Durga Puja")}


def make_plots(res, events: pd.DataFrame, out_dir: Path, products: list[dict]) -> dict:
    out_dir.mkdir(exist_ok=True)
    sales, truth = res.sales, res.truth
    cat = {p["sku"]: p["category"] for p in products}
    weeks = pd.DatetimeIndex(pd.to_datetime(truth["trend"].week_start))
    W = len(weeks)
    files, stats = {}, {}

    # 1. Zero-week share per carried series, by tier.
    series = truth["series"][truth["series"].carried]
    nz = sales[sales.qty > 0].groupby(["shop_id", "sku"]).size()
    series = series.assign(zero_share=1 - series.set_index(["shop_id", "sku"]).index.map(nz).fillna(0).values / W)
    fig, ax = plt.subplots(figsize=(8, 4.5))
    for t in ("A", "B", "C"):
        ax.hist(series[series.tier == t].zero_share, bins=40, range=(0, 1), alpha=0.6, label=f"Tier {t}")
    ax.set(title="Share of zero-sales weeks per shop x SKU (simulated)", xlabel="zero-week share",
           ylabel="series")
    ax.legend()
    files["zero_share"] = _save(fig, out_dir / "phase2_zero_share.png")
    stats["zero_share_median_by_tier"] = series.groupby("tier").zero_share.median().round(3).to_dict()

    # 2. Seasonality: weekly units by category with festival markers.
    s = sales.assign(category=sales.sku.map(cat), week_start=pd.to_datetime(sales.week_start))
    wk = s.groupby(["week_start", "category"]).qty.sum().unstack(fill_value=0).reindex(weeks, fill_value=0)
    fig, ax = plt.subplots(figsize=(12, 5))
    wk.plot(ax=ax, lw=1.2)
    for key, (col, lab) in EVENT_STYLE.items():
        for i, d in enumerate(events[events.event_key == key].start_date):
            if weeks[0] <= pd.Timestamp(d) <= weeks[-1]:
                ax.axvline(pd.Timestamp(d), color=col, ls="--", lw=0.8, label=lab if i == 0 else None)
    ax.set(title="Weekly units sold by category, Sylhet Division (simulated)", ylabel="units / week")
    ax.legend(fontsize=8, ncol=3)
    files["seasonality"] = _save(fig, out_dir / "phase2_seasonality.png")

    # 3. Eid-ul-Fitr peaks: units by week offset to the Eid week, relative to each category's mean.
    eids = [pd.Timestamp(d) for d in events[events.event_key == "eid_ul_fitr"].start_date]
    rows = []
    for e in eids:
        e_week = e - pd.Timedelta(days=e.weekday())
        for off in range(-8, 5):
            w_ = e_week + pd.Timedelta(weeks=off)
            if w_ in wk.index:
                rows.append({"offset": off, **(wk.loc[w_] / wk.mean()).to_dict()})
    peak = pd.DataFrame(rows).groupby("offset").mean()
    fig, ax = plt.subplots(figsize=(8, 4.5))
    peak.plot(ax=ax, marker="o")
    ax.axvline(0, color="tab:red", ls="--", lw=0.8)
    ax.axhline(1, color="grey", lw=0.6)
    ax.set(title="Units around Eid-ul-Fitr (week 0 = Eid week), relative to category mean",
           xlabel="weeks from Eid", ylabel="index (1 = average week)")
    files["eid_peaks"] = _save(fig, out_dir / "phase2_eid_peaks.png")
    stats["eid_peak_index_weeks_-2_to_-1"] = peak.loc[[-2, -1]].mean().round(3).to_dict()
    stats["eid_post_index_weeks_1_to_2"] = peak.loc[[1, 2]].mean().round(3).to_dict()

    # 4. Pack mix: sachet share of shampoo units by area affluence quintile.
    drv = truth["area_drivers"][["shop_id", "affluence", "rural", "worker"]]
    sh = sales[sales.sku.isin(["SHS-12", "SHB-180"])].merge(drv, on="shop_id")
    if not sh.empty:
        sh["quintile"] = pd.qcut(sh.affluence.rank(method="first"), 5, labels=[1, 2, 3, 4, 5])
        mix = sh.pivot_table(index="quintile", columns="sku", values="qty", aggfunc="sum", observed=False)
        share = mix["SHS-12"] / mix.sum(axis=1)
        fig, ax = plt.subplots(figsize=(6, 4))
        share.plot.bar(ax=ax, color="tab:green")
        ax.set(title="Sachet share of shampoo units by affluence quintile", xlabel="affluence quintile (1 = poorest)",
               ylabel="sachet share")
        files["pack_mix"] = _save(fig, out_dir / "phase2_pack_mix.png")
        stats["sachet_share_by_affluence_quintile"] = share.round(3).to_dict()
    return {"files": files, "stats": stats}


def _save(fig, path: Path) -> str:
    fig.tight_layout()
    fig.savefig(path, dpi=110)
    plt.close(fig)
    return path.name
