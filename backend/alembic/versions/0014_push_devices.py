"""phones that get news as push messages

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-28 09:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0014"
down_revision: Union[str, Sequence[str], None] = "0013"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table("push_devices", sa.Column("id", sa.BigInteger(), primary_key=True),
                    sa.Column("company_id", sa.Uuid(), sa.ForeignKey("companies.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("token", sa.String(512), nullable=False, unique=True), sa.Column("lang", sa.String(2), nullable=False),
                    sa.Column("pushed_at", sa.DateTime(timezone=True), nullable=False), sa.Column("source_tag", sa.String(16), nullable=False))
    op.create_index("ix_push_devices_company_user", "push_devices", ["company_id", "user_id"])


def downgrade() -> None:
    op.drop_table("push_devices")
