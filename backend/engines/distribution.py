"""Distribution network (spec 6.3, redesigned at the user's request on 2026-12-15): from the factory to every place.

A place is an upazila or city corporation with forecast demand. The engine prices every way to serve each place and a
HiGHS MILP picks, at minimum monthly cost:
- a few places that get a warehouse, and for each whether it is rented, built (own), a shared 3PL warehouse or a full 3PL;
- for every place: direct courier from the factory, a local distributor, or delivery from one open warehouse.
Constraints: one way per place; a place uses only an open warehouse within the last-mile radius; one kind per site;
direct volume within courier capacity; monthly and capex budgets; at most `max_sites` warehouses if set.
Pure module. Every cost line carries the tag of the cost items it uses; a line using any `quote_needed` item is
`quote_needed`. Volumes come from the forecast (P50 for running costs, P90 for space).
Simplifications (all stated in the output):
- line-haul to a warehouse is costed per kg (fractional trips), because the warehouse pools its places; a distributor
  gets its own trips, rounded up.
- warehouse space is linear above a minimum unit paid once per open site; staff beyond the minimum is fractional in the
  optimiser and rounded up in the reported site cost.
- factory-to-place km = straight line x road detour factor (the road graph covers Sylhet Division only).
- own warehouse monthly cost = capex financing + building depreciation + maintenance (land is not depreciated).
"""
from __future__ import annotations

import math
import time
from dataclasses import dataclass, field

import numpy as np
import numpy_financial as npf
import pandas as pd
from scipy.optimize import Bounds, LinearConstraint, milp
from scipy.sparse import coo_matrix

COURIERS = ("paperfly", "pathao", "redx", "steadfast", "epns")
RATE_KEY = {"sme_loan": "finance.sme_loan_rate_pct", "bb_refinance": "finance.bb_refinance_rate_pct",
            "own_cash": "finance.sme_loan_rate_pct"}  # own cash: the loan rate is the opportunity cost
OWN_KEYS = ["warehouse.own.build_per_sqft", "warehouse.own.land_per_sqft", "warehouse.own.land_footprint_factor",
            "warehouse.own.registration_pct"]
RENT = "warehouse.rented_godown.rent_per_sqft_month"
DEPOSIT = "warehouse.rented_godown.deposit_months"
STAFF = "warehouse.staff_monthly_cost"
STORAGE = "warehouse.shared_3pl.storage_per_pallet_month"


@dataclass
class Place:
    id: str
    name: str
    district: str
    zone: str
    lon: float
    lat: float
    units_day_p50: float
    units_day_p90: float
    value_day: float          # BDT at PTR
    cogs_day: float
    kg_day: float
    cases_day: float
    shops: int
    orders_month: float
    haor_share: float
    factory_km: float
    potential: float | None = None    # mean hotspot potential over products (0-100)
    hotspot: str | None = None        # best-ranked hotspot in this place


@dataclass
class Plan:
    mode: dict                # place id -> direct | local_distributor | warehouse kind
    site: dict                # place id -> site place id (warehouse modes)
    sites: dict               # site place id -> kind
    monthly: float            # optimiser objective (before exact site sizing)
    capex: float
    status: str
    gap: float | None
    seconds: float
    method: str


@dataclass
class DistributionResult:
    places: pd.DataFrame
    sites: pd.DataFrame
    lines: pd.DataFrame       # place_id (or "site:<id>"), component, monthly_bdt, tag, keys
    plan: Plan
    totals: dict
    savings: dict
    sensitivity: pd.DataFrame
    banner: str | None
    meta: dict = field(default_factory=dict)


class Costs:
    """Cost lookups that remember which items (and tags) each line used."""

    def __init__(self, costs: dict):
        self.c = costs

    def get(self, key: str) -> tuple[float, str]:
        item = self.c.get(key)
        if item is None:
            raise KeyError(f"cost item {key} is missing: add it to config/costs.yaml and run `python -m etl.costs`")
        v = item["value"]
        if v is None:
            if item.get("value_min") is None or item.get("value_max") is None:
                return math.nan, item["tag"]
            v = (float(item["value_min"]) + float(item["value_max"])) / 2
        return float(v), item["tag"]


def _tag(tags) -> str:
    tags = set(tags)
    for t in ("quote_needed", "estimated", "simulated", "benchmark"):
        if t in tags:
            return t
    return "real"


