"""daily sales: one row per day, summed into sales_weekly, so a new day no longer replaces the days before it (FR-DAT-03).

Additive only.

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-20 18:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0008"
down_revision: Union[str, Sequence[str], None] = "0007"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "sales_daily",
        sa.Column("company_id", sa.UUID(), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("shop_id", sa.Integer(), nullable=False),
        sa.Column("product_id", sa.Integer(), nullable=False),
        sa.Column("qty", sa.Float(), nullable=False),
        sa.Column("value", sa.Numeric(14, 2), nullable=True),
        sa.Column("stockout_flag", sa.Boolean(), nullable=False),
        sa.Column("promo_flag", sa.Boolean(), nullable=False),
        sa.Column("source_tag", sa.String(16), nullable=False),
        sa.ForeignKeyConstraint(["company_id"], ["companies.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["shop_id"], ["shops.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["product_id"], ["products.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("company_id", "day", "shop_id", "product_id"),
    )


def downgrade() -> None:
    op.drop_table("sales_daily")
