"""price changes with a start date, goods sent against goods received, messages of shops, proof photos, credit limits, closed shops,
visit outcomes, read news.

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-28 01:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0013"
down_revision: Union[str, Sequence[str], None] = "0012"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

COLUMNS = (("products", sa.Column("discontinued_on", sa.Date(), nullable=True)),
           ("shops", sa.Column("credit_limit", sa.Numeric(14, 2), nullable=True)),
           ("shops", sa.Column("closed", sa.String(10), nullable=True)),
           ("visits", sa.Column("outcome", sa.String(16), nullable=True)),
           ("visits", sa.Column("followup_day", sa.Date(), nullable=True)),
           ("delivery_trips", sa.Column("lon", sa.Float(), nullable=True)),
           ("delivery_trips", sa.Column("lat", sa.Float(), nullable=True)),
           ("users", sa.Column("news_seen_at", sa.DateTime(timezone=True), nullable=True)))


def _base() -> list:
    return [sa.Column("id", sa.BigInteger(), primary_key=True), sa.Column("company_id", sa.Uuid(), sa.ForeignKey("companies.id", ondelete="CASCADE"), nullable=False)]


def _user(name: str) -> sa.Column:
    return sa.Column(name, sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True)


def _tag() -> sa.Column:
    return sa.Column("source_tag", sa.String(16), nullable=False)


def upgrade() -> None:
    for table, column in COLUMNS:
        op.add_column(table, column)
    op.create_table("product_prices", *_base(),
                    sa.Column("product_id", sa.Integer(), sa.ForeignKey("products.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("from_day", sa.Date(), nullable=False), sa.Column("ptr", sa.Numeric(12, 2), nullable=False),
                    sa.Column("old_ptr", sa.Numeric(12, 2), nullable=True), sa.Column("applied_at", sa.DateTime(timezone=True), nullable=True),
                    _user("entered_by"), _tag(), sa.UniqueConstraint("product_id", "from_day"))
    op.create_index("ix_product_prices_company_product", "product_prices", ["company_id", "product_id"])
    op.create_table("lifting_receipts", *_base(),
                    sa.Column("dealer_id", sa.Integer(), sa.ForeignKey("dealers.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("day", sa.Date(), nullable=False),
                    sa.Column("lines", postgresql.JSONB(), server_default=sa.text("'[]'::jsonb"), nullable=False),
                    sa.Column("note", sa.String(500), nullable=True), sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
                    _user("received_by"), _tag(), sa.UniqueConstraint("dealer_id", "day"))
    op.create_index("ix_lifting_receipts_company_day", "lifting_receipts", ["company_id", "day"])
    op.create_table("shop_messages", *_base(),
                    sa.Column("dealer_id", sa.Integer(), sa.ForeignKey("dealers.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("shop_id", sa.BigInteger(), sa.ForeignKey("shops.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("kind", sa.String(8), nullable=False), sa.Column("at", sa.DateTime(timezone=True), nullable=False),
                    sa.Column("amount", sa.Numeric(14, 2), nullable=True), sa.Column("method", sa.String(16), nullable=True),
                    sa.Column("reference", sa.String(64), nullable=True), sa.Column("entry_kind", sa.String(8), nullable=True),
                    sa.Column("entry_id", sa.BigInteger(), nullable=True), sa.Column("note", sa.String(500), nullable=True),
                    sa.Column("status", sa.String(8), nullable=False), sa.Column("answer", sa.String(500), nullable=True),
                    sa.Column("answered_at", sa.DateTime(timezone=True), nullable=True), _user("answered_by"), _user("entered_by"),
                    sa.Column("client_key", sa.String(64), nullable=True), _tag(), sa.UniqueConstraint("company_id", "client_key"))
    op.create_index("ix_shop_messages_company_dealer", "shop_messages", ["company_id", "dealer_id", "status"])
    op.create_index("ix_shop_messages_open_dispute", "shop_messages", ["shop_id", "entry_kind", "entry_id"], unique=True,
                    postgresql_where=sa.text("kind = 'dispute' and status = 'open'"))
    op.create_table("record_photos", *_base(),
                    sa.Column("order_id", sa.BigInteger(), sa.ForeignKey("orders.id", ondelete="CASCADE"), nullable=True),
                    sa.Column("return_id", sa.BigInteger(), sa.ForeignKey("returns.id", ondelete="CASCADE"), nullable=True),
                    sa.Column("type", sa.String(32), nullable=False), sa.Column("at", sa.DateTime(timezone=True), nullable=False),
                    _user("entered_by"), _tag())
    op.create_index("ix_record_photos_company_order", "record_photos", ["company_id", "order_id"])
    op.create_index("ix_record_photos_company_return", "record_photos", ["company_id", "return_id"])


def downgrade() -> None:
    for t in ("record_photos", "shop_messages", "lifting_receipts", "product_prices"):
        op.drop_table(t)
    for table, column in reversed(COLUMNS):
        op.drop_column(table, column.name)
