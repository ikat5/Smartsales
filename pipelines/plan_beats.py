"""Stage B8: territories and daily beats for Narayanganj and Rangpur, against today's rule.

Run: make beats   (needs make targets and make seed)
"""

import argparse
import asyncio
import logging
import time
import urllib.request
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import pyvrp
from pyproj import Transformer
from pyvrp.stop import MaxRuntime
from shapely.geometry import LineString, MultiPoint, MultiPolygon
from sqlalchemy import delete, insert, or_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from smartsales.beats import plan
from smartsales.features.shop_spatial import project
from smartsales.targets import salesmen
from smartsales_api.db import models as m
from smartsales_api.db.engine import make_engine
from smartsales_api.services import parameters
from smartsales_api.settings import get_settings

# SYNTHETIC: made-up demo names so screens read like a real team; no real person is meant.
FIRST = "Rahim Karim Jamal Sohel Rafiq Habib Nasir Faruk Mamun Selim Shahin Belal Anis Kamal Monir Ripon Sumon Tanvir Arif Imran".split()  # noqa: E501
LAST = "Uddin Hossain Ahmed Islam Rahman Mia Sarker Khan Chowdhury Haque Alam Talukder".split()


def person_name(i: int) -> str:
    """The i-th demo name; unique for the first 240."""
    return f"{FIRST[i % len(FIRST)]} {LAST[(i // len(FIRST)) % len(LAST)]}"


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "beats"
BENCHMARKS = ROOT / "data" / "raw" / "benchmarks"
DEMO = ("Narayanganj", "Rangpur")
DEMO_PATTERNS = [f"{d} %" for d in DEMO]
LABEL = "SYNTHETIC"
DAY_NAMES = ("Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday")
INSTANCES = {  # name: (folder in github.com/PyVRP/Instances, MIT, taken from CVRPLIB; rounding)
    "X-n101-k25": ("CVRP", "round"),
    "X-n106-k14": ("CVRP", "round"),
    "X-n110-k13": ("CVRP", "round"),
    "C101": ("VRPTW/Solomon", "dimacs"),
    "R101": ("VRPTW/Solomon", "dimacs"),
    "RC101": ("VRPTW/Solomon", "dimacs"),
}
BENCHMARK_SECONDS = 10
UNITS = {
    "salesmen": "salesmen", "km_per_day": "km", "shops_per_day": "shops",
    "workload_cv": "ratio", "potential_cv": "ratio",
    "workload_within_band_pct": "percent", "potential_within_band_pct": "percent",
    "visited_at_required_frequency_pct": "percent", "worst_day_minutes": "minutes",
    "cost_per_visit_bdt": "BDT", "fallback_days": "salesman-days",
}  # fmt: skip
TO_DEGREES = Transformer.from_crs(32646, 4326, always_xy=True)
log = logging.getLogger("smartsales.beats")


@dataclass
class Week:
    """One plan for one week: who visits which shop, on which day, in which order."""

    shops: pd.DataFrame  # shop_code, district, distributor, territory, work, potential, ...
    visits: pd.DataFrame  # territory, day, position, shop_code, arrival_min
    days: pd.DataFrame  # territory, day, stops, km, minutes, fallback, deferred, base_x, base_y
    deferred: pd.DataFrame  # territory, day, shop_code, reason
    status: list[str]


def demo_shops() -> pd.DataFrame:
    shops = pd.read_parquet(
        ROOT / "data" / "processed" / "shops.parquet",
        columns=["shop_code", "district", "organizer", "latitude", "longitude",
                 "visits_per_month"],
    )  # fmt: skip
    shops = shops[shops["district"].isin(DEMO)].sort_values("shop_code", ignore_index=True)
    potential = pd.read_parquet(ROOT / "data" / "targets" / "shop_potential.parquet")
    shops["potential"] = shops["shop_code"].map(potential.set_index("shop_code")["potential"])
    targets = pd.read_parquet(
        ROOT / "data" / "targets" / "targets.parquet", columns=["shop_code", "salesman"]
    )
    current = targets.drop_duplicates("shop_code").set_index("shop_code")["salesman"]
    shops["current_salesman"] = shops["shop_code"].map(current).fillna("none")
    xy = project(shops["longitude"].to_numpy(), shops["latitude"].to_numpy())
    return shops.assign(x=xy[:, 0], y=xy[:, 1])