class _Lines:
    def __init__(self, cost: Costs):
        self.cost, self.rows = cost, []

    def add(self, component: str, keys: list[str], fn, extra_tags=()):
        vals = [self.cost.get(k) for k in keys]
        self.rows.append(dict(component=component, monthly_bdt=float(fn(*[v for v, _ in vals])),
                              tag=_tag([t for _, t in vals] + list(extra_tags)), keys=keys))


@dataclass
class Ctx:
    cost: Costs
    cfg: dict
    rate_key: str
    rate: float
    fuel_adj: float
    data_tag: str

    @classmethod
    def make(cls, costs: dict, cfg: dict, profile: dict, fuel: float = 1.0, rate_pct: float | None = None) -> "Ctx":
        cost = Costs(costs)
        rk = RATE_KEY.get(profile.get("financing_option") or "sme_loan")
        rate = (rate_pct if rate_pct is not None else cost.get(rk)[0]) / 100
        fa = 1 - cfg["fuel_share_of_trip"] + cfg["fuel_share_of_trip"] * fuel
        return cls(cost, cfg, rk, rate, fa, profile.get("_data_tag", "estimated"))

    def own_per_sqft(self) -> tuple[float, float]:
        """(capex per sqft, monthly cost per sqft) of an own warehouse."""
        build, land, foot, reg = (self.cost.get(k)[0] for k in OWN_KEYS)
        d = self.cfg["dcf"]
        cps = build + foot * land * (1 + reg / 100)
        return cps, (cps * self.rate / 12 + build / d["building_life_years"] / 12
                     + build * d["maintenance_pct_of_build"] / 100 / 12)


def place_sqft(p: Place, kind: str, cfg: dict) -> float:
    """Warehouse floor space this place's stock needs (P90 cover over P50 days), fractional."""
    sd = cfg["stock_days"].get(kind, 0)
    return (sd * p.cases_day * p.units_day_p90 / max(p.units_day_p50, 1e-9) / cfg["cases_per_pallet"]
            * cfg["sqft_per_pallet"])


def place_cost(p: Place, mode: str, x: Ctx, site_factory_km: float | None = None, lastmile_km: float = 0.0) -> dict:
    """Monthly running cost lines of serving one place one way. Warehouse space and staff are priced per site."""
    cfg, D = x.cfg, x.cfg["days_per_month"]
    kg_m, cases_m, value_m = p.kg_day * D, p.cases_day * D, p.value_day * D
    L = _Lines(x.cost)
    sd = cfg["stock_days"].get(mode, 0)
    keys, pay = cfg["linehaul_cost_keys"], cfg["truck_payload_kg"]

    def linehaul(km: float, pooled: bool, label: str):
        f = km / cfg["linehaul_reference_km"] * x.fuel_adj

        def trips(cap):
            if pooled:
                return kg_m / (cap * cfg["truck_fill"])
            return math.ceil(kg_m / (cap * cfg["truck_fill"])) if kg_m > 0 else 0
        L.add(label, [keys["covered_van_5t"], keys["covered_van_3t"]],
              lambda c5, c3: min(trips(pay["covered_van_5t"]) * c5, trips(pay["covered_van_3t"]) * c3) * f)
        L.add("Loading and unloading labour", ["labour.loading_factory", "labour.unloading_depot"],
              lambda a, b: cases_m * (a + b))

    def damage(key):
        L.add("Damage and returns", [key], lambda v: v / 100 * value_m, extra_tags=[x.data_tag])

    if mode == "direct":
        orders = max(p.orders_month, 1e-9)
        kg_o, best = kg_m / orders, None
        for cname in COURIERS:
            ks = [f"courier.{cname}.first_kg", f"courier.{cname}.extra_kg", f"courier.{cname}.cod_pct"]
            v = [x.cost.get(k)[0] for k in ks]
            if any(math.isnan(u) for u in v):
                continue  # this courier lacks a needed rate (quote_needed without a range)
            total = p.orders_month * (v[0] + max(0.0, kg_o - 1) * v[1]) + v[2] / 100 * value_m
            if best is None or total < best[0]:
                best = (total, ks, cname)
        if best is None:
            raise ValueError("no courier has all the rates it needs (first kg, extra kg, COD)")
        L.add(f"Courier from factory ({best[2]})", best[1], lambda *_: best[0])
        damage("returns.damage_pct_courier")
    elif mode == "local_distributor":
        linehaul(p.factory_km, False, "Truck from factory to distributor")
        L.add("Distributor margin", ["distributor.effective_margin_pct"], lambda m: m / 100 * value_m,
              extra_tags=[x.data_tag])
        L.add("Distributor supervisor (share)", ["field.supervisor_monthly_cost"],
              lambda s: s / cfg["distributor_places_per_supervisor"])
        damage("returns.damage_pct_distributor")
    elif mode in cfg["warehouse_kinds"]:
        linehaul(site_factory_km, True, "Truck from factory to warehouse (pooled)")
        L.add("Stock held (inventory carrying)", [x.rate_key], lambda _: sd * p.cogs_day * x.rate / 12,
              extra_tags=[x.data_tag])
        if mode in ("shared_warehouse", "full_3pl"):
            L.add("3PL handling", ["warehouse.shared_3pl.handling_per_case"], lambda h: cases_m * h)
        if mode == "full_3pl":
            L.add("3PL delivery to shops", ["lastmile.3pl_per_drop"], lambda d: p.orders_month * d)
        else:
            L.add("Van from warehouse to shops", ["lastmile.van_per_day"],
                  lambda v: p.orders_month / cfg["drops_per_van_day"] * v
                  * (1 + 2 * lastmile_km / cfg["van_km_per_day"]) * x.fuel_adj)
        damage("returns.damage_pct_warehouse")
    else:
        raise ValueError(mode)
    if p.haor_share > 0:
        share = cfg["monsoon"]["months_per_year"] / 12
        if mode != "local_distributor":
            L.add("Monsoon boat delivery (haor)", ["boat.haor_per_case"], lambda b: p.haor_share * cases_m * b * share)
        if sd:
            L.add("Monsoon buffer stock", [x.rate_key],
                  lambda _: cfg["monsoon"]["buffer_days"] * p.cogs_day * x.rate / 12 * share * p.haor_share,
                  extra_tags=[x.data_tag])
    monthly = sum(r["monthly_bdt"] for r in L.rows)
    return dict(lines=L.rows, monthly=monthly, sqft=place_sqft(p, mode, cfg) if sd else 0.0,
                quote_needed=any(r["tag"] == "quote_needed" for r in L.rows), feasible=not math.isnan(monthly))


