"""the dealer's daily plan: which shops a salesman visits on a day, what shops owe, and when they promised to pay.

New tables, one nullable column and two columns with a default.

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-27 18:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0010"
down_revision: Union[str, Sequence[str], None] = "0009"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

EMPTY = sa.text("'[]'::jsonb")


def upgrade() -> None:
    op.add_column("salesmen", sa.Column("dealer_id", sa.Integer(), sa.ForeignKey("dealers.id", ondelete="SET NULL"), nullable=True))
    op.add_column("markets", sa.Column("closed_days", JSONB(), server_default=EMPTY, nullable=False))
    op.add_column("markets", sa.Column("haat_days", JSONB(), server_default=EMPTY, nullable=False))
    op.create_table(
        "dealer_day_plans",
        sa.Column("dealer_id", sa.Integer(), sa.ForeignKey("dealers.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("company_id", sa.UUID(), sa.ForeignKey("companies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("saved_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("confirmed_by", sa.UUID(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("source_tag", sa.String(16), nullable=False))
    op.create_index("ix_dealer_day_plans_company_day", "dealer_day_plans", ["company_id", "day"])
    op.create_table(
        "sr_day_shops",
        sa.Column("salesman_id", sa.Integer(), sa.ForeignKey("salesmen.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("shop_id", sa.BigInteger(), sa.ForeignKey("shops.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("route_id", sa.Integer(), sa.ForeignKey("routes.id", ondelete="CASCADE"), nullable=False),
        sa.Column("company_id", sa.UUID(), sa.ForeignKey("companies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("reasons", JSONB(), server_default=EMPTY, nullable=False),
        sa.Column("source_tag", sa.String(16), nullable=False))
    op.create_index("ix_sr_day_shops_company_day", "sr_day_shops", ["company_id", "day"])
    op.create_index("ix_sr_day_shops_shop_day", "sr_day_shops", ["shop_id", "day"])
    op.create_table(
        "shop_ledger",
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column("company_id", sa.UUID(), sa.ForeignKey("companies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("dealer_id", sa.Integer(), sa.ForeignKey("dealers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("shop_id", sa.BigInteger(), sa.ForeignKey("shops.id", ondelete="CASCADE"), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("paid", sa.Numeric(14, 2), server_default="0", nullable=False),
        sa.Column("due_added", sa.Numeric(14, 2), server_default="0", nullable=False),
        sa.Column("promised_day", sa.Date(), nullable=True),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("note", sa.String(500), nullable=True),
        sa.Column("client_key", sa.String(64), nullable=True),
        sa.Column("entered_by", sa.UUID(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("entered_role", sa.String(16), nullable=False),
        sa.Column("source_tag", sa.String(16), nullable=False),
        sa.UniqueConstraint("company_id", "client_key"))
    op.create_index("ix_shop_ledger_company_dealer_shop", "shop_ledger", ["company_id", "dealer_id", "shop_id"])


def downgrade() -> None:
    for t in ("shop_ledger", "sr_day_shops", "dealer_day_plans"):
        op.drop_table(t)
    op.drop_column("markets", "haat_days")
    op.drop_column("markets", "closed_days")
    op.drop_column("salesmen", "dealer_id")
