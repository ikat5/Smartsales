"""jobs params/result, uploads path (Phase 3)

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-15
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003"
down_revision: Union[str, Sequence[str], None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("jobs", sa.Column("params", postgresql.JSONB(astext_type=sa.Text()), nullable=False,
                                    server_default="{}"))
    op.add_column("jobs", sa.Column("result", postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.create_index("ix_jobs_status_created", "jobs", ["status", "created_at"])  # worker claim order
    op.add_column("uploads", sa.Column("path", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("uploads", "path")
    op.drop_index("ix_jobs_status_created", table_name="jobs")
    op.drop_column("jobs", "result")
    op.drop_column("jobs", "params")
