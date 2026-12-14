import asyncio

from geoalchemy2 import alembic_helpers
from sqlalchemy import Connection

from alembic import context
from smartsales_api.db.engine import make_engine
from smartsales_api.db.models import Base
from smartsales_api.settings import get_settings


def run(connection: Connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=Base.metadata,
        include_object=alembic_helpers.include_object,  # leaves PostGIS's own tables alone
        process_revision_directives=alembic_helpers.writer,
        render_item=alembic_helpers.render_item,
    )
    with context.begin_transaction():
        context.run_migrations()


async def main() -> None:
    # Tests pass their own database; otherwise migrations use the direct (unpooled) connection.
    url = context.config.attributes.get("url")
    engine = make_engine(url or get_settings().database_url_direct.get_secret_value())
    async with engine.connect() as connection:
        await connection.run_sync(run)
        await connection.commit()
    await engine.dispose()


asyncio.run(main())