def site_cost(kind: str, sqft: float, x: Ctx, exact: bool = True) -> dict:
    """Space and staff of one open site holding `sqft` of stock. exact=False gives the optimiser's linear pieces:
    fixed monthly and capex for the minimum unit, and monthly and capex per sqft above it."""
    cfg = x.cfg
    if kind in ("shared_warehouse", "full_3pl"):
        min_sqft = cfg["min_3pl_pallets"] * cfg["sqft_per_pallet"]
        st = x.cost.get(STORAGE)[0]
        if not exact:
            return dict(fixed=cfg["min_3pl_pallets"] * st, capex=0.0, min_sqft=min_sqft,
                        per_sqft=st / cfg["sqft_per_pallet"], capex_per_sqft=0.0)
        pallets = max(cfg["min_3pl_pallets"], math.ceil(sqft / cfg["sqft_per_pallet"]))
        L = _Lines(x.cost)
        L.add("3PL storage", [STORAGE], lambda s: pallets * s)
        return dict(lines=L.rows, monthly=sum(r["monthly_bdt"] for r in L.rows), capex=0.0,
                    sqft=pallets * cfg["sqft_per_pallet"], staff=0)
    staff_cost = x.cost.get(STAFF)[0]
    min_sqft = cfg["min_warehouse_sqft"]
    if kind == "rented_warehouse":
        rent, months = x.cost.get(RENT)[0], x.cost.get(DEPOSIT)[0]
        per, cps = rent * (1 + months * x.rate / 12), 0.0
    else:
        cps, per = x.own_per_sqft()
    if not exact:
        return dict(fixed=min_sqft * per + cfg["min_staff"] * staff_cost, capex=min_sqft * cps, min_sqft=min_sqft,
                    per_sqft=per + staff_cost / cfg["sqft_per_staff"], capex_per_sqft=cps)
    area = max(min_sqft, math.ceil(sqft / 100) * 100)
    staff = max(cfg["min_staff"], math.ceil(area / cfg["sqft_per_staff"]))
    L = _Lines(x.cost)
    if kind == "rented_warehouse":
        L.add("Warehouse rent", [RENT], lambda r: area * r)
        L.add("Rent deposit financing", [RENT, DEPOSIT], lambda r, m: area * r * m * x.rate / 12)
    else:
        L.add("Own warehouse: financing, depreciation, maintenance", OWN_KEYS + [x.rate_key], lambda *_: area * per)
    L.add("Warehouse staff", [STAFF], lambda s: staff * s)
    return dict(lines=L.rows, monthly=sum(r["monthly_bdt"] for r in L.rows), capex=area * cps, sqft=area, staff=staff)


