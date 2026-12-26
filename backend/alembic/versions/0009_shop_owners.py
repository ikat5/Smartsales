"""shop owners: sign-up requests, verification visits, event history, orders placed by a shop.

New tables and nullable columns. `orders.salesman_id` becomes nullable: a shop's own order has no salesman.

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-27 10:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from geoalchemy2 import Geometry
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0009"
down_revision: Union[str, Sequence[str], None] = "0008"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('shop_applications',
    sa.Column('id', sa.BigInteger(), nullable=False),
    sa.Column('company_id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=True),
    sa.Column('shop_id', sa.BigInteger(), nullable=True),
    sa.Column('shop_name', sa.String(length=200), nullable=False),
    sa.Column('owner_name', sa.String(length=200), nullable=False),
    sa.Column('phone', sa.String(length=32), nullable=False),
    sa.Column('address', sa.String(length=300), nullable=False),
    sa.Column('shop_type', sa.String(length=64), nullable=False),
    sa.Column('point', Geometry("POINT", srid=4326, spatial_index=False), nullable=False),
    sa.Column('accuracy_m', sa.Float(), nullable=True),
    sa.Column('location_source', sa.String(length=8), nullable=False),
    sa.Column('located_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('union_or_ward_id', sa.String(length=32), nullable=False),
    sa.Column('upazila_id', sa.String(length=32), nullable=False),
    sa.Column('h3', sa.String(length=16), nullable=False),
    sa.Column('market_id', sa.Integer(), nullable=True),
    sa.Column('dealer_id', sa.Integer(), nullable=True),
    sa.Column('salesman_id', sa.Integer(), nullable=True),
    sa.Column('due_day', sa.Date(), nullable=True),
    sa.Column('status', sa.String(length=16), server_default='pending', nullable=False),
    sa.Column('photos', JSONB(), server_default=sa.text("'[]'::jsonb"), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('source_tag', sa.String(length=16), nullable=False),
    sa.ForeignKeyConstraint(['company_id'], ['companies.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['dealer_id'], ['dealers.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['market_id'], ['markets.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['salesman_id'], ['salesmen.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['shop_id'], ['shops.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['union_or_ward_id'], ['admin_units.id'], ),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('user_id')
    )
    op.create_index('ix_shop_applications_company_dealer', 'shop_applications', ['company_id', 'dealer_id'], unique=False)
    op.create_index('ix_shop_applications_company_status', 'shop_applications', ['company_id', 'status'], unique=False)
    op.create_table('shop_application_events',
    sa.Column('id', sa.BigInteger(), nullable=False),
    sa.Column('company_id', sa.UUID(), nullable=False),
    sa.Column('application_id', sa.BigInteger(), nullable=False),
    sa.Column('ts', sa.DateTime(timezone=True), nullable=False),
    sa.Column('kind', sa.String(length=16), nullable=False),
    sa.Column('actor_id', sa.UUID(), nullable=True),
    sa.Column('actor_role', sa.String(length=20), nullable=False),
    sa.Column('reason', sa.String(length=500), nullable=True),
    sa.Column('detail', JSONB(), server_default=sa.text("'{}'::jsonb"), nullable=False),
    sa.Column('source_tag', sa.String(length=16), nullable=False),
    sa.ForeignKeyConstraint(['actor_id'], ['users.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['application_id'], ['shop_applications.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['company_id'], ['companies.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_shop_application_events_company_application', 'shop_application_events', ['company_id', 'application_id'], unique=False)
    op.create_table('shop_verifications',
    sa.Column('id', sa.BigInteger(), nullable=False),
    sa.Column('company_id', sa.UUID(), nullable=False),
    sa.Column('application_id', sa.BigInteger(), nullable=False),
    sa.Column('salesman_id', sa.Integer(), nullable=True),
    sa.Column('visited_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('point', Geometry("POINT", srid=4326, spatial_index=False), nullable=False),
    sa.Column('accuracy_m', sa.Float(), nullable=True),
    sa.Column('distance_m', sa.Float(), nullable=False),
    sa.Column('checklist', JSONB(), nullable=False),
    sa.Column('note', sa.String(length=500), nullable=True),
    sa.Column('photos', JSONB(), server_default=sa.text("'[]'::jsonb"), nullable=False),
    sa.Column('source_tag', sa.String(length=16), nullable=False),
    sa.ForeignKeyConstraint(['application_id'], ['shop_applications.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['company_id'], ['companies.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['salesman_id'], ['salesmen.id'], ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_shop_verifications_company_application', 'shop_verifications', ['company_id', 'application_id'], unique=False)
    op.create_table('order_events',
    sa.Column('id', sa.BigInteger(), nullable=False),
    sa.Column('company_id', sa.UUID(), nullable=False),
    sa.Column('order_id', sa.BigInteger(), nullable=False),
    sa.Column('ts', sa.DateTime(timezone=True), nullable=False),
    sa.Column('status', sa.String(length=16), nullable=False),
    sa.Column('actor_id', sa.UUID(), nullable=True),
    sa.Column('actor_role', sa.String(length=20), nullable=False),
    sa.Column('reason', sa.String(length=500), nullable=True),
    sa.Column('detail', JSONB(), server_default=sa.text("'{}'::jsonb"), nullable=False),
    sa.Column('source_tag', sa.String(length=16), nullable=False),
    sa.ForeignKeyConstraint(['actor_id'], ['users.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['company_id'], ['companies.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['order_id'], ['orders.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_order_events_company_order', 'order_events', ['company_id', 'order_id'], unique=False)
    op.add_column('orders', sa.Column('client_key', sa.String(length=80), nullable=True))
    op.alter_column('orders', 'salesman_id',
               existing_type=sa.INTEGER(),
               nullable=True)
    op.create_unique_constraint('uq_orders_company_client_key', 'orders', ['company_id', 'client_key'])
    op.add_column('users', sa.Column('shop_id', sa.BigInteger(), nullable=True))
    op.create_foreign_key('fk_users_shop_id', 'users', 'shops', ['shop_id'], ['id'], ondelete='SET NULL')


def downgrade() -> None:
    op.drop_constraint('fk_users_shop_id', 'users', type_='foreignkey')
    op.drop_column('users', 'shop_id')
    op.drop_constraint('uq_orders_company_client_key', 'orders', type_='unique')
    # an order a shop placed itself cannot exist in the old schema
    op.execute("delete from orders where salesman_id is null")
    op.alter_column('orders', 'salesman_id',
               existing_type=sa.INTEGER(),
               nullable=False)
    op.drop_column('orders', 'client_key')
    op.drop_index('ix_order_events_company_order', table_name='order_events')
    op.drop_table('order_events')
    op.drop_index('ix_shop_verifications_company_application', table_name='shop_verifications')
    op.drop_table('shop_verifications')
    op.drop_index('ix_shop_application_events_company_application', table_name='shop_application_events')
    op.drop_table('shop_application_events')
    op.drop_index('ix_shop_applications_company_status', table_name='shop_applications')
    op.drop_index('ix_shop_applications_company_dealer', table_name='shop_applications')
    op.drop_table('shop_applications')
