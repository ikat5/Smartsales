"""Stage B7: compare A Direct, B Three-tier and C Hybrid, store the results and write the report.

Run: make network   (needs make forecast and make seed)
"""

import asyncio
import logging
from dataclasses import replace
from pathlib import Path
from typing import Any

import geopandas as gpd
import numpy as np
import pandas as pd
from sqlalchemy import delete, insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from smartsales.network import costing, decide, graph, optimize, simulate
from smartsales_api.db import models as m
from smartsales_api.db.engine import make_engine
from smartsales_api.services import parameters
from smartsales_api.settings import get_settings

ROOT = Path(__file__).resolve().parents[1]
LABEL = "SYNTHETIC"  # demand is synthetic; most cost values are ASSUMPTION
NAMES = {"A": "A Direct", "B": "B Three-tier", "C": "C Hybrid"}
SERVICE_LEVELS = (1.04, 1.645, 2.33)  # about 85%, 95%, 99%
HUB_COUNTS = (4, 6, 8)
MARGINS = (0.0, 1.0, 3.0, 5.0)
DEMAND_SCALES = (0.1, 0.25, 0.5, 1.0, 2.0)
KPI_UNITS = {
    "total_cost": "BDT per month", "cost_per_carton": "BDT per carton", "cartons": "cartons",
    "trips": "trips per month", "trucks": "trucks", "empty_km_pct": "percent",
    "co2_tonnes": "tonnes per month", "stock_value": "BDT", "hubs": "hubs",
    **{c: "BDT per month" for c in costing.COMPONENTS},
}  # fmt: skip
log = logging.getLogger("smartsales.network")


def demand_inputs() -> tuple[pd.DataFrame, pd.DataFrame, str, list[str]]:
    path = max((ROOT / "models" / "forecast").glob("*/forecasts.parquet"))
    forecast = pd.read_parquet(path)
    forecast = forecast[(forecast["scenario"] == "normal") & (forecast["horizon"] == 1)]
    products = pd.read_csv(ROOT / "data" / "reference" / "demo_products.csv")
    month = pd.Timestamp(forecast["month"].iat[0]).strftime("%B %Y")
    upazilas = gpd.read_parquet(ROOT / "data" / "processed" / "upazilas.parquet")
    inside = upazilas.geometry.representative_point()
    upazilas = pd.DataFrame(upazilas.drop(columns="geometry")).assign(
        latitude=inside.y, longitude=inside.x
    )
    distributors = pd.read_parquet(ROOT / "data" / "processed" / "distributors.parquet")
    demand = graph.district_demand(forecast, products)
    lanes, nodes = graph.lanes(demand, upazilas, distributors)
    unplaced = distributors[distributors[["latitude", "longitude"]].isna().any(axis=1)]
    return lanes, nodes, month, list(unplaced["organizer"])


def scenarios(net: costing.Network, params: costing.Params) -> dict[str, dict[str, Any]]:
    plans = {
        "A": optimize.Plan(np.full(len(net.mean), -1), "fixed", None),
        "B": optimize.solve(net, params, every_lane_via_hub=True),
        "C": optimize.solve(net, params),
    }
    out = {}
    for kind, plan in plans.items():
        costs = costing.evaluate(net, plan.route, params)
        kpi = costing.summarise(costs, params)
        kpi["hubs"] = float(len(np.unique(plan.route[plan.route >= 0])))
        sim = simulate.summarise(simulate.simulate(net, plan.route, params))
        out[kind] = {"plan": plan, "costs": costs, "kpi": kpi, "sim": sim}
        log.info("%s: Tk %.1f per carton, %d hubs, %s", kind, kpi["cost_per_carton"],
                 kpi["hubs"], plan.status)  # fmt: skip
    return out


