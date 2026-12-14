"""Monthly distribution cost of a routing: each lane goes factory -> distributor or via a hub.

Demand may be a (runs, lanes) array, so the Monte Carlo uses the same formulas.
Margins and freight are distribution costs; the product's own cost is not included.
"""

from dataclasses import dataclass
from typing import cast

import numpy as np
import pandas as pd

from smartsales.network.graph import FACTORY, HUBS, km_between

COMPONENTS = [
    "primary_freight", "secondary_freight", "hub_handling", "hub_fixed", "middle_margin",
    "end_margin", "holding", "expiry", "working_capital",
]  # fmt: skip
TRUCKS = ("7t", "16t")
Params = dict[str, float]


@dataclass(frozen=True)
class Network:
    """Fixed geography and demand; lanes come from graph.lanes."""

    organizers: list[str]
    mean: np.ndarray  # cartons per month
    sd: np.ndarray
    kg: np.ndarray  # per carton
    m3: np.ndarray  # per carton
    value: np.ndarray  # BDT per carton
    shelf_days: np.ndarray
    hub_names: list[str]
    direct_km: np.ndarray  # factory -> lane
    inbound_km: np.ndarray  # factory -> hub
    outbound_km: np.ndarray  # lane x hub

    @staticmethod
    def build(
        lanes: pd.DataFrame, params: Params, hubs: dict[str, tuple[float, float]] = HUBS
    ) -> "Network":
        circuity = params["circuity_factor"]
        factory = np.array([FACTORY])
        where = lanes[["latitude", "longitude"]].to_numpy(float)
        points = np.array(list(hubs.values()), dtype=float).reshape(-1, 2)
        mean = lanes["mean"].to_numpy(float)
        return Network(
            organizers=list(lanes["organizer"]),
            mean=mean,
            sd=lanes["sd"].to_numpy(float),
            kg=lanes["kg"].to_numpy(float) / mean,
            m3=lanes["m3"].to_numpy(float) / mean,
            value=lanes["value"].to_numpy(float) / mean,
            shelf_days=lanes["shelf_days"].to_numpy(float),
            hub_names=list(hubs),
            direct_km=km_between(factory, where)[0] * circuity,
            inbound_km=km_between(factory, points)[0] * circuity,
            outbound_km=km_between(where, points) * circuity,
        )


def per_km(params: Params, truck: str) -> float:
    """BDT per loaded truck-km: the tariff per tonne-km at its reference load."""
    tonne_km = (
        params[f"freight_tariff_{truck}"]
        * params["exchange_rate"]
        * params["freight_inflation_factor"]
    )
    return tonne_km * params[f"truck_capacity_{truck}"] * params["tariff_reference_fill"]


def trips_needed(
    cartons: np.ndarray, kg: np.ndarray, m3: np.ndarray, params: Params, truck: str, least: float
) -> np.ndarray:
    """Whole trips per month, limited by weight or by volume, never fewer than `least`."""
    fill = params["truck_fill"]
    by_weight = cartons * kg / (params[f"truck_capacity_{truck}"] * 1000 * fill)
    by_volume = cartons * m3 / (params[f"truck_volume_{truck}"] * fill)
    return cast(np.ndarray, np.maximum(np.ceil(np.maximum(by_weight, by_volume) - 1e-9), least))


def empty_factor(params: Params) -> float:
    """Empty km per loaded km."""
    share = params["empty_trip_share"]
    return share / (1 - share)


def travel_days(km: np.ndarray, params: Params) -> np.ndarray:
    return km / params["truck_speed"] / params["driving_hours_per_day"]


