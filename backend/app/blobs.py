"""Files kept in Postgres (table `blobs`), mirrored to local disk. The disk copy is a cache: a host whose disk is
wiped on every deploy (Render) pulls the files back from the database on first use."""
from __future__ import annotations

from pathlib import Path

from sqlalchemy import text

from app.db import get_engine


def put_dir(prefix: str, folder: Path) -> None:
    """Replace every blob under `prefix/` with the files in `folder` (one transaction)."""
    with get_engine().begin() as c:
        c.execute(text("delete from blobs where key like :p"), {"p": prefix + "/%"})
        for f in sorted(folder.iterdir()):
            if f.is_file():
                c.execute(text("insert into blobs (key, data) values (:k, :d)"), {"k": f"{prefix}/{f.name}", "d": f.read_bytes()})


def get_dir(prefix: str, folder: Path) -> bool:
    """Write the blobs under `prefix/` into `folder`; False when there are none."""
    with get_engine().connect() as c:
        rows = c.execute(text("select key, data from blobs where key like :p"), {"p": prefix + "/%"}).all()
    if not rows:
        return False
    tmp = folder.with_name(f"{folder.name}.pull")
    tmp.mkdir(parents=True, exist_ok=True)
    for k, d in rows:
        (tmp / k.rsplit("/", 1)[1]).write_bytes(d)
    if not folder.exists():  # another process may have pulled it meanwhile
        tmp.rename(folder)
    return True


def put(conn, key: str, data: bytes) -> None:
    conn.execute(text("insert into blobs (key, data) values (:k, :d) on conflict (key) do update set data = excluded.data, "
                      "updated_at = now()"), {"k": key, "d": data})


def get(conn, key: str) -> bytes | None:
    return conn.execute(text("select data from blobs where key = :k"), {"k": key}).scalar()


def delete(prefix: str) -> None:
    with get_engine().begin() as c:
        c.execute(text("delete from blobs where key like :p"), {"p": prefix + "/%"})