def decision_table(results: dict[str, dict[str, Any]], params: costing.Params) -> pd.DataFrame:
    rows = {}
    for kind, result in results.items():
        cost = result["sim"]["cost_per_carton"]
        credit = params["credit_days_end"] + params["credit_days_middle"] * float(
            (result["plan"].route >= 0).mean()
        )
        sales = float((result["costs"]["cartons"] * result["net_value"]).sum())
        rows[kind] = {
            "cost": result["kpi"]["cost_per_carton"],
            "service": result["sim"]["fill_rate"]["mean"],
            "risk": cost["p95"] - cost["p50"],
            "working_capital": result["kpi"]["stock_value"] + sales * credit / 30,
            "control": decide.CONTROL[kind],
            "co2": result["kpi"]["co2_tonnes"],
        }
    return pd.DataFrame(rows).T


def frontier(net: costing.Network, params: costing.Params, results: dict[str, Any]) -> pd.DataFrame:
    routes = {NAMES[k]: r["plan"].route for k, r in results.items()}
    for count in HUB_COUNTS:
        routes[f"Three-tier, exactly {count} hubs"] = optimize.solve(
            net, params, every_lane_via_hub=True, max_hubs=count, exact_hubs=True
        ).route
    rows = []
    for z in SERVICE_LEVELS:
        trial = params | {"service_level_z": z}
        for name, route in routes.items():
            kpi = costing.summarise(costing.evaluate(net, route, trial), trial)
            sim = simulate.summarise(simulate.simulate(net, route, trial))
            rows.append({"variant": name, "z": z, "cost_per_carton": kpi["cost_per_carton"],
                         "fill_rate": sim["fill_rate"]["mean"]})  # fmt: skip
    table = pd.DataFrame(rows)
    table["efficient"] = [
        not (
            (table["cost_per_carton"] <= r.cost_per_carton)
            & (table["fill_rate"] >= r.fill_rate)
            & ((table["cost_per_carton"] < r.cost_per_carton) | (table["fill_rate"] > r.fill_rate))
        ).any()
        for r in table.itertuples()
    ]
    return table


def districts(
    net: costing.Network, nodes: pd.DataFrame, results: dict[str, dict[str, Any]]
) -> pd.DataFrame:
    """Cost per carton of every district under each model, the winner and a one-line reason."""
    lane = {name: i for i, name in enumerate(net.organizers)}
    index = nodes["organizer"].map(lane).to_numpy()
    main = nodes.loc[nodes.groupby("district")["mean"].idxmax()].set_index("district")
    table = pd.DataFrame(index=main.index)
    parts = {}
    for kind, result in results.items():
        costs = result["costs"]
        for component in [*costing.COMPONENTS, "cartons"]:
            parts[kind, component] = (
                pd.Series(costs[component][index] / costs["cartons"][index] * nodes["mean"])
                .groupby(nodes["district"].to_numpy())
                .sum()
            )
        table[kind] = sum(parts[kind, c] for c in costing.COMPONENTS) / parts[kind, "cartons"]
    winners, reasons = [], []
    for district, row in table.iterrows():
        kind = str(row.idxmin())
        other = "A" if kind != "A" else "B"
        saving = {
            c: (parts[other, c][district] - parts[kind, c][district])
            / parts[kind, "cartons"][district]
            for c in costing.COMPONENTS
        }
        driver = max(saving, key=saving.__getitem__).replace("_", " ")
        hub = results[kind]["plan"].route[lane[main.at[district, "organizer"]]]
        route = "direct delivery" if hub < 0 else f"the {net.hub_names[hub]} hub"
        gap = row[other] - row[kind]
        winners.append(kind)
        reasons.append(
            f"{district}: {route} saves Tk {gap:,.0f} per carton against "
            f"{NAMES[other]}, mainly on {driver}."
        )
    return table.assign(winner=winners, reason=reasons).reset_index()