def depots(shops: pd.DataFrame) -> pd.DataFrame:
    """Distributors with shops in the district. Location: the dataset's point, or the centre of
    its current shops when it has none."""
    known = pd.read_parquet(ROOT / "data" / "processed" / "distributors.parquet")
    rows = []
    for name in sorted(shops["organizer"].dropna().unique()):
        spot = known[known["organizer"] == name][["longitude", "latitude"]].dropna()
        if len(spot):
            x, y = project(spot["longitude"].to_numpy()[:1], spot["latitude"].to_numpy()[:1])[0]
        else:
            own = shops[shops["organizer"] == name]
            x, y = own["x"].mean(), own["y"].mean()
        rows.append({"organizer": name, "x": float(x), "y": float(y)})
    return pd.DataFrame(rows)


def route_week(shops: pd.DataFrame, params: plan.Params, solver: Any, sweep: bool) -> Week:
    """Every territory: a calendar (sweep, or code order) and one route per day."""
    days = int(params["working_days_per_week"])
    visits, summary, deferred = [], [], []
    for territory, own in shops.groupby("territory", sort=True):
        own = own.sort_values("shop_code")
        xy = own[["x", "y"]].to_numpy()
        codes = own["shop_code"].to_numpy()
        per_week = plan.weekly_visits(own["visits_per_month"].to_numpy(), days)
        if sweep:
            calendar = plan.calendar(xy, own["work"].to_numpy(), per_week, days)
        else:  # today's rule: blocks of shops in code order
            calendar = pd.DataFrame(
                [(i, (i * days // len(own) + j * days // k) % days)
                 for i, k in enumerate(per_week) for j in range(k)],
                columns=["shop", "day"],
            )  # fmt: skip
        base = xy[np.linalg.norm(xy - xy.mean(axis=0), axis=1).argmin()]
        planned = [calendar.loc[calendar["day"] == d, "shop"].to_numpy() for d in range(days)]
        routed = plan.week(base, xy, planned, params, solver=solver, refill=sweep)
        done: Counter[int] = Counter()
        for day, (stops, result) in enumerate(routed):
            done.update(int(stops[i]) for i in result.order)
            visits += [
                {"territory": territory, "day": day, "position": p + 1,
                 "shop_code": codes[stops[i]], "arrival_min": float(a)}
                for p, (i, a) in enumerate(zip(result.order, result.arrival, strict=True))
            ]  # fmt: skip
            summary.append(
                {"territory": territory, "day": day, "stops": len(result.order),
                 "km": result.km, "minutes": result.minutes, "fallback": result.fallback,
                 "base_x": float(base[0]), "base_y": float(base[1])}
            )  # fmt: skip
        for row in calendar.itertuples():
            if done[row.shop] > 0:
                done[row.shop] -= 1
            else:
                deferred.append(
                    {"territory": territory, "day": row.day, "shop_code": codes[row.shop],
                     "reason": "no working day of the week has time left; first in line next week"}
                )  # fmt: skip
    columns = ["territory", "day", "shop_code", "reason"]
    return Week(
        shops, pd.DataFrame(visits), pd.DataFrame(summary), pd.DataFrame(deferred, columns=columns),
        [],
    )  # fmt: skip


def optimised(shops: pd.DataFrame, params: plan.Params) -> Week:
    parts, status = [], []
    for district, here in shops.groupby("district", sort=True):
        chosen, how = plan.to_distributors(
            here[["x", "y"]].to_numpy(), here["organizer"], depots(here), params
        )
        status.append(f"{district} distributors {how}")
        here = here.assign(distributor=chosen)
        for name, own in here.groupby("distributor", sort=True):
            xy = own[["x", "y"]].to_numpy()
            work = plan.visit_minutes_per_month(xy, own["visits_per_month"].to_numpy(), params)
            result = plan.territories(
                xy, work, own["potential"].to_numpy(), own["current_salesman"].to_numpy(), params
            )
            gap = f", gap {result.gap:.2%}" if result.gap else ""
            status.append(f"{district} {name} territories {result.status}{gap}")
            log.info("%s %s: %d shops, %s", district, name, len(own), result.status)
            parts.append(
                own.assign(
                    work=work, territory=[f"{district} {name} T{t + 1:02d}" for t in result.label]
                )
            )
    week = route_week(pd.concat(parts, ignore_index=True), params, None, sweep=True)
    week.status = status
    return week


def today(shops: pd.DataFrame, params: plan.Params) -> Week:
    """Documented baseline: current distributor (none: the nearest one); per distributor the
    number of salesmen the workload needs, each taking a block of shops in code order; days
    are blocks in code order and each day is walked in code order."""
    parts = []
    for district, here in shops.groupby("district", sort=True):
        places = depots(here)
        gaps = here[["x", "y"]].to_numpy()[:, None] - places[["x", "y"]].to_numpy()[None]
        nearest = places["organizer"].to_numpy()[np.linalg.norm(gaps, axis=2).argmin(axis=1)]
        here = here.assign(distributor=here["organizer"].fillna(pd.Series(nearest, here.index)))
        for name, own in here.groupby("distributor", sort=True):
            own = own.sort_values("shop_code")
            xy = own[["x", "y"]].to_numpy()
            work = plan.visit_minutes_per_month(xy, own["visits_per_month"].to_numpy(), params)
            k = max(1, int(np.ceil(work.sum() / plan.monthly_capacity(params))))
            block = np.arange(len(own)) * k // len(own)
            parts.append(
                own.assign(work=work, territory=[f"{district} {name} B{b + 1:02d}" for b in block])
            )

    def in_code_order(base: np.ndarray, xy: np.ndarray, p: plan.Params, t: float) -> np.ndarray:
        return np.arange(len(xy))

    return route_week(pd.concat(parts, ignore_index=True), params, in_code_order, sweep=False)


def metrics(week: Week, params: plan.Params) -> dict[str, float]:
    # Balance is judged inside each distributor that has 2 or more salesmen.
    per = week.shops.groupby(["distributor", "territory"])[["work", "potential"]].sum()
    shared = per.groupby(level="distributor").transform("size") > 1
    ratio = per[shared] / per[shared].groupby(level="distributor").transform("mean")
    days = week.days
    band = params["balance_band"] + 1e-9
    missed = week.deferred["shop_code"].nunique()
    cost = len(days) * params["salesman_day_cost"] + days["km"].sum() * params["travel_cost_per_km"]
    return {
        "salesmen": float(week.shops["territory"].nunique()),
        "km_per_day": float(days["km"].mean()),
        "shops_per_day": float(days["stops"].mean()),
        "workload_cv": float(ratio["work"].std()),
        "potential_cv": float(ratio["potential"].std()),
        "workload_within_band_pct": 100 * float(((ratio["work"] - 1).abs() <= band).mean()),
        "potential_within_band_pct": 100 * float(((ratio["potential"] - 1).abs() <= band).mean()),
        "visited_at_required_frequency_pct": 100 * (1 - missed / len(week.shops)),
        "worst_day_minutes": float(days["minutes"].max()),
        "cost_per_visit_bdt": float(cost / max(len(week.visits), 1)),
        "fallback_days": float(days["fallback"].sum()),
    }


def salesman_targets(week: Week) -> pd.DataFrame:
    """B6 shop targets summed over the new shop lists."""
    targets = pd.read_parquet(
        ROOT / "data" / "targets" / "targets.parquet",
        columns=["shop_code", "district", "sku_id", "month", "final", "potential"],
    )
    targets["salesman"] = targets["shop_code"].map(week.shops.set_index("shop_code")["territory"])
    return (
        targets.groupby(["district", "sku_id", "month", "salesman"], as_index=False)
        .agg(target=("final", "sum"), potential=("potential", "sum"), shops=("shop_code", "size"))
        .assign(unit="pieces", source_label=LABEL)
    )


def fairness_summary(by: pd.DataFrame) -> tuple[dict[str, float], dict[str, int]]:
    fair = salesmen.fairness(by)
    gini = {d: salesmen.gini(fair[fair["district"] == d]["target"].to_numpy()) for d in DEMO}
    flags = {d: int(((fair["district"] == d) & (fair["flag"] != "")).sum()) for d in DEMO}
    return gini, flags


def benchmark() -> pd.DataFrame:
    """PyVRP on public CVRPLIB X and Solomon instances against the best-known solutions."""
    BENCHMARKS.mkdir(parents=True, exist_ok=True)
    rows = []
    for name, (folder, rounding) in INSTANCES.items():
        paths = {}
        for kind in ("vrp", "sol"):
            path = BENCHMARKS / f"{name}.{kind}"
            if not path.exists():
                url = (
                    f"https://raw.githubusercontent.com/PyVRP/Instances/main/{folder}/{name}.{kind}"
                )
                urllib.request.urlretrieve(url, path)  # noqa: S310 (fixed https host)
            paths[kind] = path
        data = pyvrp.read(paths["vrp"], round_func=rounding)
        best = float(paths["sol"].read_text().split("Cost")[-1].split()[0])
        started = time.perf_counter()
        result = pyvrp.solve(
            data, stop=MaxRuntime(BENCHMARK_SECONDS), seed=plan.SEED, display=False
        )
        found = result.best.distance() / (10 if rounding == "dimacs" else 1)
        rows.append(
            {"instance": name, "best_known": best, "pyvrp": found,
             "gap_pct": 100 * (found - best) / best, "feasible": result.best.is_feasible(),
             "seconds": time.perf_counter() - started, "source_label": "PUBLIC_BENCHMARK"}
        )  # fmt: skip
    return pd.DataFrame(rows)


async def store(
    sessions: async_sessionmaker[AsyncSession],
    week: Week,
    shops: pd.DataFrame,
    first_day: pd.Timestamp,
    service_min: float,
) -> None:
    """Replace the demo districts' territories, salesmen and one week of beats."""
    places = shops.set_index("shop_code")[["longitude", "latitude"]]

    def when(day: int) -> Any:
        return (first_day + pd.Timedelta(days=day)).date()

    async with sessions.begin() as session:
        tenant_id = await parameters.demo_tenant(session)
        own = {"tenant_id": tenant_id}
        districts = dict((await session.execute(select(m.District.name, m.District.id))).all())
        codes = dict(
            (await session.execute(
                select(m.Shop.code, m.Shop.id).where(m.Shop.tenant_id == tenant_id)
            )).all()
        )  # fmt: skip
        distributors = dict(
            (await session.execute(
                select(m.Distributor.code, m.Distributor.id)
                .where(m.Distributor.tenant_id == tenant_id)
            )).all()
        )  # fmt: skip
        # Salesmen carry person names, so they are found through the territories they cover.
        old = select(m.Territory.salesman_id).where(
            m.Territory.tenant_id == tenant_id,
            or_(*(m.Territory.name.like(d) for d in DEMO_PATTERNS)),
        )
        stale = [i for i in (await session.scalars(old)).all() if i is not None]
        await session.execute(
            delete(m.Territory).where(
                m.Territory.tenant_id == tenant_id,
                or_(*(m.Territory.name.like(d) for d in DEMO_PATTERNS)),
            )
        )
        await session.execute(
            delete(m.Salesman).where(
                m.Salesman.tenant_id == tenant_id,
                or_(m.Salesman.id.in_(stale), *(m.Salesman.name.like(d) for d in DEMO_PATTERNS)),
                m.Salesman.name != "Demo Salesman",
            )
        )
        demo_salesman, demo_user = (
            await session.execute(
                select(m.Salesman.id, m.Salesman.user_id).where(
                    m.Salesman.tenant_id == tenant_id, m.Salesman.name == "Demo Salesman"
                )
            )
        ).one()
        # The demo login gets a typical territory (median shop count), shown first.
        sizes = week.shops.groupby("territory").size()
        typical = str((sizes - sizes.median()).abs().idxmin())
        names = [typical, *sorted(str(n) for n in sizes.index if n != typical)]
        made = await session.execute(
            insert(m.Salesman).returning(m.Salesman.name, m.Salesman.id),
            [own | {"name": person_name(i), "source_label": LABEL} for i in range(len(names) - 1)],
        )
        by_person = dict(made.all())
        salesman_ids = {t: by_person[person_name(i)] for i, t in enumerate(names[1:])}
        salesman_ids[names[0]] = demo_salesman
        rows = []
        for name, mine in week.shops.groupby("territory", sort=True):
            hull = MultiPoint(places.loc[mine["shop_code"]].to_numpy()).convex_hull.buffer(0.0005)
            rows.append(
                own | {"name": name, "district_id": districts[mine["district"].iat[0]],
                       "distributor_id": distributors.get(mine["distributor"].iat[0]),
                       "salesman_id": salesman_ids[name],
                       "geom": f"SRID=4326;{MultiPolygon([hull]).wkt}"}
            )  # fmt: skip
        territory_ids = dict(
            (await session.execute(
                insert(m.Territory).returning(m.Territory.name, m.Territory.id), rows
            )).all()
        )  # fmt: skip
        await session.execute(
            insert(m.UserTerritoryScope),
            [own | {"user_id": demo_user, "territory_id": territory_ids[names[0]]}],
        )
        links = [
            own | {"territory_id": territory_ids[t], "shop_id": codes[c]}
            for t, c in zip(week.shops["territory"], week.shops["shop_code"], strict=True)
        ]
        for start in range(0, len(links), 5000):
            await session.execute(insert(m.TerritoryShop), links[start : start + 5000])
        grouped = dict(tuple(week.visits.groupby(["territory", "day"])))
        beats = []
        for day in week.days.itertuples():
            stops = grouped.get((day.territory, day.day))
            base = np.array(TO_DEGREES.transform(day.base_x, day.base_y))
            path = [base]
            if stops is not None:
                path += list(places.loc[stops["shop_code"]].to_numpy())
            path.append(base)
            beats.append(
                own | {"territory_id": territory_ids[day.territory],
                       "salesman_id": salesman_ids[day.territory], "visit_date": when(day.day),
                       "distance_km": day.km, "duration_min": day.minutes,
                       "used_fallback": bool(day.fallback),
                       "path": f"SRID=4326;{LineString(path).wkt}" if len(path) > 2 else None}
            )  # fmt: skip
        beat_ids: dict[tuple[Any, Any], Any] = {}
        for start in range(0, len(beats), 2000):
            inserted = await session.execute(
                insert(m.Beat).returning(m.Beat.territory_id, m.Beat.visit_date, m.Beat.id),
                beats[start : start + 2000],
            )
            beat_ids |= {(t, d): i for t, d, i in inserted.all()}
        stops_rows = [
            own | {"beat_id": beat_ids[territory_ids[v.territory], when(v.day)],
                   "shop_id": codes[v.shop_code], "position": int(v.position),
                   "arrival_min": v.arrival_min, "service_min": service_min}
            for v in week.visits.itertuples()
        ]  # fmt: skip
        for start in range(0, len(stops_rows), 5000):
            await session.execute(insert(m.BeatVisit), stops_rows[start : start + 5000])


def write_report(context: dict[str, Any]) -> None:
    before, after = context["before"], context["after"]
    plan_week: Week = context["plan"]
    bench: pd.DataFrame = context["benchmark"]
    lines = [
        "# Territories and daily beats",
        "",
        "Generated by `pipelines/plan_beats.py`. Do not edit by hand.",
        "",
        f"**SYNTHETIC.** {' and '.join(DEMO)}, {len(plan_week.shops):,} shops from the public",
        "retail dataset. Visit frequencies, service times, speeds, shift and costs are",
        f"ASSUMPTION (parameter table). Travel is {plan.DISTANCE_LABEL}: straight line x road",
        "circuity at an assumed speed with one daytime congestion factor, because no road router",
        "is installed. Opening hours are not modelled (the shift lies inside them). One week",
        f"is planned, starting {context['first_day']:%A %d %B %Y}; every week repeats it.",
        "",
        "## Today's rule against the plan (same shops, same shift)",
        "",
        "Today's rule: current distributor (shops with none go to the nearest), salesmen take",
        "blocks of shops in code order, days are blocks in code order, each day is walked in",
        "code order. Balance is measured against the average of the same distributor, for",
        "distributors with 2 or more salesmen. The plan: min-cost distributor assignment",
        "(OR-Tools), territories by",
        "size-constrained k-means then a MILP (HiGHS), days by sweep, routes by PyVRP.",
        "",
        "| measure | today | plan |",
        "| --- | ---: | ---: |",
        *(
            f"| {k.replace('_', ' ')} ({UNITS[k]}) | {before[k]:,.2f} | {after[k]:,.2f} |"
            for k in UNITS
        ),
        "",
        "Solver status: " + "; ".join(plan_week.status) + ".",
        "",
        "Read with care: shop codes carry no location, so today's code-order rule scatters each",
        "salesman's shops and is a weak baseline; Kohinoor's real beat lists are needed for a",
        "fair comparison. Potential cannot be balanced within 10% where a few shops have very",
        "high potential (one Rangpur territory holds 11 times the average); workload balance",
        "was given priority.",
        "",
        "## Salesman targets on the new shop lists (from B6)",
        "",
        "| | B6 grouping | plan |",
        "| --- | ---: | ---: |",
        *(
            f"| {d}: Gini of salesman targets | {context['gini_before'][d]:.3f} "
            f"| {context['gini_after'][d]:.3f} |"
            for d in DEMO
        ),
        *(
            f"| {d}: salesmen flagged (target/potential 15% off average) "
            f"| {context['flags_before'][d]} | {context['flags_after'][d]} |"
            for d in DEMO
        ),
        "",
        f"Deferred visits in the plan: {len(plan_week.deferred):,}, each with a reason in",
        "`data/beats/deferred.parquet`.",
        "",
        "## Appendix: solver check on public benchmarks (PUBLIC_BENCHMARK)",
        "",
        f"PyVRP, {BENCHMARK_SECONDS} s per instance, seed {plan.SEED}. Instances and best-known",
        "costs from github.com/PyVRP/Instances (MIT; taken from CVRPLIB). Solomon costs use",
        "the DIMACS convention (one decimal).",
        "",
        "| instance | best known | PyVRP | gap | feasible |",
        "| --- | ---: | ---: | ---: | --- |",
        *(
            f"| {r.instance} | {r.best_known:,.1f} | {r.pyvrp:,.1f} | {r.gap_pct:.2f}% "
            f"| {'yes' if r.feasible else 'no'} |"
            for r in bench.itertuples()
        ),
        "",
    ]
    (ROOT / "docs" / "beats_results.md").write_text("\n".join(lines))


async def run(skip_db: bool) -> None:
    engine = make_engine(get_settings().database_url_direct.get_secret_value())
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with sessions() as session:
        params = await parameters.numbers(session, await parameters.demo_tenant(session))
    OUT.mkdir(parents=True, exist_ok=True)
    shops = demo_shops()
    log.info("%d shops", len(shops))
    after_week = optimised(shops, params)
    log.info("plan routed")
    before_week = today(shops, params)
    log.info("today's rule routed")
    for name, week in (("plan", after_week), ("today", before_week)):
        week.shops.to_parquet(OUT / f"{name}_territories.parquet")
        week.visits.to_parquet(OUT / f"{name}_visits.parquet")
        week.days.to_parquet(OUT / f"{name}_days.parquet")
    after_week.deferred.to_parquet(OUT / "deferred.parquet")
    by_after = salesman_targets(after_week)
    by_after.to_parquet(OUT / "salesman_targets.parquet")
    salesmen.fairness(by_after).to_parquet(OUT / "fairness_report.parquet")
    gini_before, flags_before = fairness_summary(
        pd.read_parquet(ROOT / "data" / "targets" / "salesman_targets.parquet")
    )
    gini_after, flags_after = fairness_summary(by_after)
    bench = benchmark()
    bench.to_parquet(OUT / "benchmark.parquet")
    log.info("benchmarks done")
    before, after = metrics(before_week, params), metrics(after_week, params)
    pd.DataFrame({"today": before, "plan": after}).rename_axis("metric").reset_index().assign(
        unit=lambda t: t["metric"].map(UNITS), source_label=LABEL
    ).to_parquet(OUT / "metrics.parquet")
    month = pd.Timestamp(by_after["month"].iat[0])
    first_day = month + pd.Timedelta(days=(5 - month.weekday()) % 7)  # first Saturday
    write_report(
        {"before": before, "after": after, "plan": after_week, "benchmark": bench,
         "gini_before": gini_before, "gini_after": gini_after, "first_day": first_day,
         "flags_before": flags_before, "flags_after": flags_after}
    )  # fmt: skip
    if not skip_db:
        await store(sessions, after_week, shops, first_day, params["service_minutes"])
    await engine.dispose()
    log.info("wrote data/beats, docs/beats_results.md%s", "" if skip_db else " and the tables")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--skip-db", action="store_true")
    args = parser.parse_args()
    logging.basicConfig(format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
    log.setLevel(logging.INFO)
    asyncio.run(run(args.skip_db))


if __name__ == "__main__":
    main()
