"""Fill a company's ERP tables with demo data:  python -m simulator.erp --company <slug>"""
import argparse

from sqlalchemy import text

from app.db import get_engine
from simulator.erp import dealer_orders, factory, field, trade

SEEDERS = {"factory": factory.seed, "trade": trade.seed, "field": field.seed, "dealer_orders": dealer_orders.seed}  # products, then dealers, then markets, then orders


def run(conn, slug: str) -> dict[str, dict[str, int]]:
    """All lanes in one transaction (the caller's), so a failure leaves no half-filled company."""
    company_id = conn.execute(text("select id from companies where slug = :s"), {"s": slug}).scalar()
    if company_id is None:
        raise SystemExit(f"No company has the slug '{slug}'.")
    return {lane: seed(conn, company_id) for lane, seed in SEEDERS.items()}


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="python -m simulator.erp", description="Fill a company's ERP tables with demo data.")
    ap.add_argument("--company", required=True, help="slug of the company")
    args = ap.parse_args(argv)
    with get_engine().begin() as conn:
        done = run(conn, args.company)
    for lane, tables in done.items():
        print(f"{lane}: " + (", ".join(f"{t} {n}" for t, n in tables.items()) or "nothing to seed yet"))


if __name__ == "__main__":
    main()
