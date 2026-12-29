"""the full distribution workflow: collected returns, part receipts, extra goods, shops without a phone

Only adds; the phone of a shop request may now be empty.

Revision ID: 0021
Revises: 0020
Create Date: 2026-12-30 09:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0021"
down_revision: Union[str, Sequence[str], None] = "0020"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

STAMP = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.add_column("returns", sa.Column("collected_at", STAMP))
    op.add_column("returns", sa.Column("collected_by", sa.Integer()))
    op.create_foreign_key("fk_returns_collected_by", "returns", "salesmen", ["collected_by"], ["id"], ondelete="SET NULL")
    op.add_column("returns", sa.Column("handed_at", STAMP))
    op.add_column("company_orders", sa.Column("expected_day", sa.Date()))
    op.add_column("handovers", sa.Column("extra", sa.Boolean(), server_default=sa.text("false"), nullable=False))
    op.add_column("shop_ledger", sa.Column("reference", sa.String(64)))
    op.add_column("dealer_day_plans", sa.Column("early_reason", sa.String(300)))
    op.add_column("users", sa.Column("last_login_at", STAMP))
    op.alter_column("shop_applications", "phone", existing_type=sa.String(32), nullable=True)
    op.create_table(
        "receipt_parts",
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column("company_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("companies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("dealer_id", sa.Integer(), sa.ForeignKey("dealers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("lines", postgresql.JSONB(), nullable=False),
        sa.Column("note", sa.String(500)),
        sa.Column("client_key", sa.String(64), nullable=False),
        sa.Column("received_at", STAMP, nullable=False),
        sa.Column("received_by", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("source_tag", sa.String(16), nullable=False),
        sa.UniqueConstraint("dealer_id", "client_key", name="uq_receipt_parts_key"),
    )
    op.create_index("ix_receipt_parts_company_dealer_day", "receipt_parts", ["company_id", "dealer_id", "day"])


def downgrade() -> None:
    op.drop_table("receipt_parts")
    # `shop_applications.phone` stays optional: rows without a phone may exist
    for table, column in (("users", "last_login_at"), ("dealer_day_plans", "early_reason"), ("shop_ledger", "reference"), ("handovers", "extra"),
                          ("company_orders", "expected_day"), ("returns", "handed_at"), ("returns", "collected_by"), ("returns", "collected_at")):
        op.drop_column(table, column)
