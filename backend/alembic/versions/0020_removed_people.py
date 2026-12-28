"""dealers, salesmen and shops that the company removed

Only adds. A removed one is no longer in any list; its orders, money and visits stay.

Revision ID: 0020
Revises: 0019
Create Date: 2026-12-28 18:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0020"
down_revision: Union[str, Sequence[str], None] = "0019"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = ("dealers", "salesmen", "shops")


def upgrade() -> None:
    for t in TABLES:
        op.add_column(t, sa.Column("removed_at", sa.DateTime(timezone=True)))


def downgrade() -> None:
    for t in TABLES:
        op.drop_column(t, "removed_at")
