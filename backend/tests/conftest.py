import os
import secrets

os.environ["SITE_COMPANY"] = ""  # a test that needs the site's company sets it
os.environ["FIREBASE_KEY"] = ""  # no test sends a message to a phone
os.environ.setdefault("JWT_SECRET", secrets.token_urlsafe(48))  # tests never need the real secret

import pandas as pd  # noqa: E402
import pytest  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app import road_lines  # noqa: E402
from app.db import get_engine  # noqa: E402


@pytest.fixture(autouse=True)
def fake_roads(monkeypatch):
    """No test asks the public road server: the fake road passes through the asked places only."""
    def get(url):
        return {"routes": [{"geometry": {"coordinates": [[float(v) for v in p.split(",")] for p in url.rsplit("/", 1)[1].split(";")]}}]}
    road_lines.reset()
    monkeypatch.setattr(road_lines, "_get", get)
    monkeypatch.setattr(road_lines, "GAP_S", 0.0)
    monkeypatch.setattr(road_lines, "light", lambda path: [list(p) for p in path])  # keep every asked place in the answer


@pytest.fixture(scope="session")
def eng():
    return get_engine()


@pytest.fixture(scope="session")
def q(eng):
    def run(sql: str, **params) -> pd.DataFrame:
        return pd.read_sql(text(sql), eng, params=params)
    return run


@pytest.fixture(scope="session")
def world(eng, tmp_path_factory):
    """Two throwaway companies (A, B), one company_user each, one admin, and their tokens. Removed afterwards."""
    from fastapi.testclient import TestClient

    from app import uploads
    from app.main import app
    from app.security import create_user

    uploads.UPLOAD_DIR = tmp_path_factory.mktemp("uploads")
    tag = secrets.token_hex(4)
    pw = secrets.token_urlsafe(16)
    w = {"pw": pw, "client": TestClient(app)}
    with eng.begin() as c:
        for k in ("a", "b"):
            w[k] = c.execute(text("insert into companies (id, slug, name, profile) values (gen_random_uuid(), :s, :n, "
                                  "'{}') returning id"), {"s": f"test-{k}-{tag}", "n": f"Test {k.upper()}"}).scalar()
            w[f"{k}_email"] = f"user-{k}-{tag}@test.local"
            create_user(c, w[f"{k}_email"], pw, "company_user", w[k])
        w["admin_email"] = f"admin-{tag}@test.local"
        w["admin_id"] = create_user(c, w["admin_email"], pw, "admin", None)
    for k in ("a", "b", "admin"):
        r = w["client"].post("/auth/login", json={"email": w[f"{k}_email"], "password": pw})
        assert r.status_code == 200, r.text
        w[f"h_{k}"] = {"Authorization": f"Bearer {r.json()['access_token']}"}
    yield w
    with eng.begin() as c:
        c.execute(text("delete from vendor_quotes where entered_by = :u"), {"u": w["admin_id"]})
        c.execute(text("delete from users where id = :u"), {"u": w["admin_id"]})
        c.execute(text("delete from companies where id in (:a, :b)"), {"a": w["a"], "b": w["b"]})  # cascades


@pytest.fixture(scope="session")
def sylhet_points(q):
    """Two real points inside Sylhet base units, and one upazila name, read from the DB (not hard-coded)."""
    pts = q("""select st_x(st_pointonsurface(geom)) lon, st_y(st_pointonsurface(geom)) lat from admin_units
               where is_base_unit order by id limit 2""")
    upazila = q("select name from admin_units where level = 'upazila' order by name limit 1").name[0]
    return pts, upazila
