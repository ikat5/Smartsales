"""A draft target plan for the demo districts: the B5 forecast shared out to shops.

Shared by the B6 pipeline and the API's allocation job.
"""

from pathlib import Path
from typing import Any
from uuid import UUID, uuid5

import pandas as pd

from smartsales.registry.manifest import file_hash
from smartsales.targets import allocate, ledger, salesmen

DEMO = ("Narayanganj", "Rangpur")
RECENT_MONTHS = 3
LABEL = "SYNTHETIC"


def shop_sales(root: Path, district: str) -> pd.DataFrame:
    """Mean monthly units per shop and product over the last months (SYNTHETIC)."""
    path = root / "data" / "synthetic" / f"shop_sales_{district.lower()}.parquet"
    sales = pd.read_parquet(path)
    recent = sorted(sales["month"].unique())[-RECENT_MONTHS:]
    sales = sales[sales["month"].isin(recent)]
    return (
        sales.groupby(["shop_code", "sku_id"])["sales_units"].sum() / RECENT_MONTHS
    ).reset_index(name="last")


def plan_table(root: Path) -> tuple[pd.DataFrame, str]:
    """District x product units for next month: the B5 median forecast, normal weather."""
    path = max((root / "models" / "forecast").glob("*/forecasts.parquet"))
    table = pd.read_parquet(path)
    table = table[(table["scenario"] == "normal") & (table["horizon"] == 1)]
    table = table[table["district"].isin(DEMO)]
    table = table.assign(units=table["p50"].round().astype(int))
    return table[["district", "sku_id", "product", "month", "units"]], file_hash(path)


def allocate_all(
    root: Path, plan: pd.DataFrame, shops: pd.DataFrame
) -> tuple[pd.DataFrame, list[dict[str, Any]]]:
    rows, infeasible = [], []
    for district in DEMO:
        here = shops[shops["district"] == district]
        sales = shop_sales(root, district)
        for item in plan[plan["district"] == district].itertuples():
            last = sales[sales["sku_id"] == item.sku_id].set_index("shop_code")["last"]
            table = here.assign(last=here["shop_code"].map(last).fillna(0.0))
            result, top = allocate.allocate_district(int(item.units), table)
            if result is None:
                infeasible.append(
                    {"district": district, "product": item.product, "plan": item.units,
                     "shortfall": top.shortfall}
                )  # fmt: skip
                continue
            rows.append(result.assign(district=district, sku_id=item.sku_id, month=item.month))
    return pd.concat(rows, ignore_index=True), infeasible


def demo_shops(root: Path, potential: pd.Series) -> pd.DataFrame:
    """Demo-district shops with potential (by shop code) and distributor."""
    shops = pd.read_parquet(root / "data" / "processed" / "shops.parquet").drop(columns="geometry")
    shops = shops[shops["district"].isin(DEMO)]
    return shops.assign(
        potential=shops["shop_code"].map(potential).fillna(0.0),
        distributor=shops["organizer"].fillna("unassigned"),
    )


def salesman_of(root: Path, shops: pd.DataFrame) -> pd.Series:
    """The B8 territories when they exist, else the provisional B6 grouping."""
    path = root / "data" / "beats" / "plan_territories.parquet"
    if path.exists():
        return pd.read_parquet(path, columns=["shop_code", "territory"]).set_index("shop_code")[
            "territory"
        ]
    return salesmen.provisional_salesmen(shops)


def build(
    root: Path, shops: pd.DataFrame, plan: pd.DataFrame, who: pd.Series
) -> tuple[pd.DataFrame, list[dict[str, Any]]]:
    """Shop targets with their ledger columns and salesman."""
    allocated, infeasible = allocate_all(
        root, plan, shops[["shop_code", "district", "distributor", "potential", "shop_type"]]
    )
    targets = ledger.new_ledger(allocated)
    targets["salesman"] = targets["shop_code"].map(who)
    targets = targets.assign(
        number_type="approved_target",
        plan_status="draft",
        unit="pieces",
        period_type="month",
        source_label=LABEL,
    )
    return targets, infeasible


def with_ids(targets: pd.DataFrame, plan_id: UUID) -> pd.DataFrame:
    """Stable target ids within a plan version: the same shop and product keep their id."""
    keys = targets["shop_code"].astype(str) + "|" + targets["sku_id"].astype(str)
    return targets.assign(target_id=[str(uuid5(plan_id, k)) for k in keys])


def write_plan(root: Path, plan_id: UUID, targets: pd.DataFrame) -> Path:
    folder = root / "data" / "plans" / str(plan_id)
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / "targets.parquet"
    with_ids(targets, plan_id).to_parquet(path)
    return path