def options(places: list[Place], km: np.ndarray, x: Ctx) -> list[list[dict]]:
    """Every way to serve every place: mode, site index (warehouse modes) and its cost."""
    cfg = x.cfg
    out = []
    for i, p in enumerate(places):
        ways = [dict(mode=m, site=None, **place_cost(p, m, x)) for m in cfg["modes"]]
        for j, s in enumerate(places):
            if km[j, i] > cfg["max_lastmile_km"]:
                continue
            for k in cfg["warehouse_kinds"]:
                if k == "full_3pl" and km[j, i] > cfg["max_3pl_delivery_km"]:
                    continue
                ways.append(dict(mode=k, site=j, **place_cost(p, k, x, s.factory_km, float(km[j, i]))))
        out.append([w for w in ways if w["feasible"]])
    return out


def solve(places: list[Place], km: np.ndarray, x: Ctx, profile: dict, ways: list[list[dict]] | None = None) -> Plan:
    """MILP: pick open sites (and their kind) and one way per place. Fallback without warehouses if HiGHS fails."""
    cfg = x.cfg
    ways = ways if ways is not None else options(places, km, x)
    kinds = cfg["warehouse_kinds"]
    P, K = len(places), len(kinds)
    lin = {k: site_cost(k, 0, x, exact=False) for k in kinds}
    nx, ny = sum(len(w) for w in ways), P * K
    n = nx + 2 * ny                      # x (ways), y (site open), e (sqft above the minimum unit)
    c, cap = np.zeros(n), np.zeros(n)
    integ = np.ones(n)
    integ[nx + ny:] = 0
    ub = np.ones(n)
    ub[nx + ny:] = np.inf
    rows, cols, vals, lo, hi = [], [], [], [], []

    def row(entries, lo_, hi_):
        r = len(lo)
        for col_, v in entries:
            rows.append(r)
            cols.append(col_)
            vals.append(v)
        lo.append(lo_)
        hi.append(hi_)

    def yi(j, k):
        return nx + j * K + kinds.index(k)

    def ei(j, k):
        return nx + ny + j * K + kinds.index(k)

    for j in range(P):
        for k in kinds:
            c[yi(j, k)], cap[yi(j, k)] = lin[k]["fixed"], lin[k]["capex"]
            c[ei(j, k)], cap[ei(j, k)] = lin[k]["per_sqft"], lin[k]["capex_per_sqft"]
    idx, space, direct = [], {}, []
    col = 0
    for i, ws in enumerate(ways):
        mine = []
        for w in ws:
            c[col] = w["monthly"]
            mine.append(col)
            if w["site"] is not None:
                row([(col, 1), (yi(w["site"], w["mode"]), -1)], -np.inf, 0)
                space.setdefault((w["site"], w["mode"]), []).append((col, w["sqft"]))
            if w["mode"] == "direct":
                direct.append((col, places[i].units_day_p90))
            col += 1
        idx.append(mine)
        row([(m, 1) for m in mine], 1, 1)
    for j in range(P):
        row([(yi(j, k), 1) for k in kinds], -np.inf, 1)
        for k in kinds:
            ent = space.get((j, k), [])
            if not ent:
                ub[yi(j, k)] = ub[ei(j, k)] = 0
                continue
            row(ent + [(yi(j, k), -lin[k]["min_sqft"]), (ei(j, k), -1)], -np.inf, 0)
    dcap = (cfg.get("capacity_units_day") or {}).get("direct")
    if dcap is not None and direct:
        row(direct, -np.inf, float(dcap))
    if cfg.get("max_sites") is not None:
        row([(nx + q, 1) for q in range(ny)], -np.inf, int(cfg["max_sites"]))
    mb, cb = profile.get("monthly_budget_bdt"), profile.get("capex_budget_bdt")
    if mb:
        row([(q, c[q]) for q in np.flatnonzero(c)], -np.inf, float(mb))
    if cb is not None and cb != "":
        row([(q, cap[q]) for q in np.flatnonzero(cap)], -np.inf, float(cb))
    A = coo_matrix((vals, (rows, cols)), shape=(len(lo), n)).tocsr()
    t = time.time()
    res = milp(c, constraints=LinearConstraint(A, lo, hi), integrality=integ, bounds=Bounds(np.zeros(n), ub),
               options={"time_limit": cfg["time_limit_s"], "disp": False})
    if res.x is not None and res.status in (0, 1):
        xv = res.x
        mode, site, sites = {}, {}, {}
        for i, mine in enumerate(idx):
            w = ways[i][int(np.argmax(xv[mine]))]
            mode[places[i].id] = w["mode"]
            if w["site"] is not None:
                site[places[i].id] = places[w["site"]].id
                sites[places[w["site"]].id] = w["mode"]
        status = "optimal" if res.status == 0 else "time limit: best plan found"
        return Plan(mode, site, sites, float(res.fun), float(cap @ xv), status,
                    float(getattr(res, "mip_gap", 0.0) or 0.0), round(time.time() - t, 3), "HiGHS MILP")
    # fallback: no warehouses, each place its cheapest way without one (budgets may be broken: said in the status)
    best = [min((w for w in ways[i] if w["site"] is None), key=lambda w: w["monthly"]) for i in range(P)]
    return Plan({p.id: best[i]["mode"] for i, p in enumerate(places)}, {}, {}, sum(w["monthly"] for w in best), 0.0,
                f"fallback without warehouses ({res.message})", None, round(time.time() - t, 3), "greedy fallback")


