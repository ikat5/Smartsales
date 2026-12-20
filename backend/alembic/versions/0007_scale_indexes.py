"""scale indexes: composite B-tree indexes for ERP report queries (ticket #30 / A8, SRS NFR-05).

Additive only. Every index starts with company_id to preserve tenant isolation and match report predicates.

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-20 05:20:00.000000

"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0007"
down_revision: Union[str, Sequence[str], None] = "0006"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_INDEXES: tuple[tuple[str, str, list[str]], ...] = (
    ("ix_visits_company_left_at", "visits", ["company_id", "left_at"]),
    ("ix_visits_company_visit_ts", "visits", ["company_id", "visit_ts"]),
    ("ix_alerts_company_kind_day_salesman", "alerts", ["company_id", "kind", "day", "salesman_id"]),
    ("ix_alerts_company_seen_at", "alerts", ["company_id", "seen_at"]),
    ("ix_order_lines_company_order", "order_lines", ["company_id", "order_id"]),
    ("ix_sr_assignments_company_salesman_day", "sr_assignments", ["company_id", "salesman_id", "day"]),
    ("ix_liftings_company_product_day", "liftings", ["company_id", "product_id", "day"]),
    ("ix_liftings_company_dealer_day", "liftings", ["company_id", "dealer_id", "day"]),
    ("ix_returns_company_product_day", "returns", ["company_id", "product_id", "day"]),
    ("ix_route_shops_company_shop", "route_shops", ["company_id", "shop_id"]),
)


def upgrade() -> None:
    """Add targeted composite indexes for scale report queries."""
    for name, table, cols in _INDEXES:
        op.create_index(name, table, cols, unique=False)


def downgrade() -> None:
    """Drop the scale indexes added in 0007."""
    for name, table, _ in reversed(_INDEXES):
        op.drop_index(name, table_name=table)
