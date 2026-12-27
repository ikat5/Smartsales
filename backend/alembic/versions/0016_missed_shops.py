"""the order and the result of each stop, closed days, missed shops, proof of a visit, days off, a log of changes

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-28 23:00:00.000000

"""
from typing import Sequence, Union

import geoalchemy2
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0016"
down_revision: Union[str, Sequence[str], None] = "0015"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TS = sa.DateTime(timezone=True)


def _stop_columns() -> list[sa.Column]:
    return [sa.Column("pos", sa.Float()), sa.Column("moved_from", sa.Date()), sa.Column("missed_days", sa.Integer(), server_default=sa.text("0"), nullable=False),
            sa.Column("only_jobs", JSONB()), sa.Column("added", sa.Boolean(), server_default=sa.text("false"), nullable=False), sa.Column("added_min", sa.Float()),
            sa.Column("result", sa.String(8)), sa.Column("miss_reason", sa.String(16)), sa.Column("miss_note", sa.Text())]


def _visit_columns() -> list[sa.Column]:
    point = geoalchemy2.types.Geometry(geometry_type="POINT", srid=4326, spatial_index=False, from_text="ST_GeomFromEWKT", name="geometry")
    return [sa.Column("comment", sa.Text()), sa.Column("start_accuracy_m", sa.Float()), sa.Column("phone_start_at", TS), sa.Column("end_point", point),
            sa.Column("end_accuracy_m", sa.Float()), sa.Column("end_distance_m", sa.Float()), sa.Column("phone_end_at", TS), sa.Column("mocked", sa.Boolean()),
            sa.Column("speed_kmh", sa.Float()), sa.Column("verdict", sa.String(12)), sa.Column("verdict_why", sa.String(16)), sa.Column("decision", sa.String(8)),
            sa.Column("decided_at", TS), sa.Column("decided_by", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL", name="fk_visits_decided_by")),
            sa.Column("decision_note", sa.Text())]


def _company() -> sa.Column:
    return sa.Column("company_id", sa.Uuid(), sa.ForeignKey("companies.id", ondelete="CASCADE"), nullable=False)


def _ref(name: str, table: str, **kw) -> sa.Column:
    return sa.Column(name, sa.Integer(), sa.ForeignKey(f"{table}.id", ondelete="CASCADE"), **kw)


def _user(name: str) -> sa.Column:
    return sa.Column(name, sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL"))


def upgrade() -> None:
    for c in _stop_columns():
        op.add_column("sr_day_shops", c)
    for c in _visit_columns():
        op.add_column("visits", c)
    tag = sa.Column("source_tag", sa.String(16), nullable=False)
    op.create_table("sr_day_ends", _ref("salesman_id", "salesmen", primary_key=True), sa.Column("day", sa.Date(), primary_key=True), _company(),
                    sa.Column("ended_at", TS, nullable=False), sa.Column("ended_by", sa.String(8), nullable=False), tag.copy())
    op.create_index("ix_sr_day_ends_company_day", "sr_day_ends", ["company_id", "day"])
    op.create_table("missed_shops", sa.Column("id", sa.BigInteger(), primary_key=True), _company(), _ref("dealer_id", "dealers", nullable=False),
                    _ref("salesman_id", "salesmen", nullable=False), sa.Column("from_day", sa.Date(), nullable=False), sa.Column("shop_id", sa.BigInteger(), sa.ForeignKey("shops.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("kind", sa.String(8), nullable=False), sa.Column("only_jobs", JSONB()), sa.Column("missed_days", sa.Integer(), nullable=False),
                    sa.Column("status", sa.String(8), nullable=False), sa.Column("problem", sa.String(8)), sa.Column("to_day", sa.Date()),
                    _ref("to_salesman_id", "salesmen", nullable=False), sa.Column("forced", sa.Boolean(), server_default=sa.text("false"), nullable=False),
                    sa.Column("added_km", sa.Float()), sa.Column("created_at", TS, nullable=False), sa.Column("asked_at", TS), sa.Column("auto_at", TS),
                    sa.Column("answered_at", TS), _user("answered_by"), sa.Column("note", sa.Text()), tag.copy(),
                    sa.UniqueConstraint("salesman_id", "from_day", "shop_id", name="uq_missed_shops_stop"))
    op.create_index("ix_missed_shops_dealer_day", "missed_shops", ["dealer_id", "to_day"])
    op.create_index("ix_missed_shops_company_day", "missed_shops", ["company_id", "from_day"])
    op.create_table("days_off", sa.Column("id", sa.BigInteger(), primary_key=True), _company(), _ref("dealer_id", "dealers", nullable=False),
                    _ref("salesman_id", "salesmen"), sa.Column("day", sa.Date(), nullable=False), sa.Column("name", sa.String(80)), tag.copy())
    op.create_index("ix_days_off_company_dealer_day", "days_off", ["company_id", "dealer_id", "day"])
    op.create_table("dealer_route_settings", _ref("dealer_id", "dealers", primary_key=True), _company(), sa.Column("numbers", JSONB(), nullable=False), tag.copy())
    op.create_index("ix_dealer_route_settings_company", "dealer_route_settings", ["company_id"])
    op.create_table("change_log", sa.Column("id", sa.BigInteger(), primary_key=True), _company(), sa.Column("at", TS, nullable=False), _user("user_id"),
                    sa.Column("what", sa.String(24), nullable=False), sa.Column("subject", sa.String(200)), sa.Column("before", JSONB()), sa.Column("after", JSONB()),
                    sa.Column("note", sa.Text()), tag.copy())
    op.create_index("ix_change_log_company_at", "change_log", ["company_id", "at"])


def downgrade() -> None:
    for t in ("change_log", "dealer_route_settings", "days_off", "missed_shops", "sr_day_ends"):
        op.drop_table(t)
    for table, columns in (("visits", _visit_columns()), ("sr_day_shops", _stop_columns())):
        for c in reversed(columns):
            op.drop_column(table, c.name)