def dcf(sqft: float, x: Ctx) -> dict:
    """Own vs rent for one site of this size: 15-year incremental cash flows, NPV, IRR, break-even rent."""
    d = x.cfg["dcf"]
    build, land, foot, reg = (x.cost.get(k)[0] for k in OWN_KEYS)
    rent, dep_m = x.cost.get(RENT)[0], x.cost.get(DEPOSIT)[0]
    capex = sqft * build + sqft * foot * land * (1 + reg / 100)
    Y, rate = d["years"], x.rate

    def flows(r):
        deposit = sqft * r * dep_m
        cf = [-capex + deposit]
        for t in range(1, Y + 1):
            cf.append(sqft * r * 12 * (1 + d["rent_growth_pct"] / 100) ** (t - 1)
                      - sqft * build * d["maintenance_pct_of_build"] / 100)
        terminal = (sqft * foot * land * (1 + d["land_appreciation_pct"] / 100) ** Y
                    + sqft * build * max(0, 1 - Y / d["building_life_years"]))
        cf[-1] += terminal - deposit
        return cf

    cf = flows(rent)
    npv = float(npf.npv(rate, cf))
    irr = npf.irr(cf)
    lo, hi = 0.0, rent * 20
    for _ in range(60):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if npf.npv(rate, flows(mid)) < 0 else (lo, mid)
    tags = {x.cost.c[k]["tag"] for k in OWN_KEYS[:2] + [RENT]}
    return dict(sqft=sqft, capex_bdt=round(capex), years=Y, discount_rate_pct=round(rate * 100, 2),
                npv_own_minus_rent_bdt=round(npv),
                irr_pct=None if irr is None or np.isnan(irr) else round(float(irr) * 100, 2),
                break_even_rent_bdt_sqft_month=round((lo + hi) / 2, 2), current_rent_bdt_sqft_month=rent,
                cash_flows_bdt=[round(v) for v in cf], verdict="own" if npv > 0 else "rent", tag=_tag(tags))


def scale(places: list[Place], f: float) -> list[Place]:
    vol = ("units_day_p50", "units_day_p90", "value_day", "cogs_day", "kg_day", "cases_day", "orders_month")
    return [Place(**{k: (v * f if k in vol else v) for k, v in p.__dict__.items()}) for p in places]


