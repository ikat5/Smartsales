"""MinT reconciliation per product: district -> division -> national."""

from typing import Any

import pandas as pd
from hierarchicalforecast.core import HierarchicalReconciliation
from hierarchicalforecast.methods import MinTrace
from hierarchicalforecast.utils import aggregate

SPEC = [["country"], ["country", "division"], ["country", "division", "district"]]
COUNTRY = "Bangladesh"


def nodes(frame: pd.DataFrame, value: str) -> tuple[pd.DataFrame, pd.DataFrame, dict[str, Any]]:
    """(every node's series of `value`, summing matrix, tags) from district rows of one product."""
    bottom = frame[["division", "district", "ds"]].assign(
        country=COUNTRY, y=frame[value].to_numpy()
    )
    table, summing, tags = aggregate(bottom, SPEC)
    return table, summing, tags


def reconcile(
    hat: pd.DataFrame,  # district rows: division, district, ds, p10, p50, p90
    upper: pd.DataFrame,  # unique_id (node), ds, p50: base forecasts for division and country
    insample: pd.DataFrame,  # unique_id (node), ds, y, model: past actuals and forecasts
) -> pd.DataFrame:
    """District rows with a coherent p50; p10 and p90 move by the same amount."""
    base, summing, tags = nodes(hat, "p50")
    keys = pd.MultiIndex.from_frame(base[["unique_id", "ds"]])
    given = upper.set_index(["unique_id", "ds"])["p50"].reindex(keys).to_numpy()
    base = base.rename(columns={"y": "model"})
    base["model"] = pd.Series(given).fillna(pd.Series(base["model"].to_numpy())).to_numpy()
    out = HierarchicalReconciliation([MinTrace(method="mint_shrink", nonnegative=True)]).reconcile(
        Y_hat_df=base, S_df=summing, tags=tags, Y_df=insample
    )
    column = next(c for c in out.columns if c.startswith("model/"))
    coherent = out.set_index(["unique_id", "ds"])[column]
    names = COUNTRY + "/" + hat["division"] + "/" + hat["district"]
    p50 = coherent.reindex(pd.MultiIndex.from_arrays([names, hat["ds"]])).to_numpy().clip(min=0)
    shift = p50 - hat["p50"].to_numpy()
    return hat.assign(
        p50=p50,
        p10=(hat["p10"] + shift).clip(lower=0).clip(upper=p50),
        p90=(hat["p90"] + shift).clip(lower=p50),
    )