def hubs_pay(net: costing.Network, params: costing.Params) -> list[tuple[float, list[str]]]:
    rows = []
    for scale in DEMAND_SCALES:
        smaller = replace(net, mean=net.mean * scale, sd=net.sd * scale)
        cells = []
        for margin in MARGINS:
            route = optimize.solve(smaller, params | {"middle_distributor_margin": margin}).route
            cells.append(f"{(route >= 0).sum()} ({len(np.unique(route[route >= 0]))})")
        rows.append((scale, cells))
    return rows


def line(points: list[tuple[float, float]]) -> str:
    return "SRID=4326;LINESTRING(" + ", ".join(f"{lon} {lat}" for lat, lon in points) + ")"


def flows(net: costing.Network, lanes: pd.DataFrame, route: np.ndarray) -> list[dict[str, Any]]:
    ends = list(zip(lanes["latitude"], lanes["longitude"], strict=True))
    out = []
    for h in np.unique(route[route >= 0]):
        hub = graph.HUBS[net.hub_names[h]]
        out.append(("primary", float(net.mean[route == h].sum()), [graph.FACTORY, hub]))
    for i, h in enumerate(route):
        start = graph.FACTORY if h < 0 else graph.HUBS[net.hub_names[h]]
        tier = "primary" if h < 0 else "secondary"
        out.append((tier, float(net.mean[i]), [start, ends[i]]))
    return [
        {"tier": t, "volume": v, "unit": "cartons per month", "geom": line(p)} for t, v, p in out
    ]


async def load_params(sessions: async_sessionmaker[AsyncSession]) -> tuple[Any, costing.Params]:
    async with sessions() as session:
        tenant_id = await parameters.demo_tenant(session)
        return tenant_id, await parameters.numbers(session, tenant_id)


async def store(
    sessions: async_sessionmaker[AsyncSession],
    tenant_id: Any,
    net: costing.Network,
    lanes: pd.DataFrame,
    results: dict[str, dict[str, Any]],
    zones: pd.DataFrame,
    params: costing.Params,
) -> None:
    """Replace the earlier run's rows in the four network tables."""
    own = {"tenant_id": tenant_id}
    async with sessions.begin() as session:
        await session.execute(
            delete(m.NetworkScenario).where(
                m.NetworkScenario.tenant_id == tenant_id,
                m.NetworkScenario.source_label == LABEL,
            )
        )
        for kind, result in results.items():
            plan = result["plan"]
            scenario_id = await session.scalar(
                insert(m.NetworkScenario)
                .values(
                    **own,
                    name=NAMES[kind],
                    kind=kind,
                    source_label=LABEL,
                    params={
                        "values": params,
                        "status": plan.status,
                        "gap": plan.gap,
                        "distance": graph.DISTANCE_LABEL,
                    },  # fmt: skip
                )
                .returning(m.NetworkScenario.id)
            )
            key = own | {"scenario_id": scenario_id}
            kpis = [(name, None, result["kpi"][name], unit) for name, unit in KPI_UNITS.items()]
            kpis += [
                ("cost_per_carton", r["district"], r[kind], "BDT per carton")
                for r in zones.to_dict("records")
            ]
            await session.execute(
                insert(m.ScenarioResult),
                [
                    key | {"kpi": k, "zone": z, "value": float(v), "unit": u, "source_label": LABEL}
                    for k, z, v, u in kpis
                ],
            )
            await session.execute(
                insert(m.ScenarioFlow), [key | row for row in flows(net, lanes, plan.route)]
            )
            await session.execute(
                insert(m.MonteCarloSummary),
                [
                    key
                    | stats
                    | {
                        "metric": name,
                        "unit": simulate.METRICS[name],
                        "runs": simulate.RUNS,
                    }  # fmt: skip
                    for name, stats in result["sim"].items()
                ],
            )


