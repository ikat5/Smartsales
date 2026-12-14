"""Stage B9: weekly truck plan with milk runs and filled return legs, against one-way trips.

Run: make trucks   (needs make forecast, make network and make seed)
"""

import argparse
import asyncio
import csv
import logging
from pathlib import Path
from typing import Any

import geopandas as gpd
import numpy as np
import pandas as pd
from scipy.optimize import linear_sum_assignment
from sqlalchemy import delete, insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from smartsales.backhaul import plan
from smartsales.network import graph
from smartsales_api.db import models as m
from smartsales_api.db.engine import make_engine
from smartsales_api.services import parameters
from smartsales_api.settings import get_settings

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "trucks"
LABEL = "SYNTHETIC"
WEEK = 12 / 52  # one week of a month
SUPPLIERS = {  # ASSUMPTION: approximate locations
    "Gazipur packaging": ((23.8930, 90.4060), "pickup_gazipur_tonnes", "packaging_m3_per_tonne"),
    "Narayanganj packaging": (
        (23.6238, 90.5000), "pickup_narayanganj_tonnes", "packaging_m3_per_tonne"
    ),
    "Chattogram port chemicals": (
        (22.3086, 91.8000), "pickup_chattogram_tonnes", "chemicals_m3_per_tonne"
    ),
}  # fmt: skip
UNITS = {
    "empty_km_pct": "percent", "weight_fill_pct": "percent", "volume_fill_pct": "percent",
    "trips_per_month": "trips", "km_per_month": "km", "cost_per_month_bdt": "BDT",
    "bdt_per_tonne_km": "BDT per tonne-km", "co2_tonnes_per_month": "tonnes",
    "hired_trips_per_month": "trips",
}  # fmt: skip
UNSAFE = ("=", "+", "-", "@", "\t", "\r")
log = logging.getLogger("smartsales.trucks")


def inputs() -> dict[str, Any]:
    """Weekly cartons per lane and product, lane positions and the chosen routing."""
    lanes = pd.read_parquet(ROOT / "data" / "network" / "lanes.parquet")
    chosen = str(lanes["chosen"].iat[0])
    forecasts = pd.read_parquet(max((ROOT / "models" / "forecast").glob("*/forecasts.parquet")))
    products = pd.read_csv(ROOT / "data" / "reference" / "demo_products.csv")
    upazilas = gpd.read_parquet(ROOT / "data" / "processed" / "upazilas.parquet")
    inside = upazilas.geometry.representative_point()
    upazilas = pd.DataFrame(upazilas.drop(columns="geometry")).assign(
        latitude=inside.y, longitude=inside.x
    )
    distributors = pd.read_parquet(ROOT / "data" / "processed" / "distributors.parquet")
    month = forecasts[(forecasts["scenario"] == "normal") & (forecasts["horizon"] == 1)]
    rows = []
    for sku, part in month.groupby("sku_id"):
        demand = graph.district_demand(part, products)
        per_lane, _ = graph.lanes(demand, upazilas, distributors)
        rows.append(per_lane[["organizer", "mean"]].assign(sku_id=sku))
    cartons = pd.concat(rows, ignore_index=True).rename(columns={"organizer": "lane"})
    pack = products.set_index("sku_id")
    cartons = cartons.assign(
        cartons=cartons["mean"] * WEEK,
        kg=cartons["sku_id"].map(pack["carton_weight_kg"]),
        m3=cartons["sku_id"].map(pack["carton_volume_m3"]),
    )
    hubs = lanes.set_index("organizer")[f"route_{chosen}"]
    where = {r.organizer: (r.latitude, r.longitude) for r in lanes.itertuples()}
    where |= {name: graph.HUBS[name] for name in graph.HUBS}
    where |= {name: spot for name, (spot, _, _) in SUPPLIERS.items()}
    districts = pd.read_parquet(ROOT / "data" / "processed" / "districts.parquet")
    division = distributors.set_index("organizer")["main_district"].map(
        districts.set_index("district")["division"]
    )
    return {
        "cartons": cartons, "hubs": hubs, "where": where, "chosen": chosen,
        "division": division, "forecasts": forecasts, "products": products,
        "month": pd.Timestamp(month["month"].iat[0]),
    }  # fmt: skip


