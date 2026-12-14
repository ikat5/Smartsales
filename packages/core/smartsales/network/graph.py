"""The network: factory, candidate hubs, end distributor lanes and upazila demand.

Distances are straight line x a circuity factor, labelled ESTIMATE: no road router is installed, so
river crossings (the Padma Bridge route to the southwest) are not modelled.
"""

from typing import cast

import numpy as np
import pandas as pd

DISTANCE_LABEL = "ESTIMATE"
FACTORY = (23.7639, 90.4006)  # Tejgaon, ASSUMPTION
HUBS = {  # candidate hubs: divisional towns plus Bogura, ASSUMPTION
    "Chattogram": (22.3569, 91.7832),
    "Rajshahi": (24.3745, 88.6042),
    "Khulna": (22.8456, 89.5403),
    "Barishal": (22.7010, 90.3535),
    "Sylhet": (24.8949, 91.8687),
    "Rangpur": (25.7439, 89.2752),
    "Mymensingh": (24.7471, 90.4203),
    "Bogura": (24.8481, 89.3730),
}
QUANTILE_SPAN = 2.5631  # standard deviations between P10 and P90 of a normal
DEMAND = ["mean", "sd", "kg", "m3", "value", "shelf_days"]


def km_between(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """Great-circle km between every row of a and of b (columns: latitude, longitude)."""
    a, b = np.radians(a)[:, None, :], np.radians(b)[None, :, :]
    half = (b - a) / 2
    h = (
        np.sin(half[..., 0]) ** 2
        + np.cos(a[..., 0]) * np.cos(b[..., 0]) * np.sin(half[..., 1]) ** 2
    )
    return cast(np.ndarray, 2 * 6371 * np.arcsin(np.sqrt(h)))


def district_demand(forecast: pd.DataFrame, products: pd.DataFrame) -> pd.DataFrame:
    """One month of district x product P10/P50/P90 pieces -> cartons, kg, m3 and BDT per district.

    Product spreads are added up, as if they move together (cautious).
    """
    table = forecast.merge(
        products[
            ["sku_id", "units_per_carton", "carton_weight_kg", "carton_volume_m3", "price_bdt",
             "shelf_life_months"]
        ],
        on="sku_id",
        how="left",
        validate="many_to_one",
    )  # fmt: skip
    if table["units_per_carton"].isna().any():
        raise ValueError("forecast has a product with no pack data")
    cartons = table["p50"] / table["units_per_carton"]
    table = table.assign(
        mean=cartons,
        sd=(table["p90"] - table["p10"]) / QUANTILE_SPAN / table["units_per_carton"],
        kg=cartons * table["carton_weight_kg"],
        m3=cartons * table["carton_volume_m3"],
        value=table["p50"] * table["price_bdt"],
        shelf_days=cartons * table["shelf_life_months"] * 30,
    )
    out = table.groupby("district", as_index=False)[DEMAND].sum()
    out["shelf_days"] = out["shelf_days"] / out["mean"]
    return out


def lanes(
    demand: pd.DataFrame, upazilas: pd.DataFrame, distributors: pd.DataFrame
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """(one row per distributor lane, one row per upazila with its lane).

    upazilas: district, upazila, latitude, longitude, population. District demand is split by
    population and each upazila goes to its nearest distributor.
    """
    missing = set(demand["district"]) - set(upazilas["district"])
    if missing:
        raise ValueError(f"no upazilas for districts: {sorted(missing)}")
    nodes = upazilas.merge(demand, on="district", validate="many_to_one")
    share = nodes["population"] / nodes.groupby("district")["population"].transform("sum")
    for column in ("mean", "sd", "kg", "m3", "value"):
        nodes[column] = nodes[column] * share
    # A distributor with no location cannot serve as a lane (the report names them).
    distributors = distributors.dropna(subset=["latitude", "longitude"])
    places = distributors[["latitude", "longitude"]].to_numpy(float)
    nearest = km_between(nodes[["latitude", "longitude"]].to_numpy(float), places).argmin(axis=1)
    nodes["organizer"] = distributors["organizer"].to_numpy()[nearest]
    nodes["shelf_days"] = nodes["shelf_days"] * nodes["mean"]
    out = nodes.groupby("organizer", as_index=False)[DEMAND].sum()
    out["shelf_days"] = out["shelf_days"] / out["mean"]
    out = out.merge(distributors[["organizer", "latitude", "longitude"]], on="organizer")
    return out, nodes[["district", "upazila", "organizer", "mean"]]
