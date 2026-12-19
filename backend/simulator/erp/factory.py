"""Demo data of lane A. Tag every row `simulated`, use a fixed random seed, and make a second run change nothing."""
from datetime import date

from app.factory.production_seed import seed_production


def seed(conn, company_id, *, today: date | None = None) -> dict[str, int]:
    return seed_production(conn, company_id, today=today)