def weekly_loads(data: dict[str, Any], params: plan.Params) -> list[plan.Load]:
    """Handling units -> truck loads per destination. A lane routed via a hub is delivered to
    the hub (the hub's local delivery is not planned here)."""
    cartons = data["cartons"].copy()
    cartons["lane"] = [
        lane if data["hubs"].get(lane, "direct") == "direct" else data["hubs"][lane]
        for lane in cartons["lane"]
    ]
    items = plan.units(cartons, params["handling_unit_cartons"])
    loads = []
    for _, part in items.groupby("lane", sort=True):
        loads += plan.truck_loads(part.reset_index(drop=True), params)
    return loads


def zone_days(lanes: list[str], division: pd.Series, days: int) -> dict[str, int]:
    """Fixed weekly delivery day per zone (division)."""
    zones = sorted({str(division.get(lane, lane)) for lane in lanes})
    day = {zone: i % days for i, zone in enumerate(zones)}
    return {lane: day[str(division.get(lane, lane))] for lane in lanes}


def returns_by_lane(
    loads: list[plan.Load], products: pd.DataFrame, params: plan.Params
) -> dict[str, tuple[float, float]]:
    """Returned goods (a share of what was delivered) plus flat empty cartons."""
    out: dict[str, tuple[float, float]] = {}
    for load in loads:
        cartons = sum(load.contents.values())
        kg = (
            params["returns_share"] * load.kg
            + params["empty_carton_share"] * cartons * params["flat_carton_kg"]
        )
        m3 = (
            params["returns_share"] * load.m3
            + params["empty_carton_share"] * cartons * params["flat_carton_m3"]
        )
        before = out.get(load.lane, (0.0, 0.0))
        out[load.lane] = (before[0] + kg, before[1] + m3)
    return out


def supplier_jobs(params: plan.Params, days: int) -> list[plan.Job]:
    return plan.supplier_jobs(
        {
            name: (params[tonnes], params[density])
            for name, (_, tonnes, density) in SUPPLIERS.items()
        },
        params,
        days,
    )


def today(
    loads: list[plan.Load], data: dict[str, Any], params: plan.Params, days: int
) -> tuple[list[plan.Trip], float]:
    """Baseline: every load its own one-way trip back empty (apart from the distributor's own
    returns); every supplier pickup its own round trip out empty."""
    where = data["where"]
    day = zone_days(sorted({load.lane for load in loads}), data["division"], days)
    trips = [
        plan.delivery_trip(load.truck, day[load.lane], [load], where, params) for load in loads
    ]
    left = returns_by_lane(loads, data["products"], params)
    for trip in trips:
        if trip.stops[-1] in left:
            plan.carry_returns(trip, {trip.stops[-1]: left.pop(trip.stops[-1])})
    trips += [plan.dedicated_trip(job, where, params) for job in supplier_jobs(params, days)]
    plan.use_fleet(trips, params, days)
    return trips, 0.0


def planned(
    loads: list[plan.Load], data: dict[str, Any], params: plan.Params, days: int
) -> tuple[list[plan.Trip], dict[str, Any]]:
    """Full loads direct; part loads merged into milk runs per zone and day; return legs filled
    by matching pickups (suppliers, and returns of milk-run stops) to returning trucks."""
    where = data["where"]
    day = zone_days(sorted({load.lane for load in loads}), data["division"], days)
    trips, fallbacks = [], 0
    full = [load for load in loads if plan.is_full(load, params)]
    part = [load for load in loads if not plan.is_full(load, params)]
    trips += [
        plan.delivery_trip(load.truck, day[load.lane], [load], where, params) for load in full
    ]
    by_day: dict[int, list[plan.Load]] = {}
    for load in part:
        by_day.setdefault(day[load.lane], []).append(load)
    for d, group in sorted(by_day.items()):
        runs, fell_back = plan.milk_runs(group, where, params, d)
        trips += runs
        fallbacks += fell_back
    left = returns_by_lane(loads, data["products"], params)
    for trip in trips:
        if trip.stops[-1] in left:
            plan.carry_returns(trip, {trip.stops[-1]: left.pop(trip.stops[-1])})
    jobs = supplier_jobs(params, days)
    jobs += [
        plan.Job(f"returns {lane}", lane, kg, m3, day[lane]) for lane, (kg, m3) in left.items()
    ]
    chosen = plan.assign_backhaul(trips, jobs, where, params, days)
    pending = []
    for job, t in zip(jobs, chosen, strict=True):
        if t is not None:
            plan.add_pickup(trips[t], job, where, params)
        elif job.name.startswith("returns"):
            pending.append(job)  # waits for the next trip ending at that distributor
        else:
            trips.append(plan.dedicated_trip(job, where, params))
    plan.use_fleet(trips, params, days)
    info = {
        "milk_run_fallbacks": fallbacks,
        "matched_pickups": sum(t is not None for t in chosen),
        "pickups": len(jobs),
        "pending_returns_kg": sum(j.kg for j in pending),
    }
    return trips, info


