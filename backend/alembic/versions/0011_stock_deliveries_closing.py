"""one order path, several deliveries of an order, dealer stock, payment details, return decisions, the salesman's day closing.

New tables, and nullable columns or columns with a default.

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-27 21:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0011"
down_revision: Union[str, Sequence[str], None] = "0010"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

EMPTY = sa.text("'[]'::jsonb")
ADDED = {
    "orders": [("channel", sa.String(16)), ("created_by", sa.UUID()), ("confirmed_how", sa.String(16))],
    "shop_ledger": [("at", sa.DateTime(timezone=True)), ("method", sa.String(16)), ("salesman_id", sa.Integer()), ("reverses_id", sa.BigInteger())],
    "returns": [("condition", sa.String(8)), ("decision", sa.String(8)), ("credit", sa.Numeric(14, 2)), ("decided_at", sa.DateTime(timezone=True)),
                ("decided_by", sa.UUID()), ("decision_note", sa.String(500)), ("dealer_id", sa.Integer()), ("client_key", sa.String(64))],
}
KEYS = [("fk_orders_created_by", "orders", "users", "created_by"), ("fk_shop_ledger_salesman", "shop_ledger", "salesmen", "salesman_id"),
        ("fk_shop_ledger_reverses", "shop_ledger", "shop_ledger", "reverses_id"), ("fk_returns_decided_by", "returns", "users", "decided_by"),
        ("fk_returns_dealer", "returns", "dealers", "dealer_id")]


def _company():
    return sa.Column("company_id", sa.UUID(), sa.ForeignKey("companies.id", ondelete="CASCADE"), nullable=False)


def _user(name):
    return sa.Column(name, sa.UUID(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True)


def upgrade() -> None:
    for table, cols in ADDED.items():
        for name, kind in cols:
            op.add_column(table, sa.Column(name, kind, nullable=True))
    for name, table, to, col in KEYS:
        op.create_foreign_key(name, table, to, [col], ["id"], ondelete="CASCADE" if col == "reverses_id" else "SET NULL")
    op.create_unique_constraint("uq_shop_ledger_reverses", "shop_ledger", ["reverses_id"])
    op.create_unique_constraint("uq_returns_company_client_key", "returns", ["company_id", "client_key"])
    op.add_column("orders", sa.Column("rest_open", sa.Boolean(), server_default=sa.false(), nullable=False))
    op.add_column("returns", sa.Column("status", sa.String(12), server_default="closed", nullable=False))
    op.create_index("ix_returns_company_dealer_status", "returns", ["company_id", "dealer_id", "status"])
    op.create_table(
        "delivery_trips",
        sa.Column("id", sa.BigInteger(), primary_key=True), _company(),
        sa.Column("order_id", sa.BigInteger(), sa.ForeignKey("orders.id", ondelete="CASCADE"), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("outcome", sa.String(12), nullable=False),
        sa.Column("reason", sa.String(500), nullable=True),
        sa.Column("lines", JSONB(), server_default=EMPTY, nullable=False),
        sa.Column("amount_collected", sa.Numeric(14, 2), nullable=True),
        sa.Column("method", sa.String(16), nullable=True),
        sa.Column("salesman_id", sa.Integer(), sa.ForeignKey("salesmen.id", ondelete="SET NULL"), nullable=True),
        sa.Column("client_key", sa.String(64), nullable=True), _user("entered_by"),
        sa.Column("entered_role", sa.String(16), nullable=False),
        sa.Column("source_tag", sa.String(16), nullable=False),
        sa.UniqueConstraint("company_id", "client_key"))
    op.create_index("ix_delivery_trips_company_order", "delivery_trips", ["company_id", "order_id"])
    op.create_index("ix_delivery_trips_company_salesman_at", "delivery_trips", ["company_id", "salesman_id", "at"])
    op.create_table(
        "stock_moves",
        sa.Column("id", sa.BigInteger(), primary_key=True), _company(),
        sa.Column("dealer_id", sa.Integer(), sa.ForeignKey("dealers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("product_id", sa.Integer(), sa.ForeignKey("products.id"), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("src", sa.String(8), nullable=False),
        sa.Column("dst", sa.String(8), nullable=False),
        sa.Column("qty", sa.Integer(), nullable=False),
        sa.Column("salesman_id", sa.Integer(), sa.ForeignKey("salesmen.id"), nullable=True),
        sa.Column("order_id", sa.BigInteger(), sa.ForeignKey("orders.id", ondelete="SET NULL"), nullable=True),
        sa.Column("return_id", sa.BigInteger(), sa.ForeignKey("returns.id", ondelete="SET NULL"), nullable=True),
        sa.Column("note", sa.String(500), nullable=True),
        sa.Column("client_key", sa.String(64), nullable=True), _user("entered_by"),
        sa.Column("entered_role", sa.String(16), nullable=False),
        sa.Column("source_tag", sa.String(16), nullable=False),
        sa.CheckConstraint("qty > 0 and src <> dst", name="ck_stock_moves_real_move"))
    op.create_index("ix_stock_moves_company_dealer_product", "stock_moves", ["company_id", "dealer_id", "product_id"])
    op.create_index("ix_stock_moves_company_client_key", "stock_moves", ["company_id", "client_key"])
    op.create_table(
        "sr_closings",
        sa.Column("id", sa.BigInteger(), primary_key=True), _company(),
        sa.Column("salesman_id", sa.Integer(), sa.ForeignKey("salesmen.id", ondelete="CASCADE"), nullable=False),
        sa.Column("dealer_id", sa.Integer(), sa.ForeignKey("dealers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("cash_expected", sa.Numeric(14, 2), nullable=False),
        sa.Column("cash_counted", sa.Numeric(14, 2), nullable=False),
        sa.Column("stock", JSONB(), server_default=EMPTY, nullable=False),
        sa.Column("note", sa.String(500), nullable=True),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=True), _user("accepted_by"),
        sa.Column("dealer_note", sa.String(500), nullable=True),
        sa.Column("source_tag", sa.String(16), nullable=False))
    op.create_index("ix_sr_closings_company_dealer_day", "sr_closings", ["company_id", "dealer_id", "day"])
    op.create_index("ix_sr_closings_open", "sr_closings", ["salesman_id"], unique=True, postgresql_where=sa.text("accepted_at is null"))


def downgrade() -> None:
    for t in ("sr_closings", "stock_moves", "delivery_trips"):
        op.drop_table(t)
    op.drop_index("ix_returns_company_dealer_status", "returns")
    op.drop_column("returns", "status")
    op.drop_column("orders", "rest_open")
    op.drop_constraint("uq_returns_company_client_key", "returns")
    op.drop_constraint("uq_shop_ledger_reverses", "shop_ledger")
    for name, table, _, _ in KEYS:
        op.drop_constraint(name, table)
    for table, cols in ADDED.items():
        for name, _ in cols:
            op.drop_column(table, name)