def write_report(context: dict[str, Any]) -> None:
    results, table, params = context["results"], context["table"], context["params"]
    ranking = decide.topsis(table, decide.WEIGHTS)
    changes = decide.thresholds(table, decide.WEIGHTS)
    zones = context["zones"]
    lines = [
        "# Distribution model comparison",
        "",
        "Generated by `pipelines/compare_distribution.py`. Do not edit by hand.",
        "",
        "**Every result here is SYNTHETIC.** Demand is the B5 forecast of synthetic sales",
        f"({context['month']}, normal weather). Most cost values are ASSUMPTION, distances are",
        f"{graph.DISTANCE_LABEL} "
        f"(straight line x {params['circuity_factor']}, no river crossings),",
        "and hub sites are ASSUMPTION. It shows how the choice depends on the inputs, not what",
        "Kohinoor should do.",
        "",
        f"{context['lanes']} distributor lanes. Left out because they have no location: "
        f"{', '.join(context['unplaced']) or 'none'}. Their area goes to the nearest other one.",
        "",
        "## The three models, per month",
        "",
        "| | " + " | ".join(NAMES.values()) + " |",
        "| --- |" + " ---: |" * len(NAMES),
    ]
    for key, unit in KPI_UNITS.items():
        values = " | ".join(f"{results[k]['kpi'][key]:,.1f}" for k in NAMES)
        lines.append(f"| {key.replace('_', ' ')} ({unit}) | {values} |")
    status = ", ".join(
        f"{k} {r['plan'].status}" + (f" (gap {r['plan'].gap:.2%})" if r["plan"].gap else "")
        for k, r in results.items()
    )
    lines += [
        "",
        f"Solver: {status}. Cost is distribution cost only (not the product).",
        *(
            [
                "",
                "The Hybrid opens no hubs, so it is the same network as A. In the ranking below",
                "they differ only by the control score entered for each.",
            ]  # fmt: skip
            if results["C"]["kpi"]["hubs"] == 0
            else []
        ),
        "",
        f"## Monte Carlo, {simulate.RUNS:,} runs",
        "",
        "Stock-out days are for festival (peak) months. The factory is assumed always able to",
        "supply, so stock runs out only when demand or a delay during the lead time beats the",
        "safety stock: fill rates are optimistic.",
        "",
        "| model | measure | mean | P5 | P95 |",
        "| --- | --- | ---: | ---: | ---: |",
    ]
    for kind, result in results.items():
        for name, s in result["sim"].items():
            lines.append(
                f"| {NAMES[kind]} | {name.replace('_', ' ')} ({simulate.METRICS[name]}) "
                f"| {s['mean']:,.3f} | {s['p05']:,.3f} | {s['p95']:,.3f} |"
            )
    lines += [
        "",
        "## When do hubs pay?",
        "",
        "Lanes the Hybrid sends through a hub (hubs opened), by demand level and middle margin.",
        "Smaller lanes cannot fill a truck, which is when consolidation helps.",
        "",
        "| demand | " + " | ".join(f"margin {m:g}%" for m in MARGINS) + " |",
        "| ---: |" + " ---: |" * len(MARGINS),
        *(f"| {scale:.0%} | " + " | ".join(cells) + " |" for scale, cells in context["pays"]),
        "",
        "## What moves the cost (cost per carton, low and high case)",
        "",
        "| model | input | low | high | swing |",
        "| --- | --- | ---: | ---: | ---: |",
    ]
    for kind in NAMES:
        lines += [
            f"| {NAMES[kind]} | {r.input} | {r.low:,.1f} | {r.high:,.1f} | {r.swing:,.1f} |"
            for r in context["tornado"][kind].itertuples()
        ]
    lines += [
        "",
        "## Cost against fill rate",
        "",
        "| variant | z | cost per carton | fill rate | on the efficient frontier |",
        "| --- | ---: | ---: | ---: | --- |",
        *(
            f"| {r.variant} | {r.z} | {r.cost_per_carton:,.1f} | {r.fill_rate:.3f} "
            f"| {'yes' if r.efficient else ''} |"
            for r in context["frontier"].itertuples()
        ),
        "",
        "## Multi-criteria ranking (TOPSIS)",
        "",
        "Weights (ASSUMPTION, the manager sets them): "
        + ", ".join(f"{k} {v}" for k, v in decide.WEIGHTS.items())
        + ". Control scores (1 to 5, ASSUMPTION): "
        + ", ".join(f"{k} {v:g}" for k, v in decide.CONTROL.items())
        + ".",
        "",
        "| rank | model | score |",
        "| ---: | --- | ---: |",
        *(f"| {i} | {NAMES[k]} | {v:.3f} |" for i, (k, v) in enumerate(ranking.items(), 1)),
        "",
        "Where the winner changes when one weight moves and the others keep their proportions:",
        "",
        *(
            f"- {c['criterion']} weight {c['weight']}: {NAMES[str(c['from'])]} -> "
            f"{NAMES[str(c['to'])]}"
            for c in changes
        ),
        *([] if changes else ["- The winner never changes."]),
        "",
        "## District recommendations",
        "",
        "Winners: "
        + ", ".join(f"{NAMES[k]} {v}" for k, v in zones["winner"].value_counts().items())
        + " districts.",
        "",
        *(f"- {r}" for r in zones["reason"]),
        "",
    ]
    (ROOT / "docs" / "distribution_results.md").write_text("\n".join(lines))


