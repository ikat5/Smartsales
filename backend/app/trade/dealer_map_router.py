"""B7 (FR-RTE-03): Dealer supply map endpoint (`GET /trade/dealer/map`)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import text

from app.db import get_engine
from app.road_lines import roads_through
from app.security import CompanyCtx, assert_own_dealer, company_for
from app.trade.dealer_map import build_dealer_map, load_local_road_network, road_line_from_network

router = APIRouter()


@router.get("/dealer/map")
def get_dealer_map(
    dealer_id: int | None = Query(None, gt=0),
    c: CompanyCtx = Depends(company_for("company_user", "dealer")),
):
    """Return the dealer's assigned markets, routes and ordered shops for the supply map."""
    if c.principal.role == "dealer":
        target_id = c.principal.dealer_id if dealer_id is None else dealer_id
        assert_own_dealer(c.principal, target_id)
    else:
        if dealer_id is None:
            raise HTTPException(422, "dealer_id is required for company management.")
        target_id = dealer_id

    with get_engine().connect() as conn:
        dealer_row = conn.execute(
            text(
                "select id, code, name, area, phone, address, source_tag "
                "from dealers where company_id = :cid and id = :did"
            ),
            {"cid": c.id, "did": target_id},
        ).mappings().first()
        if dealer_row is None:
            raise HTTPException(404, "Dealer not found.")

        markets = [
            dict(r)
            for r in conn.execute(
                text(
                    "select id, name, dealer_id, source_tag "
                    "from markets where company_id = :cid and dealer_id = :did "
                    "order by name, id"
                ),
                {"cid": c.id, "did": target_id},
            ).mappings()
        ]
        routes: list[dict] = []
        route_shops: list[dict] = []
        if markets:
            routes = [
                dict(r)
                for r in conn.execute(
                    text(
                        "select r.id, r.name, r.market_id, r.source_tag "
                        "from routes r "
                        "join markets m on m.id = r.market_id and m.company_id = r.company_id "
                        "where r.company_id = :cid and m.dealer_id = :did "
                        "order by m.name, m.id, r.name, r.id"
                    ),
                    {"cid": c.id, "did": target_id},
                ).mappings()
            ]
        if routes:
            route_shops = [
                dict(r)
                for r in conn.execute(
                    text(
                        "select rs.route_id, r.market_id, rs.seq, s.id as shop_id, s.ext_id, s.name, "
                        "s.owner_name, s.phone, ST_Y(s.geom) as lat, ST_X(s.geom) as lon, rs.source_tag "
                        "from route_shops rs "
                        "join routes r on r.id = rs.route_id and r.company_id = rs.company_id "
                        "join markets m on m.id = r.market_id and m.company_id = r.company_id "
                        "join shops s on s.id = rs.shop_id "
                        "where rs.company_id = :cid and m.dealer_id = :did and s.geom is not null "
                        "order by rs.route_id, rs.seq asc, s.id asc"
                    ),
                    {"cid": c.id, "did": target_id},
                ).mappings()
            ]

    net = load_local_road_network()

    def road_path_fn(stops: list[dict]):
        line = road_line_from_network(net, stops) if net is not None else None
        return line or [[lat, lon] for lon, lat in roads_through([[(s["lon"], s["lat"]) for s in stops]])[0]]

    return build_dealer_map(
        dict(dealer_row),
        markets,
        routes,
        route_shops,
        assigned_market_ids=[m["id"] for m in markets],
        road_path_fn=road_path_fn,
    )