def evaluate(places: list[Place], km: np.ndarray, costs: dict, cfg: dict, profile: dict, fuel: float = 1.0,
             rate_pct: float | None = None):
    """Solve, then size and price every open site exactly. Returns (plan, places, sites, lines, totals, ways)."""
    x = Ctx.make(costs, cfg, profile, fuel, rate_pct)
    ways = options(places, km, x)
    plan = solve(places, km, x, profile, ways)
    pos = {p.id: i for i, p in enumerate(places)}
    chosen = {p.id: next(w for w in ways[i] if w["mode"] == plan.mode[p.id] and w["site"] == pos.get(plan.site.get(p.id)))
              for i, p in enumerate(places)}
    site_rows, lines, share = [], [], {}
    for sid, kind in plan.sites.items():
        served = [pid for pid, s in plan.site.items() if s == sid]
        need = sum(chosen[pid]["sqft"] for pid in served)
        sc = site_cost(kind, need, x)
        s = places[pos[sid]]
        row = dict(site_id=sid, name=s.name, district=s.district, lon=s.lon, lat=s.lat, kind=kind,
                   sqft=sc["sqft"], staff=sc["staff"], places=len(served),
                   place_names=", ".join(places[pos[q]].name for q in served),
                   units_day=round(sum(places[pos[q]].units_day_p50 for q in served), 1),
                   factory_km=round(s.factory_km), monthly_bdt=round(sc["monthly"]), capex_bdt=round(sc["capex"]),
                   tag=_tag([ln["tag"] for ln in sc["lines"]]))
        d = dcf(max(x.cfg["min_warehouse_sqft"], sc["sqft"]), x)   # rent vs build here, at the size it would need
        row.update(npv_own_minus_rent_bdt=d["npv_own_minus_rent_bdt"], irr_pct=d["irr_pct"],
                   break_even_rent=d["break_even_rent_bdt_sqft_month"], own_or_rent=d["verdict"],
                   dcf_sqft=d["sqft"], dcf_capex_bdt=d["capex_bdt"], dcf_tag=d["tag"])
        site_rows.append(row)
        lines += [dict(place_id=f"site:{sid}", **ln) for ln in sc["lines"]]
        for pid in served:   # each place carries a share of its site's space and staff, by the space it needs
            share[pid] = (sc["monthly"] * (chosen[pid]["sqft"] / need if need else 1 / len(served)), sc["lines"], sid)
    place_rows = []
    for i, p in enumerate(places):
        w = chosen[p.id]
        alt = {m: next((v["monthly"] for v in ways[i] if v["mode"] == m and v["site"] is None), None)
               for m in cfg["modes"]}
        monthly, tags = w["monthly"], [ln["tag"] for ln in w["lines"]]
        lines += [dict(place_id=p.id, **ln) for ln in w["lines"]]
        if p.id in share:
            amt, sl, sid = share[p.id]
            monthly += amt
            t = _tag([ln["tag"] for ln in sl])
            tags.append(t)
            lines.append(dict(place_id=p.id, component=f"Share of the warehouse at {places[pos[sid]].name}",
                              monthly_bdt=amt, tag=t, keys=sorted({k for ln in sl for k in ln["keys"]})))
        sid = plan.site.get(p.id)
        place_rows.append(dict(
            place_id=p.id, name=p.name, district=p.district, zone=p.zone, lon=p.lon, lat=p.lat,
            units_day=round(p.units_day_p50, 1), units_day_p90=round(p.units_day_p90, 1), shops=p.shops,
            orders_month=round(p.orders_month, 1), haor_share=round(p.haor_share, 3), potential=p.potential,
            hotspot=p.hotspot, factory_km=round(p.factory_km), mode=w["mode"], site_id=sid,
            site_name=None if sid is None else places[pos[sid]].name,
            lastmile_km=None if sid is None else round(float(km[pos[sid], i]), 1),
            monthly_bdt=round(monthly),
            bdt_per_unit=round(monthly / max(p.units_day_p50 * cfg["days_per_month"], 1e-9), 2),
            direct_bdt=None if alt.get("direct") is None else round(alt["direct"]),
            distributor_bdt=None if alt.get("local_distributor") is None else round(alt["local_distributor"]),
            tag=_tag(tags), quote_needed="quote_needed" in tags))
    pr, sr = pd.DataFrame(place_rows), pd.DataFrame(site_rows)
    totals = dict(monthly_bdt=round(float(pr.monthly_bdt.sum())) if len(pr) else 0,
                  capex_bdt=round(float(sr.capex_bdt.sum())) if len(sr) else 0, sites=len(sr), places=len(pr),
                  units_day=round(float(pr.units_day.sum()), 1) if len(pr) else 0)
    return plan, pr, sr, pd.DataFrame(lines), totals, ways