def save_panels(
    table: pd.DataFrame,
    tornado: dict[str, pd.DataFrame],
    edge: pd.DataFrame,
    zones: pd.DataFrame,
) -> None:
    """Dashboard panels the database tables do not hold, for the API (data/network)."""
    folder = ROOT / "data" / "network"
    table.rename_axis("kind").reset_index().assign(source_label=LABEL).to_parquet(
        folder / "decision_table.parquet"
    )
    pd.concat([t.assign(kind=k) for k, t in tornado.items()], ignore_index=True).assign(
        unit="BDT per carton", source_label=LABEL
    ).to_parquet(folder / "tornado.parquet")
    edge.assign(source_label=LABEL).to_parquet(folder / "frontier.parquet")
    zones.assign(source_label=LABEL).to_parquet(folder / "zones.parquet")


async def run() -> None:
    engine = make_engine(get_settings().database_url_direct.get_secret_value())
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    tenant_id, params = await load_params(sessions)
    lanes, nodes, month, unplaced = demand_inputs()
    net = costing.Network.build(lanes, params)
    log.info("%d lanes, %.0f cartons", len(lanes), net.mean.sum())
    results = scenarios(net, params)
    for result in results.values():
        result["net_value"] = net.value
    pays = hubs_pay(net, params)
    zones = districts(net, nodes, results)
    table = decision_table(results, params)
    winner = str(decide.topsis(table, decide.WEIGHTS).index[0])
    (ROOT / "data" / "network").mkdir(parents=True, exist_ok=True)
    routes = {
        f"route_{kind}": ["direct" if h < 0 else net.hub_names[h] for h in result["plan"].route]
        for kind, result in results.items()
    }
    lanes.assign(**routes, chosen=winner, source_label=LABEL).to_parquet(
        ROOT / "data" / "network" / "lanes.parquet"
    )
    tornado = {k: decide.tornado(net, r["plan"].route, params) for k, r in results.items()}
    edge = frontier(net, params, results)
    save_panels(table, tornado, edge, zones)
    write_report(
        {
            "results": results,
            "params": params,
            "month": month,
            "lanes": len(lanes),
            "unplaced": unplaced,
            "table": table,
            "pays": pays,
            "tornado": tornado,
            "frontier": edge,
            "zones": zones,
        }
    )
    await store(sessions, tenant_id, net, lanes, results, zones, params)
    await engine.dispose()
    log.info("wrote docs/distribution_results.md and the network tables")


def main() -> None:
    logging.basicConfig(format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
    log.setLevel(logging.INFO)
    asyncio.run(run())


if __name__ == "__main__":
    main()