def other_shippers(
    trips: list[plan.Trip], data: dict[str, Any], params: plan.Params
) -> dict[str, float]:
    """Demo (SYNTHETIC): match our empty return legs to simulated loads of other shippers
    heading towards Dhaka, by min-cost bipartite matching on the extra km."""
    rng = np.random.default_rng(plan.SEED)
    where = data["where"]
    lanes = [lane for lane in data["hubs"].index if lane in where]
    n = int(params["other_shipper_loads"])
    origins = [where[lanes[i]] for i in rng.integers(0, len(lanes), n)]
    ends = [graph.FACTORY, where["Gazipur packaging"], where["Narayanganj packaging"]]
    targets = [ends[i] for i in rng.integers(0, len(ends), n)]
    tonnes = rng.uniform(3, 12, n)
    empty = [
        (i, t) for i, t in enumerate(trips)
        if t.stops and plan.runs_empty(t, t.legs[-1], params)
    ]  # fmt: skip
    cost = np.full((len(empty), n), plan.NO)
    carried = np.zeros((len(empty), n))
    for a, (_, trip) in enumerate(empty):
        last = where[trip.stops[-1]]
        back = plan.road_km(last, graph.FACTORY, params)
        cap_kg, _ = plan.capacity(params, trip.truck)
        for b in range(n):
            haul = plan.road_km(origins[b], targets[b], params)
            extra = (
                plan.road_km(last, origins[b], params) + haul
                + plan.road_km(targets[b], graph.FACTORY, params) - back
            )  # fmt: skip
            if tonnes[b] * 1000 <= cap_kg and extra <= 0.25 * haul:
                cost[a, b], carried[a, b] = extra, haul
    rows, cols = linear_sum_assignment(cost) if len(empty) else ([], [])
    pairs = [(r, c) for r, c in zip(rows, cols, strict=True) if cost[r, c] < plan.NO]
    return {
        "other_loads": float(n),
        "matched_loads": float(len(pairs)),
        "loaded_km_per_month": sum(carried[r, c] for r, c in pairs) / WEEK,
        "extra_km_per_month": sum(cost[r, c] for r, c in pairs) / WEEK,
    }


def safe(cell: Any) -> Any:
    """Spreadsheet-safe text: a leading formula character is neutralised."""
    if isinstance(cell, str) and cell.startswith(UNSAFE):
        return "'" + cell
    return cell


def lane_forecast(data: dict[str, Any]) -> pd.DataFrame:
    """Weekly tonnes and m3 per district from the forecast (P50, normal weather), for 3PLs.
    No prices, no customer names: destinations are districts."""
    forecasts = data["forecasts"]
    table = forecasts[forecasts["scenario"] == "normal"]
    rows = []
    for (month, horizon), part in table.groupby(["month", "horizon"]):
        demand = graph.district_demand(part, data["products"])
        start = pd.Timestamp(month)
        days = pd.date_range(start, start + pd.offsets.MonthEnd(0))
        weeks = (
            pd.Series(days)
            .groupby((days - pd.to_timedelta((days.weekday - 5) % 7, unit="D")).date)
            .size()
        )  # weeks start on Saturday
        for r in demand.itertuples():
            for week, n in weeks.items():
                share = n / len(days)
                rows.append(
                    {"origin": "Dhaka (Tejgaon)", "destination": r.district,
                     "week_starting": str(week), "forecast_horizon_months": int(horizon),
                     "tonnes": round(r.kg / 1000 * share, 3), "m3": round(r.m3 * share, 3),
                     "source_label": LABEL}
                )  # fmt: skip
    return pd.DataFrame(rows)


