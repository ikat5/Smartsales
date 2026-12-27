"""speed and direction of positions, the state of a salesman's phone, who looked at a salesman's day

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-28 21:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0015"
down_revision: Union[str, Sequence[str], None] = "0014"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("location_pings", sa.Column("speed_mps", sa.Float(), nullable=True))
    op.add_column("location_pings", sa.Column("heading_deg", sa.Float(), nullable=True))
    op.create_table("sr_phones", sa.Column("salesman_id", sa.Integer(), sa.ForeignKey("salesmen.id", ondelete="CASCADE"), primary_key=True),
                    sa.Column("company_id", sa.Uuid(), sa.ForeignKey("companies.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("seen_at", sa.DateTime(timezone=True), nullable=False), sa.Column("waiting", sa.Integer(), nullable=True),
                    sa.Column("refused", sa.Integer(), nullable=True), sa.Column("source_tag", sa.String(16), nullable=False))
    op.create_index("ix_sr_phones_company", "sr_phones", ["company_id"])
    op.create_table("location_views", sa.Column("id", sa.BigInteger(), primary_key=True),
                    sa.Column("company_id", sa.Uuid(), sa.ForeignKey("companies.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
                    sa.Column("salesman_id", sa.Integer(), sa.ForeignKey("salesmen.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("day", sa.Date(), nullable=False), sa.Column("at", sa.DateTime(timezone=True), nullable=False),
                    sa.Column("source_tag", sa.String(16), nullable=False))
    op.create_index("ix_location_views_company_salesman_at", "location_views", ["company_id", "salesman_id", "at"])


def downgrade() -> None:
    op.drop_table("location_views")
    op.drop_table("sr_phones")
    op.drop_column("location_pings", "heading_deg")
    op.drop_column("location_pings", "speed_mps")