def run(places: list[Place], km: np.ndarray, costs: dict, cfg: dict, profile: dict, data_tag: str = "estimated",
        unserved: pd.DataFrame | None = None) -> DistributionResult:
    profile = dict(profile, _data_tag=data_tag)
    plan, pr, sr, lines, totals, ways = evaluate(places, km, costs, cfg, profile)
    cur = profile.get("current_distribution")
    base_mode = cur if cur in cfg["modes"] else "direct"
    base = [next((w["monthly"] for w in ws if w["mode"] == base_mode and w["site"] is None), None) for ws in ways]
    base_total = None if any(b is None for b in base) else sum(base)
    savings = dict(compared_with=base_mode, compared_with_is_current=cur == base_mode,
                   baseline_monthly_bdt=None if base_total is None else round(base_total),
                   chosen_monthly_bdt=totals["monthly_bdt"],
                   monthly_saving_bdt=None if base_total is None else round(base_total - totals["monthly_bdt"]),
                   saving_pct=None if not base_total else
                   round((base_total - totals["monthly_bdt"]) / base_total * 100, 1))
    used = {k for ks, t in zip(lines["keys"], lines["tag"]) if t == "quote_needed" for k in ks} if len(lines) else set()
    qn = sorted(k for k in used if costs.get(k, {}).get("tag") == "quote_needed")
    banner = ("Confirm with real quotes: the chosen plan depends on " + ", ".join(qn)) if qn else None
    sens = sensitivity(places, km, costs, cfg, profile)
    return DistributionResult(pr, sr, lines, plan, totals, savings, sens, banner, meta=dict(
        data_tag=data_tag, unserved=[] if unserved is None else unserved.to_dict("records"),
        simplifications=__doc__.split("Simplifications (all stated in the output):")[1].strip()))


def sensitivity(places, km, costs, cfg, profile) -> pd.DataFrame:
    lo, hi = cfg["volume_range_units_day"]
    total = sum(p.units_day_p50 for p in places) or 1.0
    rows = []
    for v in np.geomspace(lo, hi, cfg["sensitivity_points"]):
        plan, _, sr, _, tot, _ = evaluate(scale(places, v / total), km, costs, cfg, profile)
        kinds = sr.kind.value_counts().to_dict() if len(sr) else {}
        rows.append(dict(units_day=round(float(v)), monthly_bdt=tot["monthly_bdt"],
                         bdt_per_unit=round(tot["monthly_bdt"] / (v * cfg["days_per_month"]), 2),
                         sites=tot["sites"], own_sites=int(kinds.get("own_warehouse", 0)),
                         rented_sites=int(kinds.get("rented_warehouse", 0)), status=plan.status))
    return pd.DataFrame(rows)


