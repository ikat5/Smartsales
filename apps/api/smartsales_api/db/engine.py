from typing import Any
from uuid import uuid4

from sqlalchemy.engine import URL, make_url
from sqlalchemy.exc import ArgumentError
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine


def engine_args(raw_url: str) -> tuple[URL, dict[str, Any]]:
    """Turn a Neon libpq URL into what SQLAlchemy + asyncpg accept."""
    try:
        url = make_url(raw_url)
    except (ArgumentError, ValueError):
        raise RuntimeError("DATABASE_URL is not a valid database URL") from None
    args: dict[str, Any] = {"timeout": 30}
    if url.query.get("sslmode") != "disable":  # only a local or CI database turns TLS off
        args["ssl"] = "require"
    # asyncpg rejects libpq-only query options; TLS is set through connect_args instead.
    url = url.set(drivername="postgresql+asyncpg").difference_update_query(
        ["sslmode", "channel_binding"]
    )
    return url, args


def make_engine(raw_url: str, statement_cache_size: int = 0) -> AsyncEngine:
    url, args = engine_args(raw_url)
    # 0 is safe behind Neon's pooler (PgBouncer); unique names avoid clashes on shared connections.
    args["statement_cache_size"] = statement_cache_size
    args["prepared_statement_cache_size"] = statement_cache_size
    args["prepared_statement_name_func"] = lambda: f"__ss_{uuid4().hex}__"
    # hide_parameters keeps password hashes and tokens out of error messages and logs.
    return create_async_engine(url, connect_args=args, pool_pre_ping=True, hide_parameters=True)