def evaluate(
    net: Network, route: np.ndarray, params: Params, demand: np.ndarray | None = None
) -> dict[str, np.ndarray]:
    """route[i] = hub index, or -1 for direct. Every value has the lanes as its last axis.

    Stock policy (safety stock, lead time) is set from the planned demand; `demand` only changes
    what is shipped, sold and left over.
    """
    route = np.asarray(route)
    via = route >= 0
    d = np.broadcast_to(net.mean, net.mean.shape) if demand is None else demand
    lanes = np.arange(len(route))
    z, correlation = params["service_level_z"], params["demand_correlation"]
    holding = params["holding_cost_rate"] / 12
    empty = empty_factor(params)
    least = params["min_deliveries_per_month"]

    leg_km = np.where(via, net.outbound_km[lanes, np.maximum(route, 0)], net.direct_km)
    # The last leg: whole trips in whichever truck is cheaper (hubs deliver with 7 t).
    options = {t: trips_needed(d, net.kg, net.m3, params, t, least) for t in TRUCKS}
    cost16, cost7 = options["16t"] * per_km(params, "16t"), options["7t"] * per_km(params, "7t")
    big = (cost16 < cost7) & ~via
    trips = np.where(big, options["16t"], options["7t"])
    freight = np.where(big, cost16, cost7) * leg_km * (1 + empty)
    loaded_km = trips * leg_km

    lead = params["lead_time_per_leg"] + travel_days(leg_km, params)
    safety = z * net.sd * np.sqrt(lead / 30)
    stock = d / trips / 2 + safety  # cartons at the distributor
    stock_value = stock * net.value

    primary = np.where(via, 0.0, freight)
    secondary = np.where(via, freight, 0.0)
    hub_handling = np.where(via, d * params["hub_handling"], 0.0)
    hub_fixed = np.zeros_like(d, dtype=float)
    hub_stock_value = np.zeros_like(d, dtype=float)
    primary = primary + np.zeros_like(d, dtype=float)
    loaded_km = loaded_km + np.zeros_like(d, dtype=float)
    for h in np.unique(route[via]):
        mine = route == h
        flow = d[..., mine]
        total = flow.sum(axis=-1, keepdims=True)
        share = flow / total
        inbound = trips_needed(
            total, (flow * net.kg[mine]).sum(axis=-1, keepdims=True) / total,
            (flow * net.m3[mine]).sum(axis=-1, keepdims=True) / total, params, "16t", least,
        )  # fmt: skip
        km = inbound * net.inbound_km[h]
        primary[..., mine] = km * per_km(params, "16t") * (1 + empty) * share
        loaded_km[..., mine] += km * share
        hub_fixed[..., mine] = params["hub_fixed_cost"] * share
        # Pooled safety stock at the hub.
        sd = net.sd[mine]
        pooled = np.sqrt((1 - correlation) * (sd**2).sum() + correlation * sd.sum() ** 2)
        hub_lead = params["lead_time_per_leg"] + travel_days(net.inbound_km[h], params)
        at_hub = total / inbound / 2 + z * pooled * np.sqrt(hub_lead / 30)
        value = (flow * net.value[mine]).sum(axis=-1, keepdims=True) / total
        hub_stock_value[..., mine] = at_hub * value * share

    sales = d * net.value
    all_stock = stock + hub_stock_value / net.value
    age_days = all_stock / np.maximum(d, 1e-9) * 30
    at_risk = params["expiry_risk_factor"] * np.minimum(age_days / net.shelf_days, 1)
    credit = params["credit_days_end"] + np.where(via, params["credit_days_middle"], 0.0)
    out = {
        "primary_freight": primary,
        "secondary_freight": secondary + np.zeros_like(primary),
        "hub_handling": hub_handling + np.zeros_like(primary),
        "hub_fixed": hub_fixed,
        "middle_margin": np.where(via, sales * params["middle_distributor_margin"] / 100, 0.0),
        "end_margin": sales * params["end_distributor_margin"] / 100,
        "holding": (stock_value + hub_stock_value) * holding,
        "expiry": (stock_value + hub_stock_value) * at_risk,
        "working_capital": sales * credit * params["cost_of_capital"] / 365,
    }
    hours = 2 * leg_km / params["truck_speed"] * trips
    out.update(
        cartons=d + np.zeros_like(primary),
        stock_value=stock_value + hub_stock_value,
        trips=trips + np.zeros_like(primary),
        truck_hours=hours + np.zeros_like(primary),
        loaded_km=loaded_km,
        empty_km=loaded_km * empty,
        co2_kg=loaded_km * (1 + empty) * params["co2_per_truck_km"],
        lead_days=lead + np.zeros_like(primary),
        safety_stock=safety + np.zeros_like(primary),
    )
    return out


def summarise(costs: dict[str, np.ndarray], params: Params) -> dict[str, float]:
    """Monthly totals over all lanes for one plan (1-D arrays)."""
    total = {name: float(costs[name].sum()) for name in [*COMPONENTS, "stock_value"]}
    cartons = float(costs["cartons"].sum())
    landed = sum(total[c] for c in COMPONENTS)
    km = float(costs["loaded_km"].sum() + costs["empty_km"].sum())
    hours = params["driving_hours_per_day"] * 30
    return total | {
        "total_cost": landed,
        "cartons": cartons,
        "cost_per_carton": landed / cartons,
        "trips": float(costs["trips"].sum()),
        "trucks": float(np.ceil(costs["truck_hours"].sum() / hours)),
        "empty_km_pct": 100 * float(costs["empty_km"].sum()) / km if km else 0.0,
        "co2_tonnes": float(costs["co2_kg"].sum()) / 1000,
    }