async def store(
    sessions: async_sessionmaker[AsyncSession],
    trips: list[plan.Trip],
    week: Any,
    params: plan.Params,
) -> None:
    """Replace the SYNTHETIC weekly plan in trips, trip_legs and load_plans."""
    async with sessions.begin() as session:
        tenant_id = await parameters.demo_tenant(session)
        own = {"tenant_id": tenant_id}
        await session.execute(
            delete(m.Trip).where(m.Trip.tenant_id == tenant_id, m.Trip.source_label == LABEL)
        )
        made = await session.execute(
            insert(m.Trip).returning(m.Trip.id),
            [own | {"truck_type": t.truck, "week": week, "cost_bdt": plan.trip_cost(t, params),
                    "source_label": LABEL} for t in trips],
        )  # fmt: skip
        ids = [row[0] for row in made.all()]
        legs, loads = [], []
        for trip_id, trip in zip(ids, trips, strict=True):
            for position, leg in enumerate(trip.legs, 1):
                line = ", ".join(f"{lon} {lat}" for lat, lon in leg.path)
                legs.append(
                    own | {"trip_id": trip_id, "position": position, "kind": leg.kind,
                           "origin": leg.origin, "destination": leg.destination,
                           "distance_km": leg.km, "load_kg": leg.kg, "load_m3": leg.m3,
                           "geom": f"SRID=4326;LINESTRING({line})"}
                )  # fmt: skip
            if trip.loads:
                kg = sum(load.kg for load in trip.loads)
                m3 = sum(load.m3 for load in trip.loads)
                cap_kg, cap_m3 = plan.capacity(params, trip.truck)
                contents: dict[str, Any] = {
                    "stops": trip.stops,
                    "cartons_by_sku": {
                        sku: sum(load.contents.get(sku, 0.0) for load in trip.loads)
                        for sku in sorted({s for load in trip.loads for s in load.contents})
                    },
                    "pickups": trip.pickups,
                }
                loads.append(
                    own | {"trip_id": trip_id, "weight_kg": kg, "volume_m3": m3,
                           "weight_fill_pct": 100 * kg / cap_kg,
                           "volume_fill_pct": 100 * m3 / cap_m3,
                           "contents": contents}
                )  # fmt: skip
        await session.execute(insert(m.TripLeg), legs)
        if loads:
            await session.execute(insert(m.LoadPlan), loads)


def write_report(context: dict[str, Any]) -> None:
    before, after = context["before"], context["after"]
    info, other = context["info"], context["other"]
    saved = before["cost_per_month_bdt"] - after["cost_per_month_bdt"]
    lines = [
        "# Truck use and backhaul",
        "",
        "Generated by `pipelines/plan_trucks.py`. Do not edit by hand.",
        "",
        "**SYNTHETIC.** One week of deliveries from the B5 forecast (normal weather,",
        f"{context['month']:%B %Y}), routed as distribution model {context['chosen']} chose in",
        "B7. Returns, supplier pickups, fleet, rates, handling units and the other shippers are",
        "ASSUMPTION or SYNTHETIC. Distances are ESTIMATE (straight line x circuity); speed is the",
        "World Bank average (VERIFIED, 2019). Distributor receiving hours are not modelled.",
        "",
        "A leg under "
        f"{context['params']['near_empty_fill']:.0%} full counts as running empty (ASSUMPTION).",
        "",
        "Baseline: every load its own one-way trip, empty back (apart from the distributor's own",
        "returns); supplier goods fetched by trucks driving out empty. The World Bank reports",
        "about 35% of inter-district truck trips running empty, for reference.",
        "",
        "Plan: loads packed by weight and volume; loads at least "
        f"{params_pct(context['params'])} of a 16 t truck go direct; part loads merged into milk "
        "runs on",
        "a fixed weekly day per division (PyVRP, mixed fleet); rear-loading trucks pick up only",
        "after their last delivery; pickups matched to returning trucks within",
        f"{context['params']['flex_days']:g} day(s) by min-cost matching.",
        "",
        "| per month | baseline | plan |",
        "| --- | ---: | ---: |",
        *(
            f"| {k.replace('_', ' ')} ({UNITS[k]}) | {before[k]:,.1f} | {after[k]:,.1f} |"
            for k in UNITS
        ),
        "",
        f"Saved: Tk {saved:,.0f} per month on the same demand. Pickups placed on returning",
        f"trucks: {info['matched_pickups']} of {info['pickups']}. Returns left for the next trip",
        f"ending at their distributor: {info['pending_returns_kg']:,.0f} kg a week. Milk-run",
        f"days on the fallback (one trip per load): {info['milk_run_fallbacks']}.",
        "",
        "## Other shippers (demo, SYNTHETIC)",
        "",
        f"{other['other_loads']:.0f} simulated loads a week heading to the Dhaka area, matched to",
        "our remaining empty return legs when the extra driving is at most a quarter of the",
        f"haul: {other['matched_loads']:.0f} matched, "
        f"{other['loaded_km_per_month']:,.0f} loaded km",
        f"a month on legs that ran empty, for {other['extra_km_per_month']:,.0f} extra km.",
        "Not counted in the saving above.",
        "",
        "## Lane forecast for 3PLs",
        "",
        "`data/trucks/lane_forecast.csv`: origin, destination district, week, tonnes, m3 for the",
        "next two months; no prices or customer names; cells are spreadsheet-safe.",
        "",
    ]
    (ROOT / "docs" / "backhaul_results.md").write_text("\n".join(lines))


