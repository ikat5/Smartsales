"""morning goods counted by both, and photos of damaged goods from the company

Revision ID: 0018
Revises: 0017
Create Date: 2026-12-28 23:50:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0018"
down_revision: Union[str, Sequence[str], None] = "0017"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TS = sa.DateTime(timezone=True)


def _user(name: str) -> sa.Column:
    return sa.Column(name, sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL", name=f"fk_handovers_{name}"))


def upgrade() -> None:
    op.create_table(
        "handovers",
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column("company_id", sa.Uuid(), sa.ForeignKey("companies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("dealer_id", sa.Integer(), sa.ForeignKey("dealers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("salesman_id", sa.Integer(), sa.ForeignKey("salesmen.id", ondelete="CASCADE"), nullable=False),
        sa.Column("day", sa.Date(), nullable=False), sa.Column("lines", JSONB(), nullable=False), sa.Column("client_key", sa.String(64), nullable=False),
        sa.Column("given_at", TS, nullable=False), _user("given_by"), sa.Column("confirmed_at", TS), sa.Column("note", sa.String(500)),
        sa.Column("settled_at", TS), _user("settled_by"), sa.Column("source_tag", sa.String(16), nullable=False),
        sa.UniqueConstraint("dealer_id", "client_key", name="uq_handovers_key"))
    op.create_index("ix_handovers_company_dealer_day", "handovers", ["company_id", "dealer_id", "day"])
    op.add_column("record_photos", sa.Column("receipt_id", sa.BigInteger(), sa.ForeignKey("lifting_receipts.id", ondelete="CASCADE", name="fk_record_photos_receipt_id")))


def downgrade() -> None:
    op.drop_column("record_photos", "receipt_id")
    op.drop_table("handovers")
