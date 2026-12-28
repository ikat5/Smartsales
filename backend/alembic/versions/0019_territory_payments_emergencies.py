"""dealer payments and credit, dealer areas with history, company holidays, emergencies, claims of a shop

Only adds. It also writes three things from what is there already: which cash rows are a salesman's money, the markets every dealer has now
(the start of the history), and the weekly holidays that dealers had set for themselves, so that no planned route changes.

Revision ID: 0019
Revises: 0018
Create Date: 2026-12-28 12:00:00.000000

"""
from typing import Sequence, Union

import geoalchemy2
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0019"
down_revision: Union[str, Sequence[str], None] = "0018"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TS = sa.DateTime(timezone=True)


def _geo(name: str, kind: str) -> sa.Column:
    return sa.Column(name, geoalchemy2.Geometry(kind, srid=4326, spatial_index=False))


def _ref(name: str, table: str, null: bool = False, ondelete: str = "CASCADE", big: bool = False) -> sa.Column:
    return sa.Column(name, sa.BigInteger() if big else sa.Integer(), sa.ForeignKey(f"{table}.id", ondelete=ondelete), nullable=null)


def _user(name: str, key: str) -> sa.Column:
    return sa.Column(name, sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL", name=key))


def _own() -> list:
    return [sa.Column("id", sa.BigInteger(), primary_key=True), sa.Column("company_id", sa.Uuid(), sa.ForeignKey("companies.id", ondelete="CASCADE"), nullable=False),
            sa.Column("source_tag", sa.String(16), nullable=False)]


def upgrade() -> None:
    op.add_column("dealers", _geo("point", "POINT"))
    op.add_column("dealers", sa.Column("active", sa.Boolean(), server_default=sa.text("true"), nullable=False))
    op.add_column("dealers", sa.Column("credit_limit", sa.Numeric(14, 2)))

    op.add_column("dealer_cash", sa.Column("kind", sa.String(10)))
    op.add_column("dealer_cash", sa.Column("due", sa.Numeric(14, 2), server_default="0", nullable=False))
    op.add_column("dealer_cash", sa.Column("method", sa.String(16)))
    op.add_column("dealer_cash", sa.Column("reference", sa.String(64)))
    op.add_column("dealer_cash", sa.Column("allocations", JSONB()))
    op.add_column("dealer_cash", sa.Column("reverses_id", sa.Integer(), sa.ForeignKey("dealer_cash.id", ondelete="CASCADE", name="fk_dealer_cash_reverses")))
    op.add_column("dealer_cash", sa.Column("client_key", sa.String(64)))
    op.add_column("dealer_cash", sa.Column("at", TS))
    op.add_column("dealer_cash", _user("entered_by", "fk_dealer_cash_entered_by"))
    op.create_unique_constraint("uq_dealer_cash_key", "dealer_cash", ["company_id", "client_key"])
    op.create_unique_constraint("uq_dealer_cash_reverses", "dealer_cash", ["reverses_id"])

    op.create_table("dealer_territories", *_own(), _ref("dealer_id", "dealers", True), sa.Column("kind", sa.String(8), nullable=False), _ref("market_id", "markets", True),
                    sa.Column("unit_id", sa.String(32), sa.ForeignKey("admin_units.id")), _geo("boundary", "POLYGON"), sa.Column("name", sa.String(200), nullable=False),
                    sa.Column("from_day", sa.Date(), nullable=False), sa.Column("to_day", sa.Date()), sa.Column("origin", sa.String(10), nullable=False), sa.Column("reason", sa.String(500)),
                    sa.Column("published_at", TS, nullable=False), _user("published_by", "fk_dealer_territories_by"), sa.Column("applied_at", TS))
    op.create_index("ix_dealer_territories_company_day", "dealer_territories", ["company_id", "from_day"])
    op.create_index("ix_dealer_territories_dealer", "dealer_territories", ["dealer_id"])

    op.create_table("holidays", *_own(), sa.Column("name", sa.String(80), nullable=False), sa.Column("day", sa.Date()), sa.Column("weekday", sa.Integer()), sa.Column("from_day", sa.Date()),
                    sa.Column("to_day", sa.Date()), sa.Column("dealers", JSONB()), sa.Column("areas", JSONB()), sa.Column("removed_at", TS))
    op.create_index("ix_holidays_company", "holidays", ["company_id"])

    op.create_table("emergencies", *_own(), _ref("dealer_id", "dealers", True), _ref("salesman_id", "salesmen"), _ref("market_id", "markets", True, "SET NULL"),
                    sa.Column("day", sa.Date(), nullable=False), sa.Column("type", sa.String(16), nullable=False), sa.Column("note", sa.String(500)), _geo("point", "POINT"),
                    sa.Column("accuracy_m", sa.Float()), sa.Column("mocked", sa.Boolean(), server_default=sa.text("false"), nullable=False), sa.Column("reported_at", TS, nullable=False),
                    sa.Column("received_at", TS, nullable=False), sa.Column("can_continue", sa.Boolean()), sa.Column("needs", sa.String(8), nullable=False), sa.Column("status", sa.String(20), nullable=False),
                    sa.Column("affected", JSONB(), server_default=sa.text("'[]'::jsonb"), nullable=False), sa.Column("client_key", sa.String(64), nullable=False), sa.Column("first_action_at", TS),
                    sa.Column("interrupted_at", TS), sa.Column("resumed_at", TS), sa.Column("end_status", sa.String(12)), sa.Column("resolved_at", TS), sa.Column("resolution", sa.String(500)),
                    sa.UniqueConstraint("salesman_id", "client_key", name="uq_emergencies_key"))
    op.create_index("ix_emergencies_company_day", "emergencies", ["company_id", "day"])
    op.create_index("ix_emergencies_dealer", "emergencies", ["dealer_id", "day"])
    op.create_table("emergency_events", *_own(), _ref("emergency_id", "emergencies", big=True), sa.Column("at", TS, nullable=False), _user("user_id", "fk_emergency_events_user"),
                    sa.Column("role", sa.String(16), nullable=False), sa.Column("action", sa.String(20), nullable=False), sa.Column("status", sa.String(20), nullable=False),
                    sa.Column("note", sa.String(500)), sa.Column("detail", JSONB(), server_default=sa.text("'{}'::jsonb"), nullable=False))
    op.create_index("ix_emergency_events_company_emergency", "emergency_events", ["company_id", "emergency_id"])
    op.create_table("emergency_transfers", *_own(), _ref("emergency_id", "emergencies", big=True), _ref("dealer_id", "dealers"), _ref("from_salesman_id", "salesmen"), _ref("to_salesman_id", "salesmen"),
                    sa.Column("lines", JSONB(), nullable=False), sa.Column("cash", sa.Numeric(14, 2), server_default="0", nullable=False), sa.Column("status", sa.String(10), nullable=False),
                    sa.Column("client_key", sa.String(64), nullable=False), sa.Column("created_at", TS, nullable=False), _user("created_by", "fk_emergency_transfers_created_by"),
                    sa.Column("created_role", sa.String(16), nullable=False), sa.Column("answered_at", TS), _user("answered_by", "fk_emergency_transfers_answered_by"), sa.Column("note", sa.String(500)),
                    sa.UniqueConstraint("dealer_id", "client_key", name="uq_emergency_transfers_key"))
    op.create_index("ix_emergency_transfers_company", "emergency_transfers", ["company_id", "emergency_id"])
    op.add_column("record_photos", sa.Column("emergency_id", sa.BigInteger(), sa.ForeignKey("emergencies.id", ondelete="CASCADE", name="fk_record_photos_emergency_id")))
    op.add_column("shop_applications", sa.Column("claim_shop_id", sa.BigInteger(), sa.ForeignKey("shops.id", ondelete="SET NULL", name="fk_shop_applications_claim")))

    # the money of an accepted closing is written with exactly this note (trade/closing.py)
    op.execute("""update dealer_cash c set kind = 'closing' from sr_closings z join salesmen m on m.id = z.salesman_id where z.dealer_id = c.dealer_id and z.company_id = c.company_id
        and z.accepted_at is not null and c.cash_in = z.cash_counted and c.cash_out = 0 and c.note = coalesce(m.name, m.ext_id) || ', ' || z.day::text""")
    op.execute("""insert into dealer_territories (company_id, dealer_id, kind, market_id, name, from_day, origin, published_at, applied_at, source_tag)
        select company_id, dealer_id, 'market', id, name, (now() at time zone 'Asia/Dhaka')::date, 'existing', now(), now(), source_tag from markets where dealer_id is not null""")
    op.execute("""insert into holidays (company_id, name, weekday, from_day, dealers, source_tag) select s.company_id, 'Weekly holiday', x::int, (now() at time zone 'Asia/Dhaka')::date, jsonb_agg(s.dealer_id order by s.dealer_id), min(s.source_tag)
        from dealer_route_settings s, jsonb_array_elements_text(s.numbers->'weekly_off') x group by s.company_id, x""")


def downgrade() -> None:
    op.drop_column("shop_applications", "claim_shop_id")
    op.drop_column("record_photos", "emergency_id")
    for t in ("emergency_transfers", "emergency_events", "emergencies", "holidays", "dealer_territories"):
        op.drop_table(t)
    op.drop_constraint("uq_dealer_cash_reverses", "dealer_cash")
    op.drop_constraint("uq_dealer_cash_key", "dealer_cash")
    for c in ("entered_by", "at", "client_key", "reverses_id", "allocations", "reference", "method", "due", "kind"):
        op.drop_column("dealer_cash", c)
    for c in ("credit_limit", "active", "point"):
        op.drop_column("dealers", c)
