"""stock_weekly.qty_on_order: stock already ordered for a shop (expected supply), for the inventory module

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-15
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0004"
down_revision: Union[str, Sequence[str], None] = "0003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("stock_weekly", sa.Column("qty_on_order", sa.Float(), nullable=True))


def downgrade() -> None:
    op.drop_column("stock_weekly", "qty_on_order")
