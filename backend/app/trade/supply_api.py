"""The supply network for the hotspot, distribution and route maps (`GET /trade/supply-map`). Read only, management only."""
from datetime import date

from fastapi import APIRouter, Depends

from app.clock import today
from app.db import get_engine
from app.security import CompanyCtx, company
from app.trade import supply

router = APIRouter()


@router.get("/supply-map")
def supply_map(paths: bool = False, c: CompanyCtx = Depends(company), day: date = Depends(today)):
    """Factory, planned warehouses, dealers and shops with their real links. `paths` adds the stored road lines."""
    with get_engine().connect() as conn:
        net = supply.load(conn, c.id, day)
    if not paths:
        for leg in [d["factory_leg"] for d in net["dealers"]] + [s["dealer_leg"] for s in net["shops"]]:
            if leg:
                leg["path"] = None
    return net
