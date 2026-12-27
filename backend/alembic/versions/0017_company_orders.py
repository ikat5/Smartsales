"""orders of a dealer to the company, with the answer and the challan

Revision ID: 0017
Revises: 0016
Create Date: 2026-12-28 23:30:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0017"
down_revision: Union[str, Sequence[str], None] = "0016"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TS = sa.DateTime(timezone=True)


def _user(name: str) -> sa.Column:
    return sa.Column(name, sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL", name=f"fk_company_orders_{name}"))


def upgrade() -> None:
    op.create_table(
        "company_orders",
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column("company_id", sa.Uuid(), sa.ForeignKey("companies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("dealer_id", sa.Integer(), sa.ForeignKey("dealers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("status", sa.String(12), nullable=False), sa.Column("lines", JSONB(), nullable=False), sa.Column("note", sa.String(500)),
        sa.Column("client_key", sa.String(64), nullable=False), sa.Column("asked_at", TS, nullable=False), _user("asked_by"),
        sa.Column("answer", sa.String(500)), sa.Column("decided_at", TS), _user("decided_by"),
        sa.Column("challan_no", sa.String(32)), sa.Column("sent_day", sa.Date()), sa.Column("sent_at", TS), _user("sent_by"),
        sa.Column("source_tag", sa.String(16), nullable=False),
        sa.UniqueConstraint("dealer_id", "client_key", name="uq_company_orders_key"))
    op.create_index("ix_company_orders_company_dealer", "company_orders", ["company_id", "dealer_id"])


def downgrade() -> None:
    op.drop_table("company_orders")
