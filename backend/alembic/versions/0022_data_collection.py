"""data collection: order snapshots, outbox, daily tables, history of master data, campaigns, forecasts, calendar days

Only adds.

Revision ID: 0022
Revises: 0021
Create Date: 2026-12-31 04:31:47.182365

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0022"
down_revision: Union[str, Sequence[str], None] = "0021"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table("calendar_days",
    sa.Column("day", sa.Date(), nullable=False),
    sa.Column("year", sa.Integer(), nullable=False),
    sa.Column("month", sa.Integer(), nullable=False),
    sa.Column("iso_year", sa.Integer(), nullable=False),
    sa.Column("iso_week", sa.Integer(), nullable=False),
    sa.Column("weekday", sa.Integer(), nullable=False),
    sa.Column("weekend", sa.Boolean(), nullable=False),
    sa.Column("bn_year", sa.Integer(), nullable=False),
    sa.Column("bn_month", sa.Integer(), nullable=False),
    sa.Column("bn_day", sa.Integer(), nullable=False),
    sa.Column("season", sa.String(length=12), nullable=False),
    sa.Column("climate", sa.String(length=12), nullable=False),
    sa.Column("ramadan", sa.Boolean(), nullable=True),
    sa.Column("eid", sa.Boolean(), nullable=True),
    sa.Column("pohela_boishakh", sa.Boolean(), nullable=True),
    sa.Column("durga_puja", sa.Boolean(), nullable=True),
    sa.Column("holiday", sa.String(length=80), nullable=True),
    sa.Column("days_to", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column("days_since", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column("confirmed", sa.Boolean(), nullable=False),
    sa.Column("source_tag", sa.String(length=16), nullable=False),
    sa.PrimaryKeyConstraint("day")
    )
    op.create_table("master_history",
    sa.Column("id", sa.BigInteger(), nullable=False),
    sa.Column("company_id", sa.UUID(), nullable=False),
    sa.Column("kind", sa.String(length=8), nullable=False),
    sa.Column("ref_id", sa.BigInteger(), nullable=False),
    sa.Column("from_at", sa.DateTime(timezone=True), nullable=False),
    sa.Column("facts", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column("source_tag", sa.String(length=16), nullable=False),
    sa.ForeignKeyConstraint(["company_id"], ["companies.id"], ondelete="CASCADE"),
    sa.PrimaryKeyConstraint("id")
    )
    op.create_index("ix_master_history_company_ref", "master_history", ["company_id", "kind", "ref_id", "from_at"], unique=False)
    op.create_table("weather_forecasts",
    sa.Column("upazila_id", sa.String(length=32), nullable=False),
    sa.Column("day", sa.Date(), nullable=False),
    sa.Column("issued_at", sa.DateTime(timezone=True), nullable=False),
    sa.Column("tmin_c", sa.Float(), nullable=True),
    sa.Column("tmax_c", sa.Float(), nullable=True),
    sa.Column("tavg_c", sa.Float(), nullable=True),
    sa.Column("humidity_pct", sa.Float(), nullable=True),
    sa.Column("rain_mm", sa.Float(), nullable=True),
    sa.Column("wind_kmh", sa.Float(), nullable=True),
    sa.Column("weather_code", sa.Integer(), nullable=True),
    sa.Column("cloud_pct", sa.Float(), nullable=True),
    sa.Column("uv_index", sa.Float(), nullable=True),
    sa.Column("source", sa.String(length=40), nullable=False),
    sa.Column("source_tag", sa.String(length=16), nullable=False),
    sa.ForeignKeyConstraint(["upazila_id"], ["admin_units.id"], ),
    sa.PrimaryKeyConstraint("upazila_id", "day", "issued_at")
    )
    op.create_table("shop_product_daily",
    sa.Column("shop_id", sa.BigInteger(), nullable=False),
    sa.Column("product_id", sa.Integer(), nullable=False),
    sa.Column("day", sa.Date(), nullable=False),
    sa.Column("company_id", sa.UUID(), nullable=False),
    sa.Column("orders", sa.Integer(), nullable=False),
    sa.Column("ordered_qty", sa.Integer(), nullable=False),
    sa.Column("ordered_value", sa.Numeric(precision=14, scale=2), nullable=False),
    sa.Column("list_value", sa.Numeric(precision=14, scale=2), nullable=False),
    sa.Column("cancelled_qty", sa.Integer(), nullable=False),
    sa.Column("refused_qty", sa.Integer(), nullable=False),
    sa.Column("delivered_qty", sa.Integer(), nullable=False),
    sa.Column("delivered_value", sa.Numeric(precision=14, scale=2), nullable=False),
    sa.Column("returned_qty", sa.Integer(), nullable=False),
    sa.Column("source_tag", sa.String(length=16), nullable=False),
    sa.ForeignKeyConstraint(["company_id"], ["companies.id"], ondelete="CASCADE"),
    sa.ForeignKeyConstraint(["product_id"], ["products.id"], ondelete="CASCADE"),
    sa.ForeignKeyConstraint(["shop_id"], ["shops.id"], ondelete="CASCADE"),
    sa.PrimaryKeyConstraint("shop_id", "product_id", "day")
    )
    op.create_index("ix_shop_product_daily_company_day", "shop_product_daily", ["company_id", "day"], unique=False)
    op.create_index("ix_shop_product_daily_company_product_day", "shop_product_daily", ["company_id", "product_id", "day"], unique=False)
    op.create_table("promotions",
    sa.Column("id", sa.BigInteger(), nullable=False),
    sa.Column("company_id", sa.UUID(), nullable=False),
    sa.Column("name", sa.String(length=120), nullable=False),
    sa.Column("kind", sa.String(length=12), nullable=False),
    sa.Column("discount_pct", sa.Numeric(precision=5, scale=2), nullable=True),
    sa.Column("price", sa.Numeric(precision=12, scale=2), nullable=True),
    sa.Column("offer", sa.String(length=300), nullable=True),
    sa.Column("products", postgresql.JSONB(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column("from_day", sa.Date(), nullable=False),
    sa.Column("to_day", sa.Date(), nullable=False),
    sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    sa.Column("created_by", sa.UUID(), nullable=True),
    sa.Column("removed_at", sa.DateTime(timezone=True), nullable=True),
    sa.Column("source_tag", sa.String(length=16), nullable=False),
    sa.ForeignKeyConstraint(["company_id"], ["companies.id"], ondelete="CASCADE"),
    sa.ForeignKeyConstraint(["created_by"], ["users.id"], ondelete="SET NULL"),
    sa.PrimaryKeyConstraint("id")
    )
    op.create_index("ix_promotions_company_days", "promotions", ["company_id", "from_day", "to_day"], unique=False)
    op.create_table("data_events",
    sa.Column("id", sa.BigInteger(), nullable=False),
    sa.Column("company_id", sa.UUID(), nullable=False),
    sa.Column("key", sa.String(length=80), nullable=False),
    sa.Column("kind", sa.String(length=16), nullable=False),
    sa.Column("order_id", sa.BigInteger(), nullable=True),
    sa.Column("shop_id", sa.BigInteger(), nullable=False),
    sa.Column("at", sa.DateTime(timezone=True), nullable=False),
    sa.Column("status", sa.String(length=8), server_default="waiting", nullable=False),
    sa.Column("tries", sa.Integer(), server_default=sa.text("0"), nullable=False),
    sa.Column("next_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    sa.Column("repeats", sa.Integer(), server_default=sa.text("0"), nullable=False),
    sa.Column("steps", postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'{}'::jsonb"), nullable=False),
    sa.Column("error", sa.Text(), nullable=True),
    sa.Column("done_at", sa.DateTime(timezone=True), nullable=True),
    sa.Column("source_tag", sa.String(length=16), nullable=False),
    sa.ForeignKeyConstraint(["company_id"], ["companies.id"], ondelete="CASCADE"),
    sa.ForeignKeyConstraint(["order_id"], ["orders.id"], ondelete="CASCADE"),
    sa.ForeignKeyConstraint(["shop_id"], ["shops.id"], ondelete="CASCADE"),
    sa.PrimaryKeyConstraint("id"),
    sa.UniqueConstraint("company_id", "key", name="uq_data_events_key")
    )
    op.create_index("ix_data_events_company_status", "data_events", ["company_id", "status"], unique=False)
    op.create_index("ix_data_events_order", "data_events", ["order_id"], unique=False)
    op.create_index("ix_data_events_status_next", "data_events", ["status", "next_at"], unique=False)
    op.create_table("order_line_snapshots",
    sa.Column("order_id", sa.BigInteger(), nullable=False),
    sa.Column("product_id", sa.Integer(), nullable=False),
    sa.Column("company_id", sa.UUID(), nullable=False),
    sa.Column("qty", sa.Integer(), nullable=False),
    sa.Column("unit_price", sa.Numeric(precision=12, scale=2), nullable=True),
    sa.Column("list_price", sa.Numeric(precision=12, scale=2), nullable=True),
    sa.Column("mrp", sa.Numeric(precision=12, scale=2), nullable=True),
    sa.Column("sku", sa.String(length=64), nullable=False),
    sa.Column("name", sa.String(length=200), nullable=False),
    sa.Column("brand", sa.String(length=64), nullable=True),
    sa.Column("category", sa.String(length=64), nullable=True),
    sa.Column("subcategory", sa.String(length=64), nullable=True),
    sa.Column("pack_type", sa.String(length=16), nullable=True),
    sa.Column("case_size", sa.Integer(), nullable=True),
    sa.Column("on_sale", sa.Boolean(), nullable=False),
    sa.Column("launched_on", sa.Date(), nullable=True),
    sa.Column("promotion_id", sa.BigInteger(), nullable=True),
    sa.Column("dealer_stock", sa.Integer(), nullable=True),
    sa.Column("salesmen_stock", sa.Integer(), nullable=True),
    sa.Column("company_cartons", sa.Numeric(precision=14, scale=3), nullable=True),
    sa.Column("source_tag", sa.String(length=16), nullable=False),
    sa.ForeignKeyConstraint(["company_id"], ["companies.id"], ondelete="CASCADE"),
    sa.ForeignKeyConstraint(["order_id"], ["orders.id"], ondelete="CASCADE"),
    sa.ForeignKeyConstraint(["product_id"], ["products.id"], ),
    sa.ForeignKeyConstraint(["promotion_id"], ["promotions.id"], ondelete="SET NULL"),
    sa.PrimaryKeyConstraint("order_id", "product_id")
    )
    op.create_index("ix_order_line_snapshots_company_product", "order_line_snapshots", ["company_id", "product_id"], unique=False)
    op.create_table("order_snapshots",
    sa.Column("order_id", sa.BigInteger(), nullable=False),
    sa.Column("company_id", sa.UUID(), nullable=False),
    sa.Column("placed_at", sa.DateTime(timezone=True), nullable=True),
    sa.Column("order_day", sa.Date(), nullable=False),
    sa.Column("delivery_day", sa.Date(), nullable=False),
    sa.Column("channel", sa.String(length=16), nullable=True),
    sa.Column("shop_id", sa.BigInteger(), nullable=False),
    sa.Column("shop_name", sa.String(length=200), nullable=True),
    sa.Column("shop_type", sa.String(length=64), nullable=True),
    sa.Column("shop_tier", sa.String(length=2), nullable=True),
    sa.Column("shop_open", sa.Boolean(), nullable=False),
    sa.Column("lon", sa.Float(), nullable=True),
    sa.Column("lat", sa.Float(), nullable=True),
    sa.Column("gps_guessed", sa.Boolean(), nullable=False),
    sa.Column("union_id", sa.String(length=32), nullable=False),
    sa.Column("upazila_id", sa.String(length=32), nullable=False),
    sa.Column("h3", sa.String(length=16), nullable=True),
    sa.Column("locality", sa.String(length=160), nullable=True),
    sa.Column("dealer_id", sa.Integer(), nullable=True),
    sa.Column("dealer_km", sa.Float(), nullable=True),
    sa.Column("salesman_id", sa.Integer(), nullable=True),
    sa.Column("route_id", sa.Integer(), nullable=True),
    sa.Column("order_lon", sa.Float(), nullable=True),
    sa.Column("order_lat", sa.Float(), nullable=True),
    sa.Column("late", sa.Boolean(), nullable=False),
    sa.Column("source_tag", sa.String(length=16), nullable=False),
    sa.ForeignKeyConstraint(["company_id"], ["companies.id"], ondelete="CASCADE"),
    sa.ForeignKeyConstraint(["dealer_id"], ["dealers.id"], ondelete="SET NULL"),
    sa.ForeignKeyConstraint(["order_id"], ["orders.id"], ondelete="CASCADE"),
    sa.ForeignKeyConstraint(["route_id"], ["routes.id"], ondelete="SET NULL"),
    sa.ForeignKeyConstraint(["salesman_id"], ["salesmen.id"], ondelete="SET NULL"),
    sa.ForeignKeyConstraint(["shop_id"], ["shops.id"], ),
    sa.PrimaryKeyConstraint("order_id")
    )
    op.create_index("ix_order_snapshots_company_day", "order_snapshots", ["company_id", "order_day"], unique=False)
    op.create_index("ix_order_snapshots_company_dealer", "order_snapshots", ["company_id", "dealer_id"], unique=False)
    op.create_index("ix_order_snapshots_company_salesman", "order_snapshots", ["company_id", "salesman_id"], unique=False)
    op.create_index("ix_order_snapshots_company_shop", "order_snapshots", ["company_id", "shop_id"], unique=False)
    op.create_index("ix_order_snapshots_company_upazila", "order_snapshots", ["company_id", "upazila_id"], unique=False)
    op.create_index("ix_orders_company_shop", "orders", ["company_id", "shop_id"], unique=False)
    op.add_column("products", sa.Column("brand", sa.String(length=64), nullable=True))
    op.add_column("products", sa.Column("subcategory", sa.String(length=64), nullable=True))
    op.add_column("products", sa.Column("launched_on", sa.Date(), nullable=True))
    op.add_column("products", sa.Column("created_at", sa.DateTime(timezone=True), nullable=True))  # rows that exist keep it empty: nobody knows their day
    op.alter_column("products", "created_at", server_default=sa.text("now()"))
    op.create_index("ix_returns_company_shop", "returns", ["company_id", "shop_id"], unique=False)
    op.add_column("shops", sa.Column("created_at", sa.DateTime(timezone=True), nullable=True))  # rows that exist keep it empty: nobody knows their day
    op.alter_column("shops", "created_at", server_default=sa.text("now()"))
    op.create_index("ix_visits_company_shop_ts", "visits", ["company_id", "shop_id", "visit_ts"], unique=False)
    op.add_column("weather_daily", sa.Column("tavg_c", sa.Float(), nullable=True))
    op.add_column("weather_daily", sa.Column("wind_kmh", sa.Float(), nullable=True))
    op.add_column("weather_daily", sa.Column("weather_code", sa.Integer(), nullable=True))
    op.add_column("weather_daily", sa.Column("cloud_pct", sa.Float(), nullable=True))
    op.add_column("weather_daily", sa.Column("uv_index", sa.Float(), nullable=True))
    op.add_column("weather_daily", sa.Column("source", sa.String(length=40), nullable=True))
    op.add_column("weather_daily", sa.Column("fetched_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("weather_daily", "fetched_at")
    op.drop_column("weather_daily", "source")
    op.drop_column("weather_daily", "uv_index")
    op.drop_column("weather_daily", "cloud_pct")
    op.drop_column("weather_daily", "weather_code")
    op.drop_column("weather_daily", "wind_kmh")
    op.drop_column("weather_daily", "tavg_c")
    op.drop_index("ix_visits_company_shop_ts", table_name="visits")
    op.drop_column("shops", "created_at")
    op.drop_index("ix_returns_company_shop", table_name="returns")
    op.drop_column("products", "created_at")
    op.drop_column("products", "launched_on")
    op.drop_column("products", "subcategory")
    op.drop_column("products", "brand")
    op.drop_index("ix_orders_company_shop", table_name="orders")
    op.drop_index("ix_order_snapshots_company_upazila", table_name="order_snapshots")
    op.drop_index("ix_order_snapshots_company_shop", table_name="order_snapshots")
    op.drop_index("ix_order_snapshots_company_salesman", table_name="order_snapshots")
    op.drop_index("ix_order_snapshots_company_dealer", table_name="order_snapshots")
    op.drop_index("ix_order_snapshots_company_day", table_name="order_snapshots")
    op.drop_table("order_snapshots")
    op.drop_index("ix_order_line_snapshots_company_product", table_name="order_line_snapshots")
    op.drop_table("order_line_snapshots")
    op.drop_index("ix_data_events_status_next", table_name="data_events")
    op.drop_index("ix_data_events_order", table_name="data_events")
    op.drop_index("ix_data_events_company_status", table_name="data_events")
    op.drop_table("data_events")
    op.drop_index("ix_promotions_company_days", table_name="promotions")
    op.drop_table("promotions")
    op.drop_index("ix_shop_product_daily_company_product_day", table_name="shop_product_daily")
    op.drop_index("ix_shop_product_daily_company_day", table_name="shop_product_daily")
    op.drop_table("shop_product_daily")
    op.drop_table("weather_forecasts")
    op.drop_index("ix_master_history_company_ref", table_name="master_history")
    op.drop_table("master_history")
    op.drop_table("calendar_days")