def place_inputs(forecast_agg: pd.DataFrame, products: pd.DataFrame, sales: pd.DataFrame, shops: pd.DataFrame,
                 cells: pd.DataFrame, units: pd.DataFrame, cfg: dict, factory: tuple[float, float],
                 hotspot_units: pd.DataFrame | None = None, hotspot_top: pd.DataFrame | None = None
                 ) -> tuple[list[Place], pd.DataFrame]:
    """Places with forecast demand (upazila level), and upazilas with hotspot potential but no demand yet."""
    from engines.roads import haversine_km
    fa = forecast_agg[(forecast_agg.kind == "forecast") & (forecast_agg.level == "upazila")]
    pr = products.set_index("product_id")
    per = fa[fa.product_id != 0].copy()
    per["cogs"] = per.p50 * per.product_id.map(pr.cogs.astype(float)).fillna(0)
    per["kg"] = per.p50 * per.product_id.map(pr.weight_g.astype(float)).fillna(cfg["kg_per_unit_default"] * 1000) / 1000
    per["cases"] = per.p50 / per.product_id.map(pr.case_size.astype(float)).fillna(cfg["units_per_case_default"])
    wk = per.week_start.nunique() or 1
    by = per.groupby("unit_id")[["p50", "value_p50", "cogs", "kg", "cases"]].sum() / (7 * wk)
    tot = fa[fa.product_id == 0].groupby("unit_id")[["p50", "p90"]].sum() / (7 * wk)
    last = sales.week_start.max()
    rec = sales[(sales.week_start > last - pd.Timedelta(weeks=13)) & (sales.qty > 0)]
    sh = shops.set_index("shop_id")
    rec = rec.assign(up=rec.shop_id.map(sh.upazila_id),
                     haor=rec.shop_id.map(sh.h3.map(cells.haor_flag).fillna(0).astype(bool)).fillna(False))
    orders = rec[["shop_id", "week_start", "up"]].drop_duplicates().groupby("up").size() / 13 * 4.33
    u = units.set_index("id")
    # a place sits where its sales are: the sales-weighted mean of its shops (the centroid if no shop has a point)
    w = rec.groupby("shop_id").value.sum()
    pts = sh.loc[sh.index.intersection(w.index)].assign(w=w)
    pts = pts[pts.lon.notna()]
    loc = {k: (float(np.average(d.lon, weights=d.w + 1e-9)), float(np.average(d.lat, weights=d.w + 1e-9)))
           for k, d in pts.groupby("upazila_id")}
    pot = best = None
    if hotspot_units is not None and len(hotspot_units):
        hu = hotspot_units[hotspot_units.level == "upazila"]
        pot = hu.groupby("unit_id").potential.mean()
    if hotspot_top is not None and len(hotspot_top):
        ht = hotspot_top[hotspot_top.kind == "hotspot"].assign(up=lambda d: d.h3.map(cells.upazila_id))
        best = ht.sort_values("rank").drop_duplicates("up").set_index("up").label
    fx, fy = factory

    def fkm(lon, lat):
        return float(haversine_km(fx, fy, lon, lat)) * cfg["road_detour"]

    def district(uid):
        return str(u.name.get(u.district_id[uid], "")) if u.district_id[uid] in u.index else ""

    out = []
    for uid in sorted(by.index):
        if uid not in u.index:
            continue
        r = rec[rec.up == uid]
        lon, lat = loc.get(uid, (float(u.lon[uid]), float(u.lat[uid])))
        out.append(Place(
            id=uid, name=str(u.name[uid]), district=district(uid), zone=str(u.zone[uid] or ""),
            lon=lon, lat=lat, units_day_p50=float(by.loc[uid, "p50"]),
            units_day_p90=float(tot.p90.get(uid, by.loc[uid, "p50"])), value_day=float(by.loc[uid, "value_p50"]),
            cogs_day=float(by.loc[uid, "cogs"]), kg_day=float(by.loc[uid, "kg"]), cases_day=float(by.loc[uid, "cases"]),
            shops=int(r.shop_id.nunique()),
            orders_month=float(orders.get(uid, r.shop_id.nunique() * cfg["orders_per_shop_month"])),
            haor_share=float(r[r.haor].qty.sum() / max(r.qty.sum(), 1)), factory_km=fkm(lon, lat),
            potential=None if pot is None or uid not in pot.index else round(float(pot[uid]), 1),
            hotspot=None if best is None or uid not in best.index else str(best[uid])))
    unserved = pd.DataFrame()
    if pot is not None:
        have = {p.id for p in out}
        rest = [k for k in pot.sort_values(ascending=False).index if k not in have and k in u.index]
        unserved = pd.DataFrame([dict(place_id=k, name=str(u.name[k]), district=district(k), lon=float(u.lon[k]),
                                      lat=float(u.lat[k]), potential=round(float(pot[k]), 1),
                                      hotspot=None if best is None or k not in best.index else str(best[k]),
                                      factory_km=round(fkm(u.lon[k], u.lat[k])))
                                 for k in rest])
    return out, unserved


def road_km(lon: np.ndarray, lat: np.ndarray, roads_cfg_json: str, detour: float, max_km: float = 0.0
            ) -> tuple[np.ndarray, str, dict]:
    """Road km between points (OSRM or the road graph); straight line x detour where there is no road path or no graph.
    Also the map line of every pair up to max_km apart: the what-if can pick any of them as warehouse and place."""
    from engines import roads
    straight = roads.haversine_km(lon[:, None], lat[:, None], lon[None, :], lat[None, :]) * detour
    try:
        net = roads.network("normal", roads_cfg_json, "[]", "km")
        km = net.times(lon, lat).astype(float)
        src = roads.SOURCE[net.provider]
        pairs = [(i, j) for i, j in np.argwhere(km <= max_km).tolist() if i != j]
        lines = {k: v for k, v in net.paths(lon, lat, pairs).items() if v}
    except FileNotFoundError:
        return straight, f"straight line x {detour}", {}
    bad = ~np.isfinite(km)
    km[bad] = straight[bad]
    note = f" (straight line x {detour} for {int(bad.sum())} pairs without a road path)" if bad.any() else ""
    return km, src + note, lines
