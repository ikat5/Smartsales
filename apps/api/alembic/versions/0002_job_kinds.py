"""job kinds for the network comparison and the truck plan"""

from collections.abc import Sequence

from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD = "('import', 'clean', 'forecast', 'allocate', 'optimize_routes', 'export')"
NEW = (
    "('import', 'clean', 'forecast', 'allocate', 'optimize_routes', 'export', 'network', 'trucks')"
)


def upgrade() -> None:
    op.drop_constraint(op.f("ck_jobs_kind"), "jobs", type_="check")
    op.create_check_constraint(op.f("ck_jobs_kind"), "jobs", f"kind in {NEW}")


def downgrade() -> None:
    op.drop_constraint(op.f("ck_jobs_kind"), "jobs", type_="check")
    op.create_check_constraint(op.f("ck_jobs_kind"), "jobs", f"kind in {OLD}")
