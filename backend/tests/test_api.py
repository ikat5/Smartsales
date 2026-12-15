from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_lists_extensions():
    r = client.get("/health")
    assert r.status_code == 200
    assert {"postgis", "postgis_raster", "h3", "h3_postgis"} <= set(r.json()["extensions"])


def test_about_data_lists_licences():
    srcs = client.get("/about-data").json()["sources"]
    assert all(s.get("licence") for s in srcs.values())