def params_pct(params: plan.Params) -> str:
    return f"{params['full_truck_fill']:.0%}"


async def run(skip_db: bool) -> None:
    engine = make_engine(get_settings().database_url_direct.get_secret_value())
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with sessions() as session:
        params = await parameters.numbers(session, await parameters.demo_tenant(session))
    days = int(params["working_days_per_week"])
    OUT.mkdir(parents=True, exist_ok=True)
    data = inputs()
    loads = weekly_loads(data, params)
    log.info("%d loads, %.0f t a week", len(loads), sum(load.kg for load in loads) / 1000)
    base_trips, _ = today(loads, data, params, days)
    plan_trips, info = planned(loads, data, params, days)
    delivered = [
        sum(load.kg for t in trips for load in t.loads) for trips in (base_trips, plan_trips)
    ]
    assert abs(delivered[0] - delivered[1]) < 1e-6, "baseline and plan must carry the same demand"
    before, after = plan.measures(base_trips, params), plan.measures(plan_trips, params)
    other = other_shippers(plan_trips, data, params)
    table = pd.DataFrame({"baseline": before, "plan": after}).rename_axis("metric").reset_index()
    table.assign(unit=table["metric"].map(UNITS), source_label=LABEL).to_parquet(
        OUT / "kpis.parquet"
    )
    rows = [
        {"scenario": name, "trip": i, "truck": t.truck, "day": t.day, "hired": t.hired,
         "position": p, "kind": leg.kind, "origin": leg.origin, "destination": leg.destination,
         "km": leg.km, "kg": leg.kg, "m3": leg.m3,
         "path": [[lon, lat] for lat, lon in leg.path], "source_label": LABEL}
        for name, trips in (("baseline", base_trips), ("plan", plan_trips))
        for i, t in enumerate(trips) for p, leg in enumerate(t.legs, 1)
    ]  # fmt: skip
    pd.DataFrame(rows).to_parquet(OUT / "legs.parquet")
    forecast = lane_forecast(data)
    forecast.to_parquet(OUT / "lane_forecast.parquet")
    with (OUT / "lane_forecast.csv").open("w", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(forecast.columns)
        writer.writerows([[safe(v) for v in row] for row in forecast.itertuples(index=False)])
    write_report(
        {"before": before, "after": after, "info": info, "other": other, "params": params,
         "month": data["month"], "chosen": data["chosen"]}
    )  # fmt: skip
    if not skip_db:
        week = (data["month"] + pd.Timedelta(days=(5 - data["month"].weekday()) % 7)).date()
        await store(sessions, plan_trips, week, params)
    await engine.dispose()
    log.info("plan: %.1f%% empty km, Tk %.0f saved a month", after["empty_km_pct"],
             before["cost_per_month_bdt"] - after["cost_per_month_bdt"])  # fmt: skip


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--skip-db", action="store_true")
    args = parser.parse_args()
    logging.basicConfig(format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
    log.setLevel(logging.INFO)
    asyncio.run(run(args.skip_db))


if __name__ == "__main__":
    main()
