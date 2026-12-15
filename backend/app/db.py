from functools import lru_cache

from sqlalchemy import create_engine
from sqlalchemy.engine import Engine

from app.config import get_settings

EXTENSIONS = ("postgis", "postgis_raster", "h3", "h3_postgis")


@lru_cache
def get_engine() -> Engine:
    # Neon drops idle connections; without timeouts a request can wait forever on a dead socket.
    return create_engine(
        get_settings().sqlalchemy_url,
        pool_pre_ping=True,
        pool_size=5,
        pool_recycle=240,
        pool_timeout=20,
        # Keepalives find a dead connection in about a minute. No tcp_user_timeout: it also cut healthy bulk loads
        # while Neon was busy (it counts the time the server is not reading).
        connect_args={"connect_timeout": 10, "keepalives": 1, "keepalives_idle": 30,
                      "keepalives_interval": 10, "keepalives_count": 3},
    )
