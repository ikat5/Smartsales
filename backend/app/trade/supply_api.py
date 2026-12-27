"""The supply network for the hotspot, distribution and route maps (`GET /trade/supply-map`). Read only, management only."""
from datetime import date

from fastapi import APIRouter, Depends

from app.clock import today
from app.db import get_engine
from app.road_lines import roads_through
from app.security import CompanyCtx, company
from app.trade import supply
from app.trade.dealer_map import _polyline_km

router = APIRouter()


@router.get("/supply-map")
def supply_map(paths: bool = False, c: CompanyCtx = Depends(company), day: date = Depends(today)):
    """Factory, planned warehouses, dealers and shops with their real links. `paths` adds the road lines: the stored ones, and
    from the road server those that are missing (the factory is outside our own road graph)."""
    with get_engine().connect() as conn:
        net = supply.load(conn, c.id, day)
    if not paths:
        for leg in [d["factory_leg"] for d in net["dealers"]] + [s["dealer_leg"] for s in net["shops"]]:
            if leg:
                leg["path"] = None
        return net
    f, at = net["factory"], {d["id"]: (d["lon"], d["lat"]) for d in net["dealers"]}
    legs = [(d["factory_leg"], (f["lon"], f["lat"]), at[d["id"]]) for d in net["dealers"] if d["shops"]] \
        + [(s["dealer_leg"], at.get(s["dealer_id"]), (s["lon"], s["lat"])) for s in net["shops"]]
    legs = [x for x in legs if x[0] and x[0]["path"] is None]
    for (leg, *_), line in zip(legs, roads_through([[a, b] for _, a, b in legs])):
        if line:
            leg.update(path=line, kind=supply.ROAD, km=round(_polyline_km([[y, x] for x, y in line]), 1))
    return net
