"""offline work: the phone's own key of a visit, so a visit sent twice is stored once.

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-27 23:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0012"
down_revision: Union[str, Sequence[str], None] = "0011"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("visits", sa.Column("client_key", sa.String(64), nullable=True))
    op.create_unique_constraint("uq_visits_company_client_key", "visits", ["company_id", "client_key"])


def downgrade() -> None:
    op.drop_constraint("uq_visits_company_client_key", "visits", type_="unique")
    op.drop_column("visits", "client_key")
